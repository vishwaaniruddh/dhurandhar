import { useState, useEffect, useCallback } from 'react';
import {
  CreditCard,
  ShieldCheck,
  Save,
  Loader2,
  Copy,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Eye,
  EyeOff,
  Activity,
} from 'lucide-react';
import { apiBaseUrl, crmFetch } from '../../../utils/env.js';
import { useToast } from '../../../components/NotificationContext';
import { useI18n } from '../../../i18n/I18nContext';
import { Button, Input, Select, Badge } from '../../../components/ui';

export default function RazorpayGatewayPanel({ compact = false }) {
  const { t: _t } = useI18n();
  const toast = useToast();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [showKeySecret, setShowKeySecret] = useState(false);
  const [showWebhookSecret, setShowWebhookSecret] = useState(false);

  const [webhookUrl, setWebhookUrl] = useState('');
  const [orders, setOrders] = useState([]);
  const [summary, setSummary] = useState({ paid_count: 0, total_inr: 0, total_usd: 0 });
  const [statusMeta, setStatusMeta] = useState({
    has_key_secret: false,
    masked_key_secret: '',
    has_webhook_secret: false,
    masked_webhook_secret: '',
  });

  const [form, setForm] = useState({
    is_enabled: false,
    mode: 'test',
    key_id: '',
    key_secret: '',
    webhook_secret: '',
    business_name: 'SAR Workforce ERP',
    theme_color: '#2563EB',
  });

  const loadGateway = useCallback(async () => {
    setLoading(true);
    try {
      const res = await crmFetch(`${apiBaseUrl}/payments/razorpay`);
      const json = await res.json();
      if (json.success && json.data) {
        const g = json.data.gateway || {};
        setForm({
          is_enabled: Boolean(g.is_enabled),
          mode: g.mode === 'live' ? 'live' : 'test',
          key_id: g.key_id || '',
          key_secret: '',
          webhook_secret: '',
          business_name: g.business_name || 'SAR Workforce ERP',
          theme_color: g.theme_color || '#2563EB',
        });
        setStatusMeta({
          has_key_secret: Boolean(g.has_key_secret),
          masked_key_secret: g.masked_key_secret || '',
          has_webhook_secret: Boolean(g.has_webhook_secret),
          masked_webhook_secret: g.masked_webhook_secret || '',
        });
        setWebhookUrl(json.data.webhook_url || '');
        setOrders(Array.isArray(json.data.orders) ? json.data.orders : []);
        setSummary(json.data.summary || { paid_count: 0, total_inr: 0, total_usd: 0 });
      }
    } catch {
      toast?.error(_t('Failed to load Razorpay settings.'));
    } finally {
      setLoading(false);
    }
  }, [toast, _t]);

  useEffect(() => {
    loadGateway();
  }, [loadGateway]);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await crmFetch(`${apiBaseUrl}/payments/razorpay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_config',
          ...form,
        }),
      });
      const json = await res.json();
      if (json.success) {
        toast?.success(json.message || _t('Razorpay configuration saved.'));
        loadGateway();
      } else {
        toast?.error(json.error || _t('Could not save Razorpay settings.'));
      }
    } catch {
      toast?.error(_t('Network error saving Razorpay settings.'));
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    try {
      const res = await crmFetch(`${apiBaseUrl}/payments/razorpay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'test_connection',
          key_id: form.key_id,
          key_secret: form.key_secret,
        }),
      });
      const json = await res.json();
      if (json.success) {
        toast?.success(json.message || _t('Razorpay connection verified!'));
      } else {
        toast?.error(json.error || _t('Razorpay connection failed.'));
      }
    } catch {
      toast?.error(_t('Network error testing Razorpay connection.'));
    } finally {
      setTesting(false);
    }
  };

  const copyWebhook = async () => {
    if (!webhookUrl) return;
    try {
      await navigator.clipboard.writeText(webhookUrl);
      toast?.success(_t('Webhook URL copied.'));
    } catch {
      toast?.info(webhookUrl);
    }
  };

  if (loading) {
    return (
      <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin" /> {_t('Loading Razorpay configuration...')}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Executive Razorpay Header Card */}
      <div className="obsidian-hero-glow rounded-2xl p-5 text-white border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10.5px] font-bold uppercase tracking-wider ${
              form.is_enabled
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                : 'bg-amber-500/20 text-amber-300 border border-amber-400/30'
            }`}>
              <span className={`w-1.5 h-1.5 rounded-full ${form.is_enabled ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`} />
              {form.is_enabled ? `${form.mode.toUpperCase()} ${_t('Active')}` : _t('Not Enabled')}
            </span>
            <span className="text-[11px] font-mono text-slate-300">Razorpay Checkout v1</span>
          </div>
          <h3 className="font-headline text-lg font-extrabold text-white flex items-center gap-2">
            <CreditCard className="h-5 w-5 text-blue-400" />
            {_t('Razorpay Payment Gateway')}
          </h3>
          <p className="text-xs text-slate-300">
            {_t('Collect instant INR & USD subscription payments via UPI, Cards, NetBanking & Wallets with automatic tenant activation.')}
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0 tabular-nums">
          <div className="px-3.5 py-2 rounded-xl bg-white/5 border border-white/10 text-xs">
            <div className="text-slate-400 text-[10px] uppercase font-bold">{_t('Collected (INR)')}</div>
            <div className="font-headline text-base font-extrabold text-emerald-400">
              ₹{Number(summary.total_inr || 0).toLocaleString('en-IN')}
            </div>
          </div>
          <div className="px-3.5 py-2 rounded-xl bg-white/5 border border-white/10 text-xs">
            <div className="text-slate-400 text-[10px] uppercase font-bold">{_t('Paid Orders')}</div>
            <div className="font-headline text-base font-extrabold text-white">
              {summary.paid_count || 0}
            </div>
          </div>
        </div>
      </div>

      {/* Credentials Form */}
      <form onSubmit={handleSave} className="bg-white border border-slate-200/80 rounded-2xl p-5 sm:p-6 shadow-xs space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={form.is_enabled}
              onChange={(e) => setForm((p) => ({ ...p, is_enabled: e.target.checked }))}
              className="h-4 w-4 rounded border-slate-300 accent-blue-600"
            />
            <div>
              <span className="text-xs font-bold text-slate-900 block">
                {_t('Enable Online Payments via Razorpay')}
              </span>
              <span className="text-[11px] text-slate-500">
                {_t('Allows workspace Admins to pay & activate plans immediately inside /settings?tab=Billing and Trial Upgrade.')}
              </span>
            </div>
          </label>

          <Button type="button" variant="outline" size="sm" onClick={loadGateway} className="h-8 text-xs gap-1">
            <RefreshCw className="h-3.5 w-3.5" /> {_t('Reload')}
          </Button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          <div>
            <label className="block font-headline text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              {_t('Environment Mode')}
            </label>
            <Select
              value={form.mode}
              onChange={(e) => setForm((p) => ({ ...p, mode: e.target.value }))}
              className="focus-visible:border-blue-600"
            >
              <option value="test">{_t('Test / Sandbox Mode (rzp_test_...)')}</option>
              <option value="live">{_t('Live Production Mode (rzp_live_...)')}</option>
            </Select>
          </div>

          <div>
            <label className="block font-headline text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              {_t('Razorpay Key ID')} <span className="text-rose-600">*</span>
            </label>
            <Input
              type="text"
              placeholder={form.mode === 'live' ? 'rzp_live_xxxxxxxxxxxxxx' : 'rzp_test_xxxxxxxxxxxxxx'}
              value={form.key_id}
              onChange={(e) => setForm((p) => ({ ...p, key_id: e.target.value }))}
              className="font-mono text-xs focus-visible:border-blue-600"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="font-headline text-[11px] font-bold uppercase tracking-wider text-slate-500">
                {_t('Razorpay Key Secret')}
              </label>
              {statusMeta.has_key_secret && (
                <span className="text-[10.5px] font-mono text-emerald-600">
                  Saved: {statusMeta.masked_key_secret}
                </span>
              )}
            </div>
            <div className="relative">
              <Input
                type={showKeySecret ? 'text' : 'password'}
                placeholder={statusMeta.has_key_secret ? _t('Leave blank to keep existing secret') : _t('Enter Razorpay Key Secret')}
                value={form.key_secret}
                onChange={(e) => setForm((p) => ({ ...p, key_secret: e.target.value }))}
                className="pr-9 font-mono text-xs focus-visible:border-blue-600"
              />
              <button
                type="button"
                onClick={() => setShowKeySecret((s) => !s)}
                className="absolute right-1 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-800 p-1"
              >
                {showKeySecret ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="font-headline text-[11px] font-bold uppercase tracking-wider text-slate-500">
                {_t('Webhook Signing Secret')}
              </label>
              {statusMeta.has_webhook_secret && (
                <span className="text-[10.5px] font-mono text-emerald-600">
                  Saved: {statusMeta.masked_webhook_secret}
                </span>
              )}
            </div>
            <div className="relative">
              <Input
                type={showWebhookSecret ? 'text' : 'password'}
                placeholder={statusMeta.has_webhook_secret ? _t('Leave blank to keep existing webhook secret') : _t('Optional: Webhook secret for auto-capture')}
                value={form.webhook_secret}
                onChange={(e) => setForm((p) => ({ ...p, webhook_secret: e.target.value }))}
                className="pr-9 font-mono text-xs focus-visible:border-blue-600"
              />
              <button
                type="button"
                onClick={() => setShowWebhookSecret((s) => !s)}
                className="absolute right-1 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-800 p-1"
              >
                {showWebhookSecret ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          <div>
            <label className="block font-headline text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              {_t('Checkout Business Display Name')}
            </label>
            <Input
              type="text"
              value={form.business_name}
              onChange={(e) => setForm((p) => ({ ...p, business_name: e.target.value }))}
              className="focus-visible:border-blue-600"
            />
          </div>

          <div>
            <label className="block font-headline text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              {_t('Checkout Accent Color')}
            </label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={form.theme_color}
                onChange={(e) => setForm((p) => ({ ...p, theme_color: e.target.value }))}
                className="h-8 w-10 rounded border border-slate-200 cursor-pointer"
              />
              <Input
                type="text"
                value={form.theme_color}
                onChange={(e) => setForm((p) => ({ ...p, theme_color: e.target.value }))}
                className="font-mono text-xs"
              />
            </div>
          </div>
        </div>

        {/* Webhook Endpoint Box */}
        {webhookUrl && (
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-[10.5px] font-headline font-bold uppercase tracking-wider text-slate-500">
                {_t('Razorpay Webhook Endpoint (Subscribe to payment.captured & order.paid)')}
              </div>
              <div className="font-mono text-xs text-slate-800 truncate mt-0.5">{webhookUrl}</div>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={copyWebhook} className="h-8 text-xs gap-1.5">
              <Copy className="h-3.5 w-3.5" /> {_t('Copy URL')}
            </Button>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={testing}
            onClick={handleTest}
            className="h-9 text-xs gap-1.5 rounded-xl"
          >
            {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Activity className="h-3.5 w-3.5 text-blue-600" />}
            {_t('Test Razorpay Credentials')}
          </Button>

          <Button
            type="submit"
            disabled={saving}
            className="h-9 px-5 text-xs font-semibold gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white shadow-sm"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            {_t('Save Razorpay Settings')}
          </Button>
        </div>
      </form>

      {/* Recent Razorpay Transactions Ledger */}
      {!compact && (
        <div className="bg-white border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <div>
              <h4 className="font-headline text-sm font-bold text-slate-900">{_t('Recent Razorpay Payment Ledger')}</h4>
              <p className="text-xs text-slate-500">{_t('Real-time subscription upgrades & checkout orders across tenants.')}</p>
            </div>
            <Badge variant="outline" className="text-xs font-mono">{orders.length} {_t('Orders')}</Badge>
          </div>

          {orders.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              {_t('No Razorpay payment orders recorded yet.')}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[10.5px] font-headline font-bold uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-4">{_t('Tenant')}</th>
                    <th className="py-3 px-4">{_t('Plan & Cycle')}</th>
                    <th className="py-3 px-4">{_t('Amount')}</th>
                    <th className="py-3 px-4">{_t('Razorpay Order / Payment ID')}</th>
                    <th className="py-3 px-4">{_t('Status')}</th>
                    <th className="py-3 px-4 text-right">{_t('Date')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {orders.map((o) => {
                    const sym = o.currency === 'USD' ? '$' : '₹';
                    return (
                      <tr key={o.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{o.tenant_name || `Tenant #${o.tenant_id}`}</div>
                          <div className="text-[11px] text-slate-500">{o.user_email || o.user_name}</div>
                        </td>
                        <td className="py-3 px-4">
                          <span className="font-semibold uppercase text-slate-800">{o.plan_tier}</span>
                          <span className="text-slate-500 ml-1">({o.billing_cycle})</span>
                        </td>
                        <td className="py-3 px-4 font-headline font-bold text-slate-900 tabular-nums">
                          {sym}{Number(o.amount_display || 0).toLocaleString()}
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-slate-600">
                          <div>{o.gateway_order_id}</div>
                          {o.gateway_payment_id && <div className="text-emerald-600">{o.gateway_payment_id}</div>}
                        </td>
                        <td className="py-3 px-4">
                          {o.status === 'paid' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-semibold">
                              <CheckCircle2 className="h-3 w-3" /> Paid
                            </span>
                          ) : o.status === 'failed' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 text-[11px] font-semibold">
                              <AlertCircle className="h-3 w-3" /> Failed
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 text-[11px] font-semibold">
                              Pending
                            </span>
                          )}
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
          )}
        </div>
      )}
    </div>
  );
}
