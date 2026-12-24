import React, { useState, useEffect, useCallback } from 'react';
import {
  Plus, Trash2, Save, CreditCard, Loader2, Users, Sparkles, CheckCircle2
} from 'lucide-react';
import { apiBaseUrl, crmFetch } from '../../../utils/env.js';
import { useToast, useConfirm } from '../../../components/NotificationContext';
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

const PLAN_PRESETS = [
  { label: 'Starter (₹999/mo · 5 seats)', plan_name: 'Starter', base_fee: 999, included_users: 5, additional_user_fee: 149, billing_cycle: 'Monthly' },
  { label: 'Growth (₹2,499/mo · 15 seats)', plan_name: 'Growth', base_fee: 2499, included_users: 15, additional_user_fee: 119, billing_cycle: 'Monthly' },
  { label: 'Enterprise (₹24,999/yr · 50 seats)', plan_name: 'Enterprise Annual', base_fee: 24999, included_users: 50, additional_user_fee: 999, billing_cycle: 'Yearly' },
];

const AppPricingModal = ({ isOpen, onClose, app, onSaved }) => {
  const { t: _t } = useI18n();
  const toast = useToast();
  const confirm = useConfirm();
  const [plans, setPlans] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [savingId, setSavingId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  const fetchPlans = useCallback(async () => {
    if (!app?.id) return;
    setIsLoading(true);
    try {
      const res = await crmFetch(`${apiBaseUrl}/subscriptions/plans?app_id=${encodeURIComponent(app.id)}`);
      const data = await res.json();
      if (data.success) {
        setPlans(Array.isArray(data.data) ? data.data : []);
      } else {
        toast.error(data.error || _t('Failed to fetch pricing plans'));
      }
    } catch {
      toast.error(_t('Network error loading pricing plans'));
    } finally {
      setIsLoading(false);
    }
  }, [app?.id, toast, _t]);

  useEffect(() => {
    if (isOpen && app?.id) {
      fetchPlans();
    } else if (!isOpen) {
      setPlans([]);
    }
  }, [isOpen, app?.id, fetchPlans]);

  const handleAddPlan = (preset = null) => {
    setPlans((prev) => [
      ...prev,
      {
        id: 'new_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        app_id: app.id,
        plan_name: preset?.plan_name || '',
        base_fee: preset?.base_fee ?? 0,
        included_users: preset?.included_users ?? 5,
        additional_user_fee: preset?.additional_user_fee ?? 0,
        billing_cycle: preset?.billing_cycle || 'Monthly',
        isNew: true,
      },
    ]);
  };

  const handleChange = (id, field, value) => {
    setPlans((prev) => prev.map((p) => (p.id === id ? { ...p, [field]: value } : p)));
  };

  const handleSavePlan = async (plan) => {
    if (!String(plan.plan_name || '').trim()) {
      toast.error(_t('Plan name is required (e.g. Starter, Pro, Enterprise).'));
      return;
    }
    setSavingId(plan.id);
    try {
      const method = plan.isNew ? 'POST' : 'PUT';
      const payload = {
        ...plan,
        plan_name: String(plan.plan_name).trim(),
        base_fee: Number.isFinite(Number(plan.base_fee)) ? Math.max(0, Number(plan.base_fee)) : 0,
        included_users: Number.isFinite(Number(plan.included_users)) ? Math.max(1, parseInt(plan.included_users, 10)) : 1,
        additional_user_fee: Number.isFinite(Number(plan.additional_user_fee)) ? Math.max(0, Number(plan.additional_user_fee)) : 0,
      };
      const res = await crmFetch(`${apiBaseUrl}/subscriptions/plans`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (data.success) {
        toast.success(data.message || _t('Pricing plan saved.'));
        await fetchPlans();
        if (typeof onSaved === 'function') onSaved();
      } else {
        toast.error(data.error || _t('Failed to save plan'));
      }
    } catch {
      toast.error(_t('Network error saving plan'));
    } finally {
      setSavingId(null);
    }
  };

  const handleDeletePlan = async (plan) => {
    if (plan.isNew) {
      setPlans((prev) => prev.filter((p) => p.id !== plan.id));
      return;
    }

    const ok = await confirm(
      `Remove pricing tier "${plan.plan_name}" from ${app.name}? Existing tenant subscriptions keep historical integrity.`,
      'Remove Pricing Plan'
    );
    if (!ok) return;

    setDeletingId(plan.id);
    try {
      const res = await crmFetch(`${apiBaseUrl}/subscriptions/plans?id=${plan.id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (data.success) {
        toast.success(_t('Plan removed.'));
        await fetchPlans();
        if (typeof onSaved === 'function') onSaved();
      } else {
        toast.error(data.error || _t('Failed to delete plan'));
      }
    } catch {
      toast.error(_t('Network error removing plan'));
    } finally {
      setDeletingId(null);
    }
  };

  if (!isOpen || !app) return null;

  return (
    <Dialog open={isOpen} onClose={onClose} maxWidth="3xl">
      <DialogHeader>
        <DialogTitle>
          <div className="h-8 w-8 rounded-lg bg-blue-50 text-blue-600 border border-blue-200 flex items-center justify-center shrink-0">
            <CreditCard className="h-4 w-4" />
          </div>
          <span>{app.name} — {_t('Pricing Configuration')}</span>
        </DialogTitle>
        <DialogDescription>
          {_t('Define subscription tiers, base seat allowances, and per-additional-user billing rates for this module.')}
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-4">
        {/* Quick Starter Presets */}
        <div className="flex flex-wrap items-center gap-2 p-3 rounded-xl bg-neutral-50 border border-neutral-200/80">
          <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-500 flex items-center gap-1 mr-1">
            <Sparkles className="h-3.5 w-3.5 text-amber-500" /> {_t('Quick Presets:')}
          </span>
          {PLAN_PRESETS.map((preset) => (
            <button
              key={preset.plan_name}
              type="button"
              onClick={() => handleAddPlan(preset)}
              className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white border border-neutral-200 text-neutral-700 hover:border-blue-400 hover:text-blue-700 transition-colors cursor-pointer"
            >
              + {preset.label}
            </button>
          ))}
        </div>

        {isLoading ? (
          <div className="py-14 flex flex-col items-center justify-center gap-2 text-neutral-500">
            <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
            <span className="text-xs font-medium">{_t('Loading subscription tiers...')}</span>
          </div>
        ) : plans.length === 0 ? (
          <div className="py-10 px-6 text-center rounded-xl border border-dashed border-neutral-300 bg-neutral-50/70 space-y-2">
            <CreditCard className="h-7 w-7 text-neutral-400 mx-auto" />
            <p className="text-sm font-semibold text-neutral-800">{_t('No pricing plans configured for this module.')}</p>
            <p className="text-xs text-neutral-500 max-w-md mx-auto">
              {_t('Use a quick preset above or click "Add New Pricing Plan" below to set up monthly or annual tiers.')}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {plans.map((plan, idx) => {
              const base = Number(plan.base_fee) || 0;
              const inc = Math.max(1, parseInt(plan.included_users, 10) || 1);
              const extra = Number(plan.additional_user_fee) || 0;
              const isSaving = savingId === plan.id;
              const isDeleting = deletingId === plan.id;

              return (
                <div
                  key={plan.id}
                  className={`rounded-xl border p-4 space-y-3 transition-colors ${
                    plan.isNew ? 'border-blue-300 bg-blue-50/30' : 'border-neutral-200 bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Badge variant={plan.isNew ? 'info' : 'outline'} className="text-[10.5]">
                        {plan.isNew ? _t('Unsaved Tier') : `${_t('Tier')} #${idx + 1}`}
                      </Badge>
                      <span className="text-xs text-neutral-500 flex items-center gap-1">
                        <Users className="h-3 w-3" />
                        {`${base.toLocaleString('en-IN')} base (${inc} users) + ${extra.toLocaleString('en-IN')}/extra · ${plan.billing_cycle}`}
                      </span>
                    </div>
                    {!plan.isNew && (
                      <Badge variant="success" className="text-[10px] gap-1">
                        <CheckCircle2 className="h-3 w-3" /> {_t('Active')}
                      </Badge>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                    <div className="lg:col-span-2 space-y-1">
                      <label className="text-[11px] font-semibold text-neutral-600 block">
                        {_t('Plan Name')} *
                      </label>
                      <Input
                        type="text"
                        value={plan.plan_name}
                        onChange={(e) => handleChange(plan.id, 'plan_name', e.target.value)}
                        placeholder={_t('e.g. Starter, Business Pro')}
                        className="h-9 text-xs"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-neutral-600 block">
                        {_t('Billing Cycle')}
                      </label>
                      <Select
                        value={plan.billing_cycle}
                        onChange={(e) => handleChange(plan.id, 'billing_cycle', e.target.value)}
                        className="h-9 text-xs"
                      >
                        <option value="Monthly">{_t('Monthly')}</option>
                        <option value="Yearly">{_t('Yearly')}</option>
                      </Select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-neutral-600 block">
                        {_t('Base Fee')}
                      </label>
                      <Input
                        type="number"
                        min={0}
                        step="0.01"
                        value={plan.base_fee}
                        onChange={(e) => handleChange(plan.id, 'base_fee', e.target.value)}
                        className="h-9 text-xs font-mono"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-neutral-600 block truncate">
                          {_t('Seats')}
                        </label>
                        <Input
                          type="number"
                          min={1}
                          value={plan.included_users}
                          onChange={(e) => handleChange(plan.id, 'included_users', e.target.value)}
                          className="h-9 text-xs font-mono"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-neutral-600 block truncate">
                          {_t('+User Fee')}
                        </label>
                        <Input
                          type="number"
                          min={0}
                          step="0.01"
                          value={plan.additional_user_fee}
                          onChange={(e) => handleChange(plan.id, 'additional_user_fee', e.target.value)}
                          className="h-9 text-xs font-mono"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-100">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isDeleting || isSaving}
                      onClick={() => handleDeletePlan(plan)}
                      className="h-8 text-xs text-rose-600 border-rose-200 hover:bg-rose-50"
                    >
                      {isDeleting ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : <Trash2 className="h-3.5 w-3.5 mr-1" />}
                      {_t('Remove')}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={isSaving || isDeleting}
                      onClick={() => handleSavePlan(plan)}
                      className="h-8 text-xs bg-neutral-900 hover:bg-neutral-800 text-white"
                    >
                      {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : <Save className="h-3.5 w-3.5 mr-1" />}
                      {plan.isNew ? _t('Create Plan') : _t('Update Plan')}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <Button
          type="button"
          variant="outline"
          onClick={() => handleAddPlan(null)}
          className="w-full h-10 border-dashed border-neutral-300 text-xs font-semibold text-neutral-700 hover:border-blue-400 hover:text-blue-700"
        >
          <Plus className="h-4 w-4 mr-1.5" /> {_t('Add New Pricing Plan')}
        </Button>
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" size="sm" onClick={onClose}>
          {_t('Done')}
        </Button>
      </DialogFooter>
    </Dialog>
  );
};

export default AppPricingModal;
