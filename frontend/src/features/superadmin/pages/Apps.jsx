import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  LayoutGrid, Users, Wallet, Package, Search, Sparkles, ShieldCheck,
  Headphones, CircleDollarSign, RefreshCw, Building, Pencil, Power,
  ExternalLink, CreditCard, Layers, Save, MessageSquare, CheckCircle2, AlertCircle
} from 'lucide-react';
import { useToast } from '../../../components/NotificationContext';
import { apiBaseUrl, crmFetch } from '../../../utils/env.js';
import AppPricingModal from './AppPricingModal';
import { useI18n } from '../../../i18n/I18nContext';
import { SparklineSvg } from '../components/ExecutiveCharts';
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  Button,
  Input,
  Select,
  Badge,
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from '../../../components/ui';

const appVisuals = {
  crm: {
    icon: Sparkles,
    iconBg: 'bg-cyan-50 text-cyan-600 border-cyan-200 dark:bg-cyan-950/50 dark:text-cyan-400 dark:border-cyan-800',
    accentBar: 'bg-cyan-500',
  },
  hrms: {
    icon: Users,
    iconBg: 'bg-blue-50 text-blue-600 border-blue-200 dark:bg-blue-950/50 dark:text-blue-400 dark:border-blue-800',
    accentBar: 'bg-blue-600',
  },
  accounting: {
    icon: Wallet,
    iconBg: 'bg-violet-50 text-violet-600 border-violet-200 dark:bg-violet-950/50 dark:text-violet-400 dark:border-violet-800',
    accentBar: 'bg-violet-600',
  },
  inventory: {
    icon: Package,
    iconBg: 'bg-orange-50 text-orange-600 border-orange-200 dark:bg-orange-950/50 dark:text-orange-400 dark:border-orange-800',
    accentBar: 'bg-orange-500',
  },
  servicedesk: {
    icon: Headphones,
    iconBg: 'bg-indigo-50 text-indigo-600 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-400 dark:border-indigo-800',
    accentBar: 'bg-indigo-600',
  },
  messaging: {
    icon: MessageSquare,
    iconBg: 'bg-emerald-50 text-emerald-600 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-400 dark:border-emerald-800',
    accentBar: 'bg-emerald-600',
  },
};

const formatMoney = (val) => {
  const num = Number(val || 0);
  return '₹' + num.toLocaleString('en-IN', { maximumFractionDigits: 0 });
};

