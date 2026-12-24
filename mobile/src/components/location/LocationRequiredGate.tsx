import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  ScrollView,
  Modal,
  Platform,
  TouchableOpacity,
  BackHandler,
} from 'react-native';
import {
  MapPin,
  ShieldAlert,
  CheckCircle2,
  XCircle,
  Settings,
  RefreshCw,
  Navigation,
  LogOut,
  BatteryCharging,
  HelpCircle,
} from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../i18n/I18nContext';
import { useLocationTracking } from '../../context/LocationTrackingContext';
import { Card, Badge, Button } from '../ui/Primitives';

export function LocationRequiredGate() {
  const router = useRouter();
  const { colors } = useTheme();
  const { t } = useI18n();
  const { user, logout } = useAuth();
  const {
    servicesEnabled,
    fgPermission,
    fgCanAskAgain,
    bgPermission,
    bgCanAskAgain,
    isWhileUsingOnly,
    isExpoGo,
    isGateBlocked,
    config,
    offlineQueueCount,
    syncing,
    refreshStatus,
    enableGps,
    requestForeground,
    requestBackground,
    openOsSettings,
    syncNow,
  } = useLocationTracking();

  const [guideTab, setGuideTab] = useState<'android' | 'ios'>(
    Platform.OS === 'ios' ? 'ios' : 'android'
  );
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (!isGateBlocked || !user || Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, [isGateBlocked, user]);

  if (!isGateBlocked || !user) return null;

  const needBgStep = !isExpoGo && config.require_background === 1;

  const handleRecheck = async () => {
    setChecking(true);
    try {
      await refreshStatus();
    } finally {
      setChecking(false);
    }
  };

  return (
    <Modal visible={true} animationType="fade" statusBarTranslucent onRequestClose={() => {}}>
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
        <ScrollView
          contentContainerStyle={{ padding: 18, gap: 14, paddingBottom: 36 }}
          showsVerticalScrollIndicator={false}
        >
          {/* Mandatory Enforcement Header */}
          <Card
            style={{
              backgroundColor: colors.dangerBg,
              borderColor: colors.dangerBorder,
              gap: 10,
              alignItems: 'center',
              paddingVertical: 20,
            }}
          >
            <View
              style={{
                width: 56,
                height: 56,
                borderRadius: 18,
                backgroundColor: colors.danger + '22',
                borderWidth: 1,
                borderColor: colors.dangerBorder,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <MapPin size={28} color={colors.danger} />
            </View>
            <Badge label="Mandatory Security & Tracking Requirement" tone="danger" />
            <Text
              style={{
                fontSize: 19,
                fontWeight: '800',
                color: colors.text,
                textAlign: 'center',
                letterSpacing: -0.3,
              }}
            >
              {t('Location Access Required')}
            </Text>
            <Text style={{ fontSize: 12.5, color: colors.textMuted, textAlign: 'center', lineHeight: 18 }}>
              {t('Mandatory GPS policy is enabled by your administrator. You cannot use the app until Device GPS and Location permissions below are enabled.')}
            </Text>
          </Card>

          {/* Diagnostic Checklist */}
          <Card style={{ gap: 12 }}>
            <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>
              {t('Required Steps to Unlock App')}
            </Text>

            {/* Step 1: Device GPS Services */}
            <View
              style={{
                padding: 12,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: servicesEnabled ? colors.successBorder : colors.dangerBorder,
                backgroundColor: servicesEnabled ? colors.successBg : colors.cardMuted,
                gap: 8,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                  {servicesEnabled ? (
                    <CheckCircle2 size={18} color={colors.success} />
                  ) : (
                    <XCircle size={18} color={colors.danger} />
                  )}
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 13.5, fontWeight: '700', color: colors.text }}>
                      1. {t('Device GPS / Location Services')}
                    </Text>
                    <Text style={{ fontSize: 11.5, color: colors.textMuted }}>
                      {servicesEnabled
                        ? t('GPS is switched ON')
                        : t('Turn on your phone Location / GPS toggle')}
                    </Text>
                  </View>
                </View>
                <Badge label={servicesEnabled ? 'Enabled' : 'Turned Off'} tone={servicesEnabled ? 'success' : 'danger'} />
              </View>
              {!servicesEnabled ? (
                <Button
                  title="Turn On GPS"
                  icon={<Navigation size={14} color={colors.primaryText} />}
                  style={{ height: 36 }}
                  onPress={enableGps}
                />
              ) : null}
            </View>

            {/* Step 2: Foreground Permission */}
            <View
              style={{
                padding: 12,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: fgPermission === 'granted' ? colors.successBorder : colors.warningBorder,
                backgroundColor: fgPermission === 'granted' ? colors.successBg : colors.cardMuted,
                gap: 8,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                  {fgPermission === 'granted' ? (
                    <CheckCircle2 size={18} color={colors.success} />
                  ) : (
                    <ShieldAlert size={18} color={colors.warning} />
                  )}
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 13.5, fontWeight: '700', color: colors.text }}>
                      2. {t('App Location Permission')}
                    </Text>
                    <Text style={{ fontSize: 11.5, color: colors.textMuted }}>
                      {fgPermission === 'granted'
                        ? t('Foreground location access granted')
                        : fgCanAskAgain
                          ? needBgStep
                            ? t('Tap below and select "While using the app" first, then grant "Allow all the time" in Step 3')
                            : t('Tap below and choose "While using the app" or "Always"')
                          : t('Permission was denied — open App Settings to enable Location')}
                    </Text>
                  </View>
                </View>
                <Badge
                  label={fgPermission === 'granted' ? 'Granted' : 'Required'}
                  tone={fgPermission === 'granted' ? 'success' : 'warning'}
                />
              </View>
              {fgPermission !== 'granted' ? (
                <Button
                  title={fgCanAskAgain ? 'Allow Location Access' : 'Open App Settings'}
                  icon={<Settings size={14} color={colors.primaryText} />}
                  style={{ height: 36 }}
                  onPress={fgCanAskAgain ? requestForeground : openOsSettings}
                />
              ) : null}
            </View>

            {/* Step 3: Background "Allow all the time" (required in standalone APK/IPA) */}
            {needBgStep ? (
              <View
                style={{
                  padding: 12,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: bgPermission === 'granted' ? colors.successBorder : colors.warningBorder,
                  backgroundColor: bgPermission === 'granted' ? colors.successBg : colors.cardMuted,
                  gap: 8,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                    {bgPermission === 'granted' ? (
                      <CheckCircle2 size={18} color={colors.success} />
                    ) : (
                      <ShieldAlert size={18} color={colors.warning} />
                    )}
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 13.5, fontWeight: '700', color: colors.text }}>
                        3. {t('Background Tracking ("Allow all the time")')}
                      </Text>
                      <Text style={{ fontSize: 11.5, color: colors.textMuted }}>
                        {bgPermission === 'granted'
                          ? t('Always-on route capture active')
                          : isWhileUsingOnly
                            ? t('Currently set to "While using the app". Android requires "Allow all the time" so routes keep recording when minimized.')
                            : t('Select "Allow all the time" / "Always" so tracking continues when minimized')}
                      </Text>
                    </View>
                  </View>
                  <Badge
                    label={bgPermission === 'granted' ? 'Always' : isWhileUsingOnly ? 'While Using Only' : 'Required'}
                    tone={bgPermission === 'granted' ? 'success' : 'warning'}
                  />
                </View>
                {bgPermission !== 'granted' ? (
                  <View style={{ gap: 6 }}>
                    <Button
                      title={
                        bgCanAskAgain
                          ? isWhileUsingOnly
                            ? 'Upgrade to Allow All The Time'
                            : 'Enable Background Tracking'
                          : 'Open Location Settings'
                      }
                      icon={<Settings size={14} color={colors.primaryText} />}
                      style={{ height: 36 }}
                      onPress={bgCanAskAgain ? requestBackground : openOsSettings}
                    />
                    {isWhileUsingOnly && bgCanAskAgain ? (
                      <Button
                        title="Open App Settings (Permissions → Location)"
                        variant="outline"
                        icon={<Settings size={13} color={colors.text} />}
                        style={{ height: 34 }}
                        onPress={openOsSettings}
                      />
                    ) : null}
                  </View>
                ) : null}
              </View>
            ) : null}
          </Card>

          {/* Visual Step-by-Step OS Setup Guide */}
          <Card style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, flex: 1 }}>
                <HelpCircle size={16} color={colors.info} />
                <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>
                  {t('How to Enable Step-by-Step')}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <TouchableOpacity
                  onPress={() => setGuideTab('android')}
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 5,
                    borderRadius: 8,
                    backgroundColor: guideTab === 'android' ? colors.accentBg : colors.cardMuted,
                    borderWidth: 1,
                    borderColor: guideTab === 'android' ? colors.accentBorder : colors.border,
                  }}
                >
                  <Text style={{ fontSize: 11.5, fontWeight: '700', color: guideTab === 'android' ? colors.accent : colors.textMuted }}>
                    Android
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setGuideTab('ios')}
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 5,
                    borderRadius: 8,
                    backgroundColor: guideTab === 'ios' ? colors.accentBg : colors.cardMuted,
                    borderWidth: 1,
                    borderColor: guideTab === 'ios' ? colors.accentBorder : colors.border,
                  }}
                >
                  <Text style={{ fontSize: 11.5, fontWeight: '700', color: guideTab === 'ios' ? colors.accent : colors.textMuted }}>
                    iPhone (iOS)
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            {guideTab === 'android' ? (
              <View style={{ gap: 8 }}>
                <Text style={{ fontSize: 12.5, color: colors.text, lineHeight: 18 }}>
                  1. {t('Swipe down from the top of your phone and switch ON "Location / GPS".')}
                </Text>
                <Text style={{ fontSize: 12.5, color: colors.text, lineHeight: 18 }}>
                  2. {t('Tap "Open App Settings" below → Permissions → Location → choose "Allow all the time" (or "While using") and turn ON "Use precise location".')}
                </Text>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'flex-start',
                    gap: 8,
                    padding: 10,
                    borderRadius: 10,
                    backgroundColor: colors.infoBg,
                    borderWidth: 1,
                    borderColor: colors.infoBorder,
                  }}
                >
                  <BatteryCharging size={16} color={colors.info} style={{ marginTop: 2 }} />
                  <Text style={{ fontSize: 11.5, color: colors.textMuted, flex: 1, lineHeight: 17 }}>
                    {t('Xiaomi / Redmi / Oppo / Vivo tip: Set Battery Saver for this app to "No restrictions" so scheduled GPS pings never pause.')}
                  </Text>
                </View>
              </View>
            ) : (
              <View style={{ gap: 8 }}>
                <Text style={{ fontSize: 12.5, color: colors.text, lineHeight: 18 }}>
                  1. {t('Open iPhone Settings → Privacy & Security → Location Services → switch ON.')}
                </Text>
                <Text style={{ fontSize: 12.5, color: colors.text, lineHeight: 18 }}>
                  2. {t('Scroll down to Dhurandhar ERP (or Expo Go) → set Location Access to "Always" (or "While Using the App") and toggle "Precise Location" ON.')}
                </Text>
              </View>
            )}
          </Card>

          {/* Bottom Controls */}
          <View style={{ gap: 8 }}>
            {offlineQueueCount > 0 ? (
              <Card
                style={{
                  padding: 12,
                  backgroundColor: colors.warningBg,
                  borderColor: colors.warningBorder,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                <Text style={{ fontSize: 12, fontWeight: '600', color: colors.warning, flex: 1 }}>
                  {offlineQueueCount} {t('offline GPS points stored in App DB — auto-syncing when online')}
                </Text>
                <Button
                  title={t('Sync Now')}
                  variant="outline"
                  loading={syncing}
                  style={{ height: 32, paddingHorizontal: 10 }}
                  onPress={syncNow}
                />
              </Card>
            ) : null}
            <Button
              title="Verify Location & Unlock"
              loading={checking}
              icon={<RefreshCw size={15} color={colors.primaryText} />}
              onPress={handleRecheck}
            />
            <Button
              title="Open Device App Settings"
              variant="outline"
              icon={<Settings size={15} color={colors.text} />}
              onPress={openOsSettings}
            />
            <Button
              title="Sign Out"
              variant="ghost"
              icon={<LogOut size={14} color={colors.danger} />}
              onPress={async () => {
                await logout();
                router.replace('/(auth)/login');
              }}
            />
          </View>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
