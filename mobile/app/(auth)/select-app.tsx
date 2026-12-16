import React from 'react';
import { View, Text, ScrollView, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useCanGoBack, Redirect } from 'expo-router';
import {
  Briefcase,
  Users,
  Package,
  Calculator,
  MessageSquare,
  Headphones,
  MessageCircle,
  Settings,
  LogOut,
  ChevronRight,
  ArrowLeft,
} from 'lucide-react-native';
import { useAuth } from '../../src/context/AuthContext';
import { useTheme } from '../../src/context/ThemeContext';
import { useI18n } from '../../src/i18n/I18nContext';
import { Card, Badge, Button, BauhausLogo } from '../../src/components/ui/Primitives';
import { LanguageSwitcher } from '../../src/components/ui/LanguageSwitcher';

const APP_META: Record<
  string,
  { title: string; subtitle: string; color: string; route: string; Icon: React.ComponentType<any> }
> = {
  crm: {
    title: 'CRM & Leads',
    subtitle: 'Pipeline, leads, quotas, workflows & field visits',
    color: '#1D4ED8',
    route: '/(app)/leads',
    Icon: Briefcase,
  },
  hrms: {
    title: 'HRMS & Payroll',
    subtitle: 'Staff, biometric attendance, overtime & payslips',
    color: '#18181B',
    route: '/(app)/hrms',
    Icon: Users,
  },
  inventory: {
    title: 'Inventory & Orders',
    subtitle: 'Products, warehouses, PO/SO & courier tracking',
    color: '#DC2626',
    route: '/(app)/inventory',
    Icon: Package,
  },
  accounting: {
    title: 'Accounting & Ledger',
    subtitle: 'Invoices, bills, chart of accounts & statements',
    color: '#1D4ED8',
    route: '/(app)/accounting',
    Icon: Calculator,
  },
  messaging: {
    title: 'Messaging Hub',
    subtitle: 'Bulk Mail, SMS & WhatsApp campaigns',
    color: '#18181B',
    route: '/(app)/messaging',
    Icon: MessageSquare,
  },
  servicedesk: {
    title: 'ServiceDesk',
    subtitle: 'Support tickets, SLAs, materials & field funds',
    color: '#DC2626',
    route: '/(app)/servicedesk',
    Icon: Headphones,
  },
};

export default function SelectAppScreen() {
  const router = useRouter();
  const { user, loading: authLoading, activeApp, selectApp, logout } = useAuth();
  const { colors } = useTheme();
  const { t } = useI18n();

  if (!authLoading && !user) {
    return <Redirect href="/(auth)/login" />;
  }

  const apps = user?.apps || [];
  const initials = `${user?.first_name?.[0] || ''}${user?.last_name?.[0] || ''}`.toUpperCase() || 'U';
  const canGoBack = useCanGoBack();

  const handleOpenApp = async (appId: string) => {
    await selectApp(appId);
    if (appId === 'crm' && (user?.role === 'Sales Associate' || user?.role === 'Employee')) {
      router.replace('/(app)/leads/sa-dashboard' as any);
      return;
    }
    const meta = APP_META[appId];
    router.replace((meta?.route || `/(app)/${appId}`) as any);
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ padding: 18, gap: 16, paddingBottom: 28 }}>
        {/* Clean Bauhaus Shell Bar */}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
            {canGoBack ? (
              <TouchableOpacity
                onPress={() => router.back()}
                activeOpacity={0.75}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 17,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.card,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <ArrowLeft size={16} color={colors.text} />
              </TouchableOpacity>
            ) : null}
            <BauhausLogo size={36} framed />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 19, fontWeight: '800', color: colors.text, letterSpacing: -0.4 }}>
                {t('Select Workspace')}
              </Text>
              <Text style={{ fontSize: 11.5, color: colors.textMuted }} numberOfLines={1}>
                {user?.tenant_name || t('Organization')}
              </Text>
            </View>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <LanguageSwitcher variant="header" />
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
              <Text style={{ fontSize: 12, fontWeight: '800', color: colors.primaryText }}>{initials}</Text>
            </View>
          </View>
        </View>

        {/* Live Telemetry Identity Strip */}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            paddingHorizontal: 12,
            paddingVertical: 8,
            borderRadius: 10,
            backgroundColor: colors.card,
            borderWidth: 1,
            borderColor: colors.border,
          }}
        >
          <View style={{ width: 7, height: 7, borderRadius: 3.5, backgroundColor: colors.accent }} />
          <Text
            style={{
              flex: 1,
              fontSize: 11,
              fontWeight: '700',
              letterSpacing: 0.4,
              textTransform: 'uppercase',
              color: colors.textMuted,
            }}
            numberOfLines={1}
          >
            {user?.first_name} {user?.last_name} • {user?.role || 'User'}
          </Text>
          <Badge label={user?.role || 'User'} tone="info" />
        </View>

        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 2 }}>
          <Text style={{ fontSize: 11, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase', color: colors.textSubtle }}>
            {t('Workspaces')}
          </Text>
          <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.textMuted }}>
            {apps.length}
          </Text>
        </View>

        {apps.length === 0 ? (
          <Card style={{ gap: 10, alignItems: 'center', paddingVertical: 28 }}>
            <Text style={{ fontSize: 15, fontWeight: '700', color: colors.text }}>{t('No Applications Provisioned')}</Text>
            <Text style={{ fontSize: 12, color: colors.textMuted, textAlign: 'center' }}>
              {t('Contact your organization administrator to assign application licenses.')}
            </Text>
          </Card>
        ) : (
          <View style={{ gap: 10 }}>
            {apps.map((appId) => {
              const meta = APP_META[appId] || {
                title: appId.toUpperCase(),
                subtitle: 'Enterprise workspace module',
                color: colors.accent,
                Icon: Briefcase,
              };
              const IconComp = meta.Icon;
              const isCurrent = activeApp === appId;
              return (
                <TouchableOpacity key={appId} activeOpacity={0.82} onPress={() => handleOpenApp(appId)}>
                  <Card
                    accentColor={meta.color}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 14,
                      paddingVertical: 14,
                      borderColor: isCurrent ? colors.accentBorder : colors.border,
                    }}
                  >
                    <View
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: 11,
                        backgroundColor: meta.color === '#18181B' ? colors.cardMuted : meta.color + '14',
                        borderWidth: 1,
                        borderColor: meta.color === '#18181B' ? colors.border : meta.color + '2E',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <IconComp size={20} color={meta.color === '#18181B' ? colors.text : meta.color} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text, letterSpacing: -0.2 }}>{t(meta.title)}</Text>
                      <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 2 }} numberOfLines={1}>{t(meta.subtitle)}</Text>
                    </View>
                    {isCurrent ? <Badge label={t('Active')} tone="accent" /> : null}
                    <ChevronRight size={17} color={colors.textSubtle} />
                  </Card>
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        {/* Quick Global Tools */}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button
            title={t("Team Chat")}
            variant="outline"
            style={{ flex: 1 }}
            onPress={() => router.push('/(app)/shared/chat')}
            icon={<MessageCircle size={16} color={colors.text} />}
          />
          <Button
            title={t("Settings")}
            variant="outline"
            style={{ flex: 1 }}
            onPress={() => router.push('/(app)/shared/settings')}
            icon={<Settings size={16} color={colors.text} />}
          />
        </View>

        <Button
          title={t("Sign Out")}
          variant="danger"
          onPress={async () => {
            await logout();
            router.replace('/(auth)/login');
          }}
          icon={<LogOut size={16} color="#ffffff" />}
        />
      </ScrollView>
    </SafeAreaView>
  );
}
