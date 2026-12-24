import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  Switch,
} from 'react-native';
import {
  MapPin,
  Navigation,
  RefreshCw,
  Sliders,
  Users,
  Route,
  Clock,
  CheckCircle2,
  Crosshair,
  Gauge,
  Coffee,
  X,
} from 'lucide-react-native';
import { apiFetch } from '../../../src/api/client';
import { useAuth } from '../../../src/context/AuthContext';
import { useTheme } from '../../../src/context/ThemeContext';
import { useI18n } from '../../../src/i18n/I18nContext';
import { useLocationTracking } from '../../../src/context/LocationTrackingContext';
import {
  Card,
  Badge,
  Button,
  FieldInput,
  KpiCard,
  SegmentedControl,
  KeyboardModal,
} from '../../../src/components/ui/Primitives';
import {
  TrackingMapWebView,
  MapMarkerItem,
  TrailPointItem,
  TrailStopItem,
} from '../../../src/components/location/TrackingMapWebView';
import { getLocalDateString } from '../../../src/constants/hrms';
import { notify } from '../../../src/utils/feedback';

const INTERVAL_PRESETS = [
  { seconds: 30, label: '30 sec' },
  { seconds: 60, label: '1 min' },
  { seconds: 120, label: '2 min' },
  { seconds: 300, label: '5 min' },
  { seconds: 600, label: '10 min' },
  { seconds: 900, label: '15 min' },
  { seconds: 1800, label: '30 min' },
];

function formatPingSummary(storedCount: unknown, totalCount: unknown): string {
  const stored = Math.max(0, Number(storedCount || 0));
  const total = Math.max(stored, Number(totalCount || 0));
  return total > stored ? `${stored} (${total}x)` : String(stored);
}

function getTrailPointDwell(pt: any): { hbCount: number; endTime: string } | null {
  const hbCount = Math.max(1, Number(pt?.heartbeat_count || 1));
  if (hbCount <= 1 || !pt?.dwell_until) return null;
  return { hbCount, endTime: String(pt.dwell_until).slice(11, 19) };
}

