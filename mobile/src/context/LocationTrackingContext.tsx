import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import Constants from 'expo-constants';
import { io, Socket } from 'socket.io-client';
import { apiFetch, getDefaultSocketUrl } from '../api/client';
import { useAuth } from './AuthContext';
import { getStorageItem } from '../utils/storage';
import { getDeviceIdentity } from '../utils/deviceInfo';
import {
  QueuedPointInput,
  TelemetryEventType,
  enqueueLocationPoints,
  enqueueStatusEvent,
  getPendingPointCount,
  getQueueStatusCounts,
  getPendingPointBatch,
  getPendingEventBatch,
  markPointsSynced,
  deleteSyncedEvents,
  incrementPointAttempts,
  getTrackingMeta,
  setTrackingMeta,
  migrateLegacyOfflineQueue,
} from '../db/locationDb';

export const BG_LOCATION_TASK = 'dhurandhar-background-location-task';
const LAST_SENT_META_KEY = 'last_sent_meta';
const INTERVAL_SEC_META_KEY = 'tracking_interval_seconds';
const WORKING_HOURS_META_KEY = 'working_hours_policy';
const LAST_STATUS_KEY = 'last_status_event_type';

const DAY_NAMES_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

function parseHmToMinutes(hm?: string | null, fallback = 570): number {
  if (!hm) return fallback;
  const m = String(hm).trim().match(/^(\d{1,2}):(\d{2})/);
  if (!m) return fallback;
  return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
}

function getLocalYmd(d = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export interface WorkingHoursStatusMeta {
  allowed: boolean;
  reason: 'ok' | 'outside_hours' | 'non_working_day' | 'on_leave' | 'holiday' | 'clocked_out' | string;
  working_hours_only?: boolean;
  window_start?: string;
  window_end?: string;
  working_days?: string;
  shift_id?: number | null;
  shift_name?: string | null;
  server_time?: string;
}

export function evaluateClientWorkingHours(
  cfg: Pick<LocationTrackingConfig, 'working_hours_only' | 'working_hours_start' | 'working_hours_end' | 'working_days' | 'working_hours_status'>,
  now = new Date()
): { allowed: boolean; reason: string } {
  if (cfg.working_hours_only === 0) {
    return { allowed: true, reason: 'ok' };
  }

  const todayYmd = getLocalYmd(now);
  const srvStatus = cfg.working_hours_status;
  const hasFreshSrvStatus = Boolean(srvStatus && srvStatus.server_time && srvStatus.server_time.slice(0, 10) === todayYmd);
  if (hasFreshSrvStatus && srvStatus) {
    if (srvStatus.reason === 'on_leave' || srvStatus.reason === 'holiday' || srvStatus.reason === 'clocked_out') {
      return { allowed: false, reason: srvStatus.reason };
    }
  }

  const effWorkingDays = (hasFreshSrvStatus && srvStatus?.working_days) || cfg.working_days || 'Mon,Tue,Wed,Thu,Fri,Sat';
  const daysRaw = effWorkingDays
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const todayShort = DAY_NAMES_SHORT[now.getDay()];
  if (daysRaw.length > 0 && !daysRaw.includes(todayShort)) {
    return { allowed: false, reason: 'non_working_day' };
  }

  const startMin = parseHmToMinutes((hasFreshSrvStatus && srvStatus?.window_start) || cfg.working_hours_start, 9 * 60 + 30);
  const endMin = parseHmToMinutes((hasFreshSrvStatus && srvStatus?.window_end) || cfg.working_hours_end, 18 * 60 + 30);
  const nowMin = now.getHours() * 60 + now.getMinutes();

  if (endMin > startMin) {
    if (nowMin < startMin || nowMin > endMin) {
      return { allowed: false, reason: 'outside_hours' };
    }
  } else if (endMin < startMin) {
    if (nowMin < startMin && nowMin > endMin) {
      return { allowed: false, reason: 'outside_hours' };
    }
  }

  return { allowed: true, reason: 'ok' };
}

interface LastSentMeta {
  tsMs: number;
  lat: number;
  lng: number;
  addr?: string | null;
  intervalMs?: number;
}

function decodeJwtUserId(token: string): number {
  try {
    const parts = token.split('.');
    if (parts.length < 2) return 0;
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 ? '='.repeat(4 - (b64.length % 4)) : '';
    const str = (b64 + pad).replace(/[^A-Za-z0-9+/=]/g, '');
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    let bin = '';
    let buf = 0;
    let bits = 0;
    for (let i = 0; i < str.length; i++) {
      if (str[i] === '=') break;
      const val = chars.indexOf(str[i]);
      if (val < 0) continue;
      buf = (buf << 6) | val;
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        bin += String.fromCharCode((buf >> bits) & 0xff);
      }
    }
    const payload = JSON.parse(bin);
    return Number(payload?.user_id || payload?.id || 0) || 0;
  } catch {
    return 0;
  }
}

