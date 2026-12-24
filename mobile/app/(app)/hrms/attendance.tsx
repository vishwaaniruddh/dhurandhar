import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  Modal,
  TextInput,
  Linking,
} from 'react-native';
import {
  Server,
  Activity,
  CheckCircle2,
  Save,
  Calendar,
  Settings,
  Upload,
  Plus,
  Edit2,
  Trash2,
  RefreshCw,
  Zap,
  ChevronLeft,
  ChevronRight,
  Copy,
  Users,
  Clock,
  MessageSquare,
  X,
} from 'lucide-react-native';
import { apiFetch, getDefaultApiBaseUrl } from '../../../src/api/client';
import { useTheme } from '../../../src/context/ThemeContext';
import { useAuth } from '../../../src/context/AuthContext';
import { Card, Badge, Button, FieldInput, KpiCard, SearchBar } from '../../../src/components/ui/Primitives';
import { TimePickerField } from '../../../src/components/ui/DateTimePickerField';
import {
  ATTENDANCE_STATUSES,
  MONTH_NAMES,
  getLocalDateString,
  getStatusTone,
} from '../../../src/constants/hrms';
import {
  AttendanceSettingsModal,
  BiometricDeviceModal,
  SimulatePunchModal,
  AttendanceCsvImportModal,
} from '../../../src/components/hrms/AttendanceModals';
import { confirmAction, notify, shareTextOrCopy } from '../../../src/utils/feedback';
import { useI18n } from '../../../src/i18n/I18nContext';
import { PunchModal, PunchOfficeInfo, PunchPolicyInfo } from '../../../src/components/hrms/PunchModal';
import { RegularizationRequestsTab } from '../../../src/components/hrms/RegularizationRequestsTab';

type MainTab = 'roster' | 'calendar' | 'requests' | 'biometric' | 'punches' | 'cloud';

interface RowAttEntry {
  status: string;
  work_mode?: string;
  office_name?: string;
  clock_in: string;
  clock_out: string;
  clock_in_distance_m?: number | null;
  working_hours?: number | null;
  remarks: string;
  source?: string;
  marked_by_name?: string;
  marked_at?: string;
  punch_device?: string;
}

const MOBILE_SOURCE_LABELS: Record<string, string> = {
  mobile_app: 'Mobile App',
  web_self_punch: 'Web Self-Punch',
  mobile_roster: 'Mobile Roster',
  web_roster: 'Web Roster',
  excel_import: 'Excel Import',
  biometric_sync: 'Biometric',
  biometric_sim: 'Bio Sim',
  regularization: 'Regularized',
  notification_validate: 'Alert Validate',
};

function formatMobileSourceSummary(entry: RowAttEntry): string | null {
  if (!entry?.status) return null;
  const key = String(entry.source || '').trim().toLowerCase();
  const label = key && MOBILE_SOURCE_LABELS[key] ? MOBILE_SOURCE_LABELS[key] : 'Manual';
  const parts = [label];
  if (entry.marked_by_name) parts.push(`by ${entry.marked_by_name}`);
  if (entry.punch_device && entry.punch_device !== 'Web Browser') parts.push(entry.punch_device);
  return parts.join(' · ');
}

