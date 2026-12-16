import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
} from 'react-native';
import { ChevronRight } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { apiFetch } from '../../src/api/client';
import { useAuth } from '../../src/context/AuthContext';
import { useTheme } from '../../src/context/ThemeContext';
import { Card, SearchBar } from '../../src/components/ui/Primitives';
import {
  getSegregatedMoreSections,
  SegregatedMoreItem,
  SegregatedMoreSection,
} from '../../src/config/navigation';
import { getLocalDateString } from '../../src/constants/hrms';
import { useI18n } from '../../src/i18n/I18nContext';
import { useWorkUpdate } from '../../src/context/WorkUpdateContext';

interface LiveHubCounts {
  openTasks: number;
  pendingApprovals: number;
  contactsCount: number;
  pendingLeaves: number;
  pendingOvertime: number;
  activeContractors: number;
  totalAssets: number;
  activeCandidates: number;
}

export default function MobileMoreHubScreen() {
  const { t: _t } = useI18n();
  const router = useRouter();
  const { user, activeApp } = useAuth();
  const { colors } = useTheme();
  const { status: workUpdateStatus } = useWorkUpdate();

  const role = user?.role || 'Admin';
  const resolvedApp = role === 'Superadmin' ? 'superadmin' : activeApp || 'crm';
  const isHrmsAdmin = resolvedApp === 'hrms' && !['Employee', 'Sales Associate'].includes(role);

  const [search, setSearch] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [counts, setCounts] = useState<LiveHubCounts>({
    openTasks: 0,
    pendingApprovals: 0,
    contactsCount: 0,
    pendingLeaves: 0,
    pendingOvertime: 0,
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
      const total = counts.pendingLeaves + counts.pendingOvertime;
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
      {/* Stitch #22 HRMS Admin More Hub Header */}
      {isHrmsAdmin ? (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 10.5, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase', color: colors.textSubtle }}>
              {_t("HRMS Administration")}
            </Text>
            <Text style={{ fontSize: 22, fontWeight: '800', color: colors.text, letterSpacing: -0.5, marginTop: 2 }}>
              {_t("More Hub")}
            </Text>
          </View>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              paddingHorizontal: 10,
              paddingVertical: 6,
              borderRadius: 999,
              backgroundColor: colors.card,
              borderWidth: 1,
              borderColor: colors.border,
            }}
          >
            <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: colors.accent }} />
            <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.text }}>{_t("HQ Workspace")}</Text>
          </View>
        </View>
      ) : null}

      {/* Voice-Enabled Search Bar */}
      <SearchBar
        value={search}
        onChangeText={setSearch}
        placeholder={isHrmsAdmin ? _t("Search admin tools & policies...") : _t("Search tasks, tools, settings...")}
        speechFieldId="more-hub-search"
      />

      {sections.length === 0 ? (
        <Card style={{ alignItems: 'center', paddingVertical: 28 }}>
          <Text style={{ fontSize: 13.5, color: colors.textMuted }}>
            {_t("No matching screens found.")}
          </Text>
        </Card>
      ) : (
        sections.map((section) => {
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

            {/* BENTO 2x2 GRID (Daily Execution) */}
            {section.layout === 'bento' ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                {section.items.map((item) => {
                  const IconComp = item.icon;
                  const meta = renderBadgeOrSub(item);
                  const tint = item.accentColor || colors.text;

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
                          padding: 13,
                          paddingLeft: item.accentColor ? 15 : 13,
                          minHeight: 106,
                          justifyContent: 'space-between',
                          gap: 10,
                          borderRadius: 14,
                        }}
                      >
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
                          {meta.subText ? (
                            <Text style={{ fontSize: 11.5, color: colors.textMuted }} numberOfLines={1}>
                              {meta.subText}
                            </Text>
                          ) : null}
                        </View>
                      </Card>
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : null}

            {/* TWO-COLUMN COMPACT TILES (Insights / Automation) */}
            {section.layout === 'two-col' ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                {section.items.map((item) => {
                  const IconComp = item.icon;
                  return (
                    <TouchableOpacity
                      key={item.to}
                      activeOpacity={0.82}
                      onPress={() => router.push(item.to as any)}
                      style={{ width: '48.3%' }}
                    >
                      <Card
                        style={{
                          paddingHorizontal: 12,
                          paddingVertical: 12,
                          borderRadius: 13,
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 10,
                          minHeight: 58,
                        }}
                      >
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
                          <IconComp size={16} color={colors.accent} />
                        </View>
                        <Text
                          style={{ flex: 1, fontSize: 13, fontWeight: '700', color: colors.text }}
                          numberOfLines={2}
                        >
                          {_t(item.label)}
                        </Text>
                      </Card>
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : null}

            {/* GROUPED LIST CARD (Administration, HRMS Hub & Settings) */}
            {section.layout === 'list' ? (
              <Card style={{ padding: 0, borderRadius: 14, overflow: 'hidden' }}>
                {section.items.map((item, idx) => {
                  const IconComp = item.icon;
                  const meta = renderBadgeOrSub(item);
                  const hasAccentTile = Boolean(item.accentColor);
                  return (
                    <TouchableOpacity
                      key={item.to}
                      activeOpacity={0.75}
                      onPress={() => router.push(item.to as any)}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        paddingHorizontal: 14,
                        paddingVertical: item.subtitle ? 12 : 13,
                        borderBottomWidth: idx < section.items.length - 1 ? 1 : 0,
                        borderBottomColor: colors.borderSubtle,
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
                        {item.subtitle ? (
                          <View
                            style={{
                              width: 36,
                              height: 36,
                              borderRadius: 10,
                              backgroundColor: hasAccentTile ? colors.accentBg : colors.cardMuted,
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                            }}
                          >
                            <IconComp size={17} color={hasAccentTile ? colors.accent : colors.textMuted} />
                          </View>
                        ) : (
                          <IconComp size={17} color={colors.textMuted} />
                        )}
                        <View style={{ flex: 1, gap: 1 }}>
                          <Text style={{ fontSize: 14, fontWeight: item.subtitle ? '700' : '600', color: colors.text }} numberOfLines={1}>
                            {_t(item.label)}
                          </Text>
                          {item.subtitle ? (
                            <Text style={{ fontSize: 11.5, color: colors.textMuted }} numberOfLines={1}>
                              {_t(item.subtitle)}
                            </Text>
                          ) : null}
                        </View>
                      </View>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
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
                              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: meta.pillFg }} />
                            ) : null}
                            <Text style={{ fontSize: 10.5, fontWeight: '800', color: meta.pillFg, fontVariant: ['tabular-nums'] }} numberOfLines={1}>
                              {meta.pillText}
                            </Text>
                          </View>
                        ) : null}
                        <ChevronRight size={16} color={colors.textSubtle} />
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </Card>
            ) : null}
          </View>
          );
        })
      )}
    </ScrollView>
  );
}
