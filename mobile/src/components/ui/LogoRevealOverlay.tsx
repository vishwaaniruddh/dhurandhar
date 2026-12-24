import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';

const REVEAL_DURATION_MS = 5000;

export const LogoRevealOverlay: React.FC = () => {
  const { user, showPostLoginReveal, revealNonce, revealLabel, dismissPostLoginReveal } = useAuth();
  const { colors } = useTheme();
  const { t } = useI18n();

  const overlayOpacity = useRef(new Animated.Value(0)).current;
  const frameScale = useRef(new Animated.Value(0.76)).current;
  const frameOpacity = useRef(new Animated.Value(0)).current;
  const barTranslateY = useRef(new Animated.Value(36)).current;
  const barOpacity = useRef(new Animated.Value(0)).current;
  const arcScale = useRef(new Animated.Value(0.35)).current;
  const arcOpacity = useRef(new Animated.Value(0)).current;
  const dotScale = useRef(new Animated.Value(0.2)).current;
  const dotOpacity = useRef(new Animated.Value(0)).current;
  const pulseScale = useRef(new Animated.Value(1)).current;
  const titleTranslateY = useRef(new Animated.Value(18)).current;
  const titleOpacity = useRef(new Animated.Value(0)).current;
  const badgeOpacity = useRef(new Animated.Value(0)).current;
  const progressAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!showPostLoginReveal) return;

    overlayOpacity.setValue(0);
    frameScale.setValue(0.76);
    frameOpacity.setValue(0);
    barTranslateY.setValue(36);
    barOpacity.setValue(0);
    arcScale.setValue(0.35);
    arcOpacity.setValue(0);
    dotScale.setValue(0.2);
    dotOpacity.setValue(0);
    pulseScale.setValue(1);
    titleTranslateY.setValue(18);
    titleOpacity.setValue(0);
    badgeOpacity.setValue(0);
    progressAnim.setValue(0);

    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseScale, {
          toValue: 1.045,
          duration: 900,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulseScale, {
          toValue: 1,
          duration: 900,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    );

    const mainSeq = Animated.sequence([
      Animated.parallel([
        Animated.timing(overlayOpacity, {
          toValue: 1,
          duration: 280,
          useNativeDriver: true,
        }),
        Animated.spring(frameScale, {
          toValue: 1,
          friction: 7,
          tension: 65,
          useNativeDriver: true,
        }),
        Animated.timing(frameOpacity, {
          toValue: 1,
          duration: 380,
          useNativeDriver: true,
        }),
      ]),
      Animated.stagger(180, [
        Animated.parallel([
          Animated.spring(barTranslateY, {
            toValue: 0,
            friction: 7,
            tension: 70,
            useNativeDriver: true,
          }),
          Animated.timing(barOpacity, {
            toValue: 1,
            duration: 360,
            useNativeDriver: true,
          }),
        ]),
        Animated.parallel([
          Animated.spring(arcScale, {
            toValue: 1,
            friction: 6,
            tension: 75,
            useNativeDriver: true,
          }),
          Animated.timing(arcOpacity, {
            toValue: 1,
            duration: 360,
            useNativeDriver: true,
          }),
        ]),
        Animated.parallel([
          Animated.spring(dotScale, {
            toValue: 1,
            friction: 5,
            tension: 85,
            useNativeDriver: true,
          }),
          Animated.timing(dotOpacity, {
            toValue: 1,
            duration: 340,
            useNativeDriver: true,
          }),
        ]),
      ]),
      Animated.parallel([
        Animated.timing(titleTranslateY, {
          toValue: 0,
          duration: 420,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(titleOpacity, {
          toValue: 1,
          duration: 420,
          useNativeDriver: true,
        }),
      ]),
      Animated.timing(badgeOpacity, {
        toValue: 1,
        duration: 350,
        useNativeDriver: true,
      }),
    ]);

    const progressAnimRef = Animated.timing(progressAnim, {
      toValue: 1,
      duration: REVEAL_DURATION_MS - 350,
      easing: Easing.linear,
      useNativeDriver: false,
    });

    const fadeOutTimer = setTimeout(() => {
      Animated.timing(overlayOpacity, {
        toValue: 0,
        duration: 340,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      }).start();
    }, REVEAL_DURATION_MS - 360);

    const dismissTimer = setTimeout(() => {
      dismissPostLoginReveal();
    }, REVEAL_DURATION_MS);

    mainSeq.start(() => {
      pulseLoop.start();
    });
    progressAnimRef.start();

    return () => {
      clearTimeout(fadeOutTimer);
      clearTimeout(dismissTimer);
      pulseLoop.stop();
      mainSeq.stop();
      progressAnimRef.stop();
    };
  }, [
    showPostLoginReveal,
    revealNonce,
    dismissPostLoginReveal,
    overlayOpacity,
    frameScale,
    frameOpacity,
    barTranslateY,
    barOpacity,
    arcScale,
    arcOpacity,
    dotScale,
    dotOpacity,
    pulseScale,
    titleTranslateY,
    titleOpacity,
    badgeOpacity,
    progressAnim,
  ]);

  if (!showPostLoginReveal) return null;

  const progressWidth = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  });

  const firstName = user?.first_name?.trim() || '';
  const workspaceName = user?.tenant_name?.trim() || 'SAR Software Solutions';

  return (
    <Animated.View
      pointerEvents="auto"
      style={[
        StyleSheet.absoluteFill,
        styles.container,
        {
          backgroundColor: colors.bg,
          opacity: overlayOpacity,
        },
      ]}
    >
      {/* Subtle Geometric Rings */}
      <View
        style={[
          styles.haloOuter,
          {
            borderColor: colors.borderSubtle,
            backgroundColor: colors.isDark ? 'rgba(255,255,255,0.02)' : 'rgba(24,24,27,0.02)',
          },
        ]}
      />
      <View
        style={[
          styles.haloInner,
          {
            borderColor: colors.border,
            backgroundColor: colors.isDark ? 'rgba(29,78,216,0.06)' : 'rgba(29,78,216,0.03)',
          },
        ]}
      />

      {/* Animated Bauhaus Geometric Emblem */}
      <Animated.View
        style={[
          styles.logoStage,
          {
            transform: [{ scale: Animated.multiply(frameScale, pulseScale) }],
            opacity: frameOpacity,
            borderColor: colors.border,
          },
        ]}
      >
        <Svg width={128} height={128} viewBox="0 0 1024 1024" fill="none" style={StyleSheet.absoluteFill}>
          <Rect width={1024} height={1024} rx={224} fill="#FAF7F0" />
        </Svg>

        {/* Left Pillar */}
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            {
              opacity: barOpacity,
              transform: [{ translateY: barTranslateY }],
            },
          ]}
        >
          <Svg width={128} height={128} viewBox="0 0 1024 1024" fill="none">
            <Rect x={224} y={224} width={272} height={576} fill="#18181B" />
          </Svg>
        </Animated.View>

        {/* Top-Right Crimson Quarter Arc */}
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            {
              opacity: arcOpacity,
              transform: [{ scale: arcScale }],
            },
          ]}
        >
          <Svg width={128} height={128} viewBox="0 0 1024 1024" fill="none">
            <Path d="M520 224 A288 288 0 0 1 808 512 H520 Z" fill="#DC2626" />
          </Svg>
        </Animated.View>

        {/* Bottom-Right Cobalt Circle */}
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            {
              opacity: dotOpacity,
              transform: [{ scale: dotScale }],
            },
          ]}
        >
          <Svg width={128} height={128} viewBox="0 0 1024 1024" fill="none">
            <Circle cx={664} cy={656} r={144} fill="#1D4ED8" />
          </Svg>
        </Animated.View>
      </Animated.View>

      {/* Brand Wordmark */}
      <Animated.View
        style={{
          alignItems: 'center',
          marginTop: 28,
          opacity: titleOpacity,
          transform: [{ translateY: titleTranslateY }],
        }}
      >
        <Text style={{ fontSize: 11, fontWeight: '800', letterSpacing: 2.2, color: colors.accent, textTransform: 'uppercase' }}>
          {t('ENTERPRISE SUITE')}
        </Text>
        <Text
          style={{
            fontSize: 23,
            fontWeight: '900',
            color: colors.text,
            letterSpacing: -0.4,
            marginTop: 6,
            textAlign: 'center',
          }}
        >
          {workspaceName}
        </Text>
      </Animated.View>

      {/* Welcome Pill */}
      <Animated.View
        style={{
          opacity: badgeOpacity,
          marginTop: 18,
          paddingHorizontal: 16,
          paddingVertical: 8,
          borderRadius: 999,
          backgroundColor: colors.card,
          borderWidth: 1,
          borderColor: colors.border,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
        }}
      >
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.success }} />
        <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
          {revealLabel
            ? `${t('Opening')} ${t(revealLabel)}`
            : firstName
              ? `${t('Welcome back')}, ${firstName}`
              : t('Preparing your workspace...')}
        </Text>
      </Animated.View>

      {/* Bottom 5-Second Progress Strip */}
      <View style={styles.footer}>
        <Text style={{ fontSize: 11.5, fontWeight: '600', color: colors.textSubtle, marginBottom: 10 }}>
          {revealLabel
            ? t('Switching workspace & loading modules...')
            : t('Securing session & loading workspace...')}
        </Text>
        <View style={[styles.progressTrack, { backgroundColor: colors.cardMuted, borderColor: colors.borderSubtle }]}>
          <Animated.View
            style={[
              styles.progressFill,
              {
                width: progressWidth,
                backgroundColor: colors.accent,
              },
            ]}
          />
        </View>
      </View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: {
    zIndex: 9999,
    elevation: 50,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
  },
  haloOuter: {
    position: 'absolute',
    width: 300,
    height: 300,
    borderRadius: 150,
    borderWidth: 1,
  },
  haloInner: {
    position: 'absolute',
    width: 220,
    height: 220,
    borderRadius: 110,
    borderWidth: 1,
  },
  logoStage: {
    width: 128,
    height: 128,
    borderRadius: 29,
    borderWidth: 1,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.14,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  footer: {
    position: 'absolute',
    bottom: 52,
    left: 40,
    right: 40,
    alignItems: 'center',
  },
  progressTrack: {
    width: '100%',
    height: 5,
    borderRadius: 999,
    borderWidth: 1,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
  },
});
