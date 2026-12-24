import React from 'react';
import { View } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider, useTheme } from '../src/context/ThemeContext';
import { AuthProvider } from '../src/context/AuthContext';
import { I18nProvider, useI18n } from '../src/i18n/I18nContext';
import { SpeechProvider } from '../src/context/SpeechContext';
import { AppUpdateProvider } from '../src/context/AppUpdateContext';
import { LocationTrackingProvider } from '../src/context/LocationTrackingContext';
import { WorkUpdateProvider } from '../src/context/WorkUpdateContext';
import { ChatProvider } from '../src/context/ChatContext';
import { LocationRequiredGate } from '../src/components/location/LocationRequiredGate';
import { LogoRevealOverlay } from '../src/components/ui/LogoRevealOverlay';

function RootStack() {
  const { colors } = useTheme();
  const { isRTL } = useI18n();
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, direction: isRTL ? 'rtl' : 'ltr' }}>
      <StatusBar style={colors.isDark ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.bg },
        }}
      />
      <LocationRequiredGate />
      <LogoRevealOverlay />
    </View>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <AuthProvider>
          <I18nProvider>
            <AppUpdateProvider>
              <SpeechProvider>
                <LocationTrackingProvider>
                  <WorkUpdateProvider>
                    <ChatProvider>
                      <RootStack />
                    </ChatProvider>
                  </WorkUpdateProvider>
                </LocationTrackingProvider>
              </SpeechProvider>
            </AppUpdateProvider>
          </I18nProvider>
        </AuthProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
