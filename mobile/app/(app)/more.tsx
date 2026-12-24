import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  Image,
} from 'react-native';
import {
  Grid,
  MapPin,
  MessageCircle,
  Video,
  Sun,
  Moon,
  Globe,
  Settings as SettingsIcon,
  Download,
  LogOut,
  ArrowLeftCircle,
  ShieldCheck,
} from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { apiFetch, getDefaultApiBaseUrl } from '../../src/api/client';
import { useAuth } from '../../src/context/AuthContext';
import { useTheme } from '../../src/context/ThemeContext';
import { useAppUpdate } from '../../src/context/AppUpdateContext';
import { useLocationTracking } from '../../src/context/LocationTrackingContext';
import { inspectAllAppPermissions } from '../../src/utils/appPermissions';
import { Card, SearchBar } from '../../src/components/ui/Primitives';
import { LanguageSwitcher } from '../../src/components/ui/LanguageSwitcher';
import {
  getSegregatedMoreSections,
  SegregatedMoreItem,
  SegregatedMoreSection,
} from '../../src/config/navigation';
import { getLocalDateString } from '../../src/constants/hrms';
import { useI18n } from '../../src/i18n/I18nContext';
import { useWorkUpdate } from '../../src/context/WorkUpdateContext';
import { useChat } from '../../src/context/ChatContext';

interface LiveHubCounts {
  openTasks: number;
  pendingApprovals: number;
  contactsCount: number;
  pendingLeaves: number;
  pendingOvertime: number;
  pendingExpenses: number;
  pendingAppraisals: number;
  activeContractors: number;
  totalAssets: number;
  activeCandidates: number;
}

