import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  ScrollView,
  Pressable,
  Image,
  Linking,
  ActivityIndicator,
} from 'react-native';
import { Slot, Redirect, useRouter, usePathname, useGlobalSearchParams } from 'expo-router';
import {
  X,
  Grid,
  MessageCircle,
  Video,
  LogOut,
  ArrowLeftCircle,
  ChevronDown,
  Sun,
  Moon,
  MapPin,
  Globe,
  Settings as SettingsIcon,
  Download,
  Bell,
  BellRing,
  AlertTriangle,
  CheckCircle2,
  Info,
  Ellipsis,
  LayoutGrid,
  Users,
  GitBranch,
  Wallet,
  CalendarDays,
  Package,
  ClipboardList,
  Warehouse,
  Receipt,
  BarChart3,
  Plus,
  IndianRupee,
} from 'lucide-react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../src/context/AuthContext';
import { useTheme } from '../../src/context/ThemeContext';
import { useAppUpdate } from '../../src/context/AppUpdateContext';
import { useWorkUpdate } from '../../src/context/WorkUpdateContext';
import { getDefaultApiBaseUrl } from '../../src/api/client';
import { useI18n } from '../../src/i18n/I18nContext';
import { LanguageSwitcher } from '../../src/components/ui/LanguageSwitcher';
import { BauhausLogo } from '../../src/components/ui/Primitives';
import { LeadFormModal } from '../../src/components/leads/LeadFormModal';
import { emitLeadSaved } from '../../src/constants/leads';
import {
  inferActiveAppFromPath,
  getWorkspaceLabel,
  getHeaderTitle,
} from '../../src/config/navigation';

