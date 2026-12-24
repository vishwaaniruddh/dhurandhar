import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ClipboardCheck,
  Clock,
  MapPin,
  Camera,
  Video,
  Image as ImageIcon,
  Settings2,
  BellRing,
  CheckCircle2,
  AlertTriangle,
  Send,
  Search,
  Trash2,
  ExternalLink,
  X,
  Users,
  ShieldAlert,
  Loader2,
  Calendar,
  RefreshCw,
} from 'lucide-react';
import { apiBaseUrl, crmFetch } from '../../../utils/env.js';
import { useHRMS } from '../context/HRMSContext';
import { useI18n } from '../../../i18n/I18nContext';
import { Card, CardContent, CardHeader, CardTitle } from '../../../components/ui/card';
import { Button } from '../../../components/ui/button';
import { Badge } from '../../../components/ui/badge';
import { Input } from '../../../components/ui/input';

const INTERVAL_PRESETS = [
  { label: '15m (Test)', value: 15 },
  { label: '30m', value: 30 },
  { label: 'Every 1 hr', value: 60 },
  { label: 'Every 2 hrs', value: 120 },
  { label: 'Every 3 hrs', value: 180 },
  { label: 'Every 4 hrs', value: 240 },
  { label: 'Daily (8 hrs)', value: 480 },
];

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function resolveMediaUrl(path) {
  if (!path) return '';
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  const clean = path.replace(/^\/+/, '');
  return `${apiBaseUrl}/${clean}`;
}

