import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  LayoutGrid,
  Sparkles,
  Users,
  Wallet,
  Package,
  LogOut,
  Lock,
  ShieldCheck,
  ArrowRight,
  Headphones,
  Send,
  RefreshCw,
  MessageSquare,
  Video,
  MapPin,
  Settings,
} from 'lucide-react';
import { basePath, apiBaseUrl } from '../utils/env.js';
import { isStaffRole } from '../utils/roles.js';
import { useToast } from '../components/NotificationContext';
import { useSettings } from '../components/SettingsContext';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../i18n/I18nContext';
import LanguageSwitcher from '../components/LanguageSwitcher';
import ImpersonationBanner from '../components/layout/ImpersonationBanner';
import TrialBanner from '../components/layout/TrialBanner';
import { BrandMarkSvg } from '../components/auth/AuthSplitShell';
import { Button } from '../components/ui/button';

const appVisuals = {
  crm: {
    icon: Sparkles,
    topBar: 'from-cyan-500 to-blue-600',
    iconBg: 'bg-cyan-50 text-cyan-700 border-cyan-200/80',
    accentText: 'text-blue-600',
    highlights: ['Lead Pipeline', 'Site Visits', 'Deal Approvals'],
    launchPath: '/feature/leads',
  },
  hrms: {
    icon: Users,
    topBar: 'from-blue-600 to-indigo-600',
    iconBg: 'bg-blue-50 text-blue-700 border-blue-200/80',
    accentText: 'text-indigo-600',
    highlights: ['Shift Rosters', 'Overtime & OT', 'Payroll & Leaves'],
    launchPath: '/feature/hrms',
  },
  accounting: {
    icon: Wallet,
    topBar: 'from-violet-600 to-purple-600',
    iconBg: 'bg-violet-50 text-violet-700 border-violet-200/80',
    accentText: 'text-violet-600',
    highlights: ['Double-Entry', 'GST Invoices', 'P&L & Ledgers'],
    launchPath: '/feature/accounting',
  },
  inventory: {
    icon: Package,
    topBar: 'from-amber-500 to-orange-600',
    iconBg: 'bg-amber-50 text-amber-700 border-amber-200/80',
    accentText: 'text-amber-600',
    highlights: ['Warehouses', 'Purchase Orders', 'Courier Sync'],
    launchPath: '/feature/inventory',
  },
  servicedesk: {
    icon: Headphones,
    topBar: 'from-indigo-500 to-blue-600',
    iconBg: 'bg-indigo-50 text-indigo-700 border-indigo-200/80',
    accentText: 'text-indigo-600',
    highlights: ['Ticket Queues', 'SLA Escalations', 'Agent Routing'],
    launchPath: '/feature/servicedesk',
  },
  messaging: {
    icon: Send,
    topBar: 'from-emerald-500 to-teal-600',
    iconBg: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
    accentText: 'text-emerald-600',
    highlights: ['Email Campaigns', 'WhatsApp', 'SMS Broadcast'],
    launchPath: '/feature/messaging',
  },
};

const QUICK_TOOLS = [
  { label: 'Team Chat', icon: MessageSquare, to: '/chat', tint: 'text-emerald-400' },
  { label: 'Video Meetings', icon: Video, to: '/meetings', tint: 'text-blue-400' },
  { label: 'Live GPS Map', icon: MapPin, to: '/tracking', tint: 'text-amber-400' },
  { label: 'Settings', icon: Settings, to: '/settings', tint: 'text-slate-300' },
];

