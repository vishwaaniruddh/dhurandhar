import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  RefreshCw,
  Clock,
  Navigation,
  Route,
  Play,
  Pause,
  Sliders,
  Search,
  Activity,
  Layers,
  Loader2,
  Compass,
  ChevronLeft,
  ChevronRight,
  AlertTriangle,
  RotateCcw,
  LocateFixed,
  Table2,
  PanelRightClose,
  PanelRightOpen,
  X,
  Calendar,
  Filter,
} from 'lucide-react';
import { apiBaseUrl } from '../../utils/env.js';
import { initSocket } from '../../utils/socket.js';
import { fetchKeylessRoadRoute } from '../../utils/keylessRouting.js';
import TrackingDataTables from './TrackingDataTables';
import StudioInspectorPane from './StudioInspectorPane';
import {
  INTERVAL_PRESETS,
  TILE_LAYERS,
  EMPTY_TRAIL,
  DEFAULT_ROUTE_STATE,
  getTodayStr,
  shiftDateStr,
  escapeHtml,
  formatAge,
  formatIntervalLabel,
  createInitials,
  fitMapSafely,
  computeRoutePathMeta,
  formatPingHeartbeatSummary,
  getPointDwellMeta,
} from './trackingUtils.js';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../i18n/I18nContext';
import { useToast } from '../../components/NotificationContext';
import {
  Button,
  Badge,
  Input,
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '../../components/ui';

const getRowKey = (u) => {
  if (!u) return '';
  if (u.row_key) return String(u.row_key);
  return u.id != null ? `${u.id}:${u.device_id || ''}` : '';
};

const LiveTrackingMapV2 = () => {
  const { user } = useAuth();
  const { t } = useI18n();
  const toast = useToast();

  const role = user?.role || '';
  const isManager = ['Admin', 'Manager', 'Superadmin'].includes(role);

  const [mode, setMode] = useState('live');
  const [tileKey, setTileKey] = useState('osm');
  const [routeMode, setRouteMode] = useState('road');
  const [routeState, setRouteState] = useState(DEFAULT_ROUTE_STATE);
  const [fromDate, setFromDate] = useState(getTodayStr);
  const [toDate, setToDate] = useState(getTodayStr);
  const [fromTime, setFromTime] = useState('00:00');
  const [toTime, setToTime] = useState('23:59');
  const [roleFilter, setRoleFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [rosterFilter, setRosterFilter] = useState('all');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [loading, setLoading] = useState(true);

  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [inspectorTab, setInspectorTab] = useState('stops');
  const [auditModalOpen, setAuditModalOpen] = useState(false);

  const [usersList, setUsersList] = useState([]);
  const [selectedRowKey, setSelectedRowKey] = useState(null);
  const [trailData, setTrailData] = useState(EMPTY_TRAIL);
  const [loadingTrail, setLoadingTrail] = useState(false);

  // Playback state
  const [playbackIdx, setPlaybackIdx] = useState(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playSpeedMs, setPlaySpeedMs] = useState(650);
  const [followPlayback, setFollowPlayback] = useState(true);

  // Tenant global policy modal
  const [configOpen, setConfigOpen] = useState(false);
  const [intervalSeconds, setIntervalSeconds] = useState(300);
  const [minDistanceMeters, setMinDistanceMeters] = useState(25);
  const [requireBackground, setRequireBackground] = useState(1);
  const [gpsMandatory, setGpsMandatory] = useState(1);
  const [workingHoursOnly, setWorkingHoursOnly] = useState(1);
  const [workingHoursStart, setWorkingHoursStart] = useState('09:30');
  const [workingHoursEnd, setWorkingHoursEnd] = useState('18:30');
  const [workingDays, setWorkingDays] = useState('Mon,Tue,Wed,Thu,Fri,Sat');
  const [savingConfig, setSavingConfig] = useState(false);

  // Per-user schedule override modal
  const [schedModalUser, setSchedModalUser] = useState(null);
  const [userIntervalDraft, setUserIntervalDraft] = useState('');
  const [userDistDraft, setUserDistDraft] = useState('');
  const [userEnabledDraft, setUserEnabledDraft] = useState(true);
  const [savingUserSched, setSavingUserSched] = useState(false);

  // Live ping state
  const [pingingUserId, setPingingUserId] = useState(null);

  const mapElRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const tileLayerRef = useRef(null);
  const initialTileKeyRef = useRef(tileKey);
  const layerGroupRef = useRef(null);
  const replayLayerRef = useRef(null);
  const socketRef = useRef(null);
  const pingPollRef = useRef(null);
  const tileErrCountRef = useRef(0);
  const lastFitSigRef = useRef('');
  const trailAbortRef = useRef(null);
  const markersByUserRef = useRef({});
  const activeBoundsRef = useRef([]);
  const mountedTodayRef = useRef(getTodayStr());

  useEffect(() => {
    const syncStaleToday = () => {
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      const realToday = getTodayStr();
      if (realToday !== mountedTodayRef.current) {
        setFromDate((prevF) => (prevF === mountedTodayRef.current ? realToday : prevF));
        setToDate((prevT) => (prevT === mountedTodayRef.current ? realToday : prevT));
        mountedTodayRef.current = realToday;
      }
    };
    document.addEventListener('visibilitychange', syncStaleToday);
    window.addEventListener('focus', syncStaleToday);
    return () => {
      document.removeEventListener('visibilitychange', syncStaleToday);
      window.removeEventListener('focus', syncStaleToday);
    };
  }, []);

  const activeRangeKey = `${fromDate}|${toDate}|${fromTime}|${toTime}`;

  const rangeLabel = useMemo(() => {
    const datePart = fromDate === toDate ? fromDate : `${fromDate} → ${toDate}`;
    const timePart = fromTime === '00:00' && toTime === '23:59' ? '' : ` • ${fromTime}–${toTime}`;
    return `${datePart}${timePart}`;
  }, [fromDate, toDate, fromTime, toTime]);

  const isDefaultRange =
    fromDate === getTodayStr() &&
    toDate === getTodayStr() &&
    fromTime === '00:00' &&
    toTime === '23:59' &&
    roleFilter === 'all' &&
    sourceFilter === 'all' &&
    rosterFilter === 'all' &&
    !search.trim();

  const applyDatePreset = useCallback((preset) => {
    const today = getTodayStr();
    lastFitSigRef.current = '';
    if (preset === 'today') {
      setFromDate(today);
      setToDate(today);
    } else if (preset === 'yesterday') {
      const y = shiftDateStr(today, -1);
      setFromDate(y);
      setToDate(y);
    } else if (preset === '7d') {
      setFromDate(shiftDateStr(today, -6));
      setToDate(today);
    }
  }, []);

  const resetAllFilters = useCallback(() => {
    const today = getTodayStr();
    lastFitSigRef.current = '';
    setFromDate(today);
    setToDate(today);
    setFromTime('00:00');
    setToTime('23:59');
    setRoleFilter('all');
    setSourceFilter('all');
    setRosterFilter('all');
    setSearch('');
  }, []);

  const inFlightLatestRef = useRef(false);
  const lastSocketRefreshRef = useRef(0);
  const lastErrorToastRef = useRef(0);

  const fetchLatest = useCallback(async ({ silent = false } = {}) => {
    if (inFlightLatestRef.current) return;
    inFlightLatestRef.current = true;
    try {
      const params = new URLSearchParams({
        action: 'latest',
        date: toDate,
        from_date: fromDate,
        to_date: toDate,
        from_time: fromTime,
        to_time: toTime,
      });
      const url = `${apiBaseUrl}/location-tracking?${params.toString()}`;
      const res = await fetch(url);
      const data = await res.json();
      if (data.success) {
        setUsersList(data.users || []);
        if (data.config) {
          setIntervalSeconds(data.config.tracking_interval_seconds || 300);
          setMinDistanceMeters(data.config.min_distance_meters ?? 25);
          setRequireBackground(data.config.require_background ?? 1);
          setGpsMandatory(data.config.gps_mandatory ?? 1);
          setWorkingHoursOnly(data.config.working_hours_only ?? 1);
          setWorkingHoursStart(data.config.working_hours_start || '09:30');
          setWorkingHoursEnd(data.config.working_hours_end || '18:30');
          setWorkingDays(data.config.working_days || 'Mon,Tue,Wed,Thu,Fri,Sat');
        }
        const incomingUsers = data.users || [];
        const fallbackUid = user?.id;
        setSelectedRowKey((prev) => {
          if (prev && incomingUsers.some((u) => getRowKey(u) === prev)) {
            return prev;
          }
          if (prev) {
            const [prevUid] = String(prev).split(':');
            const sameUser = incomingUsers.find((u) => String(u.id) === prevUid);
            if (sameUser) return getRowKey(sameUser);
          }
          return getRowKey(incomingUsers[0]) || (fallbackUid ? `${fallbackUid}:` : null);
        });
      } else if (data?.error && !silent) {
        const now = Date.now();
        if (now - lastErrorToastRef.current > 45000) {
          lastErrorToastRef.current = now;
          toast.error(data.error);
        }
      }
    } catch {
      // ignore transient network errors
    } finally {
      inFlightLatestRef.current = false;
      setLoading(false);
    }
  }, [fromDate, toDate, fromTime, toTime, user, toast]);

  const fetchTrail = useCallback(async (uid, devId, fDate, tDate, fTime, tTime, { background = false } = {}) => {
    if (!uid) return;
    const rangeKey = `${fDate}|${tDate}|${fTime}|${tTime}`;
    const normDevId = String(devId || '');
    if (!background) {
      if (trailAbortRef.current) {
        trailAbortRef.current.abort();
      }
      const controller = new AbortController();
      trailAbortRef.current = controller;
      setLoadingTrail(true);
      setIsPlaying(false);
      setPlaybackIdx(-1);
      setRouteState(DEFAULT_ROUTE_STATE);
      lastFitSigRef.current = '';
      setTrailData({ ...EMPTY_TRAIL, userId: Number(uid), deviceId: normDevId, rangeKey });
    }

    const activeSignal = !background ? trailAbortRef.current?.signal : undefined;

    try {
      const params = new URLSearchParams({
        action: 'trail',
        user_id: String(uid),
        date: tDate,
        from_date: fDate,
        to_date: tDate,
        from_time: fTime,
        to_time: tTime,
      });
      if (normDevId) {
        params.set('device_id', normDevId);
      }
      const url = `${apiBaseUrl}/location-tracking?${params.toString()}`;
      const res = await fetch(url, activeSignal ? { signal: activeSignal } : undefined);
      const data = await res.json();
      if (activeSignal?.aborted) return;

      if (data.success) {
        const pts = data.points || [];
        setTrailData({
          userId: Number(uid),
          deviceId: normDevId,
          rangeKey,
          points: pts,
          stops: data.stops || [],
          events: data.events || [],
          distance_km: data.distance_km || 0,
          travel_minutes: data.travel_minutes || 0,
          stop_minutes: data.stop_minutes || 0,
          max_speed_kmh: data.max_speed_kmh || 0,
          avg_speed_kmh: data.avg_speed_kmh || 0,
          ping_count: data.ping_count || 0,
          first_ping: data.first_ping,
          last_ping: data.last_ping,
          user: data.user,
        });
        setPlaybackIdx((prev) => {
          if (!background) return pts.length ? pts.length - 1 : -1;
          if (!pts.length) return -1;
          return prev < 0 || prev >= pts.length - 1 ? pts.length - 1 : prev;
        });
        if (!background) setIsPlaying(false);
      }
    } catch (err) {
      if (err?.name === 'AbortError') return;
    } finally {
      if (!background && !activeSignal?.aborted) {
        setLoadingTrail(false);
      }
    }
  }, []);

  const selectedUserObj = useMemo(
    () => usersList.find((u) => getRowKey(u) === selectedRowKey) || null,
    [usersList, selectedRowKey]
  );
  const selectedUserId = selectedUserObj?.id ?? null;
  const selectedDeviceId = selectedUserObj?.device_id ?? '';

  useEffect(() => {
    fetchLatest();
  }, [fetchLatest]);

  // Keep inspector & map route synchronized with active user/device and date/time filters
  useEffect(() => {
    if (selectedUserId) {
      fetchTrail(selectedUserId, selectedDeviceId, fromDate, toDate, fromTime, toTime, { background: false });
    }
  }, [selectedUserId, selectedDeviceId, fromDate, toDate, fromTime, toTime, fetchTrail]);

  // Real-time Socket listener
  useEffect(() => {
    const token = localStorage.getItem('crm_token');
    if (!token) return;
    const sock = initSocket(token);
    if (!sock) return;
    socketRef.current = sock;

    const onLocUpdated = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const now = Date.now();
      if (now - lastSocketRefreshRef.current < 5000) return;
      lastSocketRefreshRef.current = now;
      fetchLatest({ silent: true });
      if (selectedUserId && !isPlaying) {
        fetchTrail(selectedUserId, selectedDeviceId, fromDate, toDate, fromTime, toTime, { background: true });
      }
    };
    sock.on('location:user-updated', onLocUpdated);
    return () => {
      sock.off('location:user-updated', onLocUpdated);
    };
  }, [fetchLatest, fetchTrail, selectedUserId, selectedDeviceId, fromDate, toDate, fromTime, toTime, isPlaying]);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      fetchLatest({ silent: true });
      if (selectedUserId && !isPlaying) {
        fetchTrail(selectedUserId, selectedDeviceId, fromDate, toDate, fromTime, toTime, { background: true });
      }
    }, 15000);
    return () => clearInterval(id);
  }, [autoRefresh, selectedUserId, selectedDeviceId, fromDate, toDate, fromTime, toTime, isPlaying, fetchLatest, fetchTrail]);

  useEffect(() => {
    if (!isPlaying || trailData.points.length === 0) return;
    const id = setInterval(() => {
      setPlaybackIdx((prev) => {
        if (prev + 1 >= trailData.points.length) {
          setIsPlaying(false);
          return trailData.points.length - 1;
        }
        return prev + 1;
      });
    }, playSpeedMs);
    return () => clearInterval(id);
  }, [isPlaying, trailData.points.length, playSpeedMs]);

  useEffect(() => {
    return () => {
      if (pingPollRef.current) clearInterval(pingPollRef.current);
      if (trailAbortRef.current) trailAbortRef.current.abort();
    };
  }, []);

  // Init Leaflet Map once
  useEffect(() => {
    if (!mapElRef.current || mapInstanceRef.current) return;
    const map = L.map(mapElRef.current, { zoomControl: true, attributionControl: false }).setView([20.5937, 78.9629], 5);
    const tileCfg = TILE_LAYERS[initialTileKeyRef.current] || TILE_LAYERS.osm;
    const layer = L.tileLayer(tileCfg.url, {
      maxZoom: 19,
      attribution: tileCfg.attr,
    });
    layer.on('tileerror', () => {
      tileErrCountRef.current += 1;
      if (tileErrCountRef.current === 8) {
        setTileKey((curr) => (curr === 'street' ? curr : 'street'));
      }
    });
    tileLayerRef.current = layer.addTo(map);
    layerGroupRef.current = L.layerGroup().addTo(map);
    replayLayerRef.current = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;

    return () => {
      map.remove();
      mapInstanceRef.current = null;
      tileLayerRef.current = null;
      layerGroupRef.current = null;
      replayLayerRef.current = null;
    };
  }, []);

  // Switch tile layer dynamically
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    tileErrCountRef.current = 0;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    const tileCfg = TILE_LAYERS[tileKey] || TILE_LAYERS.osm;
    const layer = L.tileLayer(tileCfg.url, {
      maxZoom: 19,
      attribution: tileCfg.attr,
    });
    layer.on('tileerror', () => {
      tileErrCountRef.current += 1;
      if (tileErrCountRef.current === 8) {
        setTileKey((curr) => (curr === 'street' ? curr : 'street'));
      }
    });
    tileLayerRef.current = layer.addTo(map);
  }, [tileKey]);

  // Reflow Leaflet size when right inspector collapses/expands
  useEffect(() => {
    const id = setTimeout(() => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.invalidateSize({ pan: false });
      }
    }, 120);
    return () => clearTimeout(id);
  }, [inspectorOpen]);

  const trailBelongsToSelected =
    trailData.userId != null &&
    Number(trailData.userId) === Number(selectedUserId) &&
    String(trailData.deviceId ?? '') === String(selectedDeviceId ?? '') &&
    trailData.rangeKey === activeRangeKey;

  const displayedTrailData = useMemo(() => {
    if (!trailBelongsToSelected) return EMPTY_TRAIL;
    if (sourceFilter === 'all') return trailData;
    const filteredPts = (trailData.points || []).filter((pt) => {
      if (sourceFilter === 'offline_sync') return pt.source === 'offline_sync';
      if (sourceFilter === 'request') return Boolean(pt.request_id) || pt.source === 'request';
      return pt.source !== 'offline_sync';
    });
    return {
      ...trailData,
      points: filteredPts,
      ping_count: filteredPts.length,
    };
  }, [trailBelongsToSelected, trailData, sourceFilter]);

  // Snap road geometry whenever in trail mode OR viewing route steps inside inspector
  useEffect(() => {
    const shouldResolve =
      routeMode === 'road' &&
      (mode === 'trail' || inspectorTab === 'steps') &&
      trailBelongsToSelected &&
      displayedTrailData.points &&
      displayedTrailData.points.length >= 2;

    if (!shouldResolve) {
      setRouteState(DEFAULT_ROUTE_STATE);
      return;
    }

    const controller = new AbortController();
    setRouteState({ ...DEFAULT_ROUTE_STATE, loading: true });

    fetchKeylessRoadRoute(displayedTrailData.points, { signal: controller.signal }).then((res) => {
      if (controller.signal.aborted) return;
      setRouteState({ ...res, loading: false });
    });

    return () => controller.abort();
  }, [mode, inspectorTab, routeMode, trailBelongsToSelected, displayedTrailData.points]);

  const roleOptions = useMemo(() => {
    const s = new Set(usersList.map((u) => u.role).filter(Boolean));
    return ['all', ...Array.from(s).sort()];
  }, [usersList]);

  const alertUsersCount = useMemo(
    () =>
      usersList.filter(
        (u) =>
          u.services_enabled === 0 ||
          u.permission_mode === 'denied' ||
          u.permission_mode === 'while_using' ||
          (u.blocked_attempts_count || 0) > 0 ||
          u.device_status === 'blocked'
      ).length,
    [usersList]
  );

  const movingUsersCount = useMemo(
    () => usersList.filter((u) => u.is_moving === 1 || Number(u.distance_today_km || 0) > 0).length,
    [usersList]
  );

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return usersList.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (rosterFilter === 'live' && !u.is_live) return false;
      if (rosterFilter === 'moving' && !(u.is_moving === 1 || Number(u.distance_today_km || 0) > 0)) return false;
      if (
        rosterFilter === 'alerts' &&
        u.services_enabled !== 0 &&
        u.permission_mode !== 'denied' &&
        u.permission_mode !== 'while_using' &&
        !(u.blocked_attempts_count > 0 || u.device_status === 'blocked')
      ) {
        return false;
      }
      if (!q) return true;
      return `${u.first_name || ''} ${u.last_name || ''} ${u.device_name || ''} ${u.device_label || ''} ${u.device_id || ''} ${u.short_device_id || ''} ${u.email || ''} ${u.role || ''} ${u.address || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [usersList, search, rosterFilter, roleFilter]);

  const openUserTravel = useCallback((u) => {
    if (!u?.id) return;
    lastFitSigRef.current = '';
    setIsPlaying(false);
    setSelectedRowKey(getRowKey(u));
    setMode('trail');
    if (mapInstanceRef.current && u.latitude != null && u.longitude != null) {
      fitMapSafely(mapInstanceRef.current, [[Number(u.latitude), Number(u.longitude)]], {
        maxZoom: 15,
        forceInstant: true,
      });
    }
  }, []);

  const handleSelectRosterUser = useCallback(
    (u) => {
      if (!u?.id) return;
      if (mode === 'trail') {
        openUserTravel(u);
        return;
      }
      const rKey = getRowKey(u);
      setSelectedRowKey(rKey);
      const map = mapInstanceRef.current;
      if (map && u.latitude != null && u.longitude != null) {
        fitMapSafely(map, [[Number(u.latitude), Number(u.longitude)]], { maxZoom: 15 });
        const marker = markersByUserRef.current[rKey];
        if (marker) {
          setTimeout(() => marker.openPopup(), 180);
        }
      }
    },
    [mode, openUserTravel]
  );

  const handleRecenterMap = useCallback(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    if (activeBoundsRef.current.length > 0) {
      fitMapSafely(map, activeBoundsRef.current, { maxZoom: 16 });
      return;
    }
    if (selectedUserObj?.latitude != null && selectedUserObj?.longitude != null) {
      fitMapSafely(map, [[Number(selectedUserObj.latitude), Number(selectedUserObj.longitude)]], { maxZoom: 15 });
    }
  }, [selectedUserObj]);

  const handleRequestLivePing = async (targetUser) => {
    if (!targetUser?.id) return;
    if (pingPollRef.current) clearInterval(pingPollRef.current);

    setPingingUserId(targetUser.id);
    setSelectedRowKey(getRowKey(targetUser));
    try {
      const res = await fetch(`${apiBaseUrl}/location-tracking?action=request-ping`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: targetUser.id }),
      });
      const data = await res.json();
      if (!data.success) {
        toast.error(data.error || t('Could not send live ping request.'));
        setPingingUserId(null);
        return;
      }

      if (socketRef.current?.connected) {
        socketRef.current.emit('location:request-ping', {
          targetUserId: targetUser.id,
          requestId: data.request_id,
        });
      }

      toast.info(`${t('Requesting live GPS from')} ${targetUser.first_name}...`);

      let attempts = 0;
      pingPollRef.current = setInterval(async () => {
        attempts++;
        try {
          const poll = await fetch(
            `${apiBaseUrl}/location-tracking?action=ping-status&user_id=${targetUser.id}&request_id=${encodeURIComponent(data.request_id)}`
          ).then((r) => r.json());

          if (poll?.success && poll.fulfilled && poll.point) {
            clearInterval(pingPollRef.current);
            pingPollRef.current = null;
            setPingingUserId(null);
            toast.success(
              `${t('Live GPS received from')} ${targetUser.first_name} (±${Math.round(poll.point.accuracy || 0)}m)`
            );
            await fetchLatest();
            await fetchTrail(targetUser.id, targetUser.device_id || '', fromDate, toDate, fromTime, toTime, { background: true });
            if (mapInstanceRef.current) {
              fitMapSafely(
                mapInstanceRef.current,
                [[Number(poll.point.latitude), Number(poll.point.longitude)]],
                { maxZoom: 16 }
              );
            }
            return;
          }
        } catch {
          // ignore poll drop
        }
        if (attempts >= 12) {
          clearInterval(pingPollRef.current);
          pingPollRef.current = null;
          setPingingUserId(null);
          toast.warning(t('Device did not reply within 24s; request stays queued for next wake/sync.'));
        }
      }, 2000);
    } catch {
      setPingingUserId(null);
      toast.error(t('Network error requesting live location.'));
    }
  };

  const openUserScheduleModal = (u) => {
    setSchedModalUser(u);
    setUserIntervalDraft(u.user_override_interval_seconds ? String(u.user_override_interval_seconds) : '');
    setUserDistDraft(u.min_distance_meters != null ? String(u.min_distance_meters) : '');
    setUserEnabledDraft(u.tracking_enabled !== 0);
  };

  const handleSaveUserSchedule = async (e) => {
    e.preventDefault();
    if (!schedModalUser) return;
    setSavingUserSched(true);
    try {
      const res = await fetch(`${apiBaseUrl}/location-tracking?action=user-config`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: schedModalUser.id,
          tracking_interval_seconds: userIntervalDraft === '' ? null : Math.max(15, Number(userIntervalDraft)),
          min_distance_meters: userDistDraft === '' ? null : Math.max(0, Number(userDistDraft)),
          tracking_enabled: userEnabledDraft ? 1 : 0,
        }),
      });
      const data = await res.json();
      if (data.success) {
        toast.success(t('User tracking schedule saved cleanly.'));
        setSchedModalUser(null);
        fetchLatest();
      } else {
        toast.error(data.error || t('Failed to save user schedule.'));
      }
    } catch {
      toast.error(t('Network error saving schedule.'));
    } finally {
      setSavingUserSched(false);
    }
  };

  const handleSaveConfig = async (e) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const res = await fetch(`${apiBaseUrl}/location-tracking?action=config`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tracking_interval_seconds: Math.max(15, Number(intervalSeconds) || 300),
          min_distance_meters: Math.max(0, Number(minDistanceMeters) || 0),
          require_background: requireBackground ? 1 : 0,
          gps_mandatory: gpsMandatory ? 1 : 0,
          working_hours_only: workingHoursOnly ? 1 : 0,
          working_hours_start: workingHoursStart || '09:30',
          working_hours_end: workingHoursEnd || '18:30',
          working_days: workingDays || 'Mon,Tue,Wed,Thu,Fri,Sat',
        }),
      });
      const data = await res.json();
      if (data.success) {
        toast.success(t('Tenant default tracking schedule updated.'));
        setConfigOpen(false);
        fetchLatest();
      } else {
        toast.error(data.error || t('Failed to update tracking settings.'));
      }
    } catch {
      toast.error(t('Network error saving tracking configuration.'));
    } finally {
      setSavingConfig(false);
    }
  };

  const routePathMeta = useMemo(
    () =>
      computeRoutePathMeta(
        trailBelongsToSelected ? displayedTrailData.points : [],
        routeMode,
        routeState
      ),
    [trailBelongsToSelected, displayedTrailData.points, routeMode, routeState]
  );

  // Render Leaflet markers, route polylines & stop pins
  useEffect(() => {
    const map = mapInstanceRef.current;
    const layer = layerGroupRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    markersByUserRef.current = {};
    const bounds = [];

    if (mode === 'trail') {
      const pts = trailBelongsToSelected ? displayedTrailData.points || [] : [];
      const stops = trailBelongsToSelected ? displayedTrailData.stops || [] : [];
      const { rawCoords, primaryCoords, useSnapped } = routePathMeta;

      if (pts.length > 0) {
        rawCoords.forEach((c) => bounds.push(c));

        let minLat = rawCoords[0][0];
        let maxLat = rawCoords[0][0];
        let minLng = rawCoords[0][1];
        let maxLng = rawCoords[0][1];
        for (let i = 1; i < rawCoords.length; i++) {
          const [la, ln] = rawCoords[i];
          if (la < minLat) minLat = la;
          if (la > maxLat) maxLat = la;
          if (ln < minLng) minLng = ln;
          if (ln > maxLng) maxLng = ln;
        }
        if (maxLat - minLat < 0.0005 && maxLng - minLng < 0.0005) {
          L.circle([(minLat + maxLat) / 2, (minLng + maxLng) / 2], {
            radius: 42,
            color: '#2563eb',
            weight: 1.5,
            dashArray: '4 4',
            fillColor: '#3b82f6',
            fillOpacity: 0.14,
          }).addTo(layer);
        }

        if (useSnapped) {
          primaryCoords.forEach((c) => bounds.push(c));
          L.polyline(rawCoords, {
            color: '#64748b',
            weight: 2,
            opacity: 0.4,
            dashArray: '4 6',
          }).addTo(layer);
        }

        if (primaryCoords.length >= 2) {
          L.polyline(primaryCoords, { color: '#ffffff', weight: 7.5, opacity: 0.92 }).addTo(layer);
          L.polyline(primaryCoords, { color: '#2563eb', weight: 4.5, opacity: 0.92 }).addTo(layer);

          const arrowCount = Math.min(8, Math.max(1, Math.floor(primaryCoords.length / 8)));
          const stride = Math.max(1, Math.floor((primaryCoords.length - 1) / (arrowCount + 1)));
          for (let i = stride; i < primaryCoords.length - 1; i += stride) {
            const p1 = primaryCoords[i];
            const p2 = primaryCoords[Math.min(primaryCoords.length - 1, i + 1)];
            const angle =
              (Math.atan2((p2[1] - p1[1]) * Math.cos((p1[0] * Math.PI) / 180), p2[0] - p1[0]) * 180) /
              Math.PI;
            const arrowIcon = L.divIcon({
              className: '',
              iconSize: [18, 18],
              iconAnchor: [9, 9],
              html: `<div style="width:18px;height:18px;display:flex;align-items:center;justify-content:center;transform:rotate(${angle.toFixed(1)}deg);color:#1d4ed8;text-shadow:0 0 3px #fff,0 0 3px #fff;font-size:13px;font-weight:900;">&#9650;</div>`,
            });
            L.marker(p1, { icon: arrowIcon, interactive: false }).addTo(layer);
          }
        }

        let lastPlotted = null;
        pts.forEach((pt, idx) => {
          const isFirst = idx === 0;
          const isLast = idx === pts.length - 1;
          const lat = Number(pt.latitude);
          const lng = Number(pt.longitude);
          if (!isFirst && !isLast && lastPlotted) {
            const dLatM = Math.abs(lat - lastPlotted[0]) * 111000;
            const dLngM = Math.abs(lng - lastPlotted[1]) * 111000 * Math.cos((lat * Math.PI) / 180);
            if (Math.hypot(dLatM, dLngM) < 4) return;
          }
          lastPlotted = [lat, lng];

          const color = isLast ? '#ef4444' : isFirst ? '#10b981' : '#3b82f6';
          const radius = isLast || isFirst ? 8.5 : 3.5;
          const label = isFirst ? t('Trip Start') : isLast ? t('Latest Position') : `#${idx + 1}`;
          const dwellMeta = getPointDwellMeta(pt, false);
          const popupHtml = `
            <div style="font-size:12px;line-height:1.5;min-width:170px;">
              <strong>${escapeHtml(label)}</strong><br/>
              ${escapeHtml(pt.captured_at)}${dwellMeta ? ` → ${escapeHtml(dwellMeta.endSlice)} <span style="color:#b45309;font-weight:600;">(${dwellMeta.count}x)</span>` : ''}<br/>
              ${pt.address ? `${escapeHtml(pt.address)}<br/>` : ''}
              ${pt.speed_kmh != null ? `${escapeHtml(t('Speed'))}: <b>${escapeHtml(pt.speed_kmh)} km/h</b><br/>` : ''}
              ${pt.accuracy != null ? `${escapeHtml(t('Accuracy'))}: ±${Math.round(pt.accuracy)}m` : ''}
            </div>
          `;
          L.circleMarker([lat, lng], {
            radius,
            color: '#ffffff',
            weight: isFirst || isLast ? 2.5 : 1,
            fillColor: color,
            fillOpacity: 1,
          })
            .bindPopup(popupHtml)
            .addTo(layer);
        });

        stops.forEach((st) => {
          const icon = L.divIcon({
            className: '',
            iconSize: [28, 28],
            iconAnchor: [14, 14],
            html: `<div style="width:26px;height:26px;border-radius:50%;background:#f59e0b;color:#fff;font-size:11px;font-weight:800;display:flex;align-items:center;justify-content:center;border:2.5px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.35);">S${st.index}</div>`,
          });
          const popupHtml = `
            <div style="font-size:12px;line-height:1.5;min-width:190px;">
              <strong>${escapeHtml(t('Stop'))} #${st.index} • ${st.duration_minutes} min</strong><br/>
              ${escapeHtml(st.arrived_at)} → ${escapeHtml(st.departed_at)}<br/>
              ${st.address ? `${escapeHtml(st.address)}<br/>` : ''}
              <span style="color:#6b7280">${st.ping_count} ${escapeHtml(t('pings clustered'))}</span>
            </div>
          `;
          L.marker([st.latitude, st.longitude], { icon, zIndexOffset: 200 }).bindPopup(popupHtml).addTo(layer);
        });
      } else if (selectedUserObj?.latitude != null && selectedUserObj?.longitude != null) {
        const coord = [Number(selectedUserObj.latitude), Number(selectedUserObj.longitude)];
        bounds.push(coord);
        const bg = selectedUserObj.is_live ? '#10b981' : '#f59e0b';
        const initials = createInitials(selectedUserObj.first_name, selectedUserObj.last_name);
        const icon = L.divIcon({
          className: '',
          iconSize: [36, 36],
          iconAnchor: [18, 18],
          html: `<div style="width:34px;height:34px;border-radius:50%;background:${bg};color:#fff;font-size:12px;font-weight:800;display:flex;align-items:center;justify-content:center;border:3px solid #ffffff;box-shadow:0 0 0 6px rgba(59,130,246,0.22),0 3px 10px rgba(0,0,0,0.35);">${escapeHtml(initials)}</div>`,
        });
        L.marker(coord, { icon })
          .bindPopup(
            `<div style="font-size:12px;line-height:1.5;"><strong>${escapeHtml(selectedUserObj.first_name)} ${escapeHtml(selectedUserObj.last_name)}</strong><br/>${escapeHtml(t('Last Known Location'))}</div>`
          )
          .addTo(layer);
      }

      activeBoundsRef.current = bounds;
      const fitSig = trailBelongsToSelected
        ? pts.length > 0
          ? `trail:${selectedRowKey}:${activeRangeKey}:${sourceFilter}:${pts.length}:${useSnapped ? 'road' : 'raw'}:${routeMode}`
          : `empty:${selectedRowKey}:${activeRangeKey}:${loadingTrail ? 'loading' : 'done'}`
        : `preview:${selectedRowKey}:${activeRangeKey}`;

      if (lastFitSigRef.current !== fitSig) {
        lastFitSigRef.current = fitSig;
        fitMapSafely(map, bounds, { maxZoom: 16 });
      }
    } else {
      filteredUsers.forEach((u) => {
        if (u.latitude == null || u.longitude == null) return;
        const coord = [Number(u.latitude), Number(u.longitude)];
        bounds.push(coord);
        const bg = u.is_live ? '#10b981' : '#f59e0b';
        const rKey = getRowKey(u);
        const isSelected = selectedRowKey === rKey;
        const initials = createInitials(u.first_name, u.last_name);
        const halo = u.is_live
          ? 'box-shadow:0 0 0 6px rgba(16,185,129,0.22), 0 3px 10px rgba(0,0,0,0.35);'
          : 'box-shadow:0 2px 8px rgba(0,0,0,0.3);';

        const icon = L.divIcon({
          className: '',
          iconSize: [34, 34],
          iconAnchor: [17, 17],
          html: `<div style="width:32px;height:32px;border-radius:50%;background:${bg};color:#fff;font-size:11px;font-weight:800;display:flex;align-items:center;justify-content:center;border:${isSelected ? '3px solid #111827' : '2.5px solid #ffffff'};${halo}">${escapeHtml(initials)}</div>`,
        });

        const popupHtml = `
          <div style="font-size:12px;line-height:1.5;min-width:195px;">
            <strong>${escapeHtml(u.first_name)} ${escapeHtml(u.last_name)}</strong> (${escapeHtml(u.role)})<br/>
            ${u.device_label ? `<span style="color:#4338ca;font-weight:600;">${escapeHtml(u.device_label)}</span><br/>` : ''}
            ${u.address ? `${escapeHtml(u.address)}<br/>` : ''}
            ${escapeHtml(t('Updated'))}: ${escapeHtml(u.captured_at)}<br/>
            ${escapeHtml(t('Interval'))}: <b>${escapeHtml(formatIntervalLabel(u.tracking_interval_seconds))}</b>${u.user_override_interval_seconds ? ` (${escapeHtml(t('Custom'))})` : ''}<br/>
            ${u.speed_kmh != null ? `${escapeHtml(t('Speed'))}: ${escapeHtml(u.speed_kmh)} km/h<br/>` : ''}
            ${escapeHtml(t('Today'))}: ${escapeHtml(u.distance_today_km)} km (${escapeHtml(formatPingHeartbeatSummary(u.pings_today, u.heartbeats_today))} ${escapeHtml(t('pings'))})
          </div>
        `;
        const marker = L.marker(coord, { icon, zIndexOffset: isSelected ? 300 : 0 })
          .bindPopup(popupHtml)
          .addTo(layer);
        marker.on('click', () => setSelectedRowKey(rKey));
        markersByUserRef.current[rKey] = marker;
      });

      activeBoundsRef.current = bounds;
      const fitSig = `live:${search}:${rosterFilter}:${roleFilter}:${filteredUsers
        .filter((u) => u.latitude != null && u.longitude != null)
        .map((u) => getRowKey(u))
        .join(',')}`;

      if (lastFitSigRef.current !== fitSig && bounds.length > 0) {
        lastFitSigRef.current = fitSig;
        fitMapSafely(map, bounds, { maxZoom: 15 });
      }
    }
  }, [
    mode,
    filteredUsers,
    selectedRowKey,
    selectedUserObj,
    activeRangeKey,
    search,
    rosterFilter,
    roleFilter,
    sourceFilter,
    trailBelongsToSelected,
    loadingTrail,
    displayedTrailData.points,
    displayedTrailData.stops,
    routeMode,
    routePathMeta,
    t,
  ]);

  // Replay overlay
  useEffect(() => {
    const map = mapInstanceRef.current;
    const replayLayer = replayLayerRef.current;
    if (!map || !replayLayer) return;

    replayLayer.clearLayers();
    if (mode !== 'trail' || !trailBelongsToSelected) return;

    const pts = displayedTrailData.points || [];
    if (pts.length === 0 || playbackIdx < 0 || playbackIdx >= pts.length) return;

    const pt = pts[playbackIdx];
    const { primaryCoords, pointRouteIndices } = routePathMeta;
    const routeIdx = pointRouteIndices[playbackIdx] ?? -1;

    let markerCoord = [Number(pt.latitude), Number(pt.longitude)];
    let progressedCoords = pts.slice(0, playbackIdx + 1).map((p) => [Number(p.latitude), Number(p.longitude)]);

    if (routeIdx >= 0 && routeIdx < primaryCoords.length) {
      const snappedCoord = primaryCoords[routeIdx];
      const latDiffM = Math.abs(snappedCoord[0] - markerCoord[0]) * 111000;
      const lngDiffM = Math.abs(snappedCoord[1] - markerCoord[1]) * 111000 * Math.cos((markerCoord[0] * Math.PI) / 180);
      if (Math.hypot(latDiffM, lngDiffM) <= 65) {
        if (Math.hypot(latDiffM, lngDiffM) > 10) {
          L.polyline([markerCoord, snappedCoord], {
            color: '#f97316',
            weight: 2,
            dashArray: '3 4',
            opacity: 0.75,
          }).addTo(replayLayer);
        }
        markerCoord = snappedCoord;
        progressedCoords = primaryCoords.slice(0, routeIdx + 1);
      }
    }

    if (progressedCoords.length >= 2) {
      L.polyline(progressedCoords, { color: '#ffffff', weight: 8, opacity: 0.9 }).addTo(replayLayer);
      L.polyline(progressedCoords, { color: '#f97316', weight: 5, opacity: 1 }).addTo(replayLayer);
    }

    let bearingDeg = pt.heading ?? pt.bearing_deg ?? 0;
    const nextPt = pts[Math.min(pts.length - 1, playbackIdx + 1)];
    const prevPt = pts[Math.max(0, playbackIdx - 1)];
    if (nextPt && nextPt !== pt) {
      const dLat = Number(nextPt.latitude) - Number(pt.latitude);
      const dLng = (Number(nextPt.longitude) - Number(pt.longitude)) * Math.cos((Number(pt.latitude) * Math.PI) / 180);
      if (Math.abs(dLat) > 1e-6 || Math.abs(dLng) > 1e-6) {
        bearingDeg = (Math.atan2(dLng, dLat) * 180) / Math.PI;
      }
    } else if (prevPt && prevPt !== pt) {
      const dLat = Number(pt.latitude) - Number(prevPt.latitude);
      const dLng = (Number(pt.longitude) - Number(prevPt.longitude)) * Math.cos((Number(prevPt.latitude) * Math.PI) / 180);
      if (Math.abs(dLat) > 1e-6 || Math.abs(dLng) > 1e-6) {
        bearingDeg = (Math.atan2(dLng, dLat) * 180) / Math.PI;
      }
    }

    const replayIcon = L.divIcon({
      className: '',
      iconSize: [34, 34],
      iconAnchor: [17, 17],
      html: `<div style="width:32px;height:32px;border-radius:50%;background:#ea580c;border:3px solid #ffffff;box-shadow:0 0 0 6px rgba(249,115,22,0.32),0 3px 10px rgba(0,0,0,0.4);display:flex;align-items:center;justify-content:center;"><span style="display:inline-block;transform:rotate(${bearingDeg.toFixed(1)}deg);color:#ffffff;font-size:14px;font-weight:900;line-height:1;">&#9650;</span></div>`,
    });

    const tipText = `#${playbackIdx + 1}/${pts.length} • ${String(pt.captured_at).slice(11, 19)}${
      pt.speed_kmh != null ? ` • ${pt.speed_kmh} km/h` : ''
    }`;

    const cursorMarker = L.marker(markerCoord, { icon: replayIcon, zIndexOffset: 2500 }).addTo(replayLayer);
    if (isPlaying || playbackIdx < pts.length - 1) {
      cursorMarker.bindTooltip(tipText, {
        permanent: true,
        direction: 'top',
        offset: [0, -18],
      });
    } else {
      cursorMarker.bindTooltip(tipText, { direction: 'top', offset: [0, -18] });
    }

    if (followPlayback && isPlaying && !map.getBounds().pad(-0.15).contains(markerCoord)) {
      map.panTo(markerCoord, { animate: true, duration: 0.25 });
    }
  }, [mode, trailBelongsToSelected, displayedTrailData.points, routePathMeta, playbackIdx, isPlaying, followPlayback]);

  const liveNowCount = usersList.filter((u) => u.is_live).length;
  const locatedCount = usersList.filter((u) => u.latitude != null).length;
  const activeTrailPoints = trailBelongsToSelected ? displayedTrailData.points : [];
  const activePoint =
    trailBelongsToSelected && playbackIdx >= 0 && displayedTrailData.points[playbackIdx]
      ? displayedTrailData.points[playbackIdx]
      : null;

  return (
    <div className="bg-white border border-neutral-200 rounded-2xl shadow-sm overflow-hidden flex flex-col lg:h-[calc(100vh-116px)] lg:min-h-[640px]">
      {/* Slim Top Dispatch Studio Header */}
      <div className="px-4 py-2.5 border-b border-neutral-200 flex flex-wrap items-center justify-between gap-2.5 bg-white shrink-0">
        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-neutral-900 text-white shrink-0">
            {mode === 'trail' ? <Route className="h-4 w-4" /> : <Navigation className="h-4 w-4" />}
          </span>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-base font-bold tracking-tight text-neutral-900">
                {t('Dispatch Studio')}
              </h1>
              <Badge variant="outline" className="text-[11px] bg-emerald-50 text-emerald-700 border-emerald-200">
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-500 mr-1.5 animate-pulse" />
                {liveNowCount} {t('Live')}
              </Badge>
              <Badge variant="outline" className="text-[11px] text-neutral-700">
                {locatedCount}/{usersList.length} {t('Located')}
              </Badge>
              <Badge variant="outline" className="text-[11px] text-neutral-600 hidden sm:inline-flex">
                <Clock className="h-3 w-3 mr-1" />
                {t('Default')}: {formatIntervalLabel(intervalSeconds)}
              </Badge>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center bg-neutral-100 p-0.5 rounded-lg border border-neutral-200">
            <button
              type="button"
              onClick={() => {
                lastFitSigRef.current = '';
                setIsPlaying(false);
                setMode('live');
              }}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
                mode === 'live' ? 'bg-white text-neutral-900 shadow-xs' : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              <Navigation className="h-3.5 w-3.5" />
              <span>{t('Live Map')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (selectedUserObj) {
                  openUserTravel(selectedUserObj);
                } else {
                  lastFitSigRef.current = '';
                  setMode('trail');
                }
              }}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
                mode === 'trail' ? 'bg-white text-neutral-900 shadow-xs' : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              <Route className="h-3.5 w-3.5" />
              <span>{t('Travel Trail')}</span>
            </button>
          </div>

          <Button
            size="sm"
            variant="outline"
            onClick={() => setAuditModalOpen(true)}
            className="h-8 text-xs gap-1.5"
          >
            <Table2 className="h-3.5 w-3.5 text-indigo-600" />
            <span>{t('Tables & CSV')}</span>
          </Button>

          <Button
            variant={autoRefresh ? 'outline' : 'secondary'}
            size="sm"
            onClick={() => setAutoRefresh((v) => !v)}
            className="h-8 text-xs gap-1.5"
          >
            <Activity className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{autoRefresh ? t('Auto 15s') : t('Paused')}</span>
          </Button>

          <Button
            variant="outline"
            size="sm"
            title={t('Refresh')}
            onClick={() => {
              fetchLatest();
              if (selectedUserId) fetchTrail(selectedUserId, selectedDeviceId, fromDate, toDate, fromTime, toTime, { background: false });
            }}
            className="h-8 text-xs px-2.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </Button>

          {isManager && (
            <Button size="sm" variant="outline" onClick={() => setConfigOpen(true)} className="h-8 text-xs gap-1.5">
              <Sliders className="h-3.5 w-3.5" />
              <span className="hidden md:inline">{t('Default Policy')}</span>
            </Button>
          )}
        </div>
      </div>

      {/* Detailed Date Range, Time Window & Segment Filters Bar */}
      <div className="px-4 py-2 border-b border-neutral-200 bg-neutral-50/80 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 text-neutral-500 font-semibold">
            <Calendar className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t('Range')}:</span>
          </div>

          <div className="flex items-center bg-white border border-neutral-200 rounded-md p-0.5 gap-0.5">
            {[
              { key: 'today', label: t('Today'), active: fromDate === getTodayStr() && toDate === getTodayStr() },
              {
                key: 'yesterday',
                label: t('Yesterday'),
                active: fromDate === shiftDateStr(getTodayStr(), -1) && toDate === shiftDateStr(getTodayStr(), -1),
              },
              {
                key: '7d',
                label: t('Last 7d'),
                active: fromDate === shiftDateStr(getTodayStr(), -6) && toDate === getTodayStr(),
              },
            ].map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => applyDatePreset(p.key)}
                className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer transition-colors ${
                  p.active ? 'bg-neutral-900 text-white' : 'text-neutral-600 hover:bg-neutral-100'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 bg-white border border-neutral-200 rounded-md px-2 h-7">
            <span className="text-[10.5px] font-semibold text-neutral-500">{t('From')}</span>
            <input
              type="date"
              value={fromDate}
              max={toDate || getTodayStr()}
              onChange={(e) => {
                const next = e.target.value || getTodayStr();
                lastFitSigRef.current = '';
                setFromDate(next);
                if (next > toDate) setToDate(next);
              }}
              className="text-[11px] font-medium text-neutral-800 bg-transparent outline-none cursor-pointer"
            />
            <span className="text-neutral-300">→</span>
            <span className="text-[10.5px] font-semibold text-neutral-500">{t('To')}</span>
            <input
              type="date"
              value={toDate}
              min={fromDate}
              max={getTodayStr()}
              onChange={(e) => {
                const next = e.target.value || fromDate;
                lastFitSigRef.current = '';
                setToDate(next);
                if (next < fromDate) setFromDate(next);
              }}
              className="text-[11px] font-medium text-neutral-800 bg-transparent outline-none cursor-pointer"
            />
          </div>

          <div className="flex items-center gap-1 bg-white border border-neutral-200 rounded-md px-2 h-7">
            <Clock className="h-3 w-3 text-neutral-400" />
            <input
              type="time"
              value={fromTime}
              onChange={(e) => {
                lastFitSigRef.current = '';
                setFromTime(e.target.value || '00:00');
              }}
              className="text-[11px] font-medium text-neutral-800 bg-transparent outline-none cursor-pointer"
            />
            <span className="text-neutral-400">–</span>
            <input
              type="time"
              value={toTime}
              onChange={(e) => {
                lastFitSigRef.current = '';
                setToTime(e.target.value || '23:59');
              }}
              className="text-[11px] font-medium text-neutral-800 bg-transparent outline-none cursor-pointer"
            />
            <button
              type="button"
              onClick={() => {
                lastFitSigRef.current = '';
                if (fromTime === '09:00' && toTime === '18:00') {
                  setFromTime('00:00');
                  setToTime('23:59');
                } else {
                  setFromTime('09:00');
                  setToTime('18:00');
                }
              }}
              className={`ml-1 px-1.5 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                fromTime === '09:00' && toTime === '18:00'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200'
              }`}
              title={t('Toggle 09:00–18:00 Shift')}
            >
              09–18
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 text-neutral-500">
            <Filter className="h-3.5 w-3.5" />
          </div>
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="h-7 rounded-md border border-neutral-200 bg-white px-2 text-[11px] font-medium text-neutral-700 outline-none cursor-pointer"
          >
            {roleOptions.map((r) => (
              <option key={r} value={r}>
                {r === 'all' ? t('All Roles') : r}
              </option>
            ))}
          </select>

          <select
            value={sourceFilter}
            onChange={(e) => {
              lastFitSigRef.current = '';
              setSourceFilter(e.target.value);
            }}
            className="h-7 rounded-md border border-neutral-200 bg-white px-2 text-[11px] font-medium text-neutral-700 outline-none cursor-pointer"
          >
            <option value="all">{t('All Pings')}</option>
            <option value="gps">{t('Online GPS Only')}</option>
            <option value="offline_sync">{t('Offline Sync Only')}</option>
            <option value="request">{t('Manual Ping Requests')}</option>
          </select>

          {!isDefaultRange && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="px-2 py-1 rounded-md bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-semibold cursor-pointer flex items-center gap-1"
            >
              <RotateCcw className="h-3 w-3" />
              <span>{t('Reset Filters')}</span>
            </button>
          )}
        </div>
      </div>

      {/* 3-Pane Edge-to-Edge Studio Grid */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0">
        {/* Pane 1: Team Roster Directory */}
        <div className="lg:col-span-3 border-b lg:border-b-0 lg:border-r border-neutral-200 flex flex-col min-h-[260px] max-h-[380px] lg:max-h-none lg:min-h-0 bg-white">
          <div className="p-3 border-b border-neutral-200/80 space-y-2 shrink-0">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('Filter staff or address...')}
                className="pl-8 h-8 text-xs"
              />
            </div>
            <div className="grid grid-cols-4 gap-1 bg-neutral-100 p-0.5 rounded-lg border border-neutral-200/80">
              {[
                { key: 'all', label: `${t('All')} (${usersList.length})` },
                { key: 'live', label: `${t('Live')} (${liveNowCount})` },
                { key: 'moving', label: `${t('Move')} (${movingUsersCount})` },
                { key: 'alerts', label: `${t('Alerts')} (${alertUsersCount})` },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setRosterFilter(tab.key)}
                  className={`py-1 rounded-md text-[10px] font-semibold cursor-pointer transition-all truncate px-1 ${
                    rosterFilter === tab.key
                      ? 'bg-white text-neutral-900 shadow-2xs'
                      : 'text-neutral-600 hover:text-neutral-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-neutral-100">
            {filteredUsers.length === 0 ? (
              <div className="p-6 text-center text-xs text-neutral-500">{t('No users found.')}</div>
            ) : (
              filteredUsers.map((u) => {
                const rKey = getRowKey(u);
                const active = selectedRowKey === rKey;
                return (
                  <div
                    key={rKey}
                    onClick={() => handleSelectRosterUser(u)}
                    className={`p-3 cursor-pointer transition-colors flex items-start justify-between gap-2 ${
                      active
                        ? 'bg-indigo-50/60 border-l-4 border-indigo-600'
                        : 'hover:bg-neutral-50 border-l-4 border-transparent'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`inline-block h-2 w-2 rounded-full shrink-0 ${
                            u.latitude == null ? 'bg-neutral-300' : u.is_live ? 'bg-emerald-500' : 'bg-amber-500'
                          }`}
                        />
                        <span
                          className="text-xs font-bold text-neutral-900 truncate"
                          title={`${u.first_name} ${u.last_name}${u.device_label ? ` - ${u.device_label}` : ''}`}
                        >
                          {u.first_name} {u.last_name}
                          {u.device_label ? (
                            <span className="font-semibold text-indigo-700"> - {u.device_label}</span>
                          ) : null}
                        </span>
                        {u.blocked_attempts_count > 0 && (
                          <Badge variant="outline" className="text-[9.5px] px-1 py-0 bg-rose-50 text-rose-700 border-rose-200">
                            {u.blocked_attempts_count} {t('Blocked')}
                          </Badge>
                        )}
                        {u.services_enabled === 0 ? (
                          <Badge variant="outline" className="text-[9.5px] px-1 py-0 bg-rose-50 text-rose-700 border-rose-200">
                            {t('GPS Off')}
                          </Badge>
                        ) : u.permission_mode === 'denied' ? (
                          <Badge variant="outline" className="text-[9.5px] px-1 py-0 bg-rose-50 text-rose-700 border-rose-200">
                            {t('Denied')}
                          </Badge>
                        ) : u.permission_mode === 'while_using' ? (
                          <Badge variant="outline" className="text-[9.5px] px-1 py-0 bg-amber-50 text-amber-700 border-amber-200">
                            {t('While Using')}
                          </Badge>
                        ) : null}
                      </div>
                      <div className="text-[11px] text-neutral-500 truncate mt-0.5">
                        {u.address ||
                          (u.latitude != null
                            ? `${Number(u.latitude).toFixed(4)}, ${Number(u.longitude).toFixed(4)}`
                            : t('Awaiting GPS ping'))}
                      </div>
                      <div className="text-[10px] text-neutral-400 mt-1 flex items-center gap-1.5">
                        <span>{u.distance_today_km} km</span>
                        <span>•</span>
                        <span>{formatPingHeartbeatSummary(u.pings_today, u.heartbeats_today)} {t('pings')}</span>
                        <span>•</span>
                        <span>
                          {u.tracking_enabled === 0
                            ? t('Paused')
                            : `${t('Every')} ${formatIntervalLabel(u.tracking_interval_seconds)}`}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span
                        title={t('Last GPS ping age')}
                        className={`text-[10.5px] font-semibold ${
                          u.is_live ? 'text-emerald-700' : 'text-neutral-600'
                        }`}
                      >
                        {formatAge(u.seconds_ago, t)}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openUserTravel(u);
                        }}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border cursor-pointer transition-colors ${
                          mode === 'trail' && active
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100'
                        }`}
                      >
                        {t('Travel')}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Pane 2: Center Interactive Map + Integrated Replay Scrubber */}
        <div
          className={`${
            inspectorOpen ? 'lg:col-span-5 xl:col-span-6' : 'lg:col-span-9'
          } border-b lg:border-b-0 lg:border-r border-neutral-200 flex flex-col min-h-[430px] lg:min-h-0`}
        >
          <div className="flex-1 relative min-h-0">
            <div ref={mapElRef} className="w-full h-full z-0 bg-neutral-100 min-h-[380px]" />

            {/* Top-Left Road/Direct Switcher in Trail mode */}
            {mode === 'trail' && (
              <div className="absolute top-3 left-13 z-[400] flex flex-wrap items-center gap-1 bg-white/95 backdrop-blur-sm p-1 rounded-lg border border-neutral-200 shadow-md">
                <Compass className="h-3.5 w-3.5 text-blue-600 ml-1" />
                <button
                  type="button"
                  onClick={() => setRouteMode('road')}
                  className={`px-2 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                    routeMode === 'road' ? 'bg-blue-600 text-white' : 'text-neutral-600 hover:bg-neutral-100'
                  }`}
                >
                  {t('Road Route')}
                </button>
                <button
                  type="button"
                  onClick={() => setRouteMode('direct')}
                  className={`px-2 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                    routeMode === 'direct' ? 'bg-neutral-900 text-white' : 'text-neutral-600 hover:bg-neutral-100'
                  }`}
                >
                  {t('Direct GPS')}
                </button>
                {routeMode === 'road' && (
                  <span className="px-2 py-0.5 text-[10.5px] font-medium text-neutral-600 border-l border-neutral-200 flex items-center gap-1">
                    {routeState.loading ? (
                      <>
                        <Loader2 className="h-3 w-3 animate-spin text-blue-600" />
                        <span>{t('Snapping roads...')}</span>
                      </>
                    ) : routeState.ok ? (
                      <span className="text-emerald-700 font-semibold">{routeState.distanceKm} km</span>
                    ) : routeState.fallbackReason === 'stationary' ? (
                      <span className="text-amber-700 font-semibold">{t('Stationary Cluster')}</span>
                    ) : (
                      <span>{t('GPS Path')}</span>
                    )}
                  </span>
                )}
              </div>
            )}

            {/* Top-Right Tiles + Fit + Toggle Inspector */}
            <div className="absolute top-3 right-3 z-[400] flex flex-wrap items-center justify-end gap-1.5 max-w-[75%]">
              <div className="hidden sm:flex items-center gap-0.5 bg-white/95 backdrop-blur-sm p-1 rounded-lg border border-neutral-200 shadow-md">
                <Layers className="h-3.5 w-3.5 text-neutral-500 ml-1 mr-0.5" />
                {Object.entries(TILE_LAYERS).map(([k, cfg]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setTileKey(k)}
                    className={`px-2 py-1 rounded text-[10.5px] font-semibold cursor-pointer ${
                      tileKey === k ? 'bg-neutral-900 text-white' : 'text-neutral-600 hover:bg-neutral-100'
                    }`}
                  >
                    {t(cfg.label)}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleRecenterMap}
                className="inline-flex items-center gap-1 bg-white/95 hover:bg-white text-neutral-800 px-2.5 py-1.5 rounded-lg border border-neutral-200 shadow-md text-[11px] font-semibold cursor-pointer"
              >
                <LocateFixed className="h-3.5 w-3.5 text-indigo-600" />
                <span>{mode === 'trail' ? t('Fit Route') : t('Fit Team')}</span>
              </button>

              <button
                type="button"
                onClick={() => setInspectorOpen((v) => !v)}
                title={inspectorOpen ? t('Hide Inspector') : t('Show Inspector')}
                className="inline-flex items-center gap-1 bg-white/95 hover:bg-white text-neutral-700 px-2 py-1.5 rounded-lg border border-neutral-200 shadow-md text-[11px] font-semibold cursor-pointer"
              >
                {inspectorOpen ? <PanelRightClose className="h-3.5 w-3.5" /> : <PanelRightOpen className="h-3.5 w-3.5" />}
              </button>
            </div>

            {mode === 'trail' && loadingTrail && (
              <div className="absolute top-14 left-1/2 -translate-x-1/2 z-[400] bg-neutral-900/90 text-white px-3.5 py-1.5 rounded-full text-xs font-semibold shadow-lg flex items-center gap-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-300" />
                <span>
                  {t('Loading route for')} {selectedUserObj?.first_name || '...'}
                </span>
              </div>
            )}

            {mode === 'trail' && !loadingTrail && trailBelongsToSelected && activeTrailPoints.length === 0 && (
              <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-[400] bg-white/95 backdrop-blur-sm border border-amber-200 shadow-lg rounded-xl px-4 py-2 flex items-center gap-3 max-w-md w-[90%]">
                <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                <div className="text-xs min-w-0 flex-1">
                  <div className="font-semibold text-neutral-900 truncate">
                    {t('No travel logged on')} {rangeLabel}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => applyDatePreset('yesterday')}
                  className="px-2 py-1 rounded-md bg-neutral-100 hover:bg-neutral-200 text-[11px] font-semibold text-neutral-800 cursor-pointer shrink-0"
                >
                  {t('Previous Day')}
                </button>
              </div>
            )}
          </div>

          {/* Slim Replay Dock below Map when in Trail mode */}
          {mode === 'trail' && activeTrailPoints.length > 0 && (
            <div className="px-3.5 py-2.5 border-t border-neutral-200 bg-neutral-50/80 space-y-1.5 shrink-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={playbackIdx <= 0}
                    onClick={() => {
                      setIsPlaying(false);
                      setPlaybackIdx((p) => Math.max(0, p - 1));
                    }}
                    className="h-7 w-7 rounded-md border border-neutral-200 bg-white hover:bg-neutral-100 flex items-center justify-center cursor-pointer disabled:opacity-40"
                    title={t('Previous Point')}
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!isPlaying && playbackIdx >= activeTrailPoints.length - 1) setPlaybackIdx(0);
                      setIsPlaying((p) => !p);
                    }}
                    className="h-7 px-2.5 rounded-md bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    {isPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                    <span>{isPlaying ? t('Pause') : t('Replay')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={playbackIdx >= activeTrailPoints.length - 1}
                    onClick={() => {
                      setIsPlaying(false);
                      setPlaybackIdx((p) => Math.min(activeTrailPoints.length - 1, p + 1));
                    }}
                    className="h-7 w-7 rounded-md border border-neutral-200 bg-white hover:bg-neutral-100 flex items-center justify-center cursor-pointer disabled:opacity-40"
                    title={t('Next Point')}
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsPlaying(false);
                      setPlaybackIdx(0);
                      handleRecenterMap();
                    }}
                    className="h-7 w-7 rounded-md border border-neutral-200 bg-white hover:bg-neutral-100 flex items-center justify-center cursor-pointer"
                    title={t('Reset Playback')}
                  >
                    <RotateCcw className="h-3 w-3" />
                  </button>
                  <div className="flex items-center gap-0.5 bg-white border border-neutral-200 rounded-md p-0.5">
                    {[
                      { ms: 700, lbl: '1x' },
                      { ms: 350, lbl: '2x' },
                      { ms: 140, lbl: '5x' },
                    ].map((sp) => (
                      <button
                        key={sp.lbl}
                        type="button"
                        onClick={() => setPlaySpeedMs(sp.ms)}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                          playSpeedMs === sp.ms ? 'bg-neutral-900 text-white' : 'text-neutral-600'
                        }`}
                      >
                        {sp.lbl}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setFollowPlayback((v) => !v)}
                    className={`px-2 py-1 rounded text-[10.5px] font-semibold border cursor-pointer ${
                      followPlayback
                        ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                        : 'bg-white text-neutral-600 border-neutral-200'
                    }`}
                  >
                    {t('Follow')}
                  </button>
                </div>

                {activePoint && (
                  <div className="text-[11px] font-medium text-neutral-600 flex items-center gap-2">
                    <span className="font-mono font-bold text-neutral-900">
                      {Math.max(0, playbackIdx) + 1}/{activeTrailPoints.length}
                    </span>
                    <span>•</span>
                    <span>
                      {fromDate !== toDate
                        ? String(activePoint.captured_at).slice(5, 19)
                        : String(activePoint.captured_at).slice(11, 19)}
                    </span>
                    {activePoint.speed_kmh != null && (
                      <Badge variant="outline" className="text-[10px]">
                        {activePoint.speed_kmh} km/h
                      </Badge>
                    )}
                  </div>
                )}
              </div>

              <input
                type="range"
                min={0}
                max={Math.max(0, activeTrailPoints.length - 1)}
                value={Math.max(0, playbackIdx)}
                onChange={(e) => {
                  setIsPlaying(false);
                  setPlaybackIdx(Number(e.target.value));
                }}
                className="w-full accent-neutral-900 cursor-pointer h-1.5"
              />
            </div>
          )}
        </div>

        {/* Pane 3: Contextual Inspector */}
        {inspectorOpen && (
          <div className="lg:col-span-4 xl:col-span-3 min-h-[380px] lg:min-h-0 overflow-hidden">
            <StudioInspectorPane
              selectedUser={selectedUserObj}
              mode={mode}
              date={rangeLabel}
              trailData={displayedTrailData}
              loadingTrail={loadingTrail}
              routeState={routeState}
              routeMode={routeMode}
              inspectorTab={inspectorTab}
              onChangeTab={setInspectorTab}
              playbackIdx={playbackIdx}
              pingingUserId={pingingUserId}
              isManager={isManager}
              onToggleMode={(nextMode) => {
                if (nextMode === 'trail' && selectedUserObj) {
                  openUserTravel(selectedUserObj);
                } else {
                  lastFitSigRef.current = '';
                  setIsPlaying(false);
                  setMode('live');
                }
              }}
              onRequestLivePing={handleRequestLivePing}
              onOpenScheduleModal={openUserScheduleModal}
              onFocusCoord={(lat, lng, zoom = 16) => {
                if (mapInstanceRef.current && lat != null && lng != null) {
                  fitMapSafely(mapInstanceRef.current, [[Number(lat), Number(lng)]], { maxZoom: zoom });
                }
              }}
              onSelectPingIdx={(idx, pt) => {
                setIsPlaying(false);
                setPlaybackIdx(idx);
                if (mode !== 'trail') {
                  lastFitSigRef.current = '';
                  setMode('trail');
                }
                if (mapInstanceRef.current && pt?.latitude != null && pt?.longitude != null) {
                  fitMapSafely(mapInstanceRef.current, [[Number(pt.latitude), Number(pt.longitude)]], { maxZoom: 17 });
                }
              }}
              onOpenFullTables={() => setAuditModalOpen(true)}
              onDeviceUpdated={fetchLatest}
              t={t}
            />
          </div>
        )}
      </div>

      {/* Full CSV & Audit Tables Modal Overlay */}
      {auditModalOpen && (
        <div
          className="fixed inset-0 z-[1050] bg-neutral-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
          onClick={() => setAuditModalOpen(false)}
        >
          <div
            className="bg-white border border-neutral-200 rounded-2xl shadow-2xl w-full max-w-7xl max-h-[88vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-neutral-200 flex items-center justify-between bg-neutral-50/70">
              <div className="flex items-center gap-2">
                <Table2 className="h-4 w-4 text-indigo-600" />
                <h2 className="text-sm font-bold text-neutral-900">
                  {t('Telemetry Logs & CSV Export')} ({selectedUserObj ? `${selectedUserObj.first_name} ${selectedUserObj.last_name}` : t('Team')})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setAuditModalOpen(false)}
                className="h-8 w-8 rounded-lg hover:bg-neutral-200/70 flex items-center justify-center text-neutral-600 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto flex-1">
              <TrackingDataTables
                mode={mode}
                filteredUsers={filteredUsers}
                selectedUserId={selectedUserId}
                selectedRowKey={selectedRowKey}
                selectedUserObj={selectedUserObj}
                date={rangeLabel}
                pingingUserId={pingingUserId}
                trailData={displayedTrailData}
                routeState={routeState}
                routeMode={routeMode}
                playbackIdx={playbackIdx}
                isManager={isManager}
                onSelectUser={(u) => {
                  handleSelectRosterUser(u);
                  setAuditModalOpen(false);
                }}
                onViewRoute={(u) => {
                  openUserTravel(u);
                  setAuditModalOpen(false);
                }}
                onGetLivePing={handleRequestLivePing}
                onEditSchedule={openUserScheduleModal}
                onFocusMapCoord={(lat, lng, zoom = 16) => {
                  if (mapInstanceRef.current && lat != null && lng != null) {
                    fitMapSafely(mapInstanceRef.current, [[Number(lat), Number(lng)]], { maxZoom: zoom });
                  }
                  setAuditModalOpen(false);
                }}
                onSelectPointIdx={(idx) => {
                  setIsPlaying(false);
                  setPlaybackIdx(idx);
                }}
                formatIntervalLabel={formatIntervalLabel}
                formatAge={formatAge}
                t={t}
              />
            </div>
          </div>
        </div>
      )}

      {/* Tenant Default Tracking Policy Modal */}
      <Dialog open={isManager && configOpen} onClose={() => setConfigOpen(false)}>
        <DialogHeader>
          <DialogTitle>{t('Default Tenant GPS Timing Policy')}</DialogTitle>
          <DialogDescription>
            {t('Default Capture Frequency (applies unless overridden per user)')}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSaveConfig} className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {INTERVAL_PRESETS.map((preset) => {
              const active = Number(intervalSeconds) === preset.seconds;
              return (
                <button
                  key={preset.seconds}
                  type="button"
                  onClick={() => setIntervalSeconds(preset.seconds)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                    active
                      ? 'bg-neutral-900 text-white border-neutral-900'
                      : 'bg-white text-neutral-700 border-neutral-200 hover:bg-neutral-100'
                  }`}
                >
                  {t(preset.label)}
                </button>
              );
            })}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-neutral-700 block mb-1">
                {t('Custom Interval (seconds)')}
              </label>
              <Input
                type="number"
                min={15}
                max={86400}
                value={intervalSeconds}
                onChange={(e) => setIntervalSeconds(e.target.value)}
                className="h-9 text-xs"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-neutral-700 block mb-1">
                {t('Min Distance Filter (meters)')}
              </label>
              <Input
                type="number"
                min={0}
                max={5000}
                value={minDistanceMeters}
                onChange={(e) => setMinDistanceMeters(e.target.value)}
                className="h-9 text-xs"
              />
            </div>
          </div>
          <label className="flex items-start gap-2.5 p-3 rounded-lg border border-amber-200/80 bg-amber-50/50 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(gpsMandatory)}
              onChange={(e) => setGpsMandatory(e.target.checked ? 1 : 0)}
              className="rounded border-neutral-300 mt-0.5"
            />
            <div>
              <span className="text-xs font-bold text-neutral-900 block">
                {t('Make GPS Mandatory to Use Mobile App')}
              </span>
              <span className="text-[11px] text-neutral-600 block mt-0.5">
                {t('If enabled, employees cannot access the mobile app if GPS or Location permissions are turned off.')}
              </span>
            </div>
          </label>
          <label className="flex items-center gap-2 text-xs font-semibold text-neutral-700 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(requireBackground)}
              onChange={(e) => setRequireBackground(e.target.checked ? 1 : 0)}
              className="rounded border-neutral-300"
            />
            <span>{t('Require Background Location ("Allow all the time")')}</span>
          </label>
          <div className="p-3 rounded-lg border border-sky-200/80 bg-sky-50/40 space-y-2.5">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(workingHoursOnly)}
                onChange={(e) => setWorkingHoursOnly(e.target.checked ? 1 : 0)}
                className="rounded border-neutral-300 mt-0.5"
              />
              <div>
                <span className="text-xs font-bold text-neutral-900 block">
                  {t('Track Location Only During Working Hours')}
                </span>
                <span className="text-[11px] text-neutral-600 block mt-0.5">
                  {t('Automatically pauses GPS tracking and lifts the mandatory GPS gate outside shift hours, after clock-out, and on Approved Leave / Holidays.')}
                </span>
              </div>
            </label>
            {Boolean(workingHoursOnly) && (
              <div className="space-y-2 pt-1 pl-6">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] font-semibold text-neutral-600 block mb-1">
                      {t('Shift Start')}
                    </label>
                    <Input
                      type="time"
                      value={workingHoursStart}
                      onChange={(e) => setWorkingHoursStart(e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-neutral-600 block mb-1">
                      {t('Shift End')}
                    </label>
                    <Input
                      type="time"
                      value={workingHoursEnd}
                      onChange={(e) => setWorkingHoursEnd(e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-neutral-600 block mb-1">
                    {t('Working Days')}
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => {
                      const list = workingDays.split(',').map((s) => s.trim()).filter(Boolean);
                      const active = list.includes(d);
                      return (
                        <button
                          key={d}
                          type="button"
                          onClick={() => {
                            const next = active ? list.filter((x) => x !== d) : [...list, d];
                            setWorkingDays(next.length ? next.join(',') : d);
                          }}
                          className={`px-2 py-0.5 rounded text-[11px] font-semibold border cursor-pointer ${
                            active
                              ? 'bg-neutral-900 text-white border-neutral-900'
                              : 'bg-white text-neutral-600 border-neutral-200'
                          }`}
                        >
                          {d}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setConfigOpen(false)}>
              {t('Cancel')}
            </Button>
            <Button type="submit" disabled={savingConfig}>
              {savingConfig ? t('Saving...') : t('Apply Tenant Policy')}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Per-User Schedule Configuration Modal */}
      <Dialog open={!!schedModalUser} onClose={() => setSchedModalUser(null)}>
        <DialogHeader>
          <DialogTitle>
            {t('Tracking Schedule')}: {schedModalUser?.first_name} {schedModalUser?.last_name}
          </DialogTitle>
          <DialogDescription>
            {t('Assign a custom GPS interval for this user (5 min, 10 min, 1 min, etc.) or inherit the tenant default.')}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSaveUserSchedule} className="space-y-4">
          <div className="space-y-2">
            <label className="text-xs font-semibold text-neutral-700 block">
              {t('Select Interval Preset')}
            </label>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setUserIntervalDraft('')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold border cursor-pointer ${
                  userIntervalDraft === ''
                    ? 'bg-neutral-900 text-white border-neutral-900'
                    : 'bg-white text-neutral-700 border-neutral-200'
                }`}
              >
                {t('Use Tenant Default')} ({formatIntervalLabel(intervalSeconds)})
              </button>
              {INTERVAL_PRESETS.map((preset) => (
                <button
                  key={preset.seconds}
                  type="button"
                  onClick={() => setUserIntervalDraft(String(preset.seconds))}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold border cursor-pointer ${
                    userIntervalDraft === String(preset.seconds)
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white text-neutral-700 border-neutral-200'
                  }`}
                >
                  {t(preset.label)}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-neutral-700 block mb-1">
                {t('Custom Override (seconds)')}
              </label>
              <Input
                type="number"
                min={15}
                max={86400}
                placeholder={t('Inherit default')}
                value={userIntervalDraft}
                onChange={(e) => setUserIntervalDraft(e.target.value)}
                className="h-9 text-xs"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-neutral-700 block mb-1">
                {t('Min Distance (meters)')}
              </label>
              <Input
                type="number"
                min={0}
                max={5000}
                placeholder={String(minDistanceMeters)}
                value={userDistDraft}
                onChange={(e) => setUserDistDraft(e.target.value)}
                className="h-9 text-xs"
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs font-semibold text-neutral-700 cursor-pointer">
            <input
              type="checkbox"
              checked={userEnabledDraft}
              onChange={(e) => setUserEnabledDraft(e.target.checked)}
              className="rounded border-neutral-300"
            />
            <span>{t('Scheduled Background Capture Active')}</span>
          </label>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setSchedModalUser(null)}>
              {t('Cancel')}
            </Button>
            <Button type="submit" disabled={savingUserSched}>
              {savingUserSched ? t('Saving...') : t('Save User Schedule')}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>
    </div>
  );
};

export default LiveTrackingMapV2;
