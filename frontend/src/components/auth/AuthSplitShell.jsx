import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  Briefcase,
  Users,
  Package,
  MapPin,
  ShieldCheck,
  Lock,
  CheckCircle2,
  Sparkles,
  ArrowLeft,
  Smartphone,
} from 'lucide-react';
import { apiBaseUrl } from '../../utils/env.js';
import { useSettings } from '../SettingsContext';
import { useI18n } from '../../i18n/I18nContext';
import LanguageSwitcher from '../LanguageSwitcher';

/**
 * Geometric SVG flagship emblem used when no custom tenant logo image is configured,
 * matching the executive Obsidian + SAR tricolor brand mark.
 */
export function BrandMarkSvg({ className = 'h-9 w-9', size = null }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 1024 1024"
      fill="none"
      aria-hidden="true"
      className={className}
      style={size ? { width: size, height: size } : undefined}
    >
      <rect width="1024" height="1024" rx="224" fill="#FAF7F0" />
      <rect x="224" y="224" width="272" height="576" fill="#09090B" />
      <path d="M520 224 A288 288 0 0 1 808 512 H520 Z" fill="#DC2626" />
      <circle cx="664" cy="656" r="144" fill="#1D4ED8" />
    </svg>
  );
}

const PILLARS = [
  {
    icon: Briefcase,
    moduleTag: 'Module 01',
    tint: 'text-blue-400',
    title: 'CRM & Revenue',
    desc: 'Lead capture, deal stages, quotations & follow-ups.',
  },
  {
    icon: Users,
    moduleTag: 'Module 02',
    tint: 'text-emerald-400',
    title: 'HRMS & Payroll',
    desc: 'Shift rosters, biometric logs, leaves & payslips.',
  },
  {
    icon: Package,
    moduleTag: 'Module 03',
    tint: 'text-amber-400',
    title: 'Inventory & Supply',
    desc: 'Multi-warehouse stock, POs & GST-ready invoicing.',
  },
  {
    icon: MapPin,
    moduleTag: 'Field App',
    tint: 'text-indigo-400',
    title: 'Live Field GPS',
    desc: 'Real-time route trails, dwell stops & Android APK.',
  },
];

/**
 * Shared split-stage layout for Web authentication routes (Login & Reset Password).
 * Tuned so topbar, form card, and bottom footer stay visible without bottom cropping on 1366x768+ viewports.
 */
