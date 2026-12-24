import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
} from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import {
  Play,
  Copy,
  X,
  Wallet,
  Timer,
  MinusCircle,
  CheckCircle2,
  Plus,
  Edit2,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Check,
  Calendar,
  Download,
  Lock,
  Unlock,
  History,
} from 'lucide-react-native';
import { apiFetch } from '../../../src/api/client';
import { useTheme } from '../../../src/context/ThemeContext';
import { useAuth } from '../../../src/context/AuthContext';
import { Card, Badge, Button, FieldInput, KeyboardModal, SearchBar, SegmentedControl } from '../../../src/components/ui/Primitives';
import {
  MONTH_NAMES,
  formatMoney,
  getLocalDateString,
  getLocalMonthYear,
  getStatusTone,
} from '../../../src/constants/hrms';
import {
  SalaryPackageModal,
  TemplateFormModal,
  ComponentFormModal,
  PayslipDetailModal,
  SalaryRevisionHistoryModal,
} from '../../../src/components/hrms/PayrollModals';
import { StatutoryTab } from '../../../src/components/hrms/StatutoryTab';
import { confirmAction, exportCsvContent, notify } from '../../../src/utils/feedback';
import { useI18n } from '../../../src/i18n/I18nContext';

type MainTab = 'payroll' | 'structures' | 'statutory';
type StructSubTab = 'employees' | 'templates' | 'components';