const Apps = () => {
  const { t: _t } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('All'); // 'All' | 'Active' | 'Inactive' | 'Unpriced'
  const [categoryFilter, setCategoryFilter] = useState('');
  const [dbApps, setDbApps] = useState([]);
  const [pricingModalApp, setPricingModalApp] = useState(null);
  const [editModalApp, setEditModalApp] = useState(null);
  const [editForm, setEditForm] = useState({ name: '', category: '', description: '' });
  const [savingEdit, setSavingEdit] = useState(false);
  const [togglingId, setTogglingId] = useState(null);

  const fetchApps = useCallback(async () => {
    setLoading(true);
    try {
      const res = await crmFetch(`${apiBaseUrl}/apps`);
      const data = await res.json();
      if (data.success && Array.isArray(data.data)) {
        setDbApps(data.data);
      } else {
        toast.error(data.error || _t('Failed to load enterprise modules.'));
      }
    } catch {
      toast.error(_t('Network error loading modules.'));
    } finally {
      setLoading(false);
    }
  }, [toast, _t]);

  useEffect(() => {
    fetchApps();
  }, [fetchApps]);

  const appsList = useMemo(
    () =>
      dbApps.map((app) => {
        const visuals = appVisuals[app.id] || {
          icon: LayoutGrid,
          iconBg: 'bg-neutral-100 text-neutral-700 border-neutral-200 dark:bg-neutral-800 dark:text-neutral-300 dark:border-neutral-700',
          accentBar: 'bg-neutral-700',
        };
        const plans = Array.isArray(app.plans) ? app.plans : [];
        return {
          ...app,
          ...visuals,
          plans,
          plans_count: Number(app.plans_count ?? plans.length),
          tenant_count: Number(app.tenant_count ?? 0),
          user_count: Number(app.user_count ?? 0),
          status: Number(app.is_active ?? 1) === 1 ? 'Active' : 'Inactive',
        };
      }),
    [dbApps]
  );

  const categories = useMemo(() => {
    const set = new Set();
    appsList.forEach((a) => {
      if (a.category) set.add(a.category);
    });
    return Array.from(set).sort();
  }, [appsList]);

  const filteredApps = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return appsList.filter((app) => {
      if (statusFilter === 'Active' && app.status !== 'Active') return false;
      if (statusFilter === 'Inactive' && app.status !== 'Inactive') return false;
      if (statusFilter === 'Unpriced' && app.plans_count > 0) return false;
      if (categoryFilter && app.category !== categoryFilter) return false;
      if (q) {
        const hay = `${app.id} ${app.name} ${app.category} ${app.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [appsList, searchTerm, statusFilter, categoryFilter]);

  const totals = useMemo(() => {
    const totalModules = appsList.length;
    const activeModules = appsList.filter((a) => a.status === 'Active').length;
    const totalSubscriptions = appsList.reduce((acc, a) => acc + a.tenant_count, 0);
    const totalPlans = appsList.reduce((acc, a) => acc + a.plans_count, 0);
    const totalSeats = appsList.reduce((acc, a) => acc + a.user_count, 0);
    return { totalModules, activeModules, totalSubscriptions, totalPlans, totalSeats };
  }, [appsList]);

  const allPlansFlat = useMemo(() => {
    const rows = [];
    appsList.forEach((app) => {
      app.plans.forEach((p) => {
        rows.push({
          ...p,
          app_name: app.name,
          app_ref: app,
          tenant_count: app.tenant_count,
        });
      });
    });
    return rows;
  }, [appsList]);

  const handleToggleModuleStatus = async (app) => {
    setTogglingId(app.id);
    const nextActive = app.status === 'Active' ? 0 : 1;
    try {
      const res = await crmFetch(`${apiBaseUrl}/apps`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: app.id, is_active: nextActive }),
      });
      const data = await res.json();
      if (data.success) {
        toast.success(`${app.name} ${nextActive ? _t('activated') : _t('paused')}.`);
        fetchApps();
      } else {
        toast.error(data.error || _t('Failed to update module status.'));
      }
    } catch {
      toast.error(_t('Network error updating module.'));
    } finally {
      setTogglingId(null);
    }
  };

  const openEditModule = (app) => {
    setEditModalApp(app);
    setEditForm({
      name: app.name || '',
      category: app.category || '',
      description: app.description || '',
    });
  };

  const handleSaveModuleEdit = async (e) => {
    e.preventDefault();
    if (!editModalApp || !editForm.name.trim()) {
      toast.error(_t('Module name is required.'));
      return;
    }
    setSavingEdit(true);
    try {
      const res = await crmFetch(`${apiBaseUrl}/apps`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editModalApp.id,
          name: editForm.name.trim(),
          category: editForm.category.trim() || editModalApp.category,
          description: editForm.description.trim(),
        }),
      });
      const data = await res.json();
      if (data.success) {
        toast.success(_t('Module details updated.'));
        setEditModalApp(null);
        fetchApps();
      } else {
        toast.error(data.error || _t('Failed to update module details.'));
      }
    } catch {
      toast.error(_t('Network error saving module.'));
    } finally {
      setSavingEdit(false);
    }
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Midnight Obsidian Executive Module Spotlight Banner */}
      <div className="obsidian-hero-glow rounded-2xl p-6 text-white border border-slate-800/80 shadow-md flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-blue-500/20 border border-blue-400/30 text-blue-300 text-[10.5px] font-bold uppercase tracking-wider">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            <span>{totals.activeModules}/{totals.totalModules} {_t('Modules Active Globally')}</span>
          </div>
          <h1 className="font-headline text-2xl sm:text-[26px] font-extrabold tracking-tight text-white">
            {_t('Apps & Licenses Marketplace')}
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 max-w-2xl">
            {_t('Configure module availability, standalone INR/USD pricing tiers, and inspect real-time tenant seat utilization.')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Button
            variant="outline"
            size="sm"
            onClick={async () => {
              try {
                const res = await crmFetch(`${apiBaseUrl}/superadmin/trial-controls`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ action: 'seed_module_plans' }),
                });
                const json = await res.json();
                if (json.success) {
                  toast?.success(json.message || _t('Default module pricing seeded.'));
                  fetchApps();
                } else {
                  toast?.error(json.error || _t('Failed to seed plans'));
                }
              } catch {
                toast?.error(_t('Network error seeding plans'));
              }
            }}
            className="h-9 text-xs gap-1.5 bg-white/10 hover:bg-white/15 border-white/15 text-white rounded-xl"
          >
            <CreditCard className="h-3.5 w-3.5" />
            {_t('Seed Default Plans')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={fetchApps}
            disabled={loading}
            className="h-9 text-xs gap-1.5 bg-white/10 hover:bg-white/15 border-white/15 text-white rounded-xl"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {_t('Refresh')}
          </Button>
          <Button
            size="sm"
            onClick={() => navigate('/superadmin/tenants')}
            className="h-9 text-xs gap-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl shadow-sm"
          >
            <Building className="h-3.5 w-3.5" />
            {_t('Assign to Tenants')}
            <ExternalLink className="h-3 w-3" />
          </Button>
        </div>
      </div>

      {/* 4 Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-xs flex items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-headline font-bold uppercase tracking-wider text-slate-500">{_t('Cataloged Modules')}</div>
            <div className="font-headline text-2xl font-extrabold text-slate-900 tabular-nums mt-1">{totals.totalModules}</div>
          </div>
          <SparklineSvg points={[3, 4, 4, 5, 5, 6, Math.max(totals.totalModules, 2)]} color="#0891B2" />
        </div>

        <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-xs flex items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-headline font-bold uppercase tracking-wider text-slate-500">{_t('Enabled Globally')}</div>
            <div className="font-headline text-2xl font-extrabold text-emerald-600 tabular-nums mt-1">{totals.activeModules}</div>
          </div>
          <SparklineSvg points={[2, 3, 4, 4, 5, 5, Math.max(totals.activeModules, 2)]} color="#059669" />
        </div>

        <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-xs flex items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-headline font-bold uppercase tracking-wider text-slate-500">
              {_t('Activations')} · {totals.totalSeats} {_t('Seats')}
            </div>
            <div className="font-headline text-2xl font-extrabold text-slate-900 tabular-nums mt-1">{totals.totalSubscriptions}</div>
          </div>
          <SparklineSvg points={[12, 16, 20, 24, 28, 34, Math.max(totals.totalSubscriptions, 5)]} color="#2563EB" />
        </div>

        <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-xs flex items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-headline font-bold uppercase tracking-wider text-slate-500">{_t('Pricing Plans')}</div>
            <div className="font-headline text-2xl font-extrabold text-slate-900 tabular-nums mt-1">{totals.totalPlans}</div>
          </div>
          <SparklineSvg points={[4, 6, 8, 9, 10, 12, Math.max(totals.totalPlans, 3)]} color="#D97706" />
        </div>
      </div>

      {/* Filters & Search Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { key: 'All', label: `${_t('All')} (${appsList.length})` },
            { key: 'Active', label: `${_t('Active')} (${totals.activeModules})` },
            { key: 'Inactive', label: `${_t('Paused')} (${totals.totalModules - totals.activeModules})` },
            { key: 'Unpriced', label: `${_t('Needs Pricing')} (${appsList.filter((a) => a.plans_count === 0).length})` },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStatusFilter(tab.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                statusFilter === tab.key
                  ? 'bg-neutral-900 text-white border-neutral-900 dark:bg-white dark:text-neutral-900 dark:border-white'
                  : 'bg-white dark:bg-neutral-900 text-neutral-600 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800 hover:border-neutral-300'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <Select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-9 text-xs sm:w-44 bg-white dark:bg-neutral-900"
          >
            <option value="">{_t('All Categories')}</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>{cat}</option>
            ))}
          </Select>
          <div className="relative sm:w-64">
            <Search className="h-3.5 w-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              type="text"
              placeholder={_t('Search modules...')}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-8.5 h-9 text-xs bg-white dark:bg-neutral-900"
            />
          </div>
        </div>
      </div>

      {/* Modules Card Grid */}
      {loading && appsList.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {[1, 2, 3].map((n) => (
            <Card key={n} className="h-64 animate-pulse bg-neutral-100/80 dark:bg-neutral-900/50 border-neutral-200 dark:border-neutral-800" />
          ))}
        </div>
      ) : filteredApps.length === 0 ? (
        <Card className="p-12 text-center border-dashed border-neutral-300 dark:border-neutral-800">
          <LayoutGrid className="h-8 w-8 text-neutral-300 mx-auto mb-2" />
          <p className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">{_t('No modules found matching filters.')}</p>
          <p className="text-xs text-neutral-500 mt-1">{_t('Try clearing your search or status filter.')}</p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filteredApps.map((app) => {
            const IconComp = app.icon;
            const isPaused = app.status !== 'Active';

            return (
              <Card
                key={app.id}
                className={`border-neutral-200/90 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-xs flex flex-col overflow-hidden transition-all hover:shadow-md ${
                  isPaused ? 'opacity-75' : ''
                }`}
              >
                <div className={`h-1 w-full ${app.accentBar}`} />

                <CardHeader className="p-5 pb-3 border-b border-neutral-100 dark:border-neutral-800/80">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className={`h-11 w-11 rounded-xl border flex items-center justify-center shrink-0 ${app.iconBg}`}>
                        <IconComp className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <CardTitle className="text-sm font-bold text-neutral-900 dark:text-neutral-100 leading-snug line-clamp-2">
                          {app.name}
                        </CardTitle>
                        <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                          <Badge variant="outline" className="text-[10px] font-medium">
                            {app.category || 'Enterprise'}
                          </Badge>
                          <span className="text-[10px] font-mono text-neutral-400 uppercase">{app.id}</span>
                        </div>
                      </div>
                    </div>

                    <Badge variant={isPaused ? 'secondary' : 'success'} className="text-[10px] shrink-0">
                      {isPaused ? _t('Paused') : _t('Active')}
                    </Badge>
                  </div>
                </CardHeader>

                <CardContent className="p-5 flex-1 flex flex-col justify-between gap-4">
                  <div className="space-y-4">
                    <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed line-clamp-3">
                      {app.description}
                    </p>

                    {/* Usage Metrics Row */}
                    <div className="grid grid-cols-3 gap-2">
                      <div className="p-2.5 rounded-lg bg-neutral-50 dark:bg-neutral-950/50 border border-neutral-200/70 dark:border-neutral-800 text-center">
                        <div className="text-sm font-bold font-mono text-neutral-900 dark:text-neutral-100">
                          {app.tenant_count}
                        </div>
                        <div className="text-[10px] text-neutral-500">{_t('Tenants')}</div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-neutral-50 dark:bg-neutral-950/50 border border-neutral-200/70 dark:border-neutral-800 text-center">
                        <div className="text-sm font-bold font-mono text-neutral-900 dark:text-neutral-100">
                          {app.user_count}
                        </div>
                        <div className="text-[10px] text-neutral-500">{_t('Seats')}</div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-neutral-50 dark:bg-neutral-950/50 border border-neutral-200/70 dark:border-neutral-800 text-center">
                        <div className={`text-sm font-bold font-mono ${app.plans_count === 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
                          {app.plans_count}
                        </div>
                        <div className="text-[10px] text-neutral-500">{_t('Plans')}</div>
                      </div>
                    </div>

                    {/* Live Pricing Preview */}
                    <div className="space-y-1.5">
                      <div className="text-[10.5px] font-bold uppercase tracking-wider text-neutral-400">
                        {_t('Subscription Tiers')}
                      </div>
                      {app.plans.length === 0 ? (
                        <div
                          onClick={() => setPricingModalApp(app)}
                          className="p-2.5 rounded-lg border border-dashed border-amber-300/80 bg-amber-50/50 dark:bg-amber-950/20 text-[11px] text-amber-800 dark:text-amber-300 flex items-center justify-between gap-2 cursor-pointer hover:bg-amber-50"
                        >
                          <span className="flex items-center gap-1.5 font-medium">
                            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                            {_t('No pricing plans configured')}
                          </span>
                          <span className="font-bold underline shrink-0">{_t('Add Plan')}</span>
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          {app.plans.slice(0, 2).map((pl) => (
                            <div
                              key={pl.id}
                              className="px-2.5 py-1.5 rounded-lg border border-neutral-200/80 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-950/40 flex items-center justify-between gap-2 text-[11.5px]"
                            >
                              <span className="font-semibold text-neutral-800 dark:text-neutral-200 truncate">
                                {pl.plan_name}
                                <span className="text-neutral-400 font-normal"> · {pl.included_users} seats</span>
                              </span>
                              <span className="font-mono font-bold text-neutral-900 dark:text-neutral-100 shrink-0">
                                {formatMoney(pl.base_fee)}/{pl.billing_cycle === 'Yearly' ? 'yr' : 'mo'}
                              </span>
                            </div>
                          ))}
                          {app.plans.length > 2 && (
                            <button
                              type="button"
                              onClick={() => setPricingModalApp(app)}
                              className="text-[11px] font-semibold text-blue-600 hover:underline cursor-pointer"
                            >
                              +{app.plans.length - 2} {_t('more plan(s)')}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Card Actions */}
                  <div className="pt-3 border-t border-neutral-100 dark:border-neutral-800 flex items-center gap-2">
                    <Button
                      size="sm"
                      variant={app.plans_count === 0 ? 'default' : 'outline'}
                      onClick={() => setPricingModalApp(app)}
                      className={`flex-1 h-8 text-xs gap-1.5 ${
                        app.plans_count === 0
                          ? 'bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-white dark:text-neutral-900'
                          : ''
                      }`}
                    >
                      <CircleDollarSign className="h-3.5 w-3.5" />
                      {app.plans_count > 0 ? _t('Manage Pricing') : _t('Configure Pricing')}
                    </Button>

                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => openEditModule(app)}
                      title={_t('Edit module details')}
                      className="h-8 px-2.5 text-xs"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>

                    <Button
                      size="sm"
                      variant="outline"
                      disabled={togglingId === app.id}
                      onClick={() => handleToggleModuleStatus(app)}
                      title={isPaused ? _t('Activate module') : _t('Pause module')}
                      className={`h-8 px-2.5 text-xs ${
                        isPaused
                          ? 'text-emerald-600 border-emerald-200 hover:bg-emerald-50'
                          : 'text-neutral-600 hover:text-amber-700'
                      }`}
                    >
                      <Power className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Cross-Module Subscription Plans Matrix */}
      <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-xs">
        <CardHeader className="p-5 pb-3 border-b border-neutral-100 dark:border-neutral-800 flex flex-row items-center justify-between gap-4">
          <div>
            <CardTitle className="text-sm font-bold flex items-center gap-2">
              <Layers className="h-4 w-4 text-blue-600" />
              {_t('All Active Module Pricing Tiers')}
            </CardTitle>
            <CardDescription className="text-xs mt-0.5">
              {_t('Quick comparison of configured SaaS subscription plans across every platform module.')}
            </CardDescription>
          </div>
          <Badge variant="outline" className="text-xs font-mono">
            {allPlansFlat.length} {_t('Plans')}
          </Badge>
        </CardHeader>
        <CardContent className="p-0">
          {allPlansFlat.length === 0 ? (
            <div className="py-10 text-center text-xs text-neutral-500">
              {_t('No active subscription plans created yet. Click "Configure Pricing" on any module card above.')}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="bg-neutral-50/80 dark:bg-neutral-800/40">
                    <TableHead className="text-[11px] uppercase">{_t('Module')}</TableHead>
                    <TableHead className="text-[11px] uppercase">{_t('Plan Name')}</TableHead>
                    <TableHead className="text-[11px] uppercase">{_t('Cycle')}</TableHead>
                    <TableHead className="text-[11px] uppercase">{_t('Base Fee')}</TableHead>
                    <TableHead className="text-[11px] uppercase">{_t('Included Users')}</TableHead>
                    <TableHead className="text-[11px] uppercase">{_t('Extra User Rate')}</TableHead>
                    <TableHead className="text-[11px] uppercase text-right">{_t('Action')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {allPlansFlat.map((pl) => (
                    <TableRow key={pl.id}>
                      <TableCell className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                        {pl.app_name}
                      </TableCell>
                      <TableCell className="text-xs font-medium">
                        <span className="inline-flex items-center gap-1.5">
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                          {pl.plan_name}
                        </span>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-[10px]">
                          {pl.billing_cycle}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs font-mono font-bold">
                        {formatMoney(pl.base_fee)}
                      </TableCell>
                      <TableCell className="text-xs font-mono">
                        {pl.included_users} {_t('seats')}
                      </TableCell>
                      <TableCell className="text-xs font-mono text-neutral-600 dark:text-neutral-400">
                        {formatMoney(pl.additional_user_fee)} / {_t('user')}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setPricingModalApp(pl.app_ref)}
                          className="h-7 px-2.5 text-[11px]"
                        >
                          {_t('Edit')}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Pricing Modal */}
      <AppPricingModal
        isOpen={!!pricingModalApp}
        onClose={() => setPricingModalApp(null)}
        app={pricingModalApp}
        onSaved={fetchApps}
      />

      {/* Edit Module Metadata Dialog */}
      <Dialog open={!!editModalApp} onClose={() => setEditModalApp(null)} maxWidth="md">
        <DialogHeader>
          <DialogTitle>
            <Pencil className="h-4 w-4 text-blue-600" />
            <span>{_t('Edit Module')}: {editModalApp?.id?.toUpperCase()}</span>
          </DialogTitle>
          <DialogDescription>
            {_t('Update how this module is titled and described across the Superadmin and Tenant catalogs.')}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSaveModuleEdit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-neutral-700 block">{_t('Module Name *')}</label>
            <Input
              required
              value={editForm.name}
              onChange={(e) => setEditForm((p) => ({ ...p, name: e.target.value }))}
              className="h-9 text-xs"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-neutral-700 block">{_t('Category')}</label>
            <Input
              value={editForm.category}
              onChange={(e) => setEditForm((p) => ({ ...p, category: e.target.value }))}
              placeholder="e.g. Human Resources, Finance, Logistics"
              className="h-9 text-xs"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-neutral-700 block">{_t('Description')}</label>
            <textarea
              rows={3}
              value={editForm.description}
              onChange={(e) => setEditForm((p) => ({ ...p, description: e.target.value }))}
              className="w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-xs text-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900"
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={() => setEditModalApp(null)}>
              {_t('Cancel')}
            </Button>
            <Button type="submit" size="sm" disabled={savingEdit} className="bg-neutral-900 hover:bg-neutral-800 text-white">
              <Save className="h-3.5 w-3.5 mr-1.5" />
              {savingEdit ? _t('Saving...') : _t('Save Module')}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>
    </div>
  );
};

export default Apps;