export default function AuthSplitShell({ children, subtitle }) {
  const { settings, saasVisibility } = useSettings();
  const { t } = useI18n();
  const showTrial = Boolean(saasVisibility?.public_trial_visible);
  const showPricing = Boolean(saasVisibility?.public_pricing_visible);

  const brandName = settings?.software_name || 'SAR Workforce ERP';
  const customLogo = settings?.logo_url
    ? `${apiBaseUrl}/${settings.logo_url.replace(/^\/?api\//, '')}`
    : null;
  const [logoFailed, setLogoFailed] = useState(false);

  useEffect(() => {
    setLogoFailed(false);
  }, [customLogo]);

  const showCustomLogo = Boolean(customLogo && !logoFailed);

  return (
    <div className="min-h-[calc(100dvh/0.8)] w-full flex flex-col lg:flex-row bg-[#FAF7F0] text-[#18181B] font-sans">
      {/* Left Stage: Executive Dark Obsidian Hero */}
      <aside className="hidden lg:flex lg:w-[48%] xl:w-[50%] min-h-[calc(100dvh/0.8)] bg-[#09090B] text-white relative overflow-hidden flex-col justify-between p-8 xl:p-11 border-r border-white/10 select-none">
        {/* Subtle architectural grid & ambient glow */}
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none opacity-40"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(255,255,255,0.03) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.03) 1px, transparent 1px)',
            backgroundSize: '44px 44px',
          }}
        />
        <div
          aria-hidden="true"
          className="absolute -top-32 -left-32 w-[480px] h-[480px] rounded-full blur-3xl pointer-events-none"
          style={{ background: 'radial-gradient(circle, rgba(29,78,216,0.22) 0%, transparent 65%)' }}
        />

        {/* Top Brand & Operational Pill */}
        <div className="relative z-10 flex items-center justify-between gap-4">
          <Link to="/" className="flex items-center gap-3 group">
            {showCustomLogo ? (
              <div className="h-9 w-9 rounded-lg bg-white/95 border border-zinc-700/60 p-1 flex items-center justify-center shadow-sm">
                <img
                  src={customLogo}
                  alt={brandName}
                  onError={() => setLogoFailed(true)}
                  className="max-h-full max-w-full object-contain"
                />
              </div>
            ) : (
              <BrandMarkSvg className="h-9 w-9 shadow-sm" />
            )}
            <div>
              <div className="font-headline text-sm font-bold tracking-tight text-white leading-tight group-hover:text-blue-300 transition-colors">
                {brandName}
              </div>
              <div className="text-[11px] font-medium text-white/60">
                {t('SAR Software Solutions · Enterprise Portal')}
              </div>
            </div>
          </Link>

          <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[11px] font-semibold text-emerald-300">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            <span>{t('Cloud Operational')}</span>
          </span>
        </div>

        {/* Center Headline & 2x2 Capability Grid */}
        <div className="relative z-10 my-auto py-4 max-w-xl">
          {showTrial && (
            <Link
              to="/signup"
              className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/15 border border-blue-400/30 text-[11px] font-headline font-bold uppercase tracking-wider text-blue-300 mb-4 hover:bg-blue-500/25 transition-colors"
            >
              <Sparkles className="h-3.5 w-3.5 text-blue-400" />
              <span>{t('14-Day Free Trial · No Credit Card')}</span>
            </Link>
          )}

          <h1 className="font-headline text-3xl xl:text-[38px] font-extrabold tracking-tight text-white leading-[1.14]">
            {t('Command every team, pipeline, and route from one workspace.')}
          </h1>

          <p className="mt-3 text-sm xl:text-[15px] text-white/70 leading-relaxed max-w-lg">
            {subtitle ||
              t('Multi-tenant CRM, HRMS, Payroll, Inventory, Accounting & Field GPS built for modern teams.')}
          </p>

          <div className="mt-6 grid grid-cols-2 gap-3.5">
            {PILLARS.map((item) => {
              const IconComp = item.icon;
              return (
                <div
                  key={item.title}
                  className="rounded-xl bg-white/[0.04] border border-white/10 p-3.5 transition-colors hover:border-white/20 flex flex-col gap-1.5"
                >
                  <div className="flex items-center justify-between">
                    <IconComp className={`h-4 w-4 ${item.tint}`} />
                    <span className="font-headline text-[10px] font-bold uppercase tracking-wider text-white/55">
                      {item.moduleTag}
                    </span>
                  </div>
                  <div className="font-headline text-[14px] font-bold text-white">{t(item.title)}</div>
                  <div className="text-[12px] text-white/65 leading-snug">{t(item.desc)}</div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Bottom Security & Copyright Footer */}
        <div className="relative z-10 pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-3 text-[11.5px] text-white/65">
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
              <span>{t('2-Step OTP Verified')}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5 text-white/70" />
              <span>{t('Session Guarded')}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Smartphone className="h-3.5 w-3.5 text-white/70" />
              <span>{t('Android App Available')}</span>
            </span>
          </div>
          <div>© {new Date().getFullYear()} {t('SAR Software Solutions')}</div>
        </div>
      </aside>

      {/* Right Stage: Clean Sign-In Canvas */}
      <main className="flex-1 min-w-0 w-full min-h-[calc(100dvh/0.8)] flex flex-col justify-between relative bg-[#FAF7F0] p-5 sm:p-7 xl:p-9">
        {/* Top Utility Header */}
        <header className="relative z-20 flex flex-wrap items-center justify-between gap-3">
          <Link to="/" className="flex items-center gap-2.5 lg:hidden">
            {showCustomLogo ? (
              <div className="h-8 w-8 rounded-lg bg-white border border-zinc-200 p-1 flex items-center justify-center">
                <img
                  src={customLogo}
                  alt={brandName}
                  onError={() => setLogoFailed(true)}
                  className="max-h-full max-w-full object-contain"
                />
              </div>
            ) : (
              <BrandMarkSvg className="h-8 w-8" />
            )}
            <span className="font-headline text-sm font-bold text-[#18181B]">{brandName}</span>
          </Link>

          <div className="hidden lg:inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white border border-[#E4E4E7] text-[11px] font-semibold text-[#52525B]">
            <Lock className="h-3.5 w-3.5 text-emerald-600" />
            <span>{t('TLS Encrypted Enterprise Access')}</span>
          </div>

          <div className="ml-auto flex items-center gap-2.5">
            {showTrial && (
              <Link
                to="/"
                className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#52525B] hover:text-[#18181B] hover:bg-[#F4F1EA] transition-colors"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>{t('Overview')}</span>
              </Link>
            )}
            {showPricing && (
              <Link
                to="/pricing"
                className="px-3 py-1.5 rounded-lg text-xs font-semibold text-[#18181B] hover:bg-[#F4F1EA] transition-colors"
              >
                {t('View Pricing')}
              </Link>
            )}
            {showTrial && (
              <Link
                to="/signup"
                className="px-3 py-1.5 rounded-lg bg-amber-100 hover:bg-amber-200/80 text-amber-950 border border-amber-300/70 text-xs font-bold transition-colors"
              >
                {t('Free Trial')}
              </Link>
            )}
            <LanguageSwitcher variant="auth" />
          </div>
        </header>

        {/* Main Centered Card */}
        <div className="relative z-10 my-auto flex items-center justify-center py-3">
          <div className="w-full max-w-[460px]">{children}</div>
        </div>

        {/* Bottom Subtle Footer */}
        <footer className="relative z-10 pt-2 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[#71717A]">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-[#52525B]" />
            <span>{t('Powered by SAR Cryptographic Engine')}</span>
          </span>
          <span>workforce.sarsspl.com</span>
        </footer>
      </main>
    </div>
  );
}
