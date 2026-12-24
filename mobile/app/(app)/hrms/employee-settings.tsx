import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Switch,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowLeft,
  Save,
  Trash2,
  User,
  Shield,
  Clock,
  Navigation,
  Wallet,
  Calendar,
  Plus,
  CheckCircle2,
  AlertTriangle,
  ChevronDown,
  Lock,
  X,
} from 'lucide-react-native';
import { apiFetch } from '../../../src/api/client';
import { useAuth } from '../../../src/context/AuthContext';
import { useTheme } from '../../../src/context/ThemeContext';
import { Card, Badge, Button, FieldInput, KeyboardModal } from '../../../src/components/ui/Primitives';
import { DatePickerField } from '../../../src/components/ui/DateTimePickerField';
import { EMPLOYMENT_TYPES, getStatusTone } from '../../../src/constants/hrms';
import { confirmAction, notify } from '../../../src/utils/feedback';
import { useI18n } from '../../../src/i18n/I18nContext';

type SectionTab = 'profile' | 'access' | 'overtime' | 'operations' | 'payroll';

const TABS: { id: SectionTab; label: string; icon: any }[] = [
  { id: 'profile', label: 'Profile', icon: User },
  { id: 'access', label: 'Access', icon: Shield },
  { id: 'overtime', label: 'Overtime', icon: Clock },
  { id: 'operations', label: 'Ops & GPS', icon: Navigation },
  { id: 'payroll', label: 'Pay & Leaves', icon: Wallet },
];

const APP_CHOICES = [
  { id: 'hrms', label: 'HRMS' },
  { id: 'crm', label: 'CRM' },
  { id: 'inventory', label: 'Inventory' },
  { id: 'accounting', label: 'Accounting' },
  { id: 'servicedesk', label: 'Service Desk' },
];

const ROLE_CHOICES = ['Employee', 'Sales Associate', 'Manager', 'Admin'];
const OT_PRESETS = ['1.0', '1.25', '1.5', '2.0', '2.5', '3.0'];

