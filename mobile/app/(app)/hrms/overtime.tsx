import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  Switch,
} from 'react-native';
import {
  Timer,
  Plus,
  Sparkles,
  Settings,
  SlidersHorizontal,
  Trash2,
  CheckSquare,
  Square,
  X,
  Check,
  Clock,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { apiFetch } from '../../../src/api/client';
import { useTheme } from '../../../src/context/ThemeContext';
import { useAuth } from '../../../src/context/AuthContext';
import { Card, Badge, Button, FieldInput, KeyboardModal, SearchBar } from '../../../src/components/ui/Primitives';
import { DatePickerField, TimePickerField } from '../../../src/components/ui/DateTimePickerField';
import {
  OT_STATUSES,
  MONTH_NAMES,
  formatMoney,
  getLocalDateString,
  getLocalMonthYear,
  getStatusTone,
} from '../../../src/constants/hrms';
import { confirmAction, notify } from '../../../src/utils/feedback';
import { useI18n } from '../../../src/i18n/I18nContext';

export default function HRMSOvertimeScreen() {
  const { t: _t } = useI18n();
  const router = useRouter();
  const { colors } = useTheme();
  const { user } = useAuth();
  const currency = user?.currency_symbol || '₹';
  const isAdmin = ['Admin', 'Manager', 'Superadmin'].includes(user?.role || '');

  const nowMY = getLocalMonthYear();
  const [month, setMonth] = useState(nowMY.month);
  const [year, setYear] = useState(nowMY.year);
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [search, setSearch] = useState('');

  const [records, setRecords] = useState<any[]>([]);
  const [summary, setSummary] = useState<any>({});
  const [employees, setEmployees] = useState<any[]>([]);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Modals
  const [applyOpen, setApplyOpen] = useState(false);
  const [applyForm, setApplyForm] = useState({
    employee_id: '',
    date: getLocalDateString(),
    overtime_hours: '2.0',
    clock_in: '',
    clock_out: '',
    reason: '',
    auto_approve: false,
  });

  const [adjustRecord, setAdjustRecord] = useState<any>(null);
  const [adjustForm, setAdjustForm] = useState({
    overtime_hours: '',
    ot_multiplier: '1.5',
    hourly_rate: '',
    reviewer_notes: '',
  });

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [myEligibility, setMyEligibility] = useState<any>(null);
  const [employeeEligibility, setEmployeeEligibility] = useState<Record<string, any>>({});
  const [otSettings, setOtSettings] = useState({
    overtime_threshold: '9.0',
    ot_min_minutes: '30',
    ot_standard_multiplier: '1.5',
    ot_weekend_holiday_multiplier: '2.0',
    ot_calculation_basis: 'basic',
    ot_auto_detect: true,
    ot_enabled: true,
    allow_self_claim: true,
    exclude_probation: true,
    exclude_vendor_contractors: true,
    allowed_employment_types: 'Full-time',
    max_daily_ot_hours: '6.0',
    max_monthly_ot_hours: '40.0',
    min_tenure_days: '0',
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = `month=${month}&year=${year}${statusFilter !== 'All' ? `&status=${statusFilter}` : ''}`;
      const [recRes, sumRes, empRes, polRes] = await Promise.all([
        apiFetch(`/hrms/overtime?${qs}`).catch(() => ({ success: false })),
        apiFetch(`/hrms/overtime?action=summary&month=${month}&year=${year}`).catch(() => ({ success: false })),
        isAdmin ? apiFetch('/hrms/employees').catch(() => ({ success: false })) : Promise.resolve({ success: false }),
        apiFetch('/hrms/overtime?action=policy').catch(() => ({ success: false })),
      ]);

      if (recRes?.success && Array.isArray(recRes.data)) setRecords(recRes.data);
      if (sumRes?.success && sumRes.data) setSummary(sumRes.data);
      if ((empRes as any)?.success && Array.isArray((empRes as any).data)) {
        setEmployees((empRes as any).data.filter((e: any) => !['Resigned', 'Terminated'].includes(e.status)));
      }
      if ((polRes as any)?.success && (polRes as any).data) {
        const s = (polRes as any).data;
        setMyEligibility((polRes as any).my_eligibility || null);
        setEmployeeEligibility((polRes as any).employee_eligibility || {});
        setOtSettings({
          overtime_threshold: String(s.overtime_threshold ?? '9.0'),
          ot_min_minutes: String(s.ot_min_minutes ?? '30'),
          ot_standard_multiplier: String(s.ot_standard_multiplier ?? '1.5'),
          ot_weekend_holiday_multiplier: String(s.ot_weekend_holiday_multiplier ?? '2.0'),
          ot_calculation_basis: s.ot_calculation_basis || 'basic',
          ot_auto_detect: Boolean(s.ot_auto_detect ?? true),
          ot_enabled: s.ot_enabled !== false,
          allow_self_claim: s.allow_self_claim !== false,
          exclude_probation: s.exclude_probation !== false,
          exclude_vendor_contractors: s.exclude_vendor_contractors !== false,
          allowed_employment_types: String(s.allowed_employment_types ?? 'Full-time'),
          max_daily_ot_hours: String(s.max_daily_ot_hours ?? '6.0'),
          max_monthly_ot_hours: String(s.max_monthly_ot_hours ?? '40.0'),
          min_tenure_days: String(s.min_tenure_days ?? '0'),
        });
      }
    } finally {
      setLoading(false);
    }
  }, [month, year, statusFilter, isAdmin]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return records;
    return records.filter((r) =>
      `${r.employee_name || ''} ${r.emp_code || ''} ${r.department_name || ''} ${r.reason || ''}`
        .toLowerCase()
        .includes(q)
    );
  }, [records, search]);

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  // Correct API contract: PUT /hrms/overtime?action=approve | ?action=reject with { ids, reviewer_notes }
  const handleDecision = async (ids: number[], action: 'approve' | 'reject') => {
    if (ids.length === 0) return;
    if (action === 'reject') {
      const ok = await confirmAction(_t("Reject Overtime"), `Reject ${ids.length} overtime claim(s)?`, 'Reject', true);
      if (!ok) return;
    }
    const res = await apiFetch(`/hrms/overtime?action=${action}`, {
      method: 'PUT',
      body: JSON.stringify({
        ids,
        reviewer_notes: action === 'approve' ? 'Approved via mobile HRMS' : 'Rejected by HR Manager',
      }),
    });
    if (res.success) {
      notify(_t("Updated"), res.message || `Claim(s) ${action}d.`);
      setSelectedIds([]);
      loadData();
    } else {
      notify(_t("Error"), res.error || 'Could not update overtime.');
    }
  };

  const handleAutoDetect = async () => {
    setSaving(true);
    try {
      const res = await apiFetch('/hrms/overtime?action=auto_detect', {
        method: 'POST',
        body: JSON.stringify({ month, year }),
      });
      if (res.success) {
        notify(_t("Auto-Detect Complete"), res.message || 'Checked attendance logs for overtime.');
        loadData();
      } else {
        notify(_t("Error"), res.error || 'Auto-detect failed.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleClaimSubmit = async () => {
    const hrs = parseFloat(applyForm.overtime_hours) || 0;
    if (hrs <= 0 && (!applyForm.clock_in || !applyForm.clock_out)) {
      notify(_t("Validation"), _t("Enter valid overtime hours or clock-in/out times."));
      return;
    }
    if (isAdmin && !applyForm.employee_id && employees[0]?.id) {
      notify(_t("Validation"), _t("Please select an employee."));
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch('/hrms/overtime', {
        method: 'POST',
        body: JSON.stringify({
          ...(isAdmin && applyForm.employee_id ? { employee_id: Number(applyForm.employee_id) } : {}),
          date: applyForm.date || getLocalDateString(),
          overtime_hours: hrs,
          clock_in: applyForm.clock_in.trim() || undefined,
          clock_out: applyForm.clock_out.trim() || undefined,
          reason: applyForm.reason.trim(),
          auto_approve: isAdmin && applyForm.auto_approve,
        }),
      });
      if (res.success) {
        notify(_t("Submitted"), res.message || 'Overtime claim recorded.');
        setApplyOpen(false);
        loadData();
      } else {
        notify(_t("Error"), res.error || 'Failed to log overtime.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleAdjustSubmit = async () => {
    if (!adjustRecord?.id) return;
    setSaving(true);
    try {
      const res = await apiFetch('/hrms/overtime?action=adjust', {
        method: 'PUT',
        body: JSON.stringify({
          id: adjustRecord.id,
          overtime_hours: parseFloat(adjustForm.overtime_hours) || 0,
          ot_multiplier: parseFloat(adjustForm.ot_multiplier) || 1.5,
          hourly_rate: parseFloat(adjustForm.hourly_rate) || 0,
          reviewer_notes: adjustForm.reviewer_notes.trim(),
        }),
      });
      if (res.success) {
        notify(_t("Adjusted"), res.message || 'Overtime payout updated.');
        setAdjustRecord(null);
        loadData();
      } else {
        notify(_t("Error"), res.error || 'Adjustment failed.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (r: any) => {
    const ok = await confirmAction(_t("Delete Claim"), `Delete OT claim on ${r.date}?`, 'Delete', true);
    if (!ok) return;
    const res = await apiFetch(`/hrms/overtime?id=${r.id}`, { method: 'DELETE' });
    if (res.success) {
      notify(_t("Deleted"), res.message || 'OT record removed.');
      loadData();
    } else {
      notify(_t("Error"), res.error || 'Could not delete claim.');
    }
  };

  const handleSaveRules = async () => {
    setSaving(true);
    try {
      const res = await apiFetch('/hrms/overtime?action=policy', {
        method: 'POST',
        body: JSON.stringify({
          overtime_threshold: parseFloat(otSettings.overtime_threshold) || 9.0,
          ot_min_minutes: Number(otSettings.ot_min_minutes) || 30,
          ot_standard_multiplier: parseFloat(otSettings.ot_standard_multiplier) || 1.5,
          ot_weekend_holiday_multiplier: parseFloat(otSettings.ot_weekend_holiday_multiplier) || 2.0,
          ot_calculation_basis: otSettings.ot_calculation_basis,
          ot_auto_detect: otSettings.ot_auto_detect ? 1 : 0,
          ot_enabled: otSettings.ot_enabled ? 1 : 0,
          allow_self_claim: otSettings.allow_self_claim ? 1 : 0,
          exclude_probation: otSettings.exclude_probation ? 1 : 0,
          exclude_vendor_contractors: otSettings.exclude_vendor_contractors ? 1 : 0,
          allowed_employment_types: otSettings.allowed_employment_types,
          max_daily_ot_hours: parseFloat(otSettings.max_daily_ot_hours) || 0,
          max_monthly_ot_hours: parseFloat(otSettings.max_monthly_ot_hours) || 0,
          min_tenure_days: parseInt(otSettings.min_tenure_days, 10) || 0,
        }),
      });
      if (res.success) {
        notify(_t("Saved"), _t("Overtime policy and rules updated."));
        setSettingsOpen(false);
        loadData();
      } else {
        notify(_t("Error"), res.error || 'Failed saving rules.');
      }
    } finally {
      setSaving(false);
    }
  };

  const canClaimOt =
    isAdmin ||
    (otSettings.ot_enabled &&
      otSettings.allow_self_claim &&
      (!myEligibility || Boolean(myEligibility.eligible)));

  const eligibleEmployees = useMemo(() => {
    return employees.filter((e) => employeeEligibility[String(e.id)]?.eligible !== false);
  }, [employees, employeeEligibility]);

  const totalHours = Number(summary.total_hours ?? records.reduce((a, r) => a + (parseFloat(r.overtime_hours) || 0), 0));
  const pendingCount = Number(summary.pending_count ?? records.filter((r) => r.status === 'Pending').length);
  const approvedPayout = Number(
    summary.approved_payout ??
      records.filter((r) => r.status === 'Approved').reduce((a, r) => a + (parseFloat(r.payout_amount) || 0), 0)
  );
  const paidPayout = Number(
    summary.paid_payout ??
      records.filter((r) => r.status === 'Paid').reduce((a, r) => a + (parseFloat(r.payout_amount) || 0), 0)
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 36 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={loadData} />}
      >
        {/* Stitch #26 Context Header */}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          {isAdmin ? (
            <TouchableOpacity
              activeOpacity={0.75}
              onPress={() => router.push('/(app)/more' as any)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 4 }}
            >
              <ArrowLeft size={16} color={colors.accent} />
              <Text style={{ fontSize: 13, fontWeight: '700', color: colors.accent }}>{_t("More")}</Text>
            </TouchableOpacity>
          ) : null}
          <Text
            style={{
              fontSize: isAdmin ? 17 : 20,
              fontWeight: '800',
              color: colors.text,
              flex: 1,
              textAlign: isAdmin ? 'center' : 'left',
            }}
            numberOfLines={1}
          >
            {isAdmin ? _t("Overtime Review") : _t("My Overtime")}
          </Text>
          {isAdmin ? (
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => setSettingsOpen(true)}
              accessibilityLabel={_t("OT Rules")}
              style={{
                width: 34,
                height: 34,
                borderRadius: 10,
                backgroundColor: colors.card,
                borderWidth: 1,
                borderColor: colors.border,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Settings size={15} color={colors.text} />
            </TouchableOpacity>
          ) : null}
        </View>

        {!isAdmin && !canClaimOt ? (
          <Card accentColor={colors.warning} style={{ backgroundColor: colors.warningBg, borderColor: colors.warningBorder, gap: 4 }}>
            <Text style={{ fontSize: 12.5, fontWeight: '800', color: colors.text }}>
              {_t('Overtime Claims Restricted')}
            </Text>
            <Text style={{ fontSize: 11.5, color: colors.textMuted, lineHeight: 16 }}>
              {myEligibility && !myEligibility.eligible
                ? myEligibility.reason
                : !otSettings.ot_enabled
                  ? _t('Overtime module is disabled under company policy.')
                  : _t('Self-claims are disabled. Overtime is tracked via HR/attendance.')}
            </Text>
          </Card>
        ) : null}

        {/* Top Action Strip */}
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {canClaimOt ? (
            <Button
              title={_t("Claim / Log OT")}
              style={{ flex: 1, height: 38, paddingHorizontal: 12, backgroundColor: colors.accent }}
              icon={<Plus size={14} color="#ffffff" />}
              onPress={() => {
                const defaultEmp = eligibleEmployees[0] || employees[0];
                setApplyForm({
                  employee_id: defaultEmp?.id ? String(defaultEmp.id) : '',
                  date: getLocalDateString(),
                  overtime_hours: '2.0',
                  clock_in: '',
                  clock_out: '',
                  reason: '',
                  auto_approve: false,
                });
                setApplyOpen(true);
              }}
            />
          ) : null}
          {isAdmin ? (
            <Button
              title={_t("Auto-Detect")}
              variant="outline"
              style={{ height: 38, paddingHorizontal: 14 }}
              icon={<Sparkles size={14} color={colors.accent} />}
              onPress={handleAutoDetect}
            />
          ) : null}
        </View>

        {/* Stitch #26 Summary Bento Card (4px left cobalt accent bar) */}
        <Card accentColor={colors.accent} style={{ gap: 12, padding: 15 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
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
              <Text style={{ fontSize: 12, fontWeight: '800', color: colors.text }}>
                {_t("Pay Period •")} {MONTH_NAMES[month - 1].slice(0, 3)} {year}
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
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 5,
                paddingHorizontal: 9,
                paddingVertical: 4,
                borderRadius: 999,
                backgroundColor: colors.accentBg,
              }}
            >
              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: colors.accent }} />
              <Text style={{ fontSize: 10.5, fontWeight: '800', color: colors.accent }}>
                {pendingCount > 0 ? `${pendingCount} ${_t("Pending")}` : _t("Queue Clear")}
              </Text>
            </View>
          </View>

          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1, padding: 10, borderRadius: 10, backgroundColor: colors.cardMuted, gap: 2 }}>
              <Text style={{ fontSize: 10.5, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' }}>
                {_t("Logged Hours")}
              </Text>
              <Text style={{ fontSize: 20, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] }}>
                {totalHours.toFixed(1)} hrs
              </Text>
              <Text style={{ fontSize: 10.5, color: colors.textSubtle }}>
                {records.length} {_t("claims")}
              </Text>
            </View>
            <View style={{ flex: 1, padding: 10, borderRadius: 10, backgroundColor: colors.accentBg, gap: 2 }}>
              <Text style={{ fontSize: 10.5, fontWeight: '700', color: colors.accent, textTransform: 'uppercase' }}>
                {_t("Approved Payout")}
              </Text>
              <Text style={{ fontSize: 20, fontWeight: '800', color: colors.accent, fontVariant: ['tabular-nums'] }} numberOfLines={1} adjustsFontSizeToFit>
                {formatMoney(approvedPayout + paidPayout, currency)}
              </Text>
              <Text style={{ fontSize: 10.5, color: colors.textMuted }}>
                {formatMoney(paidPayout, currency)} {_t("paid")}
              </Text>
            </View>
          </View>
        </Card>

        {/* Filter Chips */}
        <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7 }}>
          {OT_STATUSES.map((st) => {
            const active = statusFilter === st;
            return (
              <TouchableOpacity
                key={st}
                activeOpacity={0.8}
                onPress={() => setStatusFilter(st)}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                  paddingHorizontal: 13,
                  paddingVertical: 7,
                  borderRadius: 999,
                  backgroundColor: active ? colors.accent : colors.card,
                  borderWidth: 1,
                  borderColor: active ? colors.accent : colors.border,
                }}
              >
                <Text style={{ fontSize: 12, fontWeight: '700', color: active ? '#ffffff' : colors.textMuted }}>
                  {st}
                </Text>
                {st === 'Pending' && pendingCount > 0 ? (
                  <View style={{ paddingHorizontal: 6, paddingVertical: 1, borderRadius: 999, backgroundColor: active ? 'rgba(255,255,255,0.22)' : colors.dangerBg }}>
                    <Text style={{ fontSize: 10, fontWeight: '800', color: active ? '#ffffff' : colors.danger, fontVariant: ['tabular-nums'] }}>
                      {pendingCount}
                    </Text>
                  </View>
                ) : null}
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        <SearchBar
          value={search}
          onChangeText={setSearch}
          placeholder={_t("Search employee, code, reason...")}
          speechFieldId="overtime-admin-search"
        />

        {isAdmin && selectedIds.length > 0 ? (
          <Card style={{ flexDirection: 'row', gap: 8, alignItems: 'center', backgroundColor: colors.infoBg }}>
            <Text style={{ flex: 1, fontSize: 12, fontWeight: '700', color: colors.text }}>
              {selectedIds.length} {_t("selected")}
            </Text>
            <Button
              title={_t("Approve All")}
              style={{ height: 32, paddingHorizontal: 10, backgroundColor: colors.accent }}
              onPress={() => handleDecision(selectedIds, 'approve')}
            />
            <Button
              title={_t("Reject All")}
              variant="danger"
              style={{ height: 32, paddingHorizontal: 10 }}
              onPress={() => handleDecision(selectedIds, 'reject')}
            />
          </Card>
        ) : null}

        {filteredRecords.length === 0 ? (
          <Card>
            <Text style={{ textAlign: 'center', fontSize: 13, color: colors.textMuted, paddingVertical: 20 }}>
              {_t("No overtime claims found for")} {MONTH_NAMES[month - 1]} {year}.
            </Text>
          </Card>
        ) : (
          filteredRecords.map((r) => {
            const isSelected = selectedIds.includes(r.id);
            const canSelect = isAdmin && r.status === 'Pending';
            const empName = r.employee_name || `Claim #${r.id}`;
            const initials = empName
              .split(/\s+/)
              .map((p: string) => p.charAt(0))
              .join('')
              .slice(0, 2)
              .toUpperCase() || 'OT';
            return (
              <Card key={String(r.id)} style={{ gap: 10, padding: 14 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  {canSelect ? (
                    <TouchableOpacity onPress={() => toggleSelect(r.id)}>
                      {isSelected ? <CheckSquare size={18} color={colors.accent} /> : <Square size={18} color={colors.textSubtle} />}
                    </TouchableOpacity>
                  ) : null}
                  <View
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 12,
                      backgroundColor: colors.cardMuted,
                      borderWidth: 1,
                      borderColor: colors.border,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Text style={{ fontSize: 13, fontWeight: '800', color: colors.text }}>{initials}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>{empName}</Text>
                    <Text style={{ fontSize: 11.5, color: colors.textMuted, marginTop: 1 }}>
                      {r.department_name || 'Staff'} • {r.date}
                    </Text>
                  </View>
                  <Badge
                    label={r.status}
                    tone={r.status === 'Approved' ? 'accent' : r.status === 'Rejected' ? 'danger' : getStatusTone(r.status)}
                  />
                </View>

                {/* Shift Reason & Telemetry Sub-box */}
                {(r.reason || r.reviewer_notes) ? (
                  <View style={{ padding: 10, borderRadius: 10, backgroundColor: colors.cardMuted, gap: 2 }}>
                    <Text style={{ fontSize: 10, fontWeight: '700', color: colors.textSubtle, textTransform: 'uppercase' }}>
                      {_t("Shift Reason")}
                    </Text>
                    <Text style={{ fontSize: 12, color: colors.textMuted }}>{r.reason || r.reviewer_notes}</Text>
                  </View>
                ) : null}

                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                    <Clock size={13} color={colors.textSubtle} />
                    <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.text, fontVariant: ['tabular-nums'] }}>
                      {r.overtime_hours} {_t("hrs logged")} ({r.ot_multiplier || 1.5}x)
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={{ fontSize: 10, color: colors.textSubtle }}>{_t("Est. Payout")}</Text>
                    <Text style={{ fontSize: 15, fontWeight: '800', color: colors.accent, fontVariant: ['tabular-nums'] }}>
                      {formatMoney(r.payout_amount, currency)}
                    </Text>
                  </View>
                </View>

                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', paddingTop: 6, borderTopWidth: 1, borderTopColor: colors.borderSubtle }}>
                  {isAdmin && r.status === 'Pending' ? (
                    <>
                      <TouchableOpacity
                        activeOpacity={0.8}
                        onPress={() => handleDecision([r.id], 'reject')}
                        style={{
                          flex: 1,
                          height: 36,
                          borderRadius: 9,
                          borderWidth: 1,
                          borderColor: colors.danger,
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 5,
                        }}
                      >
                        <X size={13} color={colors.danger} />
                        <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.danger }}>{_t("Reject")}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        activeOpacity={0.85}
                        onPress={() => handleDecision([r.id], 'approve')}
                        style={{
                          flex: 1,
                          height: 36,
                          borderRadius: 9,
                          backgroundColor: colors.accent,
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 5,
                        }}
                      >
                        <Check size={13} color="#ffffff" />
                        <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#ffffff' }}>{_t("Approve")}</Text>
                      </TouchableOpacity>
                    </>
                  ) : null}
                  {isAdmin && r.status !== 'Paid' ? (
                    <Button
                      title={_t("Adjust")}
                      variant="outline"
                      style={{ height: 36, paddingHorizontal: 10 }}
                      icon={<SlidersHorizontal size={12} color={colors.text} />}
                      onPress={() => {
                        setAdjustRecord(r);
                        setAdjustForm({
                          overtime_hours: String(r.overtime_hours || 0),
                          ot_multiplier: String(r.ot_multiplier || 1.5),
                          hourly_rate: String(r.hourly_rate || 0),
                          reviewer_notes: r.reviewer_notes || '',
                        });
                      }}
                    />
                  ) : null}
                  {r.status !== 'Paid' ? (
                    <TouchableOpacity onPress={() => handleDelete(r)} style={{ padding: 6 }}>
                      <Trash2 size={15} color={colors.danger} />
                    </TouchableOpacity>
                  ) : null}
                </View>
              </Card>
            );
          })
        )}
      </ScrollView>

      {/* Claim / Log OT Modal */}
      <KeyboardModal visible={applyOpen} onRequestClose={() => setApplyOpen(false)}>
          <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '88%', paddingBottom: 24, gap: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{_t("Claim / Log Overtime")}</Text>
              <TouchableOpacity onPress={() => setApplyOpen(false)}>
                <X size={20} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10, paddingBottom: 16 }}>
              {isAdmin && eligibleEmployees.length > 0 ? (
                <>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted }}>{_t("ELIGIBLE EMPLOYEE *")}</Text>
                  <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                    {eligibleEmployees.map((e) => {
                      const elig = employeeEligibility[e.id];
                      const multLabel = elig?.effective_standard_multiplier ? ` (${Number(elig.effective_standard_multiplier)}x)` : '';
                      return (
                        <Button
                          key={e.id}
                          title={`${e.first_name} ${e.last_name}${multLabel}`}
                          variant={applyForm.employee_id === String(e.id) ? 'primary' : 'outline'}
                          style={{ height: 30, paddingHorizontal: 10 }}
                          onPress={() => setApplyForm((p) => ({ ...p, employee_id: String(e.id) }))}
                        />
                      );
                    })}
                  </ScrollView>
                  {applyForm.employee_id && employeeEligibility[applyForm.employee_id]?.effective_standard_multiplier ? (
                    <Text style={{ fontSize: 11.5, color: colors.warning, fontWeight: '600' }}>
                      {_t("Active rate:")} {Number(employeeEligibility[applyForm.employee_id].effective_standard_multiplier)}x {_t("weekday")} /{' '}
                      {Number(employeeEligibility[applyForm.employee_id].effective_weekend_multiplier || 2)}x {_t("weekend")}
                      {employeeEligibility[applyForm.employee_id].ot_hourly_rate_override
                        ? ` · ${currency}${employeeEligibility[applyForm.employee_id].ot_hourly_rate_override}/hr`
                        : ''}
                    </Text>
                  ) : null}
                </>
              ) : isAdmin && employees.length > 0 ? (
                <Text style={{ fontSize: 12, color: colors.danger }}>
                  {_t("No employees currently match Overtime Policy eligibility rules.")}
                </Text>
              ) : null}

              <DatePickerField
                label={_t("Date *")}
                value={applyForm.date}
                onChange={(v) => setApplyForm((p) => ({ ...p, date: v }))}
              />
              <FieldInput
                label={_t("Overtime Hours *")}
                value={applyForm.overtime_hours}
                onChangeText={(v) => setApplyForm((p) => ({ ...p, overtime_hours: v }))}
                keyboardType="decimal-pad"
              />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <TimePickerField
                    label={_t("Clock In (optional)")}
                    value={applyForm.clock_in}
                    includeSeconds
                    clearable
                    onChange={(v) => setApplyForm((p) => ({ ...p, clock_in: v }))}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <TimePickerField
                    label={_t("Clock Out (optional)")}
                    value={applyForm.clock_out}
                    includeSeconds
                    clearable
                    onChange={(v) => setApplyForm((p) => ({ ...p, clock_out: v }))}
                  />
                </View>
              </View>
              <FieldInput
                label={_t("Reason / Project Context")}
                value={applyForm.reason}
                onChangeText={(v) => setApplyForm((p) => ({ ...p, reason: v }))}
                multiline
              />
              {isAdmin ? (
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>{_t("Auto-Approve Claim")}</Text>
                  <Switch
                    value={applyForm.auto_approve}
                    onValueChange={(v) => setApplyForm((p) => ({ ...p, auto_approve: v }))}
                  />
                </View>
              ) : null}
              <Button title={_t("Submit OT Claim")} loading={saving} onPress={handleClaimSubmit} />
            </ScrollView>
          </Card>
      </KeyboardModal>

      {/* Adjust Hours / Rates Modal */}
      <KeyboardModal visible={Boolean(adjustRecord)} onRequestClose={() => setAdjustRecord(null)} align="center">
          <Card style={{ maxHeight: '90%', gap: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{_t("Adjust Overtime Payout")}</Text>
              <TouchableOpacity onPress={() => setAdjustRecord(null)}>
                <X size={18} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10 }}>
              <FieldInput
                label={_t("Approved OT Hours")}
                value={adjustForm.overtime_hours}
                onChangeText={(v) => setAdjustForm((p) => ({ ...p, overtime_hours: v }))}
                keyboardType="decimal-pad"
              />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <FieldInput
                    label={_t("Multiplier (e.g. 1.5x)")}
                    value={adjustForm.ot_multiplier}
                    onChangeText={(v) => setAdjustForm((p) => ({ ...p, ot_multiplier: v }))}
                    keyboardType="decimal-pad"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <FieldInput
                    label={_t("Hourly Rate")}
                    value={adjustForm.hourly_rate}
                    onChangeText={(v) => setAdjustForm((p) => ({ ...p, hourly_rate: v }))}
                    keyboardType="decimal-pad"
                  />
                </View>
              </View>
              <FieldInput
                label={_t("Reviewer Notes")}
                value={adjustForm.reviewer_notes}
                onChangeText={(v) => setAdjustForm((p) => ({ ...p, reviewer_notes: v }))}
              />
              <Text style={{ fontSize: 13, fontWeight: '700', color: colors.success }}>
                {_t("Estimated Payout:")}{' '}
                {formatMoney(
                  (parseFloat(adjustForm.overtime_hours) || 0) *
                    (parseFloat(adjustForm.ot_multiplier) || 1.5) *
                    (parseFloat(adjustForm.hourly_rate) || 0),
                  currency
                )}
              </Text>
              <Button title={_t("Save Adjustment")} loading={saving} onPress={handleAdjustSubmit} />
            </ScrollView>
          </Card>
      </KeyboardModal>

      {/* OT Rules Modal */}
      <KeyboardModal visible={settingsOpen} onRequestClose={() => setSettingsOpen(false)} align="center">
          <Card style={{ maxHeight: '90%', gap: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{_t("Overtime Rules & Multipliers")}</Text>
              <TouchableOpacity onPress={() => setSettingsOpen(false)}>
                <X size={18} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10 }}>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <FieldInput
                    label={_t("Daily Threshold (hrs)")}
                    value={otSettings.overtime_threshold}
                    onChangeText={(v) => setOtSettings((p) => ({ ...p, overtime_threshold: v }))}
                    keyboardType="decimal-pad"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <FieldInput
                    label={_t("Min Minutes")}
                    value={otSettings.ot_min_minutes}
                    onChangeText={(v) => setOtSettings((p) => ({ ...p, ot_min_minutes: v }))}
                    keyboardType="numeric"
                  />
                </View>
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <FieldInput
                    label={_t("Weekday Multiplier")}
                    value={otSettings.ot_standard_multiplier}
                    onChangeText={(v) => setOtSettings((p) => ({ ...p, ot_standard_multiplier: v }))}
                    keyboardType="decimal-pad"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <FieldInput
                    label={_t("Weekend/Holiday")}
                    value={otSettings.ot_weekend_holiday_multiplier}
                    onChangeText={(v) => setOtSettings((p) => ({ ...p, ot_weekend_holiday_multiplier: v }))}
                    keyboardType="decimal-pad"
                  />
                </View>
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <FieldInput
                    label={_t("Max Daily OT (hrs)")}
                    value={otSettings.max_daily_ot_hours}
                    onChangeText={(v) => setOtSettings((p) => ({ ...p, max_daily_ot_hours: v }))}
                    keyboardType="decimal-pad"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <FieldInput
                    label={_t("Monthly Cap (hrs)")}
                    value={otSettings.max_monthly_ot_hours}
                    onChangeText={(v) => setOtSettings((p) => ({ ...p, max_monthly_ot_hours: v }))}
                    keyboardType="decimal-pad"
                  />
                </View>
              </View>
              {[
                { key: 'ot_enabled', label: 'Enable Overtime Module' },
                { key: 'allow_self_claim', label: 'Allow Employee Self-Claim' },
                { key: 'exclude_probation', label: 'Block Probation Employees' },
                { key: 'exclude_vendor_contractors', label: 'Block Vendor / Contractor Staff' },
              ].map((sw) => (
                <View key={sw.key} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ fontSize: 12.5, fontWeight: '600', color: colors.text, flex: 1 }}>{_t(sw.label)}</Text>
                  <Switch
                    value={Boolean((otSettings as any)[sw.key])}
                    onValueChange={(v) => setOtSettings((p) => ({ ...p, [sw.key]: v }))}
                  />
                </View>
              ))}
              <View style={{ gap: 6 }}>
                <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.textMuted }}>{_t('Eligible Employment Types')}</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {['Full-time', 'Part-time', 'Contract', 'Intern'].map((tName) => {
                    const list = (otSettings.allowed_employment_types || '').split(',').map((x) => x.trim()).filter(Boolean);
                    const active = list.some((x) => x.toLowerCase() === tName.toLowerCase());
                    return (
                      <TouchableOpacity
                        key={tName}
                        onPress={() => {
                          const next = active ? list.filter((x) => x.toLowerCase() !== tName.toLowerCase()) : [...list, tName];
                          setOtSettings((p) => ({ ...p, allowed_employment_types: next.join(',') }));
                        }}
                        style={{
                          paddingHorizontal: 10,
                          paddingVertical: 5,
                          borderRadius: 999,
                          borderWidth: 1,
                          borderColor: active ? colors.accent : colors.border,
                          backgroundColor: active ? colors.accent : 'transparent',
                        }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: '700', color: active ? '#ffffff' : colors.text }}>{tName}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
              <Button title={_t("Save OT Policy & Rules")} loading={saving} onPress={handleSaveRules} />
            </ScrollView>
          </Card>
      </KeyboardModal>
    </View>
  );
}
