import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  Modal,
  Image,
  Switch,
  Linking,
  Pressable,
  ActivityIndicator,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { WebView } from 'react-native-webview';
import {
  ClipboardCheck,
  Clock,
  MapPin,
  Camera,
  Image as ImageIcon,
  Video,
  Settings,
  BellRing,
  Send,
  Trash2,
  X,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  Play,
  Users,
  RefreshCw,
} from 'lucide-react-native';
import { apiFetch, getDefaultApiBaseUrl } from '../../../src/api/client';
import { useAuth } from '../../../src/context/AuthContext';
import { useTheme } from '../../../src/context/ThemeContext';
import { useLocationTracking } from '../../../src/context/LocationTrackingContext';
import { useWorkUpdate, WorkUpdateSettings } from '../../../src/context/WorkUpdateContext';
import {
  Card,
  Badge,
  Button,
  FieldInput,
  SearchBar,
  SegmentedControl,
  KeyboardModal,
} from '../../../src/components/ui/Primitives';
import { getLocalDateString } from '../../../src/constants/hrms';
import { confirmAction, notify } from '../../../src/utils/feedback';
import { useI18n } from '../../../src/i18n/I18nContext';

type TabMode = 'feed' | 'compliance' | 'mine';
type MediaFilter = '' | 'any' | 'image' | 'video' | 'location';

const INTERVAL_PRESETS = [
  { label: '15m', value: 15 },
  { label: '30m', value: 30 },
  { label: '1 hr', value: 60 },
  { label: '2 hrs', value: 120 },
  { label: '3 hrs', value: 180 },
  { label: '4 hrs', value: 240 },
  { label: '8 hrs', value: 480 },
];

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function resolveMediaUrl(path?: string | null): string {
  if (!path) return '';
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  const clean = path.replace(/^\/+/, '');
  return `${getDefaultApiBaseUrl()}/${clean}`;
}

function formatDateTimeShort(dtStr?: string | null): string {
  if (!dtStr) return '—';
  try {
    const d = new Date(dtStr.includes('T') ? dtStr : dtStr.replace(' ', 'T'));
    if (isNaN(d.getTime())) return dtStr;
    return d.toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return dtStr;
  }
}

