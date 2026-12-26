import React, { useState, useEffect, useCallback } from 'react';
import {
  CreditCard,
  Info,
  AlertCircle,
  CheckCircle2,
  Sparkles,
  Loader2,
  Receipt,
  ShieldCheck,
} from 'lucide-react';
import { useToast } from '../components/NotificationContext';
import { apiBaseUrl, basePath, crmFetch } from '../utils/env';
import { startRazorpayBundleCheckout } from '../utils/razorpay';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../components/SettingsContext';
import { useI18n } from '../i18n/I18nContext';
import { Button, Badge } from '../components/ui';

const TenantBillingSettings = () => {
  const { t: _t } = useI18n();
  const { user, fetchUser } = useAuth();
  const { saasVisibility } = useSettings();
  const pricingVisible = Boolean(saasVisibility?.public_pricing_visible);
  const currency = user?.currency_symbol || '₹';
  const currencyCode = currency === '$' ? 'USD' : 'INR';
  const toast = useToast();

  const [billingData, setBillingData] = useState(null);
  const [razorpayData, setRazorpayData] = useState(null);
  const [billingCycle, setBillingCycle] = useState('Monthly');
  const [payingTier, setPayingTier] = useState(null);
  const [requestingTier, setRequestingTier] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  const fetchBillingInfo = useCallback(async () => {
    setIsLoading(true);
    try {
      const [billRes, rzpRes] = await Promise.all([
        crmFetch(`${apiBaseUrl}/subscriptions/tenant_billing`).then((r) => r.json()),
        crmFetch(`${apiBaseUrl}/payments/razorpay`).then((r) => r.json()).catch(() => null),
      ]);

      if (billRes.success) {
        setBillingData(billRes.data);
      } else {
        toast.error(_t('Failed to load billing information'));
      }
      if (rzpRes?.success && rzpRes.data) {
        setRazorpayData(rzpRes.data);
      }
    } catch {
      toast.error(_t('Network error while loading billing'));
    } finally {
      setIsLoading(false);
    }
  }, [toast, _t]);

  useEffect(() => {
    fetchBillingInfo();
  }, [fetchBillingInfo]);

  const handlePayWithRazorpay = async (bundle) => {
    setPayingTier(bundle.tier_key);
    await startRazorpayBundleCheckout({
      planTier: bundle.tier_key,
      billingCycle,
      currency: currencyCode,
      onSuccess: async () => {
        setPayingTier(null);
        toast.success(`${bundle.plan_name} (${billingCycle}) activated via Razorpay!`);
        await fetchUser?.();
        fetchBillingInfo();
      },
      onError: (err) => {
        setPayingTier(null);
        toast.error(err?.message || 'Razorpay payment failed.');
      },
      onDismiss: () => {
        setPayingTier(null);
      },
    });
  };

  const handleManualRequest = async (bundle) => {
    setRequestingTier(bundle.tier_key);
    try {
      const res = await crmFetch(`${apiBaseUrl}/trial-status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'request_upgrade',
          plan_tier: bundle.tier_key,
          billing_cycle: billingCycle,
        }),
      });
      const json = await res.json();
      if (json.success) {
        toast.success(json.message || 'Manual upgrade request submitted.');
      } else {
        toast.error(json.error || 'Could not submit request.');
      }
    } catch {
      toast.error('Network error submitting request.');
    } finally {
      setRequestingTier(null);
    }
  };

  if (isLoading) {
    return (
      <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin" /> {_t('Loading billing data...')}
      </div>
    );
  }

  const trial = razorpayData?.trial || user?.tenant_trial;
  const bundles = razorpayData?.bundle_plans || [];
  const orders = razorpayData?.orders || [];
  const rzpEnabled = Boolean(razorpayData?.gateway?.is_enabled);
  const canPay = ['Admin', 'Manager', 'Superadmin'].includes(user?.role || '');

  return (
    <div className="space-y-6">
      {/* Subscription Status Spotlight */}
      <div className="obsidian-hero-glow rounded-2xl p-6 text-white border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-white/10 border border-white/10 text-[10.5px] font-bold uppercase tracking-wider text-blue-300">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
            <span>
              {trial?.subscription_status === 'trialing'
                ? `${_t('Free Trial')} · ${trial?.trial_days_left ?? 0}d ${_t('left')}`
                : trial?.subscription_status === 'expired'
                ? _t('Trial Expired')
                : `${_t('Active Plan')}: ${String(trial?.plan_tier || 'Standard').toUpperCase()}`}
            </span>
          </div>
          <h3 className="font-headline text-xl font-extrabold text-white flex items-center gap-2">
            <CreditCard className="h-5 w-5 text-blue-400" />
            {_t('Billing, Subscriptions & Razorpay Checkout')}
          </h3>
          <p className="text-xs text-slate-300">
            {pricingVisible
              ? _t('Upgrade your workspace instantly with UPI, Credit/Debit Cards, or NetBanking powered by Razorpay.')
              : _t('Workspace modules and seat allocation are managed directly by your platform administrator.')}
          </p>
        </div>

        {billingData?.totals && (
          <div className="flex items-center gap-3 shrink-0 tabular-nums">
            <div className="px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-xs">
              <div className="text-slate-400 text-[10px] uppercase font-bold">{_t('Module Est. Monthly')}</div>
              <div className="font-headline text-lg font-extrabold text-white">
                {currency}{billingData.totals.monthly.toFixed(0)}
              </div>
            </div>
            <div className="px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-xs">
              <div className="text-slate-400 text-[10px] uppercase font-bold">{_t('Module Est. Yearly')}</div>
              <div className="font-headline text-lg font-extrabold text-emerald-400">
                {currency}{billingData.totals.yearly.toFixed(0)}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* All-in-One ERP Upgrade Cards with Razorpay Checkout */}
      {!pricingVisible ? (
        <div className="bg-white border border-slate-200/80 rounded-2xl p-6 shadow-xs flex items-start gap-3 text-xs text-slate-600">
          <Info className="h-4 w-4 text-blue-600 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold text-slate-900 text-sm">{_t('Plan Upgrades Currently Managed Offline')}</div>
            <p className="mt-1">
              {_t('Self-serve pricing and online Razorpay checkout are disabled for tenant workspaces until enabled by Superadmin.')}
            </p>
          </div>
        </div>
      ) : bundles.length > 0 && canPay && (
        <div className="bg-white border border-slate-200/80 rounded-2xl p-6 shadow-xs space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="font-headline text-base font-bold text-slate-900 flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-blue-600" />
                {_t('Upgrade or Renew Workspace Bundle')}
              </h4>
              <p className="text-xs text-slate-500 mt-0.5">
                {rzpEnabled
                  ? _t('Instant activation on successful Razorpay verification.')
                  : _t('Razorpay online checkout is not configured yet. Configure Razorpay keys in Superadmin → System Settings → Razorpay Payments.')}
              </p>
            </div>

            <div className="inline-flex p-1 rounded-xl bg-slate-100 border border-slate-200">
              {['Monthly', 'Yearly'].map((cyc) => (
                <button
                  key={cyc}
                  type="button"
                  onClick={() => setBillingCycle(cyc)}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    billingCycle === cyc
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {cyc === 'Yearly' ? _t('Yearly · Save 20%') : _t('Monthly')}
                </button>
              ))}
            </div>
          </div>

          {!rzpEnabled && Boolean(localStorage.getItem('crm_superadmin_token')) && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold">{_t('Razorpay API Keys Required')}: </span>
                  <span>
                    {_t('Superadmin must save Razorpay Key ID & Key Secret and enable checkout under System Settings → Razorpay Payments (or Tenants → Global Trial Controls → Razorpay Gateway).')}
                  </span>
                </div>
              </div>
              {Boolean(localStorage.getItem('crm_superadmin_token')) && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    const suToken = localStorage.getItem('crm_superadmin_token');
                    localStorage.setItem('crm_token', suToken);
                    localStorage.removeItem('crm_superadmin_token');
                    window.location.href = `${basePath}/settings?tab=Payment%20Gateway`;
                  }}
                  className="h-8 text-xs bg-amber-900 hover:bg-amber-950 text-white shrink-0"
                >
                  {_t('Configure Razorpay Now →')}
                </Button>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {bundles.map((b) => {
              const monthlyRate =
                billingCycle === 'Yearly'
                  ? currencyCode === 'USD'
                    ? b.yearly_price_usd
                    : b.yearly_price_inr
                  : currencyCode === 'USD'
                  ? b.monthly_price_usd
                  : b.monthly_price_inr;
              const checkoutTotal = billingCycle === 'Yearly' ? Number(monthlyRate) * 12 : Number(monthlyRate);
              const isCurrent =
                String(trial?.subscription_status || '').toLowerCase() === 'active' &&
                String(trial?.plan_tier || '').toLowerCase() === String(b.tier_key).toLowerCase();

              return (
                <div
                  key={b.id}
                  className={`rounded-2xl p-5 border flex flex-col justify-between gap-4 ${
                    b.is_recommended
                      ? 'border-blue-600 bg-blue-50/30 shadow-sm'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-headline font-bold text-sm text-slate-900">{b.plan_name}</span>
                      {isCurrent ? (
                        <Badge variant="success" className="text-[10px]">Current Plan</Badge>
                      ) : b.is_recommended ? (
                        <Badge className="text-[10px] bg-blue-600 text-white">Popular</Badge>
                      ) : null}
                    </div>
                    <div className="tabular-nums">
                      <span className="font-headline text-2xl font-extrabold text-slate-900">
                        {currency}{Number(monthlyRate).toLocaleString()}
                      </span>
                      <span className="text-xs text-slate-500"> / mo</span>
                      {billingCycle === 'Yearly' && (
                        <div className="text-[11px] font-semibold text-blue-700 mt-0.5">
                          Billed {currency}{checkoutTotal.toLocaleString()} / year
                        </div>
                      )}
                    </div>
                    <p className="text-xs text-slate-500">{b.tagline}</p>
                    <div className="text-[11px] font-semibold text-slate-700">
                      Up to {b.included_users} users · All 5 ERP Apps
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Button
                      type="button"
                      size="sm"
                      disabled={!rzpEnabled || payingTier === b.tier_key}
                      onClick={() => handlePayWithRazorpay(b)}
                      className={`w-full h-9 text-xs font-semibold rounded-xl gap-1.5 ${
                        b.is_recommended
                          ? 'bg-blue-600 hover:bg-blue-700 text-white'
                          : 'bg-slate-900 hover:bg-slate-800 text-white'
                      }`}
                    >
                      {payingTier === b.tier_key ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          <span>{_t('Opening Razorpay...')}</span>
                        </>
                      ) : (
                        <>
                          <CreditCard className="h-3.5 w-3.5" />
                          <span>
                            {rzpEnabled
                              ? `${_t('Pay')} ${currency}${checkoutTotal.toLocaleString()} ${_t('via Razorpay')}`
                              : _t('Razorpay Not Configured')}
                          </span>
                        </>
                      )}
                    </Button>

                    {!rzpEnabled && Boolean(localStorage.getItem('crm_superadmin_token')) && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={requestingTier === b.tier_key}
                        onClick={() => handleManualRequest(b)}
                        className="w-full h-8 text-[11px] font-medium rounded-xl"
                      >
                        {requestingTier === b.tier_key ? _t('Requesting...') : _t('Request Manual Invoice')}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Payment History Ledger */}
      {orders.length > 0 && (
        <div className="bg-white border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Receipt className="h-4 w-4 text-blue-600" />
              <h4 className="font-headline text-sm font-bold text-slate-900">{_t('Payment & Razorpay Receipts')}</h4>
            </div>
            <Badge variant="outline" className="text-xs font-mono">{orders.length}</Badge>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[10.5px] font-headline font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">{_t('Plan')}</th>
                  <th className="py-3 px-4">{_t('Amount')}</th>
                  <th className="py-3 px-4">{_t('Razorpay Payment ID')}</th>
                  <th className="py-3 px-4">{_t('Status')}</th>
                  <th className="py-3 px-4 text-right">{_t('Date')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orders.map((o) => {
                  const sym = o.currency === 'USD' ? '$' : '₹';
                  return (
                    <tr key={o.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-semibold text-slate-900 uppercase">
                        {o.plan_tier} <span className="text-slate-500 font-normal capitalize">({o.billing_cycle})</span>
                      </td>
                      <td className="py-3 px-4 font-headline font-bold text-slate-900 tabular-nums">
                        {sym}{Number(o.amount_display || 0).toLocaleString()}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-600">
                        {o.gateway_payment_id || o.gateway_order_id}
                      </td>
                      <td className="py-3 px-4">
                        <Badge variant={o.status === 'paid' ? 'success' : o.status === 'failed' ? 'destructive' : 'warning'} className="text-[10px]">
                          {String(o.status || '').toUpperCase()}
                        </Badge>
                      </td>
                      <td className="py-3 px-4 text-right text-slate-500 tabular-nums">
                        {o.paid_at || o.created_at}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Active Application Breakdown */}
      {billingData && (
        <div className="bg-white border border-slate-200/80 rounded-2xl p-6 shadow-xs space-y-4">
          <h4 className="font-headline text-sm font-bold text-slate-900 pb-2 border-b border-slate-100">
            {_t('Active Module Allocations')}
          </h4>

          <div className="space-y-3">
            {billingData.subscriptions.map((sub, index) => (
              <div
                key={index}
                className="p-4 rounded-xl border border-slate-200/80 bg-slate-50/40 flex flex-col gap-3"
              >
                <div className="flex justify-between items-start flex-wrap gap-3">
                  <div>
                    <h5 className="font-headline text-sm font-bold text-slate-900">{sub.app_name}</h5>
                    <div className="flex items-center gap-2 mt-1">
                      <Badge variant="outline" className="text-[10px]">{sub.plan_name}</Badge>
                      {sub.status === 'Active' ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600">
                          <CheckCircle2 className="h-3.5 w-3.5" /> {_t('Active')}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600">
                          <AlertCircle className="h-3.5 w-3.5" /> {sub.status}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="text-right tabular-nums">
                    <div className="font-headline text-lg font-extrabold text-slate-900">
                      {currency}{sub.total_fee?.toFixed(2) || '0.00'}
                      {sub.billing_cycle && (
                        <span className="text-xs font-normal text-slate-500">
                          {' '}/ {sub.billing_cycle === 'Monthly' ? _t('mo') : _t('yr')}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {sub.has_plan && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-200/70 text-xs">
                    <div>
                      <span className="text-slate-500 block">{_t('Base Fee')} ({sub.included_users} {_t('users')})</span>
                      <span className="font-semibold text-slate-800">{currency}{sub.base_fee?.toFixed(2)}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">{_t('Active Seats')}</span>
                      <span className="font-semibold text-slate-800">{sub.assigned_users} / {sub.included_users}</span>
                    </div>
                    {sub.additional_users > 0 && (
                      <div>
                        <span className="text-slate-500 block">{_t('Extra Seats')} ({sub.additional_users})</span>
                        <span className="font-semibold text-amber-600">
                          + {currency}{(sub.additional_users * sub.additional_user_fee).toFixed(2)}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {sub.assigned_users > (sub.included_users || 0) && sub.has_plan && (
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 flex items-start gap-2 text-xs text-amber-900">
                    <Info className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      {_t('Exceeded base included users. Extra seats billed at')} <strong>{currency}{sub.additional_user_fee}</strong>/{sub.billing_cycle === 'Monthly' ? _t('month') : _t('year')}.
                    </span>
                  </div>
                )}
              </div>
            ))}

            {billingData.subscriptions.length === 0 && (
              <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
                {_t('No active applications or subscriptions found.')}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default TenantBillingSettings;
