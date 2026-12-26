import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  ArrowRight,
  Layers,
  ChevronRight,
  ShieldCheck,
  CreditCard,
  Loader2,
} from 'lucide-react';
import { apiBaseUrl, crmFetch } from '../utils/env.js';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/NotificationContext';
import { startRazorpayBundleCheckout } from '../utils/razorpay';
import SeoMeta from '../components/SeoMeta';
import { BrandMarkSvg } from '../components/auth/AuthSplitShell';

const FALLBACK_BUNDLES = [
  {
    tier_key: 'starter',
    plan_name: 'Starter ERP',
    tagline: 'Essential CRM, HRMS, Attendance & Billing for lean growing teams.',
    monthly_price_inr: 1999,
    yearly_price_inr: 1599,
    monthly_price_usd: 29,
    yearly_price_usd: 23,
    included_users: 5,
    extra_user_fee_inr: 249,
    extra_user_fee_usd: 4,
    features: [
      'All 5 Core ERP Apps Included',
      'Up to 5 Team Seats',
      'Daily Work Updates & Shift Logs',
      'Android Mobile App + Live GPS',
      '14-Day Free Trial',
    ],
  },
  {
    tier_key: 'growth',
    plan_name: 'Growth ERP',
    tagline: 'Complete Workforce, Field Sales, Shifts, OT & Accounting Suite.',
    monthly_price_inr: 4999,
    yearly_price_inr: 3999,
    monthly_price_usd: 69,
    yearly_price_usd: 55,
    included_users: 15,
    extra_user_fee_inr: 199,
    extra_user_fee_usd: 3,
    is_recommended: true,
    features: [
      'Everything in Starter',
      'Up to 15 Team Seats',
      'Multi-Shift Roster & Subjective OT Rates (1x–3x)',
      'Excel Bulk Operations & Custom Reports',
      'WebRTC Voice/Video Calls & Team Chat',
    ],
  },
  {
    tier_key: 'scale',
    plan_name: 'Scale / Enterprise',
    tagline: 'High-volume multi-branch operations with priority onboarding & SLA.',
    monthly_price_inr: 11999,
    yearly_price_inr: 9599,
    monthly_price_usd: 149,
    yearly_price_usd: 119,
    included_users: 50,
    extra_user_fee_inr: 149,
    extra_user_fee_usd: 2,
    features: [
      'Everything in Growth',
      'Up to 50 Team Seats',
      '365-Day GPS History & Dispatch Studio',
      'Custom Branches, Roles & 2FA Policies',
      'Priority Onboarding & Dedicated Support',
    ],
  },
];

