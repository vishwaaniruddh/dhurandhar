import { useState, useEffect, useCallback } from 'react';
import {
  Sparkles, Save, Loader2, CheckCircle2,
  Clock, Sliders, CreditCard
} from 'lucide-react';
import { apiBaseUrl, crmFetch } from '../../../utils/env.js';
import { useToast } from '../../../components/NotificationContext';
import { useSettings } from '../../../components/SettingsContext';
import RazorpayGatewayPanel from '../components/RazorpayGatewayPanel';
import { useI18n } from '../../../i18n/I18nContext';
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  Button,
  Input,
  Select,
  Badge,
} from '../../../components/ui';

const ALL_APPS = [
  { id: 'crm', label: 'CRM' },
  { id: 'hrms', label: 'HRMS' },
  { id: 'inventory', label: 'Inventory' },
  { id: 'accounting', label: 'Accounting' },
  { id: 'servicedesk', label: 'Service Desk' },
];

export function GlobalTrialControlsModal({ isOpen, onClose, onSaved }) {
  const { t: _t } = useI18n();
  const toast = useToast();
  const { refetchSettings } = useSettings();
  const [tab, setTab] = useState('settings'); // 'settings' | 'bundles'
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savingBundleId, setSavingBundleId] = useState(null);

  const [config, setConfig] = useState({
    self_serve_enabled: true,
    public_trial_visible: false,
    public_pricing_visible: false,
    default_trial_days: 14,
    default_trial_user_limit: 5,
    default_trial_apps: ['crm', 'hrms', 'inventory', 'accounting', 'servicedesk'],
    require_email_otp: false,
    auto_seed_starter_data: true,
    enforce_readonly_on_expiry: true,
    promo_badge_text: '',
    default_apk_url: '',
    support_email: '',
    support_whatsapp: '',
  });
  const [bundles, setBundles] = useState([]);

  const loadControls = useCallback(async () => {
    setLoading(true);
    try {
      const res = await crmFetch(`${apiBaseUrl}/superadmin/trial-controls`);
      const json = await res.json();
      if (json.success && json.data) {
        if (json.data.config) setConfig(json.data.config);
        if (Array.isArray(json.data.bundle_plans)) setBundles(json.data.bundle_plans);
      } else {
        toast?.error(json.error || _t('Failed to load trial controls'));
      }
    } catch {
      toast?.error(_t('Network error loading trial controls'));
    } finally {
      setLoading(false);
    }
  }, [toast, _t]);

  useEffect(() => {
    if (isOpen) loadControls();
  }, [isOpen, loadControls]);

  const handleSaveConfig = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await crmFetch(`${apiBaseUrl}/superadmin/trial-controls`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'save_config', ...config }),
      });
      const json = await res.json();
      if (json.success) {
        toast?.success(_t('Global SaaS trial & visibility controls saved.'));
        refetchSettings?.();
        onSaved?.();
      } else {
        toast?.error(json.error || _t('Failed to save settings'));
      }
    } catch {
      toast?.error(_t('Network error saving settings'));
    } finally {
      setSaving(false);
    }
  };

  const handleSaveBundle = async (bundle) => {
    setSavingBundleId(bundle.id);
    try {
      const res = await crmFetch(`${apiBaseUrl}/superadmin/trial-controls`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'save_bundle_plan', ...bundle }),
      });
      const json = await res.json();
      if (json.success) {
        toast?.success(`${bundle.plan_name} saved.`);
        if (Array.isArray(json.data)) setBundles(json.data);
        onSaved?.();
      } else {
        toast?.error(json.error || _t('Failed to save bundle tier'));
      }
    } catch {
      toast?.error(_t('Network error saving bundle tier'));
    } finally {
      setSavingBundleId(null);
    }
  };

  const toggleTrialApp = (appId) => {
    setConfig((prev) => {
      const cur = Array.isArray(prev.default_trial_apps) ? prev.default_trial_apps : [];
      const next = cur.includes(appId) ? cur.filter((a) => a !== appId) : [...cur, appId];
      return { ...prev, default_trial_apps: next };
    });
  };

  return (
    <Dialog open={isOpen} onClose={onClose} maxWidth="max-w-4xl">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <Sparkles className="h-5 w-5 text-amber-500" />
          {_t('Superadmin SaaS Trial & Pricing Controls')}
        </DialogTitle>
        <DialogDescription>
          {_t('Control public free-trial duration, user limits, OTP enforcement, trial expiry lock, and All-in-One ERP pricing bundles.')}
        </DialogDescription>
      </DialogHeader>

      <div className="flex items-center gap-2 border-b border-neutral-200 pb-2 mb-3">
        <Button
          type="button"
          size="sm"
          variant={tab === 'settings' ? 'default' : 'outline'}
          onClick={() => setTab('settings')}
          className="h-8 text-xs gap-1.5"
        >
          <Sliders className="h-3.5 w-3.5" /> {_t('Trial Rules & Onboarding')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant={tab === 'bundles' ? 'default' : 'outline'}
          onClick={() => setTab('bundles')}
          className="h-8 text-xs gap-1.5"
        >
          <CreditCard className="h-3.5 w-3.5" /> {_t('ERP Bundle Pricing Tiers')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant={tab === 'razorpay' ? 'default' : 'outline'}
          onClick={() => setTab('razorpay')}
          className="h-8 text-xs gap-1.5"
        >
          <CreditCard className="h-3.5 w-3.5 text-blue-500" /> {_t('Razorpay Gateway')}
        </Button>
      </div>

      {tab === 'razorpay' ? (
        <div className="max-h-[65vh] overflow-y-auto pr-1">
          <RazorpayGatewayPanel compact />
        </div>
      ) : loading ? (
        <div className="py-12 flex items-center justify-center text-neutral-400 gap-2 text-xs">
          <Loader2 className="h-4 w-4 animate-spin" /> {_t('Loading SaaS controls...')}
        </div>
      ) : tab === 'settings' ? (
        <form onSubmit={handleSaveConfig} className="space-y-4 max-h-[65vh] overflow-y-auto pr-1">
          {/* Management Approval: Public Visibility Gates */}
          <div className="p-3.5 rounded-xl border border-amber-300/80 bg-amber-50/70 space-y-2.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-amber-900">
              {_t('Management Approval · Public Visibility Gates')}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex items-center justify-between p-3 rounded-xl border border-amber-200 bg-white cursor-pointer">
                <div>
                  <div className="text-xs font-bold text-neutral-900">{_t('Show Public Trial & Landing Page')}</div>
                  <div className="text-[11px] text-neutral-500">{_t('Expose / overview & /signup free trial to public visitors (OFF = redirect to /login)')}</div>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(config.public_trial_visible)}
                  onChange={(e) => setConfig((p) => ({ ...p, public_trial_visible: e.target.checked }))}
                  className="h-4 w-4 accent-blue-600"
                />
              </label>

              <label className="flex items-center justify-between p-3 rounded-xl border border-amber-200 bg-white cursor-pointer">
                <div>
                  <div className="text-xs font-bold text-neutral-900">{_t('Show Public Pricing Page')}</div>
                  <div className="text-[11px] text-neutral-500">{_t('Expose /pricing & pricing links on /login (OFF = private until approved)')}</div>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(config.public_pricing_visible)}
                  onChange={(e) => setConfig((p) => ({ ...p, public_pricing_visible: e.target.checked }))}
                  className="h-4 w-4 accent-blue-600"
                />
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex items-center justify-between p-3 rounded-xl border border-neutral-200 cursor-pointer">
              <div>
                <div className="text-xs font-bold text-neutral-900">{_t('Enable Public Self-Serve Signup')}</div>
                <div className="text-[11px] text-neutral-500">{_t('Allow new users to spin up 14-day trial workspaces from /signup')}</div>
              </div>
              <input
                type="checkbox"
                checked={Boolean(config.self_serve_enabled)}
                onChange={(e) => setConfig((p) => ({ ...p, self_serve_enabled: e.target.checked }))}
                className="h-4 w-4 accent-neutral-900"
              />
            </label>

            <label className="flex items-center justify-between p-3 rounded-xl border border-neutral-200 cursor-pointer">
              <div>
                <div className="text-xs font-bold text-neutral-900">{_t('Read-Only Lock When Trial Expires')}</div>
                <div className="text-[11px] text-neutral-500">{_t('Block new writes after trial_end_date while letting users view & upgrade')}</div>
              </div>
              <input
                type="checkbox"
                checked={Boolean(config.enforce_readonly_on_expiry)}
                onChange={(e) => setConfig((p) => ({ ...p, enforce_readonly_on_expiry: e.target.checked }))}
                className="h-4 w-4 accent-neutral-900"
              />
            </label>

            <label className="flex items-center justify-between p-3 rounded-xl border border-neutral-200 cursor-pointer">
              <div>
                <div className="text-xs font-bold text-neutral-900">{_t('Require Email OTP Verification')}</div>
                <div className="text-[11px] text-neutral-500">{_t('Send 6-digit email OTP before activating trial workspace')}</div>
              </div>
              <input
                type="checkbox"
                checked={Boolean(config.require_email_otp)}
                onChange={(e) => setConfig((p) => ({ ...p, require_email_otp: e.target.checked }))}
                className="h-4 w-4 accent-neutral-900"
              />
            </label>

            <label className="flex items-center justify-between p-3 rounded-xl border border-neutral-200 cursor-pointer">
              <div>
                <div className="text-xs font-bold text-neutral-900">{_t('Auto-Seed Starter Data')}</div>
                <div className="text-[11px] text-neutral-500">{_t('Preload shifts, leave types, lead sources & Admin employee record')}</div>
              </div>
              <input
                type="checkbox"
                checked={Boolean(config.auto_seed_starter_data)}
                onChange={(e) => setConfig((p) => ({ ...p, auto_seed_starter_data: e.target.checked }))}
                className="h-4 w-4 accent-neutral-900"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-neutral-600 mb-1">{_t('Default Free Trial Days')}</label>
              <Input
                type="number"
                min="1"
                max="365"
                value={config.default_trial_days}
                onChange={(e) => setConfig((p) => ({ ...p, default_trial_days: parseInt(e.target.value, 10) || 14 }))}
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-neutral-600 mb-1">{_t('Default Trial Seat Limit (Active Users)')}</label>
              <Input
                type="number"
                min="1"
                max="500"
                value={config.default_trial_user_limit}
                onChange={(e) => setConfig((p) => ({ ...p, default_trial_user_limit: parseInt(e.target.value, 10) || 5 }))}
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-neutral-600 mb-1.5">{_t('Default Unlocked Modules in Free Trial (Superadmin Never Included)')}</label>
            <div className="flex flex-wrap gap-2">
              {ALL_APPS.map((app) => {
                const active = (config.default_trial_apps || []).includes(app.id);
                return (
                  <button
                    key={app.id}
                    type="button"
                    onClick={() => toggleTrialApp(app.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                      active
                        ? 'bg-neutral-900 text-white border-neutral-900'
                        : 'bg-neutral-50 text-neutral-700 border-neutral-200'
                    }`}
                  >
                    {app.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-neutral-600 mb-1">{_t('Landing Page Promo Badge')}</label>
              <Input
                value={config.promo_badge_text || ''}
                onChange={(e) => setConfig((p) => ({ ...p, promo_badge_text: e.target.value }))}
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-neutral-600 mb-1">{_t('Public Android APK Download URL')}</label>
              <Input
                value={config.default_apk_url || ''}
                onChange={(e) => setConfig((p) => ({ ...p, default_apk_url: e.target.value }))}
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-neutral-600 mb-1">{_t('Sales / Upgrade Notification Email')}</label>
              <Input
                type="email"
                value={config.support_email || ''}
                onChange={(e) => setConfig((p) => ({ ...p, support_email: e.target.value }))}
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-neutral-600 mb-1">{_t('Support WhatsApp Number')}</label>
              <Input
                placeholder="+91..."
                value={config.support_whatsapp || ''}
                onChange={(e) => setConfig((p) => ({ ...p, support_whatsapp: e.target.value }))}
              />
            </div>
          </div>

          <DialogFooter className="pt-3 border-t border-neutral-200">
            <Button type="button" variant="outline" size="sm" onClick={onClose}>{_t('Close')}</Button>
            <Button type="submit" size="sm" disabled={saving} className="gap-1.5 bg-neutral-900 text-white">
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              {_t('Save Global Trial Settings')}
            </Button>
          </DialogFooter>
        </form>
      ) : (
        <div className="space-y-3 max-h-[65vh] overflow-y-auto pr-1">
          {bundles.map((b) => (
            <div key={b.id} className="p-4 rounded-xl border border-neutral-200 space-y-3 bg-neutral-50/40">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-sm text-neutral-900">{b.plan_name}</span>
                  <Badge variant="outline" className="text-[10px] font-mono">{b.tier_key}</Badge>
                  {b.is_recommended && <Badge variant="success" className="text-[10px]">Recommended</Badge>}
                </div>
                <Button
                  type="button"
                  size="sm"
                  disabled={savingBundleId === b.id}
                  onClick={() => handleSaveBundle(b)}
                  className="h-7 text-xs gap-1 bg-neutral-900 text-white"
                >
                  {savingBundleId === b.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}
                  {_t('Save Tier')}
                </Button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="block text-[10.5px] text-neutral-500">Monthly (₹ INR)</label>
                  <Input
                    type="number"
                    value={b.monthly_price_inr}
                    onChange={(e) => setBundles((prev) => prev.map((x) => x.id === b.id ? { ...x, monthly_price_inr: e.target.value } : x))}
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] text-neutral-500">Yearly/mo (₹ INR)</label>
                  <Input
                    type="number"
                    value={b.yearly_price_inr}
                    onChange={(e) => setBundles((prev) => prev.map((x) => x.id === b.id ? { ...x, yearly_price_inr: e.target.value } : x))}
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] text-neutral-500">Monthly ($ USD)</label>
                  <Input
                    type="number"
                    value={b.monthly_price_usd}
                    onChange={(e) => setBundles((prev) => prev.map((x) => x.id === b.id ? { ...x, monthly_price_usd: e.target.value } : x))}
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] text-neutral-500">Yearly/mo ($ USD)</label>
                  <Input
                    type="number"
                    value={b.yearly_price_usd}
                    onChange={(e) => setBundles((prev) => prev.map((x) => x.id === b.id ? { ...x, yearly_price_usd: e.target.value } : x))}
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] text-neutral-500">Included Seats</label>
                  <Input
                    type="number"
                    value={b.included_users}
                    onChange={(e) => setBundles((prev) => prev.map((x) => x.id === b.id ? { ...x, included_users: e.target.value } : x))}
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] text-neutral-500">Extra User (₹/mo)</label>
                  <Input
                    type="number"
                    value={b.extra_user_fee_inr}
                    onChange={(e) => setBundles((prev) => prev.map((x) => x.id === b.id ? { ...x, extra_user_fee_inr: e.target.value } : x))}
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] text-neutral-500">Extra User ($/mo)</label>
                  <Input
                    type="number"
                    value={b.extra_user_fee_usd}
                    onChange={(e) => setBundles((prev) => prev.map((x) => x.id === b.id ? { ...x, extra_user_fee_usd: e.target.value } : x))}
                  />
                </div>
                <label className="flex items-center gap-2 text-xs font-medium pt-4 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(b.is_recommended)}
                    onChange={(e) => setBundles((prev) => prev.map((x) => x.id === b.id ? { ...x, is_recommended: e.target.checked } : x))}
                  />
                  {_t('Highlight Recommended')}
                </label>
              </div>
            </div>
          ))}
        </div>
      )}
    </Dialog>
  );
}

export function TenantTrialEditorModal({ isOpen, onClose, tenant, onSaved }) {
  const { t: _t } = useI18n();
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    subscription_status: 'trialing',
    plan_tier: 'trial',
    trial_start_date: '',
    trial_end_date: '',
    trial_onboard: false,
    trial_user_limit: '',
    billing_cycle: 'Monthly',
  });

  useEffect(() => {
    if (isOpen && tenant) {
      setForm({
        subscription_status: tenant.subscription_status || 'active',
        plan_tier: tenant.plan_tier || 'custom',
        trial_start_date: tenant.trial_start_date ? String(tenant.trial_start_date).slice(0, 10) : '',
        trial_end_date: tenant.trial_end_date ? String(tenant.trial_end_date).slice(0, 10) : '',
        trial_onboard: Boolean(Number(tenant.trial_onboard)),
        trial_user_limit: tenant.trial_user_limit !== null && tenant.trial_user_limit !== undefined ? String(tenant.trial_user_limit) : '',
        billing_cycle: tenant.billing_cycle || 'Monthly',
      });
    }
  }, [isOpen, tenant]);

  const handleSave = async (overridePayload = {}) => {
    if (!tenant?.id) return;
    setSaving(true);
    try {
      const res = await crmFetch(`${apiBaseUrl}/superadmin/trial-controls`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_tenant_trial',
          tenant_id: tenant.id,
          ...form,
          ...overridePayload,
        }),
      });
      const json = await res.json();
      if (json.success) {
        toast?.success(`Updated trial/subscription controls for ${tenant.name}`);
        onSaved?.();
        onClose();
      } else {
        toast?.error(json.error || _t('Failed to update tenant trial'));
      }
    } catch {
      toast?.error(_t('Network error updating tenant trial'));
    } finally {
      setSaving(false);
    }
  };

  if (!tenant) return null;

  return (
    <Dialog open={isOpen} onClose={onClose} maxWidth="max-w-xl">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <Clock className="h-5 w-5 text-blue-600" />
          {_t('Manage Trial & Subscription')} — {tenant.name}
        </DialogTitle>
        <DialogDescription>
          {_t('Directly control trial_start_date, trial_end_date, trial_onboard, seat limits, and active paid conversion.')}
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" disabled={saving} onClick={() => handleSave({ extend_days: 7, subscription_status: 'trialing' })} className="h-8 text-xs">
            +7 Days Trial
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={saving} onClick={() => handleSave({ extend_days: 14, subscription_status: 'trialing' })} className="h-8 text-xs">
            +14 Days Trial
          </Button>
          <Button type="button" size="sm" disabled={saving} onClick={() => handleSave({ subscription_status: 'active', plan_tier: form.plan_tier === 'trial' ? 'growth' : form.plan_tier })} className="h-8 text-xs bg-emerald-600 hover:bg-emerald-700 text-white">
            <CheckCircle2 className="h-3.5 w-3.5 mr-1" /> {_t('Convert to Paid Active')}
          </Button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-neutral-600 mb-1">Subscription Status</label>
            <Select value={form.subscription_status} onChange={(e) => setForm((p) => ({ ...p, subscription_status: e.target.value }))}>
              <option value="trialing">Trialing</option>
              <option value="active">Paid Active</option>
              <option value="expired">Expired (Read-Only)</option>
              <option value="suspended">Suspended</option>
            </Select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-neutral-600 mb-1">Plan Tier</label>
            <Select value={form.plan_tier} onChange={(e) => setForm((p) => ({ ...p, plan_tier: e.target.value }))}>
              <option value="trial">Trial (All Apps)</option>
              <option value="starter">Starter ERP</option>
              <option value="growth">Growth ERP</option>
              <option value="scale">Scale / Enterprise</option>
              <option value="custom">Custom</option>
            </Select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-neutral-600 mb-1">trial_start_date</label>
            <Input type="date" value={form.trial_start_date} onChange={(e) => setForm((p) => ({ ...p, trial_start_date: e.target.value }))} />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-neutral-600 mb-1">trial_end_date</label>
            <Input type="date" value={form.trial_end_date} onChange={(e) => setForm((p) => ({ ...p, trial_end_date: e.target.value }))} />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-neutral-600 mb-1">Trial User Seat Limit</label>
            <Input
              type="number"
              min="1"
              placeholder="Unlimited if blank"
              value={form.trial_user_limit}
              onChange={(e) => setForm((p) => ({ ...p, trial_user_limit: e.target.value }))}
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-neutral-600 mb-1">Billing Cycle</label>
            <Select value={form.billing_cycle} onChange={(e) => setForm((p) => ({ ...p, billing_cycle: e.target.value }))}>
              <option value="Monthly">Monthly</option>
              <option value="Yearly">Yearly</option>
            </Select>
          </div>
        </div>

        <label className="flex items-center justify-between p-3 rounded-xl border border-neutral-200 cursor-pointer">
          <div>
            <div className="text-xs font-bold text-neutral-900">trial_onboard (Onboarding Completed)</div>
            <div className="text-[11px] text-neutral-500">
              {tenant.trial_onboarded_at ? `Onboarded at ${tenant.trial_onboarded_at}` : 'Tracks whether workspace finished initial onboarding'}
            </div>
          </div>
          <input
            type="checkbox"
            checked={Boolean(form.trial_onboard)}
            onChange={(e) => setForm((p) => ({ ...p, trial_onboard: e.target.checked }))}
            className="h-4 w-4 accent-emerald-600"
          />
        </label>

        {(tenant.signup_source || tenant.utm_source) && (
          <div className="p-2.5 rounded-lg bg-neutral-50 border border-neutral-200 text-[11px] text-neutral-600">
            Source: <strong>{tenant.signup_source || 'superadmin'}</strong>
            {tenant.utm_source ? ` · utm_source=${tenant.utm_source}` : ''}
            {tenant.utm_campaign ? ` · utm_campaign=${tenant.utm_campaign}` : ''}
          </div>
        )}
      </div>

      <DialogFooter className="pt-3 border-t border-neutral-200">
        <Button type="button" variant="outline" size="sm" onClick={onClose}>{_t('Cancel')}</Button>
        <Button type="button" size="sm" disabled={saving} onClick={() => handleSave()} className="gap-1.5 bg-neutral-900 text-white">
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          {_t('Save Trial Controls')}
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
