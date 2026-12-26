import { useState, useEffect, useCallback, useMemo } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { apiBaseUrl, crmFetch } from '../../../utils/env.js';
import { useHRMS } from '../context/HRMSContext';
import { isManagementRole, ERP_ROLE_OPTIONS, APP_OPTIONS } from '../../../utils/roles.js';
import {
  ArrowLeft, Save, Trash2, User, Shield, Clock, MapPin, Wallet,
  CheckCircle2, AlertTriangle, Calendar, Navigation, Laptop, RefreshCw,
  UserX, Plus, Sparkles, Lock, FileText, KeyRound, Building2, UserCheck
} from 'lucide-react';
import { Card, CardContent } from '../../../components/ui/card';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Select } from '../../../components/ui/select';
import { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '../../../components/ui/dialog';
import { useI18n } from '../../../i18n/I18nContext';

const OT_PRESET_MULTIPLIERS = [1.0, 1.25, 1.5, 2.0, 2.5, 3.0];

const TABS = [
  { id: 'profile', label: 'Profile & Work', icon: User },
  { id: 'access', label: 'Access & Apps', icon: Shield },
  { id: 'overtime', label: 'Overtime (OT)', icon: Clock },
  { id: 'operations', label: 'Shift, Geofence & GPS', icon: Navigation },
  { id: 'payroll_leaves', label: 'Salary, Leaves & Assets', icon: Wallet },
];

const statusBadgeVariant = {
  Active: 'success',
  'On Probation': 'warning',
  Resigned: 'purple',
  Terminated: 'destructive',
};

export default function EmployeeSettingsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { t: _t } = useI18n();
  const { toast, activeRole, user: currentUser } = useHRMS();

  const isManagerOrAdmin = isManagementRole(activeRole);
  const isAdmin = ['Admin', 'Superadmin'].includes(activeRole);
  const backTarget = location.pathname.startsWith('/feature/hrms') ? '/feature/hrms/employees' : '/employees';

  const tenantGrantedAppIds = useMemo(() => {
    const validIds = new Set(APP_OPTIONS.map(a => a.id));
    if (activeRole === 'Superadmin') {
      const tApps = Array.isArray(currentUser?.tenant_apps) ? currentUser.tenant_apps : [];
      const cleaned = tApps.map(a => String(a || '').trim().toLowerCase()).filter(id => validIds.has(id));
      return cleaned.length > 0 ? cleaned : APP_OPTIONS.map(a => a.id);
    }
    const raw = Array.isArray(currentUser?.tenant_apps) && currentUser.tenant_apps.length > 0
      ? currentUser.tenant_apps
      : (Array.isArray(currentUser?.apps) ? currentUser.apps : []);
    const cleaned = Array.from(new Set(
      raw.map(a => String(a || '').trim().toLowerCase()).filter(id => validIds.has(id))
    ));
    return cleaned.length > 0 ? cleaned : ['crm'];
  }, [activeRole, currentUser]);

  const visibleAppOptions = useMemo(
    () => APP_OPTIONS.filter(a => tenantGrantedAppIds.includes(a.id)),
    [tenantGrantedAppIds]
  );

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState('profile');
  const [bundle, setBundle] = useState(null);

  // Editable form states
  const [profileForm, setProfileForm] = useState({});
  const [bankForm, setBankForm] = useState({ bank_name: '', account_number: '', ifsc_code: '', pan_number: '' });
  const [accessForm, setAccessForm] = useState({
    create_login: false,
    user_role: 'Employee',
    assigned_apps: ['hrms'],
    user_is_active: true,
    user_password: '',
  });
  const [otForm, setOtForm] = useState({
    ot_eligible_override: 'inherit',
    ot_standard_multiplier: '',
    ot_weekend_holiday_multiplier: '',
    ot_hourly_rate_override: '',
    ot_max_daily_hours: '',
    ot_max_monthly_hours: '',
    notes: '',
  });
  const [moduleForm, setModuleForm] = useState({
    geofence_exempt: false,
    wfh_allowed_override: 'inherit',
    work_updates_exempt: false,
    work_update_interval_override: '',
    payroll_hold: false,
    auto_detect_ot_exempt: false,
    notes: '',
  });
  const [trackingForm, setTrackingForm] = useState({
    tracking_enabled: true,
    tracking_interval_seconds: '',
    min_distance_meters: '',
  });
  const [shiftAssignForm, setShiftAssignForm] = useState({
    shift_id: '',
    effective_from: new Date().toISOString().split('T')[0],
    effective_to: '',
    day_of_week: '',
    notes: '',
  });
  const [salaryForm, setSalaryForm] = useState({
    basic: 0,
    hra: 0,
    da: 0,
    special_allowance: 0,
    pf_deduction: 0,
    esi_deduction: 0,
    tax_deduction: 0,
    other_deductions: 0,
    effective_date: new Date().toISOString().split('T')[0],
    revision_type: 'Adjustment',
    reason: '',
  });
  const [leaveBalancesForm, setLeaveBalancesForm] = useState([]);

  // Delete Modal
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteMode, setDeleteMode] = useState('soft');
  const [deleteUserToo, setDeleteUserToo] = useState(false);
  const [confirmCodeInput, setConfirmCodeInput] = useState('');
  const [deleting, setDeleting] = useState(false);

  const hydrateFromBundle = useCallback((data) => {
    if (!data) return;
    setBundle(data);
    const emp = data.employee || {};
    setProfileForm({
      first_name: emp.first_name || '',
      last_name: emp.last_name || '',
      email: emp.email || '',
      phone: emp.phone || '',
      gender: emp.gender || 'Male',
      dob: emp.dob && !String(emp.dob).startsWith('0000') ? String(emp.dob).slice(0, 10) : '',
      blood_group: emp.blood_group || '',
      address: emp.address || '',
      department_id: emp.department_id ? String(emp.department_id) : '',
      office_id: emp.office_id ? String(emp.office_id) : '',
      designation_id: emp.designation_id ? String(emp.designation_id) : '',
      date_of_joining: emp.date_of_joining && !String(emp.date_of_joining).startsWith('0000') ? String(emp.date_of_joining).slice(0, 10) : '',
      employment_type: emp.employment_type || 'Full-time',
      reporting_manager_id: emp.reporting_manager_id ? String(emp.reporting_manager_id) : '',
      status: emp.status || 'Active',
    });

    const bd = emp.bank_details || {};
    setBankForm({
      bank_name: bd.bank_name || '',
      account_number: bd.account_number || '',
      ifsc_code: bd.ifsc_code || '',
      pan_number: bd.pan_number || '',
    });

    const rawEmpApps = Array.isArray(emp.user_apps) ? emp.user_apps.map(a => String(a || '').trim().toLowerCase()) : [];
    const scopedEmpApps = rawEmpApps.filter(a => tenantGrantedAppIds.includes(a));
    setAccessForm({
      create_login: Boolean(emp.has_login),
      user_role: emp.user_role || 'Employee',
      assigned_apps: scopedEmpApps.length > 0 ? scopedEmpApps : [...tenantGrantedAppIds],
      user_is_active: Number(emp.user_is_active ?? 1) !== 0,
      user_password: '',
    });

    const ot = data.overtime_settings || {};
    setOtForm({
      ot_eligible_override: ot.ot_eligible_override || 'inherit',
      ot_standard_multiplier: ot.ot_standard_multiplier !== null && ot.ot_standard_multiplier !== undefined ? String(ot.ot_standard_multiplier) : '',
      ot_weekend_holiday_multiplier: ot.ot_weekend_holiday_multiplier !== null && ot.ot_weekend_holiday_multiplier !== undefined ? String(ot.ot_weekend_holiday_multiplier) : '',
      ot_hourly_rate_override: ot.ot_hourly_rate_override !== null && ot.ot_hourly_rate_override !== undefined ? String(ot.ot_hourly_rate_override) : '',
      ot_max_daily_hours: ot.ot_max_daily_hours !== null && ot.ot_max_daily_hours !== undefined ? String(ot.ot_max_daily_hours) : '',
      ot_max_monthly_hours: ot.ot_max_monthly_hours !== null && ot.ot_max_monthly_hours !== undefined ? String(ot.ot_max_monthly_hours) : '',
      notes: ot.notes || '',
    });

    const ms = data.module_settings || {};
    setModuleForm({
      geofence_exempt: Boolean(ms.geofence_exempt),
      wfh_allowed_override: ms.wfh_allowed_override || 'inherit',
      work_updates_exempt: Boolean(ms.work_updates_exempt),
      work_update_interval_override: ms.work_update_interval_override ? String(ms.work_update_interval_override) : '',
      payroll_hold: Boolean(ms.payroll_hold),
      auto_detect_ot_exempt: Boolean(ms.auto_detect_ot_exempt),
      notes: ms.notes || '',
    });

    const ls = data.location_settings || {};
    setTrackingForm({
      tracking_enabled: ls.tracking_enabled !== undefined ? Boolean(ls.tracking_enabled) : true,
      tracking_interval_seconds: ls.tracking_interval_seconds ? String(ls.tracking_interval_seconds) : '',
      min_distance_meters: ls.min_distance_meters !== null && ls.min_distance_meters !== undefined ? String(ls.min_distance_meters) : '',
    });

    const ss = data.salary_structure || {};
    setSalaryForm({
      basic: Number(ss.basic || 0),
      hra: Number(ss.hra || 0),
      da: Number(ss.da || 0),
      special_allowance: Number(ss.special_allowance || 0),
      pf_deduction: Number(ss.pf_deduction || 0),
      esi_deduction: Number(ss.esi_deduction || 0),
      tax_deduction: Number(ss.tax_deduction || 0),
      other_deductions: Number(ss.other_deductions || 0),
      effective_date: new Date().toISOString().split('T')[0],
      revision_type: ss.id ? 'Adjustment' : 'Initial Setup',
      reason: '',
    });

    setLeaveBalancesForm(
      (data.leave_balances || []).map(lb => ({
        leave_type_id: lb.leave_type_id,
        leave_type_name: lb.leave_type_name,
        allocated: String(lb.allocated ?? 0),
        used: String(lb.used ?? 0),
      }))
    );
  }, [tenantGrantedAppIds]);

  const fetchBundle = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      const res = await crmFetch(`${apiBaseUrl}/hrms/employee-settings?employee_id=${encodeURIComponent(id)}`);
      const json = await res.json();
      if (json.success && json.data) {
        hydrateFromBundle(json.data);
      } else {
        toast?.error(json.error || _t('Failed to load employee settings'));
      }
    } catch {
      toast?.error(_t('Network error loading employee settings'));
    } finally {
      setLoading(false);
    }
  }, [id, hydrateFromBundle, toast, _t]);

  useEffect(() => {
    fetchBundle();
  }, [fetchBundle]);

  const handleSave = async (sectionsToSave = 'all') => {
    if (!isManagerOrAdmin) {
      toast?.error(_t('Only Admins or Managers can update employee settings.'));
      return;
    }
    setSaving(true);
    try {
      const payload = { employee_id: Number(id) };
      const includeAll = sectionsToSave === 'all';

      if (includeAll || sectionsToSave === 'profile') {
        payload.profile = { ...profileForm, bank_details: bankForm };
      }
      if (includeAll || sectionsToSave === 'access') {
        const scopedSaveApps = (accessForm.assigned_apps || []).filter(a => tenantGrantedAppIds.includes(a));
        payload.access = {
          ...accessForm,
          assigned_apps: scopedSaveApps.length > 0 ? scopedSaveApps : [...tenantGrantedAppIds],
        };
      }
      if (includeAll || sectionsToSave === 'overtime') {
        payload.overtime = otForm;
      }
      if (includeAll || sectionsToSave === 'operations') {
        payload.module_policies = moduleForm;
        payload.tracking = trackingForm;
      }
      if (includeAll || sectionsToSave === 'payroll_leaves') {
        payload.module_policies = moduleForm;
        payload.salary = salaryForm;
        payload.leave_year = bundle?.leave_year || new Date().getFullYear();
        payload.leave_balances = leaveBalancesForm.map(lb => ({
          leave_type_id: lb.leave_type_id,
          allocated: Number(lb.allocated || 0),
          used: Number(lb.used || 0),
        }));
      }

      const res = await crmFetch(`${apiBaseUrl}/hrms/employee-settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (json.success && json.data) {
        hydrateFromBundle(json.data);
        toast?.success(json.message || _t('Employee settings saved successfully.'));
      } else {
        toast?.error(json.error || _t('Failed to save changes'));
      }
    } catch {
      toast?.error(_t('Failed to save employee settings'));
    } finally {
      setSaving(false);
    }
  };

  const handleAssignShift = async () => {
    if (!shiftAssignForm.shift_id) {
      toast?.error(_t('Select a shift first'));
      return;
    }
    setSaving(true);
    try {
      const res = await crmFetch(`${apiBaseUrl}/hrms/employee-settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employee_id: Number(id),
          shift_assignment: shiftAssignForm,
        }),
      });
      const json = await res.json();
      if (json.success && json.data) {
        hydrateFromBundle(json.data);
        setShiftAssignForm(prev => ({ ...prev, shift_id: '', notes: '' }));
        toast?.success(_t('Shift roster assigned to employee.'));
      } else {
        toast?.error(json.error || _t('Failed to assign shift'));
      }
    } catch {
      toast?.error(_t('Network error assigning shift'));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRoster = async (rosterId) => {
    setSaving(true);
    try {
      const res = await crmFetch(`${apiBaseUrl}/hrms/employee-settings?action=delete_roster`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ employee_id: Number(id), delete_roster_id: rosterId }),
      });
      const json = await res.json();
      if (json.success && json.data) {
        hydrateFromBundle(json.data);
        toast?.success(_t('Shift assignment removed'));
      } else {
        toast?.error(json.error || _t('Failed to remove shift'));
      }
    } catch {
      toast?.error(_t('Error removing shift'));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteEmployee = async () => {
    if (deleteMode === 'permanent' && confirmCodeInput.trim().toUpperCase() !== String(emp.emp_code || '').trim().toUpperCase()) {
      toast?.error(_t('Type the exact employee code to confirm permanent deletion.'));
      return;
    }
    setDeleting(true);
    try {
      const url = `${apiBaseUrl}/hrms/employee-settings?employee_id=${encodeURIComponent(id)}&mode=${deleteMode}&delete_user=${deleteUserToo ? '1' : '0'}`;
      const res = await crmFetch(url, { method: 'DELETE' });
      const json = await res.json();
      if (json.success) {
        toast?.success(json.message || _t('Employee deleted.'));
        setShowDeleteModal(false);
        navigate(backTarget);
      } else {
        toast?.error(json.error || _t('Delete failed'));
      }
    } catch {
      toast?.error(_t('Network error deleting employee'));
    } finally {
      setDeleting(false);
    }
  };

  const toggleAppAccess = (appId) => {
    setAccessForm(prev => {
      const exists = prev.assigned_apps.includes(appId);
      const next = exists ? prev.assigned_apps.filter(a => a !== appId) : [...prev.assigned_apps, appId];
      return { ...prev, assigned_apps: next };
    });
  };

  if (loading && !bundle) {
    return (
      <div className="w-full space-y-4">
        <div className="h-24 rounded-xl bg-neutral-100 dark:bg-neutral-800/60 animate-pulse" />
        <div className="h-96 rounded-xl bg-neutral-100 dark:bg-neutral-800/60 animate-pulse" />
      </div>
    );
  }

  if (!bundle?.employee) {
    return (
      <div className="p-8 max-w-2xl mx-auto text-center">
        <AlertTriangle className="h-10 w-10 text-amber-500 mx-auto mb-3" />
        <h2 className="text-lg font-bold text-neutral-900 dark:text-neutral-100">{_t('Employee Record Not Found')}</h2>
        <p className="text-xs text-neutral-500 mt-1 mb-4">{_t('This employee may have been deleted or belongs to another workspace.')}</p>
        <Button size="sm" onClick={() => navigate(backTarget)}>
          <ArrowLeft className="h-4 w-4 mr-1.5" /> {_t('Back to Directory')}
        </Button>
      </div>
    );
  }

  const emp = bundle.employee;
  const refs = bundle.references || {};
  const otPolicy = bundle.overtime_policy || {};
  const otElig = bundle.overtime_eligibility || {};
  const tenantTrack = bundle.tenant_tracking_defaults || {};
  const effectiveShift = bundle.effective_shift || {};
  const isSelf = Number(emp.user_id || 0) === Number(currentUser?.id || 0);

  const grossSalary = Number(salaryForm.basic || 0) + Number(salaryForm.hra || 0) + Number(salaryForm.da || 0) + Number(salaryForm.special_allowance || 0);
  const totalDeductions = Number(salaryForm.pf_deduction || 0) + Number(salaryForm.esi_deduction || 0) + Number(salaryForm.tax_deduction || 0) + Number(salaryForm.other_deductions || 0);
  const netSalaryPreview = Math.max(0, grossSalary - totalDeductions);

  const previewStdMult = otForm.ot_standard_multiplier ? parseFloat(otForm.ot_standard_multiplier) : Number(otPolicy.ot_standard_multiplier || 1.5);
  const previewWkdMult = otForm.ot_weekend_holiday_multiplier ? parseFloat(otForm.ot_weekend_holiday_multiplier) : Number(otPolicy.ot_weekend_holiday_multiplier || 2.0);

  return (
    <div className="w-full space-y-5 pb-24">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="outline" size="sm" onClick={() => navigate(backTarget)} className="h-8 gap-1.5 text-xs">
            <ArrowLeft className="h-3.5 w-3.5" /> {_t('Directory')}
          </Button>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-lg sm:text-xl font-bold text-neutral-900 dark:text-neutral-100">
                {emp.first_name} {emp.last_name}
              </h1>
              <span className="text-xs font-mono px-2 py-0.5 rounded bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300">
                {emp.emp_code}
              </span>
              <Badge variant={statusBadgeVariant[emp.status] || 'default'}>{emp.status}</Badge>
              {otElig.effective_standard_multiplier && (
                <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                  {Number(otElig.effective_standard_multiplier).toFixed(2).replace(/\.00$/, '.0')}x OT
                </Badge>
              )}
              {moduleForm.payroll_hold && (
                <Badge variant="destructive">Payroll On Hold</Badge>
              )}
            </div>
            <p className="text-xs text-neutral-500 mt-0.5">
              {emp.designation_name || _t('Staff')} · {emp.department_name || _t('No Dept')} · {emp.office_name || _t('No Office Assigned')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={fetchBundle} disabled={loading} className="h-8 text-xs gap-1.5">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> {_t('Refresh')}
          </Button>
          {isManagerOrAdmin && !isSelf && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setDeleteMode('soft');
                setDeleteUserToo(false);
                setConfirmCodeInput('');
                setShowDeleteModal(true);
              }}
              className="h-8 text-xs gap-1.5 border-rose-200 text-rose-600 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-400 dark:hover:bg-rose-950/40"
            >
              <Trash2 className="h-3.5 w-3.5" /> {_t('Terminate / Delete')}
            </Button>
          )}
          {isManagerOrAdmin && (
            <Button
              size="sm"
              onClick={() => handleSave('all')}
              disabled={saving}
              className="h-8 text-xs gap-1.5 bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-neutral-100 dark:hover:bg-white dark:text-neutral-900 font-semibold"
            >
              <Save className="h-3.5 w-3.5" /> {saving ? _t('Saving...') : _t('Save All Changes')}
            </Button>
          )}
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-neutral-200 dark:border-neutral-800">
        {TABS.map(tab => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-t-lg text-xs font-semibold whitespace-nowrap transition-colors border-b-2 ${
                active
                  ? 'border-neutral-900 dark:border-white text-neutral-900 dark:text-white bg-neutral-100/70 dark:bg-neutral-800/70'
                  : 'border-transparent text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {_t(tab.label)}
            </button>
          );
        })}
      </div>

      {/* TAB 1: PROFILE & WORK */}
      {activeTab === 'profile' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card>
            <CardContent className="p-5 space-y-3.5">
              <h3 className="text-sm font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
                <User className="h-4 w-4 text-neutral-400" /> {_t('Personal Details')}
              </h3>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">{_t('First Name *')}</label>
                  <Input value={profileForm.first_name || ''} onChange={e => setProfileForm(p => ({ ...p, first_name: e.target.value }))} disabled={!isManagerOrAdmin} />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">{_t('Last Name')}</label>
                  <Input value={profileForm.last_name || ''} onChange={e => setProfileForm(p => ({ ...p, last_name: e.target.value }))} disabled={!isManagerOrAdmin} />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">{_t('Work Email')}</label>
                  <Input type="email" value={profileForm.email || ''} onChange={e => setProfileForm(p => ({ ...p, email: e.target.value }))} disabled={!isManagerOrAdmin} />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">{_t('Phone Number')}</label>
                  <Input value={profileForm.phone || ''} onChange={e => setProfileForm(p => ({ ...p, phone: e.target.value }))} disabled={!isManagerOrAdmin} />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">{_t('Gender')}</label>
                  <Select value={profileForm.gender || 'Male'} onChange={e => setProfileForm(p => ({ ...p, gender: e.target.value }))} disabled={!isManagerOrAdmin}>
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                    <option value="Other">Other</option>
                  </Select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">{_t('Date of Birth')}</label>
                  <Input type="date" value={profileForm.dob || ''} onChange={e => setProfileForm(p => ({ ...p, dob: e.target.value }))} disabled={!isManagerOrAdmin} />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">{_t('Blood Group')}</label>
                  <Input value={profileForm.blood_group || ''} onChange={e => setProfileForm(p => ({ ...p, blood_group: e.target.value }))} placeholder="e.g. O+" disabled={!isManagerOrAdmin} />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">{_t('Date of Joining')}</label>
                  <Input type="date" value={profileForm.date_of_joining || ''} onChange={e => setProfileForm(p => ({ ...p, date_of_joining: e.target.value }))} disabled={!isManagerOrAdmin} />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">{_t('Residential Address')}</label>
                <Input value={profileForm.address || ''} onChange={e => setProfileForm(p => ({ ...p, address: e.target.value }))} disabled={!isManagerOrAdmin} />
              </div>
            </CardContent>
          </Card>

          <div className="space-y-4">
            <Card>
              <CardContent className="p-5 space-y-3.5">
                <h3 className="text-sm font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-neutral-400" /> {_t('Employment & Reporting')}
                </h3>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">{_t('Department')}</label>
                    <Select value={profileForm.department_id || ''} onChange={e => setProfileForm(p => ({ ...p, department_id: e.target.value }))} disabled={!isManagerOrAdmin}>
                      <option value="">{_t('Unassigned')}</option>
                      {(refs.departments || []).map(d => <option key={d.id} value={String(d.id)}>{d.name}</option>)}
                    </Select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">{_t('Designation')}</label>
                    <Select value={profileForm.designation_id || ''} onChange={e => setProfileForm(p => ({ ...p, designation_id: e.target.value }))} disabled={!isManagerOrAdmin}>
                      <option value="">{_t('Unassigned')}</option>
                      {(refs.designations || []).map(d => <option key={d.id} value={String(d.id)}>{d.name}</option>)}
                    </Select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">{_t('Assigned Office / Branch')}</label>
                    <Select value={profileForm.office_id || ''} onChange={e => setProfileForm(p => ({ ...p, office_id: e.target.value }))} disabled={!isManagerOrAdmin}>
                      <option value="">{_t('No Office Assigned')}</option>
                      {(refs.offices || []).map(o => <option key={o.id} value={String(o.id)}>{o.name}</option>)}
                    </Select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">{_t('Reporting Manager')}</label>
                    <Select value={profileForm.reporting_manager_id || ''} onChange={e => setProfileForm(p => ({ ...p, reporting_manager_id: e.target.value }))} disabled={!isManagerOrAdmin}>
                      <option value="">{_t('None (Top Level)')}</option>
                      {(refs.managers || []).map(m => <option key={m.id} value={String(m.id)}>{m.first_name} {m.last_name} ({m.emp_code})</option>)}
                    </Select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">{_t('Employment Type')}</label>
                    <Select value={profileForm.employment_type || 'Full-time'} onChange={e => setProfileForm(p => ({ ...p, employment_type: e.target.value }))} disabled={!isManagerOrAdmin}>
                      <option value="Full-time">Full-time</option>
                      <option value="Part-time">Part-time</option>
                      <option value="Contract">Contract</option>
                      <option value="Intern">Intern</option>
                      <option value="Vendor">Vendor</option>
                    </Select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">{_t('Employment Status')}</label>
                    <Select value={profileForm.status || 'Active'} onChange={e => setProfileForm(p => ({ ...p, status: e.target.value }))} disabled={!isManagerOrAdmin}>
                      <option value="Active">Active</option>
                      <option value="On Probation">On Probation</option>
                      <option value="Resigned">Resigned</option>
                      <option value="Terminated">Terminated</option>
                    </Select>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-5 space-y-3">
                <h3 className="text-sm font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
                  <FileText className="h-4 w-4 text-neutral-400" /> {_t('Bank & Tax Details')}
                </h3>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">{_t('Bank Name')}</label>
                    <Input value={bankForm.bank_name} onChange={e => setBankForm(b => ({ ...b, bank_name: e.target.value }))} disabled={!isManagerOrAdmin} />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">{_t('Account Number')}</label>
                    <Input value={bankForm.account_number} onChange={e => setBankForm(b => ({ ...b, account_number: e.target.value }))} disabled={!isManagerOrAdmin} />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">{_t('IFSC Code')}</label>
                    <Input value={bankForm.ifsc_code} onChange={e => setBankForm(b => ({ ...b, ifsc_code: e.target.value }))} disabled={!isManagerOrAdmin} />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">{_t('PAN Number')}</label>
                    <Input value={bankForm.pan_number} onChange={e => setBankForm(b => ({ ...b, pan_number: e.target.value }))} disabled={!isManagerOrAdmin} />
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* TAB 2: ACCESS & APPS */}
      {activeTab === 'access' && (
        <Card>
          <CardContent className="p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 dark:border-neutral-800 pb-4">
              <div>
                <h3 className="text-sm font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-neutral-400" /> {_t('Portal Login, ERP Role & Workspace Apps')}
                </h3>
                <p className="text-xs text-neutral-500 mt-0.5">
                  {_t('Control system login status, workspace role permissions, and module visibility.')}
                </p>
              </div>
              {isManagerOrAdmin && (
                <Button size="sm" onClick={() => handleSave('access')} disabled={saving} className="h-8 text-xs gap-1.5">
                  <Save className="h-3.5 w-3.5" /> {_t('Save Access Settings')}
                </Button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl border border-neutral-200 dark:border-neutral-800 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-bold text-neutral-900 dark:text-neutral-100">{_t('Enable Portal Login')}</div>
                    <div className="text-[11px] text-neutral-500">{emp.has_login ? _t('User account provisioned') : _t('No portal account yet')}</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={accessForm.create_login}
                    onChange={e => setAccessForm(p => ({ ...p, create_login: e.target.checked }))}
                    disabled={!isManagerOrAdmin}
                    className="h-4 w-4 accent-neutral-900"
                  />
                </div>

                {accessForm.create_login && (
                  <>
                    <div className="flex items-center justify-between pt-2 border-t border-neutral-100 dark:border-neutral-800">
                      <div>
                        <div className="text-xs font-bold text-neutral-900 dark:text-neutral-100">{_t('Login Account Active')}</div>
                        <div className="text-[11px] text-neutral-500">{_t('Uncheck to block Web & Mobile sign-in without deleting records')}</div>
                      </div>
                      <input
                        type="checkbox"
                        checked={accessForm.user_is_active}
                        onChange={e => setAccessForm(p => ({ ...p, user_is_active: e.target.checked }))}
                        disabled={!isManagerOrAdmin || isSelf}
                        className="h-4 w-4 accent-emerald-600"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">{_t('ERP Role')}</label>
                      <Select
                        value={accessForm.user_role}
                        onChange={e => setAccessForm(p => ({ ...p, user_role: e.target.value }))}
                        disabled={!isManagerOrAdmin || isSelf}
                      >
                        {ERP_ROLE_OPTIONS.map(r => (
                          <option key={r.value} value={r.value}>{r.label}</option>
                        ))}
                      </Select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                        {emp.has_login ? _t('Reset Password (leave blank to keep current)') : _t('Initial Password (min 6 chars, optional auto-gen)')}
                      </label>
                      <Input
                        type="password"
                        value={accessForm.user_password}
                        onChange={e => setAccessForm(p => ({ ...p, user_password: e.target.value }))}
                        placeholder="••••••"
                        disabled={!isManagerOrAdmin}
                      />
                    </div>
                  </>
                )}
              </div>

              <div className="p-4 rounded-xl border border-neutral-200 dark:border-neutral-800 space-y-3">
                <div>
                  <div className="text-xs font-bold text-neutral-900 dark:text-neutral-100">{_t('Assigned Applications')}</div>
                  <div className="text-[11px] text-neutral-500">
                    {_t('Select from apps licensed to this workspace')} ({visibleAppOptions.map(a => a.label).join(', ')}).
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  {visibleAppOptions.map(app => {
                    const selected = accessForm.assigned_apps.includes(app.id);
                    return (
                      <button
                        key={app.id}
                        type="button"
                        disabled={!isManagerOrAdmin || !accessForm.create_login}
                        onClick={() => toggleAppAccess(app.id)}
                        className={`flex items-center justify-between px-3 py-2.5 rounded-lg border text-xs font-semibold transition-all ${
                          selected
                            ? 'border-neutral-900 bg-neutral-900 text-white dark:border-white dark:bg-white dark:text-neutral-900'
                            : 'border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300'
                        }`}
                      >
                        <span>{app.label}</span>
                        {selected && <CheckCircle2 className="h-3.5 w-3.5" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* TAB 3: SUBJECTIVE OVERTIME (OT) SETTINGS */}
      {activeTab === 'overtime' && (
        <div className="space-y-4">
          {/* Live Effective Evaluation Banner */}
          <Card className={`border ${otElig.eligible ? 'border-emerald-200 bg-emerald-50/50 dark:border-emerald-900/50 dark:bg-emerald-950/20' : 'border-rose-200 bg-rose-50/50 dark:border-rose-900/50 dark:bg-rose-950/20'}`}>
            <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                {otElig.eligible ? (
                  <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
                )}
                <div>
                  <div className="text-xs font-bold text-neutral-900 dark:text-neutral-100">
                    {_t('Live Overtime Status Today:')}{' '}
                    <span className={otElig.eligible ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}>
                      {otElig.eligible ? _t('Eligible for OT') : _t('Ineligible for OT')}
                    </span>
                  </div>
                  <p className="text-[11px] text-neutral-600 dark:text-neutral-400 mt-0.5">
                    {otElig.reason || _t('Evaluated from organization OT policy and employee-level overrides.')}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 text-xs font-semibold">
                <span className="px-2.5 py-1 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700">
                  {_t('Weekday:')} {previewStdMult}x
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700">
                  {_t('Weekend/Holiday:')} {previewWkdMult}x
                </span>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 dark:border-neutral-800 pb-4">
                <div>
                  <h3 className="text-sm font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-amber-500" /> {_t('Employee-Specific OT Multiplier & Eligibility')}
                  </h3>
                  <p className="text-xs text-neutral-500 mt-0.5">
                    {_t('Customize OT rate per individual (e.g. 2.5x for specialist field engineers or 1.0x for standard support). Leave blank to inherit org policy.')}
                  </p>
                </div>
                {isManagerOrAdmin && (
                  <Button size="sm" onClick={() => handleSave('overtime')} disabled={saving} className="h-8 text-xs gap-1.5">
                    <Save className="h-3.5 w-3.5" /> {_t('Save OT Settings')}
                  </Button>
                )}
              </div>

              {/* Eligibility Override Pills */}
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-neutral-500 mb-2">
                  {_t('Eligibility Override')}
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {[
                    { val: 'inherit', title: 'Inherit Org Policy', desc: 'Follows probation, vendor, department & tenure policy rules' },
                    { val: 'allow', title: 'Force Allow OT', desc: 'Always allow OT claims & payouts regardless of probation/dept policy' },
                    { val: 'block', title: 'Block OT Completely', desc: 'Prevent employee from claiming or receiving auto-detected OT' },
                  ].map(opt => {
                    const active = otForm.ot_eligible_override === opt.val;
                    return (
                      <button
                        key={opt.val}
                        type="button"
                        disabled={!isManagerOrAdmin}
                        onClick={() => setOtForm(p => ({ ...p, ot_eligible_override: opt.val }))}
                        className={`text-left p-3 rounded-xl border transition-all ${
                          active
                            ? 'border-neutral-900 bg-neutral-900 text-white dark:border-white dark:bg-white dark:text-neutral-900'
                            : 'border-neutral-200 dark:border-neutral-700 hover:border-neutral-300'
                        }`}
                      >
                        <div className="text-xs font-bold">{_t(opt.title)}</div>
                        <div className={`text-[10.5px] mt-0.5 ${active ? 'text-neutral-300 dark:text-neutral-600' : 'text-neutral-500'}`}>
                          {_t(opt.desc)}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Multipliers & Rate */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
                <div>
                  <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                    {_t('Custom Weekday Multiplier (x)')}
                  </label>
                  <Input
                    type="number"
                    step="0.05"
                    min="0.1"
                    max="10"
                    placeholder={`Org default: ${otPolicy.ot_standard_multiplier ?? 1.5}x`}
                    value={otForm.ot_standard_multiplier}
                    onChange={e => setOtForm(p => ({ ...p, ot_standard_multiplier: e.target.value }))}
                    disabled={!isManagerOrAdmin}
                  />
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {OT_PRESET_MULTIPLIERS.map(m => (
                      <button
                        key={m}
                        type="button"
                        disabled={!isManagerOrAdmin}
                        onClick={() => setOtForm(p => ({ ...p, ot_standard_multiplier: String(m) }))}
                        className={`px-2 py-0.5 rounded text-[10.5px] font-semibold border ${
                          String(otForm.ot_standard_multiplier) === String(m)
                            ? 'bg-neutral-900 text-white border-neutral-900 dark:bg-white dark:text-neutral-900'
                            : 'bg-neutral-50 dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300'
                        }`}
                      >
                        {m}x
                      </button>
                    ))}
                    <button
                      type="button"
                      disabled={!isManagerOrAdmin}
                      onClick={() => setOtForm(p => ({ ...p, ot_standard_multiplier: '' }))}
                      className="px-2 py-0.5 rounded text-[10.5px] font-medium text-neutral-400 hover:text-neutral-700"
                    >
                      {_t('Reset')}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                    {_t('Custom Weekend / Holiday Multiplier (x)')}
                  </label>
                  <Input
                    type="number"
                    step="0.05"
                    min="0.1"
                    max="10"
                    placeholder={`Org default: ${otPolicy.ot_weekend_holiday_multiplier ?? 2.0}x`}
                    value={otForm.ot_weekend_holiday_multiplier}
                    onChange={e => setOtForm(p => ({ ...p, ot_weekend_holiday_multiplier: e.target.value }))}
                    disabled={!isManagerOrAdmin}
                  />
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {[1.5, 2.0, 2.5, 3.0].map(m => (
                      <button
                        key={m}
                        type="button"
                        disabled={!isManagerOrAdmin}
                        onClick={() => setOtForm(p => ({ ...p, ot_weekend_holiday_multiplier: String(m) }))}
                        className={`px-2 py-0.5 rounded text-[10.5px] font-semibold border ${
                          String(otForm.ot_weekend_holiday_multiplier) === String(m)
                            ? 'bg-neutral-900 text-white border-neutral-900 dark:bg-white dark:text-neutral-900'
                            : 'bg-neutral-50 dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300'
                        }`}
                      >
                        {m}x
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                    {_t('Fixed Base Hourly Rate Override (₹/hr)')}
                  </label>
                  <Input
                    type="number"
                    step="1"
                    min="1"
                    placeholder={_t('Auto-calculated from Basic/Gross')}
                    value={otForm.ot_hourly_rate_override}
                    onChange={e => setOtForm(p => ({ ...p, ot_hourly_rate_override: e.target.value }))}
                    disabled={!isManagerOrAdmin}
                  />
                  <p className="text-[10.5px] text-neutral-400 mt-1">
                    {_t('If set, payout = Hours × Fixed Hourly Rate × Multiplier')}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                    {_t('Max Daily OT Cap (hours)')}
                  </label>
                  <Input
                    type="number"
                    step="0.5"
                    min="0"
                    max="24"
                    placeholder={`Org cap: ${otPolicy.max_daily_ot_hours ?? 6} hrs`}
                    value={otForm.ot_max_daily_hours}
                    onChange={e => setOtForm(p => ({ ...p, ot_max_daily_hours: e.target.value }))}
                    disabled={!isManagerOrAdmin}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                    {_t('Max Monthly OT Cap (hours)')}
                  </label>
                  <Input
                    type="number"
                    step="1"
                    min="0"
                    max="300"
                    placeholder={`Org cap: ${otPolicy.max_monthly_ot_hours ?? 40} hrs`}
                    value={otForm.ot_max_monthly_hours}
                    onChange={e => setOtForm(p => ({ ...p, ot_max_monthly_hours: e.target.value }))}
                    disabled={!isManagerOrAdmin}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                    {_t('Policy / Agreement Note')}
                  </label>
                  <Input
                    placeholder={_t('e.g. Approved 2.5x site engineer rate')}
                    value={otForm.notes}
                    onChange={e => setOtForm(p => ({ ...p, notes: e.target.value }))}
                    disabled={!isManagerOrAdmin}
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-neutral-100 dark:border-neutral-800">
                <div>
                  <div className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">{_t('Exempt from Auto-Detect OT')}</div>
                  <div className="text-[11px] text-neutral-500">{_t('Skip automatic OT calculation from biometric/GPS clock-outs for this employee')}</div>
                </div>
                <input
                  type="checkbox"
                  checked={moduleForm.auto_detect_ot_exempt}
                  onChange={e => setModuleForm(p => ({ ...p, auto_detect_ot_exempt: e.target.checked }))}
                  disabled={!isManagerOrAdmin}
                  className="h-4 w-4 accent-neutral-900"
                />
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 4: SHIFT ROSTER, GEOFENCE, WORK UPDATES & GPS */}
      {activeTab === 'operations' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Shift Roster Assignment */}
          <Card>
            <CardContent className="p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
                    <Calendar className="h-4 w-4 text-blue-500" /> {_t('Shift & Roster Schedule')}
                  </h3>
                  <p className="text-[11px] text-neutral-500 mt-0.5">
                    {_t('Today effective:')}{' '}
                    <span className="font-semibold text-neutral-800 dark:text-neutral-200">
                      {effectiveShift.shift_name || 'Default'} ({String(effectiveShift.shift_start || '09:30').slice(0, 5)} – {String(effectiveShift.shift_end || '18:30').slice(0, 5)})
                    </span>
                  </p>
                </div>
              </div>

              {isManagerOrAdmin && (
                <div className="p-3.5 rounded-xl bg-neutral-50 dark:bg-neutral-800/40 border border-neutral-200 dark:border-neutral-800 space-y-3">
                  <div className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">{_t('Assign New Shift Roster')}</div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="col-span-2">
                      <Select value={shiftAssignForm.shift_id} onChange={e => setShiftAssignForm(p => ({ ...p, shift_id: e.target.value }))}>
                        <option value="">{_t('Select Shift...')}</option>
                        {(refs.shifts || []).map(s => (
                          <option key={s.id} value={String(s.id)}>
                            {s.name} ({String(s.start_time).slice(0, 5)} - {String(s.end_time).slice(0, 5)})
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div>
                      <label className="block text-[10.5px] text-neutral-500 mb-1">{_t('Effective From')}</label>
                      <Input type="date" value={shiftAssignForm.effective_from} onChange={e => setShiftAssignForm(p => ({ ...p, effective_from: e.target.value }))} />
                    </div>
                    <div>
                      <label className="block text-[10.5px] text-neutral-500 mb-1">{_t('Effective To (Optional)')}</label>
                      <Input type="date" value={shiftAssignForm.effective_to} onChange={e => setShiftAssignForm(p => ({ ...p, effective_to: e.target.value }))} />
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Select
                      value={shiftAssignForm.day_of_week}
                      onChange={e => setShiftAssignForm(p => ({ ...p, day_of_week: e.target.value }))}
                      className="max-w-[140px]"
                    >
                      <option value="">{_t('All Weekdays')}</option>
                      {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => (
                        <option key={d} value={d}>{d} Only</option>
                      ))}
                    </Select>
                    <Button size="sm" type="button" onClick={handleAssignShift} disabled={saving} className="h-9 text-xs gap-1">
                      <Plus className="h-3.5 w-3.5" /> {_t('Assign Shift')}
                    </Button>
                  </div>
                </div>
              )}

              <div className="space-y-2 max-h-64 overflow-y-auto">
                {(bundle.rosters || []).length === 0 ? (
                  <p className="text-xs text-neutral-400 italic py-2">{_t('No custom shift rosters assigned. Using default shift timings.')}</p>
                ) : (
                  (bundle.rosters || []).map(r => (
                    <div key={r.id} className="flex items-center justify-between p-2.5 rounded-lg border border-neutral-200 dark:border-neutral-800 text-xs">
                      <div>
                        <div className="font-semibold text-neutral-900 dark:text-neutral-100">
                          {r.shift_name} <span className="text-neutral-500 font-normal">({String(r.start_time).slice(0, 5)} – {String(r.end_time).slice(0, 5)})</span>
                        </div>
                        <div className="text-[11px] text-neutral-500 mt-0.5">
                          From {r.effective_from} {r.effective_to ? `to ${r.effective_to}` : '(Ongoing)'} {r.day_of_week ? `· ${r.day_of_week}` : ''}
                        </div>
                      </div>
                      {isManagerOrAdmin && (
                        <Button variant="ghost" size="icon" onClick={() => handleDeleteRoster(r.id)} className="h-7 w-7 text-rose-500 hover:bg-rose-50">
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </CardContent>
          </Card>

          {/* Geofence, WFH, Work Updates & GPS */}
          <Card>
            <CardContent className="p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
                  <MapPin className="h-4 w-4 text-emerald-500" /> {_t('Attendance, Work Updates & GPS Tracking')}
                </h3>
                {isManagerOrAdmin && (
                  <Button size="sm" onClick={() => handleSave('operations')} disabled={saving} className="h-8 text-xs gap-1.5">
                    <Save className="h-3.5 w-3.5" /> {_t('Save Rules')}
                  </Button>
                )}
              </div>

              <div className="space-y-3 divide-y divide-neutral-100 dark:divide-neutral-800">
                <label className="flex items-center justify-between pt-1 cursor-pointer">
                  <div>
                    <div className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">{_t('Exempt from Office Geofence Radius')}</div>
                    <div className="text-[11px] text-neutral-500">{_t('Allow field/executive staff to clock-in from anywhere without distance block')}</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={moduleForm.geofence_exempt}
                    onChange={e => setModuleForm(p => ({ ...p, geofence_exempt: e.target.checked }))}
                    disabled={!isManagerOrAdmin}
                    className="h-4 w-4 accent-neutral-900"
                  />
                </label>

                <div className="pt-3">
                  <label className="block text-xs font-semibold text-neutral-900 dark:text-neutral-100 mb-1">{_t('Work From Home (WFH) Permission')}</label>
                  <Select
                    value={moduleForm.wfh_allowed_override}
                    onChange={e => setModuleForm(p => ({ ...p, wfh_allowed_override: e.target.value }))}
                    disabled={!isManagerOrAdmin}
                  >
                    <option value="inherit">{_t('Inherit Organization Setting')}</option>
                    <option value="allow">{_t('Always Allow WFH Check-in')}</option>
                    <option value="block">{_t('Block WFH (Office Attendance Only)')}</option>
                  </Select>
                </div>

                <div className="pt-3 space-y-2.5">
                  <label className="flex items-center justify-between cursor-pointer">
                    <div>
                      <div className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">{_t('Exempt from Mandatory Work Updates')}</div>
                      <div className="text-[11px] text-neutral-500">{_t('Employee will not receive hourly/periodic update reminders or blocking modals')}</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={moduleForm.work_updates_exempt}
                      onChange={e => setModuleForm(p => ({ ...p, work_updates_exempt: e.target.checked }))}
                      disabled={!isManagerOrAdmin}
                      className="h-4 w-4 accent-neutral-900"
                    />
                  </label>

                  {!moduleForm.work_updates_exempt && (
                    <div>
                      <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                        {_t('Custom Work Update Interval (Minutes — leave blank for tenant default)')}
                      </label>
                      <Input
                        type="number"
                        min="15"
                        max="720"
                        placeholder={_t('e.g. 120 for every 2 hours')}
                        value={moduleForm.work_update_interval_override}
                        onChange={e => setModuleForm(p => ({ ...p, work_update_interval_override: e.target.value }))}
                        disabled={!isManagerOrAdmin}
                      />
                    </div>
                  )}
                </div>

                <div className="pt-3 space-y-2.5">
                  <label className="flex items-center justify-between cursor-pointer">
                    <div>
                      <div className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">{_t('GPS Location Tracking Enabled')}</div>
                      <div className="text-[11px] text-neutral-500">
                        {emp.user_id
                          ? _t(`Tenant default interval: ${tenantTrack.tracking_interval_seconds || 300}s`)
                          : _t('Provision portal login first to attach GPS tracking')}
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={trackingForm.tracking_enabled}
                      onChange={e => setTrackingForm(p => ({ ...p, tracking_enabled: e.target.checked }))}
                      disabled={!isManagerOrAdmin || !emp.user_id}
                      className="h-4 w-4 accent-emerald-600"
                    />
                  </label>

                  {emp.user_id && (
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] text-neutral-500 mb-1">{_t('GPS Interval Override (sec)')}</label>
                        <Input
                          type="number"
                          min="10"
                          placeholder={`Default ${tenantTrack.tracking_interval_seconds || 300}s`}
                          value={trackingForm.tracking_interval_seconds}
                          onChange={e => setTrackingForm(p => ({ ...p, tracking_interval_seconds: e.target.value }))}
                          disabled={!isManagerOrAdmin}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-neutral-500 mb-1">{_t('Min Distance Filter (m)')}</label>
                        <Input
                          type="number"
                          min="0"
                          placeholder={`Default ${tenantTrack.min_distance_meters || 25}m`}
                          value={trackingForm.min_distance_meters}
                          onChange={e => setTrackingForm(p => ({ ...p, min_distance_meters: e.target.value }))}
                          disabled={!isManagerOrAdmin}
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 5: SALARY, PAYROLL HOLD, LEAVES & ASSETS */}
      {activeTab === 'payroll_leaves' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Salary Structure */}
            <Card>
              <CardContent className="p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
                      <Wallet className="h-4 w-4 text-emerald-500" /> {_t('Salary Structure & Payroll Hold')}
                    </h3>
                    <p className="text-[11px] text-neutral-500 mt-0.5">
                      {_t('Monthly Gross:')} ₹{grossSalary.toLocaleString('en-IN')} · {_t('Net Take-Home:')} ₹{netSalaryPreview.toLocaleString('en-IN')}
                    </p>
                  </div>
                  {isManagerOrAdmin && (
                    <Button size="sm" onClick={() => handleSave('payroll_leaves')} disabled={saving} className="h-8 text-xs gap-1.5">
                      <Save className="h-3.5 w-3.5" /> {_t('Save Compensation & Leaves')}
                    </Button>
                  )}
                </div>

                <label className="flex items-center justify-between p-3 rounded-xl bg-rose-50/70 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900/50 cursor-pointer">
                  <div className="flex items-center gap-2">
                    <Lock className="h-4 w-4 text-rose-500" />
                    <div>
                      <div className="text-xs font-bold text-rose-900 dark:text-rose-200">{_t('Hold Payroll Disbursal')}</div>
                      <div className="text-[10.5px] text-rose-700 dark:text-rose-400">{_t('Flag salary processing as On Hold during notice/audit')}</div>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={moduleForm.payroll_hold}
                    onChange={e => setModuleForm(p => ({ ...p, payroll_hold: e.target.checked }))}
                    disabled={!isManagerOrAdmin}
                    className="h-4 w-4 accent-rose-600"
                  />
                </label>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {[
                    { key: 'basic', label: 'Basic Pay' },
                    { key: 'hra', label: 'HRA' },
                    { key: 'da', label: 'DA' },
                    { key: 'special_allowance', label: 'Special Allow.' },
                    { key: 'pf_deduction', label: 'PF Ded.' },
                    { key: 'esi_deduction', label: 'ESI Ded.' },
                    { key: 'tax_deduction', label: 'TDS / Tax' },
                    { key: 'other_deductions', label: 'Other Ded.' },
                  ].map(item => (
                    <div key={item.key}>
                      <label className="block text-[10.5px] font-medium text-neutral-500 mb-1">{_t(item.label)}</label>
                      <Input
                        type="number"
                        min="0"
                        value={salaryForm[item.key]}
                        onChange={e => setSalaryForm(p => ({ ...p, [item.key]: parseFloat(e.target.value) || 0 }))}
                        disabled={!isManagerOrAdmin}
                      />
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <div>
                    <label className="block text-[10.5px] font-medium text-neutral-500 mb-1">{_t('Revision Effective Date')}</label>
                    <Input type="date" value={salaryForm.effective_date} onChange={e => setSalaryForm(p => ({ ...p, effective_date: e.target.value }))} disabled={!isManagerOrAdmin} />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-medium text-neutral-500 mb-1">{_t('Revision Reason / Note')}</label>
                    <Input placeholder={_t('Annual appraisal / adjustment')} value={salaryForm.reason} onChange={e => setSalaryForm(p => ({ ...p, reason: e.target.value }))} disabled={!isManagerOrAdmin} />
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Leave Balances & Assets */}
            <div className="space-y-4">
              <Card>
                <CardContent className="p-5 space-y-3">
                  <h3 className="text-sm font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
                    <Calendar className="h-4 w-4 text-purple-500" /> {_t('Leave Balances')} ({bundle.leave_year || new Date().getFullYear()})
                  </h3>
                  {leaveBalancesForm.length === 0 ? (
                    <p className="text-xs text-neutral-400">{_t('No leave types configured for this organization yet.')}</p>
                  ) : (
                    <div className="space-y-2">
                      {leaveBalancesForm.map((lb, idx) => {
                        const rem = Math.max(0, Number(lb.allocated || 0) - Number(lb.used || 0));
                        return (
                          <div key={lb.leave_type_id} className="grid grid-cols-12 items-center gap-2 p-2 rounded-lg border border-neutral-200 dark:border-neutral-800">
                            <div className="col-span-5 text-xs font-semibold text-neutral-800 dark:text-neutral-200 truncate">{lb.leave_type_name}</div>
                            <div className="col-span-3">
                              <label className="block text-[9.5px] text-neutral-400">Allocated</label>
                              <Input
                                type="number"
                                min="0"
                                step="0.5"
                                value={lb.allocated}
                                onChange={e => {
                                  const val = e.target.value;
                                  setLeaveBalancesForm(prev => prev.map((row, i) => i === idx ? { ...row, allocated: val } : row));
                                }}
                                disabled={!isManagerOrAdmin}
                                className="h-7 text-xs"
                              />
                            </div>
                            <div className="col-span-2">
                              <label className="block text-[9.5px] text-neutral-400">Used</label>
                              <Input
                                type="number"
                                min="0"
                                step="0.5"
                                value={lb.used}
                                onChange={e => {
                                  const val = e.target.value;
                                  setLeaveBalancesForm(prev => prev.map((row, i) => i === idx ? { ...row, used: val } : row));
                                }}
                                disabled={!isManagerOrAdmin}
                                className="h-7 text-xs"
                              />
                            </div>
                            <div className="col-span-2 text-right">
                              <div className="text-[9.5px] text-neutral-400">Left</div>
                              <div className="text-xs font-bold text-emerald-600">{rem}</div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardContent className="p-5 space-y-2.5">
                  <h3 className="text-sm font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
                    <Laptop className="h-4 w-4 text-neutral-400" /> {_t('Assigned IT Assets')}
                  </h3>
                  {(bundle.assigned_assets || []).length === 0 ? (
                    <p className="text-xs text-neutral-400">{_t('No active assets assigned to this employee.')}</p>
                  ) : (
                    <div className="space-y-1.5">
                      {(bundle.assigned_assets || []).map(a => (
                        <div key={a.assignment_id} className="flex items-center justify-between text-xs p-2 rounded-lg bg-neutral-50 dark:bg-neutral-800/50">
                          <div>
                            <span className="font-semibold">{a.asset_name}</span>{' '}
                            <span className="text-neutral-500">({a.asset_code})</span>
                          </div>
                          <span className="text-[11px] text-neutral-500">{a.assigned_date}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      )}

      {/* DELETE / TERMINATE CONFIRMATION MODAL */}
      <Dialog open={showDeleteModal} onClose={() => setShowDeleteModal(false)} maxWidth="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-rose-600">
            <UserX className="h-5 w-5" /> {_t('Terminate or Delete Employee')}
          </DialogTitle>
          <DialogDescription>
            {_t('Choose whether to offboard/terminate (preserves payroll & attendance audit logs) or permanently delete this employee record.')}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2">
          <button
            type="button"
            onClick={() => setDeleteMode('soft')}
            className={`w-full text-left p-3 rounded-xl border transition-all ${
              deleteMode === 'soft'
                ? 'border-amber-500 bg-amber-50/70 dark:bg-amber-950/30'
                : 'border-neutral-200 dark:border-neutral-800'
            }`}
          >
            <div className="text-xs font-bold text-neutral-900 dark:text-neutral-100">{_t('Soft Terminate (Recommended)')}</div>
            <div className="text-[11px] text-neutral-500 mt-0.5">
              {_t('Marks status as Terminated and disables login, while keeping historical payslips, attendance, and claims intact.')}
            </div>
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={() => setDeleteMode('permanent')}
              className={`w-full text-left p-3 rounded-xl border transition-all ${
                deleteMode === 'permanent'
                  ? 'border-rose-600 bg-rose-50/80 dark:bg-rose-950/40'
                  : 'border-neutral-200 dark:border-neutral-800'
              }`}
            >
              <div className="text-xs font-bold text-rose-700 dark:text-rose-400">{_t('Permanent Hard Delete')}</div>
              <div className="text-[11px] text-neutral-500 mt-0.5">
                {_t('Irreversibly removes employee profile, rosters, leave balances, salary structure, attendance & OT history.')}
              </div>
            </button>
          )}

          {deleteMode === 'permanent' && isAdmin && (
            <div className="space-y-2.5 p-3 rounded-xl bg-rose-50/50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900">
              {emp.has_login && (
                <label className="flex items-center gap-2 text-xs text-neutral-700 dark:text-neutral-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={deleteUserToo}
                    onChange={e => setDeleteUserToo(e.target.checked)}
                    className="h-3.5 w-3.5 accent-rose-600"
                  />
                  {_t('Also permanently delete linked portal user account')}
                </label>
              )}
              <div>
                <label className="block text-[11px] font-semibold text-rose-700 dark:text-rose-300 mb-1">
                  {_t('Type employee code')} <span className="font-mono">{emp.emp_code}</span> {_t('to confirm')}
                </label>
                <Input
                  value={confirmCodeInput}
                  onChange={e => setConfirmCodeInput(e.target.value)}
                  placeholder={emp.emp_code}
                />
              </div>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={() => setShowDeleteModal(false)}>
            {_t('Cancel')}
          </Button>
          <Button
            size="sm"
            disabled={deleting}
            onClick={handleDeleteEmployee}
            className="bg-rose-600 hover:bg-rose-700 text-white font-semibold"
          >
            {deleting ? _t('Processing...') : deleteMode === 'permanent' ? _t('Permanently Delete') : _t('Confirm Terminate')}
          </Button>
        </DialogFooter>
      </Dialog>
    </div>
  );
}