function formatDateTime(dtStr) {
  if (!dtStr) return '—';
  try {
    const normalized = dtStr.includes('T') ? dtStr : dtStr.replace(' ', 'T');
    const d = new Date(normalized);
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

export default function HRMSWorkUpdates() {
  const { t: _t } = useI18n();
  const { activeRole, toast } = useHRMS();
  const [searchParams, setSearchParams] = useSearchParams();
  const isAdmin = ['Admin', 'Manager', 'Superadmin'].includes(activeRole);

  const [activeTab, setActiveTab] = useState(isAdmin ? 'feed' : 'mine');
  const [loading, setLoading] = useState(true);
  const [updates, setUpdates] = useState([]);
  const [myStatus, setMyStatus] = useState(null);
  const [settings, setSettings] = useState(null);
  const [compliance, setCompliance] = useState(null);
  const [nudging, setNudging] = useState(false);

  // Filters
  const [filterDate, setFilterDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [allDates, setAllDates] = useState(true);
  const [filterMediaType, setFilterMediaType] = useState('');
  const [filterUserId, setFilterUserId] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  // Compose Modal
  const [showComposeModal, setShowComposeModal] = useState(false);
  const [noteText, setNoteText] = useState('');
  const [mediaFile, setMediaFile] = useState(null);
  const [mediaPreviewUrl, setMediaPreviewUrl] = useState('');
  const [mediaKind, setMediaKind] = useState('');
  const [gpsCoords, setGpsCoords] = useState(null);
  const [gpsAddress, setGpsAddress] = useState('');
  const [capturingGps, setCapturingGps] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const fileInputRef = useRef(null);

  // Settings Modal
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [policyDraft, setPolicyDraft] = useState(null);
  const [savingPolicy, setSavingPolicy] = useState(false);

  // Media Lightbox
  const [lightboxItem, setLightboxItem] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (!allDates && filterDate) qs.set('date', filterDate);
      if (filterMediaType) qs.set('media_type', filterMediaType);
      if (activeTab === 'mine') qs.set('mine', '1');
      else if (isAdmin && filterUserId) qs.set('user_id', filterUserId);
      if (searchQuery.trim()) qs.set('search', searchQuery.trim());
      qs.set('limit', '100');

      const requests = [crmFetch(`${apiBaseUrl}/hrms/work-updates?${qs.toString()}`).then((r) => r.json())];
      if (isAdmin) {
        const compDate = filterDate || new Date().toISOString().slice(0, 10);
        requests.push(crmFetch(`${apiBaseUrl}/hrms/work-updates?action=compliance&date=${compDate}`).then((r) => r.json()));
      }

      const [feedRes, compRes] = await Promise.all(requests);
      if (feedRes?.success) {
        setUpdates(Array.isArray(feedRes.data) ? feedRes.data : []);
        if (feedRes.settings) setSettings(feedRes.settings);
        if (feedRes.my_status) setMyStatus(feedRes.my_status);
      } else if (feedRes?.error) {
        toast(feedRes.error, 'error');
      }
      if (compRes?.success && compRes.data) {
        setCompliance(compRes.data);
      }
    } catch (err) {
      toast('Failed to load work updates.', 'error');
    } finally {
      setLoading(false);
    }
  }, [allDates, filterDate, filterMediaType, filterUserId, activeTab, searchQuery, isAdmin, toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Open compose modal automatically if ?compose=1
  useEffect(() => {
    if (searchParams.get('compose') === '1') {
      openComposeModal();
      searchParams.delete('compose');
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams]);

  // Auto-capture GPS location helper
  const captureGpsLocation = useCallback(async (silent = false) => {
    if (!navigator.geolocation) {
      if (!silent) toast('Browser geolocation is unavailable on this device.', 'error');
      return;
    }
    setCapturingGps(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude, accuracy } = pos.coords;
        setGpsCoords({ latitude, longitude, accuracy });
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 3500);
          const geoRes = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${latitude}&lon=${longitude}`,
            { signal: controller.signal }
          );
          clearTimeout(timer);
          if (geoRes.ok) {
            const geoJson = await geoRes.json();
            if (geoJson?.display_name) {
              setGpsAddress(geoJson.display_name.slice(0, 220));
            }
          }
        } catch {
          // Reverse geocode optional
        } finally {
          setCapturingGps(false);
        }
      },
      (err) => {
        setCapturingGps(false);
        if (!silent) toast(err.message || 'Location permission denied.', 'error');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
  }, [toast]);

  const openComposeModal = () => {
    setNoteText('');
    setMediaFile(null);
    if (mediaPreviewUrl) URL.revokeObjectURL(mediaPreviewUrl);
    setMediaPreviewUrl('');
    setMediaKind('');
    setGpsCoords(null);
    setGpsAddress('');
    setShowComposeModal(true);
    captureGpsLocation(true);
  };

  const handleFileSelected = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (mediaPreviewUrl) URL.revokeObjectURL(mediaPreviewUrl);
    const kind = file.type.startsWith('video/') ? 'video' : 'image';
    setMediaFile(file);
    setMediaKind(kind);
    setMediaPreviewUrl(URL.createObjectURL(file));
  };

  const clearSelectedMedia = () => {
    if (mediaPreviewUrl) URL.revokeObjectURL(mediaPreviewUrl);
    setMediaFile(null);
    setMediaPreviewUrl('');
    setMediaKind('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSubmitUpdate = async (e) => {
    e.preventDefault();
    if (settings?.require_text && !noteText.trim()) {
      toast('Please describe your current work progress.', 'error');
      return;
    }
    if (settings?.allow_media && settings?.require_media && !mediaFile) {
      toast('Photo or video upload is mandatory for work updates.', 'error');
      return;
    }
    if (settings?.require_location && !gpsCoords) {
      toast('Please capture your GPS location before submitting.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('note_text', noteText.trim());
      formData.append('source', 'web');
      if (gpsCoords) {
        formData.append('latitude', String(gpsCoords.latitude));
        formData.append('longitude', String(gpsCoords.longitude));
        if (gpsCoords.accuracy != null) formData.append('accuracy', String(Math.round(gpsCoords.accuracy)));
      }
      if (gpsAddress.trim()) {
        formData.append('address', gpsAddress.trim());
      }
      if (mediaFile) {
        formData.append('media', mediaFile);
      }

      const res = await crmFetch(`${apiBaseUrl}/hrms/work-updates`, {
        method: 'POST',
        body: formData,
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast(json.error || 'Could not post work update.', 'error');
        return;
      }

      toast('Work update submitted!', 'success');
      clearSelectedMedia();
      setShowComposeModal(false);
      window.dispatchEvent(new CustomEvent('hrms:work-update-submitted'));
      await loadData();
    } catch (err) {
      toast('Network error while uploading work update.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const openSettingsModal = () => {
    setPolicyDraft({
      enabled: Boolean(settings?.enabled),
      interval_minutes: Number(settings?.interval_minutes || 120),
      is_mandatory: settings?.is_mandatory !== undefined ? Boolean(settings.is_mandatory) : true,
      require_text: settings?.require_text !== undefined ? Boolean(settings.require_text) : true,
      allow_media: settings?.allow_media !== undefined ? Boolean(settings.allow_media) : true,
      require_media: Boolean(settings?.require_media),
      allowed_media_types: settings?.allowed_media_types || 'image,video',
      require_location: settings?.require_location !== undefined ? Boolean(settings.require_location) : true,
      work_start_time: settings?.work_start_time || '09:30',
      work_end_time: settings?.work_end_time || '18:30',
      working_days: settings?.working_days || 'Mon,Tue,Wed,Thu,Fri,Sat',
      applies_to: settings?.applies_to || 'everyone',
      notify_on_overdue: settings?.notify_on_overdue !== undefined ? Boolean(settings.notify_on_overdue) : true,
      grace_minutes: Number(settings?.grace_minutes || 0),
      require_clockin: settings?.require_clockin !== undefined ? Boolean(settings.require_clockin) : true,
      skip_on_leave_holiday: settings?.skip_on_leave_holiday !== undefined ? Boolean(settings.skip_on_leave_holiday) : true,
    });
    setShowSettingsModal(true);
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    if (!policyDraft) return;
    setSavingPolicy(true);
    try {
      const res = await crmFetch(`${apiBaseUrl}/hrms/work-updates?action=settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(policyDraft),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast(json.error || 'Failed to save work update settings.', 'error');
        return;
      }
      toast('Work Update policy updated!', 'success');
      setShowSettingsModal(false);
      window.dispatchEvent(new CustomEvent('hrms:work-update-submitted'));
      await loadData();
    } catch {
      toast('Network error saving settings.', 'error');
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleNudge = async (targetUserId = null) => {
    setNudging(true);
    try {
      const res = await crmFetch(`${apiBaseUrl}/hrms/work-updates?action=nudge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(targetUserId ? { user_id: targetUserId } : {}),
      });
      const json = await res.json();
      if (json.success) {
        toast(json.message || 'Reminder sent.', 'success');
      } else {
        toast(json.error || 'Could not send reminder.', 'error');
      }
    } catch {
      toast('Failed to send reminder.', 'error');
    } finally {
      setNudging(false);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm(_t('Remove this work update entry?'))) return;
    try {
      const res = await crmFetch(`${apiBaseUrl}/hrms/work-updates?id=${id}`, { method: 'DELETE' });
      const json = await res.json();
      if (json.success) {
        toast('Work update deleted.', 'success');
        await loadData();
      } else {
        toast(json.error || 'Delete failed.', 'error');
      }
    } catch {
      toast('Network error deleting entry.', 'error');
    }
  };

  const toggleDayInDraft = (day) => {
    if (!policyDraft) return;
    const set = new Set(
      (policyDraft.working_days || '')
        .split(',')
        .map((d) => d.trim())
        .filter(Boolean)
    );
    if (set.has(day)) set.delete(day);
    else set.add(day);
    const ordered = WEEKDAYS.filter((d) => set.has(d));
    setPolicyDraft({ ...policyDraft, working_days: ordered.join(',') });
  };

  const isDue = Boolean(myStatus?.is_due);
  const compSummary = compliance?.summary || { total_staff: 0, submitted_staff_count: 0, compliant_count: 0, overdue_count: 0, total_updates: 0 };
  const staffList = compliance?.staff || [];

  const fileAccept =
    settings?.allowed_media_types === 'image'
      ? 'image/*'
      : settings?.allowed_media_types === 'video'
        ? 'video/*'
        : 'image/*,video/*';

  return (
    <div className="space-y-5 pb-12">
      {/* Header Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-neutral-200/80 dark:border-neutral-800 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
              {_t('Periodic Work Updates')}
            </h1>
            {settings?.enabled ? (
              <Badge
                variant="outline"
                className={
                  settings.is_mandatory
                    ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800'
                    : 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800'
                }
              >
                {settings.interval_label} • {settings.is_mandatory ? _t('Mandatory') : _t('Optional')}
              </Badge>
            ) : (
              <Badge variant="outline" className="text-neutral-500">
                {_t('Policy Paused')}
              </Badge>
            )}
          </div>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
            {_t('Scheduled team progress check-ins with notes, photo/video proof, GPS coordinates, and automated overdue reminders.')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={loadData} className="h-8 text-xs gap-1.5">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {_t('Refresh')}
          </Button>
          {isAdmin && (
            <>
              <Button variant="outline" size="sm" onClick={() => handleNudge(null)} disabled={nudging} className="h-8 text-xs gap-1.5">
                <BellRing className="h-3.5 w-3.5 text-amber-600" />
                {nudging ? _t('Notifying...') : _t('Notify Overdue Staff')}
              </Button>
              <Button variant="outline" size="sm" onClick={openSettingsModal} className="h-8 text-xs gap-1.5">
                <Settings2 className="h-3.5 w-3.5" />
                {_t('Policy Settings')}
              </Button>
            </>
          )}
          <Button size="sm" onClick={openComposeModal} className="h-8 text-xs gap-1.5 bg-neutral-900 text-white hover:bg-neutral-800 dark:bg-white dark:text-neutral-900">
            <Send className="h-3.5 w-3.5" />
            {_t('Post Work Update')}
          </Button>
        </div>
      </div>

      {/* Personal Policy & Countdown Banner Card */}
      <Card
        className={`border shadow-xs ${
          isDue
            ? settings?.is_mandatory
              ? 'border-rose-300 bg-rose-50/70 dark:border-rose-800 dark:bg-rose-950/20'
              : 'border-amber-300 bg-amber-50/70 dark:border-amber-800 dark:bg-amber-950/20'
            : 'border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900'
        }`}
      >
        <CardContent className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div
              className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${
                isDue
                  ? 'bg-rose-600 text-white'
                  : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {isDue ? <AlertTriangle className="h-5 w-5" /> : <CheckCircle2 className="h-5 w-5" />}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
                  {isDue
                    ? settings?.is_mandatory
                      ? _t('Mandatory Work Update Overdue')
                      : _t('Work Update Reminder Due')
                    : myStatus?.status_code === 'disabled'
                      ? _t('Periodic Reminders Currently Paused')
                      : myStatus?.status_code === 'on_leave'
                        ? _t('On Approved Leave — Updates Paused')
                        : myStatus?.status_code === 'holiday'
                          ? _t('Company Holiday — Updates Paused')
                          : myStatus?.status_code === 'not_clocked_in'
                            ? _t('Clock In Required to Start Timer')
                            : myStatus?.status_code === 'clocked_out'
                              ? _t('Shift Completed — Clocked Out')
                              : myStatus?.status_code === 'absent'
                                ? _t('Marked Absent — Updates Paused')
                                : myStatus?.status_code === 'outside_hours' || myStatus?.status_code === 'non_working_day'
                                  ? _t('Outside Active Shift Window')
                                  : myStatus?.minutes_remaining != null
                                    ? `${_t('Next Work Update Due in')} ${myStatus.minutes_remaining}m`
                                    : _t('Work Updates Up To Date')}
                </span>
                {isDue && myStatus?.minutes_overdue > 0 && (
                  <Badge className="bg-rose-600 text-white text-[10px]">
                    {myStatus.minutes_overdue}m {_t('overdue')}
                  </Badge>
                )}
              </div>
              <p className="text-xs text-neutral-600 dark:text-neutral-400 mt-1">
                {_t('Today submitted')}: <strong>{myStatus?.today_count ?? 0}</strong> •{' '}
                {_t('Shift')}: {myStatus?.effective_shift?.shift_start ? `${String(myStatus.effective_shift.shift_start).slice(0, 5)}–${String(myStatus.effective_shift.shift_end).slice(0, 5)}${myStatus.effective_shift.shift_id ? ` (${myStatus.effective_shift.shift_name})` : ''}` : `${settings?.work_start_time || '09:30'}–${settings?.work_end_time || '18:30'}`} •{' '}
                {_t('Inputs')}: {[
                  settings?.require_text ? _t('Note Required') : _t('Optional Note'),
                  settings?.allow_media ? (settings?.require_media ? _t('Media Required') : _t('Photo/Video Allowed')) : null,
                  settings?.require_location ? _t('GPS Required') : _t('GPS Optional'),
                ].filter(Boolean).join(' · ')}
              </p>
            </div>
          </div>

          <Button size="sm" onClick={openComposeModal} className={isDue ? 'bg-rose-600 hover:bg-rose-700 text-white shrink-0' : 'shrink-0'}>
            <ClipboardCheck className="h-4 w-4 mr-1.5" />
            {isDue ? _t('Submit Update Now') : _t('Add Work Update')}
          </Button>
        </CardContent>
      </Card>

      {/* Admin KPI Strip & Tabs */}
      {isAdmin && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Card className="border-neutral-200/80 dark:border-neutral-800">
              <CardContent className="p-4">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">{_t('Tracked Staff')}</div>
                <div className="text-2xl font-bold mt-1">{compSummary.total_staff}</div>
              </CardContent>
            </Card>
            <Card className="border-neutral-200/80 dark:border-neutral-800">
              <CardContent className="p-4">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-600">{_t('Submitted Today')}</div>
                <div className="text-2xl font-bold mt-1 text-emerald-600">{compSummary.submitted_staff_count}</div>
              </CardContent>
            </Card>
            <Card className="border-neutral-200/80 dark:border-neutral-800">
              <CardContent className="p-4">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-rose-600">{_t('Overdue / Pending')}</div>
                <div className="text-2xl font-bold mt-1 text-rose-600">{compSummary.overdue_count}</div>
              </CardContent>
            </Card>
            <Card className="border-neutral-200/80 dark:border-neutral-800">
              <CardContent className="p-4">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-blue-600">{_t('Total Posts')}</div>
                <div className="text-2xl font-bold mt-1 text-blue-600">{compSummary.total_updates}</div>
              </CardContent>
            </Card>
          </div>

          <div className="flex items-center gap-1.5 border-b border-neutral-200 dark:border-neutral-800 pb-2">
            {[
              { id: 'feed', label: _t('Team Feed'), icon: ClipboardCheck },
              { id: 'compliance', label: _t('Daily Compliance'), icon: Users, badge: compSummary.overdue_count },
              { id: 'mine', label: _t('My Updates'), icon: Clock },
            ].map((tab) => {
              const IconComp = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    active
                      ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 shadow-2xs'
                      : 'text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                  }`}
                >
                  <IconComp className="h-3.5 w-3.5" />
                  <span>{tab.label}</span>
                  {tab.badge > 0 && (
                    <span className="ml-1 px-1.5 py-0.5 rounded-full text-[10px] bg-rose-600 text-white font-bold">
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </>
      )}

      {/* Compliance View (Admin/Manager) */}
      {isAdmin && activeTab === 'compliance' ? (
        <Card className="border-neutral-200/80 dark:border-neutral-800">
          <CardHeader className="p-4 border-b border-neutral-100 dark:border-neutral-800 flex flex-row items-center justify-between">
            <CardTitle className="text-sm font-bold flex items-center gap-2">
              <Users className="h-4 w-4 text-neutral-500" />
              {_t('Staff Compliance Matrix')}
            </CardTitle>
            <Input
              type="date"
              value={filterDate}
              onChange={(e) => setFilterDate(e.target.value)}
              className="w-40 h-8 text-xs"
            />
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-neutral-50 dark:bg-neutral-900/60 text-neutral-500 border-b border-neutral-200 dark:border-neutral-800">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">{_t('Staff Member')}</th>
                  <th className="py-2.5 px-3 font-semibold">{_t('Role / Dept')}</th>
                  <th className="py-2.5 px-3 font-semibold">{_t('Updates')}</th>
                  <th className="py-2.5 px-3 font-semibold">{_t('Latest Update')}</th>
                  <th className="py-2.5 px-3 font-semibold">{_t('Status')}</th>
                  <th className="py-2.5 px-4 text-right font-semibold">{_t('Action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {staffList.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-neutral-500">
                      {_t('No staff members configured for this policy scope.')}
                    </td>
                  </tr>
                ) : (
                  staffList.map((s) => (
                    <tr key={s.user_id} className="hover:bg-neutral-50/70 dark:hover:bg-neutral-800/40">
                      <td className="py-3 px-4 font-semibold text-neutral-900 dark:text-neutral-100">
                        <div>{s.full_name}</div>
                        <div className="text-[11px] font-normal text-neutral-500">{s.email}</div>
                      </td>
                      <td className="py-3 px-3 text-neutral-600 dark:text-neutral-300">
                        <div>{s.role}</div>
                        {s.department_name && <div className="text-[11px] text-neutral-400">{s.department_name}</div>}
                      </td>
                      <td className="py-3 px-3 font-mono font-bold">{s.updates_count}</td>
                      <td className="py-3 px-3 max-w-xs">
                        {s.latest_update ? (
                          <div>
                            <div className="truncate text-neutral-800 dark:text-neutral-200">{s.latest_update.note_text || 'Media/GPS update'}</div>
                            <div className="text-[10px] text-neutral-400">{formatDateTime(s.latest_update.submitted_at)}</div>
                          </div>
                        ) : (
                          <span className="text-neutral-400">—</span>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        {s.status_code === 'overdue' || s.status_code === 'missed' ? (
                          <Badge className="bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300">
                            {s.minutes_overdue > 0 ? `${_t('Overdue')} ${s.minutes_overdue}m` : _t('Pending')}
                          </Badge>
                        ) : s.status_code === 'up_to_date' || s.status_code === 'submitted' ? (
                          <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300">
                            {_t('On Track')}
                          </Badge>
                        ) : s.status_code === 'on_leave' ? (
                          <Badge className="bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300">
                            {_t('On Leave')}
                          </Badge>
                        ) : s.status_code === 'holiday' ? (
                          <Badge className="bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-950/60 dark:text-purple-300">
                            {_t('Holiday')}
                          </Badge>
                        ) : s.status_code === 'not_clocked_in' ? (
                          <Badge variant="outline" className="text-neutral-500">
                            {_t('Not Clocked In')}
                          </Badge>
                        ) : s.status_code === 'clocked_out' ? (
                          <Badge className="bg-neutral-100 text-neutral-700 border-neutral-200">
                            {_t('Clocked Out')}
                          </Badge>
                        ) : (
                          <Badge variant="outline">{_t(s.status_code === 'upcoming' ? 'Scheduled' : s.status_code)}</Badge>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {!['on_leave', 'holiday', 'absent', 'clocked_out'].includes(s.status_code) ? (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-[11px]"
                            onClick={() => handleNudge(s.user_id)}
                          >
                            <BellRing className="h-3 w-3 mr-1" /> {_t('Remind')}
                          </Button>
                        ) : (
                          <span className="text-[11px] text-neutral-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </CardContent>
        </Card>
      ) : (
        /* Feed View */
        <div className="space-y-4">
          {/* Filter Strip */}
          <Card className="border-neutral-200/80 dark:border-neutral-800">
            <CardContent className="p-3 flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="h-3.5 w-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  placeholder={_t('Search work notes, address, or staff...')}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-8 h-8 text-xs"
                />
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setAllDates(!allDates)}
                  className={`px-2.5 h-8 rounded-md text-xs font-medium border cursor-pointer ${
                    allDates
                      ? 'bg-neutral-900 text-white border-neutral-900 dark:bg-white dark:text-neutral-900'
                      : 'border-neutral-200 dark:border-neutral-700 text-neutral-600'
                  }`}
                >
                  {_t('All Recent')}
                </button>
                {!allDates && (
                  <Input
                    type="date"
                    value={filterDate}
                    onChange={(e) => setFilterDate(e.target.value)}
                    className="w-36 h-8 text-xs"
                  />
                )}
              </div>

              {isAdmin && activeTab === 'feed' && staffList.length > 0 && (
                <select
                  value={filterUserId}
                  onChange={(e) => setFilterUserId(e.target.value)}
                  className="h-8 rounded-md border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-2.5 text-xs"
                >
                  <option value="">{_t('All Staff')}</option>
                  {staffList.map((s) => (
                    <option key={s.user_id} value={s.user_id}>
                      {s.full_name}
                    </option>
                  ))}
                </select>
              )}

              <select
                value={filterMediaType}
                onChange={(e) => setFilterMediaType(e.target.value)}
                className="h-8 rounded-md border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-2.5 text-xs"
              >
                <option value="">{_t('All Attachments')}</option>
                <option value="any">{_t('Has Photo / Video')}</option>
                <option value="image">{_t('Photos Only')}</option>
                <option value="video">{_t('Videos Only')}</option>
                <option value="location">{_t('Has GPS Location')}</option>
              </select>
            </CardContent>
          </Card>

          {loading ? (
            <div className="py-16 text-center text-neutral-500 text-xs flex items-center justify-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin" /> {_t('Loading work updates...')}
            </div>
          ) : updates.length === 0 ? (
            <Card className="border-dashed border-neutral-300 dark:border-neutral-700">
              <CardContent className="py-14 text-center space-y-3">
                <ClipboardCheck className="h-9 w-9 text-neutral-400 mx-auto" />
                <div className="text-sm font-semibold text-neutral-800 dark:text-neutral-200">
                  {_t('No work updates recorded for this view')}
                </div>
                <p className="text-xs text-neutral-500 max-w-md mx-auto">
                  {_t('Post your first periodic update with notes, a photo or short video, and GPS location.')}
                </p>
                <Button size="sm" onClick={openComposeModal}>
                  <Send className="h-3.5 w-3.5 mr-1.5" /> {_t('Post Work Update')}
                </Button>
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {updates.map((item) => {
                const mediaSrc = resolveMediaUrl(item.media_url || item.media_path);
                const hasCoords = item.latitude != null && item.longitude != null;
                return (
                  <Card key={item.id} className="border-neutral-200/80 dark:border-neutral-800 overflow-hidden shadow-xs">
                    <CardContent className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <div className="h-9 w-9 rounded-full bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 flex items-center justify-center text-xs font-bold shrink-0">
                            {(item.user_name || 'U').slice(0, 2).toUpperCase()}
                          </div>
                          <div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
                                {item.user_name}
                              </span>
                              {item.emp_code && (
                                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300">
                                  {item.emp_code}
                                </span>
                              )}
                              <Badge
                                variant="outline"
                                className={
                                  item.is_late
                                    ? 'text-[10px] bg-amber-50 text-amber-700 border-amber-200'
                                    : 'text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200'
                                }
                              >
                                {item.is_late ? _t('Late') : _t('On Time')}
                              </Badge>
                            </div>
                            <div className="text-[11px] text-neutral-500 flex items-center gap-2 mt-0.5">
                              <span>{formatDateTime(item.submitted_at)}</span>
                              <span>•</span>
                              <span className="uppercase">{item.source || 'web'}</span>
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleDelete(item.id)}
                          className="p-1.5 rounded-md text-neutral-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                          title={_t('Delete')}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {item.note_text && (
                        <p className="text-sm text-neutral-800 dark:text-neutral-200 whitespace-pre-wrap leading-relaxed">
                          {item.note_text}
                        </p>
                      )}

                      {mediaSrc && (
                        <div className="rounded-xl overflow-hidden border border-neutral-200 dark:border-neutral-800 bg-neutral-950/5">
                          {item.media_type === 'video' ? (
                            <video src={mediaSrc} controls preload="metadata" className="w-full max-h-64 bg-black" />
                          ) : (
                            <img
                              src={mediaSrc}
                              alt={item.media_name || 'Work update photo'}
                              onClick={() => setLightboxItem({ url: mediaSrc, type: 'image', name: item.media_name || item.user_name })}
                              className="w-full max-h-64 object-cover cursor-pointer hover:opacity-95 transition-opacity"
                            />
                          )}
                        </div>
                      )}

                      {(hasCoords || item.address) && (
                        <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-neutral-50 dark:bg-neutral-800/60 border border-neutral-200/70 dark:border-neutral-700 text-xs">
                          <div className="flex items-center gap-2 min-w-0">
                            <MapPin className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                            <span className="truncate text-neutral-700 dark:text-neutral-300">
                              {item.address || `${item.latitude}, ${item.longitude}`}
                            </span>
                          </div>
                          {hasCoords && (
                            <a
                              href={`https://www.google.com/maps?q=${item.latitude},${item.longitude}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-blue-600 hover:underline font-semibold shrink-0"
                            >
                              {_t('Map')} <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Compose Work Update Modal */}
      {showComposeModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-200 dark:border-neutral-800">
              <div>
                <h3 className="text-base font-bold text-neutral-900 dark:text-neutral-100">{_t('Post Work Update')}</h3>
                <p className="text-xs text-neutral-500">
                  {settings?.interval_label || _t('Periodic check-in')} • {settings?.is_mandatory ? _t('Mandatory') : _t('Optional')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowComposeModal(false)}
                className="p-1.5 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitUpdate} className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
              <div>
                <label className="block text-xs font-semibold mb-1.5 text-neutral-700 dark:text-neutral-300">
                  {_t('Work Progress Note')} {settings?.require_text && <span className="text-rose-500">*</span>}
                </label>
                <textarea
                  rows={4}
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  placeholder={_t('Summarize completed tasks, current site activity, or next milestone...')}
                  className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              {settings?.allow_media !== false && (
                <div>
                  <label className="block text-xs font-semibold mb-1.5 text-neutral-700 dark:text-neutral-300">
                    {_t('Photo / Video Attachment')} {settings?.require_media && <span className="text-rose-500">*</span>}
                  </label>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept={fileAccept}
                    onChange={handleFileSelected}
                    className="hidden"
                  />
                  {!mediaPreviewUrl ? (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full border-2 border-dashed border-neutral-300 dark:border-neutral-700 rounded-xl py-5 px-4 flex flex-col items-center justify-center gap-1.5 hover:border-blue-500 hover:bg-blue-50/30 dark:hover:bg-blue-950/20 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-2 text-neutral-600 dark:text-neutral-300">
                        <ImageIcon className="h-5 w-5" />
                        <Video className="h-5 w-5" />
                      </div>
                      <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                        {_t('Click to upload Image or Video')}
                      </span>
                      <span className="text-[11px] text-neutral-400">JPG, PNG, WEBP, MP4, MOV</span>
                    </button>
                  ) : (
                    <div className="relative rounded-xl overflow-hidden border border-neutral-200 dark:border-neutral-700">
                      {mediaKind === 'video' ? (
                        <video src={mediaPreviewUrl} controls className="w-full max-h-52 bg-black" />
                      ) : (
                        <img src={mediaPreviewUrl} alt="Preview" className="w-full max-h-52 object-cover" />
                      )}
                      <button
                        type="button"
                        onClick={clearSelectedMedia}
                        className="absolute top-2 right-2 bg-black/70 text-white rounded-full p-1.5 hover:bg-black cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                    {_t('GPS Location')} {settings?.require_location && <span className="text-rose-500">*</span>}
                  </label>
                  <button
                    type="button"
                    onClick={() => captureGpsLocation(false)}
                    disabled={capturingGps}
                    className="text-xs font-semibold text-blue-600 hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <MapPin className="h-3.5 w-3.5" />
                    {capturingGps ? _t('Locating...') : _t('Refresh GPS')}
                  </button>
                </div>
                <div className="rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 p-3 text-xs space-y-1.5">
                  {gpsCoords ? (
                    <>
                      <div className="flex items-center justify-between font-mono text-emerald-700 dark:text-emerald-400">
                        <span>{gpsCoords.latitude.toFixed(6)}, {gpsCoords.longitude.toFixed(6)}</span>
                        {gpsCoords.accuracy != null && <span>±{Math.round(gpsCoords.accuracy)}m</span>}
                      </div>
                      <Input
                        value={gpsAddress}
                        onChange={(e) => setGpsAddress(e.target.value)}
                        placeholder={_t('Location / site label')}
                        className="h-7 text-xs bg-white dark:bg-neutral-900"
                      />
                    </>
                  ) : (
                    <div className="text-neutral-500">
                      {capturingGps ? _t('Fetching GPS coordinates...') : _t('GPS coordinates not captured yet. Click Refresh GPS.')}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-neutral-100 dark:border-neutral-800">
                <Button type="button" variant="outline" onClick={() => setShowComposeModal(false)}>
                  {_t('Cancel')}
                </Button>
                <Button type="submit" disabled={submitting} className="bg-neutral-900 text-white hover:bg-neutral-800 dark:bg-white dark:text-neutral-900">
                  {submitting ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <Send className="h-4 w-4 mr-1.5" />}
                  {submitting ? _t('Submitting...') : _t('Submit Update')}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Tenant Policy Settings Modal (Admin/Manager) */}
      {showSettingsModal && policyDraft && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl w-full max-w-xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-200 dark:border-neutral-800">
              <div>
                <h3 className="text-base font-bold text-neutral-900 dark:text-neutral-100">{_t('Work Update Policy Settings')}</h3>
                <p className="text-xs text-neutral-500">{_t('Customize tenant frequency, mandatory mode, media & GPS requirements.')}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowSettingsModal(false)}
                className="p-1.5 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveSettings} className="p-5 space-y-4 max-h-[80vh] overflow-y-auto text-xs">
              <label className="flex items-center justify-between p-3 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 cursor-pointer">
                <div>
                  <div className="font-bold text-sm text-neutral-900 dark:text-neutral-100">{_t('Enable Periodic Work Updates')}</div>
                  <div className="text-neutral-500">{_t('Activate scheduled check-in reminders for this tenant')}</div>
                </div>
                <input
                  type="checkbox"
                  checked={policyDraft.enabled}
                  onChange={(e) => setPolicyDraft({ ...policyDraft, enabled: e.target.checked })}
                  className="h-4 w-4 accent-blue-600"
                />
              </label>

              {/* Interval Presets + Custom Minutes */}
              <div className="space-y-2">
                <label className="font-bold text-neutral-800 dark:text-neutral-200 block">{_t('Update Frequency')}</label>
                <div className="flex flex-wrap gap-1.5">
                  {INTERVAL_PRESETS.map((p) => (
                    <button
                      key={p.value}
                      type="button"
                      onClick={() => setPolicyDraft({ ...policyDraft, interval_minutes: p.value })}
                      className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                        Number(policyDraft.interval_minutes) === p.value
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300'
                      }`}
                    >
                      {_t(p.label)}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <span className="text-neutral-500">{_t('Custom interval (minutes):')}</span>
                  <Input
                    type="number"
                    min={1}
                    max={1440}
                    value={policyDraft.interval_minutes}
                    onChange={(e) => setPolicyDraft({ ...policyDraft, interval_minutes: Math.max(1, Number(e.target.value) || 60) })}
                    className="w-24 h-8 text-xs"
                  />
                </div>
              </div>

              {/* Mandatory vs Optional + Scope */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-neutral-800 dark:text-neutral-200 block mb-1.5">{_t('Compliance Mode')}</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPolicyDraft({ ...policyDraft, is_mandatory: true })}
                      className={`py-2 rounded-lg border font-semibold cursor-pointer ${
                        policyDraft.is_mandatory
                          ? 'bg-rose-600 text-white border-rose-600'
                          : 'border-neutral-200 dark:border-neutral-700'
                      }`}
                    >
                      {_t('Mandatory')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPolicyDraft({ ...policyDraft, is_mandatory: false })}
                      className={`py-2 rounded-lg border font-semibold cursor-pointer ${
                        !policyDraft.is_mandatory
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'border-neutral-200 dark:border-neutral-700'
                      }`}
                    >
                      {_t('Optional')}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="font-bold text-neutral-800 dark:text-neutral-200 block mb-1.5">{_t('Applies To')}</label>
                  <select
                    value={policyDraft.applies_to}
                    onChange={(e) => setPolicyDraft({ ...policyDraft, applies_to: e.target.value })}
                    className="w-full h-9 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-2.5"
                  >
                    <option value="everyone">{_t('All Users (Incl. Admin & Managers)')}</option>
                    <option value="staff_and_managers">{_t('Managers, Sales & Employees')}</option>
                    <option value="employees_only">{_t('Employees & Sales Associates Only')}</option>
                  </select>
                </div>
              </div>

              {/* Working Hours & Days */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold block mb-1">{_t('Window Start')}</label>
                  <Input
                    type="time"
                    value={policyDraft.work_start_time}
                    onChange={(e) => setPolicyDraft({ ...policyDraft, work_start_time: e.target.value })}
                    className="h-8 text-xs"
                  />
                </div>
                <div>
                  <label className="font-bold block mb-1">{_t('Window End')}</label>
                  <Input
                    type="time"
                    value={policyDraft.work_end_time}
                    onChange={(e) => setPolicyDraft({ ...policyDraft, work_end_time: e.target.value })}
                    className="h-8 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="font-bold block mb-1.5">{_t('Active Working Days')}</label>
                <div className="flex flex-wrap gap-1.5">
                  {WEEKDAYS.map((day) => {
                    const active = (policyDraft.working_days || '').split(',').map((d) => d.trim()).includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() => toggleDayInDraft(day)}
                        className={`px-2.5 py-1 rounded-md border font-semibold cursor-pointer ${
                          active ? 'bg-neutral-900 text-white border-neutral-900 dark:bg-white dark:text-neutral-900' : 'border-neutral-200 dark:border-neutral-700'
                        }`}
                      >
                        {day}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Input & Notification Rules */}
              <div className="space-y-2 border-t border-neutral-100 dark:border-neutral-800 pt-3">
                <label className="flex items-center justify-between py-1 cursor-pointer">
                  <span>{_t('Require text work note')}</span>
                  <input
                    type="checkbox"
                    checked={policyDraft.require_text}
                    onChange={(e) => setPolicyDraft({ ...policyDraft, require_text: e.target.checked })}
                    className="h-4 w-4 accent-blue-600"
                  />
                </label>
                <label className="flex items-center justify-between py-1 cursor-pointer">
                  <span>{_t('Allow photo or video upload')}</span>
                  <input
                    type="checkbox"
                    checked={policyDraft.allow_media}
                    onChange={(e) => setPolicyDraft({ ...policyDraft, allow_media: e.target.checked })}
                    className="h-4 w-4 accent-blue-600"
                  />
                </label>
                {policyDraft.allow_media && (
                  <>
                    <label className="flex items-center justify-between py-1 pl-4 cursor-pointer">
                      <span>{_t('Make photo/video attachment mandatory')}</span>
                      <input
                        type="checkbox"
                        checked={policyDraft.require_media}
                        onChange={(e) => setPolicyDraft({ ...policyDraft, require_media: e.target.checked })}
                        className="h-4 w-4 accent-blue-600"
                      />
                    </label>
                    <div className="flex items-center justify-between py-1 pl-4">
                      <span>{_t('Accepted media types')}</span>
                      <select
                        value={policyDraft.allowed_media_types}
                        onChange={(e) => setPolicyDraft({ ...policyDraft, allowed_media_types: e.target.value })}
                        className="h-7 rounded border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-2"
                      >
                        <option value="image,video">{_t('Photos & Videos')}</option>
                        <option value="image">{_t('Photos Only')}</option>
                        <option value="video">{_t('Videos Only')}</option>
                      </select>
                    </div>
                  </>
                )}
                <label className="flex items-center justify-between py-1 cursor-pointer">
                  <span>{_t('Require GPS location coordinates')}</span>
                  <input
                    type="checkbox"
                    checked={policyDraft.require_location}
                    onChange={(e) => setPolicyDraft({ ...policyDraft, require_location: e.target.checked })}
                    className="h-4 w-4 accent-blue-600"
                  />
                </label>
                <label className="flex items-center justify-between py-1 cursor-pointer">
                  <span>{_t('Send automatic notification when work update is overdue')}</span>
                  <input
                    type="checkbox"
                    checked={policyDraft.notify_on_overdue}
                    onChange={(e) => setPolicyDraft({ ...policyDraft, notify_on_overdue: e.target.checked })}
                    className="h-4 w-4 accent-blue-600"
                  />
                </label>
                <label className="flex items-center justify-between py-1 cursor-pointer">
                  <span>{_t('Require Clock-In first (pause before punch-in & after punch-out)')}</span>
                  <input
                    type="checkbox"
                    checked={policyDraft.require_clockin !== false}
                    onChange={(e) => setPolicyDraft({ ...policyDraft, require_clockin: e.target.checked })}
                    className="h-4 w-4 accent-blue-600"
                  />
                </label>
                <label className="flex items-center justify-between py-1 cursor-pointer">
                  <span>{_t('Pause automatically when On Approved Leave or Holiday')}</span>
                  <input
                    type="checkbox"
                    checked={policyDraft.skip_on_leave_holiday !== false}
                    onChange={(e) => setPolicyDraft({ ...policyDraft, skip_on_leave_holiday: e.target.checked })}
                    className="h-4 w-4 accent-blue-600"
                  />
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-neutral-100 dark:border-neutral-800">
                <Button type="button" variant="outline" onClick={() => setShowSettingsModal(false)}>
                  {_t('Cancel')}
                </Button>
                <Button type="submit" disabled={savingPolicy} className="bg-neutral-900 text-white hover:bg-neutral-800 dark:bg-white dark:text-neutral-900">
                  {savingPolicy ? _t('Saving...') : _t('Save Policy')}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Media Lightbox */}
      {lightboxItem && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setLightboxItem(null)}
        >
          <div className="relative max-w-4xl w-full flex flex-col items-center" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setLightboxItem(null)}
              className="self-end mb-2 bg-white/15 hover:bg-white/25 text-white rounded-full p-2 cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
            <img src={lightboxItem.url} alt={lightboxItem.name} className="max-h-[82vh] rounded-xl object-contain" />
          </div>
        </div>
      )}
    </div>
  );
}
