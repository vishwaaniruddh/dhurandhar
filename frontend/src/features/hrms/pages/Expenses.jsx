import { useState, useEffect, useCallback, useMemo } from 'react';
import { apiBaseUrl } from '../../../utils/env.js';
import { useHRMS } from '../context/HRMSContext';
import { useAuth } from '../../../context/AuthContext';
import {
  Receipt, Plus, Check, X, Search, RefreshCw,
  CheckCircle2, XCircle, Settings, Car, Plane, Wallet,
  Upload, Eye, Trash2, CheckCheck, FileText, MapPin, Banknote
} from 'lucide-react';
import { Card, CardContent } from '../../../components/ui/card';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Select } from '../../../components/ui/select';
import { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '../../../components/ui/dialog';
import { useI18n } from '../../../i18n/I18nContext';

const CATEGORIES = [
  'Travel',
  'Mileage',
  'Accommodation',
  'Meals & Per Diem',
  'Client Entertainment',
  'Office Supplies',
  'Internet & Phone',
  'Training & Events',
  'General',
  'Other',
];

const statusBadgeStyles = {
  Pending: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800',
  Approved: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800',
  Paid: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800',
  Rejected: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800',
};

const typeBadgeStyles = {
  Expense: 'bg-neutral-100 text-neutral-700 border-neutral-200 dark:bg-neutral-800 dark:text-neutral-300',
  Travel: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800',
  Mileage: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800',
};

const formatCurrency = (val) => {
  const num = parseFloat(val) || 0;
  return '₹' + num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

const Expenses = () => {
  const { t: _t } = useI18n();
  const { toast, tenantId } = useHRMS();
  const { user } = useAuth();
  const isHRMSAdmin = ['Admin', 'Manager', 'Superadmin'].includes(user?.role);

  const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth() + 1);
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [allTime, setAllTime] = useState(false);
  const [statusFilter, setStatusFilter] = useState('All');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [searchTerm, setSearchTerm] = useState('');

  const [claims, setClaims] = useState([]);
  const [metrics, setMetrics] = useState(null);
  const [categoryBreakdown, setCategoryBreakdown] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [myEmpId, setMyEmpId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState([]);

  const [policy, setPolicy] = useState({
    mileage_rate_per_km: 10,
    per_diem_limit: 1500,
    require_receipt_above: 500,
    auto_sync_to_payroll: 1,
  });

  // Modals
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [showPolicyModal, setShowPolicyModal] = useState(false);
  const [reviewModal, setReviewModal] = useState(null); // { item, mode: 'Approve' | 'Reject' | 'Pay' }
  const [receiptPreview, setReceiptPreview] = useState(null);

  const todayStr = new Date().toISOString().split('T')[0];
  const [claimForm, setClaimForm] = useState({
    claim_type: 'Expense',
    employee_id: '',
    title: '',
    category: 'General',
    expense_date: todayStr,
    travel_from: '',
    travel_to: '',
    distance_km: '',
    mileage_rate: '10',
    amount: '',
    merchant: '',
    description: '',
    receiptFile: null,
    auto_approve: false,
  });
  const [submitting, setSubmitting] = useState(false);

  const [reviewForm, setReviewForm] = useState({
    approved_amount: '',
    reviewer_notes: '',
    payout_mode: 'Direct Bank',
  });
  const [reviewing, setReviewing] = useState(false);

  const handleAutoFillGpsMileage = () => {
    const qEmp = isHRMSAdmin && claimForm.employee_id ? `&employee_id=${claimForm.employee_id}` : '';
    const d = claimForm.expense_date || new Date().toISOString().split('T')[0];
    fetch(`${apiBaseUrl}/hrms/expenses?action=gps_mileage&date=${d}&tenant_id=${tenantId}${qEmp}`)
      .then(r => r.json())
      .then(res => {
        if (res?.success && res.data) {
          const { distance_km, mileage_rate, suggested_amount, points_count, start_address, end_address } = res.data;
          if (!distance_km || Number(distance_km) <= 0) {
            toast.error(_t(`No GPS travel trail distance recorded on ${d} (${points_count || 0} points).`));
            return;
          }
          setClaimForm(f => {
            const effRate = Number(f.mileage_rate || mileage_rate || 10);
            const calcAmt = suggested_amount ? String(suggested_amount) : String((Number(distance_km) * effRate).toFixed(2));
            return {
              ...f,
              distance_km: String(distance_km),
              mileage_rate: String(effRate),
              amount: calcAmt,
              travel_from: f.travel_from || (start_address || '').slice(0, 80),
              travel_to: f.travel_to || (end_address || '').slice(0, 80),
            };
          });
          toast.success(_t(`Fetched ${distance_km} km from ${points_count} GPS points.`));
        } else {
          toast.error(res?.error || _t('Unable to calculate GPS mileage.'));
        }
      })
      .catch(() => toast.error(_t('Network error reading GPS mileage.')));
  };
  const [savingPolicy, setSavingPolicy] = useState(false);

  const fetchExpensesData = useCallback(() => {
    setLoading(true);
    const params = new URLSearchParams({
      tenant_id: String(tenantId || 1),
      status: statusFilter,
    });
    if (!allTime) {
      params.set('month', String(selectedMonth));
      params.set('year', String(selectedYear));
    }
    if (categoryFilter) params.set('category', categoryFilter);
    if (typeFilter) params.set('claim_type', typeFilter);

    const sumParams = new URLSearchParams({
      action: 'summary',
      tenant_id: String(tenantId || 1),
    });
    if (!allTime) {
      sumParams.set('month', String(selectedMonth));
      sumParams.set('year', String(selectedYear));
    }

    Promise.all([
      fetch(`${apiBaseUrl}/hrms/expenses?${params.toString()}`).then(r => r.json()),
      fetch(`${apiBaseUrl}/hrms/expenses?${sumParams.toString()}`).then(r => r.json()),
    ])
      .then(([listRes, sumRes]) => {
        if (listRes.success) {
          setClaims(listRes.data || []);
          if (listRes.my_employee_id !== undefined) setMyEmpId(listRes.my_employee_id);
          if (listRes.settings) setPolicy(listRes.settings);
        }
        if (sumRes.success && sumRes.data) {
          setMetrics(sumRes.data.metrics || null);
          setCategoryBreakdown(sumRes.data.category_breakdown || []);
          if (sumRes.data.settings) setPolicy(sumRes.data.settings);
        }
        setSelectedIds([]);
      })
      .catch(() => toast.error(_t("Unable to fetch expense claims.")))
      .finally(() => setLoading(false));
  }, [tenantId, selectedMonth, selectedYear, allTime, statusFilter, categoryFilter, typeFilter, toast, _t]);

  useEffect(() => {
    fetchExpensesData();
  }, [fetchExpensesData]);

  useEffect(() => {
    if (!isHRMSAdmin) return;
    fetch(`${apiBaseUrl}/hrms/employees?tenant_id=${tenantId}&status=Active`)
      .then(r => r.json())
      .then(res => {
        if (res.success) setEmployees(res.data || []);
      })
      .catch(() => {});
  }, [tenantId, isHRMSAdmin]);

  const filteredClaims = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return claims;
    return claims.filter(c =>
      `${c.claim_number || ''} ${c.title || ''} ${c.employee_name || ''} ${c.emp_code || ''} ${c.merchant || ''} ${c.travel_from || ''} ${c.travel_to || ''} ${c.category || ''}`
        .toLowerCase()
        .includes(q)
    );
  }, [claims, searchTerm]);

  const openSubmitModal = (defaultType = 'Expense') => {
    setClaimForm({
      claim_type: defaultType,
      employee_id: myEmpId ? String(myEmpId) : (employees[0]?.id ? String(employees[0].id) : ''),
      title: '',
      category: defaultType === 'Mileage' ? 'Mileage' : (defaultType === 'Travel' ? 'Travel' : 'General'),
      expense_date: todayStr,
      travel_from: '',
      travel_to: '',
      distance_km: '',
      mileage_rate: String(policy.mileage_rate_per_km ?? 10),
      amount: '',
      merchant: '',
      description: '',
      receiptFile: null,
      auto_approve: false,
    });
    setShowSubmitModal(true);
  };

  const handleMileageFieldChange = (field, value) => {
    setClaimForm(prev => {
      const next = { ...prev, [field]: value };
      if (next.claim_type === 'Mileage') {
        const km = parseFloat(next.distance_km) || 0;
        const rate = parseFloat(next.mileage_rate) || 0;
        if (km > 0 && rate > 0) {
          next.amount = (km * rate).toFixed(2);
        }
      }
      return next;
    });
  };

  const handleSubmitClaim = (e) => {
    e.preventDefault();
    if (!claimForm.title.trim()) {
      toast.error(_t("Please enter an expense title."));
      return;
    }
    const amtNum = parseFloat(claimForm.amount) || 0;
    if (amtNum <= 0) {
      toast.error(_t("Please enter a valid amount greater than 0."));
      return;
    }
    if (
      !isHRMSAdmin &&
      claimForm.claim_type !== 'Mileage' &&
      Number(policy.require_receipt_above || 0) > 0 &&
      amtNum > Number(policy.require_receipt_above) &&
      !claimForm.receiptFile
    ) {
      toast.error(`${_t("Receipt is required for claims above")} ₹${policy.require_receipt_above}`);
      return;
    }

    setSubmitting(true);
    const fd = new FormData();
    fd.append('tenant_id', String(tenantId || 1));
    fd.append('claim_type', claimForm.claim_type);
    fd.append('title', claimForm.title.trim());
    fd.append('category', claimForm.category);
    fd.append('expense_date', claimForm.expense_date);
    fd.append('amount', String(amtNum));
    if (isHRMSAdmin && claimForm.employee_id) fd.append('employee_id', claimForm.employee_id);
    if (claimForm.travel_from) fd.append('travel_from', claimForm.travel_from.trim());
    if (claimForm.travel_to) fd.append('travel_to', claimForm.travel_to.trim());
    if (claimForm.distance_km) fd.append('distance_km', claimForm.distance_km);
    if (claimForm.mileage_rate) fd.append('mileage_rate', claimForm.mileage_rate);
    if (claimForm.merchant) fd.append('merchant', claimForm.merchant.trim());
    if (claimForm.description) fd.append('description', claimForm.description.trim());
    if (isHRMSAdmin && claimForm.auto_approve) fd.append('auto_approve', '1');
    if (claimForm.receiptFile) fd.append('receipt', claimForm.receiptFile);

    fetch(`${apiBaseUrl}/hrms/expenses?tenant_id=${tenantId}`, {
      method: 'POST',
      body: fd,
    })
      .then(r => r.json())
      .then(res => {
        if (res.success) {
          toast.success(res.message || _t("Expense claim submitted."));
          setShowSubmitModal(false);
          fetchExpensesData();
        } else {
          toast.error(res.error || _t("Could not submit claim."));
        }
      })
      .catch(() => toast.error(_t("Network error submitting claim.")))
      .finally(() => setSubmitting(false));
  };

  const handleConfirmReview = (e) => {
    e.preventDefault();
    if (!reviewModal) return;
    const { item, mode } = reviewModal;
    const targetStatus = mode === 'Approve' ? 'Approved' : mode === 'Pay' ? 'Paid' : 'Rejected';

    setReviewing(true);
    fetch(`${apiBaseUrl}/hrms/expenses?tenant_id=${tenantId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: item.id,
        status: targetStatus,
        approved_amount: mode === 'Approve' ? (reviewForm.approved_amount || item.amount) : undefined,
        reviewer_notes: reviewForm.reviewer_notes,
        payout_mode: mode === 'Pay' ? reviewForm.payout_mode : undefined,
        tenant_id: tenantId,
      }),
    })
      .then(r => r.json())
      .then(res => {
        if (res.success) {
          toast.success(res.message || _t("Claim updated."));
          setReviewModal(null);
          fetchExpensesData();
        } else {
          toast.error(res.error || _t("Failed to update claim."));
        }
      })
      .catch(() => toast.error(_t("Network error updating claim.")))
      .finally(() => setReviewing(false));
  };

  const handleBulkAction = (targetStatus) => {
    if (selectedIds.length === 0) return;
    fetch(`${apiBaseUrl}/hrms/expenses?action=bulk_action&tenant_id=${tenantId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ids: selectedIds,
        status: targetStatus,
        payout_mode: targetStatus === 'Paid' ? 'Direct Bank' : undefined,
        tenant_id: tenantId,
      }),
    })
      .then(r => r.json())
      .then(res => {
        if (res.success) {
          toast.success(res.message || _t("Bulk update completed."));
          fetchExpensesData();
        } else {
          toast.error(res.error || _t("Bulk update failed."));
        }
      })
      .catch(() => toast.error(_t("Network error during bulk update.")));
  };

  const handleDelete = (item) => {
    fetch(`${apiBaseUrl}/hrms/expenses?id=${item.id}&tenant_id=${tenantId}`, {
      method: 'DELETE',
    })
      .then(r => r.json())
      .then(res => {
        if (res.success) {
          toast.success(_t("Claim deleted."));
          fetchExpensesData();
        } else {
          toast.error(res.error || _t("Could not delete claim."));
        }
      })
      .catch(() => toast.error(_t("Network error deleting claim.")));
  };

  const handleSavePolicy = (e) => {
    e.preventDefault();
    setSavingPolicy(true);
    fetch(`${apiBaseUrl}/hrms/expenses?action=settings&tenant_id=${tenantId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...policy, tenant_id: tenantId }),
    })
      .then(r => r.json())
      .then(res => {
        if (res.success) {
          if (res.data) setPolicy(res.data);
          toast.success(_t("Expense & travel policy saved."));
          setShowPolicyModal(false);
        } else {
          toast.error(res.error || _t("Could not save policy."));
        }
      })
      .catch(() => toast.error(_t("Network error saving policy.")))
      .finally(() => setSavingPolicy(false));
  };

  const toggleSelect = (id) => {
    setSelectedIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];

  return (
    <div className="space-y-6 pb-12 animate-in fade-in-50">
      {/* Header */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 pb-4 border-b border-neutral-200/80 dark:border-neutral-800">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
              {_t("Expense Claims & Travel Reimbursements")}
            </h1>
            <Badge variant="outline" className="text-xs px-2.5 py-0.5">
              {metrics?.total_claims || claims.length} {_t("Claims")}
            </Badge>
          </div>
          <p className="text-xs text-neutral-500 mt-1">
            {_t("Submit receipts, travel mileage bills, approve partial/full payouts, and auto-sync reimbursements into monthly payroll.")}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {!allTime && (
            <>
              <Select value={selectedMonth} onChange={e => setSelectedMonth(Number(e.target.value))} className="h-8 text-xs w-32">
                {monthNames.map((m, i) => (
                  <option key={m} value={i + 1}>{m}</option>
                ))}
              </Select>
              <Select value={selectedYear} onChange={e => setSelectedYear(Number(e.target.value))} className="h-8 text-xs w-24">
                {[2024, 2025, 2026, 2027].map(y => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </Select>
            </>
          )}
          <Button
            type="button"
            variant={allTime ? 'default' : 'outline'}
            size="sm"
            onClick={() => setAllTime(v => !v)}
            className="h-8 text-xs"
          >
            {allTime ? _t("Showing All Months") : _t("All Months")}
          </Button>

          {isHRMSAdmin && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowPolicyModal(true)}
              className="h-8 text-xs gap-1.5"
            >
              <Settings className="h-3.5 w-3.5 text-neutral-500" />
              {_t("Policy")}
            </Button>
          )}

          {(myEmpId || isHRMSAdmin) && (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => openSubmitModal('Mileage')}
                className="h-8 text-xs gap-1.5 border-purple-200 text-purple-700 hover:bg-purple-50 dark:border-purple-800 dark:text-purple-300"
              >
                <Car className="h-3.5 w-3.5" />
                {_t("Log Mileage")}
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => openSubmitModal('Expense')}
                className="h-8 text-xs gap-1.5 bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-white dark:text-neutral-900"
              >
                <Plus className="h-3.5 w-3.5" />
                {_t("Submit Claim")}
              </Button>
            </>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-2xs">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">{_t("Total Claimed")}</p>
              <p className="text-xl font-bold font-mono text-neutral-900 dark:text-neutral-100 mt-1">
                {formatCurrency(metrics?.total_claimed_amount || 0)}
              </p>
              <p className="text-[11px] text-neutral-500 mt-0.5">{metrics?.total_claims || 0} {_t("submitted")}</p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 flex items-center justify-center">
              <Receipt className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-2xs">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">{_t("Pending Review")}</p>
              <p className="text-xl font-bold font-mono text-amber-600 dark:text-amber-400 mt-1">
                {formatCurrency(metrics?.pending_amount || 0)}
              </p>
              <p className="text-[11px] text-neutral-500 mt-0.5">{metrics?.pending_count || 0} {_t("awaiting approval")}</p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <FileText className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-2xs">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">{_t("Approved (Unpaid)")}</p>
              <p className="text-xl font-bold font-mono text-blue-600 dark:text-blue-400 mt-1">
                {formatCurrency(metrics?.approved_amount || 0)}
              </p>
              <p className="text-[11px] text-neutral-500 mt-0.5">
                {metrics?.approved_count || 0} {Number(policy.auto_sync_to_payroll) === 1 ? _t("queued for payroll") : _t("ready to disburse")}
              </p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 flex items-center justify-center">
              <CheckCircle2 className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-2xs">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">{_t("Reimbursed / Paid")}</p>
              <p className="text-xl font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-1">
                {formatCurrency(metrics?.paid_amount || 0)}
              </p>
              <p className="text-[11px] text-neutral-500 mt-0.5">{metrics?.paid_count || 0} {_t("settled claims")}</p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <Wallet className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Category Snapshot & Filter Bar */}
      <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 flex-wrap">
            {['All', 'Pending', 'Approved', 'Paid', 'Rejected'].map(st => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-all border ${
                  statusFilter === st
                    ? 'bg-neutral-900 text-white border-neutral-900 dark:bg-white dark:text-neutral-900 dark:border-white'
                    : 'bg-neutral-50 text-neutral-600 border-neutral-200 dark:bg-neutral-800 dark:text-neutral-300 dark:border-neutral-700 hover:bg-neutral-100'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-neutral-400 absolute left-2.5 top-2.5" />
              <Input
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                placeholder={_t("Search title, #EXP, staff, route...")}
                className="h-8 pl-8 text-xs w-56"
              />
            </div>

            <Select value={typeFilter} onChange={e => setTypeFilter(e.target.value)} className="h-8 text-xs w-32">
              <option value="">{_t("All Types")}</option>
              <option value="Expense">{_t("Expense")}</option>
              <option value="Travel">{_t("Travel")}</option>
              <option value="Mileage">{_t("Mileage")}</option>
            </Select>

            <Select value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)} className="h-8 text-xs w-40">
              <option value="">{_t("All Categories")}</option>
              {CATEGORIES.map(c => (
                <option key={c} value={c}>{c}</option>
              ))}
            </Select>

            <Button type="button" variant="outline" size="sm" onClick={fetchExpensesData} className="h-8 px-2.5 text-xs">
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </Button>
          </div>
        </div>

        {categoryBreakdown.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap pt-2 border-t border-neutral-100 dark:border-neutral-800 text-[11px]">
            <span className="text-neutral-500 font-semibold">{_t("By Category:")}</span>
            {categoryBreakdown.map(cb => (
              <span key={cb.category} className="px-2 py-0.5 rounded-full bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300">
                {cb.category}: <strong className="font-mono">{formatCurrency(cb.total_amount)}</strong> ({cb.claim_count})
              </span>
            ))}
          </div>
        )}
      </Card>

      {/* Bulk Action Strip */}
      {isHRMSAdmin && selectedIds.length > 0 && (
        <div className="p-3 rounded-lg bg-neutral-900 text-white dark:bg-neutral-800 flex items-center justify-between gap-3 flex-wrap text-xs">
          <span className="font-semibold">{selectedIds.length} {_t("claim(s) selected")}</span>
          <div className="flex items-center gap-2">
            <Button type="button" size="sm" onClick={() => handleBulkAction('Approved')} className="h-7 text-xs bg-blue-600 hover:bg-blue-700 text-white gap-1">
              <CheckCheck className="h-3.5 w-3.5" /> {_t("Approve Selected")}
            </Button>
            <Button type="button" size="sm" onClick={() => handleBulkAction('Paid')} className="h-7 text-xs bg-emerald-600 hover:bg-emerald-700 text-white gap-1">
              <Banknote className="h-3.5 w-3.5" /> {_t("Mark Paid")}
            </Button>
            <Button type="button" size="sm" variant="destructive" onClick={() => handleBulkAction('Rejected')} className="h-7 text-xs gap-1">
              <XCircle className="h-3.5 w-3.5" /> {_t("Reject")}
            </Button>
          </div>
        </div>
      )}

      {/* Claims Table */}
      <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-xs text-neutral-500">{_t("Loading expense & travel claims...")}</div>
        ) : filteredClaims.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Plane className="h-9 w-9 mx-auto text-neutral-300 dark:text-neutral-700" />
            <p className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">{_t("No expense or travel claims found")}</p>
            <p className="text-[11px] text-neutral-500">{_t("Submit a new expense bill or travel mileage claim to start the approval cycle.")}</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50/80 dark:bg-neutral-900/60 text-[11px] uppercase tracking-wider text-neutral-500">
                  {isHRMSAdmin && (
                    <th className="py-2.5 px-3 w-8">
                      <input
                        type="checkbox"
                        checked={filteredClaims.length > 0 && selectedIds.length === filteredClaims.length}
                        onChange={e => setSelectedIds(e.target.checked ? filteredClaims.map(c => c.id) : [])}
                      />
                    </th>
                  )}
                  <th className="py-2.5 px-3 font-semibold">{_t("Claim / Date")}</th>
                  <th className="py-2.5 px-3 font-semibold">{_t("Employee")}</th>
                  <th className="py-2.5 px-3 font-semibold">{_t("Details & Route")}</th>
                  <th className="py-2.5 px-3 font-semibold">{_t("Receipt")}</th>
                  <th className="py-2.5 px-3 font-semibold text-right">{_t("Amount")}</th>
                  <th className="py-2.5 px-3 font-semibold">{_t("Status")}</th>
                  <th className="py-2.5 px-4 font-semibold text-right">{_t("Actions")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800/80">
                {filteredClaims.map(item => {
                  const hasAdjusted =
                    item.approved_amount !== null &&
                    Number(item.approved_amount) > 0 &&
                    Math.abs(Number(item.approved_amount) - Number(item.amount)) > 0.01;
                  return (
                    <tr key={item.id} className="hover:bg-neutral-50/60 dark:hover:bg-neutral-800/30 transition-colors">
                      {isHRMSAdmin && (
                        <td className="py-3 px-3">
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(item.id)}
                            onChange={() => toggleSelect(item.id)}
                          />
                        </td>
                      )}
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-mono font-semibold text-neutral-900 dark:text-neutral-100">
                          {item.claim_number || `#${item.id}`}
                        </div>
                        <div className="text-[11px] text-neutral-500 font-mono">{item.expense_date}</div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-semibold text-neutral-900 dark:text-neutral-100">{item.employee_name}</div>
                        <div className="text-[11px] text-neutral-500 font-mono">
                          {item.emp_code || `#${item.employee_id}`} {item.department_name ? `• ${item.department_name}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-3 max-w-xs space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <Badge variant="outline" className={`text-[10px] ${typeBadgeStyles[item.claim_type] || ''}`}>
                            {item.claim_type}
                          </Badge>
                          <span className="text-[11px] text-neutral-500">{item.category}</span>
                        </div>
                        <div className="font-medium text-neutral-900 dark:text-neutral-100">{item.title}</div>
                        {(item.travel_from || item.travel_to || Number(item.distance_km || 0) > 0) && (
                          <div className="text-[11px] text-purple-700 dark:text-purple-300 flex items-center gap-1 flex-wrap">
                            <MapPin className="h-3 w-3 shrink-0" />
                            <span>
                              {item.travel_from || 'Start'} → {item.travel_to || 'End'}
                              {Number(item.distance_km || 0) > 0 ? ` • ${item.distance_km} km @ ₹${item.mileage_rate || policy.mileage_rate_per_km}/km` : ''}
                            </span>
                          </div>
                        )}
                        {item.merchant && (
                          <div className="text-[11px] text-neutral-500">{_t("Merchant:")} {item.merchant}</div>
                        )}
                        {item.reviewer_notes && (
                          <div className="text-[10px] text-neutral-500 italic">{_t("Note:")} {item.reviewer_notes}</div>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        {item.receipt_path ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setReceiptPreview(item)}
                            className="h-7 px-2 text-[11px] gap-1"
                          >
                            <Eye className="h-3 w-3 text-blue-600" />
                            {_t("View")}
                          </Button>
                        ) : (
                          <span className="text-[11px] text-neutral-400">—</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono whitespace-nowrap">
                        <div className="font-bold text-neutral-900 dark:text-neutral-100">
                          {formatCurrency(item.status === 'Approved' || item.status === 'Paid' ? (item.approved_amount ?? item.amount) : item.amount)}
                        </div>
                        {hasAdjusted && (
                          <div className="text-[10px] text-neutral-400 line-through">{formatCurrency(item.amount)}</div>
                        )}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <Badge variant="outline" className={`text-[11px] font-semibold ${statusBadgeStyles[item.status] || ''}`}>
                          {item.status}
                        </Badge>
                        {item.status === 'Paid' && item.payout_mode && (
                          <div className="text-[10px] text-emerald-700 dark:text-emerald-400 mt-0.5">
                            {item.payout_mode} {item.paid_on ? `• ${item.paid_on}` : ''}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {isHRMSAdmin && item.status === 'Pending' && (
                            <>
                              <Button
                                type="button"
                                size="sm"
                                onClick={() => {
                                  setReviewForm({ approved_amount: String(item.amount), reviewer_notes: '', payout_mode: 'Direct Bank' });
                                  setReviewModal({ item, mode: 'Approve' });
                                }}
                                className="h-7 px-2 text-[11px] gap-1 bg-blue-600 hover:bg-blue-700 text-white"
                              >
                                <Check className="h-3 w-3" /> {_t("Approve")}
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setReviewForm({ approved_amount: '0', reviewer_notes: '', payout_mode: 'Direct Bank' });
                                  setReviewModal({ item, mode: 'Reject' });
                                }}
                                className="h-7 px-2 text-[11px] gap-1 border-rose-200 text-rose-600 hover:bg-rose-50"
                              >
                                <X className="h-3 w-3" /> {_t("Reject")}
                              </Button>
                            </>
                          )}
                          {isHRMSAdmin && item.status === 'Approved' && (
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => {
                                setReviewForm({ approved_amount: String(item.approved_amount ?? item.amount), reviewer_notes: '', payout_mode: 'Direct Bank' });
                                setReviewModal({ item, mode: 'Pay' });
                              }}
                              className="h-7 px-2 text-[11px] gap-1 bg-emerald-600 hover:bg-emerald-700 text-white"
                            >
                              <Banknote className="h-3 w-3" /> {_t("Mark Paid")}
                            </Button>
                          )}
                          {(item.status === 'Pending' || (isHRMSAdmin && item.status === 'Rejected')) && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => handleDelete(item)}
                              title={_t("Delete / Withdraw")}
                              className="h-7 w-7 p-0 text-neutral-400 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Submit Claim Modal */}
      {showSubmitModal && (
        <Dialog open={showSubmitModal} onClose={() => setShowSubmitModal(false)} maxWidth="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Receipt className="h-4 w-4 text-blue-600" />
              {_t("Submit Expense / Travel Claim")}
            </DialogTitle>
            <DialogDescription>
              {_t("Log business expenses, hotel/flight bills, or distance mileage for manager approval and reimbursement.")}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmitClaim} className="space-y-3.5 pt-2">
            <div className="grid grid-cols-3 gap-1.5 bg-neutral-100 dark:bg-neutral-800 p-1 rounded-lg">
              {['Expense', 'Travel', 'Mileage'].map(ct => (
                <button
                  key={ct}
                  type="button"
                  onClick={() => setClaimForm(f => ({
                    ...f,
                    claim_type: ct,
                    category: ct === 'Mileage' ? 'Mileage' : ct === 'Travel' ? 'Travel' : (f.category === 'Mileage' ? 'General' : f.category),
                  }))}
                  className={`py-1.5 text-xs rounded-md font-medium transition-all ${
                    claimForm.claim_type === ct
                      ? 'bg-white dark:bg-neutral-900 font-semibold shadow-2xs text-neutral-900 dark:text-white'
                      : 'text-neutral-500'
                  }`}
                >
                  {ct}
                </button>
              ))}
            </div>

            {isHRMSAdmin && employees.length > 0 && (
              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">{_t("Employee")}</label>
                <Select
                  value={claimForm.employee_id}
                  onChange={e => setClaimForm({ ...claimForm, employee_id: e.target.value })}
                >
                  {employees.map(emp => (
                    <option key={emp.id} value={String(emp.id)}>
                      {emp.first_name} {emp.last_name} ({emp.emp_code || `#${emp.id}`})
                    </option>
                  ))}
                </Select>
              </div>
            )}

            <div className="space-y-1">
              <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">{_t("Claim Title *")}</label>
              <Input
                value={claimForm.title}
                onChange={e => setClaimForm({ ...claimForm, title: e.target.value })}
                placeholder={claimForm.claim_type === 'Mileage' ? _t("e.g., Client site visit Raipur → Bhilai") : _t("e.g., Client dinner / Flight to Mumbai")}
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">{_t("Category")}</label>
                <Select
                  value={claimForm.category}
                  onChange={e => setClaimForm({ ...claimForm, category: e.target.value })}
                >
                  {CATEGORIES.map(c => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">{_t("Expense Date *")}</label>
                <Input
                  type="date"
                  value={claimForm.expense_date}
                  onChange={e => setClaimForm({ ...claimForm, expense_date: e.target.value })}
                  required
                />
              </div>
            </div>

            {(claimForm.claim_type === 'Travel' || claimForm.claim_type === 'Mileage') && (
              <div className="p-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/50 space-y-2.5">
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-neutral-600 dark:text-neutral-400">{_t("From Location")}</label>
                    <Input
                      value={claimForm.travel_from}
                      onChange={e => setClaimForm({ ...claimForm, travel_from: e.target.value })}
                      placeholder="Origin city / site"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-neutral-600 dark:text-neutral-400">{_t("To Location")}</label>
                    <Input
                      value={claimForm.travel_to}
                      onChange={e => setClaimForm({ ...claimForm, travel_to: e.target.value })}
                      placeholder="Destination"
                    />
                  </div>
                </div>
                {claimForm.claim_type === 'Mileage' && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-neutral-500">{_t("Pull distance from live GPS ping trail for selected date")}</span>
                      <Button type="button" variant="outline" size="sm" onClick={handleAutoFillGpsMileage} className="h-7 text-[11px] gap-1">
                        <MapPin className="h-3 w-3 text-blue-600" /> {_t("Auto-Fill GPS Distance")}
                      </Button>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-neutral-600 dark:text-neutral-400">{_t("Distance (km) *")}</label>
                      <Input
                        type="number"
                        step="0.1"
                        min="0"
                        value={claimForm.distance_km}
                        onChange={e => handleMileageFieldChange('distance_km', e.target.value)}
                        placeholder="e.g., 42"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-neutral-600 dark:text-neutral-400">{_t("Rate (₹/km)")}</label>
                      <Input
                        type="number"
                        step="0.5"
                        min="0"
                        value={claimForm.mileage_rate}
                        onChange={e => handleMileageFieldChange('mileage_rate', e.target.value)}
                      />
                    </div>
                  </div>
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">{_t("Amount (₹) *")}</label>
                <Input
                  type="number"
                  step="0.01"
                  min="1"
                  value={claimForm.amount}
                  onChange={e => setClaimForm({ ...claimForm, amount: e.target.value })}
                  placeholder="0.00"
                  required
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">{_t("Merchant / Vendor")}</label>
                <Input
                  value={claimForm.merchant}
                  onChange={e => setClaimForm({ ...claimForm, merchant: e.target.value })}
                  placeholder="e.g., IndiGo / Uber / Taj"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                {_t("Receipt / Bill Attachment")}
                {claimForm.claim_type !== 'Mileage' && Number(policy.require_receipt_above || 0) > 0
                  ? ` (${_t("Required above")} ₹${policy.require_receipt_above})`
                  : ` (${_t("Optional")})`}
              </label>
              <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-md border border-dashed border-neutral-300 dark:border-neutral-700 cursor-pointer hover:bg-neutral-50 dark:hover:bg-neutral-900 text-xs">
                <span className="flex items-center gap-2 text-neutral-600 dark:text-neutral-400 truncate">
                  <Upload className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                  {claimForm.receiptFile ? claimForm.receiptFile.name : _t("Choose image (JPG/PNG) or PDF up to 8 MB...")}
                </span>
                <input
                  type="file"
                  accept="image/*,.pdf"
                  className="hidden"
                  onChange={e => setClaimForm({ ...claimForm, receiptFile: e.target.files?.[0] || null })}
                />
              </label>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">{_t("Notes / Business Purpose")}</label>
              <textarea
                rows={2}
                value={claimForm.description}
                onChange={e => setClaimForm({ ...claimForm, description: e.target.value })}
                placeholder={_t("Optional details or project reference...")}
                className="w-full rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 px-3 py-2 text-xs"
              />
            </div>

            {isHRMSAdmin && (
              <label className="flex items-center gap-2 text-xs text-neutral-700 dark:text-neutral-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={claimForm.auto_approve}
                  onChange={e => setClaimForm({ ...claimForm, auto_approve: e.target.checked })}
                />
                {_t("Auto-approve immediately upon submission")}
              </label>
            )}

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setShowSubmitModal(false)}>{_t("Cancel")}</Button>
              <Button type="submit" disabled={submitting} className="bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-white dark:text-neutral-900">
                {submitting ? _t("Submitting...") : _t("Submit Claim")}
              </Button>
            </DialogFooter>
          </form>
        </Dialog>
      )}

      {/* Review / Approve / Mark Paid Modal */}
      {reviewModal && (
        <Dialog open={Boolean(reviewModal)} onClose={() => setReviewModal(null)} maxWidth="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {reviewModal.mode === 'Approve'
                ? _t("Approve Expense Claim")
                : reviewModal.mode === 'Pay'
                  ? _t("Mark Claim Reimbursed")
                  : _t("Reject Expense Claim")}
            </DialogTitle>
            <DialogDescription>
              {reviewModal.item.claim_number} • {reviewModal.item.employee_name} ({formatCurrency(reviewModal.item.amount)})
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleConfirmReview} className="space-y-3 pt-2">
            {reviewModal.mode === 'Approve' && (
              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">{_t("Approved Reimbursement Amount (₹)")}</label>
                <Input
                  type="number"
                  step="0.01"
                  min="1"
                  value={reviewForm.approved_amount}
                  onChange={e => setReviewForm({ ...reviewForm, approved_amount: e.target.value })}
                  required
                />
                <span className="text-[10px] text-neutral-400">
                  {Number(policy.auto_sync_to_payroll) === 1
                    ? _t("Approved claims automatically sync into that month's Payroll Run unless settled directly.")
                    : _t("After approval, mark as Direct Paid to record settlement.")}
                </span>
              </div>
            )}

            {reviewModal.mode === 'Pay' && (
              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">{_t("Payout Method")}</label>
                <Select
                  value={reviewForm.payout_mode}
                  onChange={e => setReviewForm({ ...reviewForm, payout_mode: e.target.value })}
                >
                  <option value="Direct Bank">{_t("Direct Bank Transfer / NEFT")}</option>
                  <option value="UPI">{_t("UPI")}</option>
                  <option value="Cash">{_t("Petty Cash")}</option>
                  <option value="Cheque">{_t("Cheque")}</option>
                </Select>
              </div>
            )}

            <div className="space-y-1">
              <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">{_t("Reviewer Note (optional)")}</label>
              <Input
                value={reviewForm.reviewer_notes}
                onChange={e => setReviewForm({ ...reviewForm, reviewer_notes: e.target.value })}
                placeholder={_t("Add approval or rejection comment...")}
              />
            </div>

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setReviewModal(null)}>{_t("Cancel")}</Button>
              <Button
                type="submit"
                disabled={reviewing}
                className={
                  reviewModal.mode === 'Reject'
                    ? 'bg-rose-600 hover:bg-rose-700 text-white'
                    : reviewModal.mode === 'Pay'
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                      : 'bg-blue-600 hover:bg-blue-700 text-white'
                }
              >
                {reviewing ? _t("Saving...") : _t("Confirm")}
              </Button>
            </DialogFooter>
          </form>
        </Dialog>
      )}

      {/* Policy Settings Modal */}
      {showPolicyModal && (
        <Dialog open={showPolicyModal} onClose={() => setShowPolicyModal(false)} maxWidth="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Settings className="h-4 w-4 text-blue-600" />
              {_t("Expense & Travel Policy")}
            </DialogTitle>
            <DialogDescription>
              {_t("Configure default mileage rate, receipt thresholds, and Payroll integration.")}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSavePolicy} className="space-y-3 pt-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">{_t("Mileage Rate (₹ / km)")}</label>
                <Input
                  type="number"
                  step="0.5"
                  min="0"
                  value={policy.mileage_rate_per_km}
                  onChange={e => setPolicy({ ...policy, mileage_rate_per_km: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">{_t("Daily Per-Diem Guide (₹)")}</label>
                <Input
                  type="number"
                  min="0"
                  value={policy.per_diem_limit}
                  onChange={e => setPolicy({ ...policy, per_diem_limit: e.target.value })}
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium">{_t("Require Receipt Attachment Above (₹)")}</label>
              <Input
                type="number"
                min="0"
                value={policy.require_receipt_above}
                onChange={e => setPolicy({ ...policy, require_receipt_above: e.target.value })}
              />
              <span className="text-[10px] text-neutral-400">{_t("Set to 0 to make receipts optional.")}</span>
            </div>

            <div className="p-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-800/40 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold">{_t("Auto-Sync Approved Claims to Payroll")}</div>
                <div className="text-[11px] text-neutral-500">
                  {_t("Include approved claims automatically as earnings on monthly payslips.")}
                </div>
              </div>
              <input
                type="checkbox"
                checked={Number(policy.auto_sync_to_payroll) === 1}
                onChange={e => setPolicy({ ...policy, auto_sync_to_payroll: e.target.checked ? 1 : 0 })}
              />
            </div>

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setShowPolicyModal(false)}>{_t("Cancel")}</Button>
              <Button type="submit" disabled={savingPolicy}>{savingPolicy ? _t("Saving...") : _t("Save Policy")}</Button>
            </DialogFooter>
          </form>
        </Dialog>
      )}

      {/* Receipt Preview Modal */}
      {receiptPreview && (
        <Dialog open={Boolean(receiptPreview)} onClose={() => setReceiptPreview(null)} maxWidth="max-w-xl">
          <DialogHeader>
            <DialogTitle>{receiptPreview.claim_number} — {receiptPreview.receipt_name || _t("Receipt")}</DialogTitle>
          </DialogHeader>
          <div className="pt-2 space-y-3">
            {String(receiptPreview.receipt_path || '').toLowerCase().endsWith('.pdf') ? (
              <div className="p-6 text-center rounded-lg border border-neutral-200 dark:border-neutral-800">
                <FileText className="h-10 w-10 mx-auto text-blue-600 mb-2" />
                <p className="text-xs text-neutral-600 dark:text-neutral-300 mb-3">{receiptPreview.receipt_name}</p>
                <a
                  href={`${apiBaseUrl}/${receiptPreview.receipt_path}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-600 text-white text-xs font-medium"
                >
                  {_t("Open PDF Receipt")}
                </a>
              </div>
            ) : (
              <img
                src={`${apiBaseUrl}/${receiptPreview.receipt_path}`}
                alt={receiptPreview.receipt_name || 'Receipt'}
                className="max-h-[65vh] w-auto mx-auto rounded-lg border border-neutral-200 dark:border-neutral-800 object-contain"
              />
            )}
          </div>
          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={() => setReceiptPreview(null)}>{_t("Close")}</Button>
          </DialogFooter>
        </Dialog>
      )}
    </div>
  );
};

export default Expenses;