export default function EmployeeSettingsScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const empId = Array.isArray(id) ? id[0] : id;
  const router = useRouter();
  const { t: _t } = useI18n();
  const { colors } = useTheme();
  const { user } = useAuth();

  const activeRole = String(user?.role || '').trim();
  const isManagerOrAdmin = ['admin', 'manager', 'superadmin'].includes(activeRole.toLowerCase());
  const isAdmin = ['admin', 'superadmin'].includes(activeRole.toLowerCase());
  const currency = user?.currency_symbol || '₹';

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<SectionTab>('profile');
  const [bundle, setBundle] = useState<any>(null);

  const [profileForm, setProfileForm] = useState<any>({});
  const [bankForm, setBankForm] = useState({ bank_name: '', account_number: '', ifsc_code: '', pan_number: '' });
  const [accessForm, setAccessForm] = useState({
    create_login: false,
    user_role: 'Employee',
    assigned_apps: ['hrms'] as string[],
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
  });
  const [salaryForm, setSalaryForm] = useState({
    basic: '0',
    hra: '0',
    da: '0',
    special_allowance: '0',
    pf_deduction: '0',
    esi_deduction: '0',
    tax_deduction: '0',
    other_deductions: '0',
    effective_date: new Date().toISOString().split('T')[0],
    reason: '',
  });
  const [leaveBalancesForm, setLeaveBalancesForm] = useState<any[]>([]);

  const [pickerState, setPickerState] = useState<{
    title: string;
    options: { label: string; value: string }[];
    value: string;
    onPick: (val: string) => void;
  } | null>(null);

  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteMode, setDeleteMode] = useState<'soft' | 'permanent'>('soft');
  const [deleteUserToo, setDeleteUserToo] = useState(false);
  const [confirmCode, setConfirmCode] = useState('');
  const [deleting, setDeleting] = useState(false);

  const hydrate = useCallback((data: any) => {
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

    setAccessForm({
      create_login: Boolean(emp.has_login),
      user_role: emp.user_role || 'Employee',
      assigned_apps: Array.isArray(emp.user_apps) && emp.user_apps.length > 0 ? emp.user_apps : ['hrms'],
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
      basic: String(ss.basic || 0),
      hra: String(ss.hra || 0),
      da: String(ss.da || 0),
      special_allowance: String(ss.special_allowance || 0),
      pf_deduction: String(ss.pf_deduction || 0),
      esi_deduction: String(ss.esi_deduction || 0),
      tax_deduction: String(ss.tax_deduction || 0),
      other_deductions: String(ss.other_deductions || 0),
      effective_date: new Date().toISOString().split('T')[0],
      reason: '',
    });

    setLeaveBalancesForm(
      (data.leave_balances || []).map((lb: any) => ({
        leave_type_id: lb.leave_type_id,
        leave_type_name: lb.leave_type_name,
        allocated: String(lb.allocated ?? 0),
        used: String(lb.used ?? 0),
      }))
    );
  }, []);

  const loadSettings = useCallback(async () => {
    if (!empId) return;
    setLoading(true);
    try {
      const res = await apiFetch(`/hrms/employee-settings?employee_id=${encodeURIComponent(empId)}`);
      if (res?.success && res.data) {
        hydrate(res.data);
      } else {
        notify(_t('Error'), res?.error || 'Could not load employee settings');
      }
    } finally {
      setLoading(false);
    }
  }, [empId, hydrate, _t]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const handleSave = async () => {
    if (!empId || !isManagerOrAdmin) return;
    setSaving(true);
    try {
      const payload = {
        employee_id: Number(empId),
        profile: { ...profileForm, bank_details: bankForm },
        access: accessForm,
        overtime: otForm,
        module_policies: moduleForm,
        tracking: trackingForm,
        salary: {
          basic: parseFloat(salaryForm.basic) || 0,
          hra: parseFloat(salaryForm.hra) || 0,
          da: parseFloat(salaryForm.da) || 0,
          special_allowance: parseFloat(salaryForm.special_allowance) || 0,
          pf_deduction: parseFloat(salaryForm.pf_deduction) || 0,
          esi_deduction: parseFloat(salaryForm.esi_deduction) || 0,
          tax_deduction: parseFloat(salaryForm.tax_deduction) || 0,
          other_deductions: parseFloat(salaryForm.other_deductions) || 0,
          effective_date: salaryForm.effective_date,
          reason: salaryForm.reason,
        },
        leave_year: bundle?.leave_year || new Date().getFullYear(),
        leave_balances: leaveBalancesForm.map(lb => ({
          leave_type_id: lb.leave_type_id,
          allocated: parseFloat(lb.allocated) || 0,
          used: parseFloat(lb.used) || 0,
        })),
      };

      const res = await apiFetch('/hrms/employee-settings', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      if (res?.success && res.data) {
        hydrate(res.data);
        notify(_t('Saved'), _t('Employee settings updated across all modules.'));
      } else {
        notify(_t('Error'), res?.error || 'Failed to save changes');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleAssignShift = async () => {
    if (!shiftAssignForm.shift_id) {
      notify(_t('Select Shift'), _t('Please choose a shift first.'));
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch('/hrms/employee-settings', {
        method: 'POST',
        body: JSON.stringify({ employee_id: Number(empId), shift_assignment: shiftAssignForm }),
      });
      if (res?.success && res.data) {
        hydrate(res.data);
        setShiftAssignForm(p => ({ ...p, shift_id: '' }));
        notify(_t('Assigned'), _t('Shift roster assigned.'));
      } else {
        notify(_t('Error'), res?.error || 'Failed to assign shift');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRoster = async (rosterId: number) => {
    const ok = await confirmAction(_t('Remove Shift'), _t('Remove this shift roster assignment?'), 'Remove', true);
    if (!ok) return;
    const res = await apiFetch('/hrms/employee-settings?action=delete_roster', {
      method: 'POST',
      body: JSON.stringify({ employee_id: Number(empId), delete_roster_id: rosterId }),
    });
    if (res?.success && res.data) {
      hydrate(res.data);
      notify(_t('Removed'), _t('Roster entry removed.'));
    }
  };

  const handleDeleteEmployee = async () => {
    const empCode = String(bundle?.employee?.emp_code || '');
    if (deleteMode === 'permanent' && confirmCode.trim().toUpperCase() !== empCode.trim().toUpperCase()) {
      notify(_t('Mismatch'), `Type ${empCode} to confirm permanent delete.`);
      return;
    }
    setDeleting(true);
    try {
      const res = await apiFetch(
        `/hrms/employee-settings?employee_id=${encodeURIComponent(String(empId))}&mode=${deleteMode}&delete_user=${deleteUserToo ? '1' : '0'}`,
        { method: 'DELETE' }
      );
      if (res?.success) {
        setDeleteModalOpen(false);
        notify(_t('Done'), res.message || _t('Employee deleted.'));
        router.back();
      } else {
        notify(_t('Error'), res?.error || 'Failed to delete employee.');
      }
    } finally {
      setDeleting(false);
    }
  };

  const SelectTrigger = ({
    label,
    display,
    onPress,
    disabled,
  }: {
    label: string;
    display: string;
    onPress: () => void;
    disabled?: boolean;
  }) => (
    <View style={{ gap: 6 }}>
      <Text style={{ fontSize: 12, fontWeight: '600', color: colors.textMuted }}>{_t(label)}</Text>
      <TouchableOpacity
        disabled={disabled}
        onPress={onPress}
        activeOpacity={0.75}
        style={{
          height: 44,
          borderRadius: 12,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.card,
          paddingHorizontal: 12,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          opacity: disabled ? 0.55 : 1,
        }}
      >
        <Text style={{ fontSize: 13.5, color: colors.text, flex: 1 }} numberOfLines={1}>
          {display}
        </Text>
        <ChevronDown size={16} color={colors.textMuted} />
      </TouchableOpacity>
    </View>
  );

  if (loading && !bundle) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  const emp = bundle?.employee;
  if (!emp) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, padding: 24, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
        <AlertTriangle size={34} color={colors.warning} />
        <Text style={{ fontSize: 16, fontWeight: '700', color: colors.text }}>{_t('Employee Not Found')}</Text>
        <Button title={_t('Go Back')} onPress={() => router.back()} />
      </View>
    );
  }

  const refs = bundle.references || {};
  const otElig = bundle.overtime_eligibility || {};
  const otPolicy = bundle.overtime_policy || {};
  const effectiveShift = bundle.effective_shift || {};
  const isSelf = Number(emp.user_id || 0) === Number(user?.id || 0);

  const gross = (parseFloat(salaryForm.basic) || 0) + (parseFloat(salaryForm.hra) || 0) + (parseFloat(salaryForm.da) || 0) + (parseFloat(salaryForm.special_allowance) || 0);
  const deds = (parseFloat(salaryForm.pf_deduction) || 0) + (parseFloat(salaryForm.esi_deduction) || 0) + (parseFloat(salaryForm.tax_deduction) || 0) + (parseFloat(salaryForm.other_deductions) || 0);
  const netPay = Math.max(0, gross - deds);

  const deptLabel = (refs.departments || []).find((d: any) => String(d.id) === String(profileForm.department_id))?.name || _t('Unassigned');
  const desigLabel = (refs.designations || []).find((d: any) => String(d.id) === String(profileForm.designation_id))?.name || _t('Unassigned');
  const officeLabel = (refs.offices || []).find((o: any) => String(o.id) === String(profileForm.office_id))?.name || _t('No Office Assigned');
  const mgrObj = (refs.managers || []).find((m: any) => String(m.id) === String(profileForm.reporting_manager_id));
  const mgrLabel = mgrObj ? `${mgrObj.first_name} ${mgrObj.last_name}` : _t('None');

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {/* Header */}
      <View
        style={{
          paddingHorizontal: 14,
          paddingVertical: 12,
          borderBottomWidth: 1,
          borderBottomColor: colors.border,
          backgroundColor: colors.card,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
          <TouchableOpacity
            onPress={() => router.back()}
            style={{
              width: 36,
              height: 36,
              borderRadius: 10,
              backgroundColor: colors.cardMuted,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <ArrowLeft size={18} color={colors.text} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text }} numberOfLines={1}>
              {emp.first_name} {emp.last_name}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
              <Text style={{ fontSize: 11, color: colors.textMuted, fontWeight: '600' }}>{emp.emp_code}</Text>
              <Badge label={emp.status || 'Active'} tone={getStatusTone(emp.status || 'Active')} />
              {otElig.effective_standard_multiplier ? (
                <Badge label={`${Number(otElig.effective_standard_multiplier)}x OT`} tone="warning" />
              ) : null}
            </View>
          </View>
        </View>

        {isManagerOrAdmin && !isSelf ? (
          <TouchableOpacity
            onPress={() => {
              setDeleteMode('soft');
              setDeleteUserToo(false);
              setConfirmCode('');
              setDeleteModalOpen(true);
            }}
            style={{
              width: 36,
              height: 36,
              borderRadius: 10,
              borderWidth: 1,
              borderColor: `${colors.danger}40`,
              backgroundColor: `${colors.danger}12`,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Trash2 size={16} color={colors.danger} />
          </TouchableOpacity>
        ) : null}
      </View>

      {/* Tabs */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ maxHeight: 50, borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.card }}
        contentContainerStyle={{ paddingHorizontal: 12, gap: 6, alignItems: 'center' }}
      >
        {TABS.map(tItem => {
          const Icon = tItem.icon;
          const active = tab === tItem.id;
          return (
            <TouchableOpacity
              key={tItem.id}
              onPress={() => setTab(tItem.id)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                paddingHorizontal: 12,
                paddingVertical: 7,
                borderRadius: 999,
                backgroundColor: active ? colors.accent : colors.cardMuted,
              }}
            >
              <Icon size={13} color={active ? '#FFFFFF' : colors.textMuted} />
              <Text style={{ fontSize: 12, fontWeight: '700', color: active ? '#FFFFFF' : colors.textMuted }}>
                {_t(tItem.label)}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      <ScrollView
        refreshControl={<RefreshControl refreshing={loading} onRefresh={loadSettings} tintColor={colors.accent} />}
        contentContainerStyle={{ padding: 14, gap: 12, paddingBottom: 100 }}
      >
        {/* PROFILE TAB */}
        {tab === 'profile' ? (
          <>
            <Card style={{ gap: 12 }}>
              <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.text }}>{_t('Personal & Work Profile')}</Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <FieldInput label="First Name" value={profileForm.first_name} onChangeText={v => setProfileForm((p: any) => ({ ...p, first_name: v }))} editable={isManagerOrAdmin} />
                </View>
                <View style={{ flex: 1 }}>
                  <FieldInput label="Last Name" value={profileForm.last_name} onChangeText={v => setProfileForm((p: any) => ({ ...p, last_name: v }))} editable={isManagerOrAdmin} />
                </View>
              </View>
              <FieldInput label="Work Email" keyboardType="email-address" value={profileForm.email} onChangeText={v => setProfileForm((p: any) => ({ ...p, email: v }))} editable={isManagerOrAdmin} />
              <FieldInput label="Phone Number" keyboardType="phone-pad" value={profileForm.phone} onChangeText={v => setProfileForm((p: any) => ({ ...p, phone: v }))} editable={isManagerOrAdmin} />
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <DatePickerField
                    label="Date of Birth"
                    value={profileForm.dob}
                    disabled={!isManagerOrAdmin}
                    onChange={v => setProfileForm((p: any) => ({ ...p, dob: v }))}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <DatePickerField
                    label="Joining Date"
                    value={profileForm.date_of_joining}
                    disabled={!isManagerOrAdmin}
                    onChange={v => setProfileForm((p: any) => ({ ...p, date_of_joining: v }))}
                  />
                </View>
              </View>

              <SelectTrigger
                label="Department"
                display={deptLabel}
                disabled={!isManagerOrAdmin}
                onPress={() =>
                  setPickerState({
                    title: 'Select Department',
                    value: String(profileForm.department_id || ''),
                    options: [{ label: 'Unassigned', value: '' }, ...(refs.departments || []).map((d: any) => ({ label: d.name, value: String(d.id) }))],
                    onPick: v => setProfileForm((p: any) => ({ ...p, department_id: v })),
                  })
                }
              />
              <SelectTrigger
                label="Designation"
                display={desigLabel}
                disabled={!isManagerOrAdmin}
                onPress={() =>
                  setPickerState({
                    title: 'Select Designation',
                    value: String(profileForm.designation_id || ''),
                    options: [{ label: 'Unassigned', value: '' }, ...(refs.designations || []).map((d: any) => ({ label: d.name, value: String(d.id) }))],
                    onPick: v => setProfileForm((p: any) => ({ ...p, designation_id: v })),
                  })
                }
              />
              <SelectTrigger
                label="Assigned Office"
                display={officeLabel}
                disabled={!isManagerOrAdmin}
                onPress={() =>
                  setPickerState({
                    title: 'Select Office',
                    value: String(profileForm.office_id || ''),
                    options: [{ label: 'No Office', value: '' }, ...(refs.offices || []).map((o: any) => ({ label: o.name, value: String(o.id) }))],
                    onPick: v => setProfileForm((p: any) => ({ ...p, office_id: v })),
                  })
                }
              />
              <SelectTrigger
                label="Reporting Manager"
                display={mgrLabel}
                disabled={!isManagerOrAdmin}
                onPress={() =>
                  setPickerState({
                    title: 'Select Reporting Manager',
                    value: String(profileForm.reporting_manager_id || ''),
                    options: [{ label: 'None', value: '' }, ...(refs.managers || []).map((m: any) => ({ label: `${m.first_name} ${m.last_name} (${m.emp_code})`, value: String(m.id) }))],
                    onPick: v => setProfileForm((p: any) => ({ ...p, reporting_manager_id: v })),
                  })
                }
              />

              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <SelectTrigger
                    label="Employment Type"
                    display={profileForm.employment_type || 'Full-time'}
                    disabled={!isManagerOrAdmin}
                    onPress={() =>
                      setPickerState({
                        title: 'Employment Type',
                        value: profileForm.employment_type || 'Full-time',
                        options: [...EMPLOYMENT_TYPES, 'Vendor'].map(t => ({ label: t, value: t })),
                        onPick: v => setProfileForm((p: any) => ({ ...p, employment_type: v })),
                      })
                    }
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <SelectTrigger
                    label="Status"
                    display={profileForm.status || 'Active'}
                    disabled={!isManagerOrAdmin}
                    onPress={() =>
                      setPickerState({
                        title: 'Employment Status',
                        value: profileForm.status || 'Active',
                        options: ['Active', 'On Probation', 'Resigned', 'Terminated'].map(s => ({ label: s, value: s })),
                        onPick: v => setProfileForm((p: any) => ({ ...p, status: v })),
                      })
                    }
                  />
                </View>
              </View>

              <FieldInput label="Address" multiline value={profileForm.address} onChangeText={v => setProfileForm((p: any) => ({ ...p, address: v }))} editable={isManagerOrAdmin} />
            </Card>

            <Card style={{ gap: 10 }}>
              <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.text }}>{_t('Bank & PAN Details')}</Text>
              <FieldInput label="Bank Name" value={bankForm.bank_name} onChangeText={v => setBankForm(p => ({ ...p, bank_name: v }))} editable={isManagerOrAdmin} />
              <FieldInput label="Account Number" value={bankForm.account_number} onChangeText={v => setBankForm(p => ({ ...p, account_number: v }))} editable={isManagerOrAdmin} />
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <FieldInput label="IFSC Code" value={bankForm.ifsc_code} onChangeText={v => setBankForm(p => ({ ...p, ifsc_code: v }))} editable={isManagerOrAdmin} />
                </View>
                <View style={{ flex: 1 }}>
                  <FieldInput label="PAN Number" value={bankForm.pan_number} onChangeText={v => setBankForm(p => ({ ...p, pan_number: v }))} editable={isManagerOrAdmin} />
                </View>
              </View>
            </Card>
          </>
        ) : null}

        {/* ACCESS TAB */}
        {tab === 'access' ? (
          <Card style={{ gap: 12 }}>
            <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.text }}>{_t('Portal Login, Role & App Permissions')}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{_t('Enable System Login')}</Text>
                <Text style={{ fontSize: 11.5, color: colors.textMuted }}>{_t('Allow signing into Web & Mobile apps')}</Text>
              </View>
              <Switch
                value={accessForm.create_login}
                disabled={!isManagerOrAdmin}
                onValueChange={v => setAccessForm(p => ({ ...p, create_login: v }))}
              />
            </View>

            {accessForm.create_login ? (
              <>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.border }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{_t('Account Active')}</Text>
                    <Text style={{ fontSize: 11.5, color: colors.textMuted }}>{_t('Disable to suspend sign-in')}</Text>
                  </View>
                  <Switch
                    value={accessForm.user_is_active}
                    disabled={!isManagerOrAdmin || isSelf}
                    onValueChange={v => setAccessForm(p => ({ ...p, user_is_active: v }))}
                  />
                </View>

                <SelectTrigger
                  label="ERP Role"
                  display={accessForm.user_role}
                  disabled={!isManagerOrAdmin || isSelf}
                  onPress={() =>
                    setPickerState({
                      title: 'Select ERP Role',
                      value: accessForm.user_role,
                      options: ROLE_CHOICES.map(r => ({ label: r, value: r })),
                      onPick: v => setAccessForm(p => ({ ...p, user_role: v })),
                    })
                  }
                />

                <FieldInput
                  label={emp.has_login ? 'Reset Password (optional)' : 'Initial Password'}
                  secureTextEntry
                  placeholder="Min 6 chars"
                  value={accessForm.user_password}
                  onChangeText={v => setAccessForm(p => ({ ...p, user_password: v }))}
                  editable={isManagerOrAdmin}
                />

                <View style={{ gap: 8, paddingTop: 4 }}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textMuted }}>{_t('Assigned Modules')}</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {APP_CHOICES.map(app => {
                      const active = accessForm.assigned_apps.includes(app.id);
                      return (
                        <TouchableOpacity
                          key={app.id}
                          disabled={!isManagerOrAdmin}
                          onPress={() =>
                            setAccessForm(p => ({
                              ...p,
                              assigned_apps: active
                                ? p.assigned_apps.filter(a => a !== app.id)
                                : [...p.assigned_apps, app.id],
                            }))
                          }
                          style={{
                            paddingHorizontal: 12,
                            paddingVertical: 8,
                            borderRadius: 10,
                            borderWidth: 1,
                            borderColor: active ? colors.accent : colors.border,
                            backgroundColor: active ? colors.accent : colors.cardMuted,
                          }}
                        >
                          <Text style={{ fontSize: 12.5, fontWeight: '700', color: active ? '#FFFFFF' : colors.text }}>
                            {app.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              </>
            ) : null}
          </Card>
        ) : null}

        {/* OVERTIME TAB */}
        {tab === 'overtime' ? (
          <>
            <Card
              style={{
                borderColor: otElig.eligible ? `${colors.success}60` : `${colors.danger}60`,
                backgroundColor: otElig.eligible ? `${colors.success}10` : `${colors.danger}10`,
                gap: 6,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                {otElig.eligible ? <CheckCircle2 size={18} color={colors.success} /> : <AlertTriangle size={18} color={colors.danger} />}
                <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.text }}>
                  {otElig.eligible ? _t('Eligible for Overtime Today') : _t('Ineligible for Overtime Today')}
                </Text>
              </View>
              <Text style={{ fontSize: 12, color: colors.textMuted }}>{otElig.reason}</Text>
              <Text style={{ fontSize: 12, fontWeight: '700', color: colors.accent }}>
                Weekday: {otForm.ot_standard_multiplier || otPolicy.ot_standard_multiplier || 1.5}x · Weekend:{' '}
                {otForm.ot_weekend_holiday_multiplier || otPolicy.ot_weekend_holiday_multiplier || 2.0}x
              </Text>
            </Card>

            <Card style={{ gap: 12 }}>
              <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.text }}>{_t('Subjective OT Multiplier & Overrides')}</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {[
                  { val: 'inherit', label: 'Org Policy' },
                  { val: 'allow', label: 'Force Allow' },
                  { val: 'block', label: 'Block OT' },
                ].map(opt => {
                  const active = otForm.ot_eligible_override === opt.val;
                  return (
                    <TouchableOpacity
                      key={opt.val}
                      disabled={!isManagerOrAdmin}
                      onPress={() => setOtForm(p => ({ ...p, ot_eligible_override: opt.val }))}
                      style={{
                        flex: 1,
                        paddingVertical: 10,
                        borderRadius: 10,
                        borderWidth: 1,
                        borderColor: active ? colors.accent : colors.border,
                        backgroundColor: active ? colors.accent : colors.cardMuted,
                        alignItems: 'center',
                      }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '700', color: active ? '#FFFFFF' : colors.text }}>
                        {_t(opt.label)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <FieldInput
                label={`Weekday OT Multiplier (Default ${otPolicy.ot_standard_multiplier ?? 1.5}x)`}
                keyboardType="decimal-pad"
                placeholder="e.g. 2.5 or 1.0"
                value={otForm.ot_standard_multiplier}
                onChangeText={v => setOtForm(p => ({ ...p, ot_standard_multiplier: v }))}
                editable={isManagerOrAdmin}
              />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {OT_PRESETS.map(m => (
                  <TouchableOpacity
                    key={m}
                    disabled={!isManagerOrAdmin}
                    onPress={() => setOtForm(p => ({ ...p, ot_standard_multiplier: m }))}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 5,
                      borderRadius: 8,
                      borderWidth: 1,
                      borderColor: otForm.ot_standard_multiplier === m ? colors.accent : colors.border,
                      backgroundColor: otForm.ot_standard_multiplier === m ? `${colors.accent}20` : colors.cardMuted,
                    }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>{m}x</Text>
                  </TouchableOpacity>
                ))}
                <TouchableOpacity
                  disabled={!isManagerOrAdmin}
                  onPress={() => setOtForm(p => ({ ...p, ot_standard_multiplier: '' }))}
                  style={{ paddingHorizontal: 10, paddingVertical: 5 }}
                >
                  <Text style={{ fontSize: 12, color: colors.textMuted }}>{_t('Reset')}</Text>
                </TouchableOpacity>
              </View>

              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <FieldInput
                    label="Weekend Multiplier"
                    keyboardType="decimal-pad"
                    placeholder={String(otPolicy.ot_weekend_holiday_multiplier ?? 2.0)}
                    value={otForm.ot_weekend_holiday_multiplier}
                    onChangeText={v => setOtForm(p => ({ ...p, ot_weekend_holiday_multiplier: v }))}
                    editable={isManagerOrAdmin}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <FieldInput
                    label={`Fixed Rate (${currency}/hr)`}
                    keyboardType="decimal-pad"
                    placeholder="Auto"
                    value={otForm.ot_hourly_rate_override}
                    onChangeText={v => setOtForm(p => ({ ...p, ot_hourly_rate_override: v }))}
                    editable={isManagerOrAdmin}
                  />
                </View>
              </View>

              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <FieldInput
                    label="Max Daily OT (hrs)"
                    keyboardType="decimal-pad"
                    placeholder={String(otPolicy.max_daily_ot_hours ?? 6)}
                    value={otForm.ot_max_daily_hours}
                    onChangeText={v => setOtForm(p => ({ ...p, ot_max_daily_hours: v }))}
                    editable={isManagerOrAdmin}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <FieldInput
                    label="Max Monthly OT (hrs)"
                    keyboardType="decimal-pad"
                    placeholder={String(otPolicy.max_monthly_ot_hours ?? 40)}
                    value={otForm.ot_max_monthly_hours}
                    onChangeText={v => setOtForm(p => ({ ...p, ot_max_monthly_hours: v }))}
                    editable={isManagerOrAdmin}
                  />
                </View>
              </View>

              <FieldInput label="OT Policy Note" value={otForm.notes} onChangeText={v => setOtForm(p => ({ ...p, notes: v }))} editable={isManagerOrAdmin} />

              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 6 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.text }}>{_t('Exempt from Auto-Detect OT')}</Text>
                  <Text style={{ fontSize: 11, color: colors.textMuted }}>{_t('Skip automatic overtime creation on late clock-out')}</Text>
                </View>
                <Switch
                  value={moduleForm.auto_detect_ot_exempt}
                  disabled={!isManagerOrAdmin}
                  onValueChange={v => setModuleForm(p => ({ ...p, auto_detect_ot_exempt: v }))}
                />
              </View>
            </Card>
          </>
        ) : null}

        {/* OPERATIONS TAB */}
        {tab === 'operations' ? (
          <>
            <Card style={{ gap: 10 }}>
              <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.text }}>{_t('Shift Roster')}</Text>
              <Text style={{ fontSize: 12, color: colors.textMuted }}>
                Active today: {effectiveShift.shift_name || 'Default'} ({String(effectiveShift.shift_start || '09:30').slice(0, 5)} – {String(effectiveShift.shift_end || '18:30').slice(0, 5)})
              </Text>

              {isManagerOrAdmin ? (
                <View style={{ gap: 10, padding: 10, borderRadius: 12, backgroundColor: colors.cardMuted }}>
                  <SelectTrigger
                    label="Assign Shift"
                    display={(refs.shifts || []).find((s: any) => String(s.id) === String(shiftAssignForm.shift_id))?.name || _t('Choose shift...')}
                    onPress={() =>
                      setPickerState({
                        title: 'Select Shift',
                        value: shiftAssignForm.shift_id,
                        options: (refs.shifts || []).map((s: any) => ({
                          label: `${s.name} (${String(s.start_time).slice(0, 5)} - ${String(s.end_time).slice(0, 5)})`,
                          value: String(s.id),
                        })),
                        onPick: v => setShiftAssignForm(p => ({ ...p, shift_id: v })),
                      })
                    }
                  />
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <View style={{ flex: 1 }}>
                      <DatePickerField label="From" value={shiftAssignForm.effective_from} onChange={v => setShiftAssignForm(p => ({ ...p, effective_from: v }))} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <DatePickerField label="To (Optional)" value={shiftAssignForm.effective_to} clearable onChange={v => setShiftAssignForm(p => ({ ...p, effective_to: v }))} />
                    </View>
                  </View>
                  <Button title={_t('Assign Shift')} style={{ height: 38 }} icon={<Plus size={14} color="#fff" />} onPress={handleAssignShift} />
                </View>
              ) : null}

              {(bundle.rosters || []).map((r: any) => (
                <View key={r.id} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.border }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{r.shift_name}</Text>
                    <Text style={{ fontSize: 11.5, color: colors.textMuted }}>
                      {r.effective_from} → {r.effective_to || 'Ongoing'}
                    </Text>
                  </View>
                  {isManagerOrAdmin ? (
                    <TouchableOpacity onPress={() => handleDeleteRoster(r.id)} style={{ padding: 6 }}>
                      <Trash2 size={15} color={colors.danger} />
                    </TouchableOpacity>
                  ) : null}
                </View>
              ))}
            </Card>

            <Card style={{ gap: 12 }}>
              <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.text }}>{_t('Geofence, WFH, Work Updates & GPS')}</Text>

              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.text }}>{_t('Exempt from Office Geofence')}</Text>
                  <Text style={{ fontSize: 11, color: colors.textMuted }}>{_t('Allow punch-in anywhere without distance check')}</Text>
                </View>
                <Switch value={moduleForm.geofence_exempt} disabled={!isManagerOrAdmin} onValueChange={v => setModuleForm(p => ({ ...p, geofence_exempt: v }))} />
              </View>

              <SelectTrigger
                label="Work From Home (WFH) Permission"
                display={moduleForm.wfh_allowed_override === 'allow' ? 'Always Allow' : moduleForm.wfh_allowed_override === 'block' ? 'Block WFH' : 'Inherit Org Setting'}
                disabled={!isManagerOrAdmin}
                onPress={() =>
                  setPickerState({
                    title: 'WFH Permission',
                    value: moduleForm.wfh_allowed_override,
                    options: [
                      { label: 'Inherit Organization Setting', value: 'inherit' },
                      { label: 'Always Allow WFH Check-in', value: 'allow' },
                      { label: 'Block WFH (Office Only)', value: 'block' },
                    ],
                    onPick: v => setModuleForm(p => ({ ...p, wfh_allowed_override: v })),
                  })
                }
              />

              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.text }}>{_t('Exempt from Work Updates')}</Text>
                  <Text style={{ fontSize: 11, color: colors.textMuted }}>{_t('Disable mandatory hourly/interval prompts')}</Text>
                </View>
                <Switch value={moduleForm.work_updates_exempt} disabled={!isManagerOrAdmin} onValueChange={v => setModuleForm(p => ({ ...p, work_updates_exempt: v }))} />
              </View>

              {!moduleForm.work_updates_exempt ? (
                <FieldInput
                  label="Custom Work Update Interval (mins)"
                  keyboardType="numeric"
                  placeholder="Default"
                  value={moduleForm.work_update_interval_override}
                  onChangeText={v => setModuleForm(p => ({ ...p, work_update_interval_override: v }))}
                  editable={isManagerOrAdmin}
                />
              ) : null}

              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 6, borderTopWidth: 1, borderTopColor: colors.border }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.text }}>{_t('GPS Location Tracking')}</Text>
                  <Text style={{ fontSize: 11, color: colors.textMuted }}>{emp.user_id ? 'Per-user tracking schedule' : 'Requires portal login'}</Text>
                </View>
                <Switch
                  value={trackingForm.tracking_enabled}
                  disabled={!isManagerOrAdmin || !emp.user_id}
                  onValueChange={v => setTrackingForm(p => ({ ...p, tracking_enabled: v }))}
                />
              </View>

              {emp.user_id ? (
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <FieldInput
                      label="GPS Interval (sec)"
                      keyboardType="numeric"
                      placeholder="Default"
                      value={trackingForm.tracking_interval_seconds}
                      onChangeText={v => setTrackingForm(p => ({ ...p, tracking_interval_seconds: v }))}
                      editable={isManagerOrAdmin}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <FieldInput
                      label="Min Distance (m)"
                      keyboardType="numeric"
                      placeholder="Default"
                      value={trackingForm.min_distance_meters}
                      onChangeText={v => setTrackingForm(p => ({ ...p, min_distance_meters: v }))}
                      editable={isManagerOrAdmin}
                    />
                  </View>
                </View>
              ) : null}
            </Card>
          </>
        ) : null}

        {/* PAYROLL & LEAVES TAB */}
        {tab === 'payroll' ? (
          <>
            <Card style={{ gap: 12 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.text }}>{_t('Salary Structure & Hold')}</Text>
                <Text style={{ fontSize: 12.5, fontWeight: '800', color: colors.success }}>
                  Net: {currency}{netPay.toLocaleString('en-IN')}
                </Text>
              </View>

              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 10, borderRadius: 10, backgroundColor: `${colors.danger}10` }}>
                <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Lock size={15} color={colors.danger} />
                  <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.danger }}>{_t('Hold Payroll Disbursal')}</Text>
                </View>
                <Switch value={moduleForm.payroll_hold} disabled={!isManagerOrAdmin} onValueChange={v => setModuleForm(p => ({ ...p, payroll_hold: v }))} />
              </View>

              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}><FieldInput label="Basic" keyboardType="numeric" value={salaryForm.basic} onChangeText={v => setSalaryForm(p => ({ ...p, basic: v }))} editable={isManagerOrAdmin} /></View>
                <View style={{ flex: 1 }}><FieldInput label="HRA" keyboardType="numeric" value={salaryForm.hra} onChangeText={v => setSalaryForm(p => ({ ...p, hra: v }))} editable={isManagerOrAdmin} /></View>
              </View>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}><FieldInput label="DA" keyboardType="numeric" value={salaryForm.da} onChangeText={v => setSalaryForm(p => ({ ...p, da: v }))} editable={isManagerOrAdmin} /></View>
                <View style={{ flex: 1 }}><FieldInput label="Special Allow." keyboardType="numeric" value={salaryForm.special_allowance} onChangeText={v => setSalaryForm(p => ({ ...p, special_allowance: v }))} editable={isManagerOrAdmin} /></View>
              </View>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}><FieldInput label="PF Ded." keyboardType="numeric" value={salaryForm.pf_deduction} onChangeText={v => setSalaryForm(p => ({ ...p, pf_deduction: v }))} editable={isManagerOrAdmin} /></View>
                <View style={{ flex: 1 }}><FieldInput label="TDS / Tax" keyboardType="numeric" value={salaryForm.tax_deduction} onChangeText={v => setSalaryForm(p => ({ ...p, tax_deduction: v }))} editable={isManagerOrAdmin} /></View>
              </View>
              <DatePickerField label="Revision Effective Date" value={salaryForm.effective_date} disabled={!isManagerOrAdmin} onChange={v => setSalaryForm(p => ({ ...p, effective_date: v }))} />
              <FieldInput label="Revision Note" value={salaryForm.reason} onChangeText={v => setSalaryForm(p => ({ ...p, reason: v }))} editable={isManagerOrAdmin} />
            </Card>

            <Card style={{ gap: 10 }}>
              <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.text }}>
                {_t('Leave Balances')} ({bundle.leave_year || new Date().getFullYear()})
              </Text>
              {leaveBalancesForm.map((lb, idx) => (
                <View key={lb.leave_type_id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 6, borderTopWidth: idx > 0 ? 1 : 0, borderTopColor: colors.border }}>
                  <Text style={{ flex: 1.4, fontSize: 12.5, fontWeight: '700', color: colors.text }}>{lb.leave_type_name}</Text>
                  <View style={{ flex: 1 }}>
                    <FieldInput
                      label="Alloc."
                      keyboardType="decimal-pad"
                      value={lb.allocated}
                      editable={isManagerOrAdmin}
                      onChangeText={v => setLeaveBalancesForm(prev => prev.map((r, i) => i === idx ? { ...r, allocated: v } : r))}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <FieldInput
                      label="Used"
                      keyboardType="decimal-pad"
                      value={lb.used}
                      editable={isManagerOrAdmin}
                      onChangeText={v => setLeaveBalancesForm(prev => prev.map((r, i) => i === idx ? { ...r, used: v } : r))}
                    />
                  </View>
                </View>
              ))}
            </Card>
          </>
        ) : null}
      </ScrollView>

      {/* Sticky Save Footer */}
      {isManagerOrAdmin ? (
        <View
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            padding: 12,
            backgroundColor: colors.card,
            borderTopWidth: 1,
            borderTopColor: colors.border,
          }}
        >
          <Button
            title={saving ? _t('Saving Changes...') : _t('Save All Employee Settings')}
            icon={<Save size={16} color="#FFFFFF" />}
            loading={saving}
            onPress={handleSave}
          />
        </View>
      ) : null}

      {/* Picker Modal */}
      <KeyboardModal
        visible={Boolean(pickerState)}
        onRequestClose={() => setPickerState(null)}
      >
        <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '75%', paddingBottom: 24, gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={{ fontSize: 15.5, fontWeight: '800', color: colors.text }}>
              {pickerState ? _t(pickerState.title) : ''}
            </Text>
            <TouchableOpacity onPress={() => setPickerState(null)}>
              <X size={20} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
          <ScrollView style={{ maxHeight: 360 }}>
            {(pickerState?.options || []).map(opt => {
              const selected = opt.value === pickerState?.value;
              return (
                <TouchableOpacity
                  key={opt.value + opt.label}
                  onPress={() => {
                    pickerState?.onPick(opt.value);
                    setPickerState(null);
                  }}
                  style={{
                    paddingVertical: 12,
                    paddingHorizontal: 14,
                    borderRadius: 10,
                    marginBottom: 4,
                    backgroundColor: selected ? `${colors.accent}18` : 'transparent',
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <Text style={{ fontSize: 14, fontWeight: selected ? '700' : '500', color: selected ? colors.accent : colors.text }}>
                    {opt.label}
                  </Text>
                  {selected ? <CheckCircle2 size={16} color={colors.accent} /> : null}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </Card>
      </KeyboardModal>

      {/* Delete / Terminate Modal */}
      <KeyboardModal visible={deleteModalOpen} onRequestClose={() => setDeleteModalOpen(false)} align="center">
        <Card style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.danger }}>{_t('Terminate or Delete')}</Text>
            <TouchableOpacity onPress={() => setDeleteModalOpen(false)}>
              <X size={20} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
          <TouchableOpacity
            onPress={() => setDeleteMode('soft')}
            style={{
              padding: 12,
              borderRadius: 12,
              borderWidth: 1.5,
              borderColor: deleteMode === 'soft' ? colors.warning : colors.border,
              backgroundColor: deleteMode === 'soft' ? `${colors.warning}12` : colors.card,
            }}
          >
            <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.text }}>{_t('Soft Terminate (Recommended)')}</Text>
            <Text style={{ fontSize: 11.5, color: colors.textMuted, marginTop: 2 }}>
              {_t('Marks status Terminated and suspends login, preserving history.')}
            </Text>
          </TouchableOpacity>

          {isAdmin ? (
            <TouchableOpacity
              onPress={() => setDeleteMode('permanent')}
              style={{
                padding: 12,
                borderRadius: 12,
                borderWidth: 1.5,
                borderColor: deleteMode === 'permanent' ? colors.danger : colors.border,
                backgroundColor: deleteMode === 'permanent' ? `${colors.danger}12` : colors.card,
              }}
            >
              <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.danger }}>{_t('Permanent Delete')}</Text>
              <Text style={{ fontSize: 11.5, color: colors.textMuted, marginTop: 2 }}>
                {_t('Permanently erases employee record, attendance, salary & OT logs.')}
              </Text>
            </TouchableOpacity>
          ) : null}

          {deleteMode === 'permanent' && isAdmin ? (
            <View style={{ gap: 10 }}>
              {emp.has_login ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Text style={{ fontSize: 12.5, color: colors.text }}>{_t('Also delete portal login account')}</Text>
                  <Switch value={deleteUserToo} onValueChange={setDeleteUserToo} />
                </View>
              ) : null}
              <FieldInput
                label={`Type ${emp.emp_code} to confirm`}
                value={confirmCode}
                onChangeText={setConfirmCode}
                placeholder={emp.emp_code}
              />
            </View>
          ) : null}

          <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
            <Button title={_t('Cancel')} variant="outline" style={{ flex: 1 }} onPress={() => setDeleteModalOpen(false)} />
            <Button
              title={deleting ? _t('Working...') : deleteMode === 'permanent' ? _t('Delete Forever') : _t('Terminate')}
              variant="danger"
              loading={deleting}
              style={{ flex: 1 }}
              onPress={handleDeleteEmployee}
            />
          </View>
        </Card>
      </KeyboardModal>
    </View>
  );
}