export default function HRMSPayrollScreen() {
  const { t: _t } = useI18n();
  const { colors } = useTheme();
  const { user } = useAuth();
  const currency = user?.currency_symbol || '₹';
  const params = useLocalSearchParams<{ tab?: string }>();
  const isAdmin = ['Admin', 'Manager', 'Superadmin'].includes(user?.role || '');

  const [activeTab, setActiveTab] = useState<MainTab>(
    params.tab === 'structures' ? 'structures' : params.tab === 'statutory' ? 'statutory' : 'payroll'
  );
  const [subTab, setSubTab] = useState<StructSubTab>('employees');

  const nowMY = getLocalMonthYear();
  const [month, setMonth] = useState(nowMY.month);
  const [year, setYear] = useState(nowMY.year);

  const [runs, setRuns] = useState<any[]>([]);
  const [structures, setStructures] = useState<any[]>([]);
  const [employees, setEmployees] = useState<any[]>([]);
  const [templates, setTemplates] = useState<any[]>([]);
  const [components, setComponents] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedSlip, setSelectedSlip] = useState<any>(null);

  // Structure / Template / Component / Clone Modals
  const [pkgOpen, setPkgOpen] = useState(false);
  const [editingStructure, setEditingStructure] = useState<any>(null);
  const [tplOpen, setTplOpen] = useState(false);
  const [editingTpl, setEditingTpl] = useState<any>(null);
  const [compOpen, setCompOpen] = useState(false);
  const [editingComp, setEditingComp] = useState<any>(null);

  const [cloneSource, setCloneSource] = useState<any>(null);
  const [cloneTargets, setCloneTargets] = useState<number[]>([]);
  const [cloneSearch, setCloneSearch] = useState('');
  const [cloneUnassignedOnly, setCloneUnassignedOnly] = useState(false);
  const [payrollSearch, setPayrollSearch] = useState('');
  const [payrollFilter, setPayrollFilter] = useState<'all' | 'review' | 'paid'>('all');
  const [lockStatus, setLockStatus] = useState<any>(null);
  const [revModalTarget, setRevModalTarget] = useState<{ employee_id?: number | null; employee_name: string } | null>(null);

  useEffect(() => {
    if (params.tab === 'structures') setActiveTab('structures');
  }, [params.tab]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [rRes, sRes, eRes, tRes, cRes] = await Promise.all([
        apiFetch(`/hrms/payroll?month=${month}&year=${year}`).catch(() => ({ success: false })),
        apiFetch('/hrms/payroll?action=structure').catch(() => ({ success: false })),
        isAdmin ? apiFetch('/hrms/employees?status=Active').catch(() => ({ success: false })) : Promise.resolve({ success: false }),
        isAdmin ? apiFetch('/hrms/salary-components?action=templates').catch(() => ({ success: false })) : Promise.resolve({ success: false }),
        isAdmin ? apiFetch('/hrms/salary-components').catch(() => ({ success: false })) : Promise.resolve({ success: false }),
      ]);

      if (rRes?.success && Array.isArray(rRes.data)) setRuns(rRes.data);
      if ((rRes as any)?.lock_status) setLockStatus((rRes as any).lock_status);
      else setLockStatus(null);
      if (sRes?.success && Array.isArray(sRes.data)) setStructures(sRes.data);
      if ((eRes as any)?.success && Array.isArray((eRes as any).data)) setEmployees((eRes as any).data);
      if ((tRes as any)?.success && Array.isArray((tRes as any).data)) setTemplates((tRes as any).data);
      if ((cRes as any)?.success && Array.isArray((cRes as any).data)) setComponents((cRes as any).data);
    } finally {
      setLoading(false);
    }
  }, [month, year, isAdmin]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const kpis = useMemo(() => {
    const gross = runs.reduce((s, r) => s + (parseFloat(r.gross_salary) || 0), 0);
    const ot = runs.reduce((s, r) => s + (parseFloat(r.overtime_pay) || 0), 0);
    const ded = runs.reduce((s, r) => s + (parseFloat(r.total_deductions) || 0), 0);
    const net = runs.reduce((s, r) => s + (parseFloat(r.net_salary) || 0), 0);
    const paidCount = runs.filter((r) => r.status === 'Paid').length;
    return { gross, ot, ded, net, paidCount };
  }, [runs]);

  const assignedEmployeeIds = useMemo(() => new Set(structures.map((s) => Number(s.employee_id))), [structures]);

  const filteredCloneCandidates = useMemo(() => {
    const q = cloneSearch.trim().toLowerCase();
    return employees.filter((e) => {
      if (String(e.id) === String(cloneSource?.employee_id)) return false;
      if (cloneUnassignedOnly && assignedEmployeeIds.has(Number(e.id))) return false;
      if (!q) return true;
      return `${e.first_name || ''} ${e.last_name || ''} ${e.emp_code || ''}`.toLowerCase().includes(q);
    });
  }, [employees, cloneSource?.employee_id, cloneSearch, cloneUnassignedOnly, assignedEmployeeIds]);

  const handleRunPayroll = async () => {
    const paidCount = runs.filter((r) => r.status === 'Paid').length;
    const ok = await confirmAction(
      _t("Process Payroll Run"),
      paidCount > 0
        ? `Process payroll for ${MONTH_NAMES[month - 1]} ${year}? ${paidCount} already-Paid record(s) will be preserved unchanged; unpaid and newly structured staff will be calculated.`
        : `Generate payroll slips for all active structured staff for ${MONTH_NAMES[month - 1]} ${year}?`,
      'Run Payroll'
    );
    if (!ok) return;
    const res = await apiFetch('/hrms/payroll?action=run', {
      method: 'POST',
      body: JSON.stringify({ month, year }),
    });
    if (res.success) {
      notify(_t("Processed"), res.message || 'Payroll run completed.');
      loadData();
    } else {
      notify(_t("Error"), res.error || 'Could not run payroll.');
    }
  };

  const handleToggleLock = async () => {
    const isLocked = Boolean(lockStatus?.is_locked);
    const ok = await confirmAction(
      isLocked ? _t("Unlock Payroll Period") : _t("Lock Payroll Period"),
      isLocked
        ? `${_t("Unlock payroll for")} ${MONTH_NAMES[month - 1]} ${year} ${_t("to allow recalculation or edits?")}`
        : `${_t("Freeze payroll for")} ${MONTH_NAMES[month - 1]} ${year}? ${_t("This prevents accidental re-runs or status changes.")}`,
      isLocked ? _t("Unlock") : _t("Lock Period"),
      !isLocked
    );
    if (!ok) return;
    const action = isLocked ? 'unlock' : 'lock';
    const res = await apiFetch(`/hrms/payroll?action=${action}`, {
      method: 'POST',
      body: JSON.stringify({ month, year, reason: isLocked ? 'Manual unlock from mobile' : 'Period finalized on mobile' }),
    });
    if (res.success) {
      setLockStatus(res.lock_status || null);
      notify(isLocked ? _t("Unlocked") : _t("Locked"), res.message || _t("Updated lock status."));
    } else {
      notify(_t("Error"), res.error || _t("Failed to update lock status."));
    }
  };

  const handleMarkPaid = async (run: any) => {
    const res = await apiFetch('/hrms/payroll', {
      method: 'PUT',
      body: JSON.stringify({ id: run.id, status: 'Paid', paid_on: getLocalDateString() }),
    });
    if (res.success) {
      notify(_t("Paid"), `Marked ${run.employee_name}'s payslip as Paid.`);
      loadData();
    } else {
      notify(_t("Error"), res.error || 'Failed to update status.');
    }
  };

  const handleCloneAssign = async () => {
    if (!cloneSource || cloneTargets.length === 0) return;
    const res = await apiFetch('/hrms/payroll?action=clone_structure', {
      method: 'POST',
      body: JSON.stringify({
        source_employee_id: cloneSource.employee_id,
        target_employee_ids: cloneTargets,
      }),
    });
    if (res.success) {
      notify(_t("Assigned"), res.message || 'Structure assigned successfully.');
      setCloneSource(null);
      setCloneTargets([]);
      loadData();
    } else {
      notify(_t("Error"), res.error || 'Could not assign structure.');
    }
  };

  const handleDeleteTemplate = async (tpl: any) => {
    const ok = await confirmAction(_t("Delete Template"), `Delete salary template "${tpl.name}"?`, 'Delete', true);
    if (!ok) return;
    const res = await apiFetch(`/hrms/salary-components?action=template&id=${tpl.id}`, { method: 'DELETE' });
    if (res.success) {
      notify(_t("Deleted"), _t("Template deleted."));
      loadData();
    } else {
      notify(_t("Error"), res.error || 'Delete failed.');
    }
  };

  const handleDeactivateComponent = async (comp: any) => {
    const ok = await confirmAction(_t("Deactivate Head"), `Deactivate "${comp.name}"?`, 'Deactivate', true);
    if (!ok) return;
    const res = await apiFetch(`/hrms/salary-components?id=${comp.id}`, { method: 'DELETE' });
    if (res.success) {
      notify(_t("Updated"), _t("Salary component deactivated."));
      loadData();
    } else {
      notify(_t("Error"), res.error || 'Failed.');
    }
  };

  const filteredRuns = useMemo(() => {
    const q = payrollSearch.trim().toLowerCase();
    return runs.filter((r) => {
      if (payrollFilter === 'review' && r.status === 'Paid') return false;
      if (payrollFilter === 'paid' && r.status !== 'Paid') return false;
      if (!q) return true;
      return `${r.employee_name || ''} ${r.emp_code || ''} ${r.department_name || ''} ${r.designation_name || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [runs, payrollSearch, payrollFilter]);

  const handleExportPayrollCsv = async () => {
    const rows = [
      ['Employee', 'Code', 'Department', 'Bank', 'Account No', 'IFSC', 'Total Days', 'Paid Days', 'LOP Days', 'LOP Deduction', 'Loan EMI', 'Gross', 'Overtime', 'Reimbursements', 'EPF', 'ESIC', 'PT', 'TDS', 'Deductions', 'Net Pay', 'Status'],
      ...runs.map((r) => [
        r.employee_name || '',
        r.emp_code || '',
        r.department_name || '',
        r.bank_name || '',
        r.account_number || '',
        r.ifsc_code || '',
        Number(r.total_days || 0),
        Number(r.paid_days || 0),
        Number(r.lop_days || 0),
        Number(r.lop_deduction || 0),
        Number(r.loan_deduction || 0),
        Number(r.gross_salary || 0),
        Number(r.overtime_pay || 0),
        Number(r.reimbursement_pay || 0),
        Number(r.pf_employee || 0),
        Number(r.esi_employee || 0),
        Number(r.pt_tax || 0),
        Number(r.tds_tax || 0),
        Number(r.total_deductions || 0),
        Number(r.net_salary || 0),
        r.status || 'Processed',
      ]),
    ];
    const csv = rows.map((row) => row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    await exportCsvContent(`payroll-register-${year}-${String(month).padStart(2, '0')}.csv`, csv);
  };

  const handleExportNeftCsv = async () => {
    const payable = runs.filter((r) => Number(r.net_salary || 0) > 0);
    if (!payable.length) {
      notify(_t('No Data'), _t('No payable records for NEFT advice.'));
      return;
    }
    const periodLabel = `${year}-${String(month).padStart(2, '0')}`;
    const rows = [
      ['Mode', 'Beneficiary Name', 'Account No', 'IFSC', 'Bank Name', 'Amount', 'Emp Code', 'Narration'],
      ...payable.map((r) => [
        'NEFT',
        r.employee_name || '',
        r.account_number || '',
        r.ifsc_code || '',
        r.bank_name || '',
        Number(r.net_salary || 0).toFixed(2),
        r.emp_code || '',
        `SALARY ${periodLabel} ${r.emp_code || ''}`.trim(),
      ]),
    ];
    const csv = rows.map((row) => row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    await exportCsvContent(`neft-advice-${periodLabel}.csv`, csv);
  };

  const unpaidCount = Math.max(runs.length - kpis.paidCount, 0);
  const paidPct = runs.length > 0 ? Math.round((kpis.paidCount / runs.length) * 100) : 0;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View
        style={{
          paddingHorizontal: 14,
          paddingVertical: 10,
          backgroundColor: colors.card,
          borderBottomWidth: 1,
          borderBottomColor: colors.border,
        }}
      >
        <SegmentedControl
          value={activeTab}
          onChange={setActiveTab}
          options={[
            { key: 'payroll', label: isAdmin ? 'Payroll' : 'Payslips' },
            { key: 'structures', label: isAdmin ? 'Structures' : 'Package' },
            { key: 'statutory', label: isAdmin ? 'Tax & PF' : 'Tax Regime' },
          ]}
        />
      </View>

      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: isAdmin && activeTab === 'payroll' ? 92 : 36 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={loadData} />}
      >
        {/* MONTHLY PAYROLL TAB */}
        {activeTab === 'payroll' ? (
          <>
            {!isAdmin ? (
              <Card style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 10 }}>
                <Button
                  title=""
                  variant="outline"
                  style={{ width: 36, height: 32, paddingHorizontal: 0 }}
                  icon={<ChevronLeft size={16} color={colors.text} />}
                  onPress={() => {
                    if (month === 1) {
                      setMonth(12);
                      setYear((y) => y - 1);
                    } else setMonth((m) => m - 1);
                  }}
                />
                <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>
                  {MONTH_NAMES[month - 1]} {year}
                </Text>
                <Button
                  title=""
                  variant="outline"
                  style={{ width: 36, height: 32, paddingHorizontal: 0 }}
                  icon={<ChevronRight size={16} color={colors.text} />}
                  onPress={() => {
                    if (month === 12) {
                      setMonth(1);
                      setYear((y) => y + 1);
                    } else setMonth((m) => m + 1);
                  }}
                />
              </Card>
            ) : (
              <>
                {/* Stitch #19 Header: Overline + Title + Period Stepper Pill */}
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 10.5, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase', color: colors.textSubtle }}>
                      {_t("HRMS Admin")}
                    </Text>
                    <Text style={{ fontSize: 22, fontWeight: '800', color: colors.text, letterSpacing: -0.5, marginTop: 2 }}>
                      {_t("Payroll Overview")}
                    </Text>
                  </View>
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 4,
                      backgroundColor: colors.card,
                      borderWidth: 1,
                      borderColor: colors.border,
                      borderRadius: 999,
                      paddingHorizontal: 6,
                      paddingVertical: 5,
                    }}
                  >
                    <TouchableOpacity
                      onPress={() => {
                        if (month === 1) {
                          setMonth(12);
                          setYear((y) => y - 1);
                        } else setMonth((m) => m - 1);
                      }}
                      style={{ padding: 4 }}
                    >
                      <ChevronLeft size={15} color={colors.textMuted} />
                    </TouchableOpacity>
                    <Calendar size={13} color={colors.accent} />
                    <Text style={{ fontSize: 12, fontWeight: '800', color: colors.text, paddingHorizontal: 2 }} numberOfLines={1}>
                      {MONTH_NAMES[month - 1].slice(0, 3)} {year}
                    </Text>
                    <TouchableOpacity
                      onPress={() => {
                        if (month === 12) {
                          setMonth(1);
                          setYear((y) => y + 1);
                        } else setMonth((m) => m + 1);
                      }}
                      style={{ padding: 4 }}
                    >
                      <ChevronRight size={15} color={colors.textMuted} />
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Net Payable Bento Card (Stitch #19) */}
                <Card style={{ gap: 12, padding: 15 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.6 }}>
                        {_t("Net Payable")}
                      </Text>
                      <Text style={{ fontSize: 28, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'], letterSpacing: -0.8, marginTop: 2 }}>
                        {formatMoney(kpis.net, currency)}
                      </Text>
                    </View>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 5,
                        paddingHorizontal: 9,
                        paddingVertical: 4,
                        borderRadius: 999,
                        backgroundColor: colors.accentBg,
                        borderWidth: 1,
                        borderColor: colors.accentBorder,
                      }}
                    >
                      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: colors.accent }} />
                      <Text style={{ fontSize: 11, fontWeight: '800', color: colors.accent }}>
                        {runs.length > 0 && unpaidCount === 0 ? _t("All Disbursed") : _t("Cycle Active")}
                      </Text>
                    </View>
                  </View>

                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <View style={{ flex: 1, padding: 11, borderRadius: 10, backgroundColor: colors.cardMuted, gap: 2 }}>
                      <Text style={{ fontSize: 10.5, fontWeight: '600', color: colors.textMuted }}>{_t("Gross Pay")}</Text>
                      <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] }} numberOfLines={1} adjustsFontSizeToFit>
                        {formatMoney(kpis.gross, currency)}
                      </Text>
                    </View>
                    <View style={{ flex: 1, padding: 11, borderRadius: 10, backgroundColor: colors.dangerBg, gap: 2 }}>
                      <Text style={{ fontSize: 10.5, fontWeight: '600', color: colors.danger }}>{_t("Total Deductions")}</Text>
                      <Text style={{ fontSize: 15, fontWeight: '800', color: colors.danger, fontVariant: ['tabular-nums'] }} numberOfLines={1} adjustsFontSizeToFit>
                        -{formatMoney(kpis.ded, currency)}
                      </Text>
                    </View>
                  </View>
                </Card>

                {/* Processing Progress Card */}
                {lockStatus?.is_locked ? (
                  <Card style={{ backgroundColor: colors.warningBg, borderColor: colors.warningBorder, gap: 6 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                        <Lock size={14} color={colors.warning} />
                        <Text style={{ fontSize: 12.5, fontWeight: '800', color: colors.warning }}>
                          {_t("Payroll Period Locked")} ({MONTH_NAMES[month - 1].slice(0, 3)} {year})
                        </Text>
                      </View>
                      <Button title={_t("Unlock")} variant="outline" style={{ height: 28, paddingHorizontal: 10 }} onPress={handleToggleLock} />
                    </View>
                    {lockStatus.locked_by_name ? (
                      <Text style={{ fontSize: 11, color: colors.textMuted }}>
                        {_t("Locked by")} {lockStatus.locked_by_name}{lockStatus.lock_reason ? ` — ${lockStatus.lock_reason}` : ''}
                      </Text>
                    ) : null}
                  </Card>
                ) : null}

                {/* Processing Progress Card */}
                <Card style={{ gap: 8, padding: 14 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.text }}>{_t("Processing Progress")}</Text>
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: unpaidCount > 0 ? colors.danger : colors.success }}>
                      {unpaidCount > 0 ? `${unpaidCount} ${_t("pending review")}` : _t("Verified")}
                    </Text>
                  </View>
                  <View style={{ height: 7, borderRadius: 999, backgroundColor: colors.cardMuted, overflow: 'hidden' }}>
                    <View style={{ width: `${paidPct}%`, height: '100%', borderRadius: 999, backgroundColor: colors.accent }} />
                  </View>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={{ fontSize: 11.5, color: colors.textMuted }}>
                      {kpis.paidCount} {_t("of")} {runs.length} {_t("disbursed")} {kpis.ot > 0 ? `• OT: ${formatMoney(kpis.ot, currency)}` : ''}
                    </Text>
                    <Text style={{ fontSize: 12, fontWeight: '800', color: colors.accent, fontVariant: ['tabular-nums'] }}>{paidPct}%</Text>
                  </View>
                </Card>

                {/* Voice Search + Status Filter Chips */}
                <SearchBar
                  value={payrollSearch}
                  onChangeText={setPayrollSearch}
                  placeholder={_t("Search employee or role...")}
                  speechFieldId="payroll-admin-search"
                />

                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                  {[
                    { key: 'all' as const, label: `${_t("All")} (${runs.length})` },
                    { key: 'review' as const, label: `${_t("Needs Review")} (${unpaidCount})` },
                    { key: 'paid' as const, label: `${_t("Paid")} (${kpis.paidCount})` },
                  ].map((chip) => {
                    const active = payrollFilter === chip.key;
                    return (
                      <TouchableOpacity
                        key={chip.key}
                        activeOpacity={0.8}
                        onPress={() => setPayrollFilter(chip.key)}
                        style={{
                          paddingHorizontal: 14,
                          paddingVertical: 7,
                          borderRadius: 999,
                          backgroundColor: active ? colors.text : colors.card,
                          borderWidth: 1,
                          borderColor: active ? colors.text : colors.border,
                        }}
                      >
                        <Text style={{ fontSize: 12, fontWeight: '700', color: active ? colors.bg : colors.textMuted }}>
                          {chip.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </>
            )}

            {!isAdmin ? (
              <>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text style={{ fontSize: 20, fontWeight: '800', color: colors.text }}>{_t("Your payslips")}</Text>
                    <Text style={{ fontSize: 12, color: colors.textMuted }}>{_t("Review your monthly pay statements securely.")}</Text>
                  </View>
                  <Button
                    title={_t("Revisions")}
                    variant="outline"
                    style={{ height: 32, paddingHorizontal: 10 }}
                    icon={<History size={13} color={colors.accent} />}
                    onPress={() => setRevModalTarget({ employee_id: null, employee_name: user?.first_name ? `${user.first_name} ${user.last_name || ''}`.trim() : _t("My Salary") })}
                  />
                </View>
                {runs[0] ? (
                  <Card accentColor={colors.success} style={{ gap: 12, padding: 16 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted }}>{_t("Take-home pay")}</Text>
                        <Text style={{ fontSize: 26, fontWeight: '800', color: colors.success, marginTop: 3 }}>
                          {formatMoney(runs[0].net_salary, currency)}
                        </Text>
                        <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 2 }}>
                          {MONTH_NAMES[month - 1]} {year}
                        </Text>
                      </View>
                      <Badge label={runs[0].status || 'Processed'} tone={getStatusTone(runs[0].status)} />
                    </View>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <View style={{ flex: 1, padding: 10, borderRadius: 10, backgroundColor: colors.cardMuted }}>
                        <Text style={{ fontSize: 10, color: colors.textMuted }}>{_t("Gross pay")}</Text>
                        <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text, marginTop: 3 }}>{formatMoney(runs[0].gross_salary, currency)}</Text>
                      </View>
                      <View style={{ flex: 1, padding: 10, borderRadius: 10, backgroundColor: colors.cardMuted }}>
                        <Text style={{ fontSize: 10, color: colors.textMuted }}>{_t("Deductions")}</Text>
                        <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text, marginTop: 3 }}>{formatMoney(runs[0].total_deductions, currency)}</Text>
                      </View>
                    </View>
                    <Button title={_t("View pay breakdown")} variant="outline" onPress={() => setSelectedSlip(runs[0])} />
                  </Card>
                ) : null}
              </>
            ) : null}

            {(isAdmin ? filteredRuns : runs).length === 0 ? (
              <Card>
                <Text style={{ textAlign: 'center', fontSize: 13, color: colors.textMuted, paddingVertical: 22 }}>
                  {isAdmin ? _t("No payroll runs found for") : _t("No payslip is available for")} {MONTH_NAMES[month - 1]} {year}.
                </Text>
                {!isAdmin ? <Text style={{ textAlign: 'center', fontSize: 11, color: colors.textSubtle, paddingBottom: 14 }}>{_t("When payroll is processed, your statement will show here.")}</Text> : null}
              </Card>
            ) : (
              (isAdmin ? filteredRuns : runs).map((r) => (
                <Card
                  key={String(r.id)}
                  accentColor={isAdmin ? (r.status !== 'Paid' ? colors.danger : colors.accent) : undefined}
                  style={{ gap: 10 }}
                >
                  <TouchableOpacity onPress={() => setSelectedSlip(r)} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>
                        {r.employee_name || 'Employee'}
                      </Text>
                      <Text style={{ fontSize: 11.5, color: colors.textMuted, marginTop: 1 }}>
                        {r.emp_code} • {r.designation_name || r.department_name || 'Staff'}
                      </Text>
                      <Text style={{ fontSize: 11, color: colors.textSubtle, marginTop: 4 }}>
                        {_t("Gross:")} {formatMoney(r.gross_salary, currency)}
                        {Number(r.overtime_pay || 0) > 0 ? ` ${_t("• OT:")} ${formatMoney(r.overtime_pay, currency)}` : ''}
                        {Number(r.reimbursement_pay || 0) > 0 ? ` ${_t("• Reimb:")} ${formatMoney(r.reimbursement_pay, currency)}` : ''}
                        {` ${_t("• Ded:")} ${formatMoney(r.total_deductions, currency)}`}
                      </Text>
                      {Number(r.total_days || 0) > 0 ? (
                        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                          <Badge label={`${Number(r.paid_days || 0)}/${Number(r.total_days || 0)} ${_t("Paid Days")}`} tone="neutral" />
                          {Number(r.lop_days || 0) > 0 ? (
                            <Badge label={`${Number(r.lop_days)}d ${_t("LOP")} (-${formatMoney(r.lop_deduction, currency)})`} tone="danger" />
                          ) : null}
                        </View>
                      ) : null}
                    </View>
                    <View style={{ alignItems: 'flex-end', gap: 4 }}>
                      <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] }}>
                        {formatMoney(r.net_salary, currency)}
                      </Text>
                      <Badge
                        label={r.status || 'Processed'}
                        tone={r.status === 'Paid' ? 'accent' : 'danger'}
                      />
                    </View>
                  </TouchableOpacity>

                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.borderSubtle }}>
                    <TouchableOpacity
                      onPress={() => setSelectedSlip(r)}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 3, paddingVertical: 4 }}
                    >
                      <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.accent }}>
                        {isAdmin ? _t("Review Breakdown") : _t("View Payslip")}
                      </Text>
                      <ChevronRight size={14} color={colors.accent} />
                    </TouchableOpacity>
                    {isAdmin && r.status !== 'Paid' && !lockStatus?.is_locked ? (
                      <TouchableOpacity
                        activeOpacity={0.82}
                        onPress={() => handleMarkPaid(r)}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 5,
                          paddingHorizontal: 12,
                          paddingVertical: 7,
                          borderRadius: 8,
                          backgroundColor: colors.accent,
                        }}
                      >
                        <Check size={13} color="#ffffff" />
                        <Text style={{ fontSize: 12, fontWeight: '700', color: '#ffffff' }}>{_t("Mark Paid")}</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                </Card>
              ))
            )}
          </>
        ) : activeTab === 'structures' ? (
          /* SALARY STRUCTURES & FORMULA ENGINE TAB */
          <>
            {isAdmin ? (
              <>
                <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                  <Button
                    title={`Employee Packages (${structures.length})`}
                    variant={subTab === 'employees' ? 'primary' : 'outline'}
                    style={{ height: 32, paddingHorizontal: 10 }}
                    onPress={() => setSubTab('employees')}
                  />
                  <Button
                    title={`Templates (${templates.length})`}
                    variant={subTab === 'templates' ? 'primary' : 'outline'}
                    style={{ height: 32, paddingHorizontal: 10 }}
                    onPress={() => setSubTab('templates')}
                  />
                  <Button
                    title={`Formula Heads (${components.length})`}
                    variant={subTab === 'components' ? 'primary' : 'outline'}
                    style={{ height: 32, paddingHorizontal: 10 }}
                    onPress={() => setSubTab('components')}
                  />
                </ScrollView>

                {subTab === 'employees' ? (
                  <Button
                    title={_t("Configure Employee CTC Package")}
                    icon={<Plus size={14} color={colors.primaryText} />}
                    onPress={() => {
                      setEditingStructure(null);
                      setPkgOpen(true);
                    }}
                  />
                ) : subTab === 'templates' ? (
                  <Button
                    title={_t("New Structure Template")}
                    icon={<Plus size={14} color={colors.primaryText} />}
                    onPress={() => {
                      setEditingTpl(null);
                      setTplOpen(true);
                    }}
                  />
                ) : (
                  <Button
                    title={_t("Add Salary Head / Formula")}
                    icon={<Plus size={14} color={colors.primaryText} />}
                    onPress={() => {
                      setEditingComp(null);
                      setCompOpen(true);
                    }}
                  />
                )}
              </>
            ) : null}

            {/* SUBTAB: EMPLOYEE PACKAGES */}
            {subTab === 'employees' ? (
              structures.length === 0 ? (
                <Card>
                  <Text style={{ textAlign: 'center', fontSize: 13, color: colors.textMuted, paddingVertical: 20 }}>
                    {_t("No salary packages configured yet.")}
                  </Text>
                </Card>
              ) : (
                structures.map((s) => (
                  <Card key={String(s.id)} style={{ gap: 8 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>{s.employee_name}</Text>
                        <Text style={{ fontSize: 11, color: colors.textMuted }}>
                          {s.emp_code} • {s.designation_name || s.department_name || 'Staff'}
                        </Text>
                      </View>
                      <Badge label={s.template_name || (s.template_id ? 'Template' : 'Dedicated')} tone="info" />
                    </View>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: colors.success }}>
                      {_t("Annual CTC:")} {formatMoney(s.ctc_annual || (s.ctc_monthly || s.net_salary || 0) * 12, currency)} {_t("• Net:")}{' '}
                      {formatMoney(s.net_salary, currency)}/mo
                    </Text>
                    <Text style={{ fontSize: 11, color: colors.textMuted }}>
                      {_t("Basic:")} {formatMoney(s.basic, currency)} {_t("• HRA:")} {formatMoney(s.hra, currency)} {_t("• PF:")}{' '}
                      {formatMoney(s.pf_deduction, currency)}
                    </Text>
                    {isAdmin ? (
                      <View style={{ flexDirection: 'row', gap: 8 }}>
                        <Button
                          title={_t("Edit")}
                          variant="outline"
                          style={{ flex: 1, height: 32 }}
                          icon={<Edit2 size={12} color={colors.text} />}
                          onPress={() => {
                            setEditingStructure(s);
                            setPkgOpen(true);
                          }}
                        />
                        <Button
                          title={_t("1-Click Clone")}
                          variant="outline"
                          style={{ flex: 1, height: 32 }}
                          icon={<Copy size={12} color={colors.accent} />}
                          onPress={() => {
                            setCloneSource(s);
                            setCloneTargets([]);
                            setCloneSearch('');
                          }}
                        />
                        <Button
                          title={_t("History")}
                          variant="outline"
                          style={{ flex: 0.9, height: 32 }}
                          icon={<History size={12} color={colors.accent} />}
                          onPress={() => setRevModalTarget({ employee_id: Number(s.employee_id), employee_name: s.employee_name || 'Employee' })}
                        />
                      </View>
                    ) : null}
                  </Card>
                ))
              )
            ) : null}

            {/* SUBTAB: TEMPLATES */}
            {subTab === 'templates' && isAdmin ? (
              templates.map((tpl) => (
                <Card key={String(tpl.id)} style={{ gap: 8 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>{tpl.name}</Text>
                      <Text style={{ fontSize: 11, color: colors.textMuted }}>
                        {_t("Code:")} {tpl.code} {_t("• Default CTC:")} {formatMoney(tpl.annual_ctc_default, currency)}
                      </Text>
                    </View>
                    <Badge label={`${(tpl.items || []).length} Heads`} tone="info" />
                  </View>
                  {tpl.description ? <Text style={{ fontSize: 12, color: colors.textMuted }}>{tpl.description}</Text> : null}
                  <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
                    <Button
                      title={_t("Edit")}
                      variant="outline"
                      style={{ height: 30, paddingHorizontal: 10 }}
                      onPress={() => {
                        setEditingTpl(tpl);
                        setTplOpen(true);
                      }}
                    />
                    <Button
                      title={_t("Delete")}
                      variant="danger"
                      style={{ height: 30, paddingHorizontal: 10 }}
                      onPress={() => handleDeleteTemplate(tpl)}
                    />
                  </View>
                </Card>
              ))
            ) : null}

            {/* SUBTAB: COMPONENTS & FORMULAS */}
            {subTab === 'components' && isAdmin ? (
              components.map((c) => (
                <Card key={String(c.id)} style={{ gap: 6 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>
                        {c.name} ({c.code})
                      </Text>
                      <Text style={{ fontSize: 11, color: colors.textMuted }}>
                        {c.calculation_type} •{' '}
                        {c.calculation_type === 'formula' ? c.formula : `${c.default_value}`}
                      </Text>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 4 }}>
                      <Badge label={c.type} tone={c.type === 'Deduction' ? 'danger' : 'success'} />
                      <Badge label={c.status || 'Active'} tone={getStatusTone(c.status || 'Active')} />
                    </View>
                  </View>
                  <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
                    <Button
                      title={_t("Edit")}
                      variant="outline"
                      style={{ height: 30, paddingHorizontal: 10 }}
                      onPress={() => {
                        setEditingComp(c);
                        setCompOpen(true);
                      }}
                    />
                    {c.status !== 'Inactive' ? (
                      <TouchableOpacity onPress={() => handleDeactivateComponent(c)} style={{ padding: 6 }}>
                        <Trash2 size={15} color={colors.danger} />
                      </TouchableOpacity>
                    ) : null}
                  </View>
                </Card>
              ))
            ) : null}
          </>
        ) : (
          <StatutoryTab isAdmin={isAdmin} month={month} year={year} currency={currency} />
        )}
      </ScrollView>

      {isAdmin && activeTab === 'payroll' ? (
        <View
          style={{
            flexDirection: 'row',
            gap: 10,
            paddingHorizontal: 14,
            paddingVertical: 10,
            backgroundColor: colors.card,
            borderTopWidth: 1,
            borderTopColor: colors.border,
          }}
        >
          <Button
            title={_t("Register")}
            variant="outline"
            style={{ flex: 0.75, height: 42 }}
            icon={<Download size={13} color={colors.text} />}
            onPress={handleExportPayrollCsv}
          />
          <Button
            title={_t("NEFT")}
            variant="outline"
            style={{ flex: 0.7, height: 42 }}
            icon={<Download size={13} color={colors.accent} />}
            onPress={handleExportNeftCsv}
          />
          <Button
            title={lockStatus?.is_locked ? _t("Unlock") : _t("Lock")}
            variant="outline"
            style={{ flex: 0.75, height: 42 }}
            icon={lockStatus?.is_locked ? <Unlock size={13} color={colors.warning} /> : <Lock size={13} color={colors.text} />}
            onPress={handleToggleLock}
          />
          <Button
            title={lockStatus?.is_locked ? _t("Locked") : `Run (${MONTH_NAMES[month - 1].slice(0, 3)})`}
            disabled={Boolean(lockStatus?.is_locked)}
            style={{ flex: 1.15, height: 42, backgroundColor: colors.accent, opacity: lockStatus?.is_locked ? 0.45 : 1 }}
            icon={<Play size={14} color="#ffffff" />}
            onPress={handleRunPayroll}
          />
        </View>
      ) : null}

      <PayslipDetailModal visible={Boolean(selectedSlip)} run={selectedSlip} onClose={() => setSelectedSlip(null)} />

      <SalaryRevisionHistoryModal
        visible={Boolean(revModalTarget)}
        employeeId={revModalTarget?.employee_id}
        employeeName={revModalTarget?.employee_name || ''}
        onClose={() => setRevModalTarget(null)}
      />

      <SalaryPackageModal
        visible={pkgOpen}
        structure={editingStructure}
        employees={employees}
        templates={templates}
        components={components}
        onClose={() => setPkgOpen(false)}
        onSaved={() => {
          setPkgOpen(false);
          loadData();
        }}
      />

      <TemplateFormModal
        visible={tplOpen}
        template={editingTpl}
        components={components}
        onClose={() => setTplOpen(false)}
        onSaved={() => {
          setTplOpen(false);
          loadData();
        }}
      />

      <ComponentFormModal
        visible={compOpen}
        component={editingComp}
        onClose={() => setCompOpen(false)}
        onSaved={() => {
          setCompOpen(false);
          loadData();
        }}
      />

      {/* Enhanced Clone & Assign Modal */}
      <KeyboardModal visible={Boolean(cloneSource)} onRequestClose={() => setCloneSource(null)}>
          <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '85%', paddingBottom: 24, gap: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>
                {_t("Clone")} {cloneSource?.employee_name}{_t("'s Structure")}
              </Text>
              <TouchableOpacity onPress={() => setCloneSource(null)}>
                <X size={20} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            <FieldInput value={cloneSearch} onChangeText={setCloneSearch} placeholder={_t("Search employees...")} />
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Button
                title={cloneUnassignedOnly ? _t("✓ Unassigned Only") : _t("Unassigned Only")}
                variant={cloneUnassignedOnly ? 'primary' : 'outline'}
                style={{ height: 28, paddingHorizontal: 10 }}
                onPress={() => setCloneUnassignedOnly((v) => !v)}
              />
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <TouchableOpacity onPress={() => setCloneTargets(filteredCloneCandidates.map((e) => e.id))}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: colors.accent }}>{_t("Select All")}</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => setCloneTargets([])}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: colors.danger }}>{_t("Clear")}</Text>
                </TouchableOpacity>
              </View>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 6, maxHeight: 280 }}>
              {filteredCloneCandidates.map((emp) => {
                const selected = cloneTargets.includes(emp.id);
                const hasExisting = assignedEmployeeIds.has(Number(emp.id));
                return (
                  <Button
                    key={emp.id}
                    title={`${selected ? '✓ ' : ''}${emp.first_name} ${emp.last_name} (${emp.emp_code})${
                      hasExisting ? ' • Replace' : ' • Unassigned'
                    }`}
                    variant={selected ? 'primary' : 'outline'}
                    style={{ justifyContent: 'flex-start', height: 38 }}
                    onPress={() =>
                      setCloneTargets((prev) =>
                        prev.includes(emp.id) ? prev.filter((id) => id !== emp.id) : [...prev, emp.id]
                      )
                    }
                  />
                );
              })}
            </ScrollView>
            <Button
              title={`Assign to ${cloneTargets.length} Employee(s)`}
              onPress={handleCloneAssign}
              disabled={cloneTargets.length === 0}
            />
          </Card>
      </KeyboardModal>
    </View>
  );
}
