import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  Users,
  TrendingUp,
  Package,
  Wallet,
  Headphones,
  MapPin,
  MessageSquare,
  Smartphone,
  ShieldCheck,
  CheckCircle2,
  ArrowRight,
  Clock,
  Calculator,
  FileSpreadsheet,
  ChevronRight,
  LayoutDashboard,
} from 'lucide-react';
import { apiBaseUrl } from '../utils/env.js';
import SeoMeta from '../components/SeoMeta';
import { BrandMarkSvg } from '../components/auth/AuthSplitShell';

const MODULES = [
  {
    id: 'crm',
    title: 'Lead & Sales CRM',
    icon: TrendingUp,
    badge: 'High Conversion',
    accent: 'text-cyan-700 bg-cyan-50 border-cyan-200',
    desc: 'Visual pipeline, automated follow-ups, Web-to-Lead capture, rep territory routing, client site visit check-ins, and manager audits.',
  },
  {
    id: 'hrms',
    title: 'HRMS, Shifts & Payroll',
    icon: Users,
    badge: 'Field-Ready',
    accent: 'text-blue-700 bg-blue-50 border-blue-200',
    desc: 'Geofenced selfie check-in, multi-shift rosters, subjective per-employee Overtime (1x–3x), statutory PF/ESI/PT payroll, and F&F exit workflows.',
  },
  {
    id: 'inventory',
    title: 'Inventory & Warehouse',
    icon: Package,
    badge: 'Stock Control',
    accent: 'text-orange-700 bg-orange-50 border-orange-200',
    desc: 'Real-time SKU catalog, purchase & sales orders, courier dispatch tracking, stock ledger alerts, and Excel bulk imports.',
  },
  {
    id: 'accounting',
    title: 'Double-Entry Accounting',
    icon: Wallet,
    badge: 'GST Clean',
    accent: 'text-violet-700 bg-violet-50 border-violet-200',
    desc: 'Automated invoice & bill ledgers, chart of accounts, GST breakdown, P&L and cashflow reports synced directly with sales & payroll.',
  },
  {
    id: 'servicedesk',
    title: 'Service Desk & SLA',
    icon: Headphones,
    badge: 'SLA Tracked',
    accent: 'text-indigo-700 bg-indigo-50 border-indigo-200',
    desc: 'Omnichannel issue queues, SLA escalation rules, agent workload routing, and customer resolution timelines.',
  },
];

const FAQS = [
  {
    q: 'What is included in the 14-day free trial?',
    a: 'Your trial unlocks all 5 ERP modules (HRMS, CRM, Inventory, Accounting, Service Desk), Live GPS field tracking, WebRTC team chat/calls, and Android APK access for your team—without requiring any credit card.',
  },
  {
    q: 'Can we switch from Odoo, Zoho, or Excel sheets easily?',
    a: 'Yes. Built-in Excel Bulk Operations let you import employees, shift rosters, leads, attendance, and inventory items cleanly with row-by-row validation.',
  },
  {
    q: 'What happens when the 14-day trial ends?',
    a: 'Your organization data remains completely safe. Upgrade to Starter, Growth, or Scale—or license single modules—to resume full operations immediately.',
  },
  {
    q: 'Do trial users get access to Superadmin controls?',
    a: 'No. Self-service signups provision an isolated organization workspace with full Tenant Administrator permissions across your enabled modules.',
  },
];

