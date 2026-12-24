import { useState, useEffect, useCallback, useMemo } from 'react';
import { apiBaseUrl } from '../../../utils/env.js';
import { useHRMS } from '../context/HRMSContext';
import { useAuth } from '../../../context/AuthContext';
import {
  Clock, Plus, Check, X, Search, RefreshCw, User,
  CheckCircle2, XCircle, Settings, AlertCircle,
  Calendar, DollarSign, Filter, Sparkles, SlidersHorizontal,
  ChevronRight, ArrowUpDown, ShieldCheck, FileText, CheckCheck,
  TrendingUp, Users, AlertTriangle, Layers
} from 'lucide-react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../../../components/ui/card';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Select } from '../../../components/ui/select';
import { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '../../../components/ui/dialog';
import { useI18n } from '../../../i18n/I18nContext';

const avatarGradients = [
  'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30',
  'bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-500/30',
  'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
  'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
  'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/30',
];

const getAvatarColor = (name) => {
  let hash = 0;
  for (let i = 0; i < (name || '').length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return avatarGradients[Math.abs(hash) % avatarGradients.length];
};

const Overtime = () => {
  const { t: _t } = useI18n();
  const { toast, tenantId } = useHRMS();
  const { user } = useAuth();
  const isHRMSAdmin = ['Admin', 'Manager', 'Superadmin'].includes(user?.role);

  // Filters & State
  const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth() + 1);
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [statusFilter, setStatusFilter] = useState('All');
  const [searchTerm, setSearchTerm] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');

  const [records, setRecords] = useState([]);
  const [summary, setSummary] = useState(null);
  const [employees, setEmployees] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(true);

  // Selected row IDs for bulk operations
  const [selectedIds, setSelectedIds] = useState([]);

  // Modals
  const [showApplyModal, setShowApplyModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showAdjustModal, setShowAdjustModal] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [autoDetecting, setAutoDetecting] = useState(false);

  // Claim Form State
  const [claimForm, setClaimForm] = useState({
    employee_id: '',
    date: new Date().toISOString().split('T')[0],
    clock_in: '18:30',
    clock_out: '21:00',
    overtime_hours: 2.5,
    ot_multiplier: 1.5,
    hourly_rate: 0,
    reason: '',
    auto_approve: false
  });

  // Adjust Form State
  const [adjustForm, setAdjustForm] = useState({
    id: null,
    overtime_hours: 0,
    ot_multiplier: 1.5,
    hourly_rate: 0,
    reviewer_notes: ''
  });

  // Settings & Eligibility Policy Form State
  const [myEligibility, setMyEligibility] = useState(null);
  const [employeeEligibility, setEmployeeEligibility] = useState({});
  const [deptObjects, setDeptObjects] = useState([]);
  const [settingsForm, setSettingsForm] = useState({
    overtime_threshold: 9.0,
    ot_calculation_basis: 'basic',
    ot_standard_multiplier: 1.5,
    ot_weekend_holiday_multiplier: 2.0,
    ot_min_minutes: 30,
    ot_auto_detect: 1,
    ot_enabled: true,
    allow_self_claim: true,
    exclude_probation: true,
    exclude_vendor_contractors: true,
    allowed_employment_types: 'Full-time',
    excluded_roles: '',
    eligible_department_ids: '',
    min_tenure_days: 0,
    max_daily_ot_hours: 6.0,
    max_monthly_ot_hours: 40.0,
  });

  // Fetch summary and records
  const fetchOvertimeData = useCallback(() => {
    setLoading(true);
    const params = new URLSearchParams({
      tenant_id: tenantId,
      month: selectedMonth,
      year: selectedYear,
      status: statusFilter
    });

    Promise.all([
      fetch(`${apiBaseUrl}/hrms/overtime?${params.toString()}`).then(r => r.json()),
      fetch(`${apiBaseUrl}/hrms/overtime?action=summary&tenant_id=${tenantId}&month=${selectedMonth}&year=${selectedYear}`).then(r => r.json())
    ])
      .then(([recRes, sumRes]) => {
        if (recRes.success) setRecords(recRes.data || []);
        if (sumRes.success) setSummary(sumRes.data?.metrics || null);
        setSelectedIds([]);
      })
      .catch(err => {
        console.error('Failed to load overtime:', err);
        toast.error(_t("Unable to fetch overtime records."));
      })
      .finally(() => setLoading(false));
  }, [tenantId, selectedMonth, selectedYear, statusFilter, toast]);

  // Fetch active employees & policy/settings
  const fetchEmployeesAndPolicy = useCallback(() => {
    fetch(`${apiBaseUrl}/hrms/employees?tenant_id=${tenantId}`)
      .then(r => r.json())
      .then(data => {
        if (data.success) {
          const list = (data.data || []).filter(e => !['Resigned', 'Terminated'].includes(e.status));
          setEmployees(list);
          const depts = Array.from(new Set(list.map(e => e.department_name).filter(Boolean)));
          setDepartments(depts);
          const deptMap = {};
          list.forEach(e => {
            if (e.department_id && e.department_name) {
              deptMap[e.department_id] = e.department_name;
            }
          });
          setDeptObjects(Object.entries(deptMap).map(([id, name]) => ({ id: String(id), name })));
        }
      });

    fetch(`${apiBaseUrl}/hrms/overtime?action=policy&tenant_id=${tenantId}`)
      .then(r => r.json())
      .then(data => {
        if (data.success && data.data) {
          const p = data.data;
          setSettingsForm({
            overtime_threshold: parseFloat(p.overtime_threshold ?? 9.0),
            ot_calculation_basis: p.ot_calculation_basis || 'basic',
            ot_standard_multiplier: parseFloat(p.ot_standard_multiplier ?? 1.5),
            ot_weekend_holiday_multiplier: parseFloat(p.ot_weekend_holiday_multiplier ?? 2.0),
            ot_min_minutes: parseInt(p.ot_min_minutes ?? 30, 10),
            ot_auto_detect: p.ot_auto_detect ? 1 : 0,
            ot_enabled: p.ot_enabled !== false,
            allow_self_claim: p.allow_self_claim !== false,
            exclude_probation: p.exclude_probation !== false,
            exclude_vendor_contractors: p.exclude_vendor_contractors !== false,
            allowed_employment_types: p.allowed_employment_types ?? 'Full-time',
            excluded_roles: p.excluded_roles ?? '',
            eligible_department_ids: p.eligible_department_ids ?? '',
            min_tenure_days: parseInt(p.min_tenure_days ?? 0, 10),
            max_daily_ot_hours: parseFloat(p.max_daily_ot_hours ?? 6.0),
            max_monthly_ot_hours: parseFloat(p.max_monthly_ot_hours ?? 40.0),
          });
          setMyEligibility(data.my_eligibility || null);
          setEmployeeEligibility(data.employee_eligibility || {});
        }
      });
  }, [tenantId]);

  useEffect(() => {
    fetchEmployeesAndPolicy();
  }, [fetchEmployeesAndPolicy]);

  useEffect(() => {
    fetchOvertimeData();
  }, [fetchOvertimeData]);

  // Bulk / Single Approve
  const handleApprove = async (ids) => {
    const targetIds = Array.isArray(ids) ? ids : [ids];
    if (targetIds.length === 0) return;

    try {
      const res = await fetch(`${apiBaseUrl}/hrms/overtime?action=approve`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: targetIds, tenant_id: tenantId })
      });
      const data = await res.json();
      if (data.success) {
        toast.success(data.message || 'Overtime approved successfully.');
        fetchOvertimeData();
      } else {
        toast.error(data.error || 'Approval failed.');
      }
    } catch {
      toast.error(_t("Connection error approving overtime."));
    }
  };

  // Bulk / Single Reject
  const handleReject = async (ids, notes = '') => {
    const targetIds = Array.isArray(ids) ? ids : [ids];
    if (targetIds.length === 0) return;

    try {
      const res = await fetch(`${apiBaseUrl}/hrms/overtime?action=reject`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: targetIds, reviewer_notes: notes, tenant_id: tenantId })
      });
      const data = await res.json();
      if (data.success) {
        toast.success(data.message || 'Overtime rejected.');
        fetchOvertimeData();
      } else {
        toast.error(data.error || 'Rejection failed.');
      }
    } catch {
      toast.error(_t("Connection error rejecting overtime."));
    }
  };

  // Run Auto-Detect Overtime from Attendance Punches
  const handleAutoDetect = async () => {
    setAutoDetecting(true);
    try {
      const res = await fetch(`${apiBaseUrl}/hrms/overtime?action=auto_detect`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          month: selectedMonth,
          year: selectedYear,
          tenant_id: tenantId
        })
      });
      const data = await res.json();
      if (data.success) {
        toast.success(data.message || `Detected ${data.detected_count || 0} overtime entries.`);
        fetchOvertimeData();
      } else {
        toast.error(data.error || 'Failed to auto-detect overtime.');
      }
    } catch {
      toast.error(_t("Error scanning attendance records."));
    } finally {
      setAutoDetecting(false);
    }
  };

  // Submit Manual Overtime Claim
  const handleApplySubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch(`${apiBaseUrl}/hrms/overtime`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...claimForm, tenant_id: tenantId })
      });
      const data = await res.json();
      if (data.success) {
        toast.success(data.message || 'Overtime submitted.');
        setShowApplyModal(false);
        fetchOvertimeData();
      } else {
        toast.error(data.error || 'Submission failed.');
      }
    } catch {
      toast.error(_t("Failed to submit overtime claim."));
    } finally {
      setSubmitting(false);
    }
  };

  // Submit Adjusted Record
  const handleAdjustSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch(`${apiBaseUrl}/hrms/overtime?action=adjust`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...adjustForm, tenant_id: tenantId })
      });
      const data = await res.json();
      if (data.success) {
        toast.success(data.message || 'Overtime adjusted.');
        setShowAdjustModal(false);
        fetchOvertimeData();
      } else {
        toast.error(data.error || 'Adjustment failed.');
      }
    } catch {
      toast.error(_t("Failed to adjust record."));
    } finally {
      setSubmitting(false);
    }
  };

  // Save Overtime Policy & Rates
  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch(`${apiBaseUrl}/hrms/overtime?action=policy&tenant_id=${tenantId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...settingsForm, tenant_id: tenantId })
      });
      const data = await res.json();
      if (data.success) {
        toast.success(data.message || _t("Overtime policy and calculation rules saved."));
        setShowSettingsModal(false);
        fetchEmployeesAndPolicy();
      } else {
        toast.error(data.error || 'Failed to save policy.');
      }
    } catch {
      toast.error(_t("Connection error saving settings."));
    } finally {
      setSubmitting(false);
    }
  };

  const canCurrentUserClaimOt =
    isHRMSAdmin ||
    (Boolean(settingsForm.ot_enabled) &&
      Boolean(settingsForm.allow_self_claim) &&
      (!myEligibility || Boolean(myEligibility.eligible)));

  const eligibleEmployees = useMemo(() => {
    return employees.filter(e => employeeEligibility[e.id]?.eligible !== false);
  }, [employees, employeeEligibility]);

  // Filtered rows
  const filteredRecords = useMemo(() => {
    return records.filter(r => {
      const matchesSearch = searchTerm === '' ||
        (r.employee_name && r.employee_name.toLowerCase().includes(searchTerm.toLowerCase())) ||
        (r.emp_code && r.emp_code.toLowerCase().includes(searchTerm.toLowerCase())) ||
        (r.reason && r.reason.toLowerCase().includes(searchTerm.toLowerCase()));

      const matchesDept = departmentFilter === '' || r.department_name === departmentFilter;
      return matchesSearch && matchesDept;
    });
  }, [records, searchTerm, departmentFilter]);

  const toggleSelectAll = () => {
    const pendingIds = filteredRecords.filter(r => r.status === 'Pending').map(r => r.id);
    if (selectedIds.length === pendingIds.length && pendingIds.length > 0) {
      setSelectedIds([]);
    } else {
      setSelectedIds(pendingIds);
    }
  };

  const toggleSelectId = (id) => {
    setSelectedIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  };

  return (
    <div className="space-y-6 pb-12 animate-in fade-in duration-300">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-neutral-200/80 dark:border-neutral-800 pb-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
              {_t("Overtime (OT) Management")}
            </h1>
            <Badge variant="outline" className="text-xs px-2.5 py-0.5 border-neutral-200 dark:border-neutral-800">
              {_t("Payout & Approvals")}
            </Badge>
          </div>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
            {_t("Track extended shift hours, multiplier multipliers, manager approval pipelines, and payroll disbursements.")}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {isHRMSAdmin && (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={handleAutoDetect}
                disabled={autoDetecting}
                className="h-8 text-xs gap-1.5 px-3 border-neutral-200/80 dark:border-neutral-800"
                title={_t("Scan attendance records to automatically generate OT for punches exceeding threshold")}
              >
                <Sparkles className={`h-3.5 w-3.5 text-amber-500 ${autoDetecting ? 'animate-spin' : ''}`} />
                {autoDetecting ? _t("Scanning Punches...") : _t("Auto-Detect OT")}
              </Button>

              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowSettingsModal(true)}
                className="h-8 text-xs gap-1.5 px-3 border-neutral-200/80 dark:border-neutral-800"
              >
                <Settings className="h-3.5 w-3.5 text-neutral-500" />
                {_t("OT Policy & Rules")}
              </Button>
            </>
          )}

          {canCurrentUserClaimOt && (
            <Button
              size="sm"
              onClick={() => {
                const defaultEmpId = eligibleEmployees[0]?.id || employees[0]?.id || '';
                const empElig = employeeEligibility[defaultEmpId];
                setClaimForm({
                  employee_id: defaultEmpId,
                  date: new Date().toISOString().split('T')[0],
                  clock_in: '18:30',
                  clock_out: '21:00',
                  overtime_hours: 2.5,
                  ot_multiplier: empElig?.effective_standard_multiplier || settingsForm.ot_standard_multiplier || 1.5,
                  hourly_rate: empElig?.ot_hourly_rate_override || 0,
                  reason: '',
                  auto_approve: isHRMSAdmin
                });
                setShowApplyModal(true);
              }}
              className="h-8 text-xs gap-1.5 px-3 bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 font-semibold shadow-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              {_t("Claim / Log Overtime")}
            </Button>
          )}
        </div>
      </div>

      {/* Policy Eligibility Notice Banner */}
      {!isHRMSAdmin && !canCurrentUserClaimOt && (
        <div className="p-3.5 rounded-xl border border-amber-200 bg-amber-50/70 dark:border-amber-800/60 dark:bg-amber-950/30 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
          <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold">{_t("Overtime Claims Restricted")}: </span>
            <span>
              {myEligibility && !myEligibility.eligible
                ? myEligibility.reason
                : !settingsForm.ot_enabled
                  ? _t("Overtime module is disabled under organization policy.")
                  : _t("Self-claims are disabled. Approved overtime is logged automatically via attendance punches or HR.")}
            </span>
          </div>
        </div>
      )}

      {isHRMSAdmin && (
        <div className="p-3 rounded-xl border border-neutral-200/80 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/60 flex flex-wrap items-center gap-2 text-[11px] text-neutral-600 dark:text-neutral-300">
          <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
          <span className="font-semibold">{_t("Active OT Policy")}:</span>
          <span>{settingsForm.exclude_probation ? _t("Probation Blocked") : _t("Probation Allowed")}</span>
          <span>·</span>
          <span>{settingsForm.exclude_vendor_contractors ? _t("Vendor/Contractors Blocked") : _t("Vendor/Contractors Allowed")}</span>
          <span>·</span>
          <span>{_t("Allowed Types")}: {settingsForm.allowed_employment_types || _t("All")}</span>
          <span>·</span>
          <span>{_t("Caps")}: {settingsForm.max_daily_ot_hours || '∞'}h/day, {settingsForm.max_monthly_ot_hours || '∞'}h/mo</span>
        </div>
      )}

      {/* KPI Cards Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Total OT Hours */}
        <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-xs">
          <CardHeader className="flex flex-row items-center justify-between p-4 pb-1 space-y-0">
            <CardTitle className="text-[11px] font-semibold text-neutral-500 uppercase tracking-wider">
              {_t("Total Logged OT")}
            </CardTitle>
            <div className="h-8 w-8 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200/80 dark:border-blue-800/60 text-blue-600 dark:text-blue-400 flex items-center justify-center">
              <Clock className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent className="px-4 pb-4 pt-1">
            <div className="text-2xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
              {parseFloat(summary?.total_ot_hours || 0).toFixed(1)} <span className="text-sm font-normal text-neutral-400">{_t("hrs")}</span>
            </div>
            <p className="text-[11px] text-neutral-500 mt-0.5">
              {_t("Across")} {summary?.total_claims || 0} {_t("claims this month")}
            </p>
          </CardContent>
        </Card>

        {/* Pending Approvals */}
        <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-xs">
          <CardHeader className="flex flex-row items-center justify-between p-4 pb-1 space-y-0">
            <CardTitle className="text-[11px] font-semibold text-neutral-500 uppercase tracking-wider">
              {_t("Pending Approvals")}
            </CardTitle>
            <div className="h-8 w-8 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <AlertCircle className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent className="px-4 pb-4 pt-1">
            <div className="text-2xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
              {summary?.pending_count || 0} <span className="text-sm font-normal text-neutral-400">({parseFloat(summary?.pending_hours || 0).toFixed(1)} {_t("hrs)")}</span>
            </div>
            <p className="text-[11px] text-amber-600 dark:text-amber-400 font-medium mt-0.5">
              {_t("Awaiting manager review")}
            </p>
          </CardContent>
        </Card>

        {/* Approved OT Payout */}
        <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-xs">
          <CardHeader className="flex flex-row items-center justify-between p-4 pb-1 space-y-0">
            <CardTitle className="text-[11px] font-semibold text-neutral-500 uppercase tracking-wider">
              {_t("Approved for Payroll")}
            </CardTitle>
            <div className="h-8 w-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-800/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <CheckCircle2 className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent className="px-4 pb-4 pt-1">
            <div className="text-2xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
              ₹{Number(summary?.approved_payout || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
            </div>
            <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium mt-0.5">
              {parseFloat(summary?.approved_hours || 0).toFixed(1)} {_t("approved hours queued")}
            </p>
          </CardContent>
        </Card>

        {/* Disbursed & Paid */}
        <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-xs">
          <CardHeader className="flex flex-row items-center justify-between p-4 pb-1 space-y-0">
            <CardTitle className="text-[11px] font-semibold text-neutral-500 uppercase tracking-wider">
              {_t("Disbursed / Paid")}
            </CardTitle>
            <div className="h-8 w-8 rounded-lg bg-purple-50 dark:bg-purple-950/40 border border-purple-200/80 dark:border-purple-800/60 text-purple-600 dark:text-purple-400 flex items-center justify-center">
              <DollarSign className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent className="px-4 pb-4 pt-1">
            <div className="text-2xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
              ₹{Number(summary?.paid_payout || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
            </div>
            <p className="text-[11px] text-purple-600 dark:text-purple-400 font-medium mt-0.5">
              {_t("Settled via processed payroll")}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Controls & Filter Bar */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
        {/* Status Tabs */}
        <div className="flex items-center gap-1.5 p-1 rounded-xl bg-neutral-100 dark:bg-neutral-800/80 border border-neutral-200/80 dark:border-neutral-700 overflow-x-auto">
          {['All', 'Pending', 'Approved', 'Paid', 'Rejected'].map(st => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${
                statusFilter === st
                  ? 'bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 shadow-2xs border border-neutral-200/80 dark:border-neutral-700'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 hover:bg-neutral-200/50'
              }`}
            >
              {st === 'All' ? _t("All Claims") : st}
            </button>
          ))}
        </div>

        {/* Date Selectors & Filters */}
        <div className="flex items-center gap-2 flex-wrap flex-1 lg:justify-end">
          <Select
            value={selectedMonth}
            onChange={e => setSelectedMonth(parseInt(e.target.value))}
            className="w-32 h-8 text-xs border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900"
          >
            {Array.from({ length: 12 }, (_, i) => i + 1).map(m => (
              <option key={m} value={m}>
                {new Date(2000, m - 1).toLocaleString('default', { month: 'long' })}
              </option>
            ))}
          </Select>

          <Select
            value={selectedYear}
            onChange={e => setSelectedYear(parseInt(e.target.value))}
            className="w-24 h-8 text-xs border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900"
          >
            {[2024, 2025, 2026, 2027].map(y => (
              <option key={y} value={y}>{y}</option>
            ))}
          </Select>

          {departments.length > 0 && (
            <Select
              value={departmentFilter}
              onChange={e => setDepartmentFilter(e.target.value)}
              className="w-36 h-8 text-xs border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900"
            >
              <option value="">{_t("All Departments")}</option>
              {departments.map(d => <option key={d} value={d}>{d}</option>)}
            </Select>
          )}

          <div className="relative flex-1 max-w-xs">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-neutral-400 pointer-events-none" />
            <Input
              type="text"
              placeholder={_t("Search employee or task...")}
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              className="pl-9 pr-3 h-8 text-xs border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900"
            />
          </div>
        </div>
      </div>

      {/* Bulk Action Strip for Pending Records */}
      {isHRMSAdmin && selectedIds.length > 0 && (
        <div className="flex items-center justify-between p-3 rounded-xl bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 shadow-md">
          <div className="text-xs font-semibold flex items-center gap-2">
            <CheckCheck className="h-4 w-4" />
            <span>{selectedIds.length} {_t("overtime request(s) selected")}</span>
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              onClick={() => handleApprove(selectedIds)}
              className="h-7 text-xs bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
            >
              {_t("Approve Selected")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => handleReject(selectedIds)}
              className="h-7 text-xs border-neutral-700 text-neutral-300 hover:bg-neutral-800 hover:text-white"
            >
              {_t("Reject Selected")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setSelectedIds([])}
              className="h-7 text-xs text-neutral-400 hover:text-white"
            >
              {_t("Cancel")}
            </Button>
          </div>
        </div>
      )}

      {/* Overtime Records Table */}
      <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-neutral-50/70 dark:bg-neutral-900/50 border-b border-neutral-200/80 dark:border-neutral-800 text-neutral-500 font-semibold uppercase tracking-wider text-[11px]">
                {isHRMSAdmin && (
                  <th className="py-2.5 px-3 w-10 text-center">
                    <input
                      type="checkbox"
                      onChange={toggleSelectAll}
                      checked={
                        selectedIds.length > 0 &&
                        selectedIds.length === filteredRecords.filter(r => r.status === 'Pending').length
                      }
                      className="rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900"
                    />
                  </th>
                )}
                <th className="py-2.5 px-3.5 min-w-[200px]">{_t("Employee")}</th>
                <th className="py-2.5 px-3 w-32">{_t("Date")}</th>
                <th className="py-2.5 px-3 w-28">{_t("Punches")}</th>
                <th className="py-2.5 px-3 w-24">{_t("OT Hours")}</th>
                <th className="py-2.5 px-3 w-28">{_t("Multiplier & Rate")}</th>
                <th className="py-2.5 px-3 w-28">{_t("Payout Est.")}</th>
                <th className="py-2.5 px-3 w-28 text-center">{_t("Status")}</th>
                <th className="py-2.5 px-3 min-w-[160px]">{_t("Reason & Notes")}</th>
                <th className="py-2.5 px-3.5 w-28 text-right pr-4">{_t("Actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800/60">
              {loading ? (
                <tr>
                  <td colSpan={10} className="text-center py-12 text-neutral-400">
                    <RefreshCw className="h-5 w-5 animate-spin mx-auto mb-2 text-neutral-400" />
                    {_t("Loading overtime records...")}
                  </td>
                </tr>
              ) : filteredRecords.length === 0 ? (
                <tr>
                  <td colSpan={10} className="text-center py-12 text-neutral-400">
                    <Clock className="h-7 w-7 mx-auto mb-2 text-neutral-300 dark:text-neutral-600" />
                    {_t("No overtime records found for this period.")}
                  </td>
                </tr>
              ) : (
                filteredRecords.map(r => {
                  const avatarColor = getAvatarColor(r.employee_name);
                  const isSelected = selectedIds.includes(r.id);

                  return (
                    <tr
                      key={r.id}
                      className={`hover:bg-neutral-50/80 dark:hover:bg-neutral-900/50 transition-colors ${
                        isSelected ? 'bg-neutral-50 dark:bg-neutral-900/70' : ''
                      }`}
                    >
                      {isHRMSAdmin && (
                        <td className="py-2.5 px-3 text-center">
                          {r.status === 'Pending' ? (
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelectId(r.id)}
                              className="rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900"
                            />
                          ) : (
                            <span className="text-neutral-300 dark:text-neutral-700">—</span>
                          )}
                        </td>
                      )}
                      <td className="py-2.5 px-3.5">
                        <div className="flex items-center gap-2.5">
                          <div className={`h-8 w-8 rounded-lg border font-bold text-xs flex items-center justify-center flex-shrink-0 shadow-2xs ${avatarColor}`}>
                            {r.employee_name?.charAt(0) || <User className="h-3.5 w-3.5" />}
                          </div>
                          <div className="min-w-0">
                            <div className="font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                              {r.employee_name}
                            </div>
                            <div className="text-[11px] text-neutral-500 flex items-center gap-1.5 font-mono">
                              <span>{r.emp_code}</span>
                              {r.department_name && (
                                <>
                                  <span>•</span>
                                  <span>{r.department_name}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-2.5 px-3">
                        <div className="font-medium text-neutral-800 dark:text-neutral-200">
                          {new Date(r.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                        </div>
                        <div className="text-[10px] text-neutral-400 font-mono">
                          {new Date(r.date).toLocaleDateString('en-US', { weekday: 'short' })}
                        </div>
                      </td>

                      <td className="py-2.5 px-3 font-mono text-[11px] text-neutral-600 dark:text-neutral-400">
                        {r.clock_in && r.clock_out ? (
                          <div>
                            <div>{_t("In:")} {r.clock_in.substring(0, 5)}</div>
                            <div>{_t("Out:")} {r.clock_out.substring(0, 5)}</div>
                          </div>
                        ) : (
                          <span className="text-neutral-400">{_t("Manual claim")}</span>
                        )}
                      </td>

                      <td className="py-2.5 px-3">
                        <span className="font-bold text-xs text-neutral-900 dark:text-neutral-100 font-mono bg-neutral-100 dark:bg-neutral-800 px-2 py-0.5 rounded border border-neutral-200/80 dark:border-neutral-700">
                          {parseFloat(r.overtime_hours).toFixed(1)} {_t("hrs")}
                        </span>
                      </td>

                      <td className="py-2.5 px-3">
                        <div className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                          {parseFloat(r.ot_multiplier).toFixed(2)}x
                        </div>
                        <div className="text-[11px] text-neutral-500 font-mono">
                          ₹{parseFloat(r.hourly_rate).toFixed(1)}/hr
                        </div>
                      </td>

                      <td className="py-2.5 px-3">
                        <div className="text-xs font-bold text-neutral-900 dark:text-neutral-100 font-mono">
                          ₹{Number(r.payout_amount).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                        </div>
                      </td>

                      <td className="py-2.5 px-3 text-center">
                        <Badge
                          variant="outline"
                          className={`text-[11px] px-2 py-0.5 font-medium ${
                            r.status === 'Approved' ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800/60' :
                            r.status === 'Paid' ? 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-400 dark:border-purple-800/60' :
                            r.status === 'Rejected' ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-400 dark:border-rose-800/60' :
                            'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-400 dark:border-amber-800/60'
                          }`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full mr-1.5 ${
                            r.status === 'Approved' ? 'bg-emerald-500' :
                            r.status === 'Paid' ? 'bg-purple-500' :
                            r.status === 'Rejected' ? 'bg-rose-500' :
                            'bg-amber-500'
                          }`} />
                          {r.status}
                        </Badge>
                      </td>

                      <td className="py-2.5 px-3">
                        <div className="text-xs text-neutral-700 dark:text-neutral-300 max-w-xs truncate" title={r.reason}>
                          {r.reason || '—'}
                        </div>
                        {r.reviewer_notes && (
                          <div className="text-[10px] text-neutral-400 italic truncate" title={r.reviewer_notes}>
                            {_t("Note:")} {r.reviewer_notes}
                          </div>
                        )}
                      </td>

                      <td className="py-2.5 px-3.5 text-right pr-4">
                        <div className="flex items-center justify-end gap-1">
                          {isHRMSAdmin && r.status === 'Pending' && (
                            <>
                              <Button
                                size="icon"
                                variant="ghost"
                                onClick={() => handleApprove(r.id)}
                                className="h-7 w-7 text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                                title={_t("Approve Overtime")}
                              >
                                <Check className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                onClick={() => handleReject(r.id)}
                                className="h-7 w-7 text-rose-600 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                                title={_t("Reject Overtime")}
                              >
                                <X className="h-3.5 w-3.5" />
                              </Button>
                            </>
                          )}

                          {isHRMSAdmin && r.status !== 'Paid' && (
                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={() => {
                                setAdjustForm({
                                  id: r.id,
                                  overtime_hours: parseFloat(r.overtime_hours),
                                  ot_multiplier: parseFloat(r.ot_multiplier),
                                  hourly_rate: parseFloat(r.hourly_rate),
                                  reviewer_notes: r.reviewer_notes || ''
                                });
                                setShowAdjustModal(true);
                              }}
                              className="h-7 w-7 text-neutral-400 hover:text-neutral-900 dark:hover:text-white"
                              title={_t("Adjust Hours / Rates")}
                            >
                              <SlidersHorizontal className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* APPLY / CLAIM OVERTIME MODAL */}
      <Dialog open={showApplyModal} onClose={() => setShowApplyModal(false)} maxWidth="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-semibold text-neutral-900 dark:text-neutral-100">
            <Clock className="h-5 w-5 text-blue-600" />
            {_t("Claim / Log Overtime")}
          </DialogTitle>
          <DialogDescription className="text-xs text-neutral-500">
            {_t("Log extra hours worked beyond the daily shift for review and payroll payout.")}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleApplySubmit} className="space-y-3.5 mt-2">
          {isHRMSAdmin && (
            <div>
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("Employee *")}</label>
              <Select
                value={claimForm.employee_id}
                onChange={e => {
                  const eid = e.target.value;
                  const elig = employeeEligibility[eid];
                  setClaimForm(prev => ({
                    ...prev,
                    employee_id: eid,
                    ot_multiplier: elig?.effective_standard_multiplier || settingsForm.ot_standard_multiplier || 1.5,
                    hourly_rate: elig?.ot_hourly_rate_override || 0,
                  }));
                }}
                required
              >
                <option value="">{_t("Select Employee")}</option>
                {employees.map(emp => {
                  const elig = employeeEligibility[emp.id];
                  const isInelig = elig && elig.eligible === false;
                  const multTag = elig?.effective_standard_multiplier ? ` · ${Number(elig.effective_standard_multiplier)}x OT` : '';
                  return (
                    <option key={emp.id} value={emp.id} disabled={isInelig}>
                      {emp.first_name} {emp.last_name} ({emp.emp_code} - {emp.department_name || 'Staff'}){multTag}
                      {isInelig ? ` — [Ineligible: ${elig.reason_code}]` : ''}
                    </option>
                  );
                })}
              </Select>
              {claimForm.employee_id && employeeEligibility[claimForm.employee_id]?.effective_standard_multiplier && (
                <p className="text-[11px] text-amber-700 dark:text-amber-400 mt-1 font-medium">
                  {_t('Active rate:')}{' '}
                  {Number(employeeEligibility[claimForm.employee_id].effective_standard_multiplier)}x weekday /{' '}
                  {Number(employeeEligibility[claimForm.employee_id].effective_weekend_multiplier || 2.0)}x weekend
                  {employeeEligibility[claimForm.employee_id].ot_hourly_rate_override
                    ? ` · ₹${employeeEligibility[claimForm.employee_id].ot_hourly_rate_override}/hr fixed`
                    : ''}
                </p>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("Date *")}</label>
              <Input
                type="date"
                value={claimForm.date}
                onChange={e => setClaimForm({ ...claimForm, date: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("OT Hours *")}</label>
              <Input
                type="number"
                step="0.25"
                min="0.25"
                max="16"
                value={claimForm.overtime_hours}
                onChange={e => setClaimForm({ ...claimForm, overtime_hours: parseFloat(e.target.value) || 0 })}
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("Clock In (Optional)")}</label>
              <Input
                type="time"
                value={claimForm.clock_in}
                onChange={e => setClaimForm({ ...claimForm, clock_in: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("Clock Out (Optional)")}</label>
              <Input
                type="time"
                value={claimForm.clock_out}
                onChange={e => setClaimForm({ ...claimForm, clock_out: e.target.value })}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("Task / Work Justification")}</label>
            <textarea
              className="w-full min-h-[70px] rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3 py-2 text-xs text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-neutral-400"
              placeholder={_t("e.g. Critical release deployment, urgent client support sprint...")}
              value={claimForm.reason}
              onChange={e => setClaimForm({ ...claimForm, reason: e.target.value })}
            />
          </div>

          {isHRMSAdmin && (
            <div className="flex items-center gap-2 p-2.5 rounded-lg bg-neutral-50 dark:bg-neutral-800/40 border border-neutral-200/80 dark:border-neutral-700">
              <input
                type="checkbox"
                id="auto_approve_check"
                checked={claimForm.auto_approve}
                onChange={e => setClaimForm({ ...claimForm, auto_approve: e.target.checked })}
                className="rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900"
              />
              <label htmlFor="auto_approve_check" className="text-xs text-neutral-700 dark:text-neutral-300 font-medium cursor-pointer">
                {_t("Approve immediately (Skip pending review queue)")}
              </label>
            </div>
          )}

          <DialogFooter className="pt-2 border-t border-neutral-200 dark:border-neutral-800">
            <Button type="button" variant="outline" size="sm" onClick={() => setShowApplyModal(false)}>
              {_t("Cancel")}
            </Button>
            <Button type="submit" size="sm" disabled={submitting} className="bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 font-medium">
              {submitting ? _t("Submitting...") : _t("Submit Claim")}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* ADJUST OVERTIME RECORD MODAL */}
      <Dialog open={showAdjustModal} onClose={() => setShowAdjustModal(false)} maxWidth="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-semibold text-neutral-900 dark:text-neutral-100">
            <SlidersHorizontal className="h-5 w-5 text-amber-600" />
            {_t("Adjust Overtime Record")}
          </DialogTitle>
          <DialogDescription className="text-xs text-neutral-500">
            {_t("Adjust verified hours or rate multiplier before final payroll disbursement.")}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleAdjustSubmit} className="space-y-3.5 mt-2">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("Approved Hours")}</label>
              <Input
                type="number"
                step="0.25"
                min="0.25"
                max="24"
                value={adjustForm.overtime_hours}
                onChange={e => setAdjustForm({ ...adjustForm, overtime_hours: parseFloat(e.target.value) || 0 })}
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("Multiplier Rate")}</label>
              <Input
                type="number"
                step="0.1"
                min="1.0"
                max="3.0"
                value={adjustForm.ot_multiplier}
                onChange={e => setAdjustForm({ ...adjustForm, ot_multiplier: parseFloat(e.target.value) || 1.5 })}
                required
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("Hourly Base Rate (₹)")}</label>
            <Input
              type="number"
              step="0.5"
              min="1"
              value={adjustForm.hourly_rate}
              onChange={e => setAdjustForm({ ...adjustForm, hourly_rate: parseFloat(e.target.value) || 0 })}
              required
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("Reviewer Adjust Note")}</label>
            <Input
              type="text"
              placeholder={_t("e.g. Adjusted after biometric reconciliation...")}
              value={adjustForm.reviewer_notes}
              onChange={e => setAdjustForm({ ...adjustForm, reviewer_notes: e.target.value })}
            />
          </div>

          <div className="p-3 rounded-lg bg-neutral-50 dark:bg-neutral-800/50 border border-neutral-200/80 dark:border-neutral-700 text-xs">
            <span className="text-neutral-500">{_t("New Estimated Payout:")} </span>
            <span className="font-bold font-mono text-neutral-900 dark:text-neutral-100">
              ₹{(adjustForm.overtime_hours * adjustForm.hourly_rate * adjustForm.ot_multiplier).toFixed(2)}
            </span>
          </div>

          <DialogFooter className="pt-2 border-t border-neutral-200 dark:border-neutral-800">
            <Button type="button" variant="outline" size="sm" onClick={() => setShowAdjustModal(false)}>
              {_t("Cancel")}
            </Button>
            <Button type="submit" size="sm" disabled={submitting} className="bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 font-medium">
              {submitting ? _t("Updating...") : _t("Save Adjustments")}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* OVERTIME ELIGIBILITY POLICY & CALCULATION RULES MODAL */}
      <Dialog open={showSettingsModal} onClose={() => setShowSettingsModal(false)} maxWidth="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-semibold text-neutral-900 dark:text-neutral-100">
            <Settings className="h-5 w-5 text-neutral-600" />
            {_t("Overtime Eligibility Policy & Rate Rules")}
          </DialogTitle>
          <DialogDescription className="text-xs text-neutral-500">
            {_t("Control who is eligible to log or earn overtime (excluding probation, vendor/contractor staff, etc.) and configure calculation rates.")}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSaveSettings} className="space-y-4 mt-2 max-h-[72vh] overflow-y-auto pr-1">
          {/* Section 1: Eligibility Policy */}
          <div className="p-3.5 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/60 dark:bg-neutral-900/50 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-neutral-700 dark:text-neutral-200">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              {_t("Eligibility & Access Controls")}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <label className="flex items-center justify-between p-2.5 rounded-lg bg-white dark:bg-neutral-950 border border-neutral-200/80 dark:border-neutral-800 cursor-pointer">
                <span className="font-medium">{_t("Enable Overtime Module")}</span>
                <input
                  type="checkbox"
                  checked={Boolean(settingsForm.ot_enabled)}
                  onChange={e => setSettingsForm({ ...settingsForm, ot_enabled: e.target.checked })}
                  className="h-4 w-4 accent-blue-600"
                />
              </label>

              <label className="flex items-center justify-between p-2.5 rounded-lg bg-white dark:bg-neutral-950 border border-neutral-200/80 dark:border-neutral-800 cursor-pointer">
                <span className="font-medium">{_t("Allow Employee Self-Claim")}</span>
                <input
                  type="checkbox"
                  checked={Boolean(settingsForm.allow_self_claim)}
                  onChange={e => setSettingsForm({ ...settingsForm, allow_self_claim: e.target.checked })}
                  className="h-4 w-4 accent-blue-600"
                />
              </label>

              <label className="flex items-center justify-between p-2.5 rounded-lg bg-white dark:bg-neutral-950 border border-amber-200 dark:border-amber-800/60 cursor-pointer">
                <div>
                  <span className="font-semibold block">{_t("Block Probation Employees")}</span>
                  <span className="text-[10px] text-neutral-500">{_t("Staff marked 'On Probation' cannot claim/earn OT")}</span>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(settingsForm.exclude_probation)}
                  onChange={e => setSettingsForm({ ...settingsForm, exclude_probation: e.target.checked })}
                  className="h-4 w-4 accent-amber-600"
                />
              </label>

              <label className="flex items-center justify-between p-2.5 rounded-lg bg-white dark:bg-neutral-950 border border-amber-200 dark:border-amber-800/60 cursor-pointer">
                <div>
                  <span className="font-semibold block">{_t("Block Vendor / Contractor Staff")}</span>
                  <span className="text-[10px] text-neutral-500">{_t("Excludes agency deployments & Contractor/Vendor types")}</span>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(settingsForm.exclude_vendor_contractors)}
                  onChange={e => setSettingsForm({ ...settingsForm, exclude_vendor_contractors: e.target.checked })}
                  className="h-4 w-4 accent-amber-600"
                />
              </label>
            </div>

            <div>
              <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1.5">
                {_t("Eligible Employment Types")}
              </label>
              <div className="flex flex-wrap gap-1.5">
                {['Full-time', 'Part-time', 'Contract', 'Intern'].map((empType) => {
                  const list = String(settingsForm.allowed_employment_types || '')
                    .split(',').map(x => x.trim()).filter(Boolean);
                  const active = list.some(x => x.toLowerCase() === empType.toLowerCase());
                  return (
                    <button
                      key={empType}
                      type="button"
                      onClick={() => {
                        const next = active
                          ? list.filter(x => x.toLowerCase() !== empType.toLowerCase())
                          : [...list, empType];
                        setSettingsForm({ ...settingsForm, allowed_employment_types: next.join(',') });
                      }}
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold border cursor-pointer ${
                        active
                          ? 'bg-neutral-900 text-white border-neutral-900 dark:bg-white dark:text-neutral-900'
                          : 'bg-white text-neutral-600 border-neutral-200 dark:bg-neutral-950 dark:text-neutral-400 dark:border-neutral-800'
                      }`}
                    >
                      {empType}
                    </button>
                  );
                })}
              </div>
              <span className="text-[10px] text-neutral-400 block mt-1">{_t("Only selected employment types may log OT (recommended: Full-time only).")}</span>
            </div>

            <div>
              <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1.5">
                {_t("Exempt Roles (Cannot Claim OT)")}
              </label>
              <div className="flex flex-wrap gap-1.5">
                {['Admin', 'Manager', 'Sales Associate', 'Employee'].map((rName) => {
                  const list = String(settingsForm.excluded_roles || '')
                    .split(',').map(x => x.trim()).filter(Boolean);
                  const active = list.some(x => x.toLowerCase() === rName.toLowerCase());
                  return (
                    <button
                      key={rName}
                      type="button"
                      onClick={() => {
                        const next = active
                          ? list.filter(x => x.toLowerCase() !== rName.toLowerCase())
                          : [...list, rName];
                        setSettingsForm({ ...settingsForm, excluded_roles: next.join(',') });
                      }}
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold border cursor-pointer ${
                        active
                          ? 'bg-rose-600 text-white border-rose-600'
                          : 'bg-white text-neutral-600 border-neutral-200 dark:bg-neutral-950 dark:text-neutral-400 dark:border-neutral-800'
                      }`}
                    >
                      {rName}
                    </button>
                  );
                })}
              </div>
            </div>

            {deptObjects.length > 0 && (
              <div>
                <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                  {_t("Restrict to Specific Departments (Leave unselected for All)")}
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {deptObjects.map((d) => {
                    const list = String(settingsForm.eligible_department_ids || '')
                      .split(',').map(x => x.trim()).filter(Boolean);
                    const active = list.includes(String(d.id));
                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => {
                          const next = active ? list.filter(x => x !== String(d.id)) : [...list, String(d.id)];
                          setSettingsForm({ ...settingsForm, eligible_department_ids: next.join(',') });
                        }}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border cursor-pointer ${
                          active
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-white text-neutral-600 border-neutral-200 dark:bg-neutral-950 dark:text-neutral-400 dark:border-neutral-800'
                        }`}
                      >
                        {d.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                  {_t("Min Tenure (Days)")}
                </label>
                <Input
                  type="number"
                  min="0"
                  max="3650"
                  value={settingsForm.min_tenure_days}
                  onChange={e => setSettingsForm({ ...settingsForm, min_tenure_days: parseInt(e.target.value, 10) || 0 })}
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                  {_t("Max Daily OT (Hrs)")}
                </label>
                <Input
                  type="number"
                  step="0.5"
                  min="0"
                  max="24"
                  value={settingsForm.max_daily_ot_hours}
                  onChange={e => setSettingsForm({ ...settingsForm, max_daily_ot_hours: parseFloat(e.target.value) || 0 })}
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                  {_t("Monthly Cap (Hrs)")}
                </label>
                <Input
                  type="number"
                  step="1"
                  min="0"
                  max="500"
                  value={settingsForm.max_monthly_ot_hours}
                  onChange={e => setSettingsForm({ ...settingsForm, max_monthly_ot_hours: parseFloat(e.target.value) || 0 })}
                />
              </div>
            </div>
          </div>

          {/* Section 2: Rates & Multipliers */}
          <div className="grid grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                {_t("Shift OT Threshold (Hours)")}
              </label>
              <Input
                type="number"
                step="0.5"
                min="4"
                max="14"
                value={settingsForm.overtime_threshold}
                onChange={e => setSettingsForm({ ...settingsForm, overtime_threshold: parseFloat(e.target.value) || 9.0 })}
                required
              />
              <span className="text-[10px] text-neutral-400">{_t("Hours after which OT starts (default: 9.0 hrs)")}</span>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                {_t("Minimum Extra Minutes")}
              </label>
              <Input
                type="number"
                step="5"
                min="0"
                max="120"
                value={settingsForm.ot_min_minutes}
                onChange={e => setSettingsForm({ ...settingsForm, ot_min_minutes: parseInt(e.target.value, 10) || 30 })}
                required
              />
              <span className="text-[10px] text-neutral-400">{_t("Grace minutes before OT is counted (default: 30m)")}</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                {_t("Standard Multiplier")}
              </label>
              <Input
                type="number"
                step="0.1"
                min="1.0"
                max="3.0"
                value={settingsForm.ot_standard_multiplier}
                onChange={e => setSettingsForm({ ...settingsForm, ot_standard_multiplier: parseFloat(e.target.value) || 1.5 })}
                required
              />
              <span className="text-[10px] text-neutral-400">{_t("Standard working day OT rate (default: 1.5x)")}</span>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                {_t("Weekend / Holiday Multiplier")}
              </label>
              <Input
                type="number"
                step="0.1"
                min="1.0"
                max="3.0"
                value={settingsForm.ot_weekend_holiday_multiplier}
                onChange={e => setSettingsForm({ ...settingsForm, ot_weekend_holiday_multiplier: parseFloat(e.target.value) || 2.0 })}
                required
              />
              <span className="text-[10px] text-neutral-400">{_t("Shift off-day & company holiday rate (default: 2.0x)")}</span>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
              {_t("Hourly Rate Calculation Basis")}
            </label>
            <Select
              value={settingsForm.ot_calculation_basis}
              onChange={e => setSettingsForm({ ...settingsForm, ot_calculation_basis: e.target.value })}
            >
              <option value="basic">{_t("Basic Salary Only ((Basic / 26 days) / 8 hrs)")}</option>
              <option value="gross">{_t("Total Gross Salary ((Gross / 26 days) / 8 hrs)")}</option>
            </Select>
            <span className="text-[10px] text-neutral-400">{_t("Component formula used to compute employee base hourly wage")}</span>
          </div>

          <DialogFooter className="pt-2 border-t border-neutral-200 dark:border-neutral-800">
            <Button type="button" variant="outline" size="sm" onClick={() => setShowSettingsModal(false)}>
              {_t("Cancel")}
            </Button>
            <Button type="submit" size="sm" disabled={submitting} className="bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 font-medium">
              {submitting ? _t("Saving...") : _t("Save Policy & Rules")}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>
    </div>
  );
};

export default Overtime;
