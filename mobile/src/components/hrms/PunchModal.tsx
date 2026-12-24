import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  ScrollView,
} from 'react-native';
import * as Location from 'expo-location';
import {
  X,
  Building2,
  Home,
  MapPin,
  Navigation,
  CheckCircle2,
  AlertTriangle,
  Clock,
} from 'lucide-react-native';
import { apiFetch } from '../../api/client';
import { useTheme } from '../../context/ThemeContext';
import { useLocationTracking } from '../../context/LocationTrackingContext';
import { useWorkUpdate } from '../../context/WorkUpdateContext';
import { Card, Badge, Button, KeyboardModal } from '../ui/Primitives';
import { getLocalDateString } from '../../constants/hrms';
import { notify } from '../../utils/feedback';
import { useI18n } from '../../i18n/I18nContext';

function withGpsTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T | null> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(null);
      }
    }, timeoutMs);
    promise
      .then((val) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(val);
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(null);
        }
      });
  });
}

export interface PunchOfficeInfo {
  id?: number;
  name?: string;
  address?: string;
  latitude?: number | string;
  longitude?: number | string;
  radius_meters?: number | null;
}

export interface PunchPolicyInfo {
  geofence_enabled?: number | boolean;
  geofence_radius_meters?: number;
  allow_wfh?: number | boolean;
  wfh_requires_approval?: number | boolean;
}