export default function LandingPage() {
  const [publicData, setPublicData] = useState(null);

  useEffect(() => {
    fetch(`${apiBaseUrl}/public/signup`)
      .then((r) => r.json())
      .then((res) => {
        if (res?.success && res.data) setPublicData(res.data);
      })
      .catch(() => {});
  }, []);

  const cfg = publicData?.trial_config || {};
  const trialDays = cfg.default_trial_days || 14;
  const seatLimit = cfg.default_trial_user_limit || 5;
  const bundles = publicData?.bundle_plans || [];

  return (
    <div className="min-h-screen bg-[#FAF7F0] text-[#18181B] font-sans">
      <SeoMeta
        canonicalPath="/"
        title="SAR Workforce ERP — All-in-One HRMS, CRM, Payroll, Inventory & Field GPS"
        description={`Start a ${trialDays}-day free trial of SAR Workforce ERP. Complete HRMS, Payroll, Sales CRM, Inventory, Accounting, Service Desk & Android Live GPS Tracking.`}
      />

      {/* Sticky High-Contrast Navbar */}
      <header className="sticky top-0 z-40 bg-white border-b border-[#E4E4E7]">
        <nav
          className="max-w-[1360px] mx-auto px-5 sm:px-8 h-[68px] flex items-center justify-between gap-6"
          aria-label="Primary navigation"
        >
          <Link to="/" className="flex items-center gap-3">
            <BrandMarkSvg size={36} />
            <div>
              <span className="font-headline font-bold text-base tracking-tight text-[#18181B] block leading-none">
                SAR Workforce ERP
              </span>
              <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[#71717A]">
                Enterprise Suite
              </span>
            </div>
          </Link>

          <div className="hidden md:flex items-center gap-8 text-[14px] font-medium text-[#52525B]">
            <a href="#modules" className="hover:text-[#18181B] transition-colors">
              Modules
            </a>
            <a href="#field-gps" className="hover:text-[#18181B] transition-colors">
              Field GPS &amp; App
            </a>
            <Link to="/pricing" className="hover:text-[#18181B] transition-colors">
              Pricing
            </Link>
            <a href="#faq" className="hover:text-[#18181B] transition-colors">
              FAQ
            </a>
          </div>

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
              <span>Start Free Trial</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </nav>
      </header>

      <main>
        {/* Hero Section */}
        <section className="pt-14 pb-16 px-5 sm:px-8">
          <div className="max-w-[1280px] mx-auto flex flex-col items-center text-center gap-6">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white border border-[#E4E4E7] font-headline text-[11px] font-bold uppercase tracking-wider text-[#1D4ED8]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#1D4ED8]" />
              <span>
                {cfg.promo_badge_text || `ALL-IN-ONE MULTI-TENANT WORKFORCE & REVENUE ERP`}
              </span>
            </div>

            <h1 className="font-headline font-extrabold text-4xl sm:text-[52px] leading-[1.1] tracking-tight text-[#18181B] max-w-[900px]">
              Run Sales, HR, Payroll, Inventory &amp; Field GPS in One Unified OS.
            </h1>

            <p className="text-[16px] leading-relaxed text-[#52525B] max-w-[680px]">
              Replace 6 disconnected tools. Provision your workspace in 60 seconds with a full-featured {trialDays}-day free trial ({seatLimit} seats) and native Android field app.
            </p>

            <div className="flex flex-wrap items-center justify-center gap-3.5 pt-1">
              <Link
                to="/signup"
                className="h-11 px-6 rounded-lg bg-[#1D4ED8] hover:bg-blue-800 text-white font-headline font-semibold text-sm inline-flex items-center gap-2 shadow-sm transition-colors"
              >
                <span>Start {trialDays}-Day Free Trial — Free</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                to="/pricing"
                className="h-11 px-6 rounded-lg bg-white border border-[#E4E4E7] text-[#18181B] hover:bg-[#F4F1EA] font-headline font-semibold text-sm inline-flex items-center gap-2 transition-colors"
              >
                <span>Explore Pricing Plans</span>
              </Link>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-[#52525B] font-medium pt-1">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Instant {trialDays}-Day Trial
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" /> No Credit Card Needed
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Web + Native Android APK
              </span>
            </div>

            {/* Embedded Interactive Dashboard Preview Frame */}
            <div className="w-full mt-6 bg-white border border-[#E4E4E7] rounded-xl shadow-[0_12px_36px_-10px_rgba(24,24,27,0.1)] overflow-hidden text-left">
              <div className="h-11 px-5 bg-[#F4F1EA] border-b border-[#E4E4E7] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#D4D4D8]" />
                  <span className="w-2.5 h-2.5 rounded-full bg-[#D4D4D8]" />
                  <span className="w-2.5 h-2.5 rounded-full bg-[#D4D4D8]" />
                  <span className="ml-3 px-2.5 py-0.5 rounded bg-white border border-[#E4E4E7] text-[11px] font-medium text-[#71717A]">
                    workforce.sarsspl.com/workspace/overview
                  </span>
                </div>
                <div className="inline-flex items-center gap-2 text-[11px] font-semibold text-emerald-700">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                  <span>Live Tenant Sync · {trialDays} Days Free Trial</span>
                </div>
              </div>

              <div className="grid grid-cols-12 min-h-[290px]">
                {/* Mini Obsidian Rail */}
                <div className="hidden sm:flex sm:col-span-3 lg:col-span-2 bg-[#09090B] text-white p-4 flex-col gap-3">
                  <div className="font-headline text-[10px] font-bold uppercase tracking-wider text-white/60">
                    Workspace
                  </div>
                  <div className="flex flex-col gap-1 text-[12px]">
                    <div className="px-2.5 py-1.5 rounded-md bg-[#1D4ED8] text-white font-semibold flex items-center gap-2">
                      <LayoutDashboard className="h-3.5 w-3.5" />
                      <span>Overview</span>
                    </div>
                    {['CRM Leads', 'HRMS & Payroll', 'Inventory', 'Accounting', 'Field GPS'].map((item) => (
                      <div key={item} className="px-2.5 py-1.5 rounded-md text-white/70 font-medium">
                        {item}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Main Preview Surface */}
                <div className="col-span-12 sm:col-span-9 lg:col-span-10 bg-[#FAF7F0] p-6 flex flex-col gap-5">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="bg-white border border-[#E4E4E7] rounded-xl p-4 space-y-1">
                      <span className="font-headline text-[10.5px] font-bold uppercase tracking-wider text-[#71717A]">
                        Today&apos;s Attendance
                      </span>
                      <div className="flex items-baseline justify-between">
                        <span className="font-headline font-bold text-2xl text-[#18181B] tabular-nums">
                          94.2%
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-semibold">
                          113 / 120 Present
                        </span>
                      </div>
                    </div>
                    <div className="bg-white border border-[#E4E4E7] rounded-xl p-4 space-y-1">
                      <span className="font-headline text-[10.5px] font-bold uppercase tracking-wider text-[#71717A]">
                        Active Pipeline Value
                      </span>
                      <div className="flex items-baseline justify-between">
                        <span className="font-headline font-bold text-2xl text-[#18181B] tabular-nums">
                          ₹48.5L
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-blue-50 text-[#1D4ED8] text-[11px] font-semibold">
                          +18.4% MoM
                        </span>
                      </div>
                    </div>
                    <div className="bg-white border border-[#E4E4E7] rounded-xl p-4 space-y-1">
                      <span className="font-headline text-[10.5px] font-bold uppercase tracking-wider text-[#71717A]">
                        Field Agents Online
                      </span>
                      <div className="flex items-baseline justify-between">
                        <span className="font-headline font-bold text-2xl text-[#18181B] tabular-nums">
                          18 / 20
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-semibold">
                          GPS Sync Active
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Sample Operational Strip */}
                  <div className="bg-white border border-[#E4E4E7] rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <div className="h-9 w-9 rounded-lg bg-[#EFF6FF] text-[#1D4ED8] flex items-center justify-center">
                        <MapPin className="h-4.5 w-4.5" />
                      </div>
                      <div>
                        <div className="font-headline text-xs font-bold text-[#18181B]">
                          Live Dispatch &amp; Biometric Shift Roster
                        </div>
                        <div className="text-[11.5px] text-[#52525B]">
                          Every field check-in, work update photo, and OT hour flows straight into monthly payroll.
                        </div>
                      </div>
                    </div>
                    <Link
                      to="/signup"
                      className="px-3.5 py-2 rounded-lg bg-[#09090B] text-white text-xs font-semibold hover:bg-[#18181B]"
                    >
                      Launch Live Demo →
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 5-Module Bento Showcase */}
        <section id="modules" className="max-w-[1280px] mx-auto px-5 sm:px-8 py-14 border-t border-[#E4E4E7]">
          <div className="max-w-2xl mb-10">
            <h2 className="font-headline text-2xl sm:text-3xl font-extrabold text-[#18181B] tracking-tight">
              Every Department Connected Out of the Box
            </h2>
            <p className="text-sm sm:text-base text-[#52525B] mt-2">
              Activate individual apps or deploy the complete All-in-One ERP bundle without Zoho or Odoo enterprise surcharges.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {MODULES.map((m) => {
              const Icon = m.icon;
              return (
                <article
                  key={m.id}
                  className="p-6 rounded-xl bg-white border border-[#E4E4E7] hover:border-zinc-300 shadow-2xs transition-all flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between mb-4">
                      <div className={`h-10 w-10 rounded-lg border flex items-center justify-center ${m.accent}`}>
                        <Icon className="h-5 w-5" />
                      </div>
                      <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#F4F1EA] text-[#52525B]">
                        {m.badge}
                      </span>
                    </div>
                    <h3 className="font-headline text-base font-bold text-[#18181B]">{m.title}</h3>
                    <p className="text-[13.5px] text-[#52525B] mt-2 leading-relaxed">{m.desc}</p>
                  </div>
                  <div className="mt-5 pt-4 border-t border-[#E4E4E7]">
                    <Link
                      to={`/signup?apps=${m.id}`}
                      className="text-xs font-bold text-[#1D4ED8] inline-flex items-center gap-1 hover:underline"
                    >
                      Try {m.title} Free <ChevronRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </article>
              );
            })}

            {/* Highlight Card 6: Native Android APK + Live GPS */}
            <article className="p-6 rounded-xl bg-[#09090B] text-white border border-white/10 shadow-sm flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-4">
                  <div className="h-10 w-10 rounded-lg bg-[#1D4ED8] text-white flex items-center justify-center">
                    <Smartphone className="h-5 w-5" />
                  </div>
                  <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300">
                    Included Free
                  </span>
                </div>
                <h3 className="font-headline text-base font-bold text-white">
                  Native Android App + Live GPS
                </h3>
                <p className="text-[13.5px] text-white/70 mt-2 leading-relaxed">
                  Real-time 30s GPS breadcrumbs with offline SQLite sync, mandatory work updates, WebRTC voice/video calling, and encrypted team chat.
                </p>
              </div>
              <div className="mt-5 pt-4 border-t border-white/10">
                <Link
                  to="/signup?apps=crm,hrms"
                  className="text-xs font-bold text-blue-400 inline-flex items-center gap-1 hover:underline"
                >
                  Unlock Web + Android Suite <ChevronRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </article>
          </div>
        </section>

        {/* Field Operations & Pricing Spotlight */}
        <section id="field-gps" className="bg-[#09090B] text-white py-16">
          <div className="max-w-[1280px] mx-auto px-5 sm:px-8 grid grid-cols-1 lg:grid-cols-2 gap-10 items-center">
            <div className="space-y-5">
              <div className="inline-flex items-center gap-2 font-headline text-xs font-bold uppercase tracking-wider text-blue-400">
                <MapPin className="h-4 w-4" /> Built for Indian &amp; Global Field Teams
              </div>
              <h2 className="font-headline text-2xl sm:text-4xl font-extrabold tracking-tight leading-tight">
                Live 30-Second GPS, Overtime Rules &amp; Bulk Operations Included
              </h2>
              <p className="text-white/75 text-sm sm:text-base leading-relaxed">
                Traditional ERPs charge extra per employee tracking plugin. SAR Workforce includes background offline SQLite GPS capture, geofenced attendance, shift rosters, custom OT multipliers (1x–3x), and WebRTC video calling built natively.
              </p>
              <div className="grid grid-cols-2 gap-4 pt-2 text-sm">
                <div className="p-4 rounded-xl bg-white/[0.04] border border-white/10">
                  <Clock className="h-4 w-4 text-amber-400 mb-1.5" />
                  <div className="font-headline font-bold">Subjective OT Rates</div>
                  <div className="text-xs text-white/65 mt-0.5">
                    Per-employee 1x–3x rules &amp; probation exclusions
                  </div>
                </div>
                <div className="p-4 rounded-xl bg-white/[0.04] border border-white/10">
                  <FileSpreadsheet className="h-4 w-4 text-emerald-400 mb-1.5" />
                  <div className="font-headline font-bold">Excel Bulk Engine</div>
                  <div className="text-xs text-white/65 mt-0.5">
                    Strict dry-run validation for HR, shifts &amp; leads
                  </div>
                </div>
                <div className="p-4 rounded-xl bg-white/[0.04] border border-white/10">
                  <MessageSquare className="h-4 w-4 text-blue-400 mb-1.5" />
                  <div className="font-headline font-bold">Built-in Team Chat</div>
                  <div className="text-xs text-white/65 mt-0.5">
                    Socket real-time chat, voice notes &amp; calls
                  </div>
                </div>
                <div className="p-4 rounded-xl bg-white/[0.04] border border-white/10">
                  <Calculator className="h-4 w-4 text-purple-400 mb-1.5" />
                  <div className="font-headline font-bold">Formula Payroll</div>
                  <div className="text-xs text-white/65 mt-0.5">
                    PF, ESI, PT, TDS, LOP &amp; F&amp;F automated
                  </div>
                </div>
              </div>
            </div>

            {/* Live Bundle Preview Card */}
            <div className="bg-white text-[#18181B] rounded-xl p-6 sm:p-8 shadow-xl space-y-5">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-headline text-lg font-extrabold">Simple SaaS Bundle Pricing</h3>
                  <p className="text-xs text-[#52525B]">
                    All 5 Modules · Starts after your {trialDays}-day free trial
                  </p>
                </div>
                <Link to="/pricing" className="text-xs font-bold text-[#1D4ED8] hover:underline">
                  Full Comparison →
                </Link>
              </div>
              <div className="space-y-3">
                {(bundles.length > 0
                  ? bundles
                  : [
                      {
                        tier_key: 'starter',
                        plan_name: 'Starter ERP',
                        monthly_price_inr: 1999,
                        included_users: 5,
                        extra_user_fee_inr: 249,
                      },
                      {
                        tier_key: 'growth',
                        plan_name: 'Growth ERP',
                        monthly_price_inr: 4999,
                        included_users: 15,
                        extra_user_fee_inr: 199,
                        is_recommended: true,
                      },
                      {
                        tier_key: 'scale',
                        plan_name: 'Scale / Enterprise',
                        monthly_price_inr: 11999,
                        included_users: 50,
                        extra_user_fee_inr: 149,
                      },
                    ]
                ).map((b) => (
                  <div
                    key={b.tier_key}
                    className={`p-4 rounded-xl border flex items-center justify-between ${
                      b.is_recommended
                        ? 'border-[#1D4ED8] bg-[#EFF6FF]/60'
                        : 'border-[#E4E4E7]'
                    }`}
                  >
                    <div>
                      <div className="font-headline font-bold text-sm flex items-center gap-2">
                        {b.plan_name}
                        {b.is_recommended && (
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#1D4ED8] text-white font-semibold">
                            Most Popular
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[#52525B] mt-0.5">
                        Includes {b.included_users} seats · +₹{b.extra_user_fee_inr}/extra seat
                      </div>
                    </div>
                    <div className="text-right tabular-nums">
                      <div className="font-headline text-lg font-extrabold">
                        ₹{Number(b.monthly_price_inr).toLocaleString('en-IN')}
                      </div>
                      <div className="text-[10.5px] text-[#71717A]">per month</div>
                    </div>
                  </div>
                ))}
              </div>
              <Link
                to="/signup"
                className="w-full h-11 rounded-lg bg-[#1D4ED8] hover:bg-blue-800 text-white font-headline font-bold text-sm flex items-center justify-center gap-2 transition-colors"
              >
                Start Free Trial Now <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </section>

        {/* FAQ Section */}
        <section id="faq" className="max-w-4xl mx-auto px-5 sm:px-8 py-16">
          <h2 className="font-headline text-2xl sm:text-3xl font-extrabold text-center text-[#18181B] mb-8">
            Frequently Asked Questions
          </h2>
          <div className="space-y-3">
            {FAQS.map((f, idx) => (
              <details
                key={idx}
                className="group p-5 rounded-xl bg-white border border-[#E4E4E7] open:border-[#1D4ED8]"
              >
                <summary className="font-headline font-bold text-sm sm:text-base text-[#18181B] cursor-pointer list-none flex items-center justify-between">
                  <span>{f.q}</span>
                  <ChevronRight className="h-4 w-4 text-[#71717A] group-open:rotate-90 transition-transform" />
                </summary>
                <p className="mt-3 text-sm text-[#52525B] leading-relaxed">{f.a}</p>
              </details>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-[#E4E4E7] bg-white py-8">
        <div className="max-w-[1280px] mx-auto px-5 sm:px-8 flex flex-wrap items-center justify-between gap-4 text-xs text-[#52525B]">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#18181B]" />
            <span>
              © {new Date().getFullYear()} SAR Software Solutions Pvt. Ltd. All rights reserved.
            </span>
          </div>
          <div className="flex items-center gap-5 font-medium">
            <Link to="/pricing" className="hover:text-[#18181B]">
              Pricing
            </Link>
            <Link to="/signup" className="hover:text-[#18181B]">
              Free Trial
            </Link>
            <Link to="/login" className="hover:text-[#18181B]">
              Workspace Login
            </Link>
            {cfg.default_apk_url && (
              <a href={cfg.default_apk_url} className="hover:text-[#18181B]">
                Download Android APK
              </a>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}
