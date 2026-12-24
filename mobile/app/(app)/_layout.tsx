import React, { useState, useEffect, useCallback } from 'react';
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
  ArrowLeftCircle,
  ChevronDown,
  ChevronRight,
  Download,
  Bell,
  BellRing,
  AlertTriangle,
  CheckCircle2,
  CheckCheck,
  Clock,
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
  MapPin,
  MessageCircle,
  Video,
  Settings as SettingsIcon,
} from 'lucide-react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../src/context/AuthContext';
import { useTheme } from '../../src/context/ThemeContext';
import { useAppUpdate } from '../../src/context/AppUpdateContext';
import { useWorkUpdate } from '../../src/context/WorkUpdateContext';
import { useChat } from '../../src/context/ChatContext';
import { apiFetch, getDefaultApiBaseUrl } from '../../src/api/client';
import { useI18n } from '../../src/i18n/I18nContext';
import { BauhausLogo } from '../../src/components/ui/Primitives';
import { LeadFormModal } from '../../src/components/leads/LeadFormModal';
import { CallModal } from '../../src/components/chat/CallModal';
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
  const { user, loading: authLoading, activeApp, isImpersonating, returnToSuperadmin } = useAuth();
  const { colors } = useTheme();
  const { t, isRTL } = useI18n();
  const {
    updateAvailable,
    mustUpdate,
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
  const {
    totalUnreadCount: unreadChatCount,
    incomingToast,
    dismissIncomingToast,
  } = useChat();

  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState(0);
  const [loadingNotifications, setLoadingNotifications] = useState(false);
  const [quickLeadOpen, setQuickLeadOpen] = useState(false);
  const [avatarLoadError, setAvatarLoadError] = useState(false);

  const loadNotifications = useCallback(async (silent = true) => {
    if (!user) return;
    if (!silent) setLoadingNotifications(true);
    try {
      const res = await apiFetch('/notifications?limit=40');
      if (res?.success) {
        setNotifications(Array.isArray(res.data) ? res.data : []);
        setUnreadNotificationsCount(Number(res.unread_count ?? 0) || 0);
      }
    } catch {
      // ignore transient network errors
    } finally {
      if (!silent) setLoadingNotifications(false);
    }
  }, [user]);

  useEffect(() => {
    setAvatarLoadError(false);
  }, [user?.profile_photo]);

  useEffect(() => {
    if (!user) return;
    void loadNotifications(true);
    const id = setInterval(() => {
      void loadNotifications(true);
    }, 60000);
    return () => clearInterval(id);
  }, [user, loadNotifications]);

  useEffect(() => {
    if (notificationsOpen) {
      void loadNotifications(false);
    }
  }, [notificationsOpen, loadNotifications]);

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

  const mapNotificationRoute = (rawLink?: string | null): string | null => {
    if (!rawLink) return null;
    const clean = String(rawLink).trim().split('#')[0].split('?')[0];
    if (clean.startsWith('/(app)/')) return clean;
    if (clean.startsWith('/feature/hrms/attendance')) return '/(app)/hrms/attendance';
    if (clean.startsWith('/feature/hrms/leaves')) return '/(app)/hrms/leaves';
    if (clean.startsWith('/feature/hrms/overtime')) return '/(app)/hrms/overtime';
    if (clean.startsWith('/feature/hrms/expenses')) return '/(app)/hrms/expenses';
    if (clean.startsWith('/feature/hrms/payroll')) return '/(app)/hrms/payroll';
    if (clean.startsWith('/feature/hrms/work-updates')) return '/(app)/hrms/work-updates';
    if (clean.startsWith('/feature/leads/pipeline')) return '/(app)/leads/pipeline';
    if (clean.startsWith('/feature/leads/sales')) return '/(app)/leads/sales';
    if (clean.startsWith('/feature/leads/approvals')) return '/(app)/leads/approvals';
    if (clean.startsWith('/feature/leads/tasks')) return '/(app)/leads/tasks';
    if (clean.startsWith('/feature/leads/leads')) return '/(app)/leads/leads';
    if (clean.startsWith('/leads')) return '/(app)/leads/leads';
    if (clean.startsWith('/approvals')) return '/(app)/leads/approvals';
    if (clean.startsWith('/tasks')) return '/(app)/leads/tasks';
    return null;
  };

  const handleOpenNotification = async (item: any) => {
    if (!Number(item.is_read)) {
      setNotifications((prev) => prev.map((n) => (n.id === item.id ? { ...n, is_read: 1 } : n)));
      setUnreadNotificationsCount((c) => Math.max(0, c - 1));
      apiFetch('/notifications?action=mark_read', {
        method: 'POST',
        body: JSON.stringify({ id: item.id }),
      }).catch(() => {});
    }
    const targetRoute = mapNotificationRoute(item.link);
    setNotificationsOpen(false);
    if (targetRoute) {
      router.push(targetRoute as any);
    }
  };

  const handleMarkAllNotificationsRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
    setUnreadNotificationsCount(0);
    await apiFetch('/notifications?action=mark_all_read', {
      method: 'POST',
      body: JSON.stringify({}),
    }).catch(() => {});
  };

  const hasBellBadge =
    unreadNotificationsCount > 0 ||
    updateAvailable ||
    backendNotices.length > 0 ||
    Boolean(workUpdateStatus?.is_due && workUpdateStatus?.enabled && workUpdateStatus?.is_applicable);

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
            flexShrink: 1,
          }}
        >
          <BauhausLogo size={20} />
          <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.text, letterSpacing: -0.2, flexShrink: 1 }} numberOfLines={1}>
            {t(headerTitle === 'Dashboard' ? moduleSubtitle : headerTitle)}
          </Text>
          <ChevronDown size={14} color={colors.textMuted} />
        </TouchableOpacity>

        {/* Right Cluster: Update Pill (if any), Team Chat, Bell, Single Monogram Avatar */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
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
            onPress={() => router.push('/(app)/shared/chat' as any)}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel={t('Team Chat')}
            style={{
              width: 34,
              height: 34,
              borderRadius: 17,
              backgroundColor: pathname === '/shared/chat' ? colors.accentBg : 'transparent',
              alignItems: 'center',
              justifyContent: 'center',
              position: 'relative',
            }}
          >
            <MessageCircle size={19} color={pathname === '/shared/chat' ? colors.accent : colors.text} />
            {unreadChatCount > 0 ? (
              <View
                style={{
                  position: 'absolute',
                  top: 1,
                  right: 1,
                  minWidth: 16,
                  height: 16,
                  borderRadius: 8,
                  paddingHorizontal: 3,
                  backgroundColor: colors.accent,
                  borderWidth: 1.5,
                  borderColor: colors.bg,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text style={{ fontSize: 9, fontWeight: '800', color: '#FFFFFF' }}>
                  {unreadChatCount > 9 ? '9+' : unreadChatCount}
                </Text>
              </View>
            ) : null}
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setNotificationsOpen(true)}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel={t('Notifications')}
            style={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center', position: 'relative' }}
          >
            <Bell size={19} color={colors.text} />
            {hasBellBadge ? (
              unreadNotificationsCount > 0 ? (
                <View
                  style={{
                    position: 'absolute',
                    top: 1,
                    right: 1,
                    minWidth: 16,
                    height: 16,
                    borderRadius: 8,
                    paddingHorizontal: 3,
                    backgroundColor: colors.danger,
                    borderWidth: 1.5,
                    borderColor: colors.bg,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text style={{ fontSize: 9, fontWeight: '800', color: '#FFFFFF' }}>
                    {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
                  </Text>
                </View>
              ) : (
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
              )
            ) : null}
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => router.push('/(app)/more' as any)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={t('Open More & Profile Hub')}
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

      {/* Incoming Chat Message Banner (WhatsApp-style in-app alert) */}
      {incomingToast ? (
        <TouchableOpacity
          activeOpacity={0.9}
          onPress={() => {
            const targetId = incomingToast.senderId;
            dismissIncomingToast();
            router.push(`/(app)/shared/chat?userId=${encodeURIComponent(targetId)}` as any);
          }}
          style={{
            backgroundColor: '#065F46',
            paddingHorizontal: 14,
            paddingVertical: 10,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            borderBottomWidth: 1,
            borderBottomColor: 'rgba(255,255,255,0.2)',
          }}
        >
          <MessageCircle size={17} color="#FFFFFF" />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 12.5, fontWeight: '800', color: '#FFFFFF' }} numberOfLines={1}>
              {incomingToast.senderName}
            </Text>
            <Text style={{ fontSize: 11.5, color: 'rgba(255,255,255,0.9)' }} numberOfLines={1}>
              {incomingToast.text}
            </Text>
          </View>
          <Text style={{ fontSize: 11, fontWeight: '800', color: '#A7F3D0' }}>{t('Reply')}</Text>
          <TouchableOpacity onPress={dismissIncomingToast} style={{ padding: 2 }}>
            <X size={15} color="#FFFFFF" />
          </TouchableOpacity>
        </TouchableOpacity>
      ) : null}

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

      {/* Dedicated Notifications Inbox Modal */}
      <Modal
        visible={notificationsOpen}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setNotificationsOpen(false)}
      >
        <Pressable
          style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-start' }}
          onPress={() => setNotificationsOpen(false)}
        >
          <Pressable
            onPress={(e) => e.stopPropagation()}
            style={{
              position: 'absolute',
              top: Math.max(insets.top, 8) + 54,
              right: isRTL ? undefined : 14,
              left: isRTL ? 14 : undefined,
              width: 332,
              maxHeight: '78%',
              backgroundColor: colors.card,
              borderRadius: 16,
              borderWidth: 1,
              borderColor: colors.border,
              shadowColor: '#000',
              shadowOpacity: 0.22,
              shadowRadius: 16,
              shadowOffset: { width: 0, height: 6 },
              elevation: 12,
              overflow: 'hidden',
            }}
          >
            {/* Header */}
            <View
              style={{
                paddingHorizontal: 14,
                paddingVertical: 12,
                borderBottomWidth: 1,
                borderBottomColor: colors.border,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <BellRing size={17} color={colors.accent} />
                <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>
                  {t('Notifications')}
                </Text>
                {unreadNotificationsCount > 0 ? (
                  <View
                    style={{
                      paddingHorizontal: 7,
                      paddingVertical: 2,
                      borderRadius: 999,
                      backgroundColor: colors.dangerBg,
                    }}
                  >
                    <Text style={{ fontSize: 10.5, fontWeight: '800', color: colors.danger }}>
                      {unreadNotificationsCount} {t('New')}
                    </Text>
                  </View>
                ) : null}
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                {unreadNotificationsCount > 0 ? (
                  <TouchableOpacity
                    onPress={() => void handleMarkAllNotificationsRead()}
                    activeOpacity={0.75}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                  >
                    <CheckCheck size={14} color={colors.accent} />
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.accent }}>
                      {t('Mark read')}
                    </Text>
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity
                  onPress={() => setNotificationsOpen(false)}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <X size={18} color={colors.textMuted} />
                </TouchableOpacity>
              </View>
            </View>

            <ScrollView bounces={false} showsVerticalScrollIndicator={false}>
              {/* Priority Action Alerts (App Update / Due Work Update / Admin Notices) */}
              {updateAvailable && latestRelease ? (
                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={() => {
                    setNotificationsOpen(false);
                    openUpdateModal();
                  }}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 10,
                    paddingHorizontal: 14,
                    paddingVertical: 11,
                    backgroundColor: mustUpdate ? colors.dangerBg : colors.accentBg,
                    borderBottomWidth: 1,
                    borderBottomColor: colors.borderSubtle,
                  }}
                >
                  <Download size={16} color={mustUpdate ? colors.danger : colors.accent} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 12.5, fontWeight: '800', color: colors.text }}>
                      {mustUpdate ? t('Required App Update') : t('App Update Available')} (v{latestRelease.version_name})
                    </Text>
                    <Text style={{ fontSize: 11, color: colors.textMuted }} numberOfLines={1}>
                      {t('Tap to download and install the latest build')}
                    </Text>
                  </View>
                  <ChevronRight size={15} color={colors.textSubtle} />
                </TouchableOpacity>
              ) : null}

              {workUpdateStatus?.is_due && workUpdateStatus?.enabled && workUpdateStatus?.is_applicable ? (
                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={() => {
                    setNotificationsOpen(false);
                    router.push('/(app)/hrms/work-updates?compose=1' as any);
                  }}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 10,
                    paddingHorizontal: 14,
                    paddingVertical: 11,
                    backgroundColor: colors.warningBg,
                    borderBottomWidth: 1,
                    borderBottomColor: colors.borderSubtle,
                  }}
                >
                  <Clock size={16} color={colors.warning} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 12.5, fontWeight: '800', color: colors.text }}>
                      {t('Work Update Due')}
                    </Text>
                    <Text style={{ fontSize: 11, color: colors.textMuted }} numberOfLines={1}>
                      {t('Tap to submit your scheduled progress update')}
                    </Text>
                  </View>
                  <ChevronRight size={15} color={colors.textSubtle} />
                </TouchableOpacity>
              ) : null}

              {backendNotices.map((notice) => (
                <View
                  key={`notice-${notice.id}`}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'flex-start',
                    gap: 10,
                    paddingHorizontal: 14,
                    paddingVertical: 11,
                    backgroundColor: colors.infoBg,
                    borderBottomWidth: 1,
                    borderBottomColor: colors.borderSubtle,
                  }}
                >
                  <Info size={16} color={colors.info} style={{ marginTop: 2 }} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 12.5, fontWeight: '800', color: colors.text }}>
                      {notice.title}
                    </Text>
                    {notice.message ? (
                      <Text style={{ fontSize: 11.5, color: colors.textMuted, marginTop: 2 }}>
                        {notice.message}
                      </Text>
                    ) : null}
                  </View>
                </View>
              ))}

              {/* Real Notification Feed */}
              {loadingNotifications && notifications.length === 0 ? (
                <View style={{ padding: 28, alignItems: 'center', gap: 8 }}>
                  <ActivityIndicator size="small" color={colors.accent} />
                  <Text style={{ fontSize: 12, color: colors.textMuted }}>{t('Loading notifications...')}</Text>
                </View>
              ) : notifications.length === 0 && !updateAvailable && backendNotices.length === 0 && !(workUpdateStatus?.is_due && workUpdateStatus?.enabled && workUpdateStatus?.is_applicable) ? (
                <View style={{ padding: 28, alignItems: 'center', gap: 6 }}>
                  <CheckCircle2 size={24} color={colors.success} />
                  <Text style={{ fontSize: 13.5, fontWeight: '700', color: colors.text }}>
                    {t('All caught up!')}
                  </Text>
                  <Text style={{ fontSize: 12, color: colors.textMuted, textAlign: 'center' }}>
                    {t('Attendance alerts, approvals, and announcements will appear here.')}
                  </Text>
                </View>
              ) : (
                notifications.map((item) => {
                  const isUnread = !Number(item.is_read);
                  const isMissed = item.type === 'attendance_missed';
                  const isPunch = item.type === 'attendance_punch';
                  const iconColor = isMissed ? colors.danger : isPunch ? colors.accent : colors.info;
                  return (
                    <TouchableOpacity
                      key={`notif-${item.id}`}
                      activeOpacity={0.78}
                      onPress={() => void handleOpenNotification(item)}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'flex-start',
                        gap: 10,
                        paddingHorizontal: 14,
                        paddingVertical: 11,
                        backgroundColor: isUnread ? colors.accentBg : colors.card,
                        borderBottomWidth: 1,
                        borderBottomColor: colors.borderSubtle,
                      }}
                    >
                      <View
                        style={{
                          width: 30,
                          height: 30,
                          borderRadius: 15,
                          backgroundColor: isMissed ? colors.dangerBg : colors.cardMuted,
                          alignItems: 'center',
                          justifyContent: 'center',
                          marginTop: 1,
                        }}
                      >
                        {isMissed ? (
                          <AlertTriangle size={14} color={colors.danger} />
                        ) : isPunch ? (
                          <Clock size={14} color={colors.accent} />
                        ) : (
                          <Bell size={14} color={iconColor} />
                        )}
                      </View>
                      <View style={{ flex: 1, gap: 2 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                          <Text
                            style={{
                              fontSize: 13,
                              fontWeight: isUnread ? '800' : '600',
                              color: colors.text,
                              flex: 1,
                            }}
                            numberOfLines={1}
                          >
                            {item.title}
                          </Text>
                          {isUnread ? (
                            <View style={{ width: 7, height: 7, borderRadius: 3.5, backgroundColor: colors.accent }} />
                          ) : null}
                        </View>
                        {item.message ? (
                          <Text style={{ fontSize: 12, color: colors.textMuted, lineHeight: 16 }} numberOfLines={3}>
                            {item.message}
                          </Text>
                        ) : null}
                        {item.created_at ? (
                          <Text style={{ fontSize: 10.5, color: colors.textSubtle, marginTop: 2 }}>
                            {String(item.created_at).slice(0, 16).replace('T', ' ')}
                          </Text>
                        ) : null}
                      </View>
                    </TouchableOpacity>
                  );
                })
              )}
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

      <CallModal />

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
