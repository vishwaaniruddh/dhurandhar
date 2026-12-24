import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  TextInput,
  Switch,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  ShieldCheck,
  Eye,
  EyeOff,
  Mail,
  Lock,
  ArrowLeft,
  RefreshCw,
  KeyRound,
  AlertCircle,
  CheckCircle2,
  ArrowRight,
  Smartphone,
  ShieldAlert,
} from 'lucide-react-native';
import { useAuth } from '../../src/context/AuthContext';
import { useTheme } from '../../src/context/ThemeContext';
import { useI18n } from '../../src/i18n/I18nContext';
import { LanguageSwitcher } from '../../src/components/ui/LanguageSwitcher';
import { apiFetch } from '../../src/api/client';
import { getStorageItem, setStorageItem, removeStorageItem } from '../../src/utils/storage';
import { getDeviceIdentity, MobileDeviceIdentity } from '../../src/utils/deviceInfo';
import { Card, Button, FieldInput, Badge, BauhausLogo } from '../../src/components/ui/Primitives';
import { notify } from '../../src/utils/feedback';

const REMEMBER_EMAIL_KEY = 'crm_remember_email';

type AuthStep = 'login' | 'otp' | 'forgot';

export default function LoginScreen() {
  const router = useRouter();
  const { login, user, triggerPostLoginReveal } = useAuth();
  const { colors } = useTheme();
  const { t } = useI18n();

  const passwordInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const otpInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  const [step, setStep] = useState<AuthStep>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberEmail, setRememberEmail] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [lockAlert, setLockAlert] = useState<{
    code: string;
    message: string;
    boundLabel?: string;
    attemptedLabel?: string;
  } | null>(null);
  const [deviceInfo, setDeviceInfo] = useState<MobileDeviceIdentity | null>(null);
  const [infoMsg, setInfoMsg] = useState('');

  // Forgot Password
  const [forgotEmail, setForgotEmail] = useState('');

  // 2FA OTP State
  const [tempToken, setTempToken] = useState('');
  const [maskedEmail, setMaskedEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpMessage, setOtpMessage] = useState('');
  const [resendTimer, setResendTimer] = useState(0);
  const [resending, setResending] = useState(false);

  useEffect(() => {
    if (user) {
      router.replace('/');
    }
  }, [user, router]);

  useEffect(() => {
    getStorageItem(REMEMBER_EMAIL_KEY).then((saved) => {
      if (saved) {
        setEmail(saved);
        setRememberEmail(true);
      }
    });
    getDeviceIdentity().then(setDeviceInfo).catch(() => {});
  }, []);

  useEffect(() => {
    if (step !== 'otp' || resendTimer <= 0) return;
    const id = setInterval(() => {
      setResendTimer((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(id);
  }, [step, resendTimer]);

  useEffect(() => {
    if (step === 'otp') {
      setTimeout(() => otpInputRef.current?.focus(), 120);
    }
  }, [step]);

  const handleLogin = async () => {
    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setError(t('Please enter both email and password.'));
      return;
    }
    setError('');
    setLockAlert(null);
    setInfoMsg('');
    setLoading(true);

    try {
      if (rememberEmail) {
        await setStorageItem(REMEMBER_EMAIL_KEY, cleanEmail);
      } else {
        await removeStorageItem(REMEMBER_EMAIL_KEY);
      }

      const dev = deviceInfo || (await getDeviceIdentity().catch(() => null));
      const res = await apiFetch('/auth', {
        method: 'POST',
        body: JSON.stringify({
          email: cleanEmail,
          password,
          client_type: dev?.clientType || (Platform.OS === 'web' ? 'web' : 'mobile'),
          device_id: dev?.deviceId || '',
          device_name: dev?.deviceName || '',
          device_brand: dev?.deviceBrand || '',
          device_model: dev?.deviceModel || '',
          os_name: dev?.osName || Platform.OS,
          os_version: dev?.osVersion || '',
          app_version: dev?.appVersion || '',
        }),
      });

      if (res.success && res.requires_2fa) {
        setTempToken(res.temp_token);
        setMaskedEmail(res.email_masked || cleanEmail);
        setOtpMessage(res.message || t('Enter the 6-digit verification code sent to your email.'));
        setOtpCode(res.dev_otp_hint || '');
        setResendTimer(60);
        setStep('otp');
      } else if (res.success && res.token) {
        await login(res.token, res.session_id || null);
        triggerPostLoginReveal();
        router.replace('/');
      } else if ((res.error_code || res.code) === 'DEVICE_LOCKED' || (res.error_code || res.code) === 'DEVICE_BLOCKED') {
        setLockAlert({
          code: String(res.error_code || res.code),
          message: String(res.error || t('This device is not authorized for your account.')),
          boundLabel: res.bound_device?.device_label,
          attemptedLabel:
            res.attempted_device?.device_label ||
            (dev?.deviceName ? `${dev.deviceName}${dev.shortDeviceId ? ` (${dev.shortDeviceId})` : ''}` : undefined),
        });
        setError('');
      } else {
        setError(t(res.error || 'Invalid credentials.'));
      }
    } catch (err: any) {
      setError(err?.message || t('Unable to connect to the server. Please check your internet connection.'));
    } finally {
      setLoading(false);
    }
  };

  const handleForgotSubmit = async () => {
    const clean = forgotEmail.trim();
    if (!clean) {
      setError(t('Please enter your email address.'));
      return;
    }
    setError('');
    setInfoMsg('');
    setLoading(true);

    try {
      const res = await apiFetch('/reset-password', {
        method: 'POST',
        body: JSON.stringify({ action: 'request_reset', email: clean }),
      });
      if (res.success) {
        setInfoMsg(res.message || t('Password reset link sent to your email.'));
      } else {
        setError(res.error || t('Failed to request password reset.'));
      }
    } catch (err: any) {
      setError(err?.message || t('Unable to connect to the server.'));
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async () => {
    const cleaned = otpCode.replace(/[^0-9]/g, '').trim();
    if (cleaned.length < 6) {
      setError(t('Please enter the 6-digit OTP code.'));
      return;
    }
    setError('');
    setLockAlert(null);
    setLoading(true);

    try {
      const dev = deviceInfo || (await getDeviceIdentity().catch(() => null));
      const res = await apiFetch('/auth', {
        method: 'POST',
        body: JSON.stringify({
          action: 'verify_otp',
          temp_token: tempToken,
          otp_code: cleaned,
          client_type: dev?.clientType || (Platform.OS === 'web' ? 'web' : 'mobile'),
          device_id: dev?.deviceId || '',
          device_name: dev?.deviceName || '',
          device_brand: dev?.deviceBrand || '',
          device_model: dev?.deviceModel || '',
          os_name: dev?.osName || Platform.OS,
          os_version: dev?.osVersion || '',
          app_version: dev?.appVersion || '',
        }),
      });

      if (res.success && res.token) {
        await login(res.token, res.session_id || null);
        triggerPostLoginReveal();
        router.replace('/');
      } else if ((res.error_code || res.code) === 'DEVICE_LOCKED' || (res.error_code || res.code) === 'DEVICE_BLOCKED') {
        setLockAlert({
          code: String(res.error_code || res.code),
          message: String(res.error || t('This device is not authorized for your account.')),
          boundLabel: res.bound_device?.device_label,
          attemptedLabel:
            res.attempted_device?.device_label ||
            (dev?.deviceName ? `${dev.deviceName}${dev.shortDeviceId ? ` (${dev.shortDeviceId})` : ''}` : undefined),
        });
        setError('');
      } else {
        setError(res.error || t('Invalid or expired OTP.'));
      }
    } catch (err: any) {
      setError(err?.message || t('Verification failed.'));
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (resendTimer > 0 || resending) return;
    setResending(true);
    setError('');
    try {
      const res = await apiFetch('/auth', {
        method: 'POST',
        body: JSON.stringify({
          action: 'resend_otp',
          temp_token: tempToken,
        }),
      });
      if (res.success) {
        setResendTimer(60);
        notify('OTP Sent', res.message || 'A new verification code was sent to your email.');
      } else {
        setError(res.error || t('Could not resend OTP.'));
      }
    } catch {
      setError(t('Failed to resend OTP.'));
    } finally {
      setResending(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
      >
        <ScrollView
          contentContainerStyle={{
            flexGrow: 1,
            justifyContent: 'center',
            paddingHorizontal: 20,
            paddingVertical: 16,
            gap: 16,
          }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Minimal Top Utility Strip */}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 999,
                backgroundColor: colors.card,
                borderWidth: 1,
                borderColor: colors.border,
              }}
            >
              <ShieldCheck size={13} color={colors.accent} />
              <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted, letterSpacing: 0.2 }}>
                {t('Enterprise Access')}
              </Text>
            </View>
            <LanguageSwitcher variant="pill" />
          </View>

          {/* Editorial Bauhaus Identity Lockup */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingTop: 6, paddingBottom: 2 }}>
            <BauhausLogo size={54} framed />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontSize: 24, fontWeight: '800', color: colors.text, letterSpacing: -0.7 }}>
                {t('Dhurandhar ERP')}
              </Text>
              <Text style={{ fontSize: 12.5, color: colors.textMuted, lineHeight: 17 }}>
                {t('Unified Mobile Suite • CRM, HRMS, Inventory & Accounting')}
              </Text>
            </View>
          </View>

          {/* Main Authentication Card */}
          <Card accentColor={step === 'otp' ? colors.success : colors.primary} style={{ gap: 14, padding: 18 }}>
            {/* Card Step Header */}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text, letterSpacing: -0.4 }}>
                  {step === 'otp'
                    ? t('2-Step Email Verification')
                    : step === 'forgot'
                    ? t('Reset Workspace Access')
                    : t('Sign In')}
                </Text>
                <Text style={{ fontSize: 12, color: colors.textMuted }}>
                  {t('Enter your registered company credentials to continue.')}
                </Text>
              </View>
              <Badge label={step === 'otp' ? 'Step 2 of 2' : 'Multi-Tenant'} tone={step === 'otp' ? 'success' : 'info'} />
            </View>

            {lockAlert ? (
              <View
                style={{
                  gap: 6,
                  padding: 12,
                  borderRadius: 12,
                  backgroundColor: colors.dangerBg,
                  borderWidth: 1,
                  borderColor: colors.dangerBorder,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                  <ShieldAlert size={16} color={colors.danger} />
                  <Text style={{ fontSize: 13, fontWeight: '800', color: colors.danger, flex: 1 }}>
                    {lockAlert.code === 'DEVICE_BLOCKED'
                      ? t('Device Blocked by Administrator')
                      : t('Strict Device Lock Active')}
                  </Text>
                </View>
                <Text style={{ fontSize: 12, color: colors.danger, lineHeight: 17 }}>
                  {lockAlert.message}
                </Text>
                {lockAlert.boundLabel ? (
                  <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.text }}>
                    {t('Registered Device')}: {lockAlert.boundLabel}
                  </Text>
                ) : null}
                {lockAlert.attemptedLabel ? (
                  <Text style={{ fontSize: 11.5, fontWeight: '600', color: colors.textMuted }}>
                    {t('This Device')}: {lockAlert.attemptedLabel}
                  </Text>
                ) : null}
                <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 2 }}>
                  {t('Ask your Administrator to reset your bound device under Tracking -> User Info.')}
                </Text>
              </View>
            ) : error ? (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  padding: 10,
                  borderRadius: 10,
                  backgroundColor: colors.dangerBg,
                  borderWidth: 1,
                  borderColor: colors.dangerBorder,
                }}
              >
                <AlertCircle size={15} color={colors.danger} />
                <Text style={{ flex: 1, fontSize: 12, color: colors.danger, fontWeight: '600' }}>
                  {error}
                </Text>
              </View>
            ) : null}

            {infoMsg ? (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  padding: 10,
                  borderRadius: 10,
                  backgroundColor: colors.successBg,
                  borderWidth: 1,
                  borderColor: colors.successBorder,
                }}
              >
                <CheckCircle2 size={15} color={colors.success} />
                <Text style={{ flex: 1, fontSize: 12, color: colors.success, fontWeight: '600' }}>
                  {infoMsg}
                </Text>
              </View>
            ) : null}

            {step === 'login' ? (
              <>
                <FieldInput
                  label="Email Address"
                  value={email}
                  onChangeText={(txt) => {
                    setEmail(txt);
                    if (error) setError('');
                  }}
                  placeholder="name@company.com"
                  autoCapitalize="none"
                  autoCorrect={false}
                  spellCheck={false}
                  autoComplete="email"
                  textContentType="emailAddress"
                  keyboardType="email-address"
                  returnKeyType="next"
                  onSubmitEditing={() => passwordInputRef.current?.focus()}
                  rightSlot={<Mail size={16} color={colors.textSubtle} />}
                />

                <View style={{ gap: 6 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={{ fontSize: 11, fontWeight: '700', letterSpacing: 0.65, textTransform: 'uppercase', color: colors.textMuted }}>
                      {t('Password')}
                    </Text>
                    <TouchableOpacity
                      onPress={() => {
                        setForgotEmail(email.trim());
                        setError('');
                        setInfoMsg('');
                        setStep('forgot');
                      }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '700', color: colors.accent }}>
                        {t('Forgot Password?')}
                      </Text>
                    </TouchableOpacity>
                  </View>
                  <FieldInput
                    ref={passwordInputRef}
                    value={password}
                    onChangeText={(txt) => {
                      setPassword(txt);
                      if (error) setError('');
                    }}
                    placeholder="Enter your password"
                    enableSpeech={false} secureTextEntry={!showPassword}
                    autoComplete="password"
                    textContentType="password"
                    returnKeyType="done"
                    onSubmitEditing={handleLogin}
                    rightSlot={
                      <TouchableOpacity
                        onPress={() => setShowPassword((v) => !v)}
                        accessibilityLabel={showPassword ? t('Hide password') : t('Show password')}
                      >
                        {showPassword ? (
                          <EyeOff size={18} color={colors.textSubtle} />
                        ) : (
                          <Eye size={18} color={colors.textSubtle} />
                        )}
                      </TouchableOpacity>
                    }
                  />
                </View>

                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ fontSize: 12.5, color: colors.textMuted, fontWeight: '500' }}>
                    {t('Remember my work email')}
                  </Text>
                  <Switch value={rememberEmail} onValueChange={setRememberEmail} />
                </View>

                <Button
                  title="Sign In"
                  onPress={handleLogin}
                  loading={loading}
                  icon={<ArrowRight size={16} color={colors.primaryText} />}
                />
              </>
            ) : step === 'forgot' ? (
              <>
                <Text style={{ fontSize: 12, color: colors.textMuted, lineHeight: 18 }}>
                  {t('Enter your registered email and we will send a secure reset link.')}
                </Text>

                <FieldInput
                  label="Email Address"
                  value={forgotEmail}
                  onChangeText={(txt) => {
                    setForgotEmail(txt);
                    if (error) setError('');
                  }}
                  placeholder="name@company.com"
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="email"
                  textContentType="emailAddress"
                  keyboardType="email-address"
                  returnKeyType="done"
                  onSubmitEditing={handleForgotSubmit}
                  rightSlot={<Mail size={16} color={colors.textSubtle} />}
                />

                <Button
                  title="Send Reset Link"
                  onPress={handleForgotSubmit}
                  loading={loading}
                  icon={<KeyRound size={15} color={colors.primaryText} />}
                />

                <Button
                  title="Back to Sign In"
                  variant="outline"
                  onPress={() => {
                    setError('');
                    setInfoMsg('');
                    setStep('login');
                  }}
                  icon={<ArrowLeft size={14} color={colors.text} />}
                />
              </>
            ) : (
              <>
                <View
                  style={{
                    padding: 10,
                    borderRadius: 10,
                    backgroundColor: colors.cardMuted,
                    borderWidth: 1,
                    borderColor: colors.border,
                    gap: 2,
                  }}
                >
                  <Text style={{ fontSize: 11, color: colors.textMuted, fontWeight: '600' }}>
                    {t('Verification sent to')}
                  </Text>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                    {maskedEmail || email}
                  </Text>
                  <Text style={{ fontSize: 11.5, color: colors.textSubtle, marginTop: 2 }}>
                    {otpMessage}
                  </Text>
                </View>

                <FieldInput
                  ref={otpInputRef}
                  label="6-Digit Verification Code"
                  value={otpCode}
                  onChangeText={(txt) => {
                    setOtpCode(txt.replace(/[^0-9]/g, '').slice(0, 6));
                    if (error) setError('');
                  }}
                  placeholder="••••••"
                  keyboardType="number-pad"
                  autoComplete="sms-otp"
                  textContentType="oneTimeCode"
                  returnKeyType="done"
                  onSubmitEditing={handleVerifyOtp}
                  maxLength={6}
                  style={{ letterSpacing: 8, fontWeight: '800', fontSize: 20, textAlign: 'center' }}
                />

                <Button
                  title="Verify & Continue"
                  onPress={handleVerifyOtp}
                  loading={loading}
                  icon={<CheckCircle2 size={16} color={colors.primaryText} />}
                />

                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Button
                    title="Back"
                    variant="outline"
                    style={{ flex: 1 }}
                    onPress={() => {
                      setStep('login');
                      setOtpCode('');
                      setError('');
                    }}
                    icon={<ArrowLeft size={14} color={colors.text} />}
                  />
                  <Button
                    title={
                      resending
                        ? t('Sending...')
                        : resendTimer > 0
                        ? `${t('Resend')} (${resendTimer}s)`
                        : t('Resend OTP')
                    }
                    variant="outline"
                    style={{ flex: 1.3 }}
                    onPress={handleResendOtp}
                    disabled={resending || resendTimer > 0}
                    icon={<RefreshCw size={14} color={colors.text} />}
                  />
                </View>
              </>
            )}
          </Card>

          {/* Crisp Device Guard Verification Footer */}
          <Card style={{ padding: 12, gap: 6, backgroundColor: colors.card }}>
            {deviceInfo?.deviceId ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <ShieldCheck size={15} color={colors.accent} />
                <Text style={{ fontSize: 12, color: colors.text, fontWeight: '700', flex: 1 }} numberOfLines={1}>
                  {t('Strict Device Lock Active')} • {deviceInfo.deviceName}
                  {deviceInfo.shortDeviceId ? ` (${deviceInfo.shortDeviceId})` : ''}
                </Text>
              </View>
            ) : (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Smartphone size={14} color={colors.textSubtle} />
                <Text style={{ fontSize: 12, color: colors.textMuted, fontWeight: '600' }}>
                  {t('Powered by SAR Cryptographic Engine')}
                </Text>
              </View>
            )}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: 4, borderTopWidth: 1, borderTopColor: colors.borderSubtle }}>
              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: colors.accent }} />
              <Text style={{ fontSize: 10.5, fontWeight: '700', letterSpacing: 0.5, textTransform: 'uppercase', color: colors.textSubtle }}>
                {t('Powered by SAR Cryptographic Engine')}
              </Text>
            </View>
          </Card>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