async function resolveActiveUserId(): Promise<number> {
  const cached = Number(await getTrackingMeta('active_user_id'));
  if (cached > 0) return cached;
  const token = await getStorageItem('crm_token');
  if (!token) return 0;
  const uid = decodeJwtUserId(token);
  if (uid > 0) {
    await setTrackingMeta('active_user_id', String(uid));
  }
  return uid;
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function readLastSentMeta(): Promise<LastSentMeta | null> {
  try {
    const raw = await getTrackingMeta(LAST_SENT_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && Number.isFinite(parsed.tsMs) ? parsed : null;
  } catch {
    return null;
  }
}

async function writeLastSentMeta(meta: LastSentMeta): Promise<void> {
  try {
    await setTrackingMeta(LAST_SENT_META_KEY, JSON.stringify(meta));
  } catch {
    // ignore metadata errors
  }
}

export interface LocationTrackingConfig {
  tenant_id: number;
  user_id?: number;
  tracking_interval_seconds: number;
  tenant_default_interval_seconds?: number;
  user_override_interval_seconds?: number | null;
  min_distance_meters: number;
  require_background: number;
  gps_mandatory?: number;
  working_hours_only?: number;
  working_hours_start?: string;
  working_hours_end?: string;
  working_days?: string;
  working_hours_status?: WorkingHoursStatusMeta | null;
  tracking_enabled?: number;
  pending_ping_request?: { request_id: string; requested_at: string } | null;
  updated_at?: string | null;
}

export interface CapturedPoint {
  latitude: number;
  longitude: number;
  accuracy?: number | null;
  altitude?: number | null;
  speed?: number | null;
  heading?: number | null;
  address?: string | null;
  source: 'foreground' | 'background' | 'manual' | 'on_demand' | 'offline_sync';
  request_id?: string | null;
  app_state?: string;
  device_os?: string;
  permission_mode?: 'always' | 'while_using' | 'denied';
  captured_at: string;
}

const DEFAULT_CONFIG: LocationTrackingConfig = {
  tenant_id: 1,
  tracking_interval_seconds: 300,
  min_distance_meters: 25,
  require_background: 1,
  gps_mandatory: 1,
  working_hours_only: 1,
  working_hours_start: '09:30',
  working_hours_end: '18:30',
  working_days: 'Mon,Tue,Wed,Thu,Fri,Sat',
  tracking_enabled: 1,
};

function formatMySqlDateTime(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

// Module-level single-flight mutex so foreground, background, reconnect & retry never double-upload
let inflightFlushPromise: Promise<{
  syncedCount: number;
  pendingCount: number;
  syncedTotalCount: number;
  config?: LocationTrackingConfig;
  lastSyncedPoint?: CapturedPoint;
}> | null = null;

async function flushTrackingQueueForUser(userId: number): Promise<{
  syncedCount: number;
  pendingCount: number;
  syncedTotalCount: number;
  config?: LocationTrackingConfig;
  lastSyncedPoint?: CapturedPoint;
}> {
  if (inflightFlushPromise) {
    return inflightFlushPromise;
  }

  inflightFlushPromise = (async () => {
    let syncedCount = 0;
    let latestCfg: LocationTrackingConfig | undefined;
    let lastSyncedPoint: CapturedPoint | undefined;

    if (userId <= 0 || Platform.OS === 'web') {
      return { syncedCount: 0, pendingCount: 0, syncedTotalCount: 0 };
    }

    await migrateLegacyOfflineQueue(userId);
    const token = await getStorageItem('crm_token');
    if (!token) {
      const counts = await getQueueStatusCounts(userId);
      return { syncedCount: 0, pendingCount: counts.notSyncedCount, syncedTotalCount: counts.syncedCount };
    }

    for (let round = 0; round < 30; round++) {
      const pointBatch = await getPendingPointBatch(userId, 100);
      const eventBatch = await getPendingEventBatch(userId, 50);

      if (pointBatch.length === 0 && eventBatch.length === 0) {
        break;
      }

      const nowMs = Date.now();
      const payloadPoints: CapturedPoint[] = pointBatch.map((row) => {
        const isBuffered = row.attempts > 0 || nowMs - row.ts_ms > 90000;
        const resolvedSource =
          isBuffered && row.source !== 'on_demand' && !row.request_id
            ? 'offline_sync'
            : (row.source as CapturedPoint['source']);
        return {
          latitude: row.latitude,
          longitude: row.longitude,
          accuracy: row.accuracy,
          altitude: row.altitude,
          speed: row.speed,
          heading: row.heading,
          address: row.address,
          source: resolvedSource,
          request_id: row.request_id,
          app_state: row.app_state || 'background',
          device_os: row.device_os || Platform.OS,
          permission_mode: row.permission_mode,
          captured_at: row.captured_at,
        };
      });

      const dev = await getDeviceIdentity().catch(() => null);

      const payloadEvents = eventBatch.map((ev) => ({
        device_id: dev?.deviceId || '',
        device_name: dev?.deviceName || '',
        event_type: ev.event_type,
        permission_mode: ev.permission_mode,
        services_enabled: ev.services_enabled,
        details: ev.details,
        occurred_at: ev.occurred_at,
      }));

      try {
        const res = await apiFetch('/location-tracking', {
          method: 'POST',
          body: JSON.stringify({
            device_id: dev?.deviceId || '',
            device_name: dev?.deviceName || '',
            device_os: dev?.osName || Platform.OS,
            points: payloadPoints,
            events: payloadEvents,
          }),
          timeoutMs: 12000,
        });

        if (res?.success) {
          const pointIds = pointBatch.map((p) => p.id);
          const eventIds = eventBatch.map((e) => e.id);
          await markPointsSynced(pointIds);
          await deleteSyncedEvents(eventIds);
          syncedCount += pointIds.length;
          if (payloadPoints.length > 0) {
            lastSyncedPoint = payloadPoints[payloadPoints.length - 1];
          }
          if (res.config) {
            latestCfg = res.config;
            if (res.config.tracking_interval_seconds) {
              void setTrackingMeta(INTERVAL_SEC_META_KEY, String(res.config.tracking_interval_seconds));
            }
          }
          continue;
        }

        await incrementPointAttempts(pointBatch.map((p) => p.id));
        break;
      } catch {
        await incrementPointAttempts(pointBatch.map((p) => p.id));
        break;
      }
    }

    const counts = await getQueueStatusCounts(userId);
    return {
      syncedCount,
      pendingCount: counts.notSyncedCount,
      syncedTotalCount: counts.syncedCount,
      config: latestCfg,
      lastSyncedPoint,
    };
  })();

  try {
    return await inflightFlushPromise;
  } finally {
    inflightFlushPromise = null;
  }
}

async function persistTransitionEvent(
  userId: number,
  servicesEnabled: boolean,
  fgGranted: boolean,
  bgGranted: boolean
): Promise<void> {
  if (userId <= 0 || Platform.OS === 'web') return;

  const permMode: 'always' | 'while_using' | 'denied' = bgGranted
    ? 'always'
    : fgGranted
      ? 'while_using'
      : 'denied';

  const nextEventType: TelemetryEventType = !servicesEnabled
    ? 'gps_off'
    : !fgGranted
      ? 'permission_denied'
      : !bgGranted
        ? 'permission_while_using'
        : 'permission_always';

  const prevEventType = await getTrackingMeta(LAST_STATUS_KEY);
  if (prevEventType === nextEventType) {
    return;
  }
  await setTrackingMeta(LAST_STATUS_KEY, nextEventType);

  await enqueueStatusEvent(userId, {
    event_type: nextEventType,
    permission_mode: permMode,
    services_enabled: servicesEnabled,
    details:
      nextEventType === 'gps_off'
        ? 'Device GPS switched off'
        : nextEventType === 'permission_denied'
          ? 'Location permission revoked or denied'
          : nextEventType === 'permission_while_using'
            ? 'Background location set to While Using Only'
            : 'Full Always-On location tracking enabled',
    occurred_at: new Date().toISOString(),
    ts_ms: Date.now(),
  });
}

let bgTaskChain: Promise<void> = Promise.resolve();

if (Platform.OS !== 'web') {
  try {
    if (!TaskManager.isTaskDefined(BG_LOCATION_TASK)) {
      TaskManager.defineTask(BG_LOCATION_TASK, async ({ data, error }) => {
        const nextRun = bgTaskChain.then(async () => {
          try {
            const userId = await resolveActiveUserId();
            const svc = await Location.hasServicesEnabledAsync().catch(() => false);
            const fg = await Location.getForegroundPermissionsAsync().catch(() => null);
            const bg = await Location.getBackgroundPermissionsAsync().catch(() => null);
            const fgGranted = fg?.status === 'granted';
            const bgGranted = bg?.status === 'granted';

            if (userId > 0) {
              await persistTransitionEvent(userId, Boolean(svc), fgGranted, bgGranted);
            }

            if (error || !data) {
              if (userId > 0) {
                await flushTrackingQueueForUser(userId);
              }
              return;
            }

            const { locations } = data as { locations?: Location.LocationObject[] };
            if (!Array.isArray(locations) || locations.length === 0 || userId <= 0) {
              return;
            }

            // Respect working-hours policy in background task
            try {
              const rawWh = await getTrackingMeta(WORKING_HOURS_META_KEY);
              if (rawWh) {
                const parsedWh = JSON.parse(rawWh) as Partial<LocationTrackingConfig>;
                const whEval = evaluateClientWorkingHours(parsedWh, new Date());
                if (!whEval.allowed) {
                  await flushTrackingQueueForUser(userId);
                  return;
                }
              }
            } catch {
              // ignore meta parse failure
            }

            const prevMeta = await readLastSentMeta();
            const storedIntervalRaw = await getTrackingMeta(INTERVAL_SEC_META_KEY);
            const configuredSec = Math.max(15, Number(storedIntervalRaw || 0) || Math.round((prevMeta?.intervalMs || 30000) / 1000));
            const configuredMs = configuredSec * 1000;
            const permMode: 'always' | 'while_using' | 'denied' = bgGranted
              ? 'always'
              : fgGranted
                ? 'while_using'
                : 'denied';
            // Respect the tenant interval (e.g. 30s) in SQLite; only debounce rapid duplicate callbacks < 65% of interval unless moved >= 20m
            const minGapMs = Math.max(10000, Math.round(configuredMs * 0.65));

            const pts: QueuedPointInput[] = [];
            let cursorMeta = prevMeta;

            for (const loc of locations) {
              const lat = loc.coords.latitude;
              const lng = loc.coords.longitude;
              if (Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001) continue;

              const tsMs = loc.timestamp || Date.now();
              const acc = loc.coords.accuracy ?? null;
              const spd = loc.coords.speed ?? 0;
              const distM = cursorMeta ? haversineMeters(cursorMeta.lat, cursorMeta.lng, lat, lng) : 99999;
              const elapsed = cursorMeta ? Math.abs(tsMs - cursorMeta.tsMs) : 999999;

              if (cursorMeta && acc !== null && acc > 80 && spd < 0.8 && distM >= 25 && elapsed < configuredMs) {
                continue;
              }
              if (cursorMeta && elapsed < minGapMs && distM < 20) {
                continue;
              }

              let addr: string | null = cursorMeta && distM <= 80 && cursorMeta.addr ? cursorMeta.addr : null;
              if (!addr) {
                try {
                  const rev = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lng });
                  if (rev && rev[0]) {
                    const p = rev[0];
                    const parts = [p.name, p.street, p.district || p.subregion, p.city].filter(Boolean);
                    addr = parts.slice(0, 3).join(', ').slice(0, 220) || null;
                  }
                } catch {
                  // ignore offline reverse geocode failure
                }
              }

              pts.push({
                latitude: lat,
                longitude: lng,
                accuracy: loc.coords.accuracy ?? null,
                altitude: loc.coords.altitude ?? null,
                speed: loc.coords.speed ?? null,
                heading: loc.coords.heading ?? null,
                address: addr,
                source: 'background',
                app_state: AppState.currentState || 'background',
                device_os: Platform.OS,
                permission_mode: permMode,
                captured_at: new Date(tsMs).toISOString(),
                ts_ms: tsMs,
              });
              cursorMeta = { tsMs, lat, lng, addr, intervalMs: configuredMs };
            }

            if (pts.length > 0) {
              if (cursorMeta) {
                await writeLastSentMeta(cursorMeta);
              }
              await enqueueLocationPoints(userId, pts);
            }

            await flushTrackingQueueForUser(userId);
          } catch (taskErr) {
            console.warn('[BG Location Task]', taskErr);
          }
        });
        bgTaskChain = nextRun.catch(() => {});
        await nextRun;
      });
    }
  } catch {
    // Non-fatal in Expo Go / unsupported runtimes
  }
}

interface LocationContextValue {
  servicesEnabled: boolean;
  fgPermission: 'granted' | 'denied' | 'undetermined';
  fgCanAskAgain: boolean;
  bgPermission: 'granted' | 'denied' | 'undetermined';
  bgCanAskAgain: boolean;
  isWhileUsingOnly: boolean;
  permissionMode: 'always' | 'while_using' | 'denied';
  isExpoGo: boolean;
  isGateBlocked: boolean;
  withinWorkingHours: boolean;
  workingHoursReason: string;
  isChecking: boolean;
  config: LocationTrackingConfig;
  lastPoint: CapturedPoint | null;
  lastSyncAt: string | null;
  offlineQueueCount: number;
  syncedQueueCount: number;
  capturing: boolean;
  syncing: boolean;
  refreshStatus: () => Promise<void>;
  syncServerConfig: () => Promise<void>;
  enableGps: () => Promise<void>;
  requestForeground: () => Promise<void>;
  requestBackground: () => Promise<void>;
  openOsSettings: () => Promise<void>;
  captureNow: (source?: 'foreground' | 'manual' | 'on_demand', requestId?: string | null) => Promise<boolean>;
  syncNow: () => Promise<void>;
  updateServerConfig: (next: Partial<LocationTrackingConfig>) => Promise<boolean>;
  updateUserSchedule: (targetUserId: number, payload: { tracking_interval_seconds?: number | null; min_distance_meters?: number | null; tracking_enabled?: number }) => Promise<boolean>;
  emitSocketPingRequest: (targetUserId: number, requestId: string) => void;
}

const LocationTrackingContext = createContext<LocationContextValue>({
  servicesEnabled: true,
  fgPermission: 'undetermined',
  fgCanAskAgain: true,
  bgPermission: 'undetermined',
  bgCanAskAgain: true,
  isWhileUsingOnly: false,
  permissionMode: 'denied',
  isExpoGo: false,
  isGateBlocked: false,
  withinWorkingHours: true,
  workingHoursReason: 'ok',
  isChecking: false,
  config: DEFAULT_CONFIG,
  lastPoint: null,
  lastSyncAt: null,
  offlineQueueCount: 0,
  syncedQueueCount: 0,
  capturing: false,
  syncing: false,
  refreshStatus: async () => {},
  syncServerConfig: async () => {},
  enableGps: async () => {},
  requestForeground: async () => {},
  requestBackground: async () => {},
  openOsSettings: async () => {},
  captureNow: async () => false,
  syncNow: async () => {},
  updateServerConfig: async () => false,
  updateUserSchedule: async () => false,
  emitSocketPingRequest: () => {},
});

export const useLocationTracking = () => useContext(LocationTrackingContext);

export const LocationTrackingProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const isExpoGo = Platform.OS !== 'web' && Constants.appOwnership === 'expo';

  const [servicesEnabled, setServicesEnabled] = useState(true);
  const [fgPermission, setFgPermission] = useState<'granted' | 'denied' | 'undetermined'>('undetermined');
  const [fgCanAskAgain, setFgCanAskAgain] = useState(true);
  const [bgPermission, setBgPermission] = useState<'granted' | 'denied' | 'undetermined'>('undetermined');
  const [bgCanAskAgain, setBgCanAskAgain] = useState(true);
  const [isChecking, setIsChecking] = useState(true);

  const [config, setConfig] = useState<LocationTrackingConfig>(DEFAULT_CONFIG);
  const [lastPoint, setLastPoint] = useState<CapturedPoint | null>(null);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [offlineQueueCount, setOfflineQueueCount] = useState(0);
  const [syncedQueueCount, setSyncedQueueCount] = useState(0);
  const [capturing, setCapturing] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [clockTick, setClockTick] = useState(() => Math.floor(Date.now() / 60000));

  useEffect(() => {
    const t = setInterval(() => {
      setClockTick(Math.floor(Date.now() / 60000));
    }, 30000);
    return () => clearInterval(t);
  }, []);

  const lastUploadMsRef = useRef<number>(0);
  const lastGeoAddressRef = useRef<{ lat: number; lng: number; address: string } | null>(null);
  const watchSubRef = useRef<Location.LocationSubscription | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const fulfilledReqIdsRef = useRef<Set<string>>(new Set());
  const captureNowRef = useRef<(source?: 'foreground' | 'manual' | 'on_demand', requestId?: string | null) => Promise<boolean>>(async () => false);

  useEffect(() => {
    if (user?.id) {
      void setTrackingMeta('active_user_id', String(user.id));
    }
  }, [user?.id]);

  useEffect(() => {
    if (user?.location_config) {
      setConfig(user.location_config);
      if (user.location_config.tracking_interval_seconds) {
        void setTrackingMeta(INTERVAL_SEC_META_KEY, String(user.location_config.tracking_interval_seconds));
      }
      void setTrackingMeta(
        WORKING_HOURS_META_KEY,
        JSON.stringify({
          working_hours_only: user.location_config.working_hours_only ?? 1,
          working_hours_start: user.location_config.working_hours_start ?? '09:30',
          working_hours_end: user.location_config.working_hours_end ?? '18:30',
          working_days: user.location_config.working_days ?? 'Mon,Tue,Wed,Thu,Fri,Sat',
          working_hours_status: user.location_config.working_hours_status ?? null,
        })
      );
    }
  }, [user?.location_config]);

  const handleServerConfigUpdate = useCallback((cfg: LocationTrackingConfig) => {
    if (cfg.tracking_interval_seconds) {
      void setTrackingMeta(INTERVAL_SEC_META_KEY, String(cfg.tracking_interval_seconds));
    }
    void setTrackingMeta(
      WORKING_HOURS_META_KEY,
      JSON.stringify({
        working_hours_only: cfg.working_hours_only ?? 1,
        working_hours_start: cfg.working_hours_start ?? '09:30',
        working_hours_end: cfg.working_hours_end ?? '18:30',
        working_days: cfg.working_days ?? 'Mon,Tue,Wed,Thu,Fri,Sat',
        working_hours_status: cfg.working_hours_status ?? null,
      })
    );
    setConfig((prev) =>
      prev.tracking_interval_seconds === cfg.tracking_interval_seconds &&
      prev.min_distance_meters === cfg.min_distance_meters &&
      prev.require_background === cfg.require_background &&
      (prev.gps_mandatory ?? 1) === (cfg.gps_mandatory ?? 1) &&
      (prev.working_hours_only ?? 1) === (cfg.working_hours_only ?? 1) &&
      (prev.working_hours_start ?? '09:30') === (cfg.working_hours_start ?? '09:30') &&
      (prev.working_hours_end ?? '18:30') === (cfg.working_hours_end ?? '18:30') &&
      (prev.working_days ?? 'Mon,Tue,Wed,Thu,Fri,Sat') === (cfg.working_days ?? 'Mon,Tue,Wed,Thu,Fri,Sat') &&
      (prev.working_hours_status?.reason ?? 'ok') === (cfg.working_hours_status?.reason ?? 'ok') &&
      (prev.working_hours_status?.window_start ?? '') === (cfg.working_hours_status?.window_start ?? '') &&
      (prev.working_hours_status?.window_end ?? '') === (cfg.working_hours_status?.window_end ?? '') &&
      (prev.working_hours_status?.working_days ?? '') === (cfg.working_hours_status?.working_days ?? '') &&
      prev.tracking_enabled === cfg.tracking_enabled &&
      prev.user_override_interval_seconds === cfg.user_override_interval_seconds
        ? prev
        : cfg
    );

    const pendingId = cfg.pending_ping_request?.request_id;
    if (pendingId && !fulfilledReqIdsRef.current.has(pendingId)) {
      fulfilledReqIdsRef.current.add(pendingId);
      void captureNowRef.current('on_demand', pendingId);
    }
  }, []);

  const syncNow = useCallback(async () => {
    if (!user?.id || Platform.OS === 'web') return;
    setSyncing(true);
    try {
      const res = await flushTrackingQueueForUser(user.id);
      setOfflineQueueCount(res.pendingCount);
      setSyncedQueueCount(res.syncedTotalCount);
      if (res.syncedCount > 0) {
        setLastSyncAt(formatMySqlDateTime(Date.now()));
        if (res.lastSyncedPoint && socketRef.current?.connected) {
          socketRef.current.emit('location:report', {
            point: res.lastSyncedPoint,
            requestId: res.lastSyncedPoint.request_id || null,
          });
        }
      }
      if (res.config) {
        handleServerConfigUpdate(res.config);
      }
    } finally {
      setSyncing(false);
    }
  }, [user?.id, handleServerConfigUpdate]);

  const refreshStatus = useCallback(async () => {
    if (Platform.OS === 'web') {
      setServicesEnabled(true);
      setFgPermission('granted');
      setBgPermission('granted');
      setIsChecking(false);
      return;
    }

    try {
      const [svc, fg, bg] = await Promise.all([
        Location.hasServicesEnabledAsync(),
        Location.getForegroundPermissionsAsync(),
        Location.getBackgroundPermissionsAsync().catch(() => ({
          status: 'undetermined' as const,
          canAskAgain: true,
        })),
      ]);

      const fgState = fg.status === 'granted' ? 'granted' : fg.status === 'denied' ? 'denied' : 'undetermined';
      const bgState = bg.status === 'granted' ? 'granted' : bg.status === 'denied' ? 'denied' : 'undetermined';

      setServicesEnabled(Boolean(svc));
      setFgPermission(fgState);
      setFgCanAskAgain(fg.canAskAgain ?? true);
      setBgPermission(bgState);
      setBgCanAskAgain(bg.canAskAgain ?? true);

      if (user?.id) {
        await migrateLegacyOfflineQueue(user.id);
        await persistTransitionEvent(user.id, Boolean(svc), fgState === 'granted', bgState === 'granted');
        const counts = await getQueueStatusCounts(user.id);
        setOfflineQueueCount(counts.notSyncedCount);
        setSyncedQueueCount(counts.syncedCount);
      }
    } catch {
      setServicesEnabled(false);
    } finally {
      setIsChecking(false);
    }
  }, [user?.id]);

  const syncServerConfig = useCallback(async () => {
    if (!user?.id) return;
    try {
      const res = await apiFetch('/location-tracking?action=config');
      if (res?.success && res.config) {
        handleServerConfigUpdate(res.config);
      }
    } catch {
      // ignore offline
    }
  }, [user?.id, handleServerConfigUpdate]);

  const isWhileUsingOnly = Platform.OS !== 'web' && fgPermission === 'granted' && bgPermission !== 'granted';
  const permissionMode: 'always' | 'while_using' | 'denied' =
    Platform.OS === 'web'
      ? 'always'
      : !servicesEnabled
        ? 'denied'
        : bgPermission === 'granted'
          ? 'always'
          : fgPermission === 'granted'
            ? 'while_using'
            : 'denied';

  // Evaluate working-hours window (re-evaluated automatically as clockTick changes)
  const whEval = React.useMemo(() => {
    void clockTick;
    return evaluateClientWorkingHours(config, new Date());
  }, [config, clockTick]);
  const withinWorkingHours = whEval.allowed;
  const workingHoursReason = whEval.reason;

  const isGpsMandatory = config.gps_mandatory !== 0;
  const isGateBlocked =
    Boolean(user) &&
    Platform.OS !== 'web' &&
    !isChecking &&
    isGpsMandatory &&
    withinWorkingHours &&
    (!servicesEnabled ||
      fgPermission !== 'granted' ||
      (!isExpoGo && config.require_background === 1 && bgPermission !== 'granted'));

  // Push live permission + GPS hardware status to server (or flush queued status events when back online)
  useEffect(() => {
    if (!user?.id || Platform.OS === 'web' || isChecking) return;
    getDeviceIdentity()
      .catch(() => null)
      .then((dev) =>
        apiFetch('/location-tracking?action=permission-status', {
          method: 'POST',
          body: JSON.stringify({
            permission_mode: permissionMode,
            services_enabled: servicesEnabled ? 1 : 0,
            device_id: dev?.deviceId || '',
            device_name: dev?.deviceName || '',
          }),
        })
      )
      .catch(() => {});
    void syncNow();
  }, [user?.id, permissionMode, servicesEnabled, isChecking, syncNow]);

  useEffect(() => {
    void refreshStatus();
    if (user?.id) {
      void syncServerConfig();
      void syncNow();
    }

    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void refreshStatus();
        if (user?.id) {
          void syncServerConfig();
          void syncNow();
        }
      }
    });
    return () => sub.remove();
  }, [refreshStatus, syncServerConfig, syncNow, user?.id]);

  // Foreground 10s heartbeat for admin config + 20s automatic offline queue drain when pending rows exist
  useEffect(() => {
    if (!user?.id || Platform.OS === 'web') return;
    const cfgTimer = setInterval(() => {
      if (AppState.currentState === 'active') {
        void syncServerConfig();
      }
    }, 10000);

    const flushTimer = setInterval(async () => {
      if (AppState.currentState === 'active') {
        const pending = await getPendingPointCount(user.id);
        setOfflineQueueCount(pending);
        if (pending > 0) {
          void syncNow();
        }
      }
    }, 15000);

    return () => {
      clearInterval(cfgTimer);
      clearInterval(flushTimer);
    };
  }, [user?.id, syncServerConfig, syncNow]);

  // Real-time Socket.io listener + instant offline flush on network reconnect
  useEffect(() => {
    if (!user?.id || Platform.OS === 'web') {
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
      return;
    }

    let mounted = true;
    void getStorageItem('crm_token').then((token) => {
      if (!mounted || !token) return;
      const sock = io(getDefaultSocketUrl(), {
        auth: { token },
        transports: ['websocket', 'polling'],
        reconnection: true,
        reconnectionDelay: 3000,
      });
      socketRef.current = sock;
      sock.on('connect', () => {
        void syncNow();
      });
      sock.on('location:ping-requested', (payload: any) => {
        const reqId = payload?.requestId ? String(payload.requestId) : `sock_${Date.now()}`;
        if (!fulfilledReqIdsRef.current.has(reqId)) {
          fulfilledReqIdsRef.current.add(reqId);
          void captureNowRef.current('on_demand', payload?.requestId || null);
        }
      });
      sock.on('location:config-updated', () => {
        void syncServerConfig();
        void refreshStatus();
      });
    });

    return () => {
      mounted = false;
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
    };
  }, [user?.id, syncNow, syncServerConfig, refreshStatus]);

  // Continuous watchdog while signed in: locks app within ~3s if GPS/permissions are disabled mid-session
  useEffect(() => {
    if (!user?.id || Platform.OS === 'web') return;
    const id = setInterval(() => {
      if (AppState.currentState === 'active') {
        void refreshStatus();
      }
    }, 3000);
    return () => clearInterval(id);
  }, [user?.id, refreshStatus]);

  const openOsSettings = useCallback(async () => {
    try {
      await Linking.openSettings();
    } catch {
      // ignore
    }
  }, []);

  const enableGps = useCallback(async () => {
    if (Platform.OS === 'android') {
      try {
        await Location.enableNetworkProviderAsync();
      } catch {
        // ignore decline
      }
      await refreshStatus();
      const stillOff = !(await Location.hasServicesEnabledAsync().catch(() => false));
      if (stillOff) {
        await openOsSettings();
      }
      return;
    }
    await openOsSettings();
  }, [refreshStatus, openOsSettings]);

  const requestForeground = useCallback(async () => {
    if (Platform.OS === 'web') return;
    try {
      const res = await Location.requestForegroundPermissionsAsync();
      await refreshStatus();
      if (res.status !== 'granted' && !res.canAskAgain) {
        await openOsSettings();
      }
    } catch {
      await openOsSettings();
    }
  }, [refreshStatus, openOsSettings]);

  const requestBackground = useCallback(async () => {
    if (Platform.OS === 'web') return;
    try {
      const fg = await Location.getForegroundPermissionsAsync();
      if (fg.status !== 'granted') {
        const reqFg = await Location.requestForegroundPermissionsAsync();
        if (reqFg.status !== 'granted') {
          await refreshStatus();
          if (!reqFg.canAskAgain) await openOsSettings();
          return;
        }
      }
      const curBg = await Location.getBackgroundPermissionsAsync().catch(() => null);
      if (curBg && curBg.status !== 'granted' && !curBg.canAskAgain) {
        await openOsSettings();
        return;
      }
      const res = await Location.requestBackgroundPermissionsAsync();
      await refreshStatus();
      if (res.status !== 'granted') {
        await openOsSettings();
      }
    } catch {
      await openOsSettings();
    }
  }, [refreshStatus, openOsSettings]);

  const resolveOptionalAddress = useCallback(async (lat: number, lng: number): Promise<string | null> => {
    const cached = lastGeoAddressRef.current;
    if (cached) {
      const dLat = Math.abs(cached.lat - lat);
      const dLng = Math.abs(cached.lng - lng);
      if (dLat < 0.001 && dLng < 0.001) {
        return cached.address;
      }
    }
    try {
      const list = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lng });
      if (list && list[0]) {
        const p = list[0];
        const parts = [p.name, p.street, p.district || p.subregion, p.city].filter(Boolean);
        const addr = parts.slice(0, 3).join(', ').slice(0, 220);
        if (addr) {
          lastGeoAddressRef.current = { lat, lng, address: addr };
          return addr;
        }
      }
    } catch {
      // ignore offline
    }
    return null;
  }, []);

  const recordLocationObject = useCallback(
    async (
      loc: Location.LocationObject,
      source: 'foreground' | 'manual' | 'on_demand',
      requestId: string | null = null
    ) => {
      if (!user?.id) return false;
      if (Math.abs(loc.coords.latitude) < 0.0001 && Math.abs(loc.coords.longitude) < 0.0001) {
        return false;
      }
      const now = Date.now();
      const tsMs = loc.timestamp || now;
      const bgNow = await Location.getBackgroundPermissionsAsync().catch(() => null);
      const currentPermMode: 'always' | 'while_using' =
        bgNow?.status === 'granted' ? 'always' : 'while_using';

      if (source === 'foreground') {
        const prevMeta = await readLastSentMeta();
        const intervalMs = Math.max(15000, (config.tracking_interval_seconds || 300) * 1000);
        const acc = loc.coords.accuracy ?? null;
        const spd = loc.coords.speed ?? 0;
        if (prevMeta) {
          const distM = haversineMeters(prevMeta.lat, prevMeta.lng, loc.coords.latitude, loc.coords.longitude);
          if (acc !== null && acc > 80 && spd < 0.8 && distM >= 25 && Math.abs(now - prevMeta.tsMs) < intervalMs) {
            return false;
          }
          if (Math.abs(now - prevMeta.tsMs) < Math.max(10000, intervalMs * 0.65) && distM < 20) {
            return true;
          }
        }
      }

      const addr = await resolveOptionalAddress(loc.coords.latitude, loc.coords.longitude);
      const queuedItem: QueuedPointInput = {
        latitude: loc.coords.latitude,
        longitude: loc.coords.longitude,
        accuracy: loc.coords.accuracy ?? null,
        altitude: loc.coords.altitude ?? null,
        speed: loc.coords.speed ?? null,
        heading: loc.coords.heading ?? null,
        address: addr,
        source,
        request_id: requestId,
        app_state: AppState.currentState || 'active',
        device_os: Platform.OS,
        permission_mode: currentPermMode,
        captured_at: new Date(tsMs).toISOString(),
        ts_ms: tsMs,
      };

      const displayPoint: CapturedPoint = {
        ...queuedItem,
      };
      setLastPoint(displayPoint);
      lastUploadMsRef.current = now;
      await writeLastSentMeta({
        tsMs: now,
        lat: loc.coords.latitude,
        lng: loc.coords.longitude,
        addr,
        intervalMs: Math.max(15000, (config.tracking_interval_seconds || 300) * 1000),
      });

      // Persist immediately in local App SQLite DB (sync_status = 'not_sync'), then drain chronologically
      const pendingBeforeFlush = await enqueueLocationPoints(user.id, [queuedItem]);
      setOfflineQueueCount(pendingBeforeFlush);

      const syncRes = await flushTrackingQueueForUser(user.id);
      setOfflineQueueCount(syncRes.pendingCount);
      setSyncedQueueCount(syncRes.syncedTotalCount);

      if (syncRes.syncedCount > 0) {
        setLastSyncAt(formatMySqlDateTime(tsMs));
        if (socketRef.current?.connected) {
          socketRef.current.emit('location:report', { point: displayPoint, requestId });
        }
      }
      if (syncRes.config) {
        handleServerConfigUpdate(syncRes.config);
      }
      return syncRes.pendingCount === 0;
    },
    [user?.id, resolveOptionalAddress, handleServerConfigUpdate, config.tracking_interval_seconds]
  );

  const captureNow = useCallback(
    async (
      source: 'foreground' | 'manual' | 'on_demand' = 'manual',
      requestId: string | null = null
    ): Promise<boolean> => {
      if (!user?.id || Platform.OS === 'web') return false;
      setCapturing(true);
      try {
        const svc = await Location.hasServicesEnabledAsync();
        const fg = await Location.getForegroundPermissionsAsync();
        if (!svc || fg.status !== 'granted') {
          await refreshStatus();
          return false;
        }
        let pos: Location.LocationObject | null = null;
        try {
          pos = await Location.getCurrentPositionAsync({
            accuracy:
              source === 'on_demand' || source === 'manual'
                ? Location.Accuracy.BestForNavigation
                : Location.Accuracy.High,
          });
        } catch {
          pos = await Location.getLastKnownPositionAsync({ maxAge: 90000, requiredAccuracy: 250 }).catch(() => null);
        }
        if (!pos) return false;
        return await recordLocationObject(pos, source, requestId);
      } catch {
        return false;
      } finally {
        setCapturing(false);
      }
    },
    [user?.id, refreshStatus, recordLocationObject]
  );

  useEffect(() => {
    captureNowRef.current = captureNow;
  }, [captureNow]);

  // Foreground capture runs whenever GPS ON + foreground granted + within working hours,
  // while background service starts cleanly whenever Always permission is granted.
  const canCaptureForeground =
    Boolean(user?.id) &&
    Platform.OS !== 'web' &&
    servicesEnabled &&
    fgPermission === 'granted' &&
    config.tracking_enabled !== 0 &&
    withinWorkingHours;

  useEffect(() => {
    if (!canCaptureForeground) {
      if (watchSubRef.current) {
        watchSubRef.current.remove();
        watchSubRef.current = null;
      }
      if (Platform.OS !== 'web') {
        Location.hasStartedLocationUpdatesAsync(BG_LOCATION_TASK)
          .then((started) => {
            if (started) return Location.stopLocationUpdatesAsync(BG_LOCATION_TASK);
          })
          .catch(() => {});
      }
      return;
    }

    const intervalMs = Math.max(15000, (config.tracking_interval_seconds || 300) * 1000);

    void setTrackingMeta(INTERVAL_SEC_META_KEY, String(Math.round(intervalMs / 1000)));
    void readLastSentMeta().then((m) => {
      if (m) {
        void writeLastSentMeta({ ...m, intervalMs });
      }
    });

    void captureNow('foreground');

    const timer = setInterval(() => {
      void captureNow('foreground');
    }, intervalMs);

    let cancelled = false;
    Location.watchPositionAsync(
      {
        accuracy: Location.Accuracy.High,
        timeInterval: intervalMs,
        distanceInterval: 0,
      },
      (loc) => {
        if (cancelled) return;
        const elapsed = Date.now() - lastUploadMsRef.current;
        if (elapsed >= Math.max(10000, intervalMs * 0.7)) {
          void recordLocationObject(loc, 'foreground');
        }
      }
    )
      .then((sub) => {
        if (cancelled) sub.remove();
        else watchSubRef.current = sub;
      })
      .catch(() => {});

    if (bgPermission === 'granted') {
      // Use distanceInterval: 0 & deferredUpdatesInterval: 0 so OS always delivers interval fixes (e.g. every 30s) even when stationary or in slow traffic
      Location.startLocationUpdatesAsync(BG_LOCATION_TASK, {
        accuracy: Location.Accuracy.High,
        timeInterval: intervalMs,
        distanceInterval: 0,
        deferredUpdatesInterval: 0,
        pausesUpdatesAutomatically: false,
        showsBackgroundLocationIndicator: true,
        foregroundService: {
          notificationTitle: 'Dhurandhar ERP Tracking Active',
          notificationBody: `Capturing GPS every ${
            config.tracking_interval_seconds >= 60
              ? `${Math.round(config.tracking_interval_seconds / 60)} min`
              : `${config.tracking_interval_seconds} sec`
          } (SQLite auto-sync)`,
        },
      }).catch(() => {});
    }

    return () => {
      cancelled = true;
      clearInterval(timer);
      if (watchSubRef.current) {
        watchSubRef.current.remove();
        watchSubRef.current = null;
      }
    };
  }, [
    canCaptureForeground,
    bgPermission,
    config.tracking_interval_seconds,
    config.min_distance_meters,
    captureNow,
    recordLocationObject,
  ]);

  useEffect(() => {
    if (user?.id || Platform.OS === 'web') return;
    Location.hasStartedLocationUpdatesAsync(BG_LOCATION_TASK)
      .then((started) => {
        if (started) return Location.stopLocationUpdatesAsync(BG_LOCATION_TASK);
      })
      .catch(() => {});
  }, [user?.id]);

  const updateServerConfig = useCallback(
    async (next: Partial<LocationTrackingConfig>): Promise<boolean> => {
      try {
        const res = await apiFetch('/location-tracking?action=config', {
          method: 'POST',
          body: JSON.stringify({
            tracking_interval_seconds: next.tracking_interval_seconds ?? config.tracking_interval_seconds,
            min_distance_meters: next.min_distance_meters ?? config.min_distance_meters,
            require_background: next.require_background ?? config.require_background,
            gps_mandatory: next.gps_mandatory ?? config.gps_mandatory ?? 1,
            working_hours_only: next.working_hours_only ?? config.working_hours_only ?? 1,
            working_hours_start: next.working_hours_start ?? config.working_hours_start ?? '09:30',
            working_hours_end: next.working_hours_end ?? config.working_hours_end ?? '18:30',
            working_days: next.working_days ?? config.working_days ?? 'Mon,Tue,Wed,Thu,Fri,Sat',
          }),
        });
        if (res?.success && res.config) {
          handleServerConfigUpdate(res.config);
          return true;
        }
      } catch {
        // ignore
      }
      return false;
    },
    [config, handleServerConfigUpdate]
  );

  const updateUserSchedule = useCallback(
    async (
      targetUserId: number,
      payload: {
        tracking_interval_seconds?: number | null;
        min_distance_meters?: number | null;
        tracking_enabled?: number;
      }
    ): Promise<boolean> => {
      try {
        const res = await apiFetch('/location-tracking?action=user-config', {
          method: 'POST',
          body: JSON.stringify({ user_id: targetUserId, ...payload }),
        });
        if (res?.success) {
          if (targetUserId === user?.id && res.config) {
            handleServerConfigUpdate(res.config);
          }
          return true;
        }
      } catch {
        // ignore
      }
      return false;
    },
    [user?.id, handleServerConfigUpdate]
  );

  const emitSocketPingRequest = useCallback((targetUserId: number, requestId: string) => {
    if (socketRef.current?.connected) {
      socketRef.current.emit('location:request-ping', { targetUserId, requestId });
    }
  }, []);

  return (
    <LocationTrackingContext.Provider
      value={{
        servicesEnabled,
        fgPermission,
        fgCanAskAgain,
        bgPermission,
        bgCanAskAgain,
        isWhileUsingOnly,
        permissionMode,
        isExpoGo,
        isGateBlocked,
        withinWorkingHours,
        workingHoursReason,
        isChecking,
        config,
        lastPoint,
        lastSyncAt,
        offlineQueueCount,
        syncedQueueCount,
        capturing,
        syncing,
        refreshStatus,
        syncServerConfig,
        enableGps,
        requestForeground,
        requestBackground,
        openOsSettings,
        captureNow,
        syncNow,
        updateServerConfig,
        updateUserSchedule,
        emitSocketPingRequest,
      }}
    >
      {children}
    </LocationTrackingContext.Provider>
  );
};
