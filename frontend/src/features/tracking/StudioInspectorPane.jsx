import { useMemo, useState, useEffect, useCallback } from 'react';
import {
  Crosshair,
  Clock,
  Coffee,
  MapPin,
  Navigation,
  Route,
  Gauge,
  Loader2,
  ShieldAlert,
  Smartphone,
  Table2,
  ExternalLink,
  Info,
  Mail,
  Phone,
  Building,
  Copy,
  Check,
  User,
  ShieldCheck,
  RotateCcw,
  Ban,
} from 'lucide-react';
import {
  Badge,
  Button,
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '../../components/ui';
import { apiBaseUrl, crmFetch } from '../../utils/env.js';
import { useToast } from '../../components/NotificationContext';
import { createInitials, formatAge, formatIntervalLabel, formatPingHeartbeatSummary, getPointDwellMeta, getDeviceStatusBadgeMeta } from './trackingUtils.js';

export default function StudioInspectorPane({
  selectedUser,
  mode,
  date,
  trailData,
  loadingTrail,
  routeState,
  routeMode,
  inspectorTab,
  onChangeTab,
  playbackIdx,
  pingingUserId,
  isManager,
  onToggleMode,
  onRequestLivePing,
  onOpenScheduleModal,
  onFocusCoord,
  onSelectPingIdx,
  onOpenFullTables,
  onDeviceUpdated,
  t,
}) {
  const toast = useToast();
  const [infoModalOpen, setInfoModalOpen] = useState(false);
  const [copiedCoords, setCopiedCoords] = useState(false);
  const [devicesList, setDevicesList] = useState([]);
  const [devicesLoading, setDevicesLoading] = useState(false);
  const [deviceActionBusy, setDeviceActionBusy] = useState('');

  const fetchUserDevices = useCallback(async (uid) => {
    if (!uid || !isManager) {
      setDevicesList([]);
      return;
    }
    setDevicesLoading(true);
    try {
      const res = await crmFetch(`${apiBaseUrl}/user-devices?user_id=${uid}`);
      const data = await res.json();
      if (data?.success && Array.isArray(data.devices)) {
        setDevicesList(data.devices);
      } else {
        setDevicesList([]);
      }
    } catch {
      setDevicesList([]);
    } finally {
      setDevicesLoading(false);
    }
  }, [isManager]);

  useEffect(() => {
    if (selectedUser?.id && (infoModalOpen || inspectorTab === 'device')) {
      fetchUserDevices(selectedUser.id);
    }
  }, [selectedUser?.id, infoModalOpen, inspectorTab, fetchUserDevices]);

  const handleDeviceAction = async (action, deviceId = '') => {
    if (!selectedUser?.id) return;
    const busyKey = `${action}:${deviceId || 'all'}`;
    setDeviceActionBusy(busyKey);
    try {
      const res = await crmFetch(`${apiBaseUrl}/user-devices`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          user_id: selectedUser.id,
          ...(deviceId ? { device_id: deviceId } : {}),
        }),
      });
      const data = await res.json();
      if (data?.success) {
        toast.success(data.message || t('Device binding updated.'));
        await fetchUserDevices(selectedUser.id);
        onDeviceUpdated?.();
      } else {
        toast.error(data?.error || t('Unable to update device status.'));
      }
    } catch {
      toast.error(t('Network error updating device access.'));
    } finally {
      setDeviceActionBusy('');
    }
  };

  const points = useMemo(() => (Array.isArray(trailData?.points) ? trailData.points : []), [trailData]);
  const totalHeartbeats = useMemo(
    () => points.reduce((sum, pt) => sum + Math.max(1, Number(pt.heartbeat_count || 1)), 0),
    [points]
  );
  const stops = trailData?.stops || [];
  const events = trailData?.events || [];
  const steps = routeState?.steps || [];

  const handleCopyCoords = async () => {
    if (selectedUser?.latitude == null || selectedUser?.longitude == null) return;
    const coordStr = `${Number(selectedUser.latitude).toFixed(6)}, ${Number(selectedUser.longitude).toFixed(6)}`;
    try {
      await navigator.clipboard.writeText(coordStr);
      setCopiedCoords(true);
      setTimeout(() => setCopiedCoords(false), 1600);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const reversedPoints = useMemo(() => {
    const start = Math.max(0, points.length - 120);
    return points
      .slice(start)
      .map((pt, i) => ({ pt, origIdx: start + i }))
      .reverse();
  }, [points]);

  if (!selectedUser) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-6 text-center text-xs text-neutral-500">
        <MapPin className="h-8 w-8 text-neutral-300 mb-2" />
        <div className="font-semibold text-neutral-700">{t('Select a staff member')}</div>
        <p className="mt-1 max-w-[220px]">
          {t('Click anyone in the team list to inspect their stops, timeline pings, road steps, and device health.')}
        </p>
      </div>
    );
  }

  const isPinging = Number(pingingUserId) === Number(selectedUser.id);
  const displayDistanceKm =
    routeMode === 'road' && routeState?.ok
      ? routeState.distanceKm
      : trailData?.distance_km ?? selectedUser.distance_today_km ?? 0;

  return (
    <div className="h-full flex flex-col bg-white min-h-0">
      {/* Pinned Subject Header */}
      <div className="p-3.5 border-b border-neutral-200/80 space-y-3 shrink-0">
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`h-10 w-10 rounded-full flex items-center justify-center text-xs font-extrabold text-white shrink-0 ring-2 ring-offset-1 ${
                selectedUser.latitude == null
                  ? 'bg-neutral-400 ring-neutral-200'
                  : selectedUser.is_live
                    ? 'bg-emerald-600 ring-emerald-200'
                    : 'bg-amber-500 ring-amber-200'
              }`}
            >
              {createInitials(selectedUser.first_name, selectedUser.last_name)}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-sm font-bold text-neutral-900 truncate">
                  {selectedUser.first_name} {selectedUser.last_name}
                </span>
                <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                  {selectedUser.role}
                </Badge>
              </div>
              {selectedUser.device_label && (
                <div className="text-[11px] font-semibold text-indigo-700 flex items-center gap-1 mt-0.5 truncate">
                  <Smartphone className="h-3 w-3 shrink-0" />
                  <span className="truncate">{selectedUser.device_label}</span>
                </div>
              )}
              <div className="text-[11px] text-neutral-500 truncate mt-0.5">
                {selectedUser.address ||
                  (selectedUser.latitude != null
                    ? `${Number(selectedUser.latitude).toFixed(5)}, ${Number(selectedUser.longitude).toFixed(5)}`
                    : t('Awaiting GPS ping'))}
              </div>
              <div className="text-[10.5px] text-neutral-500 mt-0.5 flex items-center gap-1.5">
                <span
                  className={`inline-block h-1.5 w-1.5 rounded-full ${
                    selectedUser.latitude == null
                      ? 'bg-neutral-300'
                      : selectedUser.is_live
                        ? 'bg-emerald-500'
                        : 'bg-amber-500'
                  }`}
                />
                <span>{t('Last ping')}: {formatAge(selectedUser.seconds_ago, t)}</span>
                <span>•</span>
                <span>{selectedUser.captured_at ? String(selectedUser.captured_at).slice(0, 16) : date}</span>
              </div>
            </div>
          </div>

          {isManager && (
            <Button
              size="sm"
              disabled={isPinging}
              onClick={() => onRequestLivePing(selectedUser)}
              className="h-7 text-[11px] px-2.5 bg-indigo-600 hover:bg-indigo-700 text-white shrink-0"
            >
              {isPinging ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : <Crosshair className="h-3 w-3 mr-1" />}
              <span>{isPinging ? t('Pinging...') : t('Ping')}</span>
            </Button>
          )}
        </div>

        {/* Contextual Action Chips */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onToggleMode(mode === 'trail' ? 'live' : 'trail')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold border cursor-pointer transition-colors ${
              mode === 'trail'
                ? 'bg-blue-600 text-white border-blue-600'
                : 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100'
            }`}
          >
            {mode === 'trail' ? <Navigation className="h-3 w-3" /> : <Route className="h-3 w-3" />}
            <span>{mode === 'trail' ? t('Switch to Team Map') : t('Plot Travel Route')}</span>
          </button>

          {isManager && (
            <button
              type="button"
              onClick={() => onOpenScheduleModal(selectedUser)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold border border-neutral-200 bg-white hover:bg-neutral-50 text-neutral-700 cursor-pointer"
            >
              <Clock className="h-3 w-3 text-neutral-500" />
              <span>
                {selectedUser.tracking_enabled === 0
                  ? t('Paused')
                  : `${formatIntervalLabel(selectedUser.tracking_interval_seconds)}${selectedUser.user_override_interval_seconds ? ' ★' : ''}`}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setInfoModalOpen(true)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 cursor-pointer transition-colors"
            title={t('View full user information')}
          >
            <Info className="h-3 w-3" />
            <span>{t('User Info')}</span>
          </button>

          {selectedUser.services_enabled === 0 && (
            <Badge variant="outline" className="text-[10px] bg-rose-50 text-rose-700 border-rose-200">
              {t('GPS Off')}
            </Badge>
          )}
          {selectedUser.permission_mode === 'denied' && (
            <Badge variant="outline" className="text-[10px] bg-rose-50 text-rose-700 border-rose-200">
              {t('Denied')}
            </Badge>
          )}
          {selectedUser.permission_mode === 'while_using' && (
            <Badge variant="outline" className="text-[10px] bg-amber-50 text-amber-700 border-amber-200">
              {t('While Using')}
            </Badge>
          )}
        </div>

        {/* 4 Compact Telemetry Stat Tiles */}
        <div className="grid grid-cols-4 gap-1.5">
          <div className="rounded-lg bg-neutral-50 border border-neutral-200/80 p-2 text-center">
            <div className="text-xs font-bold text-blue-600 truncate">{displayDistanceKm} km</div>
            <div className="text-[10px] text-neutral-500 mt-0.5">{t('Distance')}</div>
          </div>
          <div className="rounded-lg bg-neutral-50 border border-neutral-200/80 p-2 text-center">
            <div className="text-xs font-bold text-neutral-900 truncate">
              {trailData?.travel_minutes ?? 0}m / {trailData?.stop_minutes ?? 0}m
            </div>
            <div className="text-[10px] text-neutral-500 mt-0.5">{t('Move/Idle')}</div>
          </div>
          <div className="rounded-lg bg-neutral-50 border border-neutral-200/80 p-2 text-center">
            <div className="text-xs font-bold text-indigo-600 truncate">
              {trailData?.max_speed_kmh ?? selectedUser.speed_kmh ?? 0} km/h
            </div>
            <div className="text-[10px] text-neutral-500 mt-0.5">{t('Max Speed')}</div>
          </div>
          <div
            className="rounded-lg bg-neutral-50 border border-neutral-200/80 p-2 text-center"
            title={totalHeartbeats > points.length ? `${points.length} ${t('Pings')} • ${totalHeartbeats} ${t('Online Heartbeats')}` : undefined}
          >
            <div className="text-xs font-bold text-amber-600 truncate">
              {points.length} / {stops.length}
            </div>
            <div className="text-[10px] text-neutral-500 mt-0.5 truncate">
              {totalHeartbeats > points.length ? `${totalHeartbeats} ${t('pings')}` : t('Pings/Stops')}
            </div>
          </div>
        </div>

        {/* Inspector Sub-Tabs */}
        <div className="grid grid-cols-4 gap-1 bg-neutral-100 p-0.5 rounded-lg border border-neutral-200/80">
          {[
            { key: 'stops', label: `${t('Stops')} (${stops.length})` },
            { key: 'logs', label: `${t('Pings')} (${formatPingHeartbeatSummary(points.length, totalHeartbeats)})` },
            { key: 'steps', label: `${t('Route')} (${steps.length})` },
            { key: 'device', label: `${t('Device')} (${events.length})` },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => onChangeTab(tab.key)}
              className={`py-1 px-1 rounded-md text-[10.5px] font-semibold cursor-pointer transition-all truncate ${
                inspectorTab === tab.key
                  ? 'bg-white text-neutral-900 shadow-2xs'
                  : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable Inspector Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2 min-h-0">
        {loadingTrail && points.length === 0 ? (
          <div className="py-10 flex flex-col items-center justify-center text-xs text-neutral-500 gap-2">
            <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
            <span>{t('Fetching travel timeline...')}</span>
          </div>
        ) : inspectorTab === 'stops' ? (
          stops.length === 0 ? (
            <div className="py-8 text-center text-xs text-neutral-500">
              <Coffee className="h-6 w-6 text-neutral-300 mx-auto mb-1.5" />
              <div>{t('No stops longer than 2 min detected.')}</div>
            </div>
          ) : (
            stops.map((st) => (
              <button
                key={st.index}
                type="button"
                onClick={() => onFocusCoord(st.latitude, st.longitude, 17)}
                className="w-full text-left p-2.5 rounded-xl border border-neutral-200 hover:border-amber-300 hover:bg-amber-50/40 transition-colors flex items-start justify-between gap-2 cursor-pointer"
              >
                <div className="flex items-start gap-2 min-w-0">
                  <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-amber-500 text-white text-[10.5px] font-bold shrink-0 mt-0.5">
                    S{st.index}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-neutral-900 truncate">
                      {st.address || `${st.latitude.toFixed(5)}, ${st.longitude.toFixed(5)}`}
                    </div>
                    <div className="text-[10.5px] text-neutral-500 mt-0.5">
                      {String(st.arrived_at).slice(11, 16)} → {String(st.departed_at).slice(11, 16)} • {st.ping_count}{' '}
                      {t('pings')}
                    </div>
                  </div>
                </div>
                <Badge variant="outline" className="text-[10.5px] bg-amber-50 text-amber-800 border-amber-200 shrink-0">
                  {st.duration_minutes}m
                </Badge>
              </button>
            ))
          )
        ) : inspectorTab === 'logs' ? (
          points.length === 0 ? (
            <div className="py-8 text-center text-xs text-neutral-500">
              {t('No route coordinates recorded for this user on')} {date}.
            </div>
          ) : (
            <>
              {points.length > 120 && (
                <div className="text-[10.5px] text-neutral-500 bg-neutral-50 border border-neutral-200 rounded-lg px-2.5 py-1.5 flex items-center justify-between">
                  <span>
                    {t('Showing latest 120 of')} {points.length} {t('pings')}
                  </span>
                  <button
                    type="button"
                    onClick={onOpenFullTables}
                    className="text-indigo-600 font-semibold hover:underline cursor-pointer"
                  >
                    {t('View All')}
                  </button>
                </div>
              )}
              {reversedPoints.map(({ pt, origIdx }) => {
                const isCurr = mode === 'trail' && playbackIdx === origIdx;
                const dwellMeta = getPointDwellMeta(pt, String(date).includes('→'));
                return (
                  <button
                    key={origIdx}
                    type="button"
                    onClick={() => onSelectPingIdx(origIdx, pt)}
                    className={`w-full text-left p-2.5 rounded-xl border transition-colors cursor-pointer space-y-1 ${
                      isCurr
                        ? 'border-indigo-500 bg-indigo-50/60'
                        : 'border-neutral-200 hover:bg-neutral-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                        <span className="text-[11px] font-bold text-neutral-900">#{origIdx + 1}</span>
                        <span className="text-[11px] font-mono text-neutral-600">
                          {String(date).includes('→')
                            ? String(pt.captured_at).slice(5, 19)
                            : String(pt.captured_at).slice(11, 19)}
                        </span>
                        {dwellMeta && (
                          <>
                            <span className="text-[10.5px] font-mono text-amber-700">
                              → {dwellMeta.endSlice}
                            </span>
                            <Badge variant="outline" className="text-[9.5px] px-1 py-0 bg-amber-50 text-amber-800 border-amber-200">
                              {dwellMeta.count}x {t('Stationary')}
                            </Badge>
                          </>
                        )}
                        {pt.source === 'offline_sync' && (
                          <Badge variant="outline" className="text-[9.5px] px-1 py-0 bg-indigo-50 text-indigo-700 border-indigo-200">
                            {t('Offline Sync')}
                          </Badge>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        {pt.speed_kmh != null && (
                          <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                            <Gauge className="h-2.5 w-2.5 mr-0.5 inline" />
                            {pt.speed_kmh} km/h
                          </Badge>
                        )}
                        {pt.accuracy != null && (
                          <span className="text-[10px] text-neutral-400">±{Math.round(pt.accuracy)}m</span>
                        )}
                      </div>
                    </div>
                    <div className="text-[11px] text-neutral-600 truncate">
                      {pt.address || `${Number(pt.latitude).toFixed(5)}, ${Number(pt.longitude).toFixed(5)}`}
                    </div>
                  </button>
                );
              })}
            </>
          )
        ) : inspectorTab === 'steps' ? (
          steps.length === 0 ? (
            <div className="py-8 text-center text-xs text-neutral-500 space-y-1">
              <Route className="h-6 w-6 text-neutral-300 mx-auto mb-1" />
              <div>
                {routeState?.loading
                  ? t('Snapping roads...')
                  : points.length < 2
                    ? t('Need at least 2 points for road segments.')
                    : routeState?.fallbackReason === 'stationary'
                      ? t('Stationary Cluster')
                      : t('Enable Road Route in Travel mode to compute road turn segments.')}
              </div>
            </div>
          ) : (
            steps.map((st) => (
              <button
                key={st.index}
                type="button"
                onClick={() => onFocusCoord(st.latitude, st.longitude, 16)}
                className="w-full text-left p-2.5 rounded-xl border border-neutral-200 hover:border-blue-300 hover:bg-blue-50/40 transition-colors flex items-start justify-between gap-2 cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-neutral-900 truncate">
                    {st.index}. {st.roadName}
                  </div>
                  <div className="text-[10.5px] text-neutral-500 mt-0.5">{st.maneuver}</div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-[11px] font-bold text-blue-600">
                    {st.distanceMeters >= 1000 ? `${st.distanceKm} km` : `${st.distanceMeters} m`}
                  </div>
                  <div className="text-[10px] text-neutral-400">~{st.durationMin}m</div>
                </div>
              </button>
            ))
          )
        ) : (
          <div className="space-y-2.5">
            <div className="p-3 rounded-xl border border-neutral-200 bg-neutral-50/70 space-y-1.5 text-xs">
              <div className="flex items-center justify-between font-semibold text-neutral-900">
                <span className="flex items-center gap-1.5">
                  <Smartphone className="h-3.5 w-3.5 text-neutral-500" />
                  <span>{t('Tracking Policy & Permissions')}</span>
                </span>
                {isManager && (
                  <button
                    type="button"
                    onClick={() => onOpenScheduleModal(selectedUser)}
                    className="text-indigo-600 text-[11px] font-semibold hover:underline cursor-pointer"
                  >
                    {t('Edit')}
                  </button>
                )}
              </div>
              <div className="flex justify-between text-[11px] text-neutral-600">
                <span>{t('Schedule Interval')}</span>
                <strong>
                  {selectedUser.tracking_enabled === 0
                    ? t('Paused')
                    : `${formatIntervalLabel(selectedUser.tracking_interval_seconds)} (${selectedUser.user_override_interval_seconds ? t('Custom') : t('Default')})`}
                </strong>
              </div>
              <div className="flex justify-between text-[11px] text-neutral-600">
                <span>{t('GPS Services')}</span>
                <strong>{selectedUser.services_enabled === 0 ? t('GPS Off') : t('Enabled')}</strong>
              </div>
              <div className="flex justify-between text-[11px] text-neutral-600">
                <span>{t('Permission Mode')}</span>
                <strong>{selectedUser.permission_mode || 'always'}</strong>
              </div>
              {selectedUser.device_label && (
                <div className="flex justify-between text-[11px] text-neutral-600">
                  <span>{t('Active Device')}</span>
                  <strong className="text-indigo-700 truncate max-w-[165px]">{selectedUser.device_label}</strong>
                </div>
              )}
              {isManager && (
                <div className="pt-2 mt-1 border-t border-neutral-200/80 flex items-center justify-between gap-2">
                  <span className="text-[10.5px] text-neutral-500">
                    {devicesList.length > 0
                      ? `${devicesList.filter((d) => d.status === 'approved').length} ${t('Active')} • ${devicesList.filter((d) => d.status !== 'approved' && d.status !== 'blocked').length} ${t('Inactive')} • ${devicesList.filter((d) => d.status === 'blocked').length} ${t('Blocked')}`
                      : t('Hardware Device Lock')}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setInfoModalOpen(true)}
                      className="text-[10.5px] font-semibold text-indigo-600 hover:underline cursor-pointer"
                    >
                      {t('Manage')}
                    </button>
                    {devicesList.some((d) => d.status === 'approved' || d.status === 'blocked') && (
                      <button
                        type="button"
                        disabled={deviceActionBusy !== ''}
                        onClick={() => handleDeviceAction('reset_user_devices')}
                        className="px-2 py-0.5 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[10.5px] font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {deviceActionBusy === 'reset_user_devices:all' ? t('Resetting...') : t('Reset Lock')}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {selectedUser.blocked_attempts_count > 0 && Array.isArray(selectedUser.blocked_devices) && (
              <div className="p-2.5 rounded-xl border border-rose-200 bg-rose-50/70 space-y-1 text-xs">
                <div className="flex items-center gap-1.5 font-bold text-rose-800">
                  <ShieldAlert className="h-3.5 w-3.5 text-rose-600" />
                  <span>{t('Blocked Sign-In Attempts')} ({selectedUser.blocked_attempts_count})</span>
                </div>
                {selectedUser.blocked_devices.map((bd) => (
                  <div key={bd.device_id} className="text-[11px] text-rose-700">
                    <strong>{bd.device_label}</strong>: {bd.blocked_reason || t('Blocked by strict device lock')}
                  </div>
                ))}
              </div>
            )}

            {events.length === 0 ? (
              <div className="py-5 text-center text-xs text-neutral-500">
                {t('No device alerts or offline sync events logged on')} {date}.
              </div>
            ) : (
              events.map((ev, idx) => (
                <div
                  key={ev.id || idx}
                  className={`p-2.5 rounded-xl border text-xs flex items-start gap-2 ${
                    ev.event_type === 'unauthorized_device_login' || ev.event_type === 'device_blocked'
                      ? 'border-rose-200 bg-rose-50/60'
                      : 'border-amber-200 bg-amber-50/40'
                  }`}
                >
                  <ShieldAlert
                    className={`h-3.5 w-3.5 shrink-0 mt-0.5 ${
                      ev.event_type === 'unauthorized_device_login' || ev.event_type === 'device_blocked'
                        ? 'text-rose-600'
                        : 'text-amber-600'
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-neutral-900 flex items-center justify-between gap-2">
                      <span className="truncate">{ev.event_type || t('Device Event')}</span>
                      <span className="text-[10px] font-mono text-neutral-500 shrink-0">
                        {String(ev.occurred_at || ev.created_at || ev.captured_at || '').slice(11, 19)}
                      </span>
                    </div>
                    {(ev.details || ev.detail) && (
                      <div className="text-[11px] text-neutral-600 mt-0.5">{ev.details || ev.detail}</div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Footer Full Table Launcher */}
      <div className="p-2.5 border-t border-neutral-200/80 bg-neutral-50/70 shrink-0">
        <button
          type="button"
          onClick={onOpenFullTables}
          className="w-full py-2 px-3 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 text-xs font-semibold text-neutral-800 flex items-center justify-center gap-2 cursor-pointer transition-colors"
        >
          <Table2 className="h-3.5 w-3.5 text-indigo-600" />
          <span>{t('Open Full CSV & Audit Tables')}</span>
          <ExternalLink className="h-3 w-3 text-neutral-400" />
        </button>
      </div>

      {/* Detailed User Information Modal */}
      <Dialog open={infoModalOpen} onClose={() => setInfoModalOpen(false)} maxWidth="2xl">
        <DialogHeader>
          <div className="flex items-center gap-3 pr-6">
            <div
              className={`h-12 w-12 rounded-full flex items-center justify-center text-sm font-extrabold text-white shrink-0 ring-2 ring-offset-2 ${
                selectedUser.latitude == null
                  ? 'bg-neutral-400 ring-neutral-200'
                  : selectedUser.is_live
                    ? 'bg-emerald-600 ring-emerald-200'
                    : 'bg-amber-500 ring-amber-200'
              }`}
            >
              {createInitials(selectedUser.first_name, selectedUser.last_name)}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <DialogTitle className="text-base">
                  {selectedUser.first_name} {selectedUser.last_name}
                </DialogTitle>
                <Badge variant="outline" className="text-[11px]">
                  {selectedUser.role}
                </Badge>
                <Badge
                  variant="outline"
                  className={`text-[11px] ${
                    selectedUser.latitude == null
                      ? 'bg-neutral-100 text-neutral-600 border-neutral-200'
                      : selectedUser.is_live
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-amber-50 text-amber-700 border-amber-200'
                  }`}
                >
                  {selectedUser.latitude == null
                    ? t('No GPS')
                    : selectedUser.is_live
                      ? t('Live')
                      : t('Recent')}
                </Badge>
              </div>
              <DialogDescription className="text-xs mt-1">
                {t('User ID')}: #{selectedUser.id}
                {selectedUser.device_label ? ` • ${selectedUser.device_label}` : ''}
                {` • ${t('Range')}: ${date}`}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-4 my-2 text-xs">
          {/* Contact & Organization */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="p-3 rounded-xl border border-neutral-200 bg-neutral-50/70">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-neutral-500 mb-1">
                <Mail className="h-3.5 w-3.5" />
                <span>{t('Email')}</span>
              </div>
              {selectedUser.email ? (
                <a
                  href={`mailto:${selectedUser.email}`}
                  className="font-semibold text-neutral-900 hover:text-indigo-600 break-all"
                >
                  {selectedUser.email}
                </a>
              ) : (
                <span className="text-neutral-400">—</span>
              )}
            </div>

            <div className="p-3 rounded-xl border border-neutral-200 bg-neutral-50/70">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-neutral-500 mb-1">
                <Phone className="h-3.5 w-3.5" />
                <span>{t('Contact')}</span>
              </div>
              {selectedUser.contact ? (
                <a
                  href={`tel:${selectedUser.contact}`}
                  className="font-semibold text-neutral-900 hover:text-indigo-600"
                >
                  {selectedUser.contact}
                </a>
              ) : (
                <span className="text-neutral-400">—</span>
              )}
            </div>

            <div className="p-3 rounded-xl border border-neutral-200 bg-neutral-50/70">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-neutral-500 mb-1">
                <Building className="h-3.5 w-3.5" />
                <span>{t('Workspace')}</span>
              </div>
              <div className="font-semibold text-neutral-900 truncate">
                {selectedUser.tenant_name || `#${selectedUser.tenant_id || '—'}`}
              </div>
            </div>
          </div>

          {/* Latest Location & GPS Coordinates */}
          <div className="p-3.5 rounded-xl border border-neutral-200 bg-white space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-bold text-neutral-900">
                <MapPin className="h-4 w-4 text-blue-600" />
                <span>{t('Last Known Location')}</span>
              </div>
              {selectedUser.latitude != null && selectedUser.longitude != null && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleCopyCoords}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-neutral-200 bg-neutral-50 hover:bg-neutral-100 text-[11px] font-semibold text-neutral-700 cursor-pointer"
                  >
                    {copiedCoords ? (
                      <Check className="h-3 w-3 text-emerald-600" />
                    ) : (
                      <Copy className="h-3 w-3 text-neutral-500" />
                    )}
                    <span>{copiedCoords ? t('Copied') : t('Copy Coords')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onFocusCoord(selectedUser.latitude, selectedUser.longitude, 16);
                      setInfoModalOpen(false);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-[11px] font-semibold text-indigo-700 cursor-pointer"
                  >
                    <Crosshair className="h-3 w-3" />
                    <span>{t('Center on Map')}</span>
                  </button>
                  <a
                    href={`https://www.google.com/maps?q=${Number(selectedUser.latitude)},${Number(selectedUser.longitude)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-neutral-200 bg-white hover:bg-neutral-50 text-[11px] font-semibold text-neutral-700"
                  >
                    <ExternalLink className="h-3 w-3" />
                    <span>{t('Google Maps')}</span>
                  </a>
                </div>
              )}
            </div>

            <div className="text-xs text-neutral-800 bg-neutral-50 border border-neutral-200/80 rounded-lg p-2.5 leading-relaxed">
              {selectedUser.address || t('No reverse-geocoded address available.')}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
              <div className="p-2 rounded-lg bg-neutral-50 border border-neutral-200/70">
                <div className="text-neutral-500">{t('Coordinates')}</div>
                <div className="font-mono font-semibold text-neutral-900 mt-0.5 truncate">
                  {selectedUser.latitude != null
                    ? `${Number(selectedUser.latitude).toFixed(5)}, ${Number(selectedUser.longitude).toFixed(5)}`
                    : '—'}
                </div>
              </div>
              <div className="p-2 rounded-lg bg-neutral-50 border border-neutral-200/70">
                <div className="text-neutral-500">{t('Last Ping Time')}</div>
                <div className="font-semibold text-neutral-900 mt-0.5 truncate">
                  {selectedUser.captured_at || t('No ping yet')}
                </div>
              </div>
              <div className="p-2 rounded-lg bg-neutral-50 border border-neutral-200/70">
                <div className="text-neutral-500">{t('Accuracy & Speed')}</div>
                <div className="font-semibold text-neutral-900 mt-0.5">
                  {selectedUser.accuracy != null ? `±${Math.round(selectedUser.accuracy)}m` : '—'} •{' '}
                  {selectedUser.speed_kmh != null ? `${selectedUser.speed_kmh} km/h` : '0 km/h'}
                </div>
              </div>
              <div className="p-2 rounded-lg bg-neutral-50 border border-neutral-200/70">
                <div className="text-neutral-500">{t('Motion & Source')}</div>
                <div className="font-semibold text-neutral-900 mt-0.5 truncate">
                  {selectedUser.is_moving ? t('Moving') : t('Stationary')} • {selectedUser.source || '—'}
                </div>
              </div>
            </div>
          </div>

          {/* Schedule, Range Stats & Device Health */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3.5 rounded-xl border border-neutral-200 bg-white space-y-2">
              <div className="flex items-center gap-1.5 font-bold text-neutral-900">
                <User className="h-4 w-4 text-indigo-600" />
                <span>{t('Range & Schedule Summary')}</span>
              </div>
              <div className="space-y-1.5 text-[11.5px]">
                <div className="flex justify-between">
                  <span className="text-neutral-500">{t('Distance')}</span>
                  <strong className="text-blue-600">{displayDistanceKm} km</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-500">{t('Pings / Heartbeats')}</span>
                  <strong>
                    {points.length || selectedUser.pings_today || 0} / {selectedUser.heartbeats_today || points.length || 0}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-500">{t('Travel vs Stop')}</span>
                  <strong>
                    {trailData?.travel_minutes ?? 0}m / {trailData?.stop_minutes ?? 0}m {t('idle')}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-500">{t('Schedule Interval')}</span>
                  <strong>
                    {selectedUser.tracking_enabled === 0
                      ? t('Paused')
                      : `${t('Every')} ${formatIntervalLabel(selectedUser.tracking_interval_seconds)} (${selectedUser.user_override_interval_seconds ? t('Custom') : t('Default')})`}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-500">{t('Min Distance Filter')}</span>
                  <strong>{selectedUser.min_distance_meters ?? 25} m</strong>
                </div>
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-neutral-200 bg-white space-y-2">
              <div className="flex items-center gap-1.5 font-bold text-neutral-900">
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
                <span>{t('Device & Permission Status')}</span>
              </div>
              <div className="space-y-1.5 text-[11.5px]">
                <div className="flex justify-between">
                  <span className="text-neutral-500">{t('Device OS')}</span>
                  <strong className="uppercase">{selectedUser.device_os || '—'}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-500">{t('GPS Services')}</span>
                  <strong className={selectedUser.services_enabled === 0 ? 'text-rose-600' : 'text-emerald-700'}>
                    {selectedUser.services_enabled === 0 ? t('GPS Off') : t('Enabled')}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-500">{t('Permission Mode')}</span>
                  <strong>{selectedUser.permission_mode || 'unknown'}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-500">{t('Latest Event')}</span>
                  <strong className="truncate max-w-[160px]">{selectedUser.last_event_type || '—'}</strong>
                </div>
                {selectedUser.last_event_details && (
                  <div className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-md p-2 mt-1">
                    {selectedUser.last_event_details}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Registered & Blocked Devices (Strict Device Binding) */}
          {isManager && (
            <div className="p-3.5 rounded-xl border border-neutral-200 bg-white space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-bold text-neutral-900">
                  <Smartphone className="h-4 w-4 text-indigo-600" />
                  <span>{t('Registered & Blocked Mobile Devices')}</span>
                </div>
                {devicesList.length > 0 && (
                  <button
                    type="button"
                    disabled={deviceActionBusy !== ''}
                    onClick={() => handleDeviceAction('reset_user_devices')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 text-[11px] font-semibold text-rose-700 cursor-pointer disabled:opacity-50"
                  >
                    {deviceActionBusy === 'reset_user_devices:all' ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <RotateCcw className="h-3 w-3" />
                    )}
                    <span>{t('Reset Device Lock')}</span>
                  </button>
                )}
              </div>

              {devicesLoading ? (
                <div className="py-3 flex items-center gap-2 text-xs text-neutral-500">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
                  <span>{t('Loading bound devices...')}</span>
                </div>
              ) : devicesList.length === 0 ? (
                <div className="text-[11.5px] text-neutral-500 bg-neutral-50 border border-neutral-200/70 rounded-lg p-2.5">
                  {t('No smartphone bound yet. The first verified mobile login will automatically bind to this account.')}
                </div>
              ) : (
                <div className="space-y-2">
                  {devicesList.map((dev) => {
                    const statusMeta = getDeviceStatusBadgeMeta(dev.status, t);
                    return (
                      <div
                        key={dev.device_id}
                        className={`p-2.5 rounded-lg border flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${statusMeta.cardClass}`}
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold text-neutral-900 text-xs">
                              {dev.device_label || dev.device_name}
                            </span>
                            <Badge variant="outline" className={`text-[10px] inline-flex items-center gap-1 ${statusMeta.badgeClass}`}>
                              <span className={`inline-block h-1.5 w-1.5 rounded-full ${statusMeta.dotClass}`} />
                              {statusMeta.label}
                            </Badge>
                            {dev.is_primary && dev.status === 'approved' && (
                              <Badge variant="outline" className="text-[10px] bg-indigo-50 text-indigo-700 border-indigo-200">
                                {t('Primary')}
                              </Badge>
                            )}
                          </div>
                          <div className="text-[10.5px] text-neutral-500 flex flex-wrap items-center gap-2">
                            <span className="uppercase">{dev.os_name || 'mobile'} {dev.os_version || ''}</span>
                            {dev.app_version && <span>• v{dev.app_version}</span>}
                            {dev.last_ip && <span>• IP: {dev.last_ip}</span>}
                            {dev.last_seen_at && <span>• {t('Last seen')}: {dev.last_seen_at}</span>}
                          </div>
                          {dev.blocked_reason && (
                            <div className="text-[10.5px] text-rose-700 font-medium">
                              {dev.blocked_reason} ({dev.blocked_attempts} {t('attempts')})
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {dev.status !== 'approved' && (
                            <button
                              type="button"
                              disabled={deviceActionBusy !== ''}
                              onClick={() => handleDeviceAction('approve_device', dev.device_id)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-[10.5px] font-semibold text-emerald-700 cursor-pointer disabled:opacity-50"
                            >
                              <ShieldCheck className="h-3 w-3" />
                              <span>{t('Set Active')}</span>
                            </button>
                          )}
                          {dev.status === 'approved' && (
                            <button
                              type="button"
                              disabled={deviceActionBusy !== ''}
                              onClick={() => handleDeviceAction('deactivate_device', dev.device_id)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-neutral-300 bg-white hover:bg-neutral-100 text-[10.5px] font-semibold text-neutral-700 cursor-pointer disabled:opacity-50"
                            >
                              <RotateCcw className="h-3 w-3" />
                              <span>{t('Set Inactive')}</span>
                            </button>
                          )}
                          {dev.status !== 'blocked' && (
                            <button
                              type="button"
                              disabled={deviceActionBusy !== ''}
                              onClick={() => handleDeviceAction('block_device', dev.device_id)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-rose-200 bg-white hover:bg-rose-50 text-[10.5px] font-semibold text-rose-700 cursor-pointer disabled:opacity-50"
                            >
                              <Ban className="h-3 w-3" />
                              <span>{t('Block')}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        <DialogFooter>
          {isManager && (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setInfoModalOpen(false);
                  onOpenScheduleModal(selectedUser);
                }}
              >
                <Clock className="h-3.5 w-3.5 mr-1.5" />
                {t('Edit Schedule')}
              </Button>
              <Button
                type="button"
                disabled={isPinging}
                onClick={() => onRequestLivePing(selectedUser)}
                className="bg-indigo-600 hover:bg-indigo-700 text-white"
              >
                {isPinging ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : <Crosshair className="h-3.5 w-3.5 mr-1.5" />}
                {isPinging ? t('Pinging...') : t('Live Now')}
              </Button>
            </>
          )}
          <Button type="button" variant="outline" onClick={() => setInfoModalOpen(false)}>
            {t('Close')}
          </Button>
        </DialogFooter>
      </Dialog>
    </div>
  );
}
