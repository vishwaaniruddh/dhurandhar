import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Clock, AlertTriangle, CheckCircle2, Sparkles, ArrowUpRight, Loader2, ShieldCheck, CreditCard } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useSettings } from '../SettingsContext';
import { apiBaseUrl, crmFetch } from '../../utils/env.js';
import { startRazorpayBundleCheckout } from '../../utils/razorpay.js';
import { useToast } from '../NotificationContext';
import { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogFooter, Button, Badge } from '../ui';

export default function TrialBanner() {
  const navigate = useNavigate();
  const { user, fetchUser } = useAuth();
  const { saasVisibility } = useSettings();
  const showUpgradeActions = Boolean(saasVisibility?.public_pricing_visible);
  const toast = useToast();
  const trial = user?.tenant_trial;

  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [onboardOpen, setOnboardOpen] = useState(false);
  const [bundles, setBundles] = useState([]);
  const [rzpEnabled, setRzpEnabled] = useState(false);
  const [billingCycle, setBillingCycle] = useState('Monthly');
  const [requestingTier, setRequestingTier] = useState(null);
  const [completingOnboard, setCompletingOnboard] = useState(false);

  const fetchPlans = useCallback(async () => {
    try {
      const [trialRes, rzpRes] = await Promise.all([
        crmFetch(`${apiBaseUrl}/trial-status`).then((r) => r.json()),
        crmFetch(`${apiBaseUrl}/payments/razorpay`).then((r) => r.json()).catch(() => null),
      ]);
      if (trialRes.success && Array.isArray(trialRes.data?.bundle_plans)) {
        setBundles(trialRes.data.bundle_plans);
      }
      if (rzpRes?.success && rzpRes.data?.gateway?.is_enabled) {
        setRzpEnabled(true);
      }
    } catch {
      // Ignore silent preload failure
    }
  }, []);

  useEffect(() => {
    if (upgradeOpen && bundles.length === 0) {
      fetchPlans();
    }
  }, [upgradeOpen, bundles.length, fetchPlans]);

  if (!user || user.role === 'Superadmin' || !trial) return null;
  if (!['trialing', 'expired'].includes(trial.subscription_status)) return null;

  const isExpired = trial.subscription_status === 'expired' || trial.is_trial_expired;
  const isAdmin = user.role === 'Admin';
  const currency = user.currency_symbol || '₹';
  const isUsd = currency === '$';

  const handleCompleteOnboarding = async () => {
    setCompletingOnboard(true);
    try {
      const res = await crmFetch(`${apiBaseUrl}/trial-status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'complete_onboard' }),
      });
      const json = await res.json();
      if (json.success) {
        toast?.success('Workspace onboarding completed!');
        setOnboardOpen(false);
        fetchUser();
      } else {
        toast?.error(json.error || 'Could not update onboarding');
      }
    } catch {
      toast?.error('Network error updating onboarding');
    } finally {
      setCompletingOnboard(false);
    }
  };

  const handleRequestUpgrade = async (tierKey) => {
    if (rzpEnabled) {
      setRequestingTier(tierKey);
      await startRazorpayBundleCheckout({
        planTier: tierKey,
        billingCycle,
        currency: isUsd ? 'USD' : 'INR',
        onSuccess: async () => {
          setRequestingTier(null);
          toast?.success('Payment verified! Your workspace plan is now active.');
          setUpgradeOpen(false);
          await fetchUser();
        },
        onError: (err) => {
          setRequestingTier(null);
          toast?.error(err?.message || 'Razorpay payment failed.');
        },
        onDismiss: () => {
          setRequestingTier(null);
        },
      });
      return;
    }

    setUpgradeOpen(false);
    navigate(`/settings?tab=Billing&plan=${tierKey}&cycle=${billingCycle}`);
  };

  return (
    <>
      <div
        className={`mb-4 rounded-xl border px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs ${
          isExpired
            ? 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200'
            : 'border-amber-300 bg-amber-50/90 text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-amber-200'
        }`}
      >
        <div className="flex items-center gap-2.5">
          {isExpired ? (
            <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />
          ) : (
            <Clock className="h-4 w-4 text-amber-600 shrink-0" />
          )}
          <div>
            {isExpired ? (
              <span>
                <strong>Free Trial Expired</strong> — Workspace is currently in read-only mode. Upgrade your plan to resume creating and editing records.
              </span>
            ) : (
              <span>
                <strong>Free Trial Active:</strong>{' '}
                {trial.trial_days_left ?? 0} day(s) remaining
                {trial.trial_end_date ? ` (ends ${String(trial.trial_end_date).slice(0, 10)})` : ''}
                {trial.trial_user_limit ? ` · Seats used: ${trial.active_users_count || 1}/${trial.trial_user_limit}` : ''}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {isAdmin && !trial.trial_onboard && !isExpired && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setOnboardOpen(true)}
              className="h-7 text-[11px] font-semibold bg-white text-neutral-900 border-amber-300 hover:bg-amber-100"
            >
              <CheckCircle2 className="h-3.5 w-3.5 mr-1 text-emerald-600" />
              Complete Trial Setup
            </Button>
          )}
          {isAdmin && showUpgradeActions && (
            <Button
              size="sm"
              onClick={() => navigate('/settings?tab=Billing')}
              className={`h-7 text-[11px] font-semibold text-white ${
                isExpired ? 'bg-rose-600 hover:bg-rose-700' : 'bg-neutral-900 hover:bg-neutral-800'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5 mr-1" />
              Upgrade Plan
              <ArrowUpRight className="h-3 w-3 ml-0.5" />
            </Button>
          )}
        </div>
      </div>

      {/* Onboarding Checklist Modal */}
      <Dialog open={onboardOpen} onClose={() => setOnboardOpen(false)} maxWidth="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-emerald-600" />
            Trial Workspace Setup
          </DialogTitle>
          <DialogDescription>
            Confirm your initial ERP workspace setup so our team knows you are ready.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2.5 text-xs text-neutral-700 py-2">
          <div className="p-3 rounded-lg bg-neutral-50 border border-neutral-200 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>Organization & Tenant Admin provisioned ({user.tenant_name})</span>
          </div>
          <div className="p-3 rounded-lg bg-neutral-50 border border-neutral-200 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>All {(user.apps || []).length} licensed ERP modules active during trial</span>
          </div>
          <div className="p-3 rounded-lg bg-neutral-50 border border-neutral-200">
            Recommended next: Add your office GPS location under <strong>HRMS → Offices</strong>, invite up to <strong>{trial.trial_user_limit || 5}</strong> team members, or download the Android APK.
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={() => setOnboardOpen(false)}>Later</Button>
          <Button size="sm" disabled={completingOnboard} onClick={handleCompleteOnboarding} className="bg-neutral-900 text-white">
            {completingOnboard ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : null}
            Mark Setup Complete
          </Button>
        </DialogFooter>
      </Dialog>

      {/* Upgrade Plan Modal */}
      <Dialog open={upgradeOpen} onClose={() => setUpgradeOpen(false)} maxWidth="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Choose Your ERP Subscription Plan</DialogTitle>
          <DialogDescription>
            Keep all your trial data seamlessly when upgrading to a paid workspace plan.
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center justify-center gap-2 mb-3">
          {['Monthly', 'Yearly'].map((cyc) => (
            <button
              key={cyc}
              type="button"
              onClick={() => setBillingCycle(cyc)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                billingCycle === cyc
                  ? 'bg-neutral-900 text-white border-neutral-900'
                  : 'bg-white text-neutral-600 border-neutral-200'
              }`}
            >
              {cyc} {cyc === 'Yearly' ? '(Save 20%)' : ''}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {bundles.map((b) => {
            const price = billingCycle === 'Yearly'
              ? (isUsd ? b.yearly_price_usd : b.yearly_price_inr)
              : (isUsd ? b.monthly_price_usd : b.monthly_price_inr);
            const extra = isUsd ? b.extra_user_fee_usd : b.extra_user_fee_inr;
            return (
              <div
                key={b.id}
                className={`p-4 rounded-xl border flex flex-col justify-between gap-3 ${
                  b.is_recommended ? 'border-neutral-900 bg-neutral-50/70 shadow-sm' : 'border-neutral-200 bg-white'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sm text-neutral-900">{b.plan_name}</span>
                    {b.is_recommended && <Badge variant="success" className="text-[10px]">Popular</Badge>}
                  </div>
                  <div className="text-2xl font-extrabold text-neutral-900">
                    {currency}{Number(price).toLocaleString()}
                    <span className="text-xs font-normal text-neutral-500">/mo</span>
                  </div>
                  <p className="text-[11px] text-neutral-500">{b.tagline}</p>
                  <div className="text-[11px] font-semibold text-neutral-800">
                    Includes {b.included_users} users (+{currency}{extra}/extra seat)
                  </div>
                  <ul className="space-y-1 pt-1">
                    {(b.features || []).slice(0, 4).map((f, idx) => (
                      <li key={idx} className="text-[11px] text-neutral-600 flex items-start gap-1.5">
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <Button
                  size="sm"
                  disabled={requestingTier === b.tier_key}
                  onClick={() => handleRequestUpgrade(b.tier_key)}
                  className={`w-full text-xs text-white ${rzpEnabled ? 'bg-blue-600 hover:bg-blue-700' : 'bg-neutral-900 hover:bg-neutral-800'}`}
                >
                  {requestingTier === b.tier_key ? (
                    'Opening Checkout...'
                  ) : rzpEnabled ? (
                    <span className="inline-flex items-center gap-1.5">
                      <CreditCard className="h-3.5 w-3.5" />
                      Pay {currency}{Number(billingCycle === 'Yearly' ? price * 12 : price).toLocaleString()} via Razorpay
                    </span>
                  ) : (
                    `Select ${b.plan_name}`
                  )}
                </Button>
              </div>
            );
          })}
        </div>
      </Dialog>
    </>
  );
}