const SelectApp = () => {
  const navigate = useNavigate();
  const toast = useToast();
  const { settings } = useSettings();
  const { user, logout } = useAuth();
  const { t } = useI18n();

  const [dbApps, setDbApps] = useState([]);
  const [launchingApp, setLaunchingApp] = useState(null);
  const [logoFailed, setLogoFailed] = useState(false);

  useEffect(() => {
    fetch(`${apiBaseUrl}/apps`)
      .then((res) => res.json())
      .then((data) => {
        if (data.success && data.data) {
          setDbApps(data.data);
        }
      })
      .catch(() => {});
  }, []);

  const customLogo = settings?.logo_url
    ? `${apiBaseUrl}/${settings.logo_url.replace(/^\/?api\//, '')}`
    : null;

  useEffect(() => {
    setLogoFailed(false);
  }, [customLogo]);

  if (!user) return null;

  const appsData = dbApps.map((app) => {
    const visuals = appVisuals[app.id] || {
      icon: LayoutGrid,
      topBar: 'from-slate-600 to-slate-800',
      iconBg: 'bg-slate-100 text-slate-700 border-slate-200',
      accentText: 'text-slate-700',
      highlights: ['Enterprise Module'],
      launchPath: '#',
    };
    return { ...app, ...visuals };
  });

  const userApps = user.apps || [];
  const isSuperadmin = user.role === 'Superadmin';

  const sortedApps = [...appsData].sort((a, b) => {
    const hasA = isSuperadmin || userApps.includes(a.id);
    const hasB = isSuperadmin || userApps.includes(b.id);
    if (hasA && !hasB) return -1;
    if (!hasA && hasB) return 1;
    return 0;
  });

  const handleLaunchApp = (app) => {
    const hasAccess = isSuperadmin || userApps.includes(app.id);
    if (!hasAccess) {
      toast.warning(`Access to ${app.name} is not provisioned for your tenant workspace.`);
      return;
    }

    localStorage.setItem('crm_active_app', app.id);
    setLaunchingApp(app);

    setTimeout(() => {
      if (app.id === 'crm' && isStaffRole(user.role)) {
        localStorage.setItem('crm_active_agent', `${user.first_name} ${user.last_name}`);
        navigate('/feature/leads/sa/dashboard');
      } else {
        navigate(app.launchPath);
      }
    }, 900);
  };

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const isImpersonating = Boolean(localStorage.getItem('crm_superadmin_token'));
  const brandName = settings?.software_name || 'SAR Workforce ERP';
  const showCustomLogo = Boolean(customLogo && !logoFailed);
  const provisionedCount = isSuperadmin ? sortedApps.length : sortedApps.filter((a) => userApps.includes(a.id)).length;

  return (
    <div className="min-h-[calc(100dvh/0.8)] w-full bg-[#F8FAFC] text-[#0F172A] flex flex-col justify-between font-sans">
      <div className="sticky top-0 z-40">
        <ImpersonationBanner />

        {/* Frosted White Executive Topbar */}
        <header className="h-[64px] bg-white/95 backdrop-blur border-b border-slate-200/80 px-5 sm:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            {showCustomLogo ? (
              <div className="h-9 w-9 rounded-xl bg-white border border-slate-200 p-1 flex items-center justify-center shrink-0 shadow-2xs">
                <img
                  src={customLogo}
                  alt={brandName}
                  onError={() => setLogoFailed(true)}
                  className="max-h-full max-w-full object-contain"
                />
              </div>
            ) : (
              <BrandMarkSvg className="h-9 w-9 shrink-0 shadow-2xs" />
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="font-headline text-sm sm:text-base font-bold tracking-tight text-slate-900 truncate">
                  {brandName}
                </h1>
                {isImpersonating && (
                  <span className="px-2 py-0.5 rounded-full bg-rose-50 border border-rose-200 text-rose-700 text-[10px] font-bold uppercase tracking-wider shrink-0">
                    {t('Impersonating')}
                  </span>
                )}
              </div>
              <div className="text-[11px] text-slate-500 flex items-center gap-1.5 truncate">
                <span>{t('Workspace:')}</span>
                <span className="font-semibold text-slate-800 truncate">
                  {user.tenant_name || (isSuperadmin ? 'Superadmin Console' : 'Default Workspace')}
                </span>
                <span className="text-slate-300">·</span>
                <span className="text-blue-600 font-semibold">{user.role}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <LanguageSwitcher variant="auth" />
            {isImpersonating && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const suToken = localStorage.getItem('crm_superadmin_token');
                  localStorage.setItem('crm_token', suToken);
                  localStorage.removeItem('crm_superadmin_token');
                  window.location.href = basePath + '/superadmin/tenants';
                }}
                className="h-9 px-3 text-xs border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-xl gap-1.5 font-semibold"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{t('Return to Superadmin')}</span>
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={handleLogout}
              className="h-9 px-3 text-xs border-slate-200 bg-white hover:bg-slate-100 text-slate-700 rounded-xl gap-1.5 font-semibold"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>{t('Sign Out')}</span>
            </Button>
          </div>
        </header>
      </div>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-[1360px] mx-auto px-5 sm:px-8 py-6 sm:py-8">
        <TrialBanner />

        {launchingApp ? (
          <div className="flex flex-col items-center justify-center py-28 text-center animate-in fade-in duration-300">
            <div className="h-20 w-20 rounded-2xl bg-[#0A0F1C] border border-slate-800 flex items-center justify-center shadow-xl mb-5">
              <launchingApp.icon className="h-9 w-9 text-blue-400 animate-pulse" />
            </div>
            <h2 className="font-headline text-2xl font-bold tracking-tight text-slate-900">
              {t('Launching')} {launchingApp.name}
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 mt-1.5 flex items-center gap-2">
              <RefreshCw className="h-4 w-4 animate-spin text-blue-600" />
              <span>{t('Preparing your workspace environment...')}</span>
            </p>
          </div>
        ) : (
          <div className="space-y-7">
            {/* Midnight Obsidian Executive Greeting Banner */}
            <section className="obsidian-hero-glow rounded-2xl p-6 sm:p-8 text-white border border-slate-800/80 shadow-md flex flex-col xl:flex-row xl:items-center justify-between gap-6">
              <div className="space-y-2 max-w-2xl">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/10 text-[11px] font-headline font-bold uppercase tracking-wider text-blue-300">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  <span>
                    {provisionedCount} {t('Enterprise Modules Ready')}
                  </span>
                </div>
                <h2 className="font-headline text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                  {t('Welcome back')}, {user.first_name || t('User')}
                </h2>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  {t('Choose a department module below to open its full operational workspace, or jump directly to real-time collaboration tools.')}
                </p>
              </div>

              {/* Quick Cross-Workspace Utility Launchers */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 shrink-0">
                {QUICK_TOOLS.map((tool) => {
                  const ToolIcon = tool.icon;
                  return (
                    <button
                      key={tool.to}
                      type="button"
                      onClick={() => navigate(tool.to)}
                      className="px-3.5 py-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-left transition-all flex flex-col gap-1.5 min-w-[125px] cursor-pointer"
                    >
                      <ToolIcon className={`h-4 w-4 ${tool.tint}`} />
                      <span className="text-xs font-semibold text-white">{t(tool.label)}</span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Enterprise Modules Grid */}
            {userApps.length === 0 && !isSuperadmin ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center shadow-xs">
                <ShieldCheck className="h-10 w-10 text-slate-400 mx-auto mb-3" />
                <h3 className="font-headline text-base font-bold text-slate-900">
                  {t('No Applications Provisioned')}
                </h3>
                <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                  {t('Your tenant account does not have assigned application modules yet. Please contact your organization administrator.')}
                </p>
              </div>
            ) : (
              <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                {sortedApps.map((app) => {
                  const hasAccess = isSuperadmin || userApps.includes(app.id);
                  const Icon = app.icon;

                  return (
                    <article
                      key={app.id}
                      onClick={() => hasAccess && handleLaunchApp(app)}
                      className={`group rounded-2xl border bg-white overflow-hidden flex flex-col justify-between transition-all duration-200 ${
                        hasAccess
                          ? 'border-slate-200/90 shadow-xs hover:shadow-lg hover:border-blue-300 hover:-translate-y-0.5 cursor-pointer'
                          : 'border-slate-200/60 opacity-60 cursor-not-allowed'
                      }`}
                    >
                      <div>
                        {/* Top Accent Gradient Hairline */}
                        <div className={`h-1.5 w-full bg-gradient-to-r ${app.topBar}`} />

                        <div className="p-6 space-y-4">
                          {/* Icon + Status */}
                          <div className="flex items-start justify-between gap-3">
                            <div className={`h-11 w-11 rounded-xl border flex items-center justify-center shrink-0 ${app.iconBg}`}>
                              <Icon className="h-5 w-5" />
                            </div>

                            {hasAccess ? (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200/80 text-emerald-700 text-[11px] font-bold">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                {t('Ready')}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-100 border border-slate-200 text-slate-500 text-[11px] font-semibold">
                                <Lock className="h-3 w-3" />
                                {t('Locked')}
                              </span>
                            )}
                          </div>

                          {/* Title, Category, Full Description */}
                          <div className="space-y-1.5">
                            <div className={`font-headline text-[10.5px] font-bold uppercase tracking-wider ${app.accentText}`}>
                              {app.category || 'Enterprise Module'}
                            </div>
                            <h3 className="font-headline text-lg font-bold text-slate-900 group-hover:text-blue-700 transition-colors leading-snug">
                              {app.name}
                            </h3>
                            <p className="text-[13px] text-slate-600 leading-relaxed">
                              {app.description || 'Unified operational workspace module.'}
                            </p>
                          </div>

                          {/* Key Capability Chips */}
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {app.highlights.map((tag) => (
                              <span
                                key={tag}
                                className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-medium"
                              >
                                {tag}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>

                      {/* Bottom Launch CTA Bar */}
                      <div className="px-6 py-3.5 bg-slate-50/80 border-t border-slate-100 flex items-center justify-between">
                        {hasAccess ? (
                          <>
                            <span className="font-headline text-xs font-bold text-slate-800 group-hover:text-blue-700 transition-colors">
                              {t('Open Workspace')}
                            </span>
                            <span className="h-7 w-7 rounded-lg bg-white border border-slate-200 group-hover:bg-blue-600 group-hover:border-blue-600 group-hover:text-white text-slate-700 flex items-center justify-center transition-all">
                              <ArrowRight className="h-3.5 w-3.5 transform group-hover:translate-x-0.5 transition-transform" />
                            </span>
                          </>
                        ) : (
                          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                            <Lock className="h-3.5 w-3.5" />
                            <span>{t('Contact admin to enable')}</span>
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
              </section>
            )}
          </div>
        )}
      </main>

      {/* Clean Footer */}
      <footer className="py-4 px-5 sm:px-8 border-t border-slate-200 bg-white text-center text-[11.5px] text-slate-500">
        © {new Date().getFullYear()} {t('SAR Software Solutions')} · {t('Multitenant Enterprise Cloud Suite')}
      </footer>
    </div>
  );
};

export default SelectApp;
