import React, { useState, useEffect, useId, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Mail,
  Lock,
  AlertCircle,
  ArrowRight,
  ArrowLeft,
  Eye,
  EyeOff,
  ShieldCheck,
  Loader2,
  CheckCircle2,
  KeyRound,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { basePath, apiBaseUrl } from '../utils/env.js';
import { useSettings } from '../components/SettingsContext';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../i18n/I18nContext';
import AuthSplitShell, { BrandMarkSvg } from '../components/auth/AuthSplitShell';
import SeoMeta from '../components/SeoMeta';
import { Button, Input } from '../components/ui';

const REMEMBER_EMAIL_KEY = 'crm_remember_email';

const Login = () => {
  const navigate = useNavigate();
  const { settings, saasVisibility, refetchSettings } = useSettings();
  const { login: authLogin } = useAuth();
  const showTrial = Boolean(saasVisibility?.public_trial_visible);
  const showPricing = Boolean(saasVisibility?.public_pricing_visible);
  const { t } = useI18n();

  const uid = useId();
  const emailId = `${uid}-email`;
  const emailHintId = `${uid}-email-hint`;
  const emailErrId = `${uid}-email-err`;
  const passwordId = `${uid}-password`;
  const passwordErrId = `${uid}-password-err`;
  const toggleWarnId = `${uid}-toggle-warn`;
  const rememberId = `${uid}-remember`;
  const forgotEmailId = `${uid}-forgot-email`;
  const forgotHintId = `${uid}-forgot-hint`;
  const forgotErrId = `${uid}-forgot-err`;
  const otpId = `${uid}-otp`;
  const otpHintId = `${uid}-otp-hint`;
  const otpErrId = `${uid}-otp-err`;

  const stepHeadingRef = useRef(null);
  const emailRef = useRef(null);
  const passwordRef = useRef(null);
  const forgotEmailRef = useRef(null);
  const otpRef = useRef(null);
  const announcerTimerRef = useRef(null);

  const [showLoader, setShowLoader] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [liveAnnouncement, setLiveAnnouncement] = useState('');

  // Form states
  const [email, setEmail] = useState(() => localStorage.getItem(REMEMBER_EMAIL_KEY) || '');
  const [password, setPassword] = useState('');
  const [rememberEmail, setRememberEmail] = useState(() => Boolean(localStorage.getItem(REMEMBER_EMAIL_KEY)));
  const [showPassword, setShowPassword] = useState(false);

  // Per-field post-interaction validation states (mirroring :user-invalid semantics)
  const [fieldInvalid, setFieldInvalid] = useState({
    email: false,
    password: false,
    forgotEmail: false,
    otp: false,
  });

  // Forgot Password state
  const [isForgotPassword, setIsForgotPassword] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotSuccess, setForgotSuccess] = useState('');

  // 2-Step Verification (Email OTP) state
  const [is2FA, setIs2FA] = useState(false);
  const [tempToken, setTempToken] = useState('');
  const [maskedEmail, setMaskedEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [resendTimer, setResendTimer] = useState(0);
  const [resendLoading, setResendLoading] = useState(false);
  const [resendSuccess, setResendSuccess] = useState('');
  const [emailWarning, setEmailWarning] = useState('');

  const announcePolite = (msg) => {
    if (announcerTimerRef.current) clearTimeout(announcerTimerRef.current);
    setLiveAnnouncement('');
    announcerTimerRef.current = setTimeout(() => {
      setLiveAnnouncement(msg);
    }, 350);
  };

  useEffect(() => {
    return () => {
      if (announcerTimerRef.current) clearTimeout(announcerTimerRef.current);
    };
  }, []);

  useEffect(() => {
    let interval = null;
    if (is2FA && resendTimer > 0) {
      interval = setInterval(() => {
        setResendTimer((prev) => Math.max(0, prev - 1));
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [is2FA, resendTimer]);

  // Move focus cleanly to the step heading or input when changing auth steps
  useEffect(() => {
    if (is2FA) {
      setTimeout(() => otpRef.current?.focus(), 40);
    } else if (isForgotPassword) {
      setTimeout(() => forgotEmailRef.current?.focus(), 40);
    }
  }, [is2FA, isForgotPassword]);

  const syncFieldBlur = (key, inputEl, hasValue) => {
    if (!inputEl) return;
    if (!hasValue && !inputEl.matches?.(':user-invalid')) return;
    const valid = inputEl.validity?.valid ?? Boolean(hasValue);
    setFieldInvalid((prev) => ({ ...prev, [key]: !valid }));
    if (!valid) {
      inputEl.classList.add('user-invalid-fallback');
      inputEl.classList.remove('user-valid-fallback');
    } else {
      inputEl.classList.remove('user-invalid-fallback');
      inputEl.classList.add('user-valid-fallback');
    }
  };

  const clearFieldOnEdit = (key, inputEl) => {
    setFieldInvalid((prev) => (prev[key] ? { ...prev, [key]: false } : prev));
    inputEl?.classList.remove('user-invalid-fallback');
  };

  const handleForgotSubmit = (e) => {
    e.preventDefault();
    const el = forgotEmailRef.current;
    const isValid = el ? el.checkValidity() : Boolean(forgotEmail.trim());
    if (!isValid) {
      setFieldInvalid((prev) => ({ ...prev, forgotEmail: true }));
      el?.classList.add('user-invalid-fallback');
      el?.focus();
      announcePolite(t('Enter an email address in the format name@company.com.'));
      return;
    }

    setError('');
    setForgotSuccess('');
    setLoading(true);

    fetch(`${apiBaseUrl}/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'request_reset', email: forgotEmail.trim() }),
    })
      .then((res) => res.json())
      .then((data) => {
        if (data.success) {
          const msg = data.message || t('Password reset link sent to your email.');
          setForgotSuccess(msg);
          setForgotEmail('');
          announcePolite(msg);
        } else {
          const errMsg = data.error || t('Failed to request password reset.');
          setError(errMsg);
          announcePolite(errMsg);
        }
      })
      .catch(() => {
        const msg = t('Unable to connect to the authentication server.');
        setError(msg);
        announcePolite(msg);
      })
      .finally(() => setLoading(false));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const emailEl = emailRef.current;
    const passEl = passwordRef.current;
    const emailValid = emailEl ? emailEl.checkValidity() : Boolean(email.trim());
    const passValid = passEl ? passEl.checkValidity() : Boolean(password);

    if (!emailValid || !passValid) {
      setFieldInvalid((prev) => ({
        ...prev,
        email: !emailValid,
        password: !passValid,
      }));
      if (!emailValid) {
        emailEl?.classList.add('user-invalid-fallback');
        emailEl?.focus();
        announcePolite(t('Enter an email address in the format name@company.com.'));
      } else {
        passEl?.classList.add('user-invalid-fallback');
        passEl?.focus();
        announcePolite(t('Please enter your password.'));
      }
      return;
    }

    setError('');
    setLoading(true);

    if (rememberEmail) {
      localStorage.setItem(REMEMBER_EMAIL_KEY, email.trim());
    } else {
      localStorage.removeItem(REMEMBER_EMAIL_KEY);
    }

    fetch(`${apiBaseUrl}/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.trim(), password }),
    })
      .then((res) => res.json())
      .then((data) => {
        if (data.success && data.requires_2fa) {
          setIs2FA(true);
          setTempToken(data.temp_token);
          setMaskedEmail(data.email_masked);
          setEmailWarning(data.email_warning || '');
          setOtpCode(data.dev_otp_hint || '');
          setResendTimer(60);
          setLoading(false);
          announcePolite(t('2-Step Verification code sent.'));
          return;
        }

        if (data.success && data.token) {
          authLogin(data.token, data.session_id).then(() => {
            refetchSettings().then(() => {
              setShowLoader(true);
              setTimeout(() => {
                navigate('/');
              }, 900);
            });
          });
        } else {
          const errMsg = data.error || t('Invalid email or password.');
          setError(errMsg);
          setLoading(false);
          announcePolite(errMsg);
        }
      })
      .catch((err) => {
        console.error('Login error:', err);
        const msg = t('Unable to connect to the authentication server.');
        setError(msg);
        setLoading(false);
        announcePolite(msg);
      });
  };

  const handleVerifyOtp = (e) => {
    e.preventDefault();
    const cleaned = otpCode.trim();
    if (cleaned.length !== 6) {
      setFieldInvalid((prev) => ({ ...prev, otp: true }));
      otpRef.current?.classList.add('user-invalid-fallback');
      otpRef.current?.focus();
      announcePolite(t('Please enter the complete 6-digit verification code.'));
      return;
    }

    setError('');
    setLoading(true);

    fetch(`${apiBaseUrl}/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'verify_otp',
        temp_token: tempToken,
        otp_code: cleaned,
      }),
    })
      .then((res) => res.json())
      .then((data) => {
        if (data.success && data.token) {
          authLogin(data.token, data.session_id).then(() => {
            refetchSettings().then(() => {
              setShowLoader(true);
              setTimeout(() => {
                navigate('/');
              }, 900);
            });
          });
        } else {
          const errMsg = data.error || t('Invalid verification code.');
          setError(errMsg);
          setLoading(false);
          announcePolite(errMsg);
        }
      })
      .catch((err) => {
        console.error('OTP error:', err);
        const msg = t('Unable to connect to the authentication server.');
        setError(msg);
        setLoading(false);
        announcePolite(msg);
      });
  };

  const handleResendOtp = () => {
    if (resendTimer > 0 || resendLoading) return;
    setResendLoading(true);
    setError('');
    setResendSuccess('');

    fetch(`${apiBaseUrl}/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'resend_otp', temp_token: tempToken }),
    })
      .then((res) => res.json())
      .then((data) => {
        if (data.success) {
          const msg = data.message || t('A fresh verification code was sent to your email.');
          setResendSuccess(msg);
          setResendTimer(60);
          announcePolite(msg);
        } else {
          setError(data.error || t('Failed to resend code.'));
        }
      })
      .catch(() => setError(t('Failed to resend verification code.')))
      .finally(() => setResendLoading(false));
  };

  const customLogo = settings?.logo_url
    ? `${apiBaseUrl}/${settings.logo_url.replace(/^\/?api\//, '')}`
    : null;

  // Crisp workspace handoff splash after successful authentication
  if (showLoader) {
    return (
      <AuthSplitShell>
        <div className="bg-white border border-neutral-200/90 rounded-2xl shadow-lg p-8 text-center">
          <div className="mx-auto mb-5 h-16 w-16 rounded-2xl bg-neutral-50 border border-neutral-200 flex items-center justify-center p-2.5 shadow-2xs">
            {customLogo ? (
              <img src={customLogo} alt="Workspace Logo" className="max-h-full max-w-full object-contain" />
            ) : (
              <BrandMarkSvg className="h-11 w-11" />
            )}
          </div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold mb-3">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>{t('Authenticated')}</span>
          </div>
          <h2 className="text-xl font-bold tracking-tight text-neutral-900">
            {settings?.software_name || t('Loading Workspace...')}
          </h2>
          <p className="mt-1.5 text-xs text-neutral-500">
            {settings?.title || t('Preparing your dashboard session')}
          </p>
        </div>
      </AuthSplitShell>
    );
  }

  const currentStepTitle = is2FA
    ? t('Two-Step Verification')
    : isForgotPassword
    ? t('Reset Workspace Access')
    : t('Sign in to your account');

  const currentStepSubtitle = is2FA
    ? t('Enter the 6-digit security code dispatched to your verified inbox.')
    : isForgotPassword
    ? t('Enter your registered email and we will send a secure reset link.')
    : t('Enter your organizational credentials to access your workspace.');

  return (
    <AuthSplitShell>
      <SeoMeta
        canonicalPath="/login"
        title="Sign In — SAR Workforce ERP"
        description="Sign in to your SAR Workforce ERP workspace or launch a 14-day free trial."
      />
      {/* Polite screen-reader live region for accessible error announcements */}
      <div role="status" aria-live="polite" className="visually-hidden">
        {liveAnnouncement}
      </div>

      <section
        aria-label={currentStepTitle}
        className="bg-white border border-[#E4E4E7] rounded-xl shadow-[0_4px_20px_-4px_rgba(24,24,27,0.06)] overflow-hidden"
      >
        {/* Top Cobalt & Ink Accent Hairline */}
        <div className="h-1 w-full bg-gradient-to-r from-[#09090B] via-[#1D4ED8] to-[#059669]" />

        <div className="p-6 sm:p-7">
          {/* Card Heading */}
          <div className="mb-5">
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#EFF6FF] text-[#1D4ED8] font-headline text-[10.5px] font-bold uppercase tracking-wider">
                {is2FA ? (
                  <>
                    <ShieldCheck className="h-3 w-3 text-emerald-600" />
                    <span>{t('Step 2 of 2')}</span>
                  </>
                ) : isForgotPassword ? (
                  <>
                    <KeyRound className="h-3 w-3 text-[#1D4ED8]" />
                    <span>{t('Account Recovery')}</span>
                  </>
                ) : (
                  <>
                    <span className="w-1.5 h-1.5 rounded-full bg-[#1D4ED8]" />
                    <span>{t('Workspace Sign In')}</span>
                  </>
                )}
              </span>

              {settings?.logo_url ? (
                <img
                  src={`${basePath}/sarlogoremovebg.png`}
                  alt="SAR"
                  className="h-4 object-contain opacity-75"
                />
              ) : null}
            </div>

            <h2
              ref={stepHeadingRef}
              tabIndex={-1}
              className="font-headline text-2xl font-bold tracking-tight text-[#18181B] outline-none"
            >
              {currentStepTitle}
            </h2>
            <p className="mt-1 text-[13px] text-[#52525B] leading-relaxed">
              {currentStepSubtitle}
            </p>
          </div>

          {/* Server / Auth Alerts */}
          {error && (
            <div
              role="alert"
              className="mb-5 rounded-xl border border-red-200 bg-red-50/90 px-3.5 py-2.5 text-xs text-red-800 flex items-start gap-2.5"
            >
              <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="font-medium leading-relaxed">{error}</span>
            </div>
          )}

          {forgotSuccess && (
            <div
              role="status"
              className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50/90 px-3.5 py-2.5 text-xs text-emerald-800 flex items-start gap-2.5"
            >
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="font-medium leading-relaxed">{forgotSuccess}</span>
            </div>
          )}

          {resendSuccess && (
            <div
              role="status"
              className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50/90 px-3.5 py-2.5 text-xs text-emerald-800 flex items-start gap-2.5"
            >
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="font-medium leading-relaxed">{resendSuccess}</span>
            </div>
          )}

          {/* STEP 2: 2-Step Email OTP Form */}
          {is2FA ? (
            <form onSubmit={handleVerifyOtp} method="POST" noValidate className="space-y-5">
              <div className="rounded-xl bg-neutral-50 border border-neutral-200/80 px-3.5 py-3 flex items-center gap-3">
                <div className="h-9 w-9 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-neutral-500">
                    {t('Verification sent to')}
                  </div>
                  <div className="text-xs font-bold text-neutral-900 truncate">{maskedEmail}</div>
                </div>
              </div>

              {emailWarning && (
                <div className="text-[11.5px] p-2.5 bg-amber-50 border border-amber-200 text-amber-800 rounded-xl leading-relaxed">
                  {emailWarning}
                </div>
              )}

              <div className="auth-field">
                <label
                  htmlFor={otpId}
                  className="block text-xs font-semibold text-neutral-800 mb-1"
                >
                  {t('Enter 6-Digit Code')} <span aria-hidden="true" className="text-red-500">*</span>
                </label>
                <span id={otpHintId} className="block text-[11px] text-neutral-500 mb-2">
                  {t('Code expires in 10 minutes')}
                </span>
                <Input
                  ref={otpRef}
                  id={otpId}
                  name="otp"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  enterKeyHint="done"
                  maxLength={6}
                  pattern="\d{6}"
                  required
                  placeholder="••••••"
                  value={otpCode}
                  aria-invalid={fieldInvalid.otp ? 'true' : 'false'}
                  aria-describedby={fieldInvalid.otp ? `${otpHintId} ${otpErrId}` : otpHintId}
                  onChange={(e) => {
                    const cleaned = e.target.value.replace(/[^0-9]/g, '').slice(0, 6);
                    setOtpCode(cleaned);
                    clearFieldOnEdit('otp', e.target);
                  }}
                  onBlur={(e) => syncFieldBlur('otp', e.target, otpCode)}
                  className="auth-input h-12 text-center text-xl font-mono tracking-[0.42em] font-bold bg-neutral-50 border-neutral-300 focus-visible:border-neutral-900 rounded-xl"
                />
                <div id={otpErrId} className="auth-field-error">
                  <span role="img" aria-label={t('Error')}>!</span>
                  <span>{t('Please enter the complete 6-digit verification code.')}</span>
                </div>
              </div>

              <Button
                type="submit"
                disabled={loading}
                className="w-full min-h-[46px] text-sm font-semibold bg-neutral-900 hover:bg-neutral-800 text-white rounded-xl shadow-sm flex items-center justify-center gap-2 cursor-pointer transition-all"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>{t('Verifying...')}</span>
                  </>
                ) : (
                  <>
                    <span>{t('Verify & Sign In')}</span>
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </Button>

              <div className="pt-1 flex items-center justify-between gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setIs2FA(false);
                    setError('');
                    setResendSuccess('');
                  }}
                  className="text-neutral-600 hover:text-neutral-900 font-medium inline-flex items-center gap-1.5 cursor-pointer py-1"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>{t('Use another account')}</span>
                </button>

                <button
                  type="button"
                  disabled={resendTimer > 0 || resendLoading}
                  onClick={handleResendOtp}
                  className={`inline-flex items-center gap-1.5 font-semibold py-1 ${
                    resendTimer > 0 || resendLoading
                      ? 'text-neutral-400 cursor-not-allowed'
                      : 'text-blue-600 hover:text-blue-800 cursor-pointer'
                  }`}
                >
                  <RefreshCw className={`h-3 w-3 ${resendLoading ? 'animate-spin' : ''}`} />
                  <span>
                    {resendLoading
                      ? t('Sending new code...')
                      : resendTimer > 0
                      ? `${t('Resend code in')} ${resendTimer}s`
                      : t('Resend code')}
                  </span>
                </button>
              </div>
            </form>
          ) : isForgotPassword ? (
            /* FORGOT PASSWORD FORM */
            <form onSubmit={handleForgotSubmit} method="POST" noValidate className="space-y-4">
              <div className="auth-field">
                <label
                  htmlFor={forgotEmailId}
                  className="block text-xs font-semibold text-neutral-800 mb-1"
                >
                  {t('Email Address')} <span aria-hidden="true" className="text-red-500">*</span>
                </label>
                <span id={forgotHintId} className="block text-[11px] text-neutral-500 mb-1.5">
                  {t('Format: name@company.com')}
                </span>
                <div className="relative">
                  <Mail
                    className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-neutral-400 pointer-events-none"
                    aria-hidden="true"
                  />
                  <Input
                    ref={forgotEmailRef}
                    id={forgotEmailId}
                    name="email"
                    type="email"
                    autoComplete="username"
                    spellCheck={false}
                    autoCorrect="off"
                    autoCapitalize="none"
                    enterKeyHint="done"
                    required
                    placeholder="name@company.com"
                    value={forgotEmail}
                    aria-invalid={fieldInvalid.forgotEmail ? 'true' : 'false'}
                    aria-describedby={
                      fieldInvalid.forgotEmail ? `${forgotHintId} ${forgotErrId}` : forgotHintId
                    }
                    onChange={(e) => {
                      setForgotEmail(e.target.value);
                      clearFieldOnEdit('forgotEmail', e.target);
                    }}
                    onBlur={(e) => syncFieldBlur('forgotEmail', e.target, forgotEmail)}
                    className="auth-input pl-10 min-h-[46px] bg-white border-neutral-300 rounded-xl focus-visible:border-neutral-900"
                  />
                </div>
                <div id={forgotErrId} className="auth-field-error">
                  <span role="img" aria-label={t('Error')}>!</span>
                  <span>{t('Enter an email address in the format name@company.com.')}</span>
                </div>
              </div>

              <Button
                type="submit"
                disabled={loading}
                className="w-full min-h-[46px] text-sm font-semibold bg-neutral-900 hover:bg-neutral-800 text-white rounded-xl shadow-sm cursor-pointer transition-all"
              >
                {loading ? (
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>{t('Sending link...')}</span>
                  </span>
                ) : (
                  t('Send Reset Link')
                )}
              </Button>

              <button
                type="button"
                onClick={() => {
                  setIsForgotPassword(false);
                  setError('');
                  setForgotSuccess('');
                  setTimeout(() => emailRef.current?.focus(), 40);
                }}
                className="w-full text-xs font-semibold text-neutral-600 hover:text-neutral-900 flex items-center justify-center gap-1.5 pt-1 py-2 cursor-pointer transition-colors"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>{t('Back to Sign In')}</span>
              </button>
            </form>
          ) : (
            /* STEP 1: SIGN IN FORM */
            <form onSubmit={handleSubmit} method="POST" noValidate className="space-y-4">
              {/* Email Input */}
              <div className="auth-field">
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor={emailId}
                    className="font-headline text-[11px] font-bold uppercase tracking-wider text-[#71717A]"
                  >
                    {t('Email Address')} <span aria-hidden="true" className="text-red-600">*</span>
                  </label>
                  <span id={emailHintId} className="text-[11px] text-[#71717A]">
                    {t('Format: name@company.com')}
                  </span>
                </div>
                <div className="relative">
                  <Mail
                    className="absolute left-1 top-1/2 -translate-y-1/2 h-4 w-4 text-[#71717A] pointer-events-none"
                    aria-hidden="true"
                  />
                  <Input
                    ref={emailRef}
                    id={emailId}
                    name="email"
                    type="email"
                    autoComplete="username"
                    spellCheck={false}
                    autoCorrect="off"
                    autoCapitalize="none"
                    enterKeyHint="next"
                    required
                    autoFocus={!email}
                    placeholder="name@company.com"
                    value={email}
                    aria-invalid={fieldInvalid.email ? 'true' : 'false'}
                    aria-describedby={
                      fieldInvalid.email ? `${emailHintId} ${emailErrId}` : emailHintId
                    }
                    onChange={(e) => {
                      setEmail(e.target.value);
                      clearFieldOnEdit('email', e.target);
                    }}
                    onBlur={(e) => syncFieldBlur('email', e.target, email)}
                    className="auth-input pl-7 h-10 text-sm focus-visible:border-[#1D4ED8]"
                  />
                </div>
                <div id={emailErrId} className="auth-field-error">
                  <span role="img" aria-label={t('Error')}>!</span>
                  <span>{t('Enter an email address in the format name@company.com.')}</span>
                </div>
              </div>

              {/* Password Input */}
              <div className="auth-field">
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor={passwordId}
                    className="font-headline text-[11px] font-bold uppercase tracking-wider text-[#71717A]"
                  >
                    {t('Password')} <span aria-hidden="true" className="text-red-600">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setForgotEmail(email.trim());
                      setIsForgotPassword(true);
                      setError('');
                      setForgotSuccess('');
                    }}
                    className="text-xs font-semibold text-[#1D4ED8] hover:text-blue-800 transition-colors cursor-pointer"
                  >
                    {t('Forgot Password?')}
                  </button>
                </div>
                <div className="relative">
                  <Lock
                    className="absolute left-1 top-1/2 -translate-y-1/2 h-4 w-4 text-[#71717A] pointer-events-none"
                    aria-hidden="true"
                  />
                  <Input
                    ref={passwordRef}
                    id={passwordId}
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    enterKeyHint="done"
                    required
                    placeholder="••••••••"
                    value={password}
                    aria-invalid={fieldInvalid.password ? 'true' : 'false'}
                    aria-describedby={fieldInvalid.password ? passwordErrId : undefined}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      clearFieldOnEdit('password', e.target);
                    }}
                    onBlur={(e) => syncFieldBlur('password', e.target, password)}
                    className="auth-input pl-7 pr-10 h-10 font-mono focus-visible:border-[#1D4ED8]"
                  />
                  <button
                    type="button"
                    aria-pressed={showPassword}
                    aria-label={showPassword ? t('Hide password') : t('Show password')}
                    aria-describedby={toggleWarnId}
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-0 top-1/2 -translate-y-1/2 text-[#71717A] hover:text-[#18181B] p-1.5 rounded-lg cursor-pointer transition-colors"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                  <span id={toggleWarnId} className="visually-hidden">
                    {t('Warning: this will display your password on the screen.')}
                  </span>
                </div>
                <div id={passwordErrId} className="auth-field-error">
                  <span role="img" aria-label={t('Error')}>!</span>
                  <span>{t('Please enter your password.')}</span>
                </div>
              </div>

              {/* Remember Work Email */}
              <div className="flex items-center gap-2.5 pt-0.5">
                <input
                  id={rememberId}
                  type="checkbox"
                  checked={rememberEmail}
                  onChange={(e) => setRememberEmail(e.target.checked)}
                  className="h-4 w-4 rounded border-zinc-300 accent-[#1D4ED8] cursor-pointer"
                />
                <label
                  htmlFor={rememberId}
                  className="text-[13px] font-medium text-[#52525B] cursor-pointer select-none"
                >
                  {t('Remember my work email on this device')}
                </label>
              </div>

              {/* Submit Button */}
              <Button
                type="submit"
                disabled={loading}
                className="w-full h-11 text-sm font-headline font-semibold bg-[#09090B] hover:bg-[#18181B] text-white rounded-lg shadow-sm flex items-center justify-center gap-2 cursor-pointer transition-all"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin text-white" />
                    <span>{t('Authenticating...')}</span>
                  </>
                ) : (
                  <>
                    <span>{t('Sign In')}</span>
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </Button>

              {/* 2-Step OTP Notice & Trial Footer */}
              <div className="flex items-start gap-2.5 p-3 rounded-lg bg-[#F4F1EA] border border-[#E4E4E7]">
                <ShieldCheck className="h-4 w-4 text-[#1D4ED8] shrink-0 mt-0.5" />
                <p className="text-[11.5px] text-[#52525B] leading-snug">
                  <span className="font-semibold text-[#18181B]">{t('2-Step OTP Protection')}:</span>{' '}
                  {t('Unrecognized browsers verify with a 6-digit email code after password sign-in.')}
                </p>
              </div>

              {(showTrial || showPricing) && (
                <div className="pt-3 border-t border-[#E4E4E7] flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
                  {showTrial && (
                    <Link
                      to="/signup"
                      className="font-semibold text-[#1D4ED8] hover:text-blue-800 inline-flex items-center gap-1 transition-colors"
                    >
                      <span>{t('New organization? Start 14-day free trial')}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  )}
                  {showPricing && (
                    <Link to="/pricing" className="font-medium text-[#52525B] hover:text-[#18181B]">
                      {t('Compare Plans')}
                    </Link>
                  )}
                </div>
              )}
            </form>
          )}
        </div>
      </section>
    </AuthSplitShell>
  );
};

export default Login;