export default function TrackingMapScreen() {
  const { user } = useAuth();
  const { colors } = useTheme();
  const { t } = useI18n();
  const {
    config,
    lastPoint,
    lastSyncAt,
    offlineQueueCount,
    syncedQueueCount,
    capturing,
    syncing,
    captureNow,
    syncNow,
    updateServerConfig,
    updateUserSchedule,
    emitSocketPingRequest,
  } = useLocationTracking();

  const isManager = ['Admin', 'Manager', 'Superadmin'].includes(user?.role || '');

  const [mode, setMode] = useState<'live' | 'trail'>('live');
  const [tileStyle, setTileStyle] = useState<'clean' | 'osm' | 'satellite'>('clean');
  const [routeMode, setRouteMode] = useState<'road' | 'direct'>('road');
  const [viewFormat, setViewFormat] = useState<'table' | 'cards'>('table');
  const [date, setDate] = useState(getLocalDateString());
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [usersList, setUsersList] = useState<any[]>([]);
  const [selectedRowKey, setSelectedRowKey] = useState<string | null>(null);
  const [trailPoints, setTrailPoints] = useState<TrailPointItem[]>([]);
  const [trailStops, setTrailStops] = useState<TrailStopItem[]>([]);
  const [loadingTrail, setLoadingTrail] = useState(false);
  const [trailSummary, setTrailSummary] = useState({
    distance_km: 0,
    ping_count: 0,
    travel_minutes: 0,
    stop_minutes: 0,
    max_speed_kmh: 0,
    avg_speed_kmh: 0,
  });
  const [focusPoint, setFocusPoint] = useState<{ latitude: number; longitude: number; zoom?: number } | null>(null);
  const [recenterSeq, setRecenterSeq] = useState(0);
  const trailReqIdRef = useRef(0);

  // Modals
  const [userPickerOpen, setUserPickerOpen] = useState(false);
  const [configOpen, setConfigOpen] = useState(false);
  const [draftInterval, setDraftInterval] = useState('300');
  const [draftDistance, setDraftDistance] = useState('25');
  const [draftBg, setDraftBg] = useState(true);
  const [draftMandatory, setDraftMandatory] = useState(true);
  const [draftWorkingHoursOnly, setDraftWorkingHoursOnly] = useState(true);
  const [draftStartHm, setDraftStartHm] = useState('09:30');
  const [draftEndHm, setDraftEndHm] = useState('18:30');
  const [draftWorkingDays, setDraftWorkingDays] = useState('Mon,Tue,Wed,Thu,Fri,Sat');
  const [savingConfig, setSavingConfig] = useState(false);

  // Per-User Schedule Modal
  const [schedUser, setSchedUser] = useState<any | null>(null);
  const [userIntervalDraft, setUserIntervalDraft] = useState('');
  const [userDistDraft, setUserDistDraft] = useState('');
  const [userEnabledDraft, setUserEnabledDraft] = useState(true);
  const [savingUserSched, setSavingUserSched] = useState(false);

  // On-Demand Ping Request State
  const [pingingUid, setPingingUid] = useState<number | null>(null);
  const pingPollRef = useRef<any>(null);

  useEffect(() => {
    setDraftInterval(String(config.tenant_default_interval_seconds || config.tracking_interval_seconds || 300));
    setDraftDistance(String(config.min_distance_meters ?? 25));
    setDraftBg(config.require_background === 1);
    setDraftMandatory(config.gps_mandatory !== 0);
    setDraftWorkingHoursOnly(config.working_hours_only !== 0);
    setDraftStartHm(config.working_hours_start || '09:30');
    setDraftEndHm(config.working_hours_end || '18:30');
    setDraftWorkingDays(config.working_days || 'Mon,Tue,Wed,Thu,Fri,Sat');
  }, [config]);

  useEffect(() => {
    return () => {
      if (pingPollRef.current) clearInterval(pingPollRef.current);
    };
  }, []);

  const rowKeyOf = (u: any) => (u?.row_key ? String(u.row_key) : u?.id ? `${u.id}:${u.device_id || ''}` : '');

  const loadLatest = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch(`/location-tracking?action=latest&date=${encodeURIComponent(date)}`);
      if (res?.success && Array.isArray(res.users)) {
        setUsersList(res.users);
        setSelectedRowKey((prev) => {
          if (prev && res.users.some((u: any) => rowKeyOf(u) === prev)) return prev;
          return rowKeyOf(res.users[0]) || (user?.id ? `${user.id}:` : null);
        });
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [date, user?.id]);

  const loadTrail = useCallback(async (uid: number | null, devId: string, d: string) => {
    if (!uid) return;
    const reqId = ++trailReqIdRef.current;
    setLoadingTrail(true);
    setTrailPoints([]);
    setTrailStops([]);
    setTrailSummary({
      distance_km: 0,
      ping_count: 0,
      travel_minutes: 0,
      stop_minutes: 0,
      max_speed_kmh: 0,
      avg_speed_kmh: 0,
    });
    try {
      const devParam = devId ? `&device_id=${encodeURIComponent(devId)}` : '';
      const res = await apiFetch(`/location-tracking?action=trail&user_id=${uid}${devParam}&date=${encodeURIComponent(d)}`);
      if (reqId !== trailReqIdRef.current) return;
      if (res?.success) {
        setTrailPoints(Array.isArray(res.points) ? res.points : []);
        setTrailStops(Array.isArray(res.stops) ? res.stops : []);
        setTrailSummary({
          distance_km: Number(res.distance_km || 0),
          ping_count: Number(res.ping_count || 0),
          travel_minutes: Number(res.travel_minutes || 0),
          stop_minutes: Number(res.stop_minutes || 0),
          max_speed_kmh: Number(res.max_speed_kmh || 0),
          avg_speed_kmh: Number(res.avg_speed_kmh || 0),
        });
      }
    } catch {
      // ignore
    } finally {
      if (reqId === trailReqIdRef.current) {
        setLoadingTrail(false);
      }
    }
  }, []);

  const selectedUser = usersList.find((u) => rowKeyOf(u) === selectedRowKey);
  const selectedUserId = selectedUser?.id ?? null;
  const selectedDeviceId = selectedUser?.device_id ?? '';

  useEffect(() => {
    loadLatest();
  }, [loadLatest]);

  useEffect(() => {
    if (mode === 'trail' && selectedUserId) {
      loadTrail(selectedUserId, selectedDeviceId, date);
    }
  }, [mode, selectedUserId, selectedDeviceId, date, loadTrail]);

  const formatInterval = (secs: number) =>
    secs < 60 ? `${secs}s` : secs % 60 === 0 ? `${secs / 60} min` : `${Math.round(secs / 60)}m`;

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return usersList;
    return usersList.filter((u) =>
      `${u.first_name || ''} ${u.last_name || ''} ${u.device_name || ''} ${u.device_label || ''} ${u.role || ''} ${u.address || ''}`
        .toLowerCase()
        .includes(q)
    );
  }, [usersList, search]);

  const liveMarkers: MapMarkerItem[] = useMemo(
    () =>
      filteredUsers
        .filter((u) => u.latitude != null && u.longitude != null)
        .map((u) => ({
          id: u.id,
          title: `${u.first_name || ''} ${u.last_name || ''}${u.device_label ? ` - ${u.device_label}` : ''}`.trim() || u.email,
          subtitle: u.role,
          latitude: Number(u.latitude),
          longitude: Number(u.longitude),
          isLive: Boolean(u.is_live),
          capturedAt: u.captured_at,
          accuracy: u.accuracy,
          distanceKm: u.distance_today_km,
          speedKmh: u.speed_kmh,
          intervalLabel: u.tracking_enabled === 0 ? t('Paused') : formatInterval(Number(u.tracking_interval_seconds || 300)),
        })),
    [filteredUsers]
  );

  const liveCount = usersList.filter((u) => u.is_live).length;
  const locatedCount = usersList.filter((u) => u.latitude != null).length;

  const handleCaptureNow = async () => {
    const ok = await captureNow('manual');
    if (ok) {
      notify('Location Captured', 'Live GPS coordinates synced cleanly.');
      loadLatest();
      if (mode === 'trail' && selectedUserId) loadTrail(selectedUserId, selectedDeviceId, date);
    } else {
      notify('Pending Sync', 'GPS recorded offline and queued for automatic upload.');
    }
  };

  const handleRequestUserPing = async (targetUser: any) => {
    if (!targetUser?.id) return;
    if (pingPollRef.current) clearInterval(pingPollRef.current);

    setPingingUid(targetUser.id);
    setSelectedRowKey(rowKeyOf(targetUser));
    try {
      const res = await apiFetch('/location-tracking?action=request-ping', {
        method: 'POST',
        body: JSON.stringify({ user_id: targetUser.id }),
      });
      if (!res?.success) {
        notify('Error', res?.error || 'Could not request live location.');
        setPingingUid(null);
        return;
      }

      emitSocketPingRequest(targetUser.id, res.request_id);

      let attempts = 0;
      pingPollRef.current = setInterval(async () => {
        attempts++;
        try {
          const poll = await apiFetch(
            `/location-tracking?action=ping-status&user_id=${targetUser.id}&request_id=${encodeURIComponent(res.request_id)}`
          );
          if (poll?.success && poll.fulfilled && poll.point) {
            clearInterval(pingPollRef.current);
            pingPollRef.current = null;
            setPingingUid(null);
            setFocusPoint({
              latitude: Number(poll.point.latitude),
              longitude: Number(poll.point.longitude),
              zoom: 16,
            });
            notify(
              'Live GPS Received',
              `${targetUser.first_name}: ${poll.point.address || `${Number(poll.point.latitude).toFixed(5)}, ${Number(poll.point.longitude).toFixed(5)}`}`
            );
            loadLatest();
            if (mode === 'trail') loadTrail(targetUser.id, targetUser.device_id || '', date);
            return;
          }
        } catch {
          // ignore
        }
        if (attempts >= 12) {
          clearInterval(pingPollRef.current);
          pingPollRef.current = null;
          setPingingUid(null);
          notify('Queued', 'Device did not reply in 24s; request remains queued for next sync.');
        }
      }, 2000);
    } catch (err: any) {
      setPingingUid(null);
      notify('Error', err?.message || 'Network error.');
    }
  };

  const openUserScheduleModal = (u: any) => {
    setSchedUser(u);
    setUserIntervalDraft(u.user_override_interval_seconds ? String(u.user_override_interval_seconds) : '');
    setUserDistDraft(u.min_distance_meters != null ? String(u.min_distance_meters) : '');
    setUserEnabledDraft(u.tracking_enabled !== 0);
  };

  const handleSaveUserSchedule = async () => {
    if (!schedUser) return;
    setSavingUserSched(true);
    try {
      const secs = userIntervalDraft.trim() ? Math.max(15, parseInt(userIntervalDraft, 10) || 300) : null;
      const dist = userDistDraft.trim() ? Math.max(0, parseInt(userDistDraft, 10) || 0) : null;
      const ok = await updateUserSchedule(schedUser.id, {
        tracking_interval_seconds: secs,
        min_distance_meters: dist,
        tracking_enabled: userEnabledDraft ? 1 : 0,
      });
      if (ok) {
        notify('Saved', `${t('User tracking schedule saved cleanly.')} (${schedUser.first_name})`);
        setSchedUser(null);
        loadLatest();
      } else {
        notify('Error', 'Could not update user schedule.');
      }
    } finally {
      setSavingUserSched(false);
    }
  };

  const handleSaveConfig = async () => {
    const secs = Math.max(15, parseInt(draftInterval, 10) || 300);
    const dist = Math.max(0, parseInt(draftDistance, 10) || 0);
    setSavingConfig(true);
    try {
      const ok = await updateServerConfig({
        tracking_interval_seconds: secs,
        min_distance_meters: dist,
        require_background: draftBg ? 1 : 0,
        gps_mandatory: draftMandatory ? 1 : 0,
        working_hours_only: draftWorkingHoursOnly ? 1 : 0,
        working_hours_start: /^\d{2}:\d{2}$/.test(draftStartHm.trim()) ? draftStartHm.trim() : '09:30',
        working_hours_end: /^\d{2}:\d{2}$/.test(draftEndHm.trim()) ? draftEndHm.trim() : '18:30',
        working_days: draftWorkingDays || 'Mon,Tue,Wed,Thu,Fri,Sat',
      });
      if (ok) {
        notify('Saved', 'Default tracking policy updated.');
        setConfigOpen(false);
        loadLatest();
      } else {
        notify('Error', 'Could not update tracking interval.');
      }
    } finally {
      setSavingConfig(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 36 }}
        refreshControl={
          <RefreshControl
            refreshing={loading}
            onRefresh={() => {
              loadLatest();
              if (mode === 'trail' && selectedUserId) loadTrail(selectedUserId, selectedDeviceId, date);
            }}
          />
        }
      >
        {/* Header */}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text }}>
              {t('Live Location Map')}
            </Text>
            <Text style={{ fontSize: 12, color: colors.textMuted }}>
              {t('Schedule')}: {formatInterval(config.tracking_interval_seconds)} • {config.min_distance_meters}m
              {config.require_background === 0 ? ` • ${t('Foreground Mode OK')}` : ''}
            </Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <Button
              title="Ping"
              loading={capturing}
              style={{ height: 34, paddingHorizontal: 10 }}
              icon={<Navigation size={13} color={colors.primaryText} />}
              onPress={handleCaptureNow}
            />
            {isManager ? (
              <Button
                title="Policy"
                variant="outline"
                style={{ height: 34, paddingHorizontal: 10 }}
                icon={<Sliders size={13} color={colors.text} />}
                onPress={() => setConfigOpen(true)}
              />
            ) : null}
          </View>
        </View>

        {/* Active Device Telemetry Pill */}
        <Card accentColor={colors.accent} style={{ padding: 12, gap: 4 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <CheckCircle2 size={15} color={colors.success} />
              <Text style={{ fontSize: 12.5, fontWeight: '800', color: colors.text }}>
                {t('This Device GPS Active')}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              {offlineQueueCount > 0 ? (
                <TouchableOpacity activeOpacity={0.75} onPress={() => void syncNow()} disabled={syncing}>
                  <Badge label={`${offlineQueueCount} ${t('not_sync')}`} tone="warning" />
                </TouchableOpacity>
              ) : null}
              <Badge label={`${syncedQueueCount} ${t('synced')}`} tone="success" />
            </View>
          </View>
          <Text style={{ fontSize: 11.5, color: colors.textMuted }}>
            {lastPoint
              ? `${lastPoint.latitude.toFixed(5)}, ${lastPoint.longitude.toFixed(5)}${lastPoint.address ? ` • ${lastPoint.address}` : ''}`
              : t('Acquiring latest GPS lock...')}
          </Text>
          {lastSyncAt ? (
            <Text style={{ fontSize: 10.5, color: colors.textSubtle }}>
              {t('Last Synced')}: {lastSyncAt}
            </Text>
          ) : null}
        </Card>

        {/* Precision KPI Grid */}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <KpiCard
            label={isManager ? 'Tracked Team' : 'My Status'}
            value={isManager ? `${locatedCount}/${usersList.length}` : lastPoint ? t('Active') : t('Syncing')}
            badge={isManager ? `${liveCount} ${t('Live')}` : undefined}
            tone="success"
            icon={<Users size={15} color={colors.success} />}
          />
          <KpiCard
            label="Distance Today"
            value={`${mode === 'trail' ? trailSummary.distance_km : selectedUser?.distance_today_km ?? 0} km`}
            subtitle={
              mode === 'trail'
                ? `${formatPingSummary(
                    trailSummary.ping_count,
                    trailPoints.reduce((s, pt: any) => s + Math.max(1, Number(pt.heartbeat_count || 1)), 0)
                  )} ${t('pings')}`
                : `${formatPingSummary(selectedUser?.pings_today, selectedUser?.heartbeats_today)} ${t('pings')}`
            }
            tone="info"
            icon={<Route size={15} color={colors.info} />}
          />
        </View>

        {mode === 'trail' ? (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <KpiCard
              label="Travel vs Stop"
              value={`${trailSummary.travel_minutes}m`}
              subtitle={`${trailSummary.stop_minutes}m ${t('idle')} (${trailStops.length} ${t('stops detected')})`}
              tone="warning"
              icon={<Coffee size={15} color={colors.warning} />}
            />
            <KpiCard
              label="Max / Avg Speed"
              value={`${trailSummary.max_speed_kmh} km/h`}
              subtitle={`${t('Avg')} ${trailSummary.avg_speed_kmh} km/h`}
              tone="purple"
              icon={<Gauge size={15} color={colors.purple} />}
            />
          </View>
        ) : null}

        <SegmentedControl
          options={[
            { key: 'live', label: 'Live Team' },
            { key: 'trail', label: 'Travel Route' },
          ]}
          value={mode}
          onChange={(next) => {
            setFocusPoint(null);
            setMode(next);
          }}
        />

        {/* Map Tile Layer Switcher & Road Route Toggle */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          {(['clean', 'osm', 'satellite'] as const).map((k) => (
            <Button
              key={k}
              title={k === 'clean' ? 'Street Map' : k === 'osm' ? 'OpenStreetMap' : 'Satellite'}
              variant={tileStyle === k ? 'primary' : 'outline'}
              style={{ height: 30, paddingHorizontal: 10 }}
              onPress={() => setTileStyle(k)}
            />
          ))}
          {mode === 'trail' ? (
            <>
              <Button
                title="Road Route"
                variant={routeMode === 'road' ? 'primary' : 'outline'}
                style={{ height: 30, paddingHorizontal: 10 }}
                onPress={() => setRouteMode('road')}
              />
              <Button
                title="Direct GPS"
                variant={routeMode === 'direct' ? 'primary' : 'outline'}
                style={{ height: 30, paddingHorizontal: 10 }}
                onPress={() => setRouteMode('direct')}
              />
            </>
          ) : null}
        </ScrollView>

        {/* Filters */}
        {mode === 'trail' ? (
          <Card style={{ gap: 8, padding: 12 }}>
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
              {isManager ? (
                <TouchableOpacity
                  onPress={() => setUserPickerOpen(true)}
                  style={{
                    flex: 1,
                    height: 38,
                    paddingHorizontal: 12,
                    borderRadius: 10,
                    borderWidth: 1,
                    borderColor: colors.border,
                    backgroundColor: colors.cardMuted,
                    justifyContent: 'center',
                  }}
                >
                  <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.text }} numberOfLines={1}>
                    {selectedUser
                      ? `${selectedUser.first_name} ${selectedUser.last_name}${selectedUser.device_label ? ` - ${selectedUser.device_label}` : ''}`
                      : t('Select Staff Member')}
                  </Text>
                </TouchableOpacity>
              ) : null}
              <View style={{ width: 124 }}>
                <FieldInput value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" style={{ height: 38, fontSize: 12 }} />
              </View>
              <Button
                title=""
                variant="outline"
                style={{ width: 38, height: 38, paddingHorizontal: 0 }}
                icon={<RefreshCw size={14} color={colors.text} />}
                onPress={() => {
                  setFocusPoint(null);
                  loadTrail(selectedUserId, selectedDeviceId, date);
                }}
              />
            </View>
            {isManager && selectedUser ? (
              <Button
                title={pingingUid === selectedUser.id ? t('Pinging Device...') : `${t('Get Live')}: ${selectedUser.first_name}`}
                loading={pingingUid === selectedUser.id}
                style={{ height: 36 }}
                icon={<Crosshair size={14} color={colors.primaryText} />}
                onPress={() => handleRequestUserPing(selectedUser)}
              />
            ) : null}
          </Card>
        ) : (
          <FieldInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search staff name, role, or address..."
          />
        )}

        {/* OpenStreetMap / Leaflet Map */}
        <TrackingMapWebView
          mode={mode}
          markers={liveMarkers}
          trail={trailPoints}
          stops={trailStops}
          tileStyle={tileStyle}
          routeMode={routeMode}
          focusPoint={focusPoint}
          loading={mode === 'trail' && loadingTrail}
          recenterSeq={recenterSeq}
          activeSubject={
            selectedUser
              ? {
                  name: `${selectedUser.first_name || ''} ${selectedUser.last_name || ''}`.trim() || selectedUser.email,
                  subtitle:
                    mode === 'trail'
                      ? `${trailSummary.distance_km} km • ${trailPoints.length} ${t('pings')}`
                      : selectedUser.role,
                  latitude: selectedUser.latitude != null ? Number(selectedUser.latitude) : null,
                  longitude: selectedUser.longitude != null ? Number(selectedUser.longitude) : null,
                  isLive: Boolean(selectedUser.is_live),
                  emptyLabel:
                    mode === 'trail' && !loadingTrail && trailPoints.length === 0
                      ? `${t('No travel logged on')} ${date}`
                      : undefined,
                }
              : null
          }
          height={360}
          isDark={colors.isDark}
        />

        {/* Active Subject Action Strip */}
        {selectedUser ? (
          <Card style={{ padding: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 13, fontWeight: '800', color: colors.text }} numberOfLines={1}>
                {selectedUser.first_name} {selectedUser.last_name}
                {selectedUser.device_label ? ` - ${selectedUser.device_label}` : ''}
              </Text>
              <Text style={{ fontSize: 11, color: colors.textMuted }} numberOfLines={1}>
                {selectedUser.address ||
                  (selectedUser.latitude != null
                    ? `${Number(selectedUser.latitude).toFixed(5)}, ${Number(selectedUser.longitude).toFixed(5)}`
                    : t('Awaiting GPS ping'))}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {mode === 'live' ? (
                <Button
                  title="Travel"
                  style={{ height: 32, paddingHorizontal: 10 }}
                  icon={<Route size={12} color={colors.primaryText} />}
                  onPress={() => {
                    setFocusPoint(null);
                    setMode('trail');
                  }}
                />
              ) : (
                <Button
                  title="Fit Route"
                  variant="outline"
                  style={{ height: 32, paddingHorizontal: 10 }}
                  icon={<Crosshair size={12} color={colors.text} />}
                  onPress={() => {
                    setFocusPoint(null);
                    setRecenterSeq((s) => s + 1);
                  }}
                />
              )}
            </View>
          </Card>
        ) : null}

        <SegmentedControl
          options={[
            { key: 'table', label: 'Table View' },
            { key: 'cards', label: 'Cards View' },
          ]}
          value={viewFormat}
          onChange={setViewFormat}
        />

        {/* Live Team List OR Travel Stops & Breadcrumbs */}
        {mode === 'live' ? (
          <Card style={{ gap: 12 }}>
            <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>
              {isManager ? t('Team Telemetry & Schedules') : t('Recent Position')}
            </Text>
            {filteredUsers.length === 0 ? (
              <Text style={{ fontSize: 12, color: colors.textMuted }}>{t('No matching records.')}</Text>
            ) : viewFormat === 'table' ? (
              <ScrollView horizontal showsHorizontalScrollIndicator>
                <View style={{ minWidth: 640 }}>
                  <View
                    style={{
                      flexDirection: 'row',
                      paddingVertical: 8,
                      paddingHorizontal: 8,
                      borderBottomWidth: 1,
                      borderBottomColor: colors.border,
                      backgroundColor: colors.cardMuted,
                    }}
                  >
                    <Text style={{ width: 150, fontSize: 11, fontWeight: '800', color: colors.textMuted }}>{t('Staff')}</Text>
                    <Text style={{ width: 72, fontSize: 11, fontWeight: '800', color: colors.textMuted }}>{t('Status')}</Text>
                    <Text style={{ width: 68, fontSize: 11, fontWeight: '800', color: colors.textMuted }}>{t('Sched')}</Text>
                    <Text style={{ width: 70, fontSize: 11, fontWeight: '800', color: colors.textMuted }}>{t('Dist')}</Text>
                    <Text style={{ width: 55, fontSize: 11, fontWeight: '800', color: colors.textMuted }}>{t('Pings')}</Text>
                    <Text style={{ width: 220, fontSize: 11, fontWeight: '800', color: colors.textMuted }}>{t('Location')}</Text>
                  </View>
                  {filteredUsers.map((u) => (
                    <TouchableOpacity
                      key={rowKeyOf(u)}
                      onPress={() => {
                        setSelectedRowKey(rowKeyOf(u));
                        if (u.latitude != null && u.longitude != null) {
                          setFocusPoint({ latitude: Number(u.latitude), longitude: Number(u.longitude), zoom: 16 });
                        }
                      }}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        paddingVertical: 9,
                        paddingHorizontal: 8,
                        borderBottomWidth: 1,
                        borderBottomColor: colors.borderSubtle,
                      }}
                    >
                      <View style={{ width: 150, paddingRight: 6 }}>
                        <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }} numberOfLines={1}>
                          {u.first_name} {u.last_name}
                        </Text>
                        <Text style={{ fontSize: 10, color: u.device_label ? colors.accent : colors.textSubtle }} numberOfLines={1}>
                          {u.device_label || u.role}
                        </Text>
                      </View>
                      <View style={{ width: 72 }}>
                        <Badge
                          label={u.latitude == null ? 'No GPS' : u.is_live ? 'Live' : 'Recent'}
                          tone={u.latitude == null ? 'neutral' : u.is_live ? 'success' : 'warning'}
                        />
                      </View>
                      <Text style={{ width: 68, fontSize: 11, color: colors.text }}>
                        {u.tracking_enabled === 0 ? t('Paused') : formatInterval(Number(u.tracking_interval_seconds || 300))}
                      </Text>
                      <Text style={{ width: 70, fontSize: 11.5, fontWeight: '700', color: colors.info }}>
                        {u.distance_today_km} km
                      </Text>
                      <Text style={{ width: 55, fontSize: 11, color: colors.text }}>
                        {formatPingSummary(u.pings_today, u.heartbeats_today)}
                      </Text>
                      <Text style={{ width: 220, fontSize: 11, color: colors.textMuted }} numberOfLines={1}>
                        {u.address || (u.latitude != null ? `${Number(u.latitude).toFixed(4)}, ${Number(u.longitude).toFixed(4)}` : t('Awaiting GPS'))}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </ScrollView>
            ) : (
              filteredUsers.map((u, idx) => (
                <View
                  key={rowKeyOf(u)}
                  style={{
                    paddingTop: idx > 0 ? 12 : 0,
                    borderTopWidth: idx > 0 ? 1 : 0,
                    borderTopColor: colors.borderSubtle,
                    gap: 6,
                  }}
                >
                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() => {
                      setSelectedRowKey(rowKeyOf(u));
                      if (u.latitude != null && u.longitude != null) {
                        setFocusPoint({ latitude: Number(u.latitude), longitude: Number(u.longitude), zoom: 16 });
                      } else {
                        setFocusPoint(null);
                      }
                    }}
                    style={{ gap: 3 }}
                  >
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                        <MapPin size={14} color={u.is_live ? colors.success : colors.warning} />
                        <Text style={{ fontSize: 13.5, fontWeight: '700', color: colors.text }} numberOfLines={1}>
                          {u.first_name} {u.last_name}
                          {u.device_label ? ` - ${u.device_label}` : ''}
                        </Text>
                        <Badge label={u.role} tone="neutral" />
                      </View>
                      <Badge
                        label={u.latitude == null ? 'No GPS' : u.is_live ? 'Live' : 'Recent'}
                        tone={u.latitude == null ? 'neutral' : u.is_live ? 'success' : 'warning'}
                      />
                    </View>
                    <Text style={{ fontSize: 11.5, color: colors.textMuted }} numberOfLines={1}>
                      {u.address ||
                        (u.latitude != null
                          ? `${Number(u.latitude).toFixed(5)}, ${Number(u.longitude).toFixed(5)}`
                          : t('Awaiting first GPS lock'))}
                    </Text>
                    <Text style={{ fontSize: 11, color: colors.textSubtle }}>
                      {u.distance_today_km} km • {formatPingSummary(u.pings_today, u.heartbeats_today)} {t('pings')} •{' '}
                      {u.tracking_enabled === 0
                        ? t('Paused')
                        : `${t('Every')} ${formatInterval(Number(u.tracking_interval_seconds || 300))}`}
                      {u.user_override_interval_seconds ? ' ★' : ''}
                    </Text>
                  </TouchableOpacity>

                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {isManager ? (
                      <>
                        <Button
                          title="Schedule"
                          variant="outline"
                          style={{ flex: 1, height: 32 }}
                          icon={<Clock size={12} color={colors.text} />}
                          onPress={() => openUserScheduleModal(u)}
                        />
                        <Button
                          title={pingingUid === u.id ? 'Pinging...' : 'Get Live'}
                          loading={pingingUid === u.id}
                          style={{ flex: 1, height: 32 }}
                          icon={<Crosshair size={12} color={colors.primaryText} />}
                          onPress={() => handleRequestUserPing(u)}
                        />
                      </>
                    ) : null}
                    <Button
                      title="Travel"
                      variant="outline"
                      style={{ flex: 1, height: 32 }}
                      icon={<Route size={12} color={colors.accent} />}
                      onPress={() => {
                        setFocusPoint(null);
                        setSelectedRowKey(rowKeyOf(u));
                        setMode('trail');
                      }}
                    />
                  </View>
                </View>
              ))
            )}
          </Card>
        ) : (
          <>
            {/* Detected Stops */}
            <Card style={{ gap: 8 }}>
              <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>
                {t('Stationary Stops')} ({trailStops.length})
              </Text>
              {trailStops.length === 0 ? (
                <Text style={{ fontSize: 12, color: colors.textMuted }}>
                  {t('No stops longer than 2 min detected.')}
                </Text>
              ) : (
                trailStops.map((st) => (
                  <TouchableOpacity
                    key={st.index}
                    onPress={() => setFocusPoint({ latitude: st.latitude, longitude: st.longitude, zoom: 17 })}
                    style={{
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      paddingVertical: 6,
                      borderTopWidth: st.index > 1 ? 1 : 0,
                      borderTopColor: colors.borderSubtle,
                      gap: 8,
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.text }}>
                        S{st.index}: {st.address || `${st.latitude.toFixed(5)}, ${st.longitude.toFixed(5)}`}
                      </Text>
                      <Text style={{ fontSize: 11, color: colors.textMuted }}>
                        {st.arrived_at.slice(11, 16)} → {st.departed_at.slice(11, 16)}
                      </Text>
                    </View>
                    <Badge label={`${st.duration_minutes}m`} tone="warning" />
                  </TouchableOpacity>
                ))
              )}
            </Card>

            {/* Route Breadcrumbs */}
            <Card style={{ gap: 10 }}>
              <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>
                {t('Route Breadcrumbs')} ({trailPoints.length})
              </Text>
              {trailPoints.length === 0 ? (
                <Text style={{ fontSize: 12, color: colors.textMuted }}>
                  {t('No GPS trail points logged on this date.')}
                </Text>
              ) : viewFormat === 'table' ? (
                <ScrollView horizontal showsHorizontalScrollIndicator>
                  <View style={{ minWidth: 560 }}>
                    <View
                      style={{
                        flexDirection: 'row',
                        paddingVertical: 8,
                        paddingHorizontal: 8,
                        borderBottomWidth: 1,
                        borderBottomColor: colors.border,
                        backgroundColor: colors.cardMuted,
                      }}
                    >
                      <Text style={{ width: 42, fontSize: 11, fontWeight: '800', color: colors.textMuted }}>#</Text>
                      <Text style={{ width: 88, fontSize: 11, fontWeight: '800', color: colors.textMuted }}>{t('Time')}</Text>
                      <Text style={{ width: 74, fontSize: 11, fontWeight: '800', color: colors.textMuted }}>{t('Speed')}</Text>
                      <Text style={{ width: 64, fontSize: 11, fontWeight: '800', color: colors.textMuted }}>{t('Acc')}</Text>
                      <Text style={{ width: 280, fontSize: 11, fontWeight: '800', color: colors.textMuted }}>{t('Location')}</Text>
                    </View>
                    {[...trailPoints].reverse().slice(0, 60).map((pt: any, idx) => {
                      const dwell = getTrailPointDwell(pt);
                      return (
                        <TouchableOpacity
                          key={idx}
                          onPress={() => setFocusPoint({ latitude: pt.latitude, longitude: pt.longitude, zoom: 17 })}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            paddingVertical: 8,
                            paddingHorizontal: 8,
                            borderBottomWidth: 1,
                            borderBottomColor: colors.borderSubtle,
                          }}
                        >
                          <Text style={{ width: 42, fontSize: 11, fontWeight: '700', color: colors.text }}>
                            #{trailPoints.length - idx}
                          </Text>
                          <View style={{ width: 88 }}>
                            <Text style={{ fontSize: 11, color: colors.textMuted }}>
                              {String(pt.captured_at).slice(11, 19)}
                            </Text>
                            {dwell ? (
                              <Text style={{ fontSize: 9.5, fontWeight: '700', color: colors.warning }}>
                                → {dwell.endTime} ({dwell.hbCount}x)
                              </Text>
                            ) : null}
                          </View>
                          <Text style={{ width: 74, fontSize: 11, fontWeight: '600', color: colors.info }}>
                            {pt.speed_kmh != null ? `${pt.speed_kmh} km/h` : '—'}
                          </Text>
                          <Text style={{ width: 64, fontSize: 11, color: colors.textSubtle }}>
                            {pt.accuracy != null ? `±${Math.round(pt.accuracy)}m` : '—'}
                          </Text>
                          <Text style={{ width: 280, fontSize: 11, color: colors.text }} numberOfLines={1}>
                            {pt.address || `${Number(pt.latitude).toFixed(5)}, ${Number(pt.longitude).toFixed(5)}`}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </ScrollView>
              ) : (
                [...trailPoints].reverse().slice(0, 40).map((pt: any, idx) => {
                  const dwell = getTrailPointDwell(pt);
                  return (
                    <TouchableOpacity
                      key={idx}
                      onPress={() => setFocusPoint({ latitude: pt.latitude, longitude: pt.longitude, zoom: 17 })}
                      style={{
                        flexDirection: 'row',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        paddingTop: idx > 0 ? 8 : 0,
                        borderTopWidth: idx > 0 ? 1 : 0,
                        borderTopColor: colors.borderSubtle,
                        gap: 8,
                      }}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.text }}>
                          {pt.address || `${pt.latitude.toFixed(5)}, ${pt.longitude.toFixed(5)}`}
                        </Text>
                        <Text style={{ fontSize: 11, color: colors.textMuted }}>
                          {pt.captured_at}
                          {dwell ? ` → ${dwell.endTime}` : ''}
                          {pt.speed_kmh != null ? ` • ${pt.speed_kmh} km/h` : ''}
                          {pt.accuracy != null ? ` • ±${Math.round(pt.accuracy)}m` : ''}
                        </Text>
                      </View>
                      <Badge
                        label={dwell ? `${dwell.hbCount}x ${t('Stationary')}` : idx === 0 ? 'Latest' : 'Pin'}
                        tone={dwell ? 'warning' : idx === 0 ? 'info' : 'neutral'}
                      />
                    </TouchableOpacity>
                  );
                })
              )}
            </Card>
          </>
        )}
      </ScrollView>

      {/* Staff Selector Modal */}
      <KeyboardModal visible={userPickerOpen} align="center" onRequestClose={() => setUserPickerOpen(false)}>
        <Card style={{ maxHeight: '78%', gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>
              {t('Select Staff Member')}
            </Text>
            <TouchableOpacity onPress={() => setUserPickerOpen(false)}>
              <X size={18} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8 }}>
            {usersList.map((u) => {
              const rKey = rowKeyOf(u);
              const active = selectedRowKey === rKey;
              return (
                <TouchableOpacity
                  key={rKey}
                  onPress={() => {
                    setFocusPoint(null);
                    setSelectedRowKey(rKey);
                    setUserPickerOpen(false);
                  }}
                  style={{
                    padding: 12,
                    borderRadius: 10,
                    borderWidth: 1,
                    borderColor: active ? colors.accent : colors.border,
                    backgroundColor: active ? colors.accentBg : colors.cardMuted,
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={{ fontSize: 13.5, fontWeight: '700', color: colors.text }} numberOfLines={1}>
                      {u.first_name} {u.last_name}
                      {u.device_label ? ` - ${u.device_label}` : ''}
                    </Text>
                    <Text style={{ fontSize: 11, color: colors.textMuted }}>{u.role}</Text>
                  </View>
                  {active ? <Badge label="Selected" tone="accent" /> : null}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </Card>
      </KeyboardModal>

      {/* Per-User Schedule Configuration Modal */}
      <KeyboardModal visible={!!schedUser} onRequestClose={() => setSchedUser(null)}>
        <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '86%', paddingBottom: 24, gap: 12 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
              <Clock size={17} color={colors.accent} />
              <Text style={{ fontSize: 15.5, fontWeight: '800', color: colors.text }} numberOfLines={1}>
                {t('Schedule')}: {schedUser?.first_name} {schedUser?.last_name}
              </Text>
            </View>
            <TouchableOpacity onPress={() => setSchedUser(null)}>
              <X size={20} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              <Button
                title="Tenant Default"
                variant={userIntervalDraft === '' ? 'primary' : 'outline'}
                style={{ height: 32, paddingHorizontal: 10 }}
                onPress={() => setUserIntervalDraft('')}
              />
              {INTERVAL_PRESETS.map((p) => (
                <Button
                  key={p.seconds}
                  title={p.label}
                  variant={userIntervalDraft === String(p.seconds) ? 'primary' : 'outline'}
                  style={{ height: 32, paddingHorizontal: 10 }}
                  onPress={() => setUserIntervalDraft(String(p.seconds))}
                />
              ))}
            </View>
            <FieldInput
              label="Custom Interval Override (seconds, blank = default)"
              value={userIntervalDraft}
              onChangeText={(txt) => setUserIntervalDraft(txt.replace(/[^0-9]/g, ''))}
              keyboardType="numeric"
              placeholder="e.g. 300 or 600"
            />
            <FieldInput
              label="Min Distance Filter (meters, blank = default)"
              value={userDistDraft}
              onChangeText={(txt) => setUserDistDraft(txt.replace(/[^0-9]/g, ''))}
              keyboardType="numeric"
              placeholder={String(config.min_distance_meters)}
            />
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4 }}>
              <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>
                {t('Scheduled Capture Active')}
              </Text>
              <Switch value={userEnabledDraft} onValueChange={setUserEnabledDraft} />
            </View>
            <Button title="Save User Schedule" loading={savingUserSched} onPress={handleSaveUserSchedule} />
          </ScrollView>
        </Card>
      </KeyboardModal>

      {/* Tenant Default Timing Policy Modal */}
      <KeyboardModal visible={configOpen} onRequestClose={() => setConfigOpen(false)}>
        <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '86%', paddingBottom: 24, gap: 12 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Sliders size={17} color={colors.accent} />
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>
                {t('Default Tenant Timing')}
              </Text>
            </View>
            <TouchableOpacity onPress={() => setConfigOpen(false)}>
              <X size={20} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10 }}>
            <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textMuted }}>
              {t('Quick Interval Presets')}
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {INTERVAL_PRESETS.map((p) => (
                <Button
                  key={p.seconds}
                  title={p.label}
                  variant={draftInterval === String(p.seconds) ? 'primary' : 'outline'}
                  style={{ height: 32, paddingHorizontal: 10 }}
                  onPress={() => setDraftInterval(String(p.seconds))}
                />
              ))}
            </View>
            <FieldInput
              label="Custom Interval (seconds, min 15s)"
              value={draftInterval}
              onChangeText={(txt) => setDraftInterval(txt.replace(/[^0-9]/g, ''))}
              keyboardType="numeric"
            />
            <FieldInput
              label="Min Distance Filter (meters)"
              value={draftDistance}
              onChangeText={(txt) => setDraftDistance(txt.replace(/[^0-9]/g, ''))}
              keyboardType="numeric"
            />
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4, gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                  {t('Mandatory GPS Lock')}
                </Text>
                <Text style={{ fontSize: 11, color: colors.textMuted }}>
                  {t('Block app usage if GPS or location permission is disabled')}
                </Text>
              </View>
              <Switch value={draftMandatory} onValueChange={setDraftMandatory} />
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4 }}>
              <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>
                {t('Require Background Location')}
              </Text>
              <Switch value={draftBg} onValueChange={setDraftBg} />
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4, gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                  {t('Track Only During Working Hours')}
                </Text>
                <Text style={{ fontSize: 11, color: colors.textMuted }}>
                  {t('Pauses GPS capture outside shift window, after clock-out, and on Leave/Holidays')}
                </Text>
              </View>
              <Switch value={draftWorkingHoursOnly} onValueChange={setDraftWorkingHoursOnly} />
            </View>
            {draftWorkingHoursOnly ? (
              <View style={{ gap: 8 }}>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <FieldInput
                      label="Shift Start (HH:MM)"
                      value={draftStartHm}
                      onChangeText={setDraftStartHm}
                      placeholder="09:30"
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <FieldInput
                      label="Shift End (HH:MM)"
                      value={draftEndHm}
                      onChangeText={setDraftEndHm}
                      placeholder="18:30"
                    />
                  </View>
                </View>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => {
                    const list = draftWorkingDays.split(',').map((s) => s.trim()).filter(Boolean);
                    const active = list.includes(d);
                    return (
                      <TouchableOpacity
                        key={d}
                        onPress={() => {
                          const next = active ? list.filter((x) => x !== d) : [...list, d];
                          setDraftWorkingDays(next.length ? next.join(',') : d);
                        }}
                        style={{
                          paddingHorizontal: 10,
                          paddingVertical: 5,
                          borderRadius: 999,
                          borderWidth: 1,
                          borderColor: active ? colors.accent : colors.border,
                          backgroundColor: active ? colors.accent : 'transparent',
                        }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: '700', color: active ? colors.primaryText : colors.text }}>
                          {d}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            ) : null}
            <Button title="Save Tenant Policy" loading={savingConfig} onPress={handleSaveConfig} />
          </ScrollView>
        </Card>
      </KeyboardModal>
    </View>
  );
}
