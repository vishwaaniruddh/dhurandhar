import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  Switch,
  TouchableOpacity,
  Image,
  Platform,
  AppState,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useRouter, useLocalSearchParams } from 'expo-router';
import {
  User,
  Key,
  ShieldCheck,
  ShieldAlert,
  Activity,
  Monitor,
  Moon,
  Save,
  Lock,
  LogOut,
  RefreshCw,
  Globe,
  Clock,
  Image as ImageIcon,
  MapPin,
  Download,
  Bell,
  Camera,
  Mic,
  Navigation,
  CheckCircle2,
  Settings as SettingsCogIcon,
} from 'lucide-react-native';
import { apiFetch, getDefaultApiBaseUrl } from '../../../src/api/client';
import { useAuth } from '../../../src/context/AuthContext';
import { useTheme } from '../../../src/context/ThemeContext';
import { useI18n } from '../../../src/i18n/I18nContext';
import { useLocationTracking } from '../../../src/context/LocationTrackingContext';
import { useAppUpdate } from '../../../src/context/AppUpdateContext';
import { getStorageItem, setStorageItem } from '../../../src/utils/storage';
import {
  AppPermissionItem,
  PermissionKey,
  inspectAllAppPermissions,
  requestSingleAppPermission,
} from '../../../src/utils/appPermissions';
import { Card, Button, Badge, FieldInput } from '../../../src/components/ui/Primitives';
import { LanguageSwitcher } from '../../../src/components/ui/LanguageSwitcher';
import { confirmAction, notify } from '../../../src/utils/feedback';

type SettingsTab = 'profile' | 'permissions' | 'security' | 'activity' | 'branding';