export default function HRMSAttendanceScreen() {
  const { t: _t } = useI18n();
  const { colors } = useTheme();
  const { user } = useAuth();
  const isAdmin = ['Admin', 'Manager', 'Superadmin'].includes(user?.role || '');
  const apiBase = getDefaultApiBaseUrl();

  const [subTab, setSubTab] = useState<MainTab>('roster');
  const [selectedDate, setSelectedDate] = useState(getLocalDateString());
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('All');

  const [employees, setEmployees] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [attMap, setAttMap] = useState<Record<number, RowAttEntry>>({});
  const [savedAttMap, setSavedAttMap] = useState<Record<number, RowAttEntry>>({});
  const [myTodayRecord, setMyTodayRecord] = useState<any>(null);
  const [myEmpId, setMyEmpId] = useState<number | null>(null);
  const [myOffice, setMyOffice] = useState<PunchOfficeInfo | null>(null);
  const [attPolicy, setAttPolicy] = useState<PunchPolicyInfo | null>(null);
  const [myWfhApprovedToday, setMyWfhApprovedToday] = useState(false);
  const [pendingReqCount, setPendingReqCount] = useState(0);
  const [prefillRequest, setPrefillRequest] = useState<{ key: number; request_type: 'Regularization' | 'WFH' } | null>(null);
  const [punchModalOpen, setPunchModalOpen] = useState(false);
  const [punchKind, setPunchKind] = useState<'in' | 'out'>('in');

  // Calendar state
  const [calMonth, setCalMonth] = useState(new Date().getMonth() + 1);
  const [calYear, setCalYear] = useState(new Date().getFullYear());
  const [calEmpId, setCalEmpId] = useState<string>('me');
  const [calRecords, setCalRecords] = useState<any[]>([]);
  const [selectedCalDay, setSelectedCalDay] = useState<string | null>(null);

  // Biometric Hub & Logs
  const [devices, setDevices] = useState<any[]>([]);
  const [summary, setSummary] = useState<any>({});
  const [logs, setLogs] = useState<any[]>([]);
  const [logSearch, setLogSearch] = useState('');
  const [logStatusFilter, setLogStatusFilter] = useState('All');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [expandedEmpId, setExpandedEmpId] = useState<number | null>(null);
  const [waReportOpen, setWaReportOpen] = useState(false);
  const [waReportLoading, setWaReportLoading] = useState(false);
  const [waReportText, setWaReportText] = useState('');

  const handleOpenWaReport = async () => {
    setWaReportOpen(true);
    setWaReportLoading(true);
    try {
      const res = await apiFetch(`/hrms/attendance?action=daily_report&date=${encodeURIComponent(selectedDate)}`);
      if (res?.success && res?.data?.whatsapp_text) {
        setWaReportText(String(res.data.whatsapp_text));
      } else {
        setWaReportText('');
        notify(_t('Error'), res?.error || _t('Could not load daily HR report.'));
      }
    } catch {
      notify(_t('Error'), _t('Network error loading daily HR report.'));
    } finally {
      setWaReportLoading(false);
    }
  };

  const shiftSelectedDate = (deltaDays: number) => {
    const parts = selectedDate.split('-').map((n) => parseInt(n, 10));
    const base =
      parts.length === 3 && !parts.some(Number.isNaN)
        ? new Date(parts[0], parts[1] - 1, parts[2])
        : new Date();
    base.setDate(base.getDate() + deltaDays);
    setSelectedDate(getLocalDateString(base));
  };

  // Modals
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [deviceModalOpen, setDeviceModalOpen] = useState(false);
  const [editingDevice, setEditingDevice] = useState<any>(null);
  const [simulateOpen, setSimulateOpen] = useState(false);

  const loadCalendar = useCallback(async () => {
    try {
      const targetEmp = isAdmin
        ? calEmpId === 'me'
          ? (myEmpId ? String(myEmpId) : 'me')
          : calEmpId
        : 'me';
      const query =
        targetEmp && targetEmp !== 'me'
          ? `/hrms/attendance?employee_id=${targetEmp}&month=${calMonth}&year=${calYear}`
          : `/hrms/attendance?employee_id=me&month=${calMonth}&year=${calYear}`;
      const res = await apiFetch(query);
      if (res.success && Array.isArray(res.data)) setCalRecords(res.data);
    } catch {
      // ignore
    }
  }, [isAdmin, calEmpId, myEmpId, calMonth, calYear]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const todayStr = getLocalDateString();
      const attRes = await apiFetch(`/hrms/attendance?date=${selectedDate}`).catch(() => ({ success: false }));
      if (attRes?.success && Array.isArray(attRes.data)) {
        const m: Record<number, RowAttEntry> = {};
        attRes.data.forEach((a: any) => {
          m[a.employee_id] = {
            status: a.status,
            work_mode: a.work_mode || '',
            office_name: a.office_name || '',
            clock_in: a.clock_in || '',
            clock_out: a.clock_out || '',
            clock_in_distance_m: a.clock_in_distance_m ?? null,
            working_hours: a.working_hours ?? null,
            remarks: a.remarks || '',
            source: a.source || '',
            marked_by_name: a.marked_by_name || '',
            marked_at: a.marked_at || a.updated_at || a.created_at || '',
            punch_device: a.punch_device || '',
          };
        });
        setAttMap(m);
        setSavedAttMap(m);
        if (!isAdmin) {
          setMyTodayRecord(attRes.data[0] || null);
        }
      }

      const dashUrl = isAdmin ? `/hrms/dashboard?date=${todayStr}` : `/hrms/dashboard?date=${todayStr}&ess=1`;
      apiFetch(dashUrl)
        .then((dRes) => {
          if (dRes?.success && dRes.data) {
            if (dRes.data.my_office !== undefined) setMyOffice(dRes.data.my_office || null);
            if (dRes.data.attendance_policy) setAttPolicy(dRes.data.attendance_policy);
            if (dRes.data.my_wfh_approved_today !== undefined) setMyWfhApprovedToday(Boolean(dRes.data.my_wfh_approved_today));
            if (!isAdmin && dRes.data.my_attendance) setMyTodayRecord(dRes.data.my_attendance);
          }
        })
        .catch(() => {});

      apiFetch(`/hrms/attendance/regularizations${isAdmin ? '' : '?ess=1'}`)
        .then((rRes) => {
          if (rRes?.success && rRes.summary) {
            setPendingReqCount(Number(rRes.summary.pending_count || 0));
          }
        })
        .catch(() => {});

      if (isAdmin) {
        const [empRes, depRes, dRes, sRes, lRes] = await Promise.all([
          apiFetch('/hrms/employees?status=Active').catch(() => ({ success: false })),
          apiFetch('/hrms/departments').catch(() => ({ success: false })),
          apiFetch('/hrms/biometric-devices').catch(() => ({ success: false })),
          apiFetch('/hrms/biometric-devices?action=summary').catch(() => ({ success: false })),
          apiFetch('/hrms/biometric-devices?action=punch_logs&limit=50').catch(() => ({ success: false })),
        ]);
        let foundMyId: number | null = null;
        if (empRes?.success && Array.isArray(empRes.data)) {
          setEmployees(empRes.data);
          const emailLower = (user?.email || '').trim().toLowerCase();
          const matched = empRes.data.find(
            (e: any) =>
              (user?.id && Number(e.user_id) === Number(user.id)) ||
              (emailLower && e.email && String(e.email).trim().toLowerCase() === emailLower)
          );
          if (matched?.id) {
            foundMyId = Number(matched.id);
          }
          setMyEmpId(foundMyId);
          if (calEmpId === 'me' && foundMyId) {
            setCalEmpId(String(foundMyId));
          } else if (calEmpId === 'me' && empRes.data[0]?.id) {
            setCalEmpId(String(empRes.data[0].id));
          }
        }
        const myAttUrl = foundMyId
          ? `/hrms/attendance?employee_id=${foundMyId}&date=${todayStr}`
          : `/hrms/attendance?employee_id=me&date=${todayStr}`;
        const myAttRes = await apiFetch(myAttUrl).catch(() => null);
        setMyTodayRecord(myAttRes?.success && Array.isArray(myAttRes.data) ? myAttRes.data[0] || null : null);
        if (depRes?.success && Array.isArray(depRes.data)) setDepartments(depRes.data);
        if (dRes?.success && Array.isArray(dRes.data)) setDevices(dRes.data);
        if (sRes?.success && sRes.data) setSummary(sRes.data);
        if (lRes?.success && Array.isArray(lRes.data)) setLogs(lRes.data);
      }
    } finally {
      setLoading(false);
    }
  }, [selectedDate, isAdmin, calEmpId, user?.id, user?.email]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (!isAdmin || subTab === 'calendar') {
      loadCalendar();
    }
  }, [isAdmin, subTab, loadCalendar]);

  const filteredEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter((e) => {
      if (deptFilter !== 'All' && String(e.department_id) !== deptFilter) return false;
      if (!q) return true;
      return `${e.first_name || ''} ${e.last_name || ''} ${e.emp_code || ''} ${e.department_name || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [employees, search, deptFilter]);

  const rosterStats = useMemo(() => {
    let present = 0;
    let late = 0;
    let halfDay = 0;
    let absent = 0;
    let onLeave = 0;
    let unmarked = 0;
    filteredEmployees.forEach((e) => {
      const st = attMap[e.id]?.status;
      if (!st) unmarked++;
      else if (st === 'Present') present++;
      else if (st === 'Late') late++;
      else if (st === 'Half-Day') halfDay++;
      else if (st === 'Absent') absent++;
      else if (st === 'On Leave') onLeave++;
    });
    return { total: filteredEmployees.length, present, late, halfDay, absent, onLeave, unmarked };
  }, [filteredEmployees, attMap]);

  const updateRowField = (empId: number, patch: Partial<RowAttEntry>) => {
    setAttMap((prev) => ({
      ...prev,
      [empId]: {
        status: prev[empId]?.status || 'Present',
        clock_in: prev[empId]?.clock_in || '',
        clock_out: prev[empId]?.clock_out || '',
        working_hours: prev[empId]?.working_hours ?? null,
        remarks: prev[empId]?.remarks || '',
        ...patch,
      },
    }));
  };

  const handleMarkAll = (status: 'Present' | 'Absent') => {
    setAttMap((prev) => {
      const next = { ...prev };
      filteredEmployees.forEach((e) => {
        next[e.id] = {
          ...(next[e.id] || { clock_in: '', clock_out: '', remarks: '' }),
          status,
        };
      });
      return next;
    });
  };

  const handleSaveAttendance = async () => {
    const normTime = (v?: string) => String(v || '').trim().slice(0, 5);
    // Only save employees that have an explicit status AND actually changed (preserve App/Biometric rows!)
    const entries = employees
      .filter((emp) => {
        const cur = attMap[emp.id];
        if (!cur || !String(cur.status || '').trim()) return false;
        const prev = savedAttMap[emp.id];
        if (!prev) return true;
        return (
          String(prev.status || '') !== String(cur.status || '') ||
          normTime(prev.clock_in) !== normTime(cur.clock_in) ||
          normTime(prev.clock_out) !== normTime(cur.clock_out) ||
          String(prev.remarks || '').trim() !== String(cur.remarks || '').trim()
        );
      })
      .map((emp) => ({
        employee_id: emp.id,
        status: attMap[emp.id].status,
        clock_in: attMap[emp.id].clock_in || null,
        clock_out: attMap[emp.id].clock_out || null,
        working_hours: attMap[emp.id].working_hours ?? null,
        remarks: attMap[emp.id].remarks || '',
      }));

    if (entries.length === 0) {
      notify(_t("Nothing to Save"), _t("No attendance changes to save."));
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch('/hrms/attendance', {
        method: 'POST',
        body: JSON.stringify({ entries, date: selectedDate, source: 'mobile_roster' }),
      });
      if (res.success) {
        notify(_t("Saved"), res.message || 'Attendance saved.');
        loadData();
      } else {
        notify(_t("Error"), res.error || 'Could not save attendance.');
      }
    } finally {
      setSaving(false);
    }
  };

  const openPunchModal = (kind: 'in' | 'out') => {
    setPunchKind(kind);
    setPunchModalOpen(true);
  };

  const handleTestPing = async (device: any) => {
    const res = await apiFetch('/hrms/biometric-devices?action=test_ping', {
      method: 'POST',
      body: JSON.stringify({ device_id: device.id }),
    });
    notify(res.success ? 'Online' : 'Offline', res.message || res.error || 'Checked');
    loadData();
  };

  const handleSyncNow = async (device: any) => {
    const res = await apiFetch('/hrms/biometric-devices?action=sync_now', {
      method: 'POST',
      body: JSON.stringify({ device_id: device.id }),
    });
    notify(res.success ? 'Synced' : 'Error', res.message || res.error || 'Sync attempted.');
    loadData();
  };

  const handleDeleteDevice = async (device: any) => {
    const ok = await confirmAction(_t("Deactivate Terminal"), `Deactivate "${device.device_name}"?`, 'Deactivate', true);
    if (!ok) return;
    const res = await apiFetch(`/hrms/biometric-devices?id=${device.id}`, { method: 'DELETE' });
    if (res.success) {
      notify(_t("Removed"), res.message || 'Device deactivated.');
      loadData();
    } else {
      notify(_t("Error"), res.error || 'Failed.');
    }
  };

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return logs.filter((l) => {
      if (logStatusFilter !== 'All' && l.sync_status !== logStatusFilter) return false;
      if (!q) return true;
      return `${l.employee_name || ''} ${l.emp_code || ''} ${l.biometric_user_id || ''} ${l.device_name || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [logs, logSearch, logStatusFilter]);

  const enrollPct =
    summary.total_employees > 0
      ? Math.round(((summary.enrolled_employees || 0) / summary.total_employees) * 100)
      : 0;
  const monthPresentCount = calRecords.filter((r) => ['Present', 'Late', 'Half-Day'].includes(r.status)).length;
  const monthLeaveCount = calRecords.filter((r) => r.status === 'On Leave').length;
  const monthHours = calRecords.reduce((sum, r) => sum + (Number(r.working_hours) || 0), 0);
  const averageHours = calRecords.length ? (monthHours / calRecords.length).toFixed(1) : '0.0';

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {/* Sub-navigation Tabs */}
      <View style={{ backgroundColor: colors.card, borderBottomWidth: 1, borderBottomColor: colors.border }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ padding: 10, gap: 6 }}>
          <Button
            title={isAdmin ? _t("Daily Roster") : _t("My Attendance")}
            variant={subTab === 'roster' ? 'primary' : 'outline'}
            style={{ height: 32, paddingHorizontal: 12 }}
            onPress={() => setSubTab('roster')}
          />
          <Button
            title={isAdmin ? _t("Timesheet Calendar") : _t("Calendar")}
            variant={subTab === 'calendar' ? 'primary' : 'outline'}
            style={{ height: 32, paddingHorizontal: 12 }}
            onPress={() => setSubTab('calendar')}
          />
          <Button
            title={pendingReqCount > 0 ? `${_t("Requests / WFH")} (${pendingReqCount})` : _t("Requests / WFH")}
            variant={subTab === 'requests' ? 'primary' : 'outline'}
            style={{ height: 32, paddingHorizontal: 12 }}
            onPress={() => setSubTab('requests')}
          />
          {isAdmin ? (
            <>
              <Button
                title={_t("Biometric Hub")}
                variant={subTab === 'biometric' ? 'primary' : 'outline'}
                style={{ height: 32, paddingHorizontal: 12 }}
                onPress={() => setSubTab('biometric')}
              />
              <Button
                title={_t("Punch Stream")}
                variant={subTab === 'punches' ? 'primary' : 'outline'}
                style={{ height: 32, paddingHorizontal: 12 }}
                onPress={() => setSubTab('punches')}
              />
              <Button
                title={_t("ADMS Cloud Setup")}
                variant={subTab === 'cloud' ? 'primary' : 'outline'}
                style={{ height: 32, paddingHorizontal: 12 }}
                onPress={() => setSubTab('cloud')}
              />
            </>
          ) : null}
        </ScrollView>
      </View>

      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: isAdmin && subTab === 'roster' ? 88 : 36 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={loadData} />}
      >
        {/* DAILY ROSTER */}
        {subTab === 'roster' ? (
          isAdmin ? (
            <>
              {/* Stitch #20 Header: Attendance / Live shift & punch telemetry + Date Stepper */}
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
                <View style={{ flex: 1, minWidth: 150 }}>
                  <Text style={{ fontSize: 10.5, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase', color: colors.textSubtle }}>
                    {_t("HRMS Operations")}
                  </Text>
                  <Text style={{ fontSize: 22, fontWeight: '800', color: colors.text, letterSpacing: -0.5, marginTop: 2 }}>
                    {_t("Attendance")}
                  </Text>
                  <Text style={{ fontSize: 11.5, color: colors.textMuted }}>
                    {_t("Live shift & punch telemetry")}
                  </Text>
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <TouchableOpacity
                    onPress={handleOpenWaReport}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 4,
                      backgroundColor: colors.successBg,
                      borderWidth: 1,
                      borderColor: colors.successBorder,
                      borderRadius: 999,
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                    }}
                  >
                    <MessageSquare size={13} color={colors.success} />
                    <Text style={{ fontSize: 11.5, fontWeight: '800', color: colors.success }}>{_t("WA Report")}</Text>
                  </TouchableOpacity>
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
                    <TouchableOpacity onPress={() => shiftSelectedDate(-1)} style={{ padding: 4 }}>
                      <ChevronLeft size={15} color={colors.textMuted} />
                    </TouchableOpacity>
                    <Calendar size={13} color={colors.accent} />
                    <Text style={{ fontSize: 12, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'], paddingHorizontal: 2 }}>
                      {selectedDate}
                    </Text>
                    <TouchableOpacity onPress={() => shiftSelectedDate(1)} style={{ padding: 4 }}>
                      <ChevronRight size={15} color={colors.textMuted} />
                    </TouchableOpacity>
                  </View>
                </View>
              </View>

              {/* Admin / Manager Self Check-In Bar */}
              <Card accentColor={colors.accent} style={{ padding: 12, gap: 6 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Clock size={13} color={colors.accent} />
                      <Text style={{ fontSize: 12, fontWeight: '800', color: colors.text }}>
                        {_t("My Self Check-In")}
                      </Text>
                      <Badge
                        label={myTodayRecord?.status || _t("Not Marked")}
                        tone={myTodayRecord?.status === 'Present' ? 'accent' : getStatusTone(myTodayRecord?.status)}
                      />
                    </View>
                    <Text style={{ fontSize: 11.5, color: colors.textMuted, fontVariant: ['tabular-nums'] }} numberOfLines={1}>
                      {myEmpId === null && !loading
                        ? _t("Link your Employee profile in Team to self-punch.")
                        : `${_t("In:")} ${myTodayRecord?.clock_in || '—'}  •  ${_t("Out:")} ${myTodayRecord?.clock_out || '—'}`}
                    </Text>
                  </View>
                  {myEmpId === null && !loading ? null : !myTodayRecord?.clock_in ? (
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      <Button
                        title={_t("Clock In")}
                        style={{ height: 34, paddingHorizontal: 14, backgroundColor: colors.accent }}
                        onPress={() => openPunchModal('in')}
                      />
                      {myTodayRecord?.status && ['Present', 'Late', 'Half Day', 'Half-Day'].includes(myTodayRecord.status) && !myTodayRecord?.clock_out ? (
                        <Button
                          title={_t("Clock Out")}
                          style={{ height: 34, paddingHorizontal: 14, backgroundColor: colors.text }}
                          onPress={() => openPunchModal('out')}
                        />
                      ) : null}
                    </View>
                  ) : !myTodayRecord?.clock_out ? (
                    <Button
                      title={_t("Clock Out")}
                      style={{ height: 34, paddingHorizontal: 14, backgroundColor: colors.text }}
                      onPress={() => openPunchModal('out')}
                    />
                  ) : (
                    <Badge label={_t("Shift Done")} tone="success" />
                  )}
                </View>
                {myTodayRecord?.work_mode || myOffice ? (
                  <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                    {myTodayRecord?.work_mode ? (
                      <Badge
                        label={myTodayRecord.work_mode === 'wfh' ? _t("WFH") : (myTodayRecord.office_name || _t("Office"))}
                        tone={myTodayRecord.work_mode === 'wfh' ? 'info' : 'accent'}
                      />
                    ) : null}
                    {myOffice && !myTodayRecord?.work_mode ? (
                      <Badge label={`${_t("Office:")} ${myOffice.name}`} tone="neutral" />
                    ) : null}
                  </View>
                ) : null}
              </Card>

              {/* Department Filter Chips */}
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7 }}>
                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={() => setDeptFilter('All')}
                  style={{
                    paddingHorizontal: 13,
                    paddingVertical: 7,
                    borderRadius: 999,
                    backgroundColor: deptFilter === 'All' ? colors.accent : colors.card,
                    borderWidth: 1,
                    borderColor: deptFilter === 'All' ? colors.accent : colors.border,
                  }}
                >
                  <Text style={{ fontSize: 12, fontWeight: '700', color: deptFilter === 'All' ? '#ffffff' : colors.textMuted }}>
                    {_t("All Sites")}
                  </Text>
                </TouchableOpacity>
                {departments.map((d) => {
                  const active = deptFilter === String(d.id);
                  return (
                    <TouchableOpacity
                      key={d.id}
                      activeOpacity={0.8}
                      onPress={() => setDeptFilter(String(d.id))}
                      style={{
                        paddingHorizontal: 13,
                        paddingVertical: 7,
                        borderRadius: 999,
                        backgroundColor: active ? colors.accent : colors.card,
                        borderWidth: 1,
                        borderColor: active ? colors.accent : colors.border,
                      }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '700', color: active ? '#ffffff' : colors.textMuted }}>
                        {d.name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              {/* 4-Cell Attendance KPI Strip */}
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {[
                  { label: 'Present', value: rosterStats.present, dotColor: colors.accent, valueColor: colors.text },
                  { label: 'Late', value: rosterStats.late, dotColor: colors.danger, valueColor: colors.danger },
                  { label: 'Absent', value: rosterStats.absent, dotColor: colors.danger, valueColor: colors.danger },
                  { label: 'On Leave', value: rosterStats.onLeave, dotColor: colors.textSubtle, valueColor: colors.textMuted },
                ].map((cell) => (
                  <Card key={cell.label} style={{ flex: 1, padding: 10, gap: 4, alignItems: 'center' }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: cell.dotColor }} />
                      <Text style={{ fontSize: 10.5, fontWeight: '700', color: colors.textMuted }} numberOfLines={1}>
                        {_t(cell.label)}
                      </Text>
                    </View>
                    <Text style={{ fontSize: 20, fontWeight: '800', color: cell.valueColor, fontVariant: ['tabular-nums'] }}>
                      {cell.value}
                    </Text>
                  </Card>
                ))}
              </View>

              {/* Voice Search Bar */}
              <SearchBar
                value={search}
                onChangeText={setSearch}
                placeholder={_t("Search employee, ID, or department...")}
                speechFieldId="attendance-roster-search"
              />

              {/* Quick Bulk & Operations Bar */}
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7 }}>
                <Button
                  title={_t("Settings")}
                  variant="outline"
                  style={{ height: 32, paddingHorizontal: 10 }}
                  icon={<Settings size={13} color={colors.text} />}
                  onPress={() => setSettingsOpen(true)}
                />
                <Button
                  title={_t("CSV Import")}
                  variant="outline"
                  style={{ height: 32, paddingHorizontal: 10 }}
                  icon={<Upload size={13} color={colors.text} />}
                  onPress={() => setImportOpen(true)}
                />
                <Button
                  title={_t("Mark All Present")}
                  variant="outline"
                  style={{ height: 32, paddingHorizontal: 10 }}
                  onPress={() => handleMarkAll('Present')}
                />
                <Button
                  title={_t("Mark All Absent")}
                  variant="outline"
                  style={{ height: 32, paddingHorizontal: 10 }}
                  onPress={() => handleMarkAll('Absent')}
                />
              </ScrollView>

              {/* Roster Section Header */}
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 2 }}>
                <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.text }}>
                  {_t("Shift Roster")} ({filteredEmployees.length})
                </Text>
                <Text style={{ fontSize: 12, fontWeight: '700', color: colors.danger, fontVariant: ['tabular-nums'] }}>
                  {rosterStats.late + rosterStats.absent + rosterStats.unmarked} {_t("Exceptions")}
                </Text>
              </View>

              {filteredEmployees.map((emp) => {
                const entry = attMap[emp.id] || { status: '', clock_in: '', clock_out: '', remarks: '' };
                const st = entry.status || 'Not Marked';
                const isException = ['Late', 'Absent', 'Half-Day', 'Not Marked'].includes(st);
                const isExpanded = expandedEmpId === emp.id;
                const initials = `${(emp.first_name || '').charAt(0)}${(emp.last_name || '').charAt(0)}`.toUpperCase() || 'E';

                return (
                  <Card
                    key={String(emp.id)}
                    accentColor={isException ? colors.danger : st === 'Present' ? colors.accent : undefined}
                    style={{ gap: 10, padding: 14 }}
                  >
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                      <View
                        style={{
                          width: 40,
                          height: 40,
                          borderRadius: 20,
                          backgroundColor: colors.cardMuted,
                          alignItems: 'center',
                          justifyContent: 'center',
                          borderWidth: 1,
                          borderColor: colors.borderSubtle,
                        }}
                      >
                        <Text style={{ fontSize: 13, fontWeight: '800', color: colors.text }}>{initials}</Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 14.5, fontWeight: '800', color: colors.text }} numberOfLines={1}>
                          {emp.first_name} {emp.last_name}
                        </Text>
                        <Text style={{ fontSize: 11.5, color: colors.textMuted, marginTop: 1 }} numberOfLines={1}>
                          {emp.emp_code} • {emp.department_name || 'General'}
                        </Text>
                        {formatMobileSourceSummary(entry) ? (
                          <Text style={{ fontSize: 10.5, color: colors.textSubtle, marginTop: 2 }} numberOfLines={1}>
                            {formatMobileSourceSummary(entry)}
                            {['Present', 'Late', 'Half-Day', 'Half Day'].includes(st) && !entry.clock_in ? ' • Missing Clock-In' : ''}
                          </Text>
                        ) : null}
                      </View>
                      <Badge
                        label={st}
                        tone={st === 'Present' ? 'accent' : st === 'Late' || st === 'Absent' ? 'danger' : getStatusTone(st)}
                      />
                    </View>

                    {/* Telemetry & Quick Actions Strip */}
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        paddingHorizontal: 10,
                        paddingVertical: 8,
                        borderRadius: 10,
                        backgroundColor: colors.cardMuted,
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                        <Clock size={13} color={colors.textSubtle} />
                        <Text style={{ fontSize: 11.5, fontWeight: '600', color: colors.textMuted }} numberOfLines={1}>
                          {_t("In:")} {entry.clock_in || _t("No Punch")} • {_t("Out:")} {entry.clock_out || '—'}
                          {entry.work_mode ? ` • ${entry.work_mode === 'wfh' ? 'WFH' : 'Office'}` : ''}
                        </Text>
                      </View>
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        {st !== 'Present' ? (
                          <TouchableOpacity
                            activeOpacity={0.8}
                            onPress={() => updateRowField(emp.id, { status: 'Present' })}
                            style={{
                              paddingHorizontal: 10,
                              paddingVertical: 5,
                              borderRadius: 7,
                              backgroundColor: colors.text,
                            }}
                          >
                            <Text style={{ fontSize: 11, fontWeight: '700', color: colors.bg }}>{_t("Mark Present")}</Text>
                          </TouchableOpacity>
                        ) : null}
                        <TouchableOpacity
                          activeOpacity={0.8}
                          onPress={() => setExpandedEmpId(isExpanded ? null : emp.id)}
                          style={{
                            paddingHorizontal: 10,
                            paddingVertical: 5,
                            borderRadius: 7,
                            backgroundColor: colors.accent,
                          }}
                        >
                          <Text style={{ fontSize: 11, fontWeight: '700', color: '#ffffff' }}>
                            {isExpanded ? _t("Done") : _t("Review")}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </View>

                    {isExpanded ? (
                      <View style={{ gap: 8, paddingTop: 4 }}>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                          {ATTENDANCE_STATUSES.map((opt) => (
                            <Button
                              key={opt}
                              title={opt}
                              variant={st === opt ? 'primary' : 'outline'}
                              style={{ height: 30, paddingHorizontal: 10 }}
                              onPress={() => updateRowField(emp.id, { status: opt })}
                            />
                          ))}
                        </ScrollView>

                        <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                          <View style={{ flex: 1 }}>
                            <TimePickerField
                              placeholder={_t("In 09:30")}
                              value={entry.clock_in}
                              includeSeconds
                              clearable
                              compact
                              onChange={(v) => updateRowField(emp.id, { clock_in: v })}
                            />
                          </View>
                          <View style={{ flex: 1 }}>
                            <TimePickerField
                              placeholder={_t("Out 18:30")}
                              value={entry.clock_out}
                              includeSeconds
                              clearable
                              compact
                              onChange={(v) => updateRowField(emp.id, { clock_out: v })}
                            />
                          </View>
                          <View style={{ flex: 1.3 }}>
                            <FieldInput
                              placeholder={_t("Remarks")}
                              value={entry.remarks}
                              onChangeText={(v) => updateRowField(emp.id, { remarks: v })}
                            />
                          </View>
                        </View>
                      </View>
                    ) : null}
                  </Card>
                );
              })}
            </>
          ) : (
            <>
              <View style={{ gap: 3 }}>
                <Text style={{ fontSize: 22, fontWeight: '800', letterSpacing: -0.4, color: colors.text }}>{_t("My attendance")}</Text>
                <Text style={{ fontSize: 12, color: colors.textMuted }}>{_t("Your time and shift details, all together.")}</Text>
              </View>

              <Card accentColor={colors.accent} style={{ gap: 12, padding: 16 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 11, fontWeight: '800', letterSpacing: 0.6, textTransform: 'uppercase', color: colors.textSubtle }}>{_t("Today's shift")}</Text>
                    <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text, marginTop: 3 }}>{_t("You're doing great")}</Text>
                  </View>
                  <Badge label={myTodayRecord?.status || 'Not Marked'} tone={getStatusTone(myTodayRecord?.status)} />
                </View>
                <View style={{ flexDirection: 'row', gap: 9 }}>
                  <View style={{ flex: 1, padding: 11, borderRadius: 12, backgroundColor: colors.cardMuted }}>
                    <Text style={{ fontSize: 11, color: colors.textMuted }}>{_t("Clock in")}</Text>
                    <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text, marginTop: 3 }}>{myTodayRecord?.clock_in || '—'}</Text>
                  </View>
                  <View style={{ flex: 1, padding: 11, borderRadius: 12, backgroundColor: colors.cardMuted }}>
                    <Text style={{ fontSize: 11, color: colors.textMuted }}>{_t("Clock out")}</Text>
                    <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text, marginTop: 3 }}>{myTodayRecord?.clock_out || '—'}</Text>
                  </View>
                </View>
                {myTodayRecord?.work_mode || myOffice ? (
                  <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                    {myTodayRecord?.work_mode ? (
                      <Badge
                        label={myTodayRecord.work_mode === 'wfh' ? _t("Work From Home") : (myTodayRecord.office_name || _t("From Office"))}
                        tone={myTodayRecord.work_mode === 'wfh' ? 'info' : 'accent'}
                      />
                    ) : null}
                    {myOffice && !myTodayRecord?.work_mode ? (
                      <Badge label={`${_t("Office:")} ${myOffice.name}`} tone="neutral" />
                    ) : null}
                  </View>
                ) : null}
                {myTodayRecord?.remarks ? <Text style={{ fontSize: 12, color: colors.textSubtle }}>{myTodayRecord.remarks}</Text> : null}
                {!myTodayRecord?.clock_in ? (
                  <View style={{ gap: 8 }}>
                    <Button title={_t("Clock in now")} onPress={() => openPunchModal('in')} />
                    {myTodayRecord?.status && ['Present', 'Late', 'Half Day', 'Half-Day'].includes(myTodayRecord.status) && !myTodayRecord?.clock_out ? (
                      <Button title={_t("Clock out now")} variant="outline" onPress={() => openPunchModal('out')} />
                    ) : null}
                  </View>
                ) : !myTodayRecord?.clock_out ? (
                  <Button title={_t("Clock out now")} onPress={() => openPunchModal('out')} />
                ) : (
                  <Text style={{ fontSize: 12, fontWeight: '700', color: colors.success }}>{_t("Your shift is complete for today.")}</Text>
                )}
                <Button
                  title={_t("Regularize / Request WFH")}
                  variant="outline"
                  style={{ height: 34 }}
                  onPress={() => {
                    setSubTab('requests');
                    setPrefillRequest({ key: Date.now(), request_type: 'Regularization' });
                  }}
                />
              </Card>

              <View style={{ gap: 8 }}>
                <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>{MONTH_NAMES[calMonth - 1]} {_t("summary")}</Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {[
                    { label: 'Days worked', value: monthPresentCount, tone: colors.success },
                    { label: 'On leave', value: monthLeaveCount, tone: colors.accent },
                    { label: 'Avg. hours', value: averageHours, tone: colors.warning },
                  ].map((item) => (
                    <Card key={item.label} style={{ flex: 1, padding: 11, gap: 3 }}>
                      <Text style={{ fontSize: 10, color: colors.textMuted }}>{_t(item.label)}</Text>
                      <Text style={{ fontSize: 18, fontWeight: '800', color: item.tone }}>{item.value}</Text>
                    </Card>
                  ))}
                </View>
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>{_t("Recent days")}</Text>
                <TouchableOpacity onPress={() => setSubTab('calendar')}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: colors.accent }}>{_t("See month")}</Text>
                </TouchableOpacity>
              </View>
              {calRecords.length === 0 ? (
                <Card><Text style={{ textAlign: 'center', fontSize: 12, color: colors.textMuted, paddingVertical: 14 }}>{_t("Your attendance history will appear here.")}</Text></Card>
              ) : calRecords.slice(0, 5).map((rec, i) => (
                <Card key={String(rec.id || rec.date || i)} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, paddingVertical: 12 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{rec.date}</Text>
                    <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 2 }}>{rec.clock_in || '—'} – {rec.clock_out || '—'}{rec.working_hours ? ` · ${rec.working_hours}h` : ''}</Text>
                  </View>
                  <Badge label={rec.status || 'Recorded'} tone={getStatusTone(rec.status)} />
                </Card>
              ))}
            </>
          )
        ) : null}

        {/* TIMESHEET CALENDAR */}
        {subTab === 'calendar' ? (
          <>
            {isAdmin && employees.length > 0 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {myEmpId ? (
                  <Button
                    title={_t("My Attendance")}
                    variant={calEmpId === String(myEmpId) ? 'primary' : 'outline'}
                    style={{ height: 30, paddingHorizontal: 10 }}
                    onPress={() => setCalEmpId(String(myEmpId))}
                  />
                ) : null}
                {employees.slice(0, 30).map((e) => (
                  <Button
                    key={e.id}
                    title={`${e.first_name} ${e.last_name}`}
                    variant={calEmpId === String(e.id) ? 'primary' : 'outline'}
                    style={{ height: 30, paddingHorizontal: 10 }}
                    onPress={() => setCalEmpId(String(e.id))}
                  />
                ))}
              </ScrollView>
            ) : null}

            <Card style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 10 }}>
              <Button
                title=""
                variant="outline"
                style={{ width: 38, height: 32, paddingHorizontal: 0 }}
                icon={<ChevronLeft size={16} color={colors.text} />}
                onPress={() => {
                  if (calMonth === 1) {
                    setCalMonth(12);
                    setCalYear((y) => y - 1);
                  } else setCalMonth((m) => m - 1);
                }}
              />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Calendar size={15} color={colors.accent} />
                <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>
                  {MONTH_NAMES[calMonth - 1]} {calYear}
                </Text>
              </View>
              <Button
                title=""
                variant="outline"
                style={{ width: 38, height: 32, paddingHorizontal: 0 }}
                icon={<ChevronRight size={16} color={colors.text} />}
                onPress={() => {
                  if (calMonth === 12) {
                    setCalMonth(1);
                    setCalYear((y) => y + 1);
                  } else setCalMonth((m) => m + 1);
                }}
              />
            </Card>

            {(() => {
              const daysInMonth = new Date(calYear, calMonth, 0).getDate();
              const firstWeekday = new Date(calYear, calMonth - 1, 1).getDay();
              const byDate: Record<string, any> = {};
              calRecords.forEach((r) => {
                if (r?.date) byDate[String(r.date).slice(0, 10)] = r;
              });

              const getDayPalette = (status?: string) => {
                const s = (status || '').toLowerCase();
                if (s === 'present') return { bg: colors.successBg, border: colors.successBorder, fg: colors.success, short: 'P' };
                if (s === 'late') return { bg: colors.warningBg, border: colors.warningBorder, fg: colors.warning, short: 'L' };
                if (s === 'half-day' || s === 'half day') return { bg: colors.warningBg, border: colors.warningBorder, fg: colors.warning, short: 'HD' };
                if (s === 'absent') return { bg: colors.dangerBg, border: colors.dangerBorder, fg: colors.danger, short: 'A' };
                if (s === 'on leave' || s === 'leave') return { bg: colors.infoBg, border: colors.infoBorder, fg: colors.info, short: 'LV' };
                return { bg: colors.cardMuted, border: colors.borderSubtle, fg: colors.textSubtle, short: '' };
              };

              const cells: (number | null)[] = [];
              for (let i = 0; i < firstWeekday; i++) cells.push(null);
              for (let d = 1; d <= daysInMonth; d++) cells.push(d);
              while (cells.length % 7 !== 0) cells.push(null);

              const weeks: (number | null)[][] = [];
              for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));

              const selectedRec = selectedCalDay ? byDate[selectedCalDay] : null;

              return (
                <View style={{ gap: 10 }}>
                  <Card style={{ gap: 8, padding: 12 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, marginBottom: 2 }}>
                      {[
                        { label: 'P · Present', fg: colors.success, bg: colors.successBg },
                        { label: 'L · Late', fg: colors.warning, bg: colors.warningBg },
                        { label: 'HD · Half Day', fg: colors.warning, bg: colors.warningBg },
                        { label: 'A · Absent', fg: colors.danger, bg: colors.dangerBg },
                        { label: 'LV · Leave', fg: colors.info, bg: colors.infoBg },
                      ].map((lg) => (
                        <View key={lg.label} style={{ paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, backgroundColor: lg.bg }}>
                          <Text style={{ fontSize: 10, fontWeight: '700', color: lg.fg }}>{lg.label}</Text>
                        </View>
                      ))}
                    </View>

                    <View style={{ flexDirection: 'row', gap: 4 }}>
                      {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((wd) => (
                        <Text key={wd} style={{ flex: 1, textAlign: 'center', fontSize: 10.5, fontWeight: '700', color: colors.textSubtle }}>
                          {wd}
                        </Text>
                      ))}
                    </View>

                    {weeks.map((wk, wi) => (
                      <View key={wi} style={{ flexDirection: 'row', gap: 4 }}>
                        {wk.map((d, di) => {
                          if (!d) return <View key={`e-${di}`} style={{ flex: 1, height: 42 }} />;
                          const dateKey = `${calYear}-${String(calMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
                          const rec = byDate[dateKey];
                          const pal = getDayPalette(rec?.status);
                          const isSelected = selectedCalDay === dateKey;
                          return (
                            <TouchableOpacity
                              key={dateKey}
                              activeOpacity={0.78}
                              onPress={() => setSelectedCalDay(isSelected ? null : dateKey)}
                              style={{
                                flex: 1,
                                height: 44,
                                borderRadius: 8,
                                backgroundColor: pal.bg,
                                borderWidth: isSelected ? 2 : 1,
                                borderColor: isSelected ? colors.accent : pal.border,
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                            >
                              <Text style={{ fontSize: 12, fontWeight: '800', color: colors.text }}>{d}</Text>
                              {pal.short ? (
                                <Text style={{ fontSize: 9.5, fontWeight: '800', color: pal.fg }}>{pal.short}</Text>
                              ) : null}
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    ))}
                  </Card>

                  {selectedCalDay ? (
                    <Card accentColor={colors.accent} style={{ gap: 4 }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.text }}>{selectedCalDay}</Text>
                        <Badge label={selectedRec?.status || _t('Not Marked')} tone={getStatusTone(selectedRec?.status)} />
                      </View>
                      <Text style={{ fontSize: 12, color: colors.textMuted }}>
                        {_t('In:')} {selectedRec?.clock_in || '—'} · {_t('Out:')} {selectedRec?.clock_out || '—'}
                        {selectedRec?.working_hours ? ` · ${selectedRec.working_hours}h` : ''}
                      </Text>
                      {selectedRec?.remarks ? (
                        <Text style={{ fontSize: 11.5, color: colors.textSubtle }}>{selectedRec.remarks}</Text>
                      ) : null}
                    </Card>
                  ) : null}
                </View>
              );
            })()}

            {calRecords.length === 0 ? (
              <Card>
                <Text style={{ textAlign: 'center', fontSize: 13, color: colors.textMuted, paddingVertical: 18 }}>
                  {_t("No attendance entries recorded for")} {MONTH_NAMES[calMonth - 1]} {calYear}.
                </Text>
              </Card>
            ) : (
              calRecords.map((rec, i) => (
                <Card key={String(rec.id || i)} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{rec.date}</Text>
                    <Text style={{ fontSize: 11, color: colors.textMuted }}>
                      {_t("In:")} {rec.clock_in || '—'} {_t("• Out:")} {rec.clock_out || '—'}{' '}
                      {rec.working_hours ? `(${rec.working_hours}h)` : ''}
                    </Text>
                  </View>
                  <Badge label={rec.status} tone={getStatusTone(rec.status)} />
                </Card>
              ))
            )}
          </>
        ) : null}

        {/* REGULARIZATION & WFH REQUESTS */}
        {subTab === 'requests' ? (
          <RegularizationRequestsTab
            isAdmin={isAdmin}
            myEmpId={myEmpId}
            employees={employees}
            allowWfh={attPolicy?.allow_wfh === undefined ? true : Boolean(Number(attPolicy.allow_wfh))}
            wfhRequiresApproval={Boolean(Number(attPolicy?.wfh_requires_approval ?? 0))}
            prefillRequest={prefillRequest}
            onSummaryChange={(cnt) => setPendingReqCount(cnt)}
            onApprovedRefresh={() => {
              void loadData();
              void loadCalendar();
            }}
          />
        ) : null}

        {/* BIOMETRIC HUB */}
        {subTab === 'biometric' && isAdmin ? (
          <>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button
                title={_t("Add Terminal")}
                style={{ flex: 1, height: 36 }}
                icon={<Plus size={14} color={colors.primaryText} />}
                onPress={() => {
                  setEditingDevice(null);
                  setDeviceModalOpen(true);
                }}
              />
              <Button
                title={_t("Simulate Punch")}
                variant="outline"
                style={{ flex: 1, height: 36 }}
                icon={<Zap size={14} color={colors.warning} />}
                onPress={() => setSimulateOpen(true)}
              />
            </View>

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <KpiCard label={_t("Terminals")} value={summary.total_devices || devices.length} icon={<Server size={15} color={colors.accent} />} />
              <KpiCard label={_t("Online")} value={summary.online_devices || 0} icon={<CheckCircle2 size={15} color={colors.success} />} />
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <KpiCard
                label={_t("Today Punches")}
                value={summary.today_punches || 0}
                subtitle={`${summary.unmatched_punches || 0} unmatched`}
                icon={<Activity size={15} color={colors.info} />}
              />
              <KpiCard
                label={_t("Enrollment")}
                value={`${enrollPct}%`}
                subtitle={`${summary.enrolled_employees || 0}/${summary.total_employees || 0} staff`}
                icon={<Users size={15} color={colors.primary} />}
              />
            </View>

            {devices.map((dev) => (
              <Card key={String(dev.id)} style={{ gap: 8 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>{dev.device_name}</Text>
                    <Text style={{ fontSize: 11, color: colors.textMuted }}>
                      {_t("SN:")} {dev.serial_number} • {dev.brand} {dev.model_name}
                    </Text>
                    <Text style={{ fontSize: 11, color: colors.textSubtle }}>
                      {dev.location || 'HQ'} • {dev.device_ip || 'ADMS Cloud'}:{dev.device_port || 4370}
                    </Text>
                  </View>
                  <Badge label={dev.status || 'Online'} tone={getStatusTone(dev.status)} />
                </View>

                <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                  <Button
                    title={_t("Ping")}
                    variant="outline"
                    style={{ height: 30, paddingHorizontal: 10 }}
                    onPress={() => handleTestPing(dev)}
                  />
                  <Button
                    title={_t("Sync Now")}
                    variant="outline"
                    style={{ height: 30, paddingHorizontal: 10 }}
                    icon={<RefreshCw size={12} color={colors.accent} />}
                    onPress={() => handleSyncNow(dev)}
                  />
                  <Button
                    title={_t("Edit")}
                    variant="outline"
                    style={{ height: 30, paddingHorizontal: 10 }}
                    icon={<Edit2 size={12} color={colors.text} />}
                    onPress={() => {
                      setEditingDevice(dev);
                      setDeviceModalOpen(true);
                    }}
                  />
                  <Button
                    title={_t("Remove")}
                    variant="danger"
                    style={{ height: 30, paddingHorizontal: 10 }}
                    icon={<Trash2 size={12} color="#ffffff" />}
                    onPress={() => handleDeleteDevice(dev)}
                  />
                </View>
              </Card>
            ))}
          </>
        ) : null}

        {/* PUNCH STREAM */}
        {subTab === 'punches' && isAdmin ? (
          <>
            <FieldInput value={logSearch} onChangeText={setLogSearch} placeholder={_t("Search badge ID, staff, terminal...")} />
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {['All', 'Synced', 'Unmatched'].map((st) => (
                <Button
                  key={st}
                  title={st}
                  variant={logStatusFilter === st ? 'primary' : 'outline'}
                  style={{ height: 30, paddingHorizontal: 12 }}
                  onPress={() => setLogStatusFilter(st)}
                />
              ))}
            </View>
            {filteredLogs.length === 0 ? (
              <Card>
                <Text style={{ textAlign: 'center', fontSize: 13, color: colors.textMuted, paddingVertical: 20 }}>
                  {_t("No punch telemetry logs match filters.")}
                </Text>
              </Card>
            ) : (
              filteredLogs.map((log, i) => (
                <Card key={String(log.id || i)} style={{ gap: 4 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                      {log.employee_name || `Unregistered Badge ${log.biometric_user_id}`}
                    </Text>
                    <Badge label={log.sync_status || 'Synced'} tone={getStatusTone(log.sync_status)} />
                  </View>
                  <Text style={{ fontSize: 11, color: colors.textMuted }}>
                    {log.punch_time} • {log.verify_type || 'Fingerprint'} ({log.punch_state || 'Auto'})
                  </Text>
                  <Text style={{ fontSize: 10, color: colors.textSubtle }}>
                    {_t("Device:")} {log.device_name || log.device_serial || 'Terminal'} {log.emp_code ? `• ${log.emp_code}` : ''}
                  </Text>
                </Card>
              ))
            )}
          </>
        ) : null}

        {/* ADMS CLOUD SETUP GUIDE */}
        {subTab === 'cloud' && isAdmin ? (
          <Card style={{ gap: 10 }}>
            <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>{_t("ADMS Cloud Push Integration Guide")}</Text>
            <Text style={{ fontSize: 12, color: colors.textMuted, lineHeight: 18 }}>
              Point your ZKTeco / eSSL / Hikvision ADMS Cloud server URL to your live webhook endpoint below, then enroll each staff member&apos;s Biometric ID to match their Employee Code (`EMP001`).
            </Text>
            <Card style={{ backgroundColor: colors.cardMuted, gap: 6 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: colors.text }}>{_t("Push Endpoint URL")}</Text>
              <Text style={{ fontSize: 11, color: colors.textMuted }}>{`${apiBase}/hrms/biometric-webhook`}</Text>
              <Button
                title={_t("Copy Push URL")}
                variant="outline"
                style={{ height: 32 }}
                icon={<Copy size={13} color={colors.text} />}
                onPress={() => shareTextOrCopy('ADMS Endpoint', `${apiBase}/hrms/biometric-webhook`)}
              />
            </Card>
          </Card>
        ) : null}
      </ScrollView>

      {isAdmin && subTab === 'roster' ? (
        <View
          style={{
            paddingHorizontal: 14,
            paddingVertical: 10,
            backgroundColor: colors.card,
            borderTopWidth: 1,
            borderTopColor: colors.border,
          }}
        >
          <Button
            title={_t("Save Shift Roster")}
            loading={saving}
            style={{ height: 42, backgroundColor: colors.accent }}
            icon={<Save size={15} color="#ffffff" />}
            onPress={handleSaveAttendance}
          />
        </View>
      ) : null}

      {/* Modals */}
      <AttendanceSettingsModal visible={settingsOpen} onClose={() => setSettingsOpen(false)} onSaved={() => { setSettingsOpen(false); loadData(); }} />
      <BiometricDeviceModal visible={deviceModalOpen} device={editingDevice} onClose={() => setDeviceModalOpen(false)} onSaved={() => { setDeviceModalOpen(false); loadData(); }} />
      <SimulatePunchModal visible={simulateOpen} devices={devices} employees={employees} onClose={() => setSimulateOpen(false)} onSimulated={() => { setSimulateOpen(false); loadData(); }} />
      <AttendanceCsvImportModal visible={importOpen} defaultDate={selectedDate} onClose={() => setImportOpen(false)} onImported={() => { setImportOpen(false); loadData(); }} />
      <PunchModal
        visible={punchModalOpen}
        kind={punchKind}
        employeeId={myEmpId}
        isAdmin={isAdmin}
        todayRecord={myTodayRecord}
        office={myOffice}
        policy={attPolicy}
        wfhApprovedToday={myWfhApprovedToday}
        onRequestWfh={() => {
          setSubTab('requests');
          setPrefillRequest({ key: Date.now(), request_type: 'WFH' });
        }}
        onClose={() => setPunchModalOpen(false)}
        onSuccess={() => {
          setPunchModalOpen(false);
          void loadData();
          void loadCalendar();
        }}
      />

      {/* Daily HR WhatsApp Report Modal */}
      <Modal
        visible={waReportOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setWaReportOpen(false)}
      >
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' }}>
          <View
            style={{
              backgroundColor: colors.card,
              borderTopLeftRadius: 20,
              borderTopRightRadius: 20,
              padding: 16,
              maxHeight: '86%',
              gap: 12,
              borderTopWidth: 1,
              borderColor: colors.border,
            }}
          >
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View>
                <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>
                  {_t('Daily HR WhatsApp Report')}
                </Text>
                <Text style={{ fontSize: 11.5, color: colors.textMuted }}>{selectedDate}</Text>
              </View>
              <TouchableOpacity onPress={() => setWaReportOpen(false)} style={{ padding: 6 }}>
                <X size={20} color={colors.textMuted} />
              </TouchableOpacity>
            </View>

            <TextInput
              multiline
              value={waReportLoading ? _t('Generating daily report...') : waReportText}
              onChangeText={setWaReportText}
              style={{
                minHeight: 260,
                maxHeight: 380,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: colors.border,
                backgroundColor: colors.bg,
                color: colors.text,
                padding: 12,
                fontSize: 12.5,
                textAlignVertical: 'top',
              }}
            />

            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button
                title={_t('Copy / Share')}
                variant="outline"
                disabled={waReportLoading || !waReportText}
                style={{ flex: 1, height: 42 }}
                icon={<Copy size={14} color={colors.text} />}
                onPress={() => void shareTextOrCopy(`Daily HR Report (${selectedDate})`, waReportText)}
              />
              <Button
                title={_t('Send on WhatsApp')}
                disabled={waReportLoading || !waReportText}
                style={{ flex: 1, height: 42, backgroundColor: '#16a34a' }}
                icon={<MessageSquare size={14} color="#ffffff" />}
                onPress={() => {
                  const url = `https://wa.me/?text=${encodeURIComponent(waReportText)}`;
                  void Linking.openURL(url).catch(() => notify(_t('Error'), _t('Could not open WhatsApp.')));
                }}
              />
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