export default function HRMSWorkUpdatesScreen() {
  const { t: _t } = useI18n();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ compose?: string }>();
  const { user } = useAuth();
  const { colors } = useTheme();
  const { lastPoint } = useLocationTracking();
  const lastPointRef = useRef(lastPoint);
  lastPointRef.current = lastPoint;
  const autoOpenedComposeRef = useRef(false);
  const {
    status: myStatusCtx,
    notifyWorkUpdateSubmitted,
    refreshStatus: refreshContextStatus,
  } = useWorkUpdate();

  const isAdmin = ['Admin', 'Manager', 'Superadmin'].includes(user?.role || '');

  const [tab, setTab] = useState<TabMode>(isAdmin ? 'feed' : 'mine');
  const [loading, setLoading] = useState(true);
  const [updates, setUpdates] = useState<any[]>([]);
  const [settings, setSettings] = useState<WorkUpdateSettings | null>(null);
  const [myStatus, setMyStatus] = useState<any>(null);
  const [compliance, setCompliance] = useState<any>(null);
  const [nudging, setNudging] = useState(false);

  // Filters
  const [search, setSearch] = useState('');
  const [mediaFilter, setMediaFilter] = useState<MediaFilter>('');

  // Compose Modal
  const [composeOpen, setComposeOpen] = useState(false);
  const [noteText, setNoteText] = useState('');
  const [pickedMedia, setPickedMedia] = useState<{
    uri: string;
    name: string;
    mimeType: string;
    kind: 'image' | 'video';
  } | null>(null);
  const [gpsLocation, setGpsLocation] = useState<{
    latitude: number;
    longitude: number;
    accuracy?: number | null;
    address?: string;
  } | null>(null);
  const [locating, setLocating] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Policy Settings Modal (Admin/Manager)
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [draft, setDraft] = useState<WorkUpdateSettings | null>(null);
  const [customIntervalStr, setCustomIntervalStr] = useState('120');
  const [savingPolicy, setSavingPolicy] = useState(false);

  // Media Lightbox Modal
  const [previewMedia, setPreviewMedia] = useState<{ url: string; type: 'image' | 'video'; title: string } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (tab === 'mine') qs.set('mine', '1');
      if (mediaFilter) qs.set('media_type', mediaFilter);
      if (search.trim()) qs.set('search', search.trim());
      qs.set('limit', '80');

      const today = getLocalDateString();
      const [feedRes, compRes] = await Promise.all([
        apiFetch(`/hrms/work-updates?${qs.toString()}`),
        isAdmin
          ? apiFetch(`/hrms/work-updates?action=compliance&date=${today}`).catch(() => null)
          : Promise.resolve(null),
      ]);

      if (feedRes?.success) {
        setUpdates(Array.isArray(feedRes.data) ? feedRes.data : []);
        if (feedRes.settings) setSettings(feedRes.settings);
        if (feedRes.my_status) setMyStatus(feedRes.my_status);
      } else if (feedRes?.error) {
        notify('Error', feedRes.error);
      }
      if (compRes?.success && compRes.data) {
        setCompliance(compRes.data);
      }
    } catch {
      // ignore offline
    } finally {
      setLoading(false);
    }
  }, [tab, mediaFilter, search, isAdmin]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const captureGps = useCallback(async (silent = false) => {
    setLocating(true);
    try {
      const latestPt = lastPointRef.current;
      // Seed quickly from live LocationTrackingContext if recent
      if (latestPt && Number.isFinite(latestPt.latitude) && Number.isFinite(latestPt.longitude)) {
        setGpsLocation({
          latitude: latestPt.latitude,
          longitude: latestPt.longitude,
          accuracy: latestPt.accuracy ?? null,
          address: latestPt.address || '',
        });
      }

      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        if (!silent) notify('Location permission needed', 'Please allow GPS location permission to tag your work update.');
        return;
      }

      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      const lat = pos.coords.latitude;
      const lng = pos.coords.longitude;
      let resolvedAddr = '';

      try {
        const geo = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lng });
        if (geo && geo[0]) {
          const g = geo[0];
          resolvedAddr = [g.name, g.street, g.subregion || g.district, g.city, g.region]
            .filter(Boolean)
            .slice(0, 4)
            .join(', ');
        }
      } catch {
        // Reverse geocoding optional
      }

      setGpsLocation({
        latitude: lat,
        longitude: lng,
        accuracy: pos.coords.accuracy ?? null,
        address: resolvedAddr || lastPointRef.current?.address || '',
      });
    } catch (err: any) {
      if (!silent) notify('GPS unavailable', err?.message || 'Could not acquire GPS fix right now.');
    } finally {
      setLocating(false);
    }
  }, []);

  const openCompose = useCallback(() => {
    const latestPt = lastPointRef.current;
    setNoteText('');
    setPickedMedia(null);
    setGpsLocation(
      latestPt
        ? {
            latitude: latestPt.latitude,
            longitude: latestPt.longitude,
            accuracy: latestPt.accuracy ?? null,
            address: latestPt.address || '',
          }
        : null
    );
    setComposeOpen(true);
    void captureGps(true);
  }, [captureGps]);

  useEffect(() => {
    if (params.compose === '1' && !autoOpenedComposeRef.current) {
      autoOpenedComposeRef.current = true;
      openCompose();
    } else if (params.compose !== '1') {
      autoOpenedComposeRef.current = false;
    }
  }, [params.compose, openCompose]);

  const activeSettings = settings || myStatus?.settings || myStatusCtx?.settings || null;
  const effectiveStatus = myStatus || myStatusCtx || null;

  const handlePickMedia = async (fromCamera: boolean) => {
    try {
      const perm = fromCamera
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();

      if (!perm.granted) {
        notify('Permission required', fromCamera ? 'Camera access is needed to capture photo/video.' : 'Gallery access is needed to upload photo/video.');
        return;
      }

      const rawAllowed = activeSettings?.allowed_media_types || 'image,video';
      const mediaTypes: ('images' | 'videos')[] =
        rawAllowed === 'image' ? ['images'] : rawAllowed === 'video' ? ['videos'] : ['images', 'videos'];

      const result = fromCamera
        ? await ImagePicker.launchCameraAsync({
            mediaTypes,
            quality: 0.75,
            videoMaxDuration: 60,
          })
        : await ImagePicker.launchImageLibraryAsync({
            mediaTypes,
            quality: 0.75,
            videoMaxDuration: 60,
          });

      if (result.canceled || !result.assets?.[0]) return;

      const asset = result.assets[0];
      const isVideo = asset.type === 'video' || (asset.mimeType || '').startsWith('video/');
      const defaultExt = isVideo ? 'mp4' : 'jpg';
      const rawName = asset.fileName || `work_update_${Date.now()}.${defaultExt}`;
      const mimeType = asset.mimeType || (isVideo ? 'video/mp4' : 'image/jpeg');

      setPickedMedia({
        uri: asset.uri,
        name: rawName,
        mimeType,
        kind: isVideo ? 'video' : 'image',
      });
    } catch (err: any) {
      notify('Media error', err?.message || 'Unable to select media file.');
    }
  };

  const handleSubmitUpdate = async () => {
    if (activeSettings?.require_text && !noteText.trim()) {
      notify('Required field', 'Please enter or dictate your work update note.');
      return;
    }
    if (activeSettings?.allow_media && activeSettings?.require_media && !pickedMedia) {
      notify('Media required', 'Your organization policy requires a photo or video attachment.');
      return;
    }
    if (activeSettings?.require_location && !gpsLocation) {
      notify('Location required', 'Please wait for GPS coordinates or tap Refresh GPS.');
      return;
    }
    if (!noteText.trim() && !pickedMedia && !gpsLocation) {
      notify('Empty update', 'Please add a work note, media file, or GPS location.');
      return;
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('note_text', noteText.trim());
      formData.append('source', 'mobile');
      if (gpsLocation) {
        formData.append('latitude', String(gpsLocation.latitude));
        formData.append('longitude', String(gpsLocation.longitude));
        if (gpsLocation.accuracy != null) {
          formData.append('accuracy', String(Math.round(gpsLocation.accuracy)));
        }
        if (gpsLocation.address) {
          formData.append('address', gpsLocation.address);
        }
      }
      if (pickedMedia) {
        formData.append('media', {
          uri: pickedMedia.uri,
          name: pickedMedia.name,
          type: pickedMedia.mimeType,
        } as any);
      }

      const res = await apiFetch('/hrms/work-updates', {
        method: 'POST',
        body: formData,
        timeoutMs: 60000,
      });

      if (!res?.success) {
        notify('Upload failed', res?.error || 'Could not post work update.');
        return;
      }

      notify('Submitted', 'Work update posted successfully.');
      setComposeOpen(false);
      setPickedMedia(null);
      setNoteText('');
      await notifyWorkUpdateSubmitted();
      await loadData();
    } catch (err: any) {
      notify('Error', err?.message || 'Network error while posting work update.');
    } finally {
      setSubmitting(false);
    }
  };

  const openPolicySettings = () => {
    const base: WorkUpdateSettings = activeSettings || {
      id: 0,
      tenant_id: 1,
      enabled: false,
      interval_minutes: 120,
      interval_label: 'Every 2 hours',
      is_mandatory: true,
      require_text: true,
      allow_media: true,
      require_media: false,
      allowed_media_types: 'image,video',
      require_location: true,
      work_start_time: '09:30',
      work_end_time: '18:30',
      working_days: 'Mon,Tue,Wed,Thu,Fri,Sat',
      applies_to: 'everyone',
      notify_on_overdue: true,
      grace_minutes: 0,
      require_clockin: true,
      skip_on_leave_holiday: true,
    };
    setDraft({ ...base });
    setCustomIntervalStr(String(base.interval_minutes || 120));
    setSettingsOpen(true);
  };

  const handleSaveSettings = async () => {
    if (!draft) return;
    setSavingPolicy(true);
    try {
      const mins = Math.max(1, Math.min(1440, parseInt(customIntervalStr, 10) || draft.interval_minutes || 120));
      const res = await apiFetch('/hrms/work-updates?action=settings', {
        method: 'POST',
        body: JSON.stringify({ ...draft, interval_minutes: mins }),
      });
      if (!res?.success) {
        notify('Save failed', res?.error || 'Unable to update policy.');
        return;
      }
      notify('Policy Saved', 'Tenant work update schedule updated.');
      setSettingsOpen(false);
      await refreshContextStatus();
      await loadData();
    } catch (err: any) {
      notify('Error', err?.message || 'Network error.');
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleNudge = async (targetUserId?: number) => {
    setNudging(true);
    try {
      const res = await apiFetch('/hrms/work-updates?action=nudge', {
        method: 'POST',
        body: JSON.stringify(targetUserId ? { user_id: targetUserId } : {}),
      });
      if (res?.success) {
        notify('Reminder Sent', res.message || 'Pending staff notified.');
      } else {
        notify('Error', res?.error || 'Failed to send reminder.');
      }
    } catch (err: any) {
      notify('Error', err?.message || 'Failed to send reminder.');
    } finally {
      setNudging(false);
    }
  };

  const handleDelete = async (id: number) => {
    const ok = await confirmAction('Delete Work Update', 'Remove this work update record permanently?', 'Delete', true);
    if (!ok) return;
    try {
      const res = await apiFetch(`/hrms/work-updates?id=${id}`, { method: 'DELETE' });
      if (res?.success) {
        await loadData();
        await refreshContextStatus();
      } else {
        notify('Error', res?.error || 'Delete failed.');
      }
    } catch (err: any) {
      notify('Error', err?.message || 'Failed to delete record.');
    }
  };

  const toggleDraftDay = (day: string) => {
    if (!draft) return;
    const set = new Set((draft.working_days || '').split(',').map((d) => d.trim()).filter(Boolean));
    if (set.has(day)) set.delete(day);
    else set.add(day);
    setDraft({ ...draft, working_days: WEEKDAYS.filter((d) => set.has(d)).join(',') });
  };

  const isDue = Boolean(effectiveStatus?.is_due);
  const compSummary = compliance?.summary || {
    total_staff: 0,
    submitted_staff_count: 0,
    overdue_count: 0,
    total_updates: 0,
  };
  const compStaff: any[] = compliance?.staff || [];

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: 14, gap: 12, paddingBottom: 92 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void loadData()} />}
        keyboardShouldPersistTaps="handled"
      >
        {/* Top Action Row */}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 10.5, fontWeight: '800', letterSpacing: 0.7, textTransform: 'uppercase', color: colors.textSubtle }}>
              {_t('Periodic Check-Ins')}
            </Text>
            <Text style={{ fontSize: 21, fontWeight: '800', color: colors.text, letterSpacing: -0.5 }}>
              {_t('Work Updates')}
            </Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {isAdmin ? (
              <>
                <TouchableOpacity
                  onPress={() => void handleNudge()}
                  disabled={nudging}
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: 10,
                    backgroundColor: colors.card,
                    borderWidth: 1,
                    borderColor: colors.border,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {nudging ? <ActivityIndicator size="small" color={colors.accent} /> : <BellRing size={17} color={colors.warning} />}
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={openPolicySettings}
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: 10,
                    backgroundColor: colors.card,
                    borderWidth: 1,
                    borderColor: colors.border,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Settings size={17} color={colors.text} />
                </TouchableOpacity>
              </>
            ) : null}
            <Button
              title={_t('Post')}
              icon={<Send size={14} color={colors.primaryText} />}
              style={{ height: 38, paddingHorizontal: 14 }}
              onPress={openCompose}
            />
          </View>
        </View>

        {/* Status & Policy Hero Card */}
        <Card
          accentColor={isDue ? (activeSettings?.is_mandatory ? colors.danger : colors.warning) : colors.accent}
          style={{ padding: 14, gap: 10 }}
        >
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
            <View style={{ flex: 1, gap: 3 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                {isDue ? (
                  <AlertTriangle size={15} color={activeSettings?.is_mandatory ? colors.danger : colors.warning} />
                ) : (
                  <CheckCircle2 size={15} color={colors.success} />
                )}
                <Text style={{ fontSize: 14.5, fontWeight: '800', color: colors.text }}>
                  {isDue
                    ? activeSettings?.is_mandatory
                      ? _t('Mandatory Update Due')
                      : _t('Work Update Reminder')
                    : !activeSettings?.enabled
                      ? _t('Policy Currently Paused')
                      : effectiveStatus?.status_code === 'on_leave'
                        ? _t('On Approved Leave — Paused')
                        : effectiveStatus?.status_code === 'holiday'
                          ? _t('Company Holiday — Paused')
                          : effectiveStatus?.status_code === 'not_clocked_in'
                            ? _t('Clock In Required to Start Timer')
                            : effectiveStatus?.status_code === 'clocked_out'
                              ? _t('Shift Ended — Clocked Out')
                              : effectiveStatus?.status_code === 'absent'
                                ? _t('Marked Absent — Paused')
                                : effectiveStatus?.status_code === 'outside_hours' || effectiveStatus?.status_code === 'non_working_day'
                                  ? _t('Outside Shift Hours')
                                  : effectiveStatus?.minutes_remaining != null
                                    ? `${_t('Next due in')} ${effectiveStatus.minutes_remaining}m`
                                    : _t('On Track')}
                </Text>
              </View>
              <Text style={{ fontSize: 12, color: colors.textMuted }}>
                {activeSettings?.enabled
                  ? `${activeSettings.interval_label} • ${
                      effectiveStatus?.effective_shift?.shift_start
                        ? `${String(effectiveStatus.effective_shift.shift_start).slice(0, 5)}–${String(effectiveStatus.effective_shift.shift_end).slice(0, 5)}`
                        : `${activeSettings.work_start_time}–${activeSettings.work_end_time}`
                    } • ${_t('Today')}: ${effectiveStatus?.today_count ?? 0}`
                  : _t('Ad-hoc updates can still be submitted anytime')}
              </Text>
            </View>
            <Badge
              label={activeSettings?.enabled ? (activeSettings.is_mandatory ? 'Mandatory' : 'Optional') : 'Paused'}
              tone={!activeSettings?.enabled ? 'neutral' : activeSettings.is_mandatory ? 'danger' : 'info'}
            />
          </View>

          {isDue ? (
            <Button
              title={_t('Post Work Update Now')}
              variant={activeSettings?.is_mandatory ? 'danger' : 'primary'}
              onPress={openCompose}
            />
          ) : null}
        </Card>

        {/* Admin Mode Switcher */}
        {isAdmin ? (
          <SegmentedControl
            value={tab}
            onChange={(val) => setTab(val as TabMode)}
            options={[
              { key: 'feed', label: 'Team Feed' },
              { key: 'compliance', label: `Due (${compSummary.overdue_count})` },
              { key: 'mine', label: 'My Updates' },
            ]}
          />
        ) : null}

        {isAdmin && tab === 'compliance' ? (
          <View style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {[
                { label: 'Staff', val: compSummary.total_staff, color: colors.text },
                { label: 'Updated', val: compSummary.submitted_staff_count, color: colors.success },
                { label: 'Overdue', val: compSummary.overdue_count, color: colors.danger },
                { label: 'Posts', val: compSummary.total_updates, color: colors.accent },
              ].map((kpi) => (
                <Card key={kpi.label} style={{ flex: 1, paddingVertical: 10, paddingHorizontal: 6, alignItems: 'center' }}>
                  <Text style={{ fontSize: 18, fontWeight: '800', color: kpi.color, fontVariant: ['tabular-nums'] }}>
                    {kpi.val}
                  </Text>
                  <Text style={{ fontSize: 10.5, fontWeight: '700', color: colors.textMuted }}>{_t(kpi.label)}</Text>
                </Card>
              ))}
            </View>

            {compStaff.length === 0 ? (
              <Card style={{ alignItems: 'center', paddingVertical: 24 }}>
                <Users size={24} color={colors.textSubtle} />
                <Text style={{ fontSize: 13, color: colors.textMuted, marginTop: 8 }}>{_t('No staff in this policy scope.')}</Text>
              </Card>
            ) : (
              compStaff.map((s) => {
                const overdue = s.status_code === 'overdue' || s.status_code === 'missed';
                const pausedLeaveOrOff = ['on_leave', 'holiday', 'absent', 'clocked_out', 'not_clocked_in'].includes(s.status_code);
                const badgeLabel = overdue
                  ? s.minutes_overdue > 0
                    ? `Overdue ${s.minutes_overdue}m`
                    : 'Pending'
                  : s.status_code === 'on_leave'
                    ? 'On Leave'
                    : s.status_code === 'holiday'
                      ? 'Holiday'
                      : s.status_code === 'not_clocked_in'
                        ? 'Not Clocked In'
                        : s.status_code === 'clocked_out'
                          ? 'Clocked Out'
                          : s.status_code === 'absent'
                            ? 'Absent'
                            : 'On Track';
                const badgeTone = overdue
                  ? 'danger'
                  : s.status_code === 'on_leave' || s.status_code === 'holiday'
                    ? 'info'
                    : pausedLeaveOrOff
                      ? 'neutral'
                      : 'success';
                return (
                  <Card key={String(s.user_id)} accentColor={overdue ? colors.danger : pausedLeaveOrOff ? colors.border : colors.success} style={{ padding: 12, gap: 6 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>{s.full_name}</Text>
                        <Text style={{ fontSize: 11.5, color: colors.textMuted }}>
                          {s.role}{s.department_name ? ` • ${s.department_name}` : ''} • {s.updates_count} {_t('today')}
                        </Text>
                      </View>
                      <Badge label={badgeLabel} tone={badgeTone as any} />
                    </View>
                    {s.latest_update ? (
                      <Text style={{ fontSize: 12, color: colors.textMuted }} numberOfLines={2}>
                        {s.latest_update.note_text || 'Media / GPS Update'} ({formatDateTimeShort(s.latest_update.submitted_at)})
                      </Text>
                    ) : null}
                    {!['on_leave', 'holiday', 'absent', 'clocked_out'].includes(s.status_code) ? (
                      <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
                        <Button
                          title={_t('Send Reminder')}
                          variant="outline"
                          style={{ height: 30, paddingHorizontal: 10 }}
                          onPress={() => void handleNudge(s.user_id)}
                        />
                      </View>
                    ) : null}
                  </Card>
                );
              })
            )}
          </View>
        ) : (
          /* Team Feed or My Updates */
          <View style={{ gap: 10 }}>
            <SearchBar
              value={search}
              onChangeText={setSearch}
              placeholder="Search notes, address, or team..."
              speechFieldId="work-updates-search"
            />

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {[
                { key: '', label: 'All' },
                { key: 'any', label: 'With Media' },
                { key: 'image', label: 'Photos' },
                { key: 'video', label: 'Videos' },
                { key: 'location', label: 'GPS Tagged' },
              ].map((chip) => {
                const active = mediaFilter === chip.key;
                return (
                  <TouchableOpacity
                    key={chip.key || 'all'}
                    onPress={() => setMediaFilter(chip.key as MediaFilter)}
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 6,
                      borderRadius: 999,
                      borderWidth: 1,
                      borderColor: active ? colors.primary : colors.border,
                      backgroundColor: active ? colors.primary : colors.card,
                    }}
                  >
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: active ? colors.primaryText : colors.text }}>
                      {_t(chip.label)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {updates.length === 0 ? (
              <Card style={{ alignItems: 'center', paddingVertical: 30, gap: 8 }}>
                <ClipboardCheck size={28} color={colors.textSubtle} />
                <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>{_t('No work updates yet')}</Text>
                <Text style={{ fontSize: 12, color: colors.textMuted, textAlign: 'center' }}>
                  {_t('Tap Post to share a work note, photo/video proof, and GPS location.')}
                </Text>
                <Button title={_t('Post Work Update')} onPress={openCompose} style={{ marginTop: 4 }} />
              </Card>
            ) : (
              updates.map((item) => {
                const mediaUrl = resolveMediaUrl(item.media_url || item.media_path);
                const hasCoords = item.latitude != null && item.longitude != null;
                return (
                  <Card key={String(item.id)} style={{ padding: 13, gap: 9 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9, flex: 1 }}>
                        <View
                          style={{
                            width: 34,
                            height: 34,
                            borderRadius: 17,
                            backgroundColor: colors.primary,
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <Text style={{ fontSize: 12, fontWeight: '800', color: colors.primaryText }}>
                            {(item.user_name || 'U').slice(0, 2).toUpperCase()}
                          </Text>
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.text }} numberOfLines={1}>
                            {item.user_name}
                          </Text>
                          <Text style={{ fontSize: 11, color: colors.textMuted }}>
                            {formatDateTimeShort(item.submitted_at)} • {(item.source || 'web').toUpperCase()}
                          </Text>
                        </View>
                      </View>
                      <Badge label={item.is_late ? 'Late' : 'On Time'} tone={item.is_late ? 'warning' : 'success'} />
                      <TouchableOpacity onPress={() => void handleDelete(item.id)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                        <Trash2 size={15} color={colors.textSubtle} />
                      </TouchableOpacity>
                    </View>

                    {item.note_text ? (
                      <Text style={{ fontSize: 13.5, lineHeight: 19, color: colors.text }}>{item.note_text}</Text>
                    ) : null}

                    {mediaUrl ? (
                      item.media_type === 'video' ? (
                        <TouchableOpacity
                          onPress={() => setPreviewMedia({ url: mediaUrl, type: 'video', title: item.user_name || 'Video' })}
                          activeOpacity={0.85}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 10,
                            padding: 12,
                            borderRadius: 12,
                            backgroundColor: colors.cardMuted,
                            borderWidth: 1,
                            borderColor: colors.border,
                          }}
                        >
                          <View
                            style={{
                              width: 36,
                              height: 36,
                              borderRadius: 18,
                              backgroundColor: colors.accent,
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            <Play size={16} color="#FFFFFF" />
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={{ fontSize: 12.5, fontWeight: '800', color: colors.text }} numberOfLines={1}>
                              {_t('Play Video Attachment')}
                            </Text>
                            <Text style={{ fontSize: 11, color: colors.textMuted }} numberOfLines={1}>
                              {item.media_name || 'video.mp4'}
                            </Text>
                          </View>
                          <Video size={16} color={colors.textSubtle} />
                        </TouchableOpacity>
                      ) : (
                        <TouchableOpacity
                          onPress={() => setPreviewMedia({ url: mediaUrl, type: 'image', title: item.user_name || 'Photo' })}
                          activeOpacity={0.9}
                        >
                          <Image
                            source={{ uri: mediaUrl }}
                            style={{ width: '100%', height: 185, borderRadius: 12, backgroundColor: colors.cardMuted }}
                            resizeMode="cover"
                          />
                        </TouchableOpacity>
                      )
                    ) : null}

                    {hasCoords || item.address ? (
                      <TouchableOpacity
                        onPress={() =>
                          hasCoords
                            ? void Linking.openURL(`https://www.google.com/maps?q=${item.latitude},${item.longitude}`)
                            : undefined
                        }
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 8,
                          paddingHorizontal: 10,
                          paddingVertical: 8,
                          borderRadius: 10,
                          backgroundColor: colors.cardMuted,
                        }}
                      >
                        <MapPin size={14} color={colors.accent} />
                        <Text style={{ flex: 1, fontSize: 11.5, color: colors.text }} numberOfLines={2}>
                          {item.address || `${item.latitude}, ${item.longitude}`}
                        </Text>
                        {hasCoords ? <ExternalLink size={13} color={colors.accent} /> : null}
                      </TouchableOpacity>
                    ) : null}
                  </Card>
                );
              })
            )}
          </View>
        )}
      </ScrollView>

      {/* Post Work Update Modal (Keyboard-safe) */}
      <KeyboardModal
        visible={composeOpen}
        align="bottom"
        backdropColor="rgba(0,0,0,0.48)"
        onRequestClose={() => setComposeOpen(false)}
      >
        <Pressable style={{ flex: 1, justifyContent: 'flex-end' }} onPress={() => setComposeOpen(false)}>
          <Pressable
            onPress={(e) => e.stopPropagation()}
            style={{
              backgroundColor: colors.card,
              borderTopLeftRadius: 22,
              borderTopRightRadius: 22,
              maxHeight: '92%',
              borderTopWidth: 1,
              borderColor: colors.border,
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                paddingHorizontal: 18,
                paddingVertical: 14,
                borderBottomWidth: 1,
                borderBottomColor: colors.borderSubtle,
              }}
            >
              <View>
                <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{_t('Post Work Update')}</Text>
                <Text style={{ fontSize: 11.5, color: colors.textMuted }}>
                  {activeSettings?.interval_label || _t('Periodic Check-in')} • {activeSettings?.is_mandatory ? _t('Mandatory') : _t('Optional')}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setComposeOpen(false)}>
                <X size={20} color={colors.textMuted} />
              </TouchableOpacity>
            </View>

            <ScrollView
              contentContainerStyle={{ padding: 18, paddingBottom: Math.max(insets.bottom, 16) + 12, gap: 14 }}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
            >
              <FieldInput
                label={activeSettings?.require_text ? 'Work Progress Note *' : 'Work Progress Note'}
                placeholder="Speak or type what you completed right now..."
                value={noteText}
                onChangeText={setNoteText}
                multiline
                numberOfLines={4}
                speechFieldId="work-update-compose-note"
              />

              {activeSettings?.allow_media !== false ? (
                <View style={{ gap: 8 }}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textMuted }}>
                    {_t('Photo or Video Attachment')}{activeSettings?.require_media ? ' *' : ''}
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <TouchableOpacity
                      onPress={() => void handlePickMedia(true)}
                      style={{
                        flex: 1,
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 7,
                        paddingVertical: 11,
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor: colors.border,
                        backgroundColor: colors.cardMuted,
                      }}
                    >
                      <Camera size={16} color={colors.accent} />
                      <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.text }}>{_t('Camera')}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => void handlePickMedia(false)}
                      style={{
                        flex: 1,
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 7,
                        paddingVertical: 11,
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor: colors.border,
                        backgroundColor: colors.cardMuted,
                      }}
                    >
                      <ImageIcon size={16} color={colors.primary} />
                      <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.text }}>{_t('Gallery')}</Text>
                    </TouchableOpacity>
                  </View>

                  {pickedMedia ? (
                    <View style={{ position: 'relative', borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: colors.border }}>
                      {pickedMedia.kind === 'image' ? (
                        <Image source={{ uri: pickedMedia.uri }} style={{ width: '100%', height: 150 }} resizeMode="cover" />
                      ) : (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, backgroundColor: colors.cardMuted }}>
                          <Video size={20} color={colors.accent} />
                          <Text style={{ flex: 1, fontSize: 12.5, fontWeight: '700', color: colors.text }} numberOfLines={1}>
                            {pickedMedia.name}
                          </Text>
                        </View>
                      )}
                      <TouchableOpacity
                        onPress={() => setPickedMedia(null)}
                        style={{
                          position: 'absolute',
                          top: 8,
                          right: 8,
                          backgroundColor: 'rgba(0,0,0,0.7)',
                          borderRadius: 14,
                          padding: 4,
                        }}
                      >
                        <X size={14} color="#FFFFFF" />
                      </TouchableOpacity>
                    </View>
                  ) : null}
                </View>
              ) : null}

              {/* GPS Capture Card */}
              <View
                style={{
                  padding: 12,
                  borderRadius: 12,
                  backgroundColor: colors.cardMuted,
                  borderWidth: 1,
                  borderColor: colors.border,
                  gap: 6,
                }}
              >
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <MapPin size={15} color={gpsLocation ? colors.success : colors.accent} />
                    <Text style={{ fontSize: 12, fontWeight: '800', color: colors.text }}>
                      {_t('GPS Location')}{activeSettings?.require_location ? ' *' : ''}
                    </Text>
                  </View>
                  <TouchableOpacity onPress={() => void captureGps(false)} disabled={locating} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <RefreshCw size={12} color={colors.accent} />
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.accent }}>
                      {locating ? _t('Locating...') : _t('Refresh GPS')}
                    </Text>
                  </TouchableOpacity>
                </View>
                {gpsLocation ? (
                  <>
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.success, fontVariant: ['tabular-nums'] }}>
                      {gpsLocation.latitude.toFixed(6)}, {gpsLocation.longitude.toFixed(6)}
                      {gpsLocation.accuracy != null ? ` (±${Math.round(gpsLocation.accuracy)}m)` : ''}
                    </Text>
                    {gpsLocation.address ? (
                      <Text style={{ fontSize: 11.5, color: colors.textMuted }}>{gpsLocation.address}</Text>
                    ) : null}
                  </>
                ) : (
                  <Text style={{ fontSize: 11.5, color: colors.textMuted }}>
                    {locating ? _t('Acquiring GPS fix...') : _t('Tap Refresh GPS to tag your current location.')}
                  </Text>
                )}
              </View>

              <View style={{ flexDirection: 'row', gap: 10, paddingTop: 4 }}>
                <Button title={_t('Cancel')} variant="outline" style={{ flex: 1 }} onPress={() => setComposeOpen(false)} />
                <Button title={_t('Submit Update')} loading={submitting} style={{ flex: 2 }} onPress={() => void handleSubmitUpdate()} />
              </View>
            </ScrollView>
          </Pressable>
        </Pressable>
      </KeyboardModal>

      {/* Tenant Policy Settings Modal (Admin/Manager, Keyboard-safe) */}
      <KeyboardModal
        visible={settingsOpen}
        align="bottom"
        backdropColor="rgba(0,0,0,0.48)"
        onRequestClose={() => setSettingsOpen(false)}
      >
        <Pressable style={{ flex: 1, justifyContent: 'flex-end' }} onPress={() => setSettingsOpen(false)}>
          <Pressable
            onPress={(e) => e.stopPropagation()}
            style={{
              backgroundColor: colors.card,
              borderTopLeftRadius: 22,
              borderTopRightRadius: 22,
              maxHeight: '92%',
              borderTopWidth: 1,
              borderColor: colors.border,
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                paddingHorizontal: 18,
                paddingVertical: 14,
                borderBottomWidth: 1,
                borderBottomColor: colors.borderSubtle,
              }}
            >
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{_t('Work Update Policy')}</Text>
              <TouchableOpacity onPress={() => setSettingsOpen(false)}>
                <X size={20} color={colors.textMuted} />
              </TouchableOpacity>
            </View>

            {draft ? (
              <ScrollView
                contentContainerStyle={{ padding: 18, paddingBottom: Math.max(insets.bottom, 16) + 12, gap: 14 }}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="interactive"
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 12, borderRadius: 12, backgroundColor: colors.cardMuted }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.text }}>{_t('Enable Periodic Work Updates')}</Text>
                    <Text style={{ fontSize: 11.5, color: colors.textMuted }}>{_t('Turn on scheduled work check-ins for this tenant')}</Text>
                  </View>
                  <Switch value={draft.enabled} onValueChange={(v) => setDraft({ ...draft, enabled: v })} />
                </View>

                <View style={{ gap: 6 }}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textMuted }}>{_t('Frequency Presets')}</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {INTERVAL_PRESETS.map((p) => {
                      const active = Number(customIntervalStr) === p.value;
                      return (
                        <TouchableOpacity
                          key={p.value}
                          onPress={() => {
                            setDraft({ ...draft, interval_minutes: p.value });
                            setCustomIntervalStr(String(p.value));
                          }}
                          style={{
                            paddingHorizontal: 11,
                            paddingVertical: 7,
                            borderRadius: 10,
                            borderWidth: 1,
                            borderColor: active ? colors.accent : colors.border,
                            backgroundColor: active ? colors.accent : colors.bg,
                          }}
                        >
                          <Text style={{ fontSize: 12, fontWeight: '700', color: active ? '#FFFFFF' : colors.text }}>
                            {_t(p.label)}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  <FieldInput
                    label="Custom Interval (Minutes)"
                    keyboardType="numeric"
                    value={customIntervalStr}
                    onChangeText={setCustomIntervalStr}
                    enableSpeech={false}
                  />
                </View>

                <View style={{ gap: 6 }}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textMuted }}>{_t('Compliance Mode')}</Text>
                  <SegmentedControl
                    value={draft.is_mandatory ? 'mandatory' : 'optional'}
                    onChange={(v) => setDraft({ ...draft, is_mandatory: v === 'mandatory' })}
                    options={[
                      { key: 'mandatory', label: 'Mandatory' },
                      { key: 'optional', label: 'Optional' },
                    ]}
                  />
                </View>

                <View style={{ gap: 6 }}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textMuted }}>{_t('Applies To')}</Text>
                  <SegmentedControl
                    value={draft.applies_to}
                    onChange={(v) => setDraft({ ...draft, applies_to: v })}
                    options={[
                      { key: 'everyone', label: 'Everyone' },
                      { key: 'staff_and_managers', label: 'Mgr & Staff' },
                      { key: 'employees_only', label: 'Staff Only' },
                    ]}
                  />
                </View>

                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <FieldInput
                      label="Window Start (HH:MM)"
                      value={draft.work_start_time}
                      onChangeText={(v) => setDraft({ ...draft, work_start_time: v })}
                      enableSpeech={false}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <FieldInput
                      label="Window End (HH:MM)"
                      value={draft.work_end_time}
                      onChangeText={(v) => setDraft({ ...draft, work_end_time: v })}
                      enableSpeech={false}
                    />
                  </View>
                </View>

                <View style={{ gap: 6 }}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textMuted }}>{_t('Working Days')}</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {WEEKDAYS.map((d) => {
                      const active = (draft.working_days || '').split(',').map((x) => x.trim()).includes(d);
                      return (
                        <TouchableOpacity
                          key={d}
                          onPress={() => toggleDraftDay(d)}
                          style={{
                            paddingHorizontal: 10,
                            paddingVertical: 6,
                            borderRadius: 8,
                            borderWidth: 1,
                            borderColor: active ? colors.primary : colors.border,
                            backgroundColor: active ? colors.primary : colors.bg,
                          }}
                        >
                          <Text style={{ fontSize: 11.5, fontWeight: '700', color: active ? colors.primaryText : colors.text }}>{d}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                {[
                  { key: 'require_text', label: 'Require Work Progress Note' },
                  { key: 'allow_media', label: 'Allow Photo / Video Upload' },
                  { key: 'require_media', label: 'Make Photo / Video Mandatory', disabled: !draft.allow_media },
                  { key: 'require_location', label: 'Require GPS Location' },
                  { key: 'notify_on_overdue', label: 'Auto-Notify Overdue Staff' },
                  { key: 'require_clockin', label: 'Require Clock-In First (Stop at Clock-Out)' },
                  { key: 'skip_on_leave_holiday', label: 'Pause When On Leave or Holiday' },
                ].map((row) => (
                  <View
                    key={row.key}
                    style={{
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      opacity: row.disabled ? 0.45 : 1,
                    }}
                  >
                    <Text style={{ fontSize: 13, color: colors.text, flex: 1 }}>{_t(row.label)}</Text>
                    <Switch
                      disabled={row.disabled}
                      value={(draft as any)[row.key] !== undefined ? Boolean((draft as any)[row.key]) : true}
                      onValueChange={(val) => setDraft({ ...draft, [row.key]: val })}
                    />
                  </View>
                ))}

                {draft.allow_media ? (
                  <View style={{ gap: 6 }}>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textMuted }}>{_t('Allowed Media')}</Text>
                    <SegmentedControl
                      value={draft.allowed_media_types}
                      onChange={(v) => setDraft({ ...draft, allowed_media_types: v })}
                      options={[
                        { key: 'image,video', label: 'Both' },
                        { key: 'image', label: 'Photos' },
                        { key: 'video', label: 'Videos' },
                      ]}
                    />
                  </View>
                ) : null}

                <View style={{ flexDirection: 'row', gap: 10, paddingTop: 6 }}>
                  <Button title={_t('Cancel')} variant="outline" style={{ flex: 1 }} onPress={() => setSettingsOpen(false)} />
                  <Button title={_t('Save Policy')} loading={savingPolicy} style={{ flex: 2 }} onPress={() => void handleSaveSettings()} />
                </View>
              </ScrollView>
            ) : null}
          </Pressable>
        </Pressable>
      </KeyboardModal>

      {/* Media Lightbox / Player Modal */}
      <Modal visible={Boolean(previewMedia)} transparent animationType="fade" onRequestClose={() => setPreviewMedia(null)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', justifyContent: 'center', padding: 16 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <Text style={{ color: '#FFFFFF', fontSize: 14, fontWeight: '700', flex: 1 }} numberOfLines={1}>
              {previewMedia?.title}
            </Text>
            <TouchableOpacity onPress={() => setPreviewMedia(null)} style={{ padding: 6 }}>
              <X size={22} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
          {previewMedia?.type === 'video' ? (
            <View style={{ height: 320, borderRadius: 12, overflow: 'hidden', backgroundColor: '#000000' }}>
              <WebView
                source={{
                  html: `<!DOCTYPE html><html><body style="margin:0;background:#000;display:flex;align-items:center;justify-content:center;height:100vh;"><video src="${previewMedia.url}" controls autoplay playsinline style="max-width:100%;max-height:100%;"></video></body></html>`,
                }}
                allowsFullscreenVideo
                mediaPlaybackRequiresUserAction={false}
              />
            </View>
          ) : previewMedia?.url ? (
            <Image source={{ uri: previewMedia.url }} style={{ width: '100%', height: '72%' }} resizeMode="contain" />
          ) : null}
        </View>
      </Modal>
    </View>
  );
}