export default function AppShellLayout() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useGlobalSearchParams<{ tab?: string }>();
  const insets = useSafeAreaInsets();
  const { user, loading: authLoading, activeApp, isImpersonating, returnToSuperadmin, logout } = useAuth();
  const { colors, setMode } = useTheme();
  const { t, languageInfo, isRTL } = useI18n();
  const {
    updateAvailable,
    mustUpdate,
    installedVersionName,
    latestRelease,
    openUpdateModal,
    backendNotices,
    bannerDismissedReleaseCode,
    dismissNotice,
    dismissUpdateBanner,
  } = useAppUpdate();
  const {
    status: workUpdateStatus,
    bannerDismissed: workUpdateDismissed,
    dismissBanner: dismissWorkUpdateBanner,
  } = useWorkUpdate();

  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [quickLeadOpen, setQuickLeadOpen] = useState(false);
  const [languageModalOpen, setLanguageModalOpen] = useState(false);
  const [avatarLoadError, setAvatarLoadError] = useState(false);

  useEffect(() => {
    setAvatarLoadError(false);
  }, [user?.profile_photo]);

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace('/(auth)/login' as any);
    }
  }, [authLoading, user, router]);

  if (authLoading) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator size="large" color={colors.accent} />
      </SafeAreaView>
    );
  }

  if (!user) {
    return <Redirect href="/(auth)/login" />;
  }

  const getUserInitials = () => {
    const first = user?.first_name?.trim()?.charAt(0) || '';
    const last = user?.last_name?.trim()?.charAt(0) || '';
    const initials = `${first}${last}`.toUpperCase();
    if (initials) return initials;
    return (user?.email?.trim()?.charAt(0) || 'U').toUpperCase();
  };

  const rawPhoto = user?.profile_photo?.trim();
  const avatarUrl =
    rawPhoto && !avatarLoadError
      ? rawPhoto.startsWith('http')
        ? rawPhoto
        : `${getDefaultApiBaseUrl()}/${rawPhoto.replace(/^\/?(?:api\/)?/, '')}`
      : null;

  const navigateFromProfileMenu = (route: string) => {
    setProfileMenuOpen(false);
    router.push(route as any);
  };

  const role = user?.role || 'Admin';
  const isSuperadmin = role === 'Superadmin';
  const isSA = role === 'Sales Associate' || role === 'Employee';
  const resolvedApp = inferActiveAppFromPath(pathname, activeApp);
  const moduleSubtitle = getWorkspaceLabel(role, resolvedApp);
  const headerTitle = getHeaderTitle(pathname);

  const bottomTabs: { key: string; label: string; route: string; icon: React.ComponentType<any> }[] = (() => {
    if (resolvedApp === 'crm') {
      return [
        { key: 'dash', label: 'Dashboard', route: isSA ? '/(app)/leads/sa-dashboard' : '/(app)/leads', icon: LayoutGrid },
        { key: 'leads', label: 'Leads', route: isSA ? '/(app)/leads/sa-leads' : '/(app)/leads/leads', icon: Users },
        { key: 'pipe', label: 'Pipeline', route: isSA ? '/(app)/leads/sa-pipeline' : '/(app)/leads/pipeline', icon: GitBranch },
        { key: 'sales', label: 'Sales', route: isSA ? '/(app)/leads/sa-sales' : '/(app)/leads/sales', icon: IndianRupee },
        { key: 'more', label: 'More', route: '/(app)/more', icon: Ellipsis },
      ];
    }
    if (resolvedApp === 'hrms') {
      return [
        { key: 'dash', label: 'Dashboard', route: '/(app)/hrms', icon: LayoutGrid },
        { key: 'att', label: 'Attendance', route: '/(app)/hrms/attendance', icon: CalendarDays },
        { key: 'pay', label: 'Payroll', route: '/(app)/hrms/payroll', icon: Wallet },
        { key: 'emp', label: 'Team', route: '/(app)/hrms/employees', icon: Users },
        { key: 'more', label: 'More', route: '/(app)/more', icon: Ellipsis },
      ];
    }
    if (resolvedApp === 'inventory') {
      return [
        { key: 'dash', label: 'Dashboard', route: '/(app)/inventory', icon: LayoutGrid },
        { key: 'prod', label: 'Products', route: '/(app)/inventory/products', icon: Package },
        { key: 'ord', label: 'Orders', route: '/(app)/inventory/orders', icon: ClipboardList },
        { key: 'wh', label: 'Warehouses', route: '/(app)/inventory/warehouses', icon: Warehouse },
        { key: 'more', label: 'More', route: '/(app)/more', icon: Ellipsis },
      ];
    }
    if (resolvedApp === 'accounting') {
      return [
        { key: 'dash', label: 'Dashboard', route: '/(app)/accounting', icon: LayoutGrid },
        { key: 'inv', label: 'Invoices', route: '/(app)/accounting/invoices', icon: Receipt },
        { key: 'rep', label: 'Reports', route: '/(app)/accounting/reports', icon: BarChart3 },
        { key: 'acc', label: 'Accounts', route: '/(app)/accounting/accounts', icon: Wallet },
        { key: 'more', label: 'More', route: '/(app)/more', icon: Ellipsis },
      ];
    }
    return [
      { key: 'map', label: 'Tracking', route: '/(app)/shared/tracking-map', icon: MapPin },
      { key: 'chat', label: 'Chat', route: '/(app)/shared/chat', icon: MessageCircle },
      { key: 'meet', label: 'Meetings', route: '/(app)/shared/meetings', icon: Video },
      { key: 'set', label: 'Settings', route: '/(app)/shared/settings', icon: SettingsIcon },
      { key: 'more', label: 'More', route: '/(app)/more', icon: Ellipsis },
    ];
  })();

  const isRouteActive = (route: string) => {
    const cleanTarget = route.replace('/(app)', '');
    const [targetPath, targetQuery] = cleanTarget.split('?');
    if (pathname !== targetPath) return false;
    if (targetQuery && targetQuery.includes('tab=structures')) {
      return searchParams.tab === 'structures';
    }
    if (targetPath === '/hrms/payroll' && !targetQuery && searchParams.tab === 'structures') {
      return false;
    }
    return true;
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      {/* Impersonation Banner */}
      {isImpersonating ? (
        <View
          style={{
            backgroundColor: colors.warningBg,
            paddingHorizontal: 14,
            paddingVertical: 8,
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            borderBottomWidth: 1,
            borderBottomColor: colors.warningBorder,
          }}
        >
          <Text style={{ fontSize: 12, fontWeight: '600', color: colors.warning, flex: 1 }}>
            {t('Impersonating')} {user?.tenant_name || user?.email}
          </Text>
          <TouchableOpacity
            onPress={async () => {
              await returnToSuperadmin();
              router.replace('/' as any);
            }}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
              backgroundColor: colors.warning,
              paddingHorizontal: 10,
              paddingVertical: 4,
              borderRadius: 6,
            }}
          >
            <ArrowLeftCircle size={13} color="#ffffff" />
            <Text style={{ fontSize: 11, fontWeight: '700', color: '#ffffff' }}>{t('Exit')}</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Top Navigation Bar (Stitch Bauhaus Command Shell) */}
      <View
        style={{
          height: 54,
          backgroundColor: colors.bg,
          borderBottomWidth: 1,
          borderBottomColor: colors.borderSubtle,
          paddingHorizontal: 14,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
        }}
      >
        <TouchableOpacity
          onPress={() => router.push(isSuperadmin ? '/(app)/more' : '/(auth)/select-app')}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={t('Switch App / Workspace')}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            paddingHorizontal: 10,
            paddingVertical: 6,
            borderRadius: 999,
            backgroundColor: colors.card,
            borderWidth: 1,
            borderColor: colors.border,
            maxWidth: '64%',
          }}
        >
          <BauhausLogo size={20} />
          <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.text, letterSpacing: -0.2 }} numberOfLines={1}>
            {t(headerTitle === 'Dashboard' ? moduleSubtitle : headerTitle)}
          </Text>
          <ChevronDown size={14} color={colors.textMuted} />
        </TouchableOpacity>

        {/* Right Cluster: Update Pill (if any), Bell, Single Monogram Avatar */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {updateAvailable && latestRelease ? (
            <TouchableOpacity
              onPress={openUpdateModal}
              activeOpacity={0.8}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
                paddingHorizontal: 8,
                paddingVertical: 4,
                borderRadius: 999,
                backgroundColor: mustUpdate ? colors.dangerBg : colors.accentBg,
                borderWidth: 1,
                borderColor: mustUpdate ? colors.dangerBorder : colors.accentBorder,
              }}
            >
              <Download size={12} color={mustUpdate ? colors.danger : colors.accent} />
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: '800',
                  color: mustUpdate ? colors.danger : colors.accent,
                }}
              >
                v{latestRelease.version_name}
              </Text>
            </TouchableOpacity>
          ) : null}

          <TouchableOpacity
            onPress={() =>
              updateAvailable
                ? openUpdateModal()
                : workUpdateStatus?.is_due && workUpdateStatus?.enabled && workUpdateStatus?.is_applicable
                  ? router.push('/(app)/hrms/work-updates?compose=1' as any)
                  : setProfileMenuOpen(true)
            }
            activeOpacity={0.75}
            style={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center', position: 'relative' }}
          >
            <Bell size={19} color={colors.text} />
            {(updateAvailable || backendNotices.length > 0 || (workUpdateStatus?.is_due && workUpdateStatus?.enabled && workUpdateStatus?.is_applicable)) ? (
              <View
                style={{
                  position: 'absolute',
                  top: 5,
                  right: 5,
                  width: 8,
                  height: 8,
                  borderRadius: 4,
                  backgroundColor: colors.danger,
                  borderWidth: 1.5,
                  borderColor: colors.bg,
                }}
              />
            ) : null}
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setProfileMenuOpen(true)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={t('Account & quick actions')}
            style={{
              width: 36,
              height: 36,
              borderRadius: 18,
              backgroundColor: colors.primary,
              borderWidth: 1,
              borderColor: colors.border,
              alignItems: 'center',
              justifyContent: 'center',
              position: 'relative',
            }}
          >
            {avatarUrl ? (
              <Image
                source={{ uri: avatarUrl }}
                onError={() => setAvatarLoadError(true)}
                style={{ width: 34, height: 34, borderRadius: 17 }}
              />
            ) : (
              <Text style={{ fontSize: 12.5, fontWeight: '800', color: colors.primaryText, letterSpacing: 0.4 }}>
                {getUserInitials()}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      </View>

      {/* Top Server-Pushed Action Banners (Updates & Admin Announcements) */}
      {(updateAvailable && latestRelease && (mustUpdate || Number(bannerDismissedReleaseCode) !== Number(latestRelease.version_code))) ||
      backendNotices.length > 0 ? (
        <View style={{ backgroundColor: colors.card, borderBottomWidth: 1, borderBottomColor: colors.border }}>
          {updateAvailable &&
          latestRelease &&
          (mustUpdate || Number(bannerDismissedReleaseCode) !== Number(latestRelease.version_code)) ? (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                paddingHorizontal: 14,
                paddingVertical: 9,
                backgroundColor: mustUpdate ? colors.danger : colors.accent,
                borderBottomWidth: backendNotices.length > 0 ? 1 : 0,
                borderBottomColor: 'rgba(255,255,255,0.2)',
              }}
            >
              <Download size={15} color="#FFFFFF" />
              <View style={{ flex: 1 }}>
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: '800',
                    color: '#FFFFFF',
                  }}
                  numberOfLines={1}
                >
                  {mustUpdate
                    ? `${t('Required App Update')}: v${latestRelease.version_name}`
                    : `${t('New App Update Available')}: v${latestRelease.version_name}`}
                </Text>
                {latestRelease.release_notes ? (
                  <Text style={{ fontSize: 11, color: 'rgba(255,255,255,0.88)' }} numberOfLines={1}>
                    {latestRelease.release_notes.replace(/\s+/g, ' ').trim()}
                  </Text>
                ) : null}
              </View>
              <TouchableOpacity
                onPress={openUpdateModal}
                activeOpacity={0.85}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: 8,
                  backgroundColor: '#FFFFFF',
                }}
              >
                <Text style={{ fontSize: 11, fontWeight: '800', color: mustUpdate ? colors.danger : colors.accent }}>
                  {t('Update Now')}
                </Text>
              </TouchableOpacity>
              {!mustUpdate ? (
                <TouchableOpacity onPress={() => void dismissUpdateBanner()} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
                  <X size={15} color="#FFFFFF" />
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null}

          {backendNotices.slice(0, 2).map((notice, idx) => {
            const isDanger = notice.tone === 'danger';
            const isWarning = notice.tone === 'warning' || notice.tone === 'update';
            const isSuccess = notice.tone === 'success';
            const bgColor = isDanger
              ? colors.dangerBg
              : isWarning
                ? colors.warningBg
                : isSuccess
                  ? colors.successBg
                  : colors.infoBg;
            const fgColor = isDanger
              ? colors.danger
              : isWarning
                ? colors.warning
                : isSuccess
                  ? colors.success
                  : colors.info;
            const ToneIcon = isDanger || isWarning ? AlertTriangle : isSuccess ? CheckCircle2 : notice.action_type === 'app_update' ? BellRing : Info;

            const handleNoticeAction = () => {
              if (notice.action_type === 'app_update') {
                openUpdateModal();
              } else if (notice.action_type === 'route' && notice.action_target) {
                router.push(notice.action_target as any);
              } else if (notice.action_type === 'url' && notice.action_target) {
                void Linking.openURL(notice.action_target);
              }
            };

            return (
              <View
                key={notice.id}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  paddingHorizontal: 14,
                  paddingVertical: 9,
                  backgroundColor: bgColor,
                  borderBottomWidth: idx < Math.min(2, backendNotices.length) - 1 ? 1 : 0,
                  borderBottomColor: colors.borderSubtle,
                }}
              >
                <ToneIcon size={15} color={fgColor} />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 12, fontWeight: '800', color: isDanger ? colors.danger : colors.text }} numberOfLines={1}>
                    {notice.title}
                  </Text>
                  {notice.message ? (
                    <Text style={{ fontSize: 11, color: colors.textMuted }} numberOfLines={2}>
                      {notice.message}
                    </Text>
                  ) : null}
                </View>
                {notice.action_type !== 'none' ? (
                  <TouchableOpacity
                    onPress={handleNoticeAction}
                    activeOpacity={0.85}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 5,
                      borderRadius: 8,
                      backgroundColor: isDanger ? colors.danger : colors.primary,
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '800', color: colors.primaryText }}>
                      {notice.action_label || (notice.action_type === 'app_update' ? t('Update Now') : t('Open'))}
                    </Text>
                  </TouchableOpacity>
                ) : null}
                {notice.dismissible ? (
                  <TouchableOpacity onPress={() => void dismissNotice(notice.id)} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
                    <X size={15} color={colors.textMuted} />
                  </TouchableOpacity>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}

      {/* Periodic HRMS Work Update Overdue Banner */}
      {workUpdateStatus?.is_due &&
      workUpdateStatus?.enabled &&
      workUpdateStatus?.is_applicable &&
      !workUpdateDismissed &&
      pathname !== '/hrms/work-updates' ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            paddingHorizontal: 14,
            paddingVertical: 9,
            backgroundColor: workUpdateStatus.is_mandatory ? colors.danger : colors.warningBg,
            borderBottomWidth: 1,
            borderBottomColor: workUpdateStatus.is_mandatory ? colors.danger : colors.warningBorder,
          }}
        >
          <AlertTriangle size={15} color={workUpdateStatus.is_mandatory ? '#FFFFFF' : colors.warning} />
          <View style={{ flex: 1 }}>
            <Text
              style={{
                fontSize: 12,
                fontWeight: '800',
                color: workUpdateStatus.is_mandatory ? '#FFFFFF' : colors.text,
              }}
              numberOfLines={1}
            >
              {workUpdateStatus.is_mandatory ? t('Mandatory Work Update Due') : t('Work Update Reminder')}
              {workUpdateStatus.minutes_overdue > 0 ? ` • ${workUpdateStatus.minutes_overdue}m` : ''}
            </Text>
            <Text
              style={{
                fontSize: 11,
                color: workUpdateStatus.is_mandatory ? 'rgba(255,255,255,0.88)' : colors.textMuted,
              }}
              numberOfLines={1}
            >
              {workUpdateStatus.settings?.interval_label || t('Scheduled check-in')} — {t('Tap to post progress & GPS')}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => router.push('/(app)/hrms/work-updates?compose=1' as any)}
            activeOpacity={0.85}
            style={{
              paddingHorizontal: 10,
              paddingVertical: 5,
              borderRadius: 8,
              backgroundColor: workUpdateStatus.is_mandatory ? '#FFFFFF' : colors.primary,
            }}
          >
            <Text
              style={{
                fontSize: 11,
                fontWeight: '800',
                color: workUpdateStatus.is_mandatory ? colors.danger : colors.primaryText,
              }}
            >
              {t('Post Update')}
            </Text>
          </TouchableOpacity>
          {!workUpdateStatus.is_mandatory ? (
            <TouchableOpacity onPress={dismissWorkUpdateBanner} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
              <X size={15} color={colors.textMuted} />
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      {/* Hidden controller for Language modal triggered cleanly outside Profile Menu */}
      <LanguageSwitcher open={languageModalOpen} onOpenChange={setLanguageModalOpen} hideTrigger />

      {/* Profile Avatar Dropdown Menu */}
      <Modal
        visible={profileMenuOpen}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setProfileMenuOpen(false)}
      >
        <Pressable
          style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.42)' }}
          onPress={() => setProfileMenuOpen(false)}
        >
          <Pressable
            onPress={(e) => e.stopPropagation()}
            style={{
              position: 'absolute',
              top: Math.max(insets.top, 8) + 54,
              right: isRTL ? undefined : 14,
              left: isRTL ? 14 : undefined,
              width: 288,
              maxHeight: '78%',
              backgroundColor: colors.card,
              borderRadius: 16,
              borderWidth: 1,
              borderColor: colors.border,
              shadowColor: '#000',
              shadowOpacity: 0.2,
              shadowRadius: 14,
              shadowOffset: { width: 0, height: 6 },
              elevation: 10,
              overflow: 'hidden',
            }}
          >
            <ScrollView bounces={false} showsVerticalScrollIndicator={false}>
              {/* Identity Header */}
              <View
                style={{
                  paddingHorizontal: 14,
                  paddingVertical: 12,
                  borderBottomWidth: 1,
                  borderBottomColor: colors.border,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                }}
              >
                <View
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 20,
                    backgroundColor: colors.primary,
                    alignItems: 'center',
                    justifyContent: 'center',
                    overflow: 'hidden',
                  }}
                >
                  {avatarUrl ? (
                    <Image source={{ uri: avatarUrl }} style={{ width: 40, height: 40 }} />
                  ) : (
                    <Text style={{ fontSize: 14, fontWeight: '800', color: colors.primaryText }}>
                      {getUserInitials()}
                    </Text>
                  )}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }} numberOfLines={1}>
                    {user?.first_name} {user?.last_name}
                  </Text>
                  <Text style={{ fontSize: 11.5, color: colors.textMuted }} numberOfLines={1}>
                    {t(role)} • {user?.tenant_name || 'SAR Software'}
                  </Text>
                </View>
              </View>

              {/* Quick Workspace & Collaboration Shortcuts */}
              <View style={{ paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                {!isSuperadmin ? (
                  <TouchableOpacity
                    activeOpacity={0.75}
                    onPress={() => navigateFromProfileMenu('/(auth)/select-app')}
                    style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingVertical: 10 }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                      <Grid size={16} color={colors.accent} />
                      <Text style={{ fontSize: 13.5, fontWeight: '600', color: colors.text }}>
                        {t('Switch App / Workspace')}
                      </Text>
                    </View>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textSubtle }}>
                      {resolvedApp.toUpperCase()}
                    </Text>
                  </TouchableOpacity>
                ) : null}

                <TouchableOpacity
                  activeOpacity={0.75}
                  onPress={() => navigateFromProfileMenu('/(app)/shared/tracking-map')}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10 }}
                >
                  <MapPin size={16} color={colors.success} />
                  <Text style={{ fontSize: 13.5, fontWeight: '600', color: colors.text }}>
                    {t('Live Location Map')}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  activeOpacity={0.75}
                  onPress={() => navigateFromProfileMenu('/(app)/shared/chat')}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10 }}
                >
                  <MessageCircle size={16} color={colors.text} />
                  <Text style={{ fontSize: 13.5, fontWeight: '600', color: colors.text }}>
                    {t('Team Chat')}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  activeOpacity={0.75}
                  onPress={() => navigateFromProfileMenu('/(app)/shared/meetings')}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10 }}
                >
                  <Video size={16} color={colors.text} />
                  <Text style={{ fontSize: 13.5, fontWeight: '600', color: colors.text }}>
                    {t('Video Meetings')}
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Language & Theme Preferences */}
              <View style={{ paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                <TouchableOpacity
                  activeOpacity={0.75}
                  onPress={() => setMode(colors.isDark ? 'light' : 'dark')}
                  style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingVertical: 10 }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    {colors.isDark ? <Sun size={16} color={colors.warning} /> : <Moon size={16} color={colors.textMuted} />}
                    <Text style={{ fontSize: 13.5, fontWeight: '600', color: colors.text }}>
                      {t('Appearance')}
                    </Text>
                  </View>
                  <View
                    style={{
                      paddingHorizontal: 8,
                      paddingVertical: 3,
                      borderRadius: 6,
                      backgroundColor: colors.cardMuted,
                      borderWidth: 1,
                      borderColor: colors.border,
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted }}>
                      {colors.isDark ? t('Dark') : t('Light')}
                    </Text>
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  activeOpacity={0.75}
                  onPress={() => {
                    setProfileMenuOpen(false);
                    setLanguageModalOpen(true);
                  }}
                  style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingVertical: 10 }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Globe size={16} color={colors.accent} />
                    <Text style={{ fontSize: 13.5, fontWeight: '600', color: colors.text }}>
                      {t('Language')}
                    </Text>
                  </View>
                  <View
                    style={{
                      paddingHorizontal: 8,
                      paddingVertical: 3,
                      borderRadius: 6,
                      backgroundColor: colors.accentBg,
                      borderWidth: 1,
                      borderColor: colors.accentBorder,
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '700', color: colors.accent }}>
                      {languageInfo.shortCode} • {languageInfo.nativeName}
                    </Text>
                  </View>
                </TouchableOpacity>
              </View>

              {/* Settings, App Updates & Log Out */}
              <View style={{ paddingVertical: 6 }}>
                <TouchableOpacity
                  activeOpacity={0.75}
                  onPress={() => navigateFromProfileMenu('/(app)/shared/settings')}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10 }}
                >
                  <SettingsIcon size={16} color={colors.textMuted} />
                  <Text style={{ fontSize: 13.5, fontWeight: '600', color: colors.text }}>
                    {t('Profile & Settings')}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  activeOpacity={0.75}
                  onPress={() => {
                    setProfileMenuOpen(false);
                    openUpdateModal();
                  }}
                  style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingVertical: 10 }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Download size={16} color={updateAvailable ? colors.warning : colors.textMuted} />
                    <Text style={{ fontSize: 13.5, fontWeight: '600', color: colors.text }}>
                      {t('App Updates')}
                    </Text>
                  </View>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: updateAvailable ? colors.warning : colors.textSubtle }}>
                    {updateAvailable && latestRelease ? `v${latestRelease.version_name}` : `v${installedVersionName}`}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  activeOpacity={0.75}
                  onPress={async () => {
                    setProfileMenuOpen(false);
                    await logout();
                    router.replace('/(auth)/login');
                  }}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10 }}
                >
                  <LogOut size={16} color={colors.danger} />
                  <Text style={{ fontSize: 13.5, fontWeight: '700', color: colors.danger }}>
                    {t('Log Out')}
                  </Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Main Content */}
      <View style={{ flex: 1, backgroundColor: colors.bg, position: 'relative' }}>
        <Slot />

        {/* Global CRM Quick Add Lead FAB */}
        {resolvedApp === 'crm' ? (
          <TouchableOpacity
            onPress={() => setQuickLeadOpen(true)}
            activeOpacity={0.86}
            accessibilityRole="button"
            accessibilityLabel={t('Add Lead')}
            style={{
              position: 'absolute',
              bottom: 16,
              right: isRTL ? undefined : 16,
              left: isRTL ? 16 : undefined,
              width: 54,
              height: 54,
              borderRadius: 27,
              backgroundColor: colors.accent,
              alignItems: 'center',
              justifyContent: 'center',
              borderWidth: 1,
              borderColor: 'rgba(255,255,255,0.22)',
              shadowColor: colors.accent,
              shadowOpacity: 0.34,
              shadowRadius: 10,
              shadowOffset: { width: 0, height: 4 },
              elevation: 7,
            }}
          >
            <Plus size={25} strokeWidth={2.6} color="#FFFFFF" />
          </TouchableOpacity>
        ) : null}
      </View>

      <LeadFormModal
        visible={quickLeadOpen}
        lead={null}
        onClose={() => setQuickLeadOpen(false)}
        onSaved={() => {
          emitLeadSaved();
        }}
      />

      {/* Stitch 5-Tab Bottom Navigation Dock */}
      <View
        style={{
          backgroundColor: colors.card,
          borderTopWidth: 1,
          borderTopColor: colors.border,
          paddingTop: 7,
          paddingBottom: Math.max(insets.bottom, 6),
          paddingHorizontal: 6,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-around',
        }}
      >
        {bottomTabs.map((tab) => {
          const TabIcon = tab.icon;
          const anyPrimaryActive = bottomTabs.slice(0, 4).some((t) => isRouteActive(t.route));
          const active = tab.key === 'more' ? pathname === '/more' || !anyPrimaryActive : isRouteActive(tab.route);
          return (
            <TouchableOpacity
              key={tab.key}
              activeOpacity={0.75}
              onPress={() => router.push(tab.route as any)}
              style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, paddingVertical: 2 }}
            >
              <TabIcon size={20} color={active ? colors.accent : colors.textMuted} />
              <Text
                style={{
                  fontSize: 10.5,
                  fontWeight: active ? '700' : '500',
                  color: active ? colors.accent : colors.textMuted,
                }}
                numberOfLines={1}
              >
                {t(tab.label)}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </SafeAreaView>
  );
}
