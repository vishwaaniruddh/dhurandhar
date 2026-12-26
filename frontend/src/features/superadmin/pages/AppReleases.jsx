import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Smartphone, Upload, Download, CheckCircle2, ShieldAlert, Trash2,
  Copy, RefreshCw, Link2, Power, HardDrive, FileArchive, Sparkles, Pencil,
  Megaphone, Send, Users, Search, History
} from 'lucide-react';
import { apiBaseUrl, getAuthHeaders } from '../../../utils/env.js';
import { useToast, useConfirm } from '../../../components/NotificationContext';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../../../components/ui/card';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Select } from '../../../components/ui/select';
import { useI18n } from '../../../i18n/I18nContext';

function formatBytes(bytes) {
  const num = Number(bytes || 0);
  if (!num || num <= 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(num) / Math.log(1024)), units.length - 1);
  return `${(num / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 2)} ${units[i]}`;
}

export default function AppReleases() {
  const { t: _t } = useI18n();
  const toast = useToast();
  const confirm = useConfirm();
  const fileInputRef = useRef(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const validTabs = ['publish', 'banners', 'fleet', 'history'];
  const initialTab = validTabs.includes(searchParams.get('tab')) ? searchParams.get('tab') : 'publish';
  const [activeTab, setActiveTab] = useState(initialTab);

  const handleTabChange = (tabId) => {
    setActiveTab(tabId);
    setSearchParams({ tab: tabId }, { replace: true });
  };

  const [loading, setLoading] = useState(true);
  const [releases, setReleases] = useState([]);
  const [diskApks, setDiskApks] = useState([]);
  const [permanentApkUrl, setPermanentApkUrl] = useState('');
  const [serverLimits, setServerLimits] = useState(null);

  // User App Versions Report State
  const [userVersions, setUserVersions] = useState({
    latest_version_name: null,
    latest_version_code: null,
    total_devices: 0,
    total_users: 0,
    latest_users: 0,
    outdated_users: 0,
    unknown_users: 0,
    version_summary: [],
    devices: [],
  });
  const [verSearch, setVerSearch] = useState('');
  const [verStatusFilter, setVerStatusFilter] = useState('all'); // 'all' | 'outdated' | 'latest' | 'unknown'
  const [verBucketFilter, setVerBucketFilter] = useState('');
  const [verTenantFilter, setVerTenantFilter] = useState('');

  // Publish Form State
  const [sourceMode, setSourceMode] = useState('upload'); // 'upload' | 'url' | 'server_file'
  const [form, setForm] = useState({
    platform: 'android',
    version_code: '2',
    version_name: '1.0.1',
    min_supported_version_code: '1',
    force_update: false,
    is_active: true,
    apk_url: '',
    file_path: '',
    file_name: '',
    file_size_bytes: '',
    sha256: '',
    release_notes: '',
  });

  // Upload Progress State
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [uploadStatus, setUploadStatus] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [editingRel, setEditingRel] = useState(null);

  // In-App Push Header Banners State (No New Build Required)
  const [notices, setNotices] = useState([]);
  const [noticesLoading, setNoticesLoading] = useState(false);
  const [pushingNotice, setPushingNotice] = useState(false);
  const [noticeBusyId, setNoticeBusyId] = useState(null);
  const [noticeForm, setNoticeForm] = useState({
    title: '',
    message: '',
    tone: 'update',
    action_type: 'app_update',
    action_label: 'Update Now',
    action_target: '',
    target_roles: '',
    dismissible: true,
    priority: '10',
  });

  const fetchReleases = useCallback(async (opts = {}) => {
    const preserveForm = Boolean(opts?.preserveForm);
    setLoading(true);
    try {
      const res = await fetch(`${apiBaseUrl}/superadmin/app-releases`, {
        headers: getAuthHeaders(),
      });
      const json = await res.json();
      if (json.success && json.data) {
        const list = json.data.releases || [];
        setReleases(list);
        setDiskApks(json.data.disk_apks || []);
        if (json.data.user_versions) {
          setUserVersions(json.data.user_versions);
        }
        setPermanentApkUrl(json.data.permanent_apk_url || '');
        setServerLimits(json.data.server_limits || null);
        if (!preserveForm && json.data.suggested_next_version_code) {
          setForm((prev) => ({
            ...prev,
            version_code: String(json.data.suggested_next_version_code),
          }));
        }
      } else {
        toast?.error?.(json.error || 'Failed to load mobile releases');
      }
    } catch (err) {
      toast?.error?.('Network error loading mobile releases: ' + err.message);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  const fetchNotices = useCallback(async () => {
    setNoticesLoading(true);
    try {
      const res = await fetch(`${apiBaseUrl}/app-notices?mode=manage`, {
        headers: getAuthHeaders(),
      });
      const json = await res.json();
      if (json.success && Array.isArray(json.notices)) {
        setNotices(json.notices);
      }
    } catch {
      // ignore
    } finally {
      setNoticesLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchReleases();
    fetchNotices();
  }, [fetchReleases, fetchNotices]);

  const handlePushNotice = async (e) => {
    e.preventDefault();
    if (!noticeForm.title.trim()) {
      toast?.error?.(_t('Please enter a banner title.'));
      return;
    }
    setPushingNotice(true);
    try {
      const res = await fetch(`${apiBaseUrl}/app-notices`, {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          action: 'create',
          title: noticeForm.title.trim(),
          message: noticeForm.message.trim(),
          tone: noticeForm.tone,
          action_type: noticeForm.action_type,
          action_label: noticeForm.action_label.trim(),
          action_target: noticeForm.action_target.trim(),
          target_roles: noticeForm.target_roles.trim(),
          dismissible: noticeForm.dismissible ? 1 : 0,
          priority: Number(noticeForm.priority) || 0,
        }),
      });
      const json = await res.json();
      if (json.success) {
        toast?.success?.(json.message || _t('Header banner pushed to mobile app.'));
        setNoticeForm((p) => ({ ...p, title: '', message: '' }));
        fetchNotices();
      } else {
        toast?.error?.(json.error || _t('Failed to push banner.'));
      }
    } catch (err) {
      toast?.error?.('Network error: ' + err.message);
    } finally {
      setPushingNotice(false);
    }
  };

  const handleToggleNotice = async (n) => {
    setNoticeBusyId(n.id);
    try {
      const res = await fetch(`${apiBaseUrl}/app-notices`, {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ action: 'toggle', id: n.id, is_active: n.is_active ? 0 : 1 }),
      });
      const json = await res.json();
      if (json.success) {
        toast?.success?.(json.message || _t('Updated notice status.'));
        fetchNotices();
      } else {
        toast?.error?.(json.error || _t('Action failed.'));
      }
    } catch {
      toast?.error?.(_t('Network error.'));
    } finally {
      setNoticeBusyId(null);
    }
  };

  const handleDeleteNotice = async (n) => {
    const confirmed = await confirm(`Delete mobile banner "${n.title}"?`, 'Delete App Banner');
    if (!confirmed) return;
    setNoticeBusyId(n.id);
    try {
      const res = await fetch(`${apiBaseUrl}/app-notices?id=${n.id}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
      });
      const json = await res.json();
      if (json.success) {
        toast?.success?.(_t('Push banner deleted.'));
        fetchNotices();
      } else {
        toast?.error?.(json.error || _t('Could not delete notice.'));
      }
    } catch {
      toast?.error?.(_t('Network error.'));
    } finally {
      setNoticeBusyId(null);
    }
  };

  const activeLatest = releases.find((r) => r.platform === 'android' && r.is_active) || null;

  const tenantVersionOptions = useMemo(() => {
    const names = new Set();
    (userVersions.devices || []).forEach((d) => {
      if (d.tenant_name) names.add(d.tenant_name);
    });
    return Array.from(names).sort();
  }, [userVersions.devices]);

  const filteredUserDevices = useMemo(() => {
    const q = verSearch.trim().toLowerCase();
    return (userVersions.devices || []).filter((d) => {
      if (verStatusFilter !== 'all' && d.version_status !== verStatusFilter) return false;
      if (verTenantFilter && d.tenant_name !== verTenantFilter) return false;
      if (verBucketFilter) {
        const key = d.app_version || 'Unknown';
        if (key !== verBucketFilter) return false;
      }
      if (q) {
        const hay = `${d.full_name} ${d.email} ${d.tenant_name} ${d.device_name} ${d.app_version || ''} ${d.os_version || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [userVersions.devices, verSearch, verStatusFilter, verTenantFilter, verBucketFilter]);

  const handleApkFileSelected = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.apk')) {
      toast?.error?.('Please select a valid .apk Android build file.');
      return;
    }

    const chunkSize = Number(serverLimits?.recommended_chunk_bytes) || 1536 * 1024; // 1.5 MB safe default
    const totalChunks = Math.max(1, Math.ceil(file.size / chunkSize));
    const uploadId = `apk_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    setUploading(true);
    setUploadPct(0);
    setUploadStatus(`Preparing ${file.name} (${formatBytes(file.size)})...`);

    try {
      let finalPayload = null;
      for (let i = 0; i < totalChunks; i++) {
        const start = i * chunkSize;
        const end = Math.min(file.size, start + chunkSize);
        const slice = file.slice(start, end);

        const fd = new FormData();
        fd.append('upload_id', uploadId);
        fd.append('chunk_index', String(i));
        fd.append('total_chunks', String(totalChunks));
        fd.append('file_name', file.name);
        fd.append('chunk', slice, `${file.name}.part`);

        const res = await fetch(`${apiBaseUrl}/superadmin/app-releases?action=upload_chunk`, {
          method: 'POST',
          headers: getAuthHeaders(),
          body: fd,
        });
        const json = await res.json();
        if (!json.success) {
          throw new Error(json.error || `Chunk ${i + 1}/${totalChunks} failed`);
        }

        const pct = Math.round(((i + 1) / totalChunks) * 100);
        setUploadPct(pct);
        setUploadStatus(
          i + 1 < totalChunks
            ? `Uploading part ${i + 1} of ${totalChunks} (${formatBytes(end)} / ${formatBytes(file.size)})...`
            : 'Finalizing & verifying APK on server...'
        );
        if (json.completed && json.data) {
          finalPayload = json.data;
        }
      }

      if (finalPayload) {
        const detectedCode = finalPayload.detected_version_code;
        const detectedName = finalPayload.detected_version_name;
        setForm((prev) => ({
          ...prev,
          apk_url: finalPayload.apk_url || '',
          file_path: finalPayload.file_path || '',
          file_name: finalPayload.file_name || file.name,
          file_size_bytes: String(finalPayload.file_size_bytes || file.size),
          sha256: finalPayload.sha256 || '',
          ...(detectedCode ? { version_code: String(detectedCode) } : {}),
          ...(detectedName ? { version_name: String(detectedName) } : {}),
        }));
        const archiveNote = finalPayload.archived_previous?.archived_file_name
          ? ` (previous build archived as ${finalPayload.archived_previous.archived_file_name})`
          : '';
        const versionNote = detectedCode
          ? ` • APK v${detectedName || '?'} (Build #${detectedCode})`
          : '';
        setUploadStatus(`Saved as ${finalPayload.file_name} (${formatBytes(finalPayload.file_size_bytes)})${versionNote}${archiveNote}`);
        toast?.success?.(
          detectedCode
            ? `APK saved as ${finalPayload.file_name}. Auto-filled v${detectedName || '?'} (Build #${detectedCode}).`
            : 'APK saved as dhurandhar.apk. Review version details and click Publish Release.'
        );
        fetchReleases({ preserveForm: true });
      }
    } catch (err) {
      setUploadStatus(`Upload failed: ${err.message}`);
      toast?.error?.(err.message);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handlePublish = async (e) => {
    e.preventDefault();
    if (!form.version_code || Number(form.version_code) < 1) {
      toast?.error?.('Enter a numeric Version Code (e.g. 2).');
      return;
    }
    if (!form.version_name.trim()) {
      toast?.error?.('Enter a Version Name (e.g. 1.0.1).');
      return;
    }
    if (!form.apk_url.trim() && !form.file_path.trim()) {
      toast?.error?.('Upload an APK file or enter an APK download URL first.');
      return;
    }

    setPublishing(true);
    try {
      const res = await fetch(`${apiBaseUrl}/superadmin/app-releases`, {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          action: 'create',
          platform: form.platform,
          version_code: Number(form.version_code),
          version_name: form.version_name.trim(),
          min_supported_version_code: Number(form.min_supported_version_code) || 1,
          force_update: form.force_update,
          is_active: form.is_active,
          apk_url: form.apk_url.trim(),
          file_path: form.file_path.trim(),
          file_name: form.file_name.trim(),
          file_size_bytes: form.file_size_bytes ? Number(form.file_size_bytes) : null,
          sha256: form.sha256.trim(),
          release_notes: form.release_notes.trim(),
        }),
      });
      const json = await res.json();
      if (json.success) {
        toast?.success?.(json.message || 'Release published.');
        setForm((prev) => ({
          ...prev,
          apk_url: '',
          file_path: '',
          file_name: '',
          file_size_bytes: '',
          sha256: '',
          release_notes: '',
        }));
        setUploadPct(0);
        setUploadStatus('');
        fetchReleases();
      } else {
        toast?.error?.(json.error || 'Failed to publish release.');
      }
    } catch (err) {
      toast?.error?.('Network error: ' + err.message);
    } finally {
      setPublishing(false);
    }
  };

  const toggleReleaseFlag = async (rel, action, payload) => {
    setBusyId(rel.id);
    try {
      const res = await fetch(`${apiBaseUrl}/superadmin/app-releases`, {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ action, id: rel.id, ...payload }),
      });
      const json = await res.json();
      if (json.success) {
        fetchReleases();
      } else {
        toast?.error?.(json.error || 'Action failed');
      }
    } catch (err) {
      toast?.error?.('Network error: ' + err.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveEdit = async () => {
    if (!editingRel) return;
    if (!editingRel.version_code || Number(editingRel.version_code) < 1 || !String(editingRel.version_name || '').trim()) {
      toast?.error?.('Valid Version Code and Version Name are required.');
      return;
    }
    setBusyId(editingRel.id);
    try {
      const res = await fetch(`${apiBaseUrl}/superadmin/app-releases`, {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          action: 'update',
          id: editingRel.id,
          version_code: Number(editingRel.version_code),
          version_name: String(editingRel.version_name).trim(),
          min_supported_version_code: Math.max(1, Number(editingRel.min_supported_version_code) || 1),
          force_update: Boolean(editingRel.force_update),
          is_active: Boolean(editingRel.is_active),
          release_notes: String(editingRel.release_notes || '').trim(),
        }),
      });
      const json = await res.json();
      if (json.success) {
        toast?.success?.('Release updated.');
        setEditingRel(null);
        fetchReleases();
      } else {
        toast?.error?.(json.error || 'Could not update release.');
      }
    } catch (err) {
      toast?.error?.('Network error: ' + err.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (rel) => {
    const confirmed = await confirm(
      `Delete release v${rel.version_name} (Build ${rel.version_code})? If hosted in server storage, the APK file will also be removed if unused.`,
      'Delete Mobile Release'
    );
    if (!confirmed) return;
    setBusyId(rel.id);
    try {
      const res = await fetch(`${apiBaseUrl}/superadmin/app-releases?id=${rel.id}&delete_file=1`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
      });
      const json = await res.json();
      if (json.success) {
        toast?.success?.('Release deleted.');
        fetchReleases();
      } else {
        toast?.error?.(json.error || 'Could not delete release.');
      }
    } catch (err) {
      toast?.error?.('Network error: ' + err.message);
    } finally {
      setBusyId(null);
    }
  };

  const copyText = async (txt) => {
    try {
      await navigator.clipboard.writeText(txt);
      toast?.success?.('Copied to clipboard.');
    } catch {
      toast?.info?.(txt);
    }
  };

  const rolloutPct = userVersions.total_users > 0
    ? Math.round((userVersions.latest_users / userVersions.total_users) * 100)
    : 0;

  return (
    <div className="space-y-6 pb-12">
      {/* Midnight Obsidian Active Production Release Spotlight */}
      <div className="obsidian-hero-glow rounded-2xl p-6 text-white border border-slate-800/80 shadow-md space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-[10.5px] font-bold uppercase tracking-wider">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <span>{_t('CI/CD Mobile Release Pipeline')}</span>
            </div>
            <h1 className="font-headline text-2xl sm:text-[26px] font-extrabold tracking-tight text-white flex items-center gap-2.5">
              <Smartphone className="h-6 w-6 text-blue-400" />
              {_t('Mobile App Updates & APK Releases')}
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 max-w-2xl">
              {_t('Upload signed Android APK builds directly to your server, monitor fleet version adoption, and push instant banners without Play Store rebuilds.')}
            </p>
          </div>
          <Button
            variant="outline"
            onClick={fetchReleases}
            disabled={loading}
            className="h-9 rounded-xl bg-white/10 hover:bg-white/15 border-white/15 text-white text-xs font-semibold shrink-0"
          >
            <RefreshCw size={14} className={`mr-1.5 ${loading ? 'animate-spin' : ''}`} />
            {_t('Refresh Fleet')}
          </Button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center pt-2 border-t border-white/10">
          <div className="lg:col-span-7 flex items-center gap-4">
            {activeLatest ? (
              <>
                <div className="h-12 w-12 rounded-2xl bg-emerald-500/15 border border-emerald-400/30 text-emerald-400 flex items-center justify-center shrink-0">
                  <CheckCircle2 size={24} />
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-headline text-base font-bold text-white">
                      v{activeLatest.version_name} (Build #{activeLatest.version_code})
                    </span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${activeLatest.force_update ? 'bg-rose-500/20 text-rose-300 border border-rose-400/30' : 'bg-blue-500/20 text-blue-200 border border-blue-400/30'}`}>
                      {activeLatest.force_update ? _t('Force Update') : _t('Optional')}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-white/10 text-slate-200 text-[10.5px] font-mono">
                      {formatBytes(activeLatest.file_size_bytes)}
                    </span>
                  </div>
                  <div className="text-xs text-slate-300 font-mono truncate">
                    Min Build #{activeLatest.min_supported_version_code}
                    {activeLatest.sha256 ? ` · SHA-256 ${activeLatest.sha256.slice(0, 12)}…` : ''}
                  </div>
                </div>
              </>
            ) : (
              <div className="flex items-center gap-2 text-slate-300 text-xs">
                <Sparkles size={18} />
                <span>{_t('No active Android APK published yet. Upload your first signed APK below.')}</span>
              </div>
            )}
          </div>

          <div className="lg:col-span-5 flex flex-wrap items-center justify-start lg:justify-end gap-2.5">
            {userVersions.total_users > 0 && (
              <div className="px-3 py-1.5 rounded-xl bg-white/5 border border-white/10 text-xs mr-1">
                <span className="text-slate-400 mr-1.5">Fleet Adoption:</span>
                <span className="font-bold text-emerald-400 tabular-nums">{rolloutPct}%</span>
              </div>
            )}
            {permanentApkUrl && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => copyText(permanentApkUrl)}
                className="h-9 rounded-xl bg-white/10 hover:bg-white/15 border-white/15 text-white text-xs"
              >
                <Copy size={13} className="mr-1.5" />
                {_t('Copy Fixed Link')}
              </Button>
            )}
            {activeLatest && (
              <a href={activeLatest.apk_url} target="_blank" rel="noreferrer" className="no-underline">
                <Button size="sm" className="h-9 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold">
                  <Download size={14} className="mr-1.5" />
                  {_t('Download APK')}
                </Button>
              </a>
            )}
          </div>
        </div>
      </div>

      {/* Segregated Section Tabs */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-1.5 shadow-xs flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        {[
          { id: 'publish', label: _t('Publish Release'), icon: Upload, badge: null },
          {
            id: 'banners',
            label: _t('In-App Banners'),
            icon: Megaphone,
            badge: notices.filter((n) => n.is_active).length || null,
            badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
          },
          {
            id: 'fleet',
            label: _t('Device Fleet & Versions'),
            icon: Users,
            badge: userVersions.outdated_users > 0
              ? `${userVersions.outdated_users} outdated`
              : (userVersions.total_users ? `${userVersions.total_users} users` : null),
            badgeClass: userVersions.outdated_users > 0
              ? 'bg-rose-50 text-rose-700 border-rose-200'
              : 'bg-emerald-50 text-emerald-700 border-emerald-200',
          },
          {
            id: 'history',
            label: _t('Release History'),
            icon: History,
            badge: releases.length || null,
            badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
          },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleTabChange(tab.id)}
              className={`shrink-0 flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                isActive
                  ? 'bg-[#0A0F1C] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
              }`}
            >
              <Icon size={15} className={isActive ? 'text-blue-400' : 'text-slate-400'} />
              <span>{tab.label}</span>
              {tab.badge !== null && (
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                    isActive ? 'bg-white/15 text-white border-white/20' : tab.badgeClass
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: Publish New Release Form */}
      {activeTab === 'publish' && (
      <Card>
        <CardHeader>
          <CardTitle style={{ fontSize: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Upload size={18} />
            {_t('Publish New Mobile Release')}
          </CardTitle>
          <CardDescription>
            {_t('Bump versionCode in Android builds for every release. Chunked upload automatically splits large APKs into safe 1.5 MB parts for PHP servers.')}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handlePublish} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', display: 'block', marginBottom: 6 }}>
                  {_t('Version Code *')} {form.file_path ? _t('(Auto from APK)') : ''}
                </label>
                <Input
                  type="number"
                  min={1}
                  value={form.version_code}
                  readOnly={Boolean(form.file_path)}
                  onChange={(e) => setForm((p) => ({ ...p, version_code: e.target.value }))}
                  placeholder="11"
                  style={form.file_path ? { opacity: 0.78, cursor: 'not-allowed' } : undefined}
                />
                <span style={{ fontSize: 11, color: 'var(--text-muted)', display: 'block', marginTop: 4 }}>
                  {form.file_path
                    ? _t('Auto-detected from the uploaded APK manifest so updates never loop.')
                    : _t('Upload an APK below to auto-fill Build # & Version automatically.')}
                </span>
              </div>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', display: 'block', marginBottom: 6 }}>
                  {_t('Version Name *')} {form.file_path ? _t('(Auto from APK)') : ''}
                </label>
                <Input
                  value={form.version_name}
                  readOnly={Boolean(form.file_path)}
                  onChange={(e) => setForm((p) => ({ ...p, version_name: e.target.value }))}
                  placeholder="1.0.10"
                  style={form.file_path ? { opacity: 0.78, cursor: 'not-allowed' } : undefined}
                />
              </div>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', display: 'block', marginBottom: 6 }}>
                  {_t('Min Supported Build')}
                </label>
                <Input
                  type="number"
                  min={1}
                  value={form.min_supported_version_code}
                  onChange={(e) => setForm((p) => ({ ...p, min_supported_version_code: e.target.value }))}
                  placeholder="1"
                />
              </div>
              <div style={{ display: 'flex', alignItems: 'flex-end', paddingBottom: 6 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
                  <input
                    type="checkbox"
                    checked={form.force_update}
                    onChange={(e) => setForm((p) => ({ ...p, force_update: e.target.checked }))}
                  />
                  {_t('Force Update (Mandatory)')}
                </label>
              </div>
            </div>

            {/* Source Mode Switch */}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Button
                type="button"
                variant={sourceMode === 'upload' ? 'default' : 'outline'}
                onClick={() => setSourceMode('upload')}
              >
                <Upload size={14} style={{ marginRight: 6 }} />
                {_t('Upload .APK to Server')}
              </Button>
              <Button
                type="button"
                variant={sourceMode === 'url' ? 'default' : 'outline'}
                onClick={() => setSourceMode('url')}
              >
                <Link2 size={14} style={{ marginRight: 6 }} />
                {_t('Paste Server / Cloud URL')}
              </Button>
              {diskApks.length > 0 ? (
                <Button
                  type="button"
                  variant={sourceMode === 'server_file' ? 'default' : 'outline'}
                  onClick={() => setSourceMode('server_file')}
                >
                  <HardDrive size={14} style={{ marginRight: 6 }} />
                  {_t('Select Uploaded Server APK')} ({diskApks.length})
                </Button>
              ) : null}
            </div>

            {sourceMode === 'upload' ? (
              <div style={{ border: '1px dashed var(--border)', borderRadius: 10, padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <FileArchive size={20} />
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
                        {form.file_name || _t('Choose compiled app-release.apk file')}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        {uploadStatus || _t('Uploaded APKs are saved as dhurandhar.apk and the previous build is archived as dhurandhar_{version}.apk.')}
                      </div>
                    </div>
                  </div>
                  <div>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".apk,application/vnd.android.package-archive"
                      onChange={handleApkFileSelected}
                      style={{ display: 'none' }}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      disabled={uploading}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      {uploading ? `${uploadPct}%` : _t('Select APK File')}
                    </Button>
                  </div>
                </div>
                {uploading || uploadPct > 0 ? (
                  <div style={{ width: '100%', height: 8, borderRadius: 99, background: 'var(--bg-hover)', overflow: 'hidden' }}>
                    <div
                      style={{
                        width: `${uploadPct}%`,
                        height: '100%',
                        background: '#3b82f6',
                        transition: 'width 0.2s ease',
                      }}
                    />
                  </div>
                ) : null}
                {form.file_path && activeLatest && Number(form.version_code) <= Number(activeLatest.version_code) ? (
                  <div
                    style={{
                      padding: '8px 10px',
                      borderRadius: 8,
                      background: 'rgba(245, 158, 11, 0.12)',
                      border: '1px solid rgba(245, 158, 11, 0.35)',
                      fontSize: 12,
                      fontWeight: 600,
                      color: '#b45309',
                    }}
                  >
                    {_t(
                      `Warning: This APK is compiled as Build #${form.version_code}, which is not newer than your active Build #${activeLatest.version_code}. Devices already on Build #${activeLatest.version_code} will not be prompted to update until the APK itself is rebuilt with a higher versionCode.`
                    )}
                  </div>
                ) : null}
              </div>
            ) : null}

            {sourceMode === 'server_file' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)' }}>
                  {_t('APK files currently stored on server')}
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 8 }}>
                  {diskApks.map((f) => {
                    const selected = form.file_path === f.file_path;
                    return (
                      <button
                        type="button"
                        key={f.file_name}
                        onClick={() =>
                          setForm((p) => ({
                            ...p,
                            apk_url: f.apk_url,
                            file_path: f.file_path,
                            file_name: f.file_name,
                            file_size_bytes: String(f.file_size_bytes || ''),
                            ...(f.detected_version_code ? { version_code: String(f.detected_version_code) } : {}),
                            ...(f.detected_version_name ? { version_name: String(f.detected_version_name) } : {}),
                          }))
                        }
                        style={{
                          textAlign: 'left',
                          padding: 10,
                          borderRadius: 8,
                          border: `1px solid ${selected ? '#3b82f6' : 'var(--border)'}`,
                          background: selected ? 'rgba(59, 130, 246, 0.08)' : 'transparent',
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{f.file_name}</div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          {f.detected_version_code ? (
                            <span style={{ fontWeight: 600, color: '#2563eb' }}>
                              v{f.detected_version_name || '?'} (#{f.detected_version_code}) •{' '}
                            </span>
                          ) : null}
                          {formatBytes(f.file_size_bytes)} • {f.modified_at}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            <div>
              <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', display: 'block', marginBottom: 6 }}>
                {_t('APK Download URL *')}
              </label>
              <Input
                value={form.apk_url}
                onChange={(e) => setForm((p) => ({ ...p, apk_url: e.target.value, file_path: '' }))}
                placeholder={permanentApkUrl || 'https://workforce.sarsspl.com/api/uploads/releases/dhurandhar.apk'}
              />
            </div>

            <div>
              <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', display: 'block', marginBottom: 6 }}>
                {_t('Release Notes / Changelog')}
              </label>
              <textarea
                rows={3}
                value={form.release_notes}
                onChange={(e) => setForm((p) => ({ ...p, release_notes: e.target.value }))}
                placeholder={_t("What's new in this update? (Shown inside the mobile app prompt)")}
                style={{
                  width: '100%',
                  borderRadius: 8,
                  border: '1px solid var(--border)',
                  background: 'var(--bg-input)',
                  color: 'var(--text-primary)',
                  padding: 10,
                  fontSize: 13,
                  resize: 'vertical',
                }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Button type="submit" disabled={uploading || publishing}>
                {publishing ? _t('Publishing...') : _t('Publish Release')}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
      )}

      {/* TAB 2: Push Instant In-App Header Banner / Notice */}
      {activeTab === 'banners' && (
      <Card>
        <CardHeader>
          <CardTitle style={{ fontSize: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Megaphone size={18} />
            {_t('Push Live Header Banner to Mobile App (Instant Action Flag)')}
          </CardTitle>
          <CardDescription>
            {_t('Push top-of-app banners with clickable actions to mobile devices without making a new APK build (app updates, announcements, or direct navigation).')}
          </CardDescription>
        </CardHeader>
        <CardContent style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <form onSubmit={handlePushNotice} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setNoticeForm({
                    title: activeLatest ? `Update to v${activeLatest.version_name}` : 'New App Update Available',
                    message: 'Please install the latest app release for strict device security & live GPS upgrades.',
                    tone: 'update',
                    action_type: 'app_update',
                    action_label: 'Update Now',
                    action_target: '',
                    target_roles: '',
                    dismissible: true,
                    priority: '20',
                  })
                }
              >
                {_t('Preset: Prompt App Update')}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setNoticeForm({
                    title: 'GPS & Permission Check',
                    message: 'Please open Live Map and keep Allow all the time location enabled during field hours.',
                    tone: 'warning',
                    action_type: 'route',
                    action_label: 'Open GPS',
                    action_target: '/(app)/shared/tracking-map',
                    target_roles: '',
                    dismissible: true,
                    priority: '15',
                  })
                }
              >
                {_t('Preset: Check GPS Status')}
              </Button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', display: 'block', marginBottom: 6 }}>
                  {_t('Banner Title *')}
                </label>
                <Input
                  value={noticeForm.title}
                  onChange={(e) => setNoticeForm((p) => ({ ...p, title: e.target.value }))}
                  placeholder={_t('e.g. App Update Available: v1.0.5')}
                />
              </div>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', display: 'block', marginBottom: 6 }}>
                  {_t('Tone / Style')}
                </label>
                <Select
                  value={noticeForm.tone}
                  onChange={(e) => setNoticeForm((p) => ({ ...p, tone: e.target.value }))}
                >
                  <option value="update">{_t('App Update Highlight')}</option>
                  <option value="info">{_t('Info (Blue)')}</option>
                  <option value="success">{_t('Success (Green)')}</option>
                  <option value="warning">{_t('Warning (Amber)')}</option>
                  <option value="danger">{_t('Urgent Alert (Red)')}</option>
                </Select>
              </div>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', display: 'block', marginBottom: 6 }}>
                  {_t('Action Button')}
                </label>
                <Select
                  value={noticeForm.action_type}
                  onChange={(e) =>
                    setNoticeForm((p) => ({
                      ...p,
                      action_type: e.target.value,
                      action_label:
                        e.target.value === 'app_update'
                          ? 'Update Now'
                          : e.target.value === 'none'
                            ? ''
                            : p.action_label || 'Open',
                    }))
                  }
                >
                  <option value="app_update">{_t('Open App Update Installer')}</option>
                  <option value="route">{_t('Navigate to App Screen')}</option>
                  <option value="url">{_t('Open Web URL')}</option>
                  <option value="none">{_t('No Button (Message Only)')}</option>
                </Select>
              </div>
            </div>

            {noticeForm.action_type !== 'none' ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
                <div>
                  <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', display: 'block', marginBottom: 6 }}>
                    {_t('Action Button Label')}
                  </label>
                  <Input
                    value={noticeForm.action_label}
                    onChange={(e) => setNoticeForm((p) => ({ ...p, action_label: e.target.value }))}
                    placeholder={_t('Update Now')}
                  />
                </div>
                {noticeForm.action_type === 'route' ? (
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', display: 'block', marginBottom: 6 }}>
                      {_t('Target Mobile Screen')}
                    </label>
                    <Input
                      value={noticeForm.action_target}
                      onChange={(e) => setNoticeForm((p) => ({ ...p, action_target: e.target.value }))}
                      placeholder="/(app)/shared/tracking-map"
                    />
                  </div>
                ) : noticeForm.action_type === 'url' ? (
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', display: 'block', marginBottom: 6 }}>
                      {_t('Target URL')}
                    </label>
                    <Input
                      value={noticeForm.action_target}
                      onChange={(e) => setNoticeForm((p) => ({ ...p, action_target: e.target.value }))}
                      placeholder="https://workforce.sarsspl.com/..."
                    />
                  </div>
                ) : null}
              </div>
            ) : null}

            <div>
              <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', display: 'block', marginBottom: 6 }}>
                {_t('Banner Message')}
              </label>
              <Input
                value={noticeForm.message}
                onChange={(e) => setNoticeForm((p) => ({ ...p, message: e.target.value }))}
                placeholder={_t('Short message shown under the app header...')}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13, fontWeight: 600 }}>
                <input
                  type="checkbox"
                  checked={noticeForm.dismissible}
                  onChange={(e) => setNoticeForm((p) => ({ ...p, dismissible: e.target.checked }))}
                />
                {_t('Allow users to dismiss banner')}
              </label>
              <Button type="submit" disabled={pushingNotice}>
                <Send size={14} style={{ marginRight: 6 }} />
                {pushingNotice ? _t('Pushing...') : _t('Push Banner Now')}
              </Button>
            </div>

            {/* Live Mobile Header Mockup Preview */}
            <div className="rounded-xl bg-[#0A0F1C] p-4 border border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span className="font-semibold uppercase tracking-wider text-slate-300">
                  {_t('Live Mobile App Header Preview')}
                </span>
                <span className="font-mono text-[10px]">Android · AppShell Header</span>
              </div>
              <div className="max-w-md rounded-xl bg-slate-900 border border-white/10 p-3 space-y-2">
                <div className="flex items-center justify-between text-[11px] text-slate-300">
                  <span className="font-bold text-white">SAR Workforce</span>
                  <span className="text-[10px] text-slate-400">9:41 AM</span>
                </div>
                <div
                  className={`rounded-lg px-3 py-2.5 flex items-center justify-between gap-2.5 border ${
                    noticeForm.tone === 'warning' || noticeForm.tone === 'danger'
                      ? 'bg-amber-500/15 border-amber-400/35 text-amber-100'
                      : noticeForm.tone === 'success'
                      ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-100'
                      : 'bg-blue-600/25 border-blue-400/40 text-blue-50'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold truncate">
                      {noticeForm.title || _t('New App Update Available')}
                    </div>
                    <div className="text-[11px] opacity-85 truncate">
                      {noticeForm.message || _t('Tap to install the latest release with GPS and security updates.')}
                    </div>
                  </div>
                  {noticeForm.action_type !== 'none' && (
                    <span className="px-2.5 py-1 rounded-md bg-white text-slate-900 text-[10.5px] font-bold shrink-0">
                      {noticeForm.action_label || _t('Update Now')}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </form>

          {notices.length > 0 || noticesLoading ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                {_t('Active & Previous Push Banners')} ({notices.length})
              </div>
              {notices.map((n) => (
                <div
                  key={n.id}
                  style={{
                    border: '1px solid var(--border)',
                    borderRadius: 10,
                    padding: 12,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 10,
                    opacity: n.is_active ? 1 : 0.6,
                  }}
                >
                  <div style={{ flex: 1, minWidth: 220 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: 13.5, color: 'var(--text-primary)' }}>{n.title}</strong>
                      <Badge variant={n.is_active ? 'default' : 'outline'}>
                        {n.is_active ? _t('Live') : _t('Paused')}
                      </Badge>
                      <Badge variant="secondary">{n.tone}</Badge>
                      {n.action_type !== 'none' && (
                        <Badge variant="outline">
                          {n.action_label || n.action_type}
                        </Badge>
                      )}
                    </div>
                    {n.message ? (
                      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3 }}>{n.message}</div>
                    ) : null}
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={noticeBusyId === n.id}
                      onClick={() => handleToggleNotice(n)}
                    >
                      <Power size={13} style={{ marginRight: 4 }} />
                      {n.is_active ? _t('Pause') : _t('Activate')}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={noticeBusyId === n.id}
                      onClick={() => handleDeleteNotice(n)}
                    >
                      <Trash2 size={13} />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </CardContent>
      </Card>
      )}

      {/* TAB 3: Installed App Versions by User */}
      {activeTab === 'fleet' && (
      <Card>
        <CardHeader>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <CardTitle style={{ fontSize: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
                <Users size={18} />
                {_t('User App Versions (Mobile Devices)')}
              </CardTitle>
              <CardDescription>
                {_t('Live version telemetry reported automatically by each mobile user on API requests (no rebuild needed).')}
              </CardDescription>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <Badge variant="outline">
                {_t('Total')}: {userVersions.total_users || 0} {_t('users')} ({userVersions.total_devices || 0} {_t('devices')})
              </Badge>
              <Badge variant="default" className="bg-emerald-600 text-white">
                {_t('Latest')}: {userVersions.latest_users || 0}
              </Badge>
              {userVersions.outdated_users > 0 ? (
                <Badge variant="destructive">
                  {_t('Outdated')}: {userVersions.outdated_users}
                </Badge>
              ) : null}
            </div>
          </div>
        </CardHeader>
        <CardContent style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Version Distribution Pills */}
          {(userVersions.version_summary || []).length > 0 ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                {_t('Versions in use')}:
              </span>
              <button
                type="button"
                onClick={() => setVerBucketFilter('')}
                style={{
                  padding: '4px 10px',
                  borderRadius: 999,
                  fontSize: 11.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                  border: `1px solid ${verBucketFilter === '' ? '#2563eb' : 'var(--border)'}`,
                  background: verBucketFilter === '' ? 'rgba(37, 99, 235, 0.12)' : 'transparent',
                  color: verBucketFilter === '' ? '#2563eb' : 'var(--text-primary)',
                }}
              >
                {_t('All')} ({userVersions.total_users || 0})
              </button>
              {(userVersions.version_summary || []).map((b) => {
                const active = verBucketFilter === b.app_version;
                return (
                  <button
                    key={b.app_version}
                    type="button"
                    onClick={() => setVerBucketFilter(active ? '' : b.app_version)}
                    style={{
                      padding: '4px 10px',
                      borderRadius: 999,
                      fontSize: 11.5,
                      fontWeight: 700,
                      cursor: 'pointer',
                      border: `1px solid ${active ? '#2563eb' : b.is_latest ? 'rgba(16, 185, 129, 0.4)' : 'var(--border)'}`,
                      background: active
                        ? 'rgba(37, 99, 235, 0.12)'
                        : b.is_latest
                          ? 'rgba(16, 185, 129, 0.1)'
                          : 'transparent',
                      color: active ? '#2563eb' : b.is_latest ? '#059669' : 'var(--text-primary)',
                    }}
                  >
                    {b.app_version === 'Unknown' ? _t('Unknown') : `v${b.app_version}`}
                    {b.version_code ? ` (#${b.version_code})` : ''} · {b.user_count}
                  </button>
                );
              })}
            </div>
          ) : null}

          {/* Filters */}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ position: 'relative', flex: '1 1 240px', minWidth: 200 }}>
              <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
              <Input
                value={verSearch}
                onChange={(e) => setVerSearch(e.target.value)}
                placeholder={_t('Search user, email, organization, device, or version...')}
                style={{ paddingLeft: 32 }}
              />
            </div>
            <Select
              value={verStatusFilter}
              onChange={(e) => setVerStatusFilter(e.target.value)}
              className="w-auto min-w-[180px]"
            >
              <option value="all">{_t('All Version Statuses')}</option>
              <option value="outdated">{_t('Outdated Only')}</option>
              <option value="latest">{_t('Latest Only')}</option>
              <option value="unknown">{_t('Unknown / Unrecorded')}</option>
            </Select>
            {tenantVersionOptions.length > 1 ? (
              <Select
                value={verTenantFilter}
                onChange={(e) => setVerTenantFilter(e.target.value)}
                className="w-auto min-w-[180px]"
              >
                <option value="">{_t('All Organizations')}</option>
                {tenantVersionOptions.map((tn) => (
                  <option key={tn} value={tn}>{tn}</option>
                ))}
              </Select>
            ) : null}
          </div>

          {/* User Devices Table */}
          {filteredUserDevices.length === 0 ? (
            <p style={{ fontSize: 13, color: 'var(--text-muted)', padding: '10px 0' }}>
              {loading ? _t('Loading mobile devices...') : _t('No matching mobile devices recorded yet.')}
            </p>
          ) : (
            <div style={{ overflowX: 'auto', border: '1px solid var(--border)', borderRadius: 10 }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5, textAlign: 'left' }}>
                <thead>
                  <tr style={{ background: 'var(--bg-hover)', borderBottom: '1px solid var(--border)', color: 'var(--text-muted)', fontSize: 11, textTransform: 'uppercase' }}>
                    <th style={{ padding: '10px 12px' }}>{_t('User')}</th>
                    <th style={{ padding: '10px 12px' }}>{_t('Organization')}</th>
                    <th style={{ padding: '10px 12px' }}>{_t('Device & OS')}</th>
                    <th style={{ padding: '10px 12px' }}>{_t('Installed Version')}</th>
                    <th style={{ padding: '10px 12px' }}>{_t('Last Active')}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredUserDevices.map((d) => {
                    const isLatest = d.version_status === 'latest';
                    const isOutdated = d.version_status === 'outdated';
                    return (
                      <tr key={`${d.user_id}-${d.device_id}-${d.id}`} style={{ borderBottom: '1px solid var(--border)' }}>
                        <td style={{ padding: '10px 12px' }}>
                          <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{d.full_name}</div>
                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                            {d.email} · {d.role}
                          </div>
                        </td>
                        <td style={{ padding: '10px 12px', color: 'var(--text-primary)', fontWeight: 600 }}>
                          {d.tenant_name || '—'}
                        </td>
                        <td style={{ padding: '10px 12px' }}>
                          <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                            {d.device_label || d.device_name || 'Mobile Device'}
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
                            <span>
                              {[d.os_name, d.os_version].filter(Boolean).join(' ') || 'Mobile'}
                            </span>
                            <Badge variant={d.device_status === 'blocked' ? 'destructive' : 'outline'} className="text-[10px]">
                              {d.device_status_label}
                            </Badge>
                          </div>
                        </td>
                        <td style={{ padding: '10px 12px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <span style={{ fontWeight: 700, fontFamily: 'monospace', color: 'var(--text-primary)' }}>
                              {d.app_version ? `v${d.app_version}` : _t('Unknown')}
                            </span>
                            {d.version_code ? (
                              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>#{d.version_code}</span>
                            ) : null}
                            {isLatest ? (
                              <Badge variant="default" className="bg-emerald-600 text-white text-[10px]">
                                {_t('Latest')}
                              </Badge>
                            ) : isOutdated ? (
                              <Badge variant="destructive" className="text-[10px]">
                                {_t('Outdated')}
                              </Badge>
                            ) : d.app_version ? (
                              <Badge variant="secondary" className="text-[10px]">{_t('Recorded')}</Badge>
                            ) : (
                              <Badge variant="outline" className="text-[10px]">{_t('Pending')}</Badge>
                            )}
                          </div>
                        </td>
                        <td style={{ padding: '10px 12px', fontSize: 11.5, color: 'var(--text-muted)', fontFamily: 'monospace' }}>
                          {d.last_seen_at || d.first_seen_at || '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
      )}

      {/* TAB 4: Release History */}
      {activeTab === 'history' && (
      <Card>
        <CardHeader>
          <CardTitle style={{ fontSize: 16 }}>{_t('Release History')}</CardTitle>
        </CardHeader>
        <CardContent>
          {releases.length === 0 ? (
            <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>
              {loading ? _t('Loading releases...') : _t('No releases published yet.')}
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {releases.map((rel) => (
                <div
                  key={rel.id}
                  style={{
                    border: '1px solid var(--border)',
                    borderRadius: 10,
                    padding: 14,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 12,
                    opacity: rel.is_active ? 1 : 0.65,
                  }}
                >
                  <div style={{ flex: 1, minWidth: 260 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>
                        v{rel.version_name} (Build #{rel.version_code})
                      </span>
                      <Badge variant={rel.is_active ? 'default' : 'outline'}>
                        {rel.is_active ? _t('Active') : _t('Paused')}
                      </Badge>
                      <Badge variant={rel.force_update ? 'destructive' : 'secondary'}>
                        {rel.force_update ? _t('Mandatory') : _t('Optional')}
                      </Badge>
                      <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        {formatBytes(rel.file_size_bytes)} • {_t('Min Build')}: #{rel.min_supported_version_code}
                      </span>
                    </div>
                    {rel.release_notes ? (
                      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>{rel.release_notes}</div>
                    ) : null}
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4, wordBreak: 'break-all' }}>
                      {rel.apk_url} • {rel.created_at}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busyId === rel.id}
                      onClick={() =>
                        setEditingRel(
                          editingRel?.id === rel.id
                            ? null
                            : {
                                id: rel.id,
                                version_code: String(rel.version_code),
                                version_name: rel.version_name,
                                min_supported_version_code: String(rel.min_supported_version_code || 1),
                                force_update: Boolean(rel.force_update),
                                is_active: Boolean(rel.is_active),
                                release_notes: rel.release_notes || '',
                              }
                        )
                      }
                    >
                      <Pencil size={14} style={{ marginRight: 4 }} />
                      {_t('Edit')}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busyId === rel.id}
                      onClick={() => toggleReleaseFlag(rel, 'toggle_force', { force_update: !rel.force_update })}
                    >
                      <ShieldAlert size={14} style={{ marginRight: 4 }} />
                      {rel.force_update ? _t('Make Optional') : _t('Force Update')}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busyId === rel.id}
                      onClick={() => toggleReleaseFlag(rel, 'toggle_active', { is_active: !rel.is_active })}
                    >
                      <Power size={14} style={{ marginRight: 4 }} />
                      {rel.is_active ? _t('Pause') : _t('Activate')}
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => copyText(rel.apk_url)}>
                      <Copy size={14} />
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busyId === rel.id}
                      onClick={() => handleDelete(rel)}
                    >
                      <Trash2 size={14} />
                    </Button>
                  </div>
                  {editingRel?.id === rel.id ? (
                    <div
                      style={{
                        width: '100%',
                        marginTop: 8,
                        paddingTop: 12,
                        borderTop: '1px dashed var(--border)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 10,
                      }}
                    >
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
                        <div>
                          <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', display: 'block', marginBottom: 4 }}>
                            {_t('Version Code (Locked to APK)')}
                          </label>
                          <Input
                            type="number"
                            min={1}
                            value={editingRel.version_code}
                            readOnly
                            style={{ opacity: 0.72, cursor: 'not-allowed' }}
                          />
                        </div>
                        <div>
                          <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', display: 'block', marginBottom: 4 }}>
                            {_t('Version Name')}
                          </label>
                          <Input
                            value={editingRel.version_name}
                            onChange={(e) => setEditingRel((p) => ({ ...p, version_name: e.target.value }))}
                          />
                        </div>
                        <div>
                          <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', display: 'block', marginBottom: 4 }}>
                            {_t('Min Supported Build')}
                          </label>
                          <Input
                            type="number"
                            min={1}
                            value={editingRel.min_supported_version_code}
                            onChange={(e) => setEditingRel((p) => ({ ...p, min_supported_version_code: e.target.value }))}
                          />
                        </div>
                      </div>
                      <div>
                        <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', display: 'block', marginBottom: 4 }}>
                          {_t('Release Notes / Changelog')}
                        </label>
                        <textarea
                          rows={2}
                          value={editingRel.release_notes}
                          onChange={(e) => setEditingRel((p) => ({ ...p, release_notes: e.target.value }))}
                          style={{
                            width: '100%',
                            borderRadius: 8,
                            border: '1px solid var(--border)',
                            background: 'var(--bg-input)',
                            color: 'var(--text-primary)',
                            padding: 8,
                            fontSize: 12,
                          }}
                        />
                      </div>
                      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                        <Button type="button" variant="outline" size="sm" onClick={() => setEditingRel(null)}>
                          {_t('Cancel')}
                        </Button>
                        <Button type="button" size="sm" disabled={busyId === rel.id} onClick={handleSaveEdit}>
                          {_t('Save Changes')}
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
      )}
    </div>
  );
}