interface Props {
  visible: boolean;
  kind: 'in' | 'out';
  employeeId?: number | null;
  isAdmin?: boolean;
  todayRecord?: any | null;
  office?: PunchOfficeInfo | null;
  policy?: PunchPolicyInfo | null;
  wfhApprovedToday?: boolean;
  onRequestWfh?: () => void;
  onClose: () => void;
  onSuccess: () => void;
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export const PunchModal: React.FC<Props> = ({
  visible,
  kind,
  employeeId,
  isAdmin,
  todayRecord,
  office,
  policy,
  wfhApprovedToday,
  onRequestWfh,
  onClose,
  onSuccess,
}) => {
  const { t: _t } = useI18n();
  const { colors } = useTheme();
  const { lastPoint, syncServerConfig } = useLocationTracking();
  const { refreshStatus: refreshWorkUpdateStatus } = useWorkUpdate();
  const lastPointRef = useRef(lastPoint);
  lastPointRef.current = lastPoint;
  const gpsReqIdRef = useRef(0);

  const [workMode, setWorkMode] = useState<'office' | 'wfh'>('office');
  const [coords, setCoords] = useState<{ lat: number; lng: number; accuracy: number } | null>(null);
  const [addressText, setAddressText] = useState('');
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [fetchedPolicy, setFetchedPolicy] = useState<PunchPolicyInfo | null>(null);

  const effectivePolicy = policy || fetchedPolicy;
  const geofenceEnabled = Boolean(Number(effectivePolicy?.geofence_enabled ?? 0));
  const allowWfh = effectivePolicy?.allow_wfh === undefined ? true : Boolean(Number(effectivePolicy.allow_wfh));
  const wfhRequiresApproval = Boolean(Number(effectivePolicy?.wfh_requires_approval ?? 0));
  const allowedRadius = Number(office?.radius_meters || effectivePolicy?.geofence_radius_meters || 100);

  const resolveAddressInBackground = useCallback(async (lat: number, lng: number, reqId: number) => {
    try {
      const geo = await withGpsTimeout(Location.reverseGeocodeAsync({ latitude: lat, longitude: lng }), 4000);
      if (gpsReqIdRef.current !== reqId) return;
      if (geo && geo[0]) {
        const g = geo[0];
        const text = [g.name, g.street, g.subregion || g.district, g.city]
          .filter(Boolean)
          .slice(0, 4)
          .join(', ');
        if (text) setAddressText(text);
      }
    } catch {
      // non-blocking address lookup
    }
  }, []);

  const refreshGps = useCallback(async () => {
    const reqId = ++gpsReqIdRef.current;
    setLocating(true);
    setLocError('');

    // Fast-seed from live tracker point so UI renders immediately while fetching a fresh fix
    const cachedLivePoint = lastPointRef.current;
    if (cachedLivePoint && Number.isFinite(cachedLivePoint.latitude) && Number.isFinite(cachedLivePoint.longitude)) {
      setCoords({
        lat: cachedLivePoint.latitude,
        lng: cachedLivePoint.longitude,
        accuracy: Math.round(cachedLivePoint.accuracy || 0),
      });
      if (cachedLivePoint.address) {
        setAddressText(cachedLivePoint.address);
      }
    }

    try {
      const servicesOn = await Location.hasServicesEnabledAsync().catch(() => true);
      if (gpsReqIdRef.current !== reqId) return;
      if (!servicesOn) {
        setLocError(_t("Device GPS / Location is turned off. Please enable Location services."));
        return;
      }

      const { status } = await Location.requestForegroundPermissionsAsync();
      if (gpsReqIdRef.current !== reqId) return;
      if (status !== 'granted') {
        setLocError(_t("Location permission denied. Please allow location access."));
        return;
      }

      // Check OS cached recent position first (< 3 mins old) for instant feedback
      const recentKnown = await withGpsTimeout(
        Location.getLastKnownPositionAsync({ maxAge: 180000 }),
        1500
      );
      if (gpsReqIdRef.current !== reqId) return;
      if (recentKnown?.coords) {
        setCoords({
          lat: recentKnown.coords.latitude,
          lng: recentKnown.coords.longitude,
          accuracy: Math.round(recentKnown.coords.accuracy || 0),
        });
      }

      // Try Balanced first (fast Wi-Fi/Cell/GPS indoors: ~1-3s), bounded by timeout so it never hangs forever
      let pos = await withGpsTimeout(
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
        5500
      );
      if (gpsReqIdRef.current !== reqId) return;

      if (!pos) {
        pos = await withGpsTimeout(
          Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
          5500
        );
      }
      if (gpsReqIdRef.current !== reqId) return;

      if (!pos) {
        pos = recentKnown || (await withGpsTimeout(Location.getLastKnownPositionAsync(), 1500));
      }
      if (gpsReqIdRef.current !== reqId) return;

      if (!pos && cachedLivePoint && Number.isFinite(cachedLivePoint.latitude) && Number.isFinite(cachedLivePoint.longitude)) {
        // Keep seeded lastPoint if fresh GPS timed out indoors
        if (!cachedLivePoint.address) {
          void resolveAddressInBackground(cachedLivePoint.latitude, cachedLivePoint.longitude, reqId);
        }
        return;
      }

      if (!pos) {
        setLocError(_t("Could not get GPS coordinates indoors. Tap Refresh GPS to retry."));
        return;
      }

      const lat = pos.coords.latitude;
      const lng = pos.coords.longitude;
      const accuracy = Math.round(pos.coords.accuracy || 0);
      setCoords({ lat, lng, accuracy });
      void resolveAddressInBackground(lat, lng, reqId);
    } finally {
      if (gpsReqIdRef.current === reqId) {
        setLocating(false);
      }
    }
  }, [_t, resolveAddressInBackground]);

  useEffect(() => {
    if (!visible) return;
    setSubmitError('');
    setCoords(null);
    setAddressText('');
    setLocError('');
    if (kind === 'out' && todayRecord?.work_mode === 'wfh') {
      setWorkMode('wfh');
    } else {
      setWorkMode('office');
    }
    if (!policy) {
      apiFetch('/hrms/attendance/settings')
        .then((res) => {
          if (res?.success && res.data) {
            setFetchedPolicy({
              geofence_enabled: res.data.geofence_enabled,
              geofence_radius_meters: res.data.geofence_radius_meters,
              allow_wfh: res.data.allow_wfh,
              wfh_requires_approval: res.data.wfh_requires_approval,
            });
          }
        })
        .catch(() => {});
    }
    void refreshGps();
  }, [visible, kind, todayRecord?.work_mode, policy, refreshGps]);

  const officeLat = office?.latitude != null ? Number(office.latitude) : null;
  const officeLng = office?.longitude != null ? Number(office.longitude) : null;
  const hasOfficeCoords =
    officeLat !== null &&
    officeLng !== null &&
    !Number.isNaN(officeLat) &&
    !Number.isNaN(officeLng) &&
    (Math.abs(officeLat) > 0.0001 || Math.abs(officeLng) > 0.0001);
  const distanceM =
    coords && hasOfficeCoords
      ? haversineMeters(coords.lat, coords.lng, officeLat as number, officeLng as number)
      : null;

  const isWithinRange = distanceM !== null && distanceM <= allowedRadius;
  // Strictly enforce office radius whenever From Office is selected and office GPS coords exist OR geofence policy is enabled
  const mustCheckOfficeGeofence = workMode === 'office' && (geofenceEnabled || hasOfficeCoords);

  const handleConfirm = async () => {
    setSubmitError('');
    if (mustCheckOfficeGeofence && (!office || !hasOfficeCoords)) {
      setSubmitError(
        allowWfh
          ? _t("No office GPS location is assigned to your profile. Ask HR/Admin to assign your office, or switch to Work From Home.")
          : _t("No office GPS location is assigned to your profile. Please ask HR/Admin to assign an office in Team.")
      );
      return;
    }
    if (mustCheckOfficeGeofence && !coords) {
      setSubmitError(_t("GPS coordinates are required to punch from office. Please enable GPS and tap Refresh."));
      return;
    }
    if (mustCheckOfficeGeofence && !isWithinRange && distanceM !== null) {
      const distText = distanceM >= 1000 ? `${(distanceM / 1000).toFixed(1)} km (${distanceM}m)` : `${distanceM}m`;
      setSubmitError(
        `${_t("Outside office range")}: ${_t("You are")} ${distText} ${_t("away from")} ${office?.name || _t("office")}. ${_t("You must be within")} ${allowedRadius}m${allowWfh ? _t(" or switch to Work From Home") : ""}.`
      );
      return;
    }

    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:00`;
    const today = getLocalDateString(now);

    const payload: Record<string, any> = {
      self_punch: true,
      punch_type: kind,
      work_mode: workMode,
      date: today,
      status: kind === 'in' ? 'Present' : todayRecord?.status || 'Present',
      ...(kind === 'in' ? { clock_in: timeStr } : { clock_out: timeStr }),
      latitude: coords?.lat ?? null,
      longitude: coords?.lng ?? null,
      address: addressText || null,
    };
    if (isAdmin) {
      payload.employee_id = employeeId || 'me';
    }

    setSubmitting(true);
    try {
      const res = await apiFetch('/hrms/attendance', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (res.success) {
        notify(
          _t("Attendance updated"),
          res.message || (kind === 'in' ? `${_t("Clocked in at")} ${timeStr}` : `${_t("Clocked out at")} ${timeStr}`)
        );
        void syncServerConfig();
        void refreshWorkUpdateStatus();
        onSuccess();
      } else {
        setSubmitError(res.error || _t("Could not record punch."));
      }
    } catch {
      setSubmitError(_t("Network error recording punch."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <KeyboardModal visible={visible} onRequestClose={onClose}>
      <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '90%', paddingBottom: 24, gap: 12 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Clock size={18} color={colors.accent} />
            <Text style={{ fontSize: 17, fontWeight: '800', color: colors.text }}>
              {kind === 'in' ? _t("Clock In") : _t("Clock Out")}
            </Text>
          </View>
          <TouchableOpacity onPress={onClose}>
            <X size={20} color={colors.textMuted} />
          </TouchableOpacity>
        </View>

        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12, paddingBottom: 8 }}>
          {kind === 'in' ? (
            <View style={{ gap: 6 }}>
              <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' }}>
                {_t("Where are you working today?")}
              </Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <TouchableOpacity
                  activeOpacity={0.82}
                  onPress={() => {
                    setWorkMode('office');
                    setSubmitError('');
                  }}
                  style={{
                    flex: 1,
                    padding: 12,
                    borderRadius: 12,
                    borderWidth: workMode === 'office' ? 2 : 1,
                    borderColor: workMode === 'office' ? colors.accent : colors.border,
                    backgroundColor: workMode === 'office' ? colors.accentBg : colors.cardMuted,
                    gap: 4,
                  }}
                >
                  <Building2 size={20} color={workMode === 'office' ? colors.accent : colors.textMuted} />
                  <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.text, marginTop: 4 }}>
                    {_t("From Office")}
                  </Text>
                  <Text style={{ fontSize: 11, color: colors.textMuted }} numberOfLines={1}>
                    {office?.name || _t("No office assigned")}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  activeOpacity={allowWfh ? 0.82 : 1}
                  disabled={!allowWfh}
                  onPress={() => {
                    setWorkMode('wfh');
                    setSubmitError('');
                  }}
                  style={{
                    flex: 1,
                    padding: 12,
                    borderRadius: 12,
                    borderWidth: workMode === 'wfh' ? 2 : 1,
                    borderColor: workMode === 'wfh' ? colors.accent : colors.border,
                    backgroundColor: workMode === 'wfh' ? colors.accentBg : colors.cardMuted,
                    opacity: allowWfh ? 1 : 0.45,
                    gap: 4,
                  }}
                >
                  <Home size={20} color={workMode === 'wfh' ? colors.accent : colors.textMuted} />
                  <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.text, marginTop: 4 }}>
                    {_t("Work From Home")}
                  </Text>
                  <Text style={{ fontSize: 11, color: colors.textMuted }} numberOfLines={1}>
                    {!allowWfh
                      ? _t("Disabled by HR")
                      : wfhRequiresApproval
                        ? wfhApprovedToday
                          ? _t("Approved today")
                          : _t("Approval required")
                        : _t("Remote check-in")}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <Card style={{ backgroundColor: colors.cardMuted, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.textMuted }}>{_t("Today's Work Mode")}</Text>
              <Badge
                label={workMode === 'wfh' ? _t("Work From Home (WFH)") : (office?.name || _t("From Office"))}
                tone={workMode === 'wfh' ? 'info' : 'accent'}
              />
            </Card>
          )}

          {/* GPS & Geofence Verification Card */}
          <Card style={{ backgroundColor: colors.cardMuted, gap: 8 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <MapPin size={15} color={colors.accent} />
                <Text style={{ fontSize: 12.5, fontWeight: '800', color: colors.text }}>
                  {_t("GPS Location Check")}
                </Text>
              </View>
              <TouchableOpacity
                onPress={refreshGps}
                disabled={locating}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4, paddingHorizontal: 8 }}
              >
                <Navigation size={12} color={colors.accent} />
                <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.accent }}>
                  {locating ? _t("Locating...") : _t("Refresh GPS")}
                </Text>
              </TouchableOpacity>
            </View>

            {locating && !coords ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 }}>
                <ActivityIndicator size="small" color={colors.accent} />
                <Text style={{ fontSize: 12, color: colors.textMuted }}>{_t("Getting your current GPS location...")}</Text>
              </View>
            ) : locError ? (
              <Text style={{ fontSize: 12, color: colors.danger }}>{locError}</Text>
            ) : coords ? (
              <View style={{ gap: 5 }}>
                <Text style={{ fontSize: 11.5, color: colors.text, fontVariant: ['tabular-nums'] }}>
                  {coords.lat.toFixed(6)}, {coords.lng.toFixed(6)} (±{coords.accuracy}m)
                </Text>
                {addressText ? (
                  <Text style={{ fontSize: 11, color: colors.textMuted }} numberOfLines={2}>
                    {addressText}
                  </Text>
                ) : null}

                {workMode === 'office' ? (
                  office ? (
                    distanceM !== null ? (
                      <View
                        style={{
                          marginTop: 4,
                          padding: 9,
                          borderRadius: 10,
                          backgroundColor: isWithinRange
                            ? colors.successBg
                            : mustCheckOfficeGeofence
                              ? colors.dangerBg
                              : colors.card,
                          borderWidth: 1,
                          borderColor: isWithinRange
                            ? colors.successBorder
                            : mustCheckOfficeGeofence
                              ? colors.dangerBorder
                              : colors.border,
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 8,
                        }}
                      >
                        {isWithinRange ? (
                          <CheckCircle2 size={16} color={colors.success} />
                        ) : (
                          <AlertTriangle size={16} color={mustCheckOfficeGeofence ? colors.danger : colors.warning} />
                        )}
                        <View style={{ flex: 1 }}>
                          <Text
                            style={{
                              fontSize: 12,
                              fontWeight: '700',
                              color: isWithinRange
                                ? colors.success
                                : mustCheckOfficeGeofence
                                  ? colors.danger
                                  : colors.text,
                            }}
                          >
                            {distanceM}m {_t("from")} {office.name}
                          </Text>
                          <Text style={{ fontSize: 11, color: colors.textMuted }}>
                            {mustCheckOfficeGeofence
                              ? isWithinRange
                                ? `${_t("Within")} ${allowedRadius}m ${_t("office range")}`
                                : `${_t("Outside")} ${allowedRadius}m ${_t("allowed radius")}`
                              : _t("Geofence enforcement is off (GPS logged for audit)")}
                          </Text>
                        </View>
                      </View>
                    ) : null
                  ) : (
                    <Text style={{ fontSize: 11.5, color: mustCheckOfficeGeofence ? colors.danger : colors.textMuted }}>
                      {_t("No office assigned to your profile.")}
                    </Text>
                  )
                ) : (
                  <Text style={{ fontSize: 11.5, color: colors.success, fontWeight: '600' }}>
                    {_t("WFH mode — office distance check bypassed.")}
                  </Text>
                )}
              </View>
            ) : null}
          </Card>

          {kind === 'in' && workMode === 'wfh' && wfhRequiresApproval ? (
            <Card
              style={{
                backgroundColor: wfhApprovedToday ? colors.successBg : colors.warningBg,
                borderColor: wfhApprovedToday ? colors.successBorder : colors.warningBorder,
                gap: 8,
              }}
            >
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: '700',
                  color: wfhApprovedToday ? colors.success : colors.warning,
                }}
              >
                {wfhApprovedToday
                  ? _t("Approved WFH pass is active for today.")
                  : _t("Manager pre-approval is required before punching in as WFH.")}
              </Text>
              {!wfhApprovedToday && onRequestWfh ? (
                <Button
                  title={_t("Request WFH Approval")}
                  variant="outline"
                  style={{ height: 34 }}
                  onPress={() => {
                    onClose();
                    onRequestWfh();
                  }}
                />
              ) : null}
            </Card>
          ) : null}

          {submitError ? (
            <Card style={{ backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder }}>
              <Text style={{ fontSize: 12, fontWeight: '600', color: colors.danger }}>{submitError}</Text>
            </Card>
          ) : null}

          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button title={_t("Cancel")} variant="outline" onPress={onClose} style={{ flex: 1 }} />
            <Button
              title={kind === 'in' ? _t("Confirm Clock In") : _t("Confirm Clock Out")}
              loading={submitting}
              disabled={mustCheckOfficeGeofence && locating && !coords}
              onPress={handleConfirm}
              style={{ flex: 1.4, backgroundColor: colors.accent }}
            />
          </View>
        </ScrollView>
      </Card>
    </KeyboardModal>
  );
};