export default function PricingPage() {
  const navigate = useNavigate();
  const { user, fetchUser } = useAuth();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [billingCycle, setBillingCycle] = useState('Yearly');
  const [currency, setCurrency] = useState('INR');
  const [rzpEnabled, setRzpEnabled] = useState(false);
  const [payingTier, setPayingTier] = useState(null);

  useEffect(() => {
    fetch(`${apiBaseUrl}/public/signup`)
      .then((r) => r.json())
      .then((res) => {
        if (res?.success && res.data) setData(res.data);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (user && ['Admin', 'Manager', 'Superadmin'].includes(user.role)) {
      crmFetch(`${apiBaseUrl}/payments/razorpay`)
        .then((r) => r.json())
        .then((res) => {
          if (res?.success && res.data?.gateway?.is_enabled) {
            setRzpEnabled(true);
          }
        })
        .catch(() => {});
    }
  }, [user]);

  const handleRazorpayUpgrade = async (tierKey, planName) => {
    setPayingTier(tierKey);
    await startRazorpayBundleCheckout({
      planTier: tierKey,
      billingCycle,
      currency,
      onSuccess: async () => {
        setPayingTier(null);
        toast?.success(`${planName} (${billingCycle}) activated!`);
        await fetchUser?.();
        navigate('/settings?tab=Billing');
      },
      onError: (err) => {
        setPayingTier(null);
        toast?.error(err?.message || 'Razorpay payment failed.');
      },
      onDismiss: () => {
        setPayingTier(null);
      },
    });
  };

  const bundles =
    data?.bundle_plans && data.bundle_plans.length > 0 ? data.bundle_plans : FALLBACK_BUNDLES;
  const modulePlans = data?.module_plans || {};
  const apps = data?.apps || [];
  const trialDays = data?.trial_config?.default_trial_days || 14;
  const sym = currency === 'USD' ? '$' : '₹';

  return (
    <div className="min-h-screen bg-[#FAF7F0] text-[#18181B] font-sans">
      <SeoMeta
        canonicalPath="/pricing"
        title="Pricing — SAR Workforce ERP | Flexible Plans vs Zoho & Odoo"
        description={`Transparent INR & USD pricing for SAR Workforce ERP. Start with a ${trialDays}-day full-access free trial, then choose All-in-One ERP bundles or single modules.`}
      />

      {/* High-Contrast Sticky Navbar */}
      <header className="bg-white border-b border-[#E4E4E7] sticky top-0 z-40">
        <div className="max-w-[1360px] mx-auto px-5 sm:px-8 h-[68px] flex items-center justify-between gap-6">
          <Link to="/" className="flex items-center gap-3">
            <BrandMarkSvg size={34} />
            <span className="font-headline font-bold text-base text-[#18181B] tracking-tight">
              SAR Workforce ERP
            </span>
          </Link>

          <nav className="hidden md:flex items-center gap-8 text-[14px] font-medium text-[#52525B]">
            <Link to="/#modules" className="hover:text-[#18181B] transition-colors">
              Modules
            </Link>
            <Link to="/#field-gps" className="hover:text-[#18181B] transition-colors">
              Field GPS &amp; App
            </Link>
            <span className="text-[#1D4ED8] font-semibold border-b-2 border-[#1D4ED8] py-1">
              Pricing
            </span>
            <Link to="/#faq" className="hover:text-[#18181B] transition-colors">
              FAQ
            </Link>
          </nav>

          <div className="flex items-center gap-3">
            <Link
              to="/login"
              className="h-10 px-4 rounded-lg bg-white border border-[#E4E4E7] text-[#18181B] hover:bg-[#F4F1EA] font-headline font-semibold text-[13px] inline-flex items-center justify-center transition-colors"
            >
              Sign In
            </Link>
            <Link
              to="/signup"
              className="h-10 px-4 rounded-lg bg-[#1D4ED8] hover:bg-blue-800 text-white font-headline font-semibold text-[13px] inline-flex items-center justify-center gap-1.5 shadow-xs transition-colors"
            >
              <span>Start {trialDays}-Day Trial</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-[1280px] mx-auto px-5 sm:px-8 py-12 space-y-14">
        {/* Hero & Dual Switchers */}
        <section className="text-center space-y-5">
          <h1 className="font-headline font-extrabold text-3xl sm:text-5xl text-[#18181B] tracking-tight max-w-3xl mx-auto leading-tight">
            Transparent pricing built to scale with your workforce.
          </h1>
          <p className="text-sm sm:text-base text-[#52525B] max-w-xl mx-auto">
            Every workspace starts with a {trialDays}-day full-access free trial. No credit card required.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-4 pt-2">
            {/* Currency Switcher */}
            <div
              className="inline-flex p-1 rounded-lg bg-white border border-[#E4E4E7] shadow-2xs"
              role="group"
              aria-label="Currency Switcher"
            >
              {[
                { code: 'INR', label: 'INR ₹ (India)' },
                { code: 'USD', label: 'USD $ (Global)' },
              ].map((c) => (
                <button
                  key={c.code}
                  type="button"
                  onClick={() => setCurrency(c.code)}
                  className={`px-4 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                    currency === c.code
                      ? 'bg-[#09090B] text-white'
                      : 'text-[#52525B] hover:text-[#18181B]'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>

            {/* Billing Cycle Switcher */}
            <div
              className="inline-flex p-1 rounded-lg bg-white border border-[#E4E4E7] shadow-2xs"
              role="group"
              aria-label="Billing Cycle Switcher"
            >
              {['Monthly', 'Yearly'].map((cyc) => (
                <button
                  key={cyc}
                  type="button"
                  onClick={() => setBillingCycle(cyc)}
                  className={`px-4 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                    billingCycle === cyc
                      ? 'bg-[#09090B] text-white'
                      : 'text-[#52525B] hover:text-[#18181B]'
                  }`}
                >
                  <span>{cyc === 'Yearly' ? 'Annual' : 'Monthly'}</span>
                  {cyc === 'Yearly' && (
                    <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                      Save 20%
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* All-in-One ERP Bundles */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
          {bundles.map((b) => {
            const price =
              billingCycle === 'Yearly'
                ? currency === 'USD'
                  ? b.yearly_price_usd
                  : b.yearly_price_inr
                : currency === 'USD'
                ? b.monthly_price_usd
                : b.monthly_price_inr;
            const extraFee = currency === 'USD' ? b.extra_user_fee_usd : b.extra_user_fee_inr;

            return (
              <article
                key={b.tier_key}
                className={`rounded-xl p-7 flex flex-col justify-between transition-shadow ${
                  b.is_recommended
                    ? 'bg-white text-[#18181B] border-2 border-[#1D4ED8] shadow-[0_12px_32px_-8px_rgba(29,78,216,0.18)]'
                    : 'bg-white text-[#18181B] border border-[#E4E4E7] shadow-2xs'
                }`}
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-headline text-xl font-bold text-[#18181B]">
                      {b.plan_name}
                    </h2>
                    {b.is_recommended ? (
                      <span className="px-2.5 py-0.5 rounded-full bg-[#1D4ED8] text-white text-[10.5px] font-bold uppercase tracking-wider">
                        Most Popular
                      </span>
                    ) : (
                      <span className="px-2.5 py-0.5 rounded-full bg-[#F4F1EA] text-[#52525B] text-[11px] font-semibold">
                        Up to {b.included_users} users
                      </span>
                    )}
                  </div>
                  <p className="text-[13px] text-[#52525B]">{b.tagline}</p>

                  <div className="pt-1 flex items-baseline gap-1.5 tabular-nums">
                    <span className="font-headline text-4xl font-extrabold text-[#18181B]">
                      {sym}
                      {Number(price).toLocaleString()}
                    </span>
                    <span className="text-xs text-[#71717A]">
                      / month {billingCycle === 'Yearly' ? '(billed annually)' : ''}
                    </span>
                  </div>

                  <div
                    className={`text-xs font-semibold px-3 py-2 rounded-lg ${
                      b.is_recommended
                        ? 'bg-[#EFF6FF] text-[#1D4ED8]'
                        : 'bg-[#F4F1EA] text-[#18181B]'
                    }`}
                  >
                    Includes {b.included_users} seats · Extra seats {sym}
                    {extraFee}/user/mo
                  </div>

                  <ul className="space-y-2.5 pt-3 border-t border-[#E4E4E7]">
                    {(b.features || []).map((f, i) => (
                      <li key={i} className="flex items-start gap-2.5 text-[13px] text-[#18181B]">
                        <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {user && ['Admin', 'Manager', 'Superadmin'].includes(user.role) && rzpEnabled ? (
                  <button
                    type="button"
                    disabled={payingTier === b.tier_key}
                    onClick={() => handleRazorpayUpgrade(b.tier_key, b.plan_name)}
                    className={`mt-7 w-full h-11 rounded-lg font-headline font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60 ${
                      b.is_recommended
                        ? 'bg-[#1D4ED8] hover:bg-blue-800 text-white shadow-xs'
                        : 'bg-[#09090B] hover:bg-[#18181B] text-white'
                    }`}
                  >
                    {payingTier === b.tier_key ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Opening Razorpay...</span>
                      </>
                    ) : (
                      <>
                        <CreditCard className="h-4 w-4" />
                        <span>
                          Pay {sym}
                          {Number(billingCycle === 'Yearly' ? price * 12 : price).toLocaleString()} via Razorpay
                        </span>
                      </>
                    )}
                  </button>
                ) : (
                  <Link
                    to={`/signup?tier=${b.tier_key}&currency=${currency}`}
                    className={`mt-7 w-full h-11 rounded-lg font-headline font-semibold text-sm flex items-center justify-center gap-2 transition-colors ${
                      b.is_recommended
                        ? 'bg-[#1D4ED8] hover:bg-blue-800 text-white shadow-xs'
                        : 'bg-[#09090B] hover:bg-[#18181B] text-white'
                    }`}
                  >
                    <span>Start {trialDays}-Day Free Trial</span>
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                )}
              </article>
            );
          })}
        </section>

        {/* Per-Module Breakdown (when seeded in Superadmin) */}
        {Object.keys(modulePlans).length > 0 && (
          <section className="space-y-5 pt-4">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-2.5">
                <Layers className="h-5 w-5 text-[#1D4ED8]" />
                <h2 className="font-headline text-xl sm:text-2xl font-extrabold text-[#18181B]">
                  Single-Module Pricing Matrix
                </h2>
              </div>
              <span className="text-xs text-[#52525B]">
                License only the departments you need
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {apps
                .filter((a) => Array.isArray(modulePlans[a.id]) && modulePlans[a.id].length > 0)
                .map((app) => (
                  <div
                    key={app.id}
                    className="p-5 rounded-xl bg-white border border-[#E4E4E7] space-y-3"
                  >
                    <div className="font-headline font-bold text-sm text-[#18181B]">{app.name}</div>
                    <div className="space-y-2">
                      {modulePlans[app.id].map((mp) => (
                        <div
                          key={mp.id}
                          className="flex items-center justify-between text-xs p-2.5 rounded-lg bg-[#FAF7F0] border border-[#E4E4E7]"
                        >
                          <div>
                            <div className="font-semibold text-[#18181B]">
                              {mp.plan_name} ({mp.billing_cycle})
                            </div>
                            <div className="text-[11px] text-[#71717A]">
                              {mp.included_users} seats · +₹{mp.additional_user_fee}/user
                            </div>
                          </div>
                          <div className="font-headline font-extrabold text-[#18181B] tabular-nums">
                            ₹{Number(mp.base_fee).toLocaleString('en-IN')}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
            </div>
          </section>
        )}

        {/* Pricing FAQ Mini Strip */}
        <section className="max-w-3xl mx-auto pt-4 space-y-3">
          <h3 className="font-headline text-lg font-bold text-center text-[#18181B] mb-4">
            Billing &amp; Trial Questions
          </h3>
          <details className="bg-white border border-[#E4E4E7] rounded-xl p-4 group">
            <summary className="font-headline font-semibold text-sm text-[#18181B] cursor-pointer list-none flex items-center justify-between">
              <span>What happens after my {trialDays}-day free trial ends?</span>
              <ChevronRight className="h-4 w-4 text-[#71717A] group-open:rotate-90 transition-transform" />
            </summary>
            <p className="mt-2.5 text-xs text-[#52525B] leading-relaxed">
              Your workspace data stays completely intact. Select Starter, Growth, or Scale—or single modules—to resume uninterrupted operations.
            </p>
          </details>
          <details className="bg-white border border-[#E4E4E7] rounded-xl p-4 group">
            <summary className="font-headline font-semibold text-sm text-[#18181B] cursor-pointer list-none flex items-center justify-between">
              <span>Can we switch between INR ₹ and USD $ billing?</span>
              <ChevronRight className="h-4 w-4 text-[#71717A] group-open:rotate-90 transition-transform" />
            </summary>
            <p className="mt-2.5 text-xs text-[#52525B] leading-relaxed">
              Yes. Choose your workspace currency during free trial signup, with GST-compliant INR billing or international USD invoicing.
            </p>
          </details>
        </section>
      </main>

      <footer className="border-t border-[#E4E4E7] bg-white py-6 mt-12">
        <div className="max-w-[1280px] mx-auto px-5 sm:px-8 flex flex-wrap items-center justify-between gap-4 text-xs text-[#52525B]">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 text-[#18181B]" />
            © {new Date().getFullYear()} SAR Software Solutions Pvt. Ltd.
          </span>
          <div className="flex items-center gap-5 font-medium">
            <Link to="/" className="hover:text-[#18181B]">Overview</Link>
            <Link to="/signup" className="hover:text-[#18181B]">Free Trial</Link>
            <Link to="/login" className="hover:text-[#18181B]">Sign In</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