export default function SettingsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ tab?: string }>();
  const { user, fetchUser } = useAuth();
  const { colors, mode, setMode } = useTheme();
  const { t: tr } = useI18n();
  const {
    servicesEnabled,
    fgPermission,
    fgCanAskAgain,
    bgPermission,
    bgCanAskAgain,
    isExpoGo,
    withinWorkingHours,
    workingHoursReason,
    config: locConfig,
    lastSyncAt,
    offlineQueueCount,
    capturing,
    syncing,
    refreshStatus: refreshLocationStatus,
    enableGps,
    requestForeground,
    requestBackground,
    openOsSettings,
    captureNow,
    syncNow,
    updateServerConfig,
  } = useLocationTracking();
  const {
    installedVersionCode,
    installedVersionName,
    canSelfUpdate,
    latestRelease,
    updateAvailable,
    checking: checkingUpdate,
    lastCheckedAt,
    checkForUpdates,
    openUpdateModal,
  } = useAppUpdate();

  const role = user?.role || '';
  const isSuperadmin = role === 'Superadmin';
  const isAdmin = ['Admin', 'Manager', 'Superadmin'].includes(role);

  const initialTabParam = String(params.tab || '').toLowerCase();
  const [activeTab, setActiveTab] = useState<SettingsTab>(() =>
    (['profile', 'permissions', 'security', 'activity', 'branding'].includes(initialTabParam)
      ? (initialTabParam as SettingsTab)
      : 'profile')
  );

  // Permissions Tab State
  const [permItems, setPermItems] = useState<AppPermissionItem[]>([]);
  const [permLoading, setPermLoading] = useState(false);
  const [requestingPermKey, setRequestingPermKey] = useState<PermissionKey | 'all' | null>(null);
  const [savingGpsPolicy, setSavingGpsPolicy] = useState(false);
  const [gpsMandatoryDraft, setGpsMandatoryDraft] = useState(locConfig.gps_mandatory !== 0);
  const [requireBgDraft, setRequireBgDraft] = useState(locConfig.require_background === 1);
  const [workingHoursOnlyDraft, setWorkingHoursOnlyDraft] = useState(locConfig.working_hours_only !== 0);
  const [whStartDraft, setWhStartDraft] = useState(locConfig.working_hours_start || '09:30');
  const [whEndDraft, setWhEndDraft] = useState(locConfig.working_hours_end || '18:30');
  const [whDaysDraft, setWhDaysDraft] = useState(locConfig.working_days || 'Mon,Tue,Wed,Thu,Fri,Sat');

  // 1. Profile State
  const [profile, setProfile] = useState({
    first_name: user?.first_name || '',
    last_name: user?.last_name || '',
    email: user?.email || '',
    contact: user?.contact || '',
    gender: user?.gender || 'Other',
    address: user?.address || '',
  });
  const [savingProfile, setSavingProfile] = useState(false);

  // 2. Password & Security Policies State
  const [pwForm, setPwForm] = useState({
    current_password: '',
    new_password: '',
    confirm_password: '',
  });
  const [savingPw, setSavingPw] = useState(false);

  const [enforce2fa, setEnforce2fa] = useState(false);
  const [newDeviceAlert, setNewDeviceAlert] = useState(true);
  const [singleSession, setSingleSession] = useState(true);
  const [maxFailedAttempts, setMaxFailedAttempts] = useState('5');
  const [lockoutMins, setLockoutMins] = useState('15');
  const [savingSec, setSavingSec] = useState(false);

  // 3. Login Activity State
  const [activities, setActivities] = useState<any[]>([]);
  const [currentSession, setCurrentSession] = useState<any>(null);
  const [totalActive, setTotalActive] = useState(1);
  const [loadingActivity, setLoadingActivity] = useState(false);

  // 4. Site Branding State
  const [branding, setBranding] = useState({
    software_name: '',
    title: '',
    description: '',
  });
  const [logoPreview, setLogoPreview] = useState<string>('');
  const [pickedAsset, setPickedAsset] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [savingBranding, setSavingBranding] = useState(false);

  useEffect(() => {
    if (user) {
      setProfile({
        first_name: user.first_name || '',
        last_name: user.last_name || '',
        email: user.email || '',
        contact: user.contact || '',
        gender: user.gender || 'Other',
        address: user.address || '',
      });
    }
  }, [user]);

  useEffect(() => {
    if (isAdmin) {
      apiFetch('/security-policies')
        .then((res) => {
          if (res.success && res.data) {
            setEnforce2fa(Boolean(res.data.enforce_2fa));
            setNewDeviceAlert(Boolean(res.data.new_device_alert));
            setSingleSession(Boolean(res.data.single_session_only));
            setMaxFailedAttempts(String(res.data.max_failed_attempts ?? 5));
            setLockoutMins(String(res.data.lockout_duration_mins ?? 15));
          }
        })
        .catch(() => {});
    }
  }, [isAdmin]);

  const loadActivities = useCallback(async () => {
    setLoadingActivity(true);
    try {
      const sid = (await getStorageItem('crm_session_id')) || '';
      const res = await apiFetch(`/login-activity?session_id=${encodeURIComponent(sid)}`);
      if (res.success) {
        setActivities(Array.isArray(res.activities) ? res.activities : []);
        setCurrentSession(res.current_session || null);
        setTotalActive(Number(res.total_active ?? 1));
        if (res.current_session_id && !sid) {
          await setStorageItem('crm_session_id', String(res.current_session_id));
        }
      }
    } catch {
      // ignore
    } finally {
      setLoadingActivity(false);
    }
  }, []);

  const loadBranding = useCallback(async () => {
    try {
      const type = isSuperadmin ? 'superadmin' : 'tenant';
      const res = await apiFetch(`/settings?type=${type}`);
      if (res.success && res.data) {
        setBranding({
          software_name: res.data.software_name || '',
          title: res.data.title || '',
          description: res.data.description || '',
        });
        if (res.data.logo_url) {
          const cleanPath = String(res.data.logo_url).replace(/^\/?api\//, '');
          setLogoPreview(`${getDefaultApiBaseUrl()}/${cleanPath}`);
        }
      }
    } catch {
      // ignore
    }
  }, [isSuperadmin]);

  useEffect(() => {
    if (activeTab === 'activity') loadActivities();
    if (activeTab === 'branding' && isAdmin) loadBranding();
  }, [activeTab, isAdmin, loadActivities, loadBranding]);

  useEffect(() => {
    const tParam = String(params.tab || '').toLowerCase();
    if (['profile', 'permissions', 'security', 'activity', 'branding'].includes(tParam)) {
      setActiveTab(tParam as SettingsTab);
    }
  }, [params.tab]);

  useEffect(() => {
    setGpsMandatoryDraft(locConfig.gps_mandatory !== 0);
    setRequireBgDraft(locConfig.require_background === 1);
    setWorkingHoursOnlyDraft(locConfig.working_hours_only !== 0);
    setWhStartDraft(locConfig.working_hours_start || '09:30');
    setWhEndDraft(locConfig.working_hours_end || '18:30');
    setWhDaysDraft(locConfig.working_days || 'Mon,Tue,Wed,Thu,Fri,Sat');
  }, [
    locConfig.gps_mandatory,
    locConfig.require_background,
    locConfig.working_hours_only,
    locConfig.working_hours_start,
    locConfig.working_hours_end,
    locConfig.working_days,
  ]);

  const loadPermissions = useCallback(async () => {
    setPermLoading(true);
    try {
      const items = await inspectAllAppPermissions({
        servicesEnabled,
        fgPermission,
        fgCanAskAgain,
        bgPermission,
        bgCanAskAgain,
        requireBackground: locConfig.require_background === 1,
        gpsMandatory: locConfig.gps_mandatory !== 0,
        isExpoGo,
      });
      setPermItems(items);
    } finally {
      setPermLoading(false);
    }
  }, [
    servicesEnabled,
    fgPermission,
    fgCanAskAgain,
    bgPermission,
    bgCanAskAgain,
    locConfig.require_background,
    locConfig.gps_mandatory,
    isExpoGo,
  ]);

  useEffect(() => {
    void loadPermissions();
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') {
        void refreshLocationStatus().then(() => loadPermissions());
      }
    });
    return () => sub.remove();
  }, [loadPermissions, refreshLocationStatus]);

  const handleRequestPermission = async (key: PermissionKey) => {
    setRequestingPermKey(key);
    try {
      await requestSingleAppPermission(key, {
        enableGps,
        requestForeground,
        requestBackground,
      });
      await refreshLocationStatus();
      await loadPermissions();
    } finally {
      setRequestingPermKey(null);
    }
  };

  const handleEnableAllPending = async () => {
    const pending = permItems.filter((p) => !p.granted);
    if (pending.length === 0) return;
    setRequestingPermKey('all');
    try {
      for (const item of pending) {
        await requestSingleAppPermission(item.key, {
          enableGps,
          requestForeground,
          requestBackground,
        });
      }
      await refreshLocationStatus();
      await loadPermissions();
    } finally {
      setRequestingPermKey(null);
    }
  };

  const handleSaveGpsEnforcementPolicy = async () => {
    setSavingGpsPolicy(true);
    try {
      const ok = await updateServerConfig({
        gps_mandatory: gpsMandatoryDraft ? 1 : 0,
        require_background: requireBgDraft ? 1 : 0,
        working_hours_only: workingHoursOnlyDraft ? 1 : 0,
        working_hours_start: /^\d{2}:\d{2}$/.test(whStartDraft.trim()) ? whStartDraft.trim() : '09:30',
        working_hours_end: /^\d{2}:\d{2}$/.test(whEndDraft.trim()) ? whEndDraft.trim() : '18:30',
        working_days: whDaysDraft || 'Mon,Tue,Wed,Thu,Fri,Sat',
      });
      if (ok) {
        notify(tr('Saved'), tr('GPS mandatory policy updated for your organization.'));
        await refreshLocationStatus();
        await loadPermissions();
      } else {
        notify(tr('Error'), tr('Could not update GPS mandatory policy.'));
      }
    } finally {
      setSavingGpsPolicy(false);
    }
  };

  const handleSaveProfile = async () => {
    if (!profile.first_name.trim() || !profile.last_name.trim() || !profile.email.trim()) {
      notify(tr("Validation"), tr("First Name, Last Name, and Email are required."));
      return;
    }
    setSavingProfile(true);
    try {
      const res = await apiFetch('/users', {
        method: 'PUT',
        body: JSON.stringify({
          id: user?.id,
          ...profile,
        }),
      });
      if (res.success) {
        notify(tr("Saved"), tr("Profile details updated successfully."));
        await fetchUser();
      } else {
        notify(tr("Error"), res.error || 'Failed to update profile.');
      }
    } catch {
      notify(tr("Error"), tr("Network error saving profile."));
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSavePassword = async () => {
    if (pwForm.new_password !== pwForm.confirm_password) {
      notify(tr("Validation"), tr("New password and confirm password do not match."));
      return;
    }
    if (pwForm.new_password.length < 6) {
      notify(tr("Validation"), tr("Password must be at least 6 characters."));
      return;
    }
    setSavingPw(true);
    try {
      const res = await apiFetch('/change-password', {
        method: 'POST',
        body: JSON.stringify({
          user_id: user?.id,
          current_password: pwForm.current_password,
          new_password: pwForm.new_password,
        }),
      });
      if (res.success) {
        notify(tr("Updated"), tr("Password changed successfully."));
        setPwForm({ current_password: '', new_password: '', confirm_password: '' });
      } else {
        notify(tr("Error"), res.error || 'Failed to update password.');
      }
    } catch {
      notify(tr("Error"), tr("Network error updating password."));
    } finally {
      setSavingPw(false);
    }
  };

  const handleSaveSecurity = async () => {
    setSavingSec(true);
    try {
      const res = await apiFetch('/security-policies', {
        method: 'POST',
        body: JSON.stringify({
          enforce_2fa: enforce2fa,
          new_device_alert: newDeviceAlert,
          single_session_only: singleSession,
          max_failed_attempts: Math.min(15, Math.max(3, parseInt(maxFailedAttempts, 10) || 5)),
          lockout_duration_mins: Math.min(120, Math.max(5, parseInt(lockoutMins, 10) || 15)),
        }),
      });
      if (res.success) {
        notify(tr("Saved"), res.message || 'Login security policies saved.');
      } else {
        notify(tr("Error"), res.error || 'Could not update policies.');
      }
    } catch {
      notify(tr("Error"), tr("Network error."));
    } finally {
      setSavingSec(false);
    }
  };

  const handleRevokeSession = async (act: any) => {
    if (act.is_current) {
      notify(tr("Active Session"), tr("Use Log Out in the menu to end your current session."));
      return;
    }
    const ok = await confirmAction(tr("Revoke Session"), `Sign out ${act.browser} on ${act.os}?`, 'Sign Out', true);
    if (!ok) return;
    try {
      const res = await apiFetch('/login-activity', {
        method: 'POST',
        body: JSON.stringify({
          action: 'revoke',
          activity_id: act.id,
          session_id: act.session_id,
        }),
      });
      if (res.success) {
        notify(tr("Signed Out"), res.message || 'Device session signed out.');
        loadActivities();
      } else {
        notify(tr("Error"), res.error || 'Failed to revoke session.');
      }
    } catch {
      notify(tr("Error"), tr("Network error."));
    }
  };

  const handleRevokeAllOthers = async () => {
    const ok = await confirmAction(
      tr("Log Out Other Sessions"),
      tr("Immediately revoke all active logins except this device?"),
      'Revoke Others',
      true
    );
    if (!ok) return;
    try {
      const sid = (await getStorageItem('crm_session_id')) || '';
      const res = await apiFetch('/login-activity', {
        method: 'POST',
        body: JSON.stringify({ action: 'revoke_all_others', current_session_id: sid }),
      });
      if (res.success) {
        notify(tr("Signed Out"), res.message || 'All other sessions signed out.');
        loadActivities();
      } else {
        notify(tr("Error"), res.error || 'Failed to sign out other sessions.');
      }
    } catch {
      notify(tr("Error"), tr("Network error."));
    }
  };

  const handlePickLogo = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        notify(tr("Permission Required"), tr("Allow photo library access to choose a logo."));
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        quality: 0.85,
      });
      if (!result.canceled && result.assets?.[0]) {
        setPickedAsset(result.assets[0]);
        setLogoPreview(result.assets[0].uri);
      }
    } catch {
      notify(tr("Error"), tr("Could not open image picker."));
    }
  };

  const handleSaveBranding = async () => {
    setSavingBranding(true);
    try {
      const type = isSuperadmin ? 'superadmin' : 'tenant';
      const fd = new FormData();
      fd.append('type', type);
      fd.append('software_name', branding.software_name);
      fd.append('title', branding.title);
      fd.append('description', branding.description);

      if (pickedAsset) {
        const filename = pickedAsset.fileName || `logo_${Date.now()}.png`;
        if (Platform.OS === 'web' && (pickedAsset as any).file) {
          fd.append('logo', (pickedAsset as any).file);
        } else if (Platform.OS === 'web') {
          const blob = await fetch(pickedAsset.uri).then((r) => r.blob());
          fd.append('logo', blob, filename);
        } else {
          fd.append('logo', {
            uri: pickedAsset.uri,
            name: filename,
            type: pickedAsset.mimeType || 'image/png',
          } as any);
        }
      }

      const res = await apiFetch('/settings', {
        method: 'POST',
        body: fd,
        skipJsonContentType: true,
      });
      if (res.success) {
        notify(tr("Saved"), res.message || 'Branding settings updated.');
        setPickedAsset(null);
      } else {
        notify(tr("Error"), res.error || 'Failed to save branding.');
      }
    } catch {
      notify(tr("Error"), tr("Network error saving branding."));
    } finally {
      setSavingBranding(false);
    }
  };

  const pendingPermList = permItems.filter((p) => !p.granted);
  const grantedPermList = permItems.filter((p) => p.granted);

  const tabs: { key: SettingsTab; label: string; icon: any }[] = [
    { key: 'profile', label: 'Profile', icon: User },
    {
      key: 'permissions',
      label: pendingPermList.length > 0 ? `Permissions (${pendingPermList.length})` : 'Permissions',
      icon: pendingPermList.length > 0 ? ShieldAlert : ShieldCheck,
    },
    { key: 'security', label: 'Security & 2FA', icon: Key },
    { key: 'activity', label: 'Activity', icon: Activity },
  ];
  if (isAdmin) {
    tabs.push({ key: 'branding', label: 'Branding', icon: Monitor });
  }

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 28 }}
    >
      {/* Account Context Pill */}
      <Card style={{ gap: 6 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ fontSize: 16, fontWeight: '700', color: colors.text }}>
            {user?.first_name} {user?.last_name}
          </Text>
          <Badge label={role || 'User'} tone="info" />
        </View>
        <Text style={{ fontSize: 12, color: colors.textMuted }}>{user?.email}</Text>
        <Text style={{ fontSize: 11, color: colors.textSubtle }}>
          {tr('Workspace')}: {user?.tenant_name || tr('System / Superadmin')}
        </Text>
      </Card>

      {/* Settings Tabs */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {tabs.map((t) => {
          const IconComp = t.icon;
          const active = activeTab === t.key;
          return (
            <Button
              key={t.key}
              title={t.label}
              variant={active ? 'primary' : 'outline'}
              style={{ height: 36, paddingHorizontal: 12 }}
              icon={<IconComp size={14} color={active ? colors.primaryText : colors.text} />}
              onPress={() => setActiveTab(t.key)}
            />
          );
        })}
      </ScrollView>

      {/* TAB 1: PROFILE & APPEARANCE */}
      {activeTab === 'profile' ? (
        <View style={{ gap: 14 }}>
          <Card style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Moon size={16} color={colors.text} />
              <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>{tr('Appearance')}</Text>
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {(['system', 'light', 'dark'] as const).map((m) => (
                <Button
                  key={m}
                  title={m === 'system' ? 'System' : m === 'light' ? 'Light' : 'Dark'}
                  variant={mode === m ? 'primary' : 'outline'}
                  onPress={() => setMode(m)}
                  style={{ flex: 1, height: 36 }}
                />
              ))}
            </View>
          </Card>

          <Card style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Globe size={16} color={colors.accent} />
              <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>{tr('Language & Region')}</Text>
            </View>
            <LanguageSwitcher variant="card" />
          </Card>

          <Card style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <MapPin size={16} color={colors.success} />
                <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>{tr('GPS Location Tracking')}</Text>
              </View>
              <Badge label={servicesEnabled && fgPermission === 'granted' ? 'Active' : 'Action Required'} tone={servicesEnabled && fgPermission === 'granted' ? 'success' : 'danger'} />
            </View>
            <Text style={{ fontSize: 12, color: colors.textMuted }}>
              {tr('Interval')}: {locConfig.tracking_interval_seconds >= 60 ? `${Math.round(locConfig.tracking_interval_seconds / 60)} min` : `${locConfig.tracking_interval_seconds} sec`} • {tr('Background')}: {bgPermission === 'granted' ? tr('Always') : tr(bgPermission)}
            </Text>
            {lastSyncAt ? (
              <Text style={{ fontSize: 11, color: colors.textSubtle }}>{tr('Last Synced')}: {lastSyncAt}</Text>
            ) : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <Text style={{ fontSize: 11.5, color: offlineQueueCount > 0 ? colors.warning : colors.textSubtle, fontWeight: '600', flex: 1 }}>
                {offlineQueueCount > 0
                  ? `${tr('App DB Queue')}: ${offlineQueueCount} ${tr('pending offline fixes')}`
                  : tr('App DB Queue: All synced')}
              </Text>
              {offlineQueueCount > 0 ? (
                <Button title={tr('Sync Pending')} variant="outline" loading={syncing} style={{ height: 30, paddingHorizontal: 10 }} onPress={syncNow} />
              ) : null}
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button title="Capture Now" variant="outline" loading={capturing} style={{ flex: 1, height: 36 }} onPress={() => captureNow('manual')} />
              <Button title="Open Live Map" style={{ flex: 1, height: 36 }} onPress={() => router.push('/(app)/shared/tracking-map' as any)} />
            </View>
          </Card>

          <Card style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Download size={16} color={colors.accent} />
                <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>{tr('App Version & Updates')}</Text>
              </View>
              <Badge
                label={updateAvailable && latestRelease ? `Update v${latestRelease.version_name}` : `v${installedVersionName}`}
                tone={updateAvailable ? 'warning' : 'success'}
              />
            </View>
            <Text style={{ fontSize: 12, color: colors.textMuted }}>
              {tr('Installed Build')}: v{installedVersionName} (#{installedVersionCode})
              {lastCheckedAt ? ` • ${tr('Checked')}: ${lastCheckedAt}` : ''}
            </Text>
            <Button
              title={updateAvailable && canSelfUpdate ? tr('Install Available Update') : tr('Check for Updates')}
              variant={updateAvailable && canSelfUpdate ? 'primary' : 'outline'}
              loading={checkingUpdate}
              style={{ height: 36 }}
              onPress={openUpdateModal}
            />
          </Card>

          <Card style={{ gap: 12 }}>
            <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>{tr('Profile Information')}</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <FieldInput
                  label={tr("First Name *")}
                  value={profile.first_name}
                  onChangeText={(v) => setProfile((p) => ({ ...p, first_name: v }))}
                />
              </View>
              <View style={{ flex: 1 }}>
                <FieldInput
                  label={tr("Last Name *")}
                  value={profile.last_name}
                  onChangeText={(v) => setProfile((p) => ({ ...p, last_name: v }))}
                />
              </View>
            </View>
            <FieldInput
              label={tr("Email Address *")}
              value={profile.email}
              onChangeText={(v) => setProfile((p) => ({ ...p, email: v }))}
              autoCapitalize="none"
              keyboardType="email-address"
            />
            <FieldInput
              label={tr("Contact Number")}
              value={profile.contact}
              onChangeText={(v) => setProfile((p) => ({ ...p, contact: v }))}
              keyboardType="phone-pad"
            />
            <Text style={{ fontSize: 12, fontWeight: '600', color: colors.textMuted }}>{tr("Gender")}</Text>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {['Male', 'Female', 'Other'].map((g) => (
                <Button
                  key={g}
                  title={g}
                  variant={profile.gender === g ? 'primary' : 'outline'}
                  style={{ flex: 1, height: 34 }}
                  onPress={() => setProfile((p) => ({ ...p, gender: g }))}
                />
              ))}
            </View>
            <FieldInput
              label={tr("Address")}
              value={profile.address}
              onChangeText={(v) => setProfile((p) => ({ ...p, address: v }))}
              multiline
            />
            <Button
              title={tr("Save Profile")}
              onPress={handleSaveProfile}
              loading={savingProfile}
              icon={<Save size={15} color={colors.primaryText} />}
            />
          </Card>
        </View>
      ) : null}

      {/* TAB 2: DEVICE PERMISSIONS */}
      {activeTab === 'permissions' ? (
        <View style={{ gap: 14 }}>
          <Card
            style={{
              gap: 10,
              backgroundColor: pendingPermList.length > 0 ? colors.warningBg : colors.successBg,
              borderColor: pendingPermList.length > 0 ? colors.warningBorder : colors.successBorder,
            }}
          >
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                {pendingPermList.length > 0 ? (
                  <ShieldAlert size={20} color={colors.warning} />
                ) : (
                  <CheckCircle2 size={20} color={colors.success} />
                )}
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>
                    {pendingPermList.length > 0
                      ? `${pendingPermList.length} ${tr('Pending Permission(s)')}`
                      : tr('All Permissions Enabled')}
                  </Text>
                  <Text style={{ fontSize: 11.5, color: colors.textMuted, marginTop: 2 }}>
                    {!withinWorkingHours
                      ? `${tr('GPS Paused')} (${
                          workingHoursReason === 'on_leave'
                            ? tr('On Leave')
                            : workingHoursReason === 'holiday'
                              ? tr('Holiday')
                              : workingHoursReason === 'clocked_out'
                                ? tr('Clocked Out')
                                : `${locConfig.working_hours_start || '09:30'}–${locConfig.working_hours_end || '18:30'}`
                        })`
                      : locConfig.gps_mandatory !== 0
                        ? tr('Admin Policy: GPS is mandatory to use this app.')
                        : tr('Admin Policy: GPS is optional for app access.')}
                  </Text>
                </View>
              </View>
              <Button
                title={tr('Refresh')}
                variant="outline"
                loading={permLoading}
                style={{ height: 32, paddingHorizontal: 10 }}
                icon={<RefreshCw size={12} color={colors.text} />}
                onPress={() => void refreshLocationStatus().then(() => loadPermissions())}
              />
            </View>

            {pendingPermList.length > 0 ? (
              <Button
                title={tr(`Enable All Pending (${pendingPermList.length})`)}
                loading={requestingPermKey === 'all'}
                icon={<ShieldCheck size={15} color={colors.primaryText} />}
                onPress={handleEnableAllPending}
              />
            ) : null}
          </Card>

          {pendingPermList.length > 0 ? (
            <View style={{ gap: 10 }}>
              <Text style={{ fontSize: 11.5, fontWeight: '800', letterSpacing: 0.7, color: colors.danger, textTransform: 'uppercase' }}>
                {tr('Pending Action Required')} ({pendingPermList.length})
              </Text>
              {pendingPermList.map((perm) => {
                const IconComp =
                  perm.key === 'gps_services' || perm.key === 'location_fg' || perm.key === 'location_bg'
                    ? MapPin
                    : perm.key === 'notifications'
                      ? Bell
                      : perm.key === 'camera'
                        ? Camera
                        : perm.key === 'microphone'
                          ? Mic
                          : ImageIcon;
                return (
                  <Card
                    key={perm.key}
                    accentColor={perm.mandatory ? colors.danger : colors.warning}
                    style={{ gap: 10, paddingLeft: 14 }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10, flex: 1 }}>
                        <View
                          style={{
                            width: 34,
                            height: 34,
                            borderRadius: 10,
                            backgroundColor: perm.mandatory ? colors.dangerBg : colors.warningBg,
                            alignItems: 'center',
                            justifyContent: 'center',
                            marginTop: 2,
                          }}
                        >
                          <IconComp size={16} color={perm.mandatory ? colors.danger : colors.warning} />
                        </View>
                        <View style={{ flex: 1, gap: 3 }}>
                          <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.text }}>
                            {tr(perm.title)}
                          </Text>
                          <Text style={{ fontSize: 11.5, color: colors.textMuted, lineHeight: 16 }}>
                            {tr(perm.description)}
                          </Text>
                        </View>
                      </View>
                      <Badge
                        label={perm.mandatory ? tr('Mandatory') : tr(perm.statusLabel)}
                        tone={perm.mandatory ? 'danger' : 'warning'}
                      />
                    </View>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <Button
                        title={
                          perm.key === 'gps_services'
                            ? tr('Turn On GPS')
                            : perm.canAskAgain
                              ? tr('Allow Permission')
                              : tr('Open OS Settings')
                        }
                        loading={requestingPermKey === perm.key}
                        style={{ flex: 1, height: 36 }}
                        icon={<Navigation size={13} color={colors.primaryText} />}
                        onPress={() => void handleRequestPermission(perm.key)}
                      />
                      <Button
                        title={tr('App Settings')}
                        variant="outline"
                        style={{ height: 36, paddingHorizontal: 12 }}
                        icon={<SettingsCogIcon size={13} color={colors.text} />}
                        onPress={openOsSettings}
                      />
                    </View>
                  </Card>
                );
              })}
            </View>
          ) : null}

          {grantedPermList.length > 0 ? (
            <View style={{ gap: 10 }}>
              <Text style={{ fontSize: 11.5, fontWeight: '800', letterSpacing: 0.7, color: colors.textSubtle, textTransform: 'uppercase' }}>
                {tr('Enabled Permissions')} ({grantedPermList.length})
              </Text>
              <Card style={{ gap: 10 }}>
                {grantedPermList.map((perm, idx) => (
                  <View
                    key={perm.key}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      paddingTop: idx === 0 ? 0 : 10,
                      borderTopWidth: idx === 0 ? 0 : 1,
                      borderTopColor: colors.borderSubtle,
                    }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                      <CheckCircle2 size={17} color={colors.success} />
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{tr(perm.title)}</Text>
                        <Text style={{ fontSize: 11, color: colors.textMuted }} numberOfLines={2}>
                          {tr(perm.description)}
                        </Text>
                      </View>
                    </View>
                    <Badge label={tr(perm.statusLabel)} tone="success" />
                  </View>
                ))}
              </Card>
            </View>
          ) : null}

          {isAdmin ? (
            <Card style={{ gap: 12 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <MapPin size={17} color={colors.accent} />
                <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>
                  {tr('Admin GPS Policy Control')}
                </Text>
              </View>
              <Text style={{ fontSize: 11.5, color: colors.textMuted, lineHeight: 17 }}>
                {tr('Configure whether GPS & Location permissions are strictly mandatory for all mobile users in your organization.')}
              </Text>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                    {tr('Make GPS Mandatory to Use App')}
                  </Text>
                  <Text style={{ fontSize: 11, color: colors.textMuted }}>
                    {tr('Blocks app access immediately if GPS is turned off.')}
                  </Text>
                </View>
                <Switch value={gpsMandatoryDraft} onValueChange={setGpsMandatoryDraft} />
              </View>
              {gpsMandatoryDraft ? (
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>
                      {tr('Require Background ("Allow all the time")')}
                    </Text>
                    <Text style={{ fontSize: 11, color: colors.textMuted }}>
                      {tr('Require Always location access on installed APK/IPA builds.')}
                    </Text>
                  </View>
                  <Switch value={requireBgDraft} onValueChange={setRequireBgDraft} />
                </View>
              ) : null}
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                    {tr('Track Location Only During Working Hours')}
                  </Text>
                  <Text style={{ fontSize: 11, color: colors.textMuted }}>
                    {tr('Stops GPS capture & unlocks app outside shift hours, after clock-out, and on Leave/Holidays.')}
                  </Text>
                </View>
                <Switch value={workingHoursOnlyDraft} onValueChange={setWorkingHoursOnlyDraft} />
              </View>
              {workingHoursOnlyDraft ? (
                <View style={{ gap: 8 }}>
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <View style={{ flex: 1 }}>
                      <FieldInput
                        label={tr('Shift Start')}
                        value={whStartDraft}
                        onChangeText={setWhStartDraft}
                        placeholder="09:30"
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <FieldInput
                        label={tr('Shift End')}
                        value={whEndDraft}
                        onChangeText={setWhEndDraft}
                        placeholder="18:30"
                      />
                    </View>
                  </View>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => {
                      const list = whDaysDraft.split(',').map((s) => s.trim()).filter(Boolean);
                      const active = list.includes(d);
                      return (
                        <TouchableOpacity
                          key={d}
                          onPress={() => {
                            const next = active ? list.filter((x) => x !== d) : [...list, d];
                            setWhDaysDraft(next.length ? next.join(',') : d);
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
              <Button
                title={tr('Save GPS Requirement Policy')}
                loading={savingGpsPolicy}
                icon={<Save size={14} color={colors.primaryText} />}
                onPress={handleSaveGpsEnforcementPolicy}
              />
            </Card>
          ) : null}

          <Button
            title={tr('Open Phone App Settings')}
            variant="outline"
            icon={<SettingsCogIcon size={15} color={colors.text} />}
            onPress={openOsSettings}
          />
        </View>
      ) : null}

      {/* TAB 3: PASSWORD & SECURITY POLICIES */}
      {activeTab === 'security' ? (
        <View style={{ gap: 14 }}>
          <Card style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Lock size={16} color={colors.accent} />
              <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>{tr("Change Password")}</Text>
            </View>
            <FieldInput
              label={tr("Current Password *")}
              value={pwForm.current_password}
              onChangeText={(v) => setPwForm((p) => ({ ...p, current_password: v }))}
              secureTextEntry
            />
            <FieldInput
              label={tr("New Password *")}
              value={pwForm.new_password}
              onChangeText={(v) => setPwForm((p) => ({ ...p, new_password: v }))}
              placeholder={tr("At least 6 characters")}
              secureTextEntry
            />
            <FieldInput
              label={tr("Confirm New Password *")}
              value={pwForm.confirm_password}
              onChangeText={(v) => setPwForm((p) => ({ ...p, confirm_password: v }))}
              secureTextEntry
            />
            <Button
              title={tr("Update Password")}
              onPress={handleSavePassword}
              loading={savingPw}
              icon={<Lock size={14} color={colors.primaryText} />}
            />
          </Card>

          {isAdmin ? (
            <Card style={{ gap: 14 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <ShieldCheck size={17} color={colors.accent} />
                <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>
                  {isSuperadmin ? 'System & Superadmin 2FA Policy' : 'Organization Login Security'}
                </Text>
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>{tr("Require Email OTP (2FA)")}</Text>
                  <Text style={{ fontSize: 11, color: colors.textMuted }}>
                    {isSuperadmin
                      ? 'Applies only to Superadmin system accounts.'
                      : 'Require 6-digit email OTP for organization users.'}
                  </Text>
                </View>
                <Switch value={enforce2fa} onValueChange={setEnforce2fa} />
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>{tr("Sign-in Email Alerts")}</Text>
                  <Text style={{ fontSize: 11, color: colors.textMuted }}>{tr("Notify on unrecognized browser/device login.")}</Text>
                </View>
                <Switch value={newDeviceAlert} onValueChange={setNewDeviceAlert} />
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>{tr("Single Active Session")}</Text>
                  <Text style={{ fontSize: 11, color: colors.textMuted }}>{tr("Revoke older sessions upon new sign-in.")}</Text>
                </View>
                <Switch value={singleSession} onValueChange={setSingleSession} />
              </View>

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <FieldInput
                    label={tr("Max Failed Attempts")}
                    value={maxFailedAttempts}
                    onChangeText={setMaxFailedAttempts}
                    keyboardType="number-pad"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <FieldInput
                    label={tr("Lockout (Mins)")}
                    value={lockoutMins}
                    onChangeText={setLockoutMins}
                    keyboardType="number-pad"
                  />
                </View>
              </View>

              <Button
                title={tr("Save Security Policy")}
                onPress={handleSaveSecurity}
                loading={savingSec}
                icon={<Save size={15} color={colors.primaryText} />}
              />
            </Card>
          ) : null}
        </View>
      ) : null}

      {/* TAB 3: LOGIN ACTIVITY & SESSIONS */}
      {activeTab === 'activity' ? (
        <View style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <Button
              title={tr("Refresh")}
              variant="outline"
              style={{ height: 34, paddingHorizontal: 12 }}
              loading={loadingActivity}
              icon={<RefreshCw size={13} color={colors.text} />}
              onPress={loadActivities}
            />
            {totalActive > 1 ? (
              <Button
                title={tr("Log Out Other Sessions")}
                variant="danger"
                style={{ height: 34, paddingHorizontal: 12 }}
                icon={<LogOut size={13} color="#ffffff" />}
                onPress={handleRevokeAllOthers}
              />
            ) : null}
          </View>

          {currentSession ? (
            <Card style={{ gap: 6, borderColor: colors.success, backgroundColor: colors.successBg }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>
                  {currentSession.browser} {tr("on")} {currentSession.os}
                </Text>
                <Badge label={tr("This Device")} tone="success" />
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Globe size={12} color={colors.textMuted} />
                <Text style={{ fontSize: 11, color: colors.textMuted }}>{currentSession.ip_address}</Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Clock size={12} color={colors.textMuted} />
                <Text style={{ fontSize: 11, color: colors.textMuted }}>{currentSession.login_time}</Text>
              </View>
            </Card>
          ) : null}

          {activities.length === 0 ? (
            <Card style={{ alignItems: 'center', paddingVertical: 24 }}>
              <Text style={{ fontSize: 13, color: colors.textMuted }}>
                {loadingActivity ? 'Loading session history...' : 'No recorded login sessions found.'}
              </Text>
            </Card>
          ) : (
            activities.map((act, idx) => (
              <Card key={act.id || idx} style={{ gap: 6 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text, flex: 1 }}>
                    {act.browser || 'Client'} • {act.os || act.device_type || 'Device'}
                  </Text>
                  <Badge
                    label={act.is_current ? 'Current' : act.status || 'Active'}
                    tone={act.is_current ? 'success' : 'neutral'}
                  />
                </View>
                <Text style={{ fontSize: 11, color: colors.textMuted }}>
                  {tr("IP:")} {act.ip_address || '—'} {act.location ? `• ${act.location}` : ''}
                </Text>
                <Text style={{ fontSize: 11, color: colors.textSubtle }}>{tr("Login:")} {act.login_time || act.created_at}</Text>
                {!act.is_current && act.status !== 'Revoked' ? (
                  <Button
                    title={tr("Revoke Session")}
                    variant="outline"
                    style={{ height: 32, marginTop: 4 }}
                    icon={<LogOut size={13} color={colors.danger} />}
                    onPress={() => handleRevokeSession(act)}
                  />
                ) : null}
              </Card>
            ))
          )}
        </View>
      ) : null}

      {/* TAB 4: SITE BRANDING */}
      {activeTab === 'branding' && isAdmin ? (
        <Card style={{ gap: 14 }}>
          <Text style={{ fontSize: 15, fontWeight: '700', color: colors.text }}>
            {isSuperadmin ? 'Global Site Branding' : 'Tenant Site Branding'}
          </Text>

          <View style={{ alignItems: 'center', gap: 10 }}>
            <View
              style={{
                width: 110,
                height: 110,
                borderRadius: 14,
                borderWidth: 1,
                borderColor: colors.border,
                backgroundColor: colors.cardMuted,
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden',
              }}
            >
              {logoPreview ? (
                <Image source={{ uri: logoPreview }} style={{ width: 110, height: 110 }} resizeMode="contain" />
              ) : (
                <ImageIcon size={30} color={colors.textSubtle} />
              )}
            </View>
            <Button
              title={tr("Choose Logo")}
              variant="outline"
              style={{ height: 36, paddingHorizontal: 14 }}
              onPress={handlePickLogo}
            />
          </View>

          <FieldInput
            label={tr("Software Name")}
            value={branding.software_name}
            onChangeText={(v) => setBranding((p) => ({ ...p, software_name: v }))}
            placeholder={isSuperadmin ? 'SAR Software Solutions' : 'Acme Corp Software'}
          />
          <FieldInput
            label={tr("Page Title")}
            value={branding.title}
            onChangeText={(v) => setBranding((p) => ({ ...p, title: v }))}
            placeholder={tr("Welcome to the Platform")}
          />
          <FieldInput
            label={tr("Site Description (SEO / Meta)")}
            value={branding.description}
            onChangeText={(v) => setBranding((p) => ({ ...p, description: v }))}
            multiline
          />
          <Button
            title={tr("Save Branding")}
            loading={savingBranding}
            onPress={handleSaveBranding}
            icon={<Save size={15} color={colors.primaryText} />}
          />
        </Card>
      ) : null}
    </ScrollView>
  );
}