export default function MobileMoreHubScreen() {
  const { t: _t, languageInfo } = useI18n();
  const router = useRouter();
  const { user, activeApp, isImpersonating, returnToSuperadmin, logout } = useAuth();
  const { colors, setMode } = useTheme();
  const { updateAvailable, installedVersionName, latestRelease, openUpdateModal } = useAppUpdate();
  const {
    servicesEnabled,
    fgPermission,
    fgCanAskAgain,
    bgPermission,
    bgCanAskAgain,
    isExpoGo,
    config: locConfig,
  } = useLocationTracking();
  const { status: workUpdateStatus } = useWorkUpdate();
  const { totalUnreadCount: unreadChatCount } = useChat();

  const role = user?.role || 'Admin';
  const isSuperadmin = role === 'Superadmin';
  const resolvedApp = role === 'Superadmin' ? 'superadmin' : activeApp || 'crm';
  const isHrmsAdmin = resolvedApp === 'hrms' && !['Employee', 'Sales Associate'].includes(role);

  const [search, setSearch] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [languageModalOpen, setLanguageModalOpen] = useState(false);
  const [avatarLoadError, setAvatarLoadError] = useState(false);
  const [pendingPermsCount, setPendingPermsCount] = useState(0);
  const [counts, setCounts] = useState<LiveHubCounts>({
    openTasks: 0,
    pendingApprovals: 0,
    contactsCount: 0,
    pendingLeaves: 0,
    pendingOvertime: 0,
    pendingExpenses: 0,
    pendingAppraisals: 0,
    activeContractors: 0,
    totalAssets: 0,
    activeCandidates: 0,
  });

  const loadCounts = useCallback(async () => {
    if (resolvedApp === 'crm') {
      setRefreshing(true);
      try {
        const [tRes, aRes, cRes] = await Promise.all([
          apiFetch('/tasks').catch(() => null),
          apiFetch('/approvals').catch(() => null),
          apiFetch('/contacts').catch(() => null),
        ]);

        const openTasks =
          tRes?.success && Array.isArray(tRes.data)
            ? tRes.data.filter((t: any) => t.status !== 'Completed').length
            : 0;
        const pendingApprovals = Number(aRes?.kpis?.pending_count ?? 0) || 0;
        const contactsCount =
          cRes?.success && Array.isArray(cRes.data) ? cRes.data.length : 0;

        setCounts((prev) => ({ ...prev, openTasks, pendingApprovals, contactsCount }));
      } catch {
        // ignore offline or restricted endpoint
      } finally {
        setRefreshing(false);
      }
      return;
    }

    if (resolvedApp === 'hrms' && !['Employee', 'Sales Associate'].includes(role)) {
      setRefreshing(true);
      try {
        const today = getLocalDateString();
        const [dRes, otRes, aRes] = await Promise.all([
          apiFetch(`/hrms/dashboard?date=${today}`).catch(() => null),
          apiFetch('/hrms/overtime?status=Pending').catch(() => null),
          apiFetch('/hrms/assets').catch(() => null),
        ]);

        const dData = dRes?.success ? dRes.data : {};
        const pendingLeaves = Number(dData?.pending_leave_count ?? 0) || 0;
        const pendingOvertime =
          otRes?.success && Array.isArray(otRes.data)
            ? otRes.data.filter((r: any) => r.status === 'Pending').length
            : Number(dData?.pending_ot_count ?? 0) || 0;
        const pendingExpenses = Number(dData?.pending_expense_count ?? 0) || 0;
        const pendingAppraisals = Number(dData?.pending_appraisals_count ?? 0) || 0;
        const activeContractors = Number(dData?.contractors_summary?.active_contractors ?? 0) || 0;
        const activeCandidates = Number(dData?.recruitment?.candidates_count ?? 0) || 0;
        const totalAssets =
          aRes?.stats?.total_assets != null
            ? Number(aRes.stats.total_assets) || 0
            : aRes?.success && Array.isArray(aRes.data)
            ? aRes.data.length
            : 0;

        setCounts((prev) => ({
          ...prev,
          pendingLeaves,
          pendingOvertime,
          pendingExpenses,
          pendingAppraisals,
          activeContractors,
          totalAssets,
          activeCandidates,
        }));
      } catch {
        // ignore offline or restricted endpoint
      } finally {
        setRefreshing(false);
      }
    }
  }, [resolvedApp, role]);

  useEffect(() => {
    void loadCounts();
  }, [loadCounts]);

  useEffect(() => {
    void inspectAllAppPermissions({
      servicesEnabled,
      fgPermission,
      fgCanAskAgain,
      bgPermission,
      bgCanAskAgain,
      requireBackground: locConfig.require_background === 1,
      gpsMandatory: locConfig.gps_mandatory !== 0,
      isExpoGo,
    })
      .then((items) => {
        setPendingPermsCount(items.filter((i) => !i.granted).length);
      })
      .catch(() => {});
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

  const sections = useMemo(() => {
    const base = getSegregatedMoreSections(role, resolvedApp);
    const q = search.trim().toLowerCase();
    if (!q) return base;
    return base
      .map((sec) => ({
        ...sec,
        items: sec.items.filter(
          (item) =>
            item.label.toLowerCase().includes(q) ||
            _t(item.label).toLowerCase().includes(q) ||
            (item.subtitle || '').toLowerCase().includes(q) ||
            (item.subtitle ? _t(item.subtitle).toLowerCase().includes(q) : false) ||
            sec.title.toLowerCase().includes(q)
        ),
      }))
      .filter((sec) => sec.items.length > 0);
  }, [role, resolvedApp, search, _t]);

  const rawPhoto = user?.profile_photo?.trim();
  const avatarUrl =
    rawPhoto && !avatarLoadError
      ? rawPhoto.startsWith('http')
        ? rawPhoto
        : `${getDefaultApiBaseUrl()}/${rawPhoto.replace(/^\/?(?:api\/)?/, '')}`
      : null;

  const userInitials = (() => {
    const first = user?.first_name?.trim()?.charAt(0) || '';
    const last = user?.last_name?.trim()?.charAt(0) || '';
    const initials = `${first}${last}`.toUpperCase();
    return initials || (user?.email?.trim()?.charAt(0) || 'U').toUpperCase();
  })();

  const accountActions = useMemo(() => {
    const items: {
      key: string;
      label: string;
      subtitle: string;
      icon: React.ComponentType<any>;
      tint: string;
      pillText?: string;
      pillBg?: string;
      pillFg?: string;
      onPress: () => void;
    }[] = [];

    if (!isSuperadmin) {
      items.push({
        key: 'switch-app',
        label: 'Switch Workspace',
        subtitle: `${resolvedApp.toUpperCase()} active`,
        icon: Grid,
        tint: colors.accent,
        pillText: resolvedApp.toUpperCase(),
        pillBg: colors.accentBg,
        pillFg: colors.accent,
        onPress: () => router.push('/(auth)/select-app' as any),
      });
    }

    items.push(
      {
        key: 'profile-settings',
        label: 'Profile & Settings',
        subtitle: 'Account & security',
        icon: SettingsIcon,
        tint: colors.textMuted,
        onPress: () => router.push('/(app)/shared/settings' as any),
      },
      {
        key: 'app-permissions',
        label: 'App Permissions',
        subtitle: pendingPermsCount > 0 ? `${pendingPermsCount} ${_t('pending access')}` : 'GPS, camera & alerts',
        icon: ShieldCheck,
        tint: pendingPermsCount > 0 ? colors.warning : colors.success,
        pillText: pendingPermsCount > 0 ? `${pendingPermsCount} ${_t('Pending')}` : _t('Ready'),
        pillBg: pendingPermsCount > 0 ? colors.warningBg : colors.successBg,
        pillFg: pendingPermsCount > 0 ? colors.warning : colors.success,
        onPress: () => router.push('/(app)/shared/settings?tab=permissions' as any),
      },
      {
        key: 'tracking-map',
        label: 'Live Location Map',
        subtitle: 'Team GPS & routes',
        icon: MapPin,
        tint: colors.success,
        onPress: () => router.push('/(app)/shared/tracking-map' as any),
      },
      {
        key: 'team-chat',
        label: 'Team Chat',
        subtitle: unreadChatCount > 0 ? `${unreadChatCount} ${_t('unread')}` : 'Channels & DMs',
        icon: MessageCircle,
        tint: colors.accent,
        pillText: unreadChatCount > 0 ? String(unreadChatCount > 99 ? '99+' : unreadChatCount) : undefined,
        pillBg: unreadChatCount > 0 ? colors.accentBg : undefined,
        pillFg: unreadChatCount > 0 ? colors.accent : undefined,
        onPress: () => router.push('/(app)/shared/chat' as any),
      },
      {
        key: 'video-meetings',
        label: 'Video Meetings',
        subtitle: 'Join or host calls',
        icon: Video,
        tint: colors.text,
        onPress: () => router.push('/(app)/shared/meetings' as any),
      },
      {
        key: 'appearance',
        label: 'Appearance',
        subtitle: colors.isDark ? 'Switch to light' : 'Switch to dark',
        icon: colors.isDark ? Sun : Moon,
        tint: colors.isDark ? colors.warning : colors.textMuted,
        pillText: colors.isDark ? _t('Dark') : _t('Light'),
        pillBg: colors.cardMuted,
        pillFg: colors.textMuted,
        onPress: () => setMode(colors.isDark ? 'light' : 'dark'),
      },
      {
        key: 'language',
        label: 'Language',
        subtitle: languageInfo.nativeName,
        icon: Globe,
        tint: colors.accent,
        pillText: languageInfo.shortCode,
        pillBg: colors.accentBg,
        pillFg: colors.accent,
        onPress: () => setLanguageModalOpen(true),
      },
      {
        key: 'app-updates',
        label: 'App Updates',
        subtitle: updateAvailable && latestRelease ? `v${latestRelease.version_name} ready` : `v${installedVersionName}`,
        icon: Download,
        tint: updateAvailable ? colors.warning : colors.textMuted,
        pillText: updateAvailable ? _t('New') : `v${installedVersionName}`,
        pillBg: updateAvailable ? colors.warningBg : colors.cardMuted,
        pillFg: updateAvailable ? colors.warning : colors.textSubtle,
        onPress: () => openUpdateModal(),
      }
    );

    if (isImpersonating) {
      items.push({
        key: 'return-superadmin',
        label: 'Return to Superadmin',
        subtitle: 'Exit tenant session',
        icon: ArrowLeftCircle,
        tint: colors.warning,
        onPress: async () => {
          await returnToSuperadmin();
          router.replace('/' as any);
        },
      });
    }

    items.push({
      key: 'logout',
      label: 'Log Out',
      subtitle: 'End this session',
      icon: LogOut,
      tint: colors.danger,
      onPress: async () => {
        await logout();
        router.replace('/(auth)/login' as any);
      },
    });

    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        _t(item.label).toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q)
    );
  }, [
    isSuperadmin,
    resolvedApp,
    colors,
    languageInfo,
    updateAvailable,
    latestRelease,
    installedVersionName,
    unreadChatCount,
    pendingPermsCount,
    isImpersonating,
    search,
    _t,
    router,
    setMode,
    openUpdateModal,
    returnToSuperadmin,
    logout,
  ]);

  const renderBadgeOrSub = (item: SegregatedMoreItem) => {
    if (item.badgeKey === 'tasks' && counts.openTasks > 0) {
      return {
        pillText: `${counts.openTasks} ${_t('Open')}`,
        pillBg: colors.accentBg,
        pillFg: colors.accent,
      };
    }
    if (item.badgeKey === 'approvals' && counts.pendingApprovals > 0) {
      return {
        pillText: `${counts.pendingApprovals} ${_t('Pending')}`,
        pillBg: colors.dangerBg,
        pillFg: colors.danger,
      };
    }
    if (item.badgeKey === 'live') {
      return {
        liveDot: true,
        pillText: _t('Live'),
        pillBg: colors.successBg,
        pillFg: colors.success,
      };
    }
    if (item.badgeKey === 'contacts' && counts.contactsCount > 0) {
      return {
        subText: `${counts.contactsCount} ${_t('Accounts')}`,
      };
    }
    if (item.badgeKey === 'leaves' && counts.pendingLeaves > 0) {
      return {
        pillText: `${counts.pendingLeaves} ${_t('Pending')}`,
        pillBg: colors.dangerBg,
        pillFg: colors.danger,
      };
    }
    if (item.badgeKey === 'overtime' && counts.pendingOvertime > 0) {
      return {
        pillText: `${counts.pendingOvertime} ${_t('Pending')}`,
        pillBg: colors.dangerBg,
        pillFg: colors.danger,
      };
    }
    if (item.badgeKey === 'expenses' && counts.pendingExpenses > 0) {
      return {
        pillText: `${counts.pendingExpenses} ${_t('Pending')}`,
        pillBg: colors.dangerBg,
        pillFg: colors.danger,
      };
    }
    if (item.badgeKey === 'appraisals' && counts.pendingAppraisals > 0) {
      return {
        pillText: `${counts.pendingAppraisals} ${_t('Due')}`,
        pillBg: colors.accentBg,
        pillFg: colors.accent,
      };
    }
    if (item.badgeKey === 'contractors' && counts.activeContractors > 0) {
      return {
        pillText: String(counts.activeContractors),
        pillBg: colors.cardMuted,
        pillFg: colors.textMuted,
      };
    }
    if (item.badgeKey === 'assets' && counts.totalAssets > 0) {
      return {
        pillText: String(counts.totalAssets),
        pillBg: colors.cardMuted,
        pillFg: colors.textMuted,
      };
    }
    if (item.badgeKey === 'recruitment' && counts.activeCandidates > 0) {
      return {
        pillText: String(counts.activeCandidates),
        pillBg: colors.accentBg,
        pillFg: colors.accent,
      };
    }
    if (item.badgeKey === 'work_updates' && workUpdateStatus?.is_due && workUpdateStatus?.enabled && workUpdateStatus?.is_applicable) {
      return {
        pillText: _t('Due'),
        pillBg: colors.dangerBg,
        pillFg: colors.danger,
      };
    }
    return {};
  };

  const renderSectionRightCounter = (section: SegregatedMoreSection) => {
    if (section.rightCounterKey === 'hrms_approvals') {
      const total = counts.pendingLeaves + counts.pendingOvertime + counts.pendingExpenses;
      if (total <= 0) return null;
      return `${total} ${_t('Total')}`;
    }
    return null;
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: 16, gap: 18, paddingBottom: 92 }}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={loadCounts} />}
    >
      {/* Hidden modal trigger for Language Switcher */}
      <LanguageSwitcher open={languageModalOpen} onOpenChange={setLanguageModalOpen} hideTrigger />

      {/* Identity & Workspace Card */}
      <Card style={{ padding: 14, borderRadius: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View
            style={{
              width: 46,
              height: 46,
              borderRadius: 23,
              backgroundColor: colors.primary,
              borderWidth: 1,
              borderColor: colors.border,
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
            }}
          >
            {avatarUrl ? (
              <Image
                source={{ uri: avatarUrl }}
                onError={() => setAvatarLoadError(true)}
                style={{ width: 46, height: 46 }}
              />
            ) : (
              <Text style={{ fontSize: 15, fontWeight: '800', color: colors.primaryText }}>
                {userInitials}
              </Text>
            )}
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontSize: 15.5, fontWeight: '800', color: colors.text }} numberOfLines={1}>
              {user?.first_name} {user?.last_name}
            </Text>
            <Text style={{ fontSize: 12, color: colors.textMuted }} numberOfLines={1}>
              {_t(role)} • {user?.tenant_name || 'SAR Software'}
            </Text>
          </View>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              paddingHorizontal: 10,
              paddingVertical: 5,
              borderRadius: 999,
              backgroundColor: colors.cardMuted,
              borderWidth: 1,
              borderColor: colors.border,
            }}
          >
            <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: colors.accent }} />
            <Text style={{ fontSize: 11, fontWeight: '800', color: colors.text }}>
              {isHrmsAdmin ? _t('HR Admin') : resolvedApp.toUpperCase()}
            </Text>
          </View>
        </View>
      </Card>

      {/* Voice-Enabled Search Bar */}
      <SearchBar
        value={search}
        onChangeText={setSearch}
        placeholder={isHrmsAdmin ? _t("Search admin tools, account & policies...") : _t("Search tasks, account, tools...")}
        speechFieldId="more-hub-search"
      />

      {sections.length === 0 && accountActions.length === 0 ? (
        <Card style={{ alignItems: 'center', paddingVertical: 28 }}>
          <Text style={{ fontSize: 13.5, color: colors.textMuted }}>
            {_t("No matching screens found.")}
          </Text>
        </Card>
      ) : (
        <>
          {sections.map((section) => {
            const rightCounter = renderSectionRightCounter(section);
            return (
              <View key={section.id} style={{ gap: 10 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '700',
                      letterSpacing: 0.8,
                      color: colors.textSubtle,
                      textTransform: 'uppercase',
                    }}
                  >
                    {_t(section.title)}
                  </Text>
                  {rightCounter ? (
                    <Text style={{ fontSize: 11.5, fontWeight: '800', color: colors.danger, fontVariant: ['tabular-nums'] }}>
                      {rightCounter}
                    </Text>
                  ) : null}
                </View>

                {/* Unified 2-Column Grid across all sections */}
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                  {section.items.map((item) => {
                    const IconComp = item.icon;
                    const meta = renderBadgeOrSub(item);
                    const tint = item.accentColor || colors.accent;
                    const isRich = section.layout === 'bento' || Boolean(item.subtitle) || Boolean(meta.pillText);

                    return (
                      <TouchableOpacity
                        key={item.to}
                        activeOpacity={0.82}
                        onPress={() => router.push(item.to as any)}
                        style={{ width: '48.3%' }}
                      >
                        <Card
                          accentColor={item.accentColor}
                          style={{
                            padding: 12,
                            paddingLeft: item.accentColor ? 14 : 12,
                            minHeight: isRich ? 96 : 64,
                            justifyContent: isRich ? 'space-between' : 'center',
                            gap: 8,
                            borderRadius: 14,
                          }}
                        >
                          {isRich ? (
                            <>
                              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                                <View
                                  style={{
                                    width: 34,
                                    height: 34,
                                    borderRadius: 10,
                                    backgroundColor: item.accentColor ? `${tint}14` : colors.cardMuted,
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                  }}
                                >
                                  <IconComp size={17} color={tint} />
                                </View>

                                {meta.pillText ? (
                                  <View
                                    style={{
                                      flexDirection: 'row',
                                      alignItems: 'center',
                                      gap: 4,
                                      paddingHorizontal: 8,
                                      paddingVertical: 3,
                                      borderRadius: 999,
                                      backgroundColor: meta.pillBg,
                                    }}
                                  >
                                    {meta.liveDot ? (
                                      <View
                                        style={{
                                          width: 6,
                                          height: 6,
                                          borderRadius: 3,
                                          backgroundColor: meta.pillFg,
                                        }}
                                      />
                                    ) : null}
                                    <Text style={{ fontSize: 10.5, fontWeight: '800', color: meta.pillFg }} numberOfLines={1}>
                                      {meta.pillText}
                                    </Text>
                                  </View>
                                ) : null}
                              </View>

                              <View style={{ gap: 2 }}>
                                <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.text }} numberOfLines={2}>
                                  {_t(item.label)}
                                </Text>
                                {meta.subText || item.subtitle ? (
                                  <Text style={{ fontSize: 11, color: colors.textMuted }} numberOfLines={1}>
                                    {meta.subText || _t(item.subtitle || '')}
                                  </Text>
                                ) : null}
                              </View>
                            </>
                          ) : (
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                              <View
                                style={{
                                  width: 34,
                                  height: 34,
                                  borderRadius: 9.5,
                                  backgroundColor: colors.cardMuted,
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  flexShrink: 0,
                                }}
                              >
                                <IconComp size={16} color={tint} />
                              </View>
                              <Text
                                style={{ flex: 1, fontSize: 13, fontWeight: '700', color: colors.text }}
                                numberOfLines={2}
                              >
                                {_t(item.label)}
                              </Text>
                            </View>
                          )}
                        </Card>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            );
          })}

          {/* Account, Workspace & Preferences 2-Column Grid */}
          {accountActions.length > 0 ? (
            <View style={{ gap: 10 }}>
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: '700',
                  letterSpacing: 0.8,
                  color: colors.textSubtle,
                  textTransform: 'uppercase',
                }}
              >
                {_t('Account & Preferences')}
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                {accountActions.map((act) => {
                  const IconComp = act.icon;
                  const isDanger = act.key === 'logout';
                  return (
                    <TouchableOpacity
                      key={act.key}
                      activeOpacity={0.82}
                      onPress={act.onPress}
                      style={{ width: '48.3%' }}
                    >
                      <Card
                        accentColor={isDanger ? colors.danger : undefined}
                        style={{
                          padding: 12,
                          paddingLeft: isDanger ? 14 : 12,
                          minHeight: 92,
                          justifyContent: 'space-between',
                          gap: 8,
                          borderRadius: 14,
                        }}
                      >
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                          <View
                            style={{
                              width: 34,
                              height: 34,
                              borderRadius: 10,
                              backgroundColor: isDanger ? colors.dangerBg : colors.cardMuted,
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            <IconComp size={16} color={act.tint} />
                          </View>
                          {act.pillText ? (
                            <View
                              style={{
                                paddingHorizontal: 8,
                                paddingVertical: 3,
                                borderRadius: 999,
                                backgroundColor: act.pillBg || colors.cardMuted,
                              }}
                            >
                              <Text style={{ fontSize: 10.5, fontWeight: '800', color: act.pillFg || colors.textMuted }} numberOfLines={1}>
                                {act.pillText}
                              </Text>
                            </View>
                          ) : null}
                        </View>
                        <View style={{ gap: 2 }}>
                          <Text
                            style={{
                              fontSize: 13.5,
                              fontWeight: '800',
                              color: isDanger ? colors.danger : colors.text,
                            }}
                            numberOfLines={1}
                          >
                            {_t(act.label)}
                          </Text>
                          <Text style={{ fontSize: 11, color: colors.textMuted }} numberOfLines={1}>
                            {_t(act.subtitle)}
                          </Text>
                        </View>
                      </Card>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          ) : null}
        </>
      )}
    </ScrollView>
  );
}
