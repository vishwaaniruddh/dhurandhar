import { useState, useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Sparkles,
  CheckCircle2,
  ArrowRight,
  Loader2,
  ShieldCheck,
  AlertCircle,
  Eye,
  EyeOff,
  Lock,
} from 'lucide-react';
import { apiBaseUrl } from '../utils/env.js';
import { useAuth } from '../context/AuthContext';
import SeoMeta from '../components/SeoMeta';
import LanguageSwitcher from '../components/LanguageSwitcher';
import { Input, Select } from '../components/ui';
import { BrandMarkSvg } from '../components/auth/AuthSplitShell';

const APP_CHOICES = [
  { id: 'crm', name: 'CRM' },
  { id: 'hrms', name: 'HRMS' },
  { id: 'inventory', name: 'Inventory' },
  { id: 'accounting', name: 'Accounting' },
  { id: 'servicedesk', name: 'Service Desk' },
];

export default function SignupTrialPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, login: authLogin } = useAuth();

  const [config, setConfig] = useState(null);
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [error, setError] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const initialAppsParam = searchParams.get('apps');
  const initialApps = initialAppsParam
    ? initialAppsParam.split(',').map((s) => s.trim()).filter(Boolean)
    : ['crm', 'hrms', 'inventory', 'accounting', 'servicedesk'];

  const [form, setForm] = useState({
    company_name: '',
    full_name: '',
    email: '',
    phone: '',
    password: '',
    currency: searchParams.get('currency') === 'USD' ? 'USD' : 'INR',
    company_size: '1-15',
    apps: initialApps,
    load_sample_data: true,
    otp_code: '',
  });

  useEffect(() => {
    if (user) {
      navigate('/', { replace: true });
    }
  }, [user, navigate]);

  useEffect(() => {
    fetch(`${apiBaseUrl}/public/signup`)
      .then((r) => r.json())
      .then((res) => {
        if (res?.success && res.data?.trial_config) {
          setConfig(res.data.trial_config);
          if (!initialAppsParam && Array.isArray(res.data.trial_config.default_trial_apps)) {
            setForm((p) => ({ ...p, apps: res.data.trial_config.default_trial_apps }));
          }
        }
      })
      .catch(() => {})
      .finally(() => setLoadingConfig(false));
  }, [initialAppsParam]);

  const toggleApp = (appId) => {
    setForm((prev) => {
      const exists = prev.apps.includes(appId);
      if (exists && prev.apps.length === 1) return prev;
      return {
        ...prev,
        apps: exists ? prev.apps.filter((a) => a !== appId) : [...prev.apps, appId],
      };
    });
  };

  const handleSendOtp = async () => {
    setError('');
    if (!form.email.trim()) {
      setError('Enter your work email first.');
      return;
    }
    setSendingOtp(true);
    try {
      const res = await fetch(`${apiBaseUrl}/public/signup?action=send_otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: form.email, first_name: form.full_name }),
      });
      const json = await res.json();
      if (json.success) {
        setOtpSent(true);
      } else {
        setError(json.error || 'Could not send verification code.');
      }
    } catch {
      setError('Network error sending OTP.');
    } finally {
      setSendingOtp(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const payload = {
        ...form,
        utm_source: searchParams.get('utm_source') || '',
        utm_medium: searchParams.get('utm_medium') || '',
        utm_campaign: searchParams.get('utm_campaign') || '',
      };
      const res = await fetch(`${apiBaseUrl}/public/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (json.success && json.token) {
        if (json.tenant_id) {
          localStorage.setItem('crm_tenant_id', String(json.tenant_id));
        }
        await authLogin(json.token, json.session_id || null);
        navigate('/select-app', { replace: true });
      } else {
        setError(json.error || 'Could not create trial workspace.');
      }
    } catch {
      setError('Network error creating workspace. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const trialDays = config?.default_trial_days || 14;
  const seatLimit = config?.default_trial_user_limit || 5;
  const selfServePaused =
    !loadingConfig &&
    config &&
    (config.self_serve_enabled === false || config.public_trial_visible === false);

  return (
    <div className="min-h-[calc(100dvh/0.8)] w-full grid grid-cols-1 lg:grid-cols-12 bg-[#FAF7F0] text-[#18181B] font-sans">
      <SeoMeta
        canonicalPath="/signup"
        title={`Start ${trialDays}-Day Free Trial — SAR Workforce ERP`}
        description={`Create your isolated SAR Workforce ERP workspace free for ${trialDays} days. Includes HRMS, CRM, Inventory, Accounting, Service Desk & Android GPS App.`}
      />

      {/* Left Panel: Obsidian Value & Trial Guarantee */}
      <aside className="lg:col-span-5 bg-[#09090B] text-white p-7 xl:p-10 flex flex-col justify-between border-r border-white/10 relative overflow-hidden">
        <div
          aria-hidden="true"
          className="absolute -top-28 -left-24 w-[420px] h-[420px] rounded-full blur-3xl pointer-events-none"
          style={{ background: 'radial-gradient(circle, rgba(29,78,216,0.22) 0%, transparent 65%)' }}
        />

        {/* Brand Lockup */}
        <div className="relative z-10 flex items-center justify-between gap-3">
          <Link to="/" className="flex items-center gap-3">
            <BrandMarkSvg className="h-9 w-9" />
            <div>
              <div className="font-headline font-bold text-sm text-white leading-tight">
                SAR Workforce ERP
              </div>
              <div className="text-[11px] font-medium text-white/60">
                Self-Serve Tenant Provisioning
              </div>
            </div>
          </Link>
          <span className="px-2.5 py-1 rounded-full bg-amber-500/20 border border-amber-400/35 text-amber-300 text-[11px] font-semibold">
            {trialDays}-Day Free Trial
          </span>
        </div>

        {/* Center Narrative */}
        <div className="relative z-10 my-auto py-6 space-y-6">
          <h1 className="font-headline font-extrabold text-3xl xl:text-[36px] leading-[1.15] tracking-tight text-white">
            Launch your {trialDays}-day full-suite ERP trial in 60 seconds.
          </h1>

          <ul className="space-y-3.5 text-[13.5px] text-white/85">
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="h-4.5 w-4.5 text-emerald-400 shrink-0 mt-0.5" />
              <span>
                All 5 core modules unlocked (
                <strong className="text-white font-semibold">
                  CRM, HRMS, Inventory, Accounting, Service Desk
                </strong>
                ) for up to {seatLimit} seats
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="h-4.5 w-4.5 text-emerald-400 shrink-0 mt-0.5" />
              <span>Live Field GPS tracking &amp; Android companion APK access</span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="h-4.5 w-4.5 text-emerald-400 shrink-0 mt-0.5" />
              <span>Pre-loaded sample workspace option or clean production setup</span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="h-4.5 w-4.5 text-emerald-400 shrink-0 mt-0.5" />
              <span>No credit card required · Keep all data when upgrading</span>
            </li>
          </ul>
        </div>

        {/* Live Provisioning Summary Pill */}
        <div className="relative z-10 space-y-3">
          <div className="p-4 rounded-xl bg-white/[0.04] border border-white/10 space-y-2.5">
            <div className="flex items-center justify-between text-[11px] font-headline font-bold uppercase tracking-wider text-white/60">
              <span>Selected Workspace Preview</span>
              <span className="text-emerald-400">{form.apps.length} Modules Ready</span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-white">
                {form.currency === 'USD' ? '$ USD (Global)' : '₹ INR (India · GST Ready)'}
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-blue-500/20 text-blue-300 font-semibold tabular-nums">
                {trialDays} Days Full Access
              </span>
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] text-white/55 pt-1">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              <span>Isolated Tenant Database · Superadmin Separated</span>
            </span>
          </div>
        </div>
      </aside>

      {/* Right Panel: Clean Onboarding Form */}
      <main className="lg:col-span-7 bg-[#FAF7F0] p-5 sm:p-8 xl:p-10 flex flex-col justify-between">
        {/* Top Nav Controls */}
        <header className="flex flex-wrap items-center justify-between gap-3 pb-4">
          <Link to="/" className="flex items-center gap-2 lg:hidden">
            <BrandMarkSvg className="h-8 w-8" />
            <span className="font-headline font-bold text-sm text-[#18181B]">SAR Workforce</span>
          </Link>

          <div className="flex flex-wrap items-center gap-3 ml-auto">
            {/* Currency Switcher */}
            <div className="inline-flex p-0.5 rounded-lg bg-white border border-[#E4E4E7]">
              {[
                { code: 'INR', label: 'INR ₹' },
                { code: 'USD', label: 'USD $' },
              ].map((c) => (
                <button
                  key={c.code}
                  type="button"
                  onClick={() => setForm((p) => ({ ...p, currency: c.code }))}
                  className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                    form.currency === c.code
                      ? 'bg-[#09090B] text-white'
                      : 'text-[#52525B] hover:text-[#18181B]'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>

            <Link
              to="/pricing"
              className="text-xs font-semibold text-[#52525B] hover:text-[#18181B] px-2 py-1"
            >
              Pricing
            </Link>

            <span className="text-xs text-[#52525B]">
              Have a workspace?{' '}
              <Link to="/login" className="font-bold text-[#1D4ED8] hover:underline">
                Sign In
              </Link>
            </span>

            <LanguageSwitcher variant="auth" />
          </div>
        </header>

        {/* Form Card */}
        <div className="my-auto flex items-center justify-center py-2">
          <section className="w-full max-w-[640px] bg-white border border-[#E4E4E7] rounded-xl shadow-[0_4px_20px_-4px_rgba(24,24,27,0.06)] overflow-hidden">
            <div className="h-1 w-full bg-gradient-to-r from-[#09090B] via-[#1D4ED8] to-[#059669]" />

            <div className="p-6 sm:p-8">
              {selfServePaused ? (
                <div className="py-10 text-center space-y-3">
                  <AlertCircle className="h-8 w-8 text-amber-500 mx-auto" />
                  <h2 className="font-headline text-lg font-bold text-[#18181B]">
                    Self-Service Signups Temporarily Paused
                  </h2>
                  <p className="text-xs text-[#52525B]">
                    Please contact {config?.support_email || 'support@sarsspl.com'} to provision your trial workspace.
                  </p>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-5">
                  <div>
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#EFF6FF] text-[#1D4ED8] font-headline text-[10.5px] font-bold uppercase tracking-wider mb-2">
                      <Sparkles className="h-3 w-3" /> Instant Provisioning
                    </div>
                    <h2 className="font-headline text-2xl font-bold text-[#18181B] tracking-tight">
                      Create Your Free Trial Workspace
                    </h2>
                    <p className="text-[13px] text-[#52525B] mt-0.5">
                      You will sign in as Tenant Administrator right after workspace launch.
                    </p>
                  </div>

                  {error && (
                    <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium flex items-center gap-2">
                      <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
                      <span>{error}</span>
                    </div>
                  )}

                  {/* Underline-Only Form Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
                    <div>
                      <label className="block font-headline text-[11px] font-bold uppercase tracking-wider text-[#71717A] mb-1">
                        Company / Organization Name <span className="text-red-600">*</span>
                      </label>
                      <Input
                        type="text"
                        required
                        placeholder="Acme Logistics Pvt Ltd"
                        value={form.company_name}
                        onChange={(e) => setForm((p) => ({ ...p, company_name: e.target.value }))}
                        className="focus-visible:border-[#1D4ED8]"
                      />
                    </div>

                    <div>
                      <label className="block font-headline text-[11px] font-bold uppercase tracking-wider text-[#71717A] mb-1">
                        Admin Full Name <span className="text-red-600">*</span>
                      </label>
                      <Input
                        type="text"
                        required
                        placeholder="Rahul Sharma"
                        value={form.full_name}
                        onChange={(e) => setForm((p) => ({ ...p, full_name: e.target.value }))}
                        className="focus-visible:border-[#1D4ED8]"
                      />
                    </div>

                    <div>
                      <label className="block font-headline text-[11px] font-bold uppercase tracking-wider text-[#71717A] mb-1">
                        Work Email <span className="text-red-600">*</span>
                      </label>
                      <Input
                        type="email"
                        required
                        placeholder="rahul@company.com"
                        value={form.email}
                        onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                        className="focus-visible:border-[#1D4ED8]"
                      />
                    </div>

                    <div>
                      <label className="block font-headline text-[11px] font-bold uppercase tracking-wider text-[#71717A] mb-1">
                        Phone / WhatsApp
                      </label>
                      <Input
                        type="tel"
                        placeholder="+91 9876543210"
                        value={form.phone}
                        onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                        className="focus-visible:border-[#1D4ED8]"
                      />
                    </div>

                    <div>
                      <label className="block font-headline text-[11px] font-bold uppercase tracking-wider text-[#71717A] mb-1">
                        Create Password <span className="text-red-600">*</span>
                      </label>
                      <div className="relative">
                        <Input
                          type={showPassword ? 'text' : 'password'}
                          required
                          minLength={6}
                          placeholder="Min 6 characters"
                          value={form.password}
                          onChange={(e) => setForm((p) => ({ ...p, password: e.target.value }))}
                          className="pr-9 focus-visible:border-[#1D4ED8]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((s) => !s)}
                          className="absolute right-1 top-1/2 -translate-y-1/2 text-[#71717A] hover:text-[#18181B] p-1"
                        >
                          {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block font-headline text-[11px] font-bold uppercase tracking-wider text-[#71717A] mb-1">
                        Company Size
                      </label>
                      <Select
                        value={form.company_size}
                        onChange={(e) => setForm((p) => ({ ...p, company_size: e.target.value }))}
                        className="focus-visible:border-[#1D4ED8]"
                      >
                        <option value="1-15">1–15 employees</option>
                        <option value="16-50">16–50 employees</option>
                        <option value="51-200">51–200 employees</option>
                        <option value="200+">200+ employees</option>
                      </Select>
                    </div>
                  </div>

                  {config?.require_email_otp && (
                    <div className="p-3.5 rounded-lg bg-[#F4F1EA] border border-[#E4E4E7] flex flex-wrap items-center gap-3">
                      <Input
                        type="text"
                        placeholder="Enter 6-digit email OTP"
                        value={form.otp_code}
                        onChange={(e) => setForm((p) => ({ ...p, otp_code: e.target.value }))}
                        className="flex-1 min-w-[160px]"
                      />
                      <button
                        type="button"
                        disabled={sendingOtp}
                        onClick={handleSendOtp}
                        className="px-4 h-9 rounded-lg bg-[#09090B] text-white text-xs font-semibold hover:bg-[#18181B]"
                      >
                        {sendingOtp ? 'Sending...' : otpSent ? 'Resend OTP' : 'Send Email OTP'}
                      </button>
                    </div>
                  )}

                  {/* Module Toggle Chips */}
                  <div>
                    <label className="block font-headline text-[11px] font-bold uppercase tracking-wider text-[#71717A] mb-2">
                      Select Modules for Trial
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {APP_CHOICES.map((app) => {
                        const active = form.apps.includes(app.id);
                        return (
                          <button
                            key={app.id}
                            type="button"
                            onClick={() => toggleApp(app.id)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all inline-flex items-center gap-1.5 ${
                              active
                                ? 'bg-[#1D4ED8] text-white border-[#1D4ED8] shadow-xs'
                                : 'bg-white text-[#52525B] border-[#E4E4E7] hover:border-[#A1A1AA] hover:text-[#18181B]'
                            }`}
                          >
                            {active && <CheckCircle2 className="h-3.5 w-3.5 text-white" />}
                            <span>{app.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Preload Demo Checkbox */}
                  <label className="flex items-start gap-2.5 text-xs text-[#52525B] cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={form.load_sample_data}
                      onChange={(e) => setForm((p) => ({ ...p, load_sample_data: e.target.checked }))}
                      className="h-4 w-4 mt-0.5 rounded border-zinc-300 accent-[#1D4ED8]"
                    />
                    <span>
                      Load sample demo leads, employees &amp; shift rules so I can test immediately
                    </span>
                  </label>

                  {/* Submit CTA */}
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full h-11 rounded-lg bg-[#1D4ED8] hover:bg-blue-800 text-white font-headline font-semibold text-sm flex items-center justify-center gap-2 shadow-sm transition-colors disabled:opacity-60"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Provisioning Workspace...</span>
                      </>
                    ) : (
                      <>
                        <span>Launch {trialDays}-Day Free Trial</span>
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </button>
                </form>
              )}
            </div>
          </section>
        </div>

        <footer className="pt-4 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[#71717A]">
          <span className="inline-flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5 text-emerald-600" />
            <span>TLS Encrypted · Instant SaaS Sandbox</span>
          </span>
          <span>Need help? {config?.support_email || 'support@sarsspl.com'}</span>
        </footer>
      </main>
    </div>
  );
}
