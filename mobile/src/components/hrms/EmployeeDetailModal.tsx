import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Linking,
  Platform,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import {
  X,
  Mail,
  Phone,
  Edit3,
  Trash2,
  Upload,
  Check,
  FileText,
  ArrowRight,
  AlertTriangle,
  Laptop,
  Award,
  Plus,
  UserCheck,
  SlidersHorizontal,
} from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { apiFetch, getDefaultApiBaseUrl } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { Card, Badge, Button, FieldInput, KeyboardModal } from '../ui/Primitives';
import { DatePickerField } from '../ui/DateTimePickerField';
import {
  DOC_CATEGORIES,
  formatMoney,
  getLocalDateString,
  getStatusTone,
} from '../../constants/hrms';
import { confirmAction, notify, shareTextOrCopy } from '../../utils/feedback';
import { useI18n } from '../../i18n/I18nContext';

type DetailTab =
  | 'personal'
  | 'job'
  | 'salary'
  | 'bank'
  | 'documents'
  | 'onboarding'
  | 'transfers'
  | 'offboarding'
  | 'assets';

const TABS: { id: DetailTab; label: string }[] = [
  { id: 'personal', label: 'Personal' },
  { id: 'job', label: 'Job' },
  { id: 'salary', label: 'Salary' },
  { id: 'bank', label: 'Bank & PAN' },
  { id: 'documents', label: 'Documents' },
  { id: 'onboarding', label: 'Onboarding' },
  { id: 'transfers', label: 'Transfers' },
  { id: 'offboarding', label: 'Offboarding' },
  { id: 'assets', label: 'IT Assets' },
];

interface Props {
  visible: boolean;
  employee: any | null;
  departments: any[];
  designations: any[];
  employees: any[];
  isAdmin: boolean;
  onClose: () => void;
  onEdit: (emp: any) => void;
  onImpersonate?: (emp: any) => void;
  onRefreshList: () => void;
}

export const EmployeeDetailModal: React.FC<Props> = ({
  visible,
  employee,
  departments,
  designations,
  employees,
  isAdmin,
  onClose,
  onEdit,
  onImpersonate,
  onRefreshList,
}) => {
  const { t: _t } = useI18n();
  const router = useRouter();
  const { user } = useAuth();
  const { colors } = useTheme();
  const currency = user?.currency_symbol || '₹';
  const apiBase = getDefaultApiBaseUrl();

  const [tab, setTab] = useState<DetailTab>('personal');
  const [empData, setEmpData] = useState<any>(employee);
  const isSelf = Boolean(user?.id && Number((empData || employee)?.user_id) === Number(user.id));
  const visibleTabs = useMemo(
    () => (isAdmin || isSelf ? TABS : TABS.filter((t) => t.id === 'personal' || t.id === 'job')),
    [isAdmin, isSelf]
  );

  useEffect(() => {
    if (!visibleTabs.some((t) => t.id === tab)) {
      setTab('personal');
    }
  }, [visibleTabs, tab]);
  const [salaryStruct, setSalaryStruct] = useState<any>(null);
  const [documents, setDocuments] = useState<any[]>([]);
  const [onboarding, setOnboarding] = useState<{ tasks: any[]; total: number; completed: number; progress: number }>({
    tasks: [],
    total: 0,
    completed: 0,
    progress: 0,
  });
  const [transfers, setTransfers] = useState<any[]>([]);
  const [resignation, setResignation] = useState<any>(null);
  const [empAssets, setEmpAssets] = useState<any[]>([]);

  // Sub-modals & forms
  const [docCategory, setDocCategory] = useState<string>('ID Proof');
  const [uploadingDoc, setUploadingDoc] = useState(false);

  const [customTaskName, setCustomTaskName] = useState('');
  const [customTaskCat, setCustomTaskCat] = useState('General');
  const [addingTask, setAddingTask] = useState(false);

  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [transferForm, setTransferForm] = useState({
    to_department_id: '',
    to_designation_id: '',
    to_manager_id: '',
    transfer_date: getLocalDateString(),
    reason: '',
  });
  const [savingTransfer, setSavingTransfer] = useState(false);

  const [resignModalOpen, setResignModalOpen] = useState(false);
  const [resignForm, setResignForm] = useState({
    resignation_date: getLocalDateString(),
    notice_period_days: '30',
    requested_last_date: '',
    reason: '',
  });
  const [savingResign, setSavingResign] = useState(false);
  const [relievingOpen, setRelievingOpen] = useState(false);

  const loadDetails = useCallback(async () => {
    if (!employee?.id) return;
    const id = employee.id;
    const canViewFull = isAdmin || Boolean(user?.id && Number(employee?.user_id) === Number(user.id));
    try {
      const eRes = await apiFetch(`/hrms/employees?id=${id}`).catch(() => ({ success: false }));
      if (eRes?.success && eRes.data) setEmpData(eRes.data);

      if (!canViewFull) {
        setSalaryStruct(null);
        setDocuments([]);
        setTransfers([]);
        setResignation(null);
        setEmpAssets([]);
        return;
      }

      const [sRes, dRes, oRes, tRes, rRes, aRes] = await Promise.all([
        apiFetch(`/hrms/payroll?action=structure&employee_id=${id}`).catch(() => ({ success: false })),
        apiFetch(`/hrms/documents?employee_id=${id}`).catch(() => ({ success: false })),
        apiFetch(`/hrms/onboarding?employee_id=${id}`).catch(() => ({ success: false })),
        apiFetch(`/hrms/transfers?employee_id=${id}`).catch(() => ({ success: false })),
        apiFetch(`/hrms/resignations?employee_id=${id}`).catch(() => ({ success: false })),
        apiFetch(`/hrms/assets?employee_id=${id}`).catch(() => ({ success: false })),
      ]);

      if (sRes?.success && sRes.data) {
        const s = Array.isArray(sRes.data) ? sRes.data[0] : sRes.data;
        setSalaryStruct(s || null);
      } else {
        setSalaryStruct(null);
      }
      if (dRes?.success && Array.isArray(dRes.data)) setDocuments(dRes.data);
      if (oRes?.success && oRes.data) {
        setOnboarding({
          tasks: Array.isArray(oRes.data.tasks) ? oRes.data.tasks : [],
          total: Number(oRes.data.total || 0),
          completed: Number(oRes.data.completed || 0),
          progress: Number(oRes.data.progress || 0),
        });
      }
      if (tRes?.success && Array.isArray(tRes.data)) setTransfers(tRes.data);
      if (rRes?.success) setResignation(rRes.data || null);
      if (aRes?.success && Array.isArray(aRes.data)) setEmpAssets(aRes.data);
    } catch {
      // ignore
    }
  }, [employee?.id, employee?.user_id, isAdmin, user?.id]);

  useEffect(() => {
    if (visible && employee?.id) {
      setEmpData(employee);
      setTab('personal');
      loadDetails();
    }
  }, [visible, employee, loadDetails]);

  const filteredTransferDesigs = useMemo(() => {
    if (!transferForm.to_department_id) return designations;
    return designations.filter((d) => !d.department_id || String(d.department_id) === transferForm.to_department_id);
  }, [designations, transferForm.to_department_id]);

  if (!employee) return null;
  const activeEmp = empData || employee;

  const annualCtc = salaryStruct
    ? Number(
        salaryStruct.ctc_annual ||
          (salaryStruct.ctc_monthly || salaryStruct.gross_salary || salaryStruct.net_salary || 0) * 12
      )
    : 0;
  const monthlyGross = salaryStruct
    ? Number(salaryStruct.gross_salary || salaryStruct.ctc_monthly || salaryStruct.net_salary || 0)
    : 0;

  let breakdownItems: any[] = [];
  if (salaryStruct?.breakdown && Array.isArray(salaryStruct.breakdown)) {
    breakdownItems = salaryStruct.breakdown;
  } else if (salaryStruct?.breakdown_json) {
    try {
      const parsed = JSON.parse(salaryStruct.breakdown_json);
      if (Array.isArray(parsed)) breakdownItems = parsed;
    } catch {
      // ignore
    }
  }

  const handleUploadDoc = async () => {
    try {
      const picked = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
      if (picked.canceled || !picked.assets || !picked.assets[0]) return;
      const asset = picked.assets[0];
      setUploadingDoc(true);

      const fd = new FormData();
      fd.append('employee_id', String(activeEmp.id));
      fd.append('category', docCategory);

      if (Platform.OS === 'web') {
        const blob = await fetch(asset.uri).then((r) => r.blob());
        fd.append('file', blob, asset.name || 'document');
      } else {
        fd.append('file', {
          uri: asset.uri,
          name: asset.name || 'document',
          type: asset.mimeType || 'application/octet-stream',
        } as any);
      }

      const res = await apiFetch('/hrms/documents', {
        method: 'POST',
        body: fd,
      });
      if (res.success) {
        notify(_t("Uploaded"), _t("Document saved to employee vault."));
        loadDetails();
      } else {
        notify(_t("Error"), res.error || 'Upload failed.');
      }
    } catch {
      notify(_t("Error"), _t("Could not upload document."));
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleDeleteDoc = async (docId: number) => {
    const ok = await confirmAction(_t("Delete Document"), _t("Remove this document from the employee record?"), 'Delete', true);
    if (!ok) return;
    const res = await apiFetch(`/hrms/documents?id=${docId}`, { method: 'DELETE' });
    if (res.success) {
      notify(_t("Deleted"), _t("Document removed."));
      loadDetails();
    } else {
      notify(_t("Error"), res.error || 'Delete failed.');
    }
  };

  const handleToggleTask = async (task: any) => {
    if (!isAdmin) return;
    const res = await apiFetch('/hrms/onboarding', {
      method: 'PUT',
      body: JSON.stringify({ id: task.id, is_completed: !task.is_completed }),
    });
    if (res.success) loadDetails();
    else notify(_t("Error"), res.error || 'Could not toggle task.');
  };

  const handleAddCustomTask = async () => {
    if (!customTaskName.trim()) {
      notify(_t("Validation"), _t("Enter task name."));
      return;
    }
    setAddingTask(true);
    try {
      const res = await apiFetch('/hrms/onboarding', {
        method: 'POST',
        body: JSON.stringify({
          employee_id: activeEmp.id,
          task_name: customTaskName.trim(),
          category: customTaskCat,
        }),
      });
      if (res.success) {
        setCustomTaskName('');
        loadDetails();
      } else {
        notify(_t("Error"), res.error || 'Could not add task.');
      }
    } finally {
      setAddingTask(false);
    }
  };

  const openTransferModal = () => {
    setTransferForm({
      to_department_id: activeEmp.department_id ? String(activeEmp.department_id) : '',
      to_designation_id: activeEmp.designation_id ? String(activeEmp.designation_id) : '',
      to_manager_id: activeEmp.reporting_manager_id ? String(activeEmp.reporting_manager_id) : '',
      transfer_date: getLocalDateString(),
      reason: '',
    });
    setTransferModalOpen(true);
  };

  const handleSubmitTransfer = async () => {
    setSavingTransfer(true);
    try {
      const res = await apiFetch('/hrms/transfers', {
        method: 'POST',
        body: JSON.stringify({
          employee_id: activeEmp.id,
          to_department_id: transferForm.to_department_id ? Number(transferForm.to_department_id) : null,
          to_designation_id: transferForm.to_designation_id ? Number(transferForm.to_designation_id) : null,
          to_manager_id: transferForm.to_manager_id ? Number(transferForm.to_manager_id) : null,
          transfer_date: transferForm.transfer_date || getLocalDateString(),
          reason: transferForm.reason.trim(),
        }),
      });
      if (res.success) {
        notify(_t("Transferred"), _t("Employee department/role updated."));
        setTransferModalOpen(false);
        loadDetails();
        onRefreshList();
      } else {
        notify(_t("Error"), res.error || 'Transfer failed.');
      }
    } finally {
      setSavingTransfer(false);
    }
  };

  const handleSubmitResignation = async () => {
    setSavingResign(true);
    try {
      const res = await apiFetch('/hrms/resignations', {
        method: 'POST',
        body: JSON.stringify({
          employee_id: activeEmp.id,
          resignation_date: resignForm.resignation_date || getLocalDateString(),
          notice_period_days: Number(resignForm.notice_period_days || 30),
          requested_last_date: resignForm.requested_last_date.trim() || undefined,
          reason: resignForm.reason.trim(),
        }),
      });
      if (res.success) {
        notify(_t("Submitted"), _t("Resignation / offboarding initiated."));
        setResignModalOpen(false);
        loadDetails();
      } else {
        notify(_t("Error"), res.error || 'Could not initiate resignation.');
      }
    } finally {
      setSavingResign(false);
    }
  };

  const handleClearanceUpdate = async (field: string, value: any) => {
    if (!resignation?.id) return;
    const res = await apiFetch('/hrms/resignations', {
      method: 'PUT',
      body: JSON.stringify({ id: resignation.id, [field]: value }),
    });
    if (res.success) {
      notify(_t("Updated"), _t("Offboarding clearance updated."));
      loadDetails();
      onRefreshList();
    } else {
      notify(_t("Blocked"), res.error || 'Clearance update failed.');
    }
  };

  const handleAcknowledgeAsset = async (assignmentId: number) => {
    const res = await apiFetch('/hrms/assets?action=acknowledge', {
      method: 'PUT',
      body: JSON.stringify({ assignment_id: assignmentId }),
    });
    if (res.success) {
      notify(_t("Acknowledged"), _t("Asset receipt confirmed."));
      loadDetails();
    } else {
      notify(_t("Error"), res.error || 'Failed to acknowledge asset.');
    }
  };

  const handleTerminateEmployee = async () => {
    const ok = await confirmAction(
      _t("Terminate Employee"),
      `Mark ${activeEmp.first_name} ${activeEmp.last_name} as Terminated?`,
      'Terminate',
      true
    );
    if (!ok) return;
    const res = await apiFetch(`/hrms/employees?id=${activeEmp.id}`, { method: 'DELETE' });
    if (res.success) {
      notify(_t("Updated"), _t("Employee status marked Terminated."));
      onRefreshList();
      onClose();
    } else {
      notify(_t("Error"), res.error || 'Failed to terminate employee.');
    }
  };

  const bank = activeEmp.bank_details || {};

  return (
    <>
      <KeyboardModal visible={visible} onRequestClose={onClose}>
        <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '92%', paddingBottom: 20, gap: 10 }}>
          {/* Header */}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <Text style={{ fontSize: 17, fontWeight: '800', color: colors.text }}>
                  {activeEmp.first_name} {activeEmp.last_name}
                </Text>
                <Badge label={activeEmp.status || 'Active'} tone={getStatusTone(activeEmp.status)} />
              </View>
              <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 2 }}>
                {activeEmp.emp_code} • {activeEmp.designation_name || 'Staff'} • {activeEmp.department_name || 'Unassigned'}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose}>
              <X size={20} color={colors.textMuted} />
            </TouchableOpacity>
          </View>

          {/* Scrollable Tabs */}
          <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingVertical: 2 }}>
            {visibleTabs.map((t) => (
              <Button
                key={t.id}
                title={t.label}
                variant={tab === t.id ? 'primary' : 'outline'}
                style={{ height: 32, paddingHorizontal: 12 }}
                onPress={() => setTab(t.id)}
              />
            ))}
          </ScrollView>

          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10, paddingBottom: 16 }}>
            {/* 1. PERSONAL */}
            {tab === 'personal' ? (
              <>
                <Card style={{ gap: 6 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={{ fontSize: 11, color: colors.textSubtle }}>{_t("EMAIL")}</Text>
                    {activeEmp.email ? (
                      <TouchableOpacity onPress={() => Linking.openURL(`mailto:${activeEmp.email}`).catch(() => {})}>
                        <Mail size={15} color={colors.accent} />
                      </TouchableOpacity>
                    ) : null}
                  </View>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{activeEmp.email || '—'}</Text>
                </Card>
                <Card style={{ gap: 6 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={{ fontSize: 11, color: colors.textSubtle }}>{_t("PHONE")}</Text>
                    {activeEmp.phone ? (
                      <TouchableOpacity onPress={() => Linking.openURL(`tel:${activeEmp.phone}`).catch(() => {})}>
                        <Phone size={15} color={colors.success} />
                      </TouchableOpacity>
                    ) : null}
                  </View>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{activeEmp.phone || '—'}</Text>
                </Card>
                {(isAdmin || isSelf) ? (
                  <>
                    <Card style={{ gap: 4 }}>
                      <Text style={{ fontSize: 11, color: colors.textSubtle }}>{_t("GENDER • BLOOD GROUP • DOB")}</Text>
                      <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>
                        {activeEmp.gender || '—'} • {activeEmp.blood_group || '—'} • {activeEmp.dob || '—'}
                      </Text>
                    </Card>
                    <Card style={{ gap: 4 }}>
                      <Text style={{ fontSize: 11, color: colors.textSubtle }}>{_t("RESIDENTIAL ADDRESS")}</Text>
                      <Text style={{ fontSize: 13, color: colors.text }}>{activeEmp.address || '—'}</Text>
                    </Card>
                  </>
                ) : null}
                {isAdmin ? (
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 4, flexWrap: 'wrap' }}>
                    <Button
                      title={_t("Settings")}
                      variant="outline"
                      icon={<SlidersHorizontal size={14} color={colors.accent} />}
                      onPress={() => {
                        onClose();
                        router.push({ pathname: '/(app)/hrms/employee-settings', params: { id: String(activeEmp.id) } } as any);
                      }}
                      style={{ flex: 1, minWidth: 110, borderColor: colors.accent }}
                    />
                    <Button
                      title={_t("Edit Profile")}
                      variant="outline"
                      icon={<Edit3 size={14} color={colors.text} />}
                      onPress={() => onEdit(activeEmp)}
                      style={{ flex: 1, minWidth: 120 }}
                    />
                    {onImpersonate && activeEmp.user_id && Number(activeEmp.user_id) !== Number(user?.id) && Number(activeEmp.user_is_active ?? 1) !== 0 ? (
                      <Button
                        title={_t("Impersonate")}
                        variant="outline"
                        icon={<UserCheck size={14} color={colors.accent} />}
                        onPress={() => onImpersonate(activeEmp)}
                        style={{ flex: 1, minWidth: 120, borderColor: colors.accent }}
                      />
                    ) : null}
                    {activeEmp.status !== 'Terminated' ? (
                      <Button
                        title={_t("Terminate")}
                        variant="danger"
                        icon={<Trash2 size={14} color="#ffffff" />}
                        onPress={handleTerminateEmployee}
                        style={{ flex: 1 }}
                      />
                    ) : null}
                  </View>
                ) : null}
              </>
            ) : null}

            {/* 2. JOB */}
            {tab === 'job' ? (
              <>
                <Card style={{ gap: 8 }}>
                  <Text style={{ fontSize: 12, color: colors.text }}>{_t("Employee Code:")} {activeEmp.emp_code || '—'}</Text>
                  <Text style={{ fontSize: 12, color: colors.text }}>{_t("Department:")} {activeEmp.department_name || 'Unassigned'}</Text>
                  <Text style={{ fontSize: 12, color: colors.text }}>{_t("Assigned Office:")} {activeEmp.office_name || 'Default / Unassigned'}</Text>
                  <Text style={{ fontSize: 12, color: colors.text }}>{_t("Designation:")} {activeEmp.designation_name || 'Staff'}</Text>
                  <Text style={{ fontSize: 12, color: colors.text }}>{_t("Reporting Manager:")} {activeEmp.manager_name || '—'}</Text>
                  <Text style={{ fontSize: 12, color: colors.text }}>{_t("Employment Type:")} {activeEmp.employment_type || 'Full-time'}</Text>
                  <Text style={{ fontSize: 12, color: colors.text }}>{_t("Date of Joining:")} {activeEmp.date_of_joining || '—'}</Text>
                  <Text style={{ fontSize: 12, color: colors.text }}>{_t("Status:")} {activeEmp.status || 'Active'}</Text>
                </Card>
                {isAdmin ? (
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Button
                      title={_t("Transfer / Promote")}
                      variant="outline"
                      onPress={openTransferModal}
                      style={{ flex: 1, height: 38 }}
                    />
                    <Button
                      title={_t("Offboarding")}
                      variant="outline"
                      onPress={() => setTab('offboarding')}
                      style={{ flex: 1, height: 38 }}
                    />
                  </View>
                ) : null}
              </>
            ) : null}

            {/* 3. SALARY */}
            {tab === 'salary' ? (
              salaryStruct ? (
                <View style={{ gap: 10 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Badge
                      label={salaryStruct.template_name || (salaryStruct.template_id ? 'Template' : 'Custom Package')}
                      tone="info"
                    />
                    {isAdmin ? (
                      <Button
                        title={_t("Configure Package")}
                        variant="outline"
                        style={{ height: 32, paddingHorizontal: 10 }}
                        onPress={() => {
                          onClose();
                          router.push('/(app)/hrms/payroll?tab=structures' as any);
                        }}
                      />
                    ) : null}
                  </View>
                  <Card style={{ gap: 6 }}>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                      {_t("Annual CTC:")} {formatMoney(annualCtc, currency)}
                    </Text>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                      {_t("Monthly Gross:")} {formatMoney(monthlyGross, currency)}
                    </Text>
                    <Text style={{ fontSize: 14, fontWeight: '800', color: colors.success }}>
                      {_t("Net Take-Home:")} {formatMoney(salaryStruct.net_salary, currency)} / mo
                    </Text>
                  </Card>

                  {breakdownItems.length > 0 ? (
                    <Card style={{ gap: 6 }}>
                      <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' }}>
                        {_t("Component Breakdown")}
                      </Text>
                      {breakdownItems.map((it: any, idx: number) => (
                        <View
                          key={String(it.code || idx)}
                          style={{
                            flexDirection: 'row',
                            justifyContent: 'space-between',
                            paddingVertical: 4,
                            borderBottomWidth: idx < breakdownItems.length - 1 ? 1 : 0,
                            borderBottomColor: colors.border,
                          }}
                        >
                          <Text style={{ fontSize: 12, color: colors.text }}>{it.name || it.component_name}</Text>
                          <Text
                            style={{
                              fontSize: 12,
                              fontWeight: '700',
                              color: it.type === 'Deduction' ? colors.danger : colors.success,
                            }}
                          >
                            {it.type === 'Deduction' ? '-' : '+'}
                            {formatMoney(it.amount, currency)}
                          </Text>
                        </View>
                      ))}
                    </Card>
                  ) : (
                    <Card style={{ gap: 6 }}>
                      <Text style={{ fontSize: 12, color: colors.text }}>{_t("Basic:")} {formatMoney(salaryStruct.basic, currency)}</Text>
                      <Text style={{ fontSize: 12, color: colors.text }}>{_t("HRA:")} {formatMoney(salaryStruct.hra, currency)}</Text>
                      <Text style={{ fontSize: 12, color: colors.text }}>{_t("DA:")} {formatMoney(salaryStruct.da, currency)}</Text>
                      <Text style={{ fontSize: 12, color: colors.text }}>
                        {_t("Special Allowance:")} {formatMoney(salaryStruct.special_allowance, currency)}
                      </Text>
                      <Text style={{ fontSize: 12, color: colors.danger }}>
                        {_t("PF: -")}{formatMoney(salaryStruct.pf_deduction, currency)} {_t("• ESI: -")}
                        {formatMoney(salaryStruct.esi_deduction, currency)} {_t("• Tax: -")}
                        {formatMoney(salaryStruct.tax_deduction, currency)}
                      </Text>
                    </Card>
                  )}
                </View>
              ) : (
                <Card style={{ gap: 10, alignItems: 'center' }}>
                  <Text style={{ fontSize: 13, color: colors.textMuted }}>{_t("No salary structure assigned yet.")}</Text>
                  {isAdmin ? (
                    <Button
                      title={_t("Open Payroll & Structures")}
                      style={{ height: 36 }}
                      onPress={() => {
                        onClose();
                        router.push('/(app)/hrms/payroll?tab=structures' as any);
                      }}
                    />
                  ) : null}
                </Card>
              )
            ) : null}

            {/* 4. BANK */}
            {tab === 'bank' ? (
              <Card style={{ gap: 8 }}>
                <Text style={{ fontSize: 12, color: colors.text }}>{_t("Bank Name:")} {bank.bank_name || '—'}</Text>
                <Text style={{ fontSize: 12, color: colors.text }}>{_t("Account Number:")} {bank.account_number || '—'}</Text>
                <Text style={{ fontSize: 12, color: colors.text }}>{_t("IFSC Code:")} {bank.ifsc_code || '—'}</Text>
                <Text style={{ fontSize: 12, color: colors.text }}>{_t("PAN Number:")} {bank.pan_number || '—'}</Text>
              </Card>
            ) : null}

            {/* 5. DOCUMENTS */}
            {tab === 'documents' ? (
              <View style={{ gap: 10 }}>
                <Card style={{ gap: 8 }}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textMuted }}>{_t("UPLOAD CATEGORY")}</Text>
                  <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                    {DOC_CATEGORIES.map((c) => (
                      <Button
                        key={c}
                        title={c}
                        variant={docCategory === c ? 'primary' : 'outline'}
                        style={{ height: 30, paddingHorizontal: 10 }}
                        onPress={() => setDocCategory(c)}
                      />
                    ))}
                  </ScrollView>
                  <Button
                    title={_t("Select & Upload Document")}
                    icon={<Upload size={14} color={colors.primaryText} />}
                    loading={uploadingDoc}
                    onPress={handleUploadDoc}
                  />
                </Card>

                {documents.length === 0 ? (
                  <Text style={{ fontSize: 12, color: colors.textMuted, textAlign: 'center', paddingVertical: 14 }}>
                    {_t("No documents uploaded yet.")}
                  </Text>
                ) : (
                  documents.map((doc) => (
                    <Card key={String(doc.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                      <FileText size={18} color={colors.info} />
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }} numberOfLines={1}>
                          {doc.file_name}
                        </Text>
                        <Text style={{ fontSize: 11, color: colors.textMuted }}>
                          {doc.category} • {String(doc.created_at || '').slice(0, 10)}
                        </Text>
                      </View>
                      <Button
                        title={_t("Open")}
                        variant="outline"
                        style={{ height: 30, paddingHorizontal: 10 }}
                        onPress={() => Linking.openURL(`${apiBase}/${String(doc.file_path || '').replace(/^\/+/, '')}`)}
                      />
                      {isAdmin ? (
                        <TouchableOpacity onPress={() => handleDeleteDoc(doc.id)} style={{ padding: 6 }}>
                          <Trash2 size={15} color={colors.danger} />
                        </TouchableOpacity>
                      ) : null}
                    </Card>
                  ))
                )}
              </View>
            ) : null}

            {/* 6. ONBOARDING */}
            {tab === 'onboarding' ? (
              <View style={{ gap: 10 }}>
                <Card style={{ gap: 6 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                      {_t("Checklist Progress (")}{onboarding.completed}/{onboarding.total})
                    </Text>
                    <Badge label={`${onboarding.progress}%`} tone={onboarding.progress === 100 ? 'success' : 'info'} />
                  </View>
                  <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.cardMuted, overflow: 'hidden' }}>
                    <View
                      style={{
                        width: `${onboarding.progress}%`,
                        height: '100%',
                        backgroundColor: onboarding.progress === 100 ? colors.success : colors.primary,
                      }}
                    />
                  </View>
                </Card>

                {isAdmin ? (
                  <Card style={{ gap: 8 }}>
                    <FieldInput
                      label={_t("Add Custom Onboarding Task")}
                      value={customTaskName}
                      onChangeText={setCustomTaskName}
                      placeholder={_t("e.g. Configure VPN access")}
                    />
                    <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                      {['General', 'IT', 'HR', 'Finance', 'Documents'].map((cat) => (
                        <Button
                          key={cat}
                          title={cat}
                          variant={customTaskCat === cat ? 'primary' : 'outline'}
                          style={{ height: 28, paddingHorizontal: 10 }}
                          onPress={() => setCustomTaskCat(cat)}
                        />
                      ))}
                    </View>
                    <Button
                      title={_t("Add Task")}
                      icon={<Plus size={14} color={colors.primaryText} />}
                      loading={addingTask}
                      onPress={handleAddCustomTask}
                    />
                  </Card>
                ) : null}

                {onboarding.tasks.map((t) => {
                  const done = Boolean(Number(t.is_completed));
                  return (
                    <TouchableOpacity
                      key={String(t.id)}
                      onPress={() => handleToggleTask(t)}
                      disabled={!isAdmin}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 10,
                        padding: 12,
                        borderRadius: 10,
                        borderWidth: 1,
                        borderColor: colors.border,
                        backgroundColor: colors.card,
                      }}
                    >
                      <View
                        style={{
                          width: 22,
                          height: 22,
                          borderRadius: 11,
                          borderWidth: 2,
                          borderColor: done ? colors.success : colors.border,
                          backgroundColor: done ? colors.success : 'transparent',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        {done ? <Check size={12} color="#ffffff" /> : null}
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text
                          style={{
                            fontSize: 13,
                            fontWeight: '600',
                            color: colors.text,
                            textDecorationLine: done ? 'line-through' : 'none',
                          }}
                        >
                          {t.task_name}
                        </Text>
                        <Text style={{ fontSize: 10, color: colors.textSubtle }}>{t.category}</Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : null}

            {/* 7. TRANSFERS */}
            {tab === 'transfers' ? (
              <View style={{ gap: 10 }}>
                {isAdmin ? (
                  <Button title={_t("Transfer / Promote Employee")} onPress={openTransferModal} />
                ) : null}
                {transfers.length === 0 ? (
                  <Text style={{ fontSize: 12, color: colors.textMuted, textAlign: 'center', paddingVertical: 14 }}>
                    {_t("No transfer or promotion history recorded.")}
                  </Text>
                ) : (
                  transfers.map((tr) => (
                    <Card key={String(tr.id)} style={{ gap: 6 }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>{tr.transfer_date}</Text>
                        <Badge label={tr.status || 'Approved'} tone="success" />
                      </View>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <Text style={{ fontSize: 12, color: colors.textMuted }}>
                          {tr.from_department_name || '—'} / {tr.from_designation_name || '—'}
                        </Text>
                        <ArrowRight size={13} color={colors.textSubtle} />
                        <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>
                          {tr.to_department_name || '—'} / {tr.to_designation_name || '—'}
                        </Text>
                      </View>
                      {tr.reason ? <Text style={{ fontSize: 11, color: colors.textMuted }}>{tr.reason}</Text> : null}
                    </Card>
                  ))
                )}
              </View>
            ) : null}

            {/* 8. OFFBOARDING */}
            {tab === 'offboarding' ? (
              resignation ? (
                <View style={{ gap: 10 }}>
                  {Number(resignation.pending_assets_count || 0) > 0 ? (
                    <Card style={{ backgroundColor: colors.warningBg, gap: 6 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <AlertTriangle size={16} color={colors.warning} />
                        <Text style={{ fontSize: 13, fontWeight: '700', color: colors.warning }}>
                          {resignation.pending_assets_count} {_t("Unreturned IT Asset(s)")}
                        </Text>
                      </View>
                      {(resignation.pending_assets || []).map((pa: any) => (
                        <Text key={String(pa.assignment_id)} style={{ fontSize: 11, color: colors.text }}>
                          • {pa.brand_model} ({pa.asset_code})
                        </Text>
                      ))}
                    </Card>
                  ) : null}

                  <Card style={{ gap: 8 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>{_t("Resignation Record")}</Text>
                      <Badge label={resignation.status} tone={getStatusTone(resignation.status)} />
                    </View>
                    <Text style={{ fontSize: 12, color: colors.textMuted }}>
                      {_t("Resigned:")} {resignation.resignation_date} {_t("• Notice:")} {resignation.notice_period_days}{_t("d • Last Day:")}{' '}
                      {resignation.approved_last_date || resignation.requested_last_date}
                    </Text>
                    {resignation.reason ? (
                      <Text style={{ fontSize: 12, color: colors.text }}>{resignation.reason}</Text>
                    ) : null}
                  </Card>

                  {isAdmin ? (
                    <Card style={{ gap: 8 }}>
                      <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textMuted }}>{_t("CLEARANCES & STATUS")}</Text>
                      <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                        {[
                          { key: 'it_clearance', label: 'IT Clearance', val: resignation.it_clearance },
                          { key: 'finance_clearance', label: 'Finance Clearance', val: resignation.finance_clearance },
                          { key: 'hr_clearance', label: 'HR Clearance', val: resignation.hr_clearance },
                        ].map((c) => (
                          <Button
                            key={c.key}
                            title={`${Boolean(Number(c.val)) ? '✓ ' : ''}${c.label}`}
                            variant={Boolean(Number(c.val)) ? 'primary' : 'outline'}
                            style={{ height: 32, paddingHorizontal: 10 }}
                            onPress={() => handleClearanceUpdate(c.key, !Boolean(Number(c.val)))}
                          />
                        ))}
                      </View>
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        {(['Pending', 'Approved', 'Completed'] as const).map((st) => (
                          <Button
                            key={st}
                            title={st}
                            variant={resignation.status === st ? 'primary' : 'outline'}
                            style={{ flex: 1, height: 32 }}
                            onPress={() => handleClearanceUpdate('status', st)}
                          />
                        ))}
                      </View>
                    </Card>
                  ) : null}

                  <Button
                    title={_t("View Relieving & Experience Certificate")}
                    variant="outline"
                    icon={<Award size={15} color={colors.primary} />}
                    onPress={() => setRelievingOpen(true)}
                  />
                </View>
              ) : (
                <Card style={{ gap: 10, alignItems: 'center' }}>
                  <Text style={{ fontSize: 13, color: colors.textMuted }}>{_t("No active resignation or exit request.")}</Text>
                  <Button
                    title={_t("Initiate Resignation / Exit")}
                    variant="danger"
                    onPress={() => setResignModalOpen(true)}
                  />
                </Card>
              )
            ) : null}

            {/* 9. ASSETS */}
            {tab === 'assets' ? (
              empAssets.length === 0 ? (
                <Text style={{ fontSize: 12, color: colors.textMuted, textAlign: 'center', paddingVertical: 14 }}>
                  {_t("No IT assets allocated to this employee.")}
                </Text>
              ) : (
                empAssets.map((a, idx) => (
                  <Card key={String(a.assignment_id || a.id || idx)} style={{ gap: 6 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Laptop size={15} color={colors.info} />
                        <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                          {a.brand_model || a.asset_code}
                        </Text>
                      </View>
                      <Badge label={a.ack_status || 'Pending'} tone={a.ack_status === 'Acknowledged' ? 'success' : 'warning'} />
                    </View>
                    <Text style={{ fontSize: 11, color: colors.textMuted }}>
                      {_t("Code:")} {a.asset_code} • {a.category} {_t("• SN:")} {a.serial_number || '—'}
                    </Text>
                    <Text style={{ fontSize: 11, color: colors.textSubtle }}>
                      {_t("Assigned:")} {a.assigned_date || '—'}
                    </Text>
                    {a.ack_status !== 'Acknowledged' && a.assignment_id ? (
                      <Button
                        title={_t("Acknowledge Receipt")}
                        style={{ height: 34 }}
                        onPress={() => handleAcknowledgeAsset(a.assignment_id)}
                      />
                    ) : null}
                  </Card>
                ))
              )
            ) : null}
          </ScrollView>
        </Card>
      </KeyboardModal>

      {/* Transfer Modal */}
      <KeyboardModal visible={visible && transferModalOpen} onRequestClose={() => setTransferModalOpen(false)} align="center">
          <Card style={{ maxHeight: '85%', gap: 12 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{_t("Transfer / Promote")}</Text>
              <TouchableOpacity onPress={() => setTransferModalOpen(false)}>
                <X size={18} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted }}>{_t("TARGET DEPARTMENT")}</Text>
              <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {departments.map((d) => (
                  <Button
                    key={d.id}
                    title={d.name}
                    variant={transferForm.to_department_id === String(d.id) ? 'primary' : 'outline'}
                    style={{ height: 30, paddingHorizontal: 10 }}
                    onPress={() => setTransferForm((p) => ({ ...p, to_department_id: String(d.id), to_designation_id: '' }))}
                  />
                ))}
              </ScrollView>

              <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted }}>{_t("TARGET DESIGNATION")}</Text>
              <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {filteredTransferDesigs.map((des) => (
                  <Button
                    key={des.id}
                    title={des.name}
                    variant={transferForm.to_designation_id === String(des.id) ? 'primary' : 'outline'}
                    style={{ height: 30, paddingHorizontal: 10 }}
                    onPress={() => setTransferForm((p) => ({ ...p, to_designation_id: String(des.id) }))}
                  />
                ))}
              </ScrollView>

              <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted }}>{_t("NEW MANAGER")}</Text>
              <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {employees
                  .filter((e) => e.id !== activeEmp.id)
                  .map((m) => (
                    <Button
                      key={m.id}
                      title={`${m.first_name} ${m.last_name}`}
                      variant={transferForm.to_manager_id === String(m.id) ? 'primary' : 'outline'}
                      style={{ height: 30, paddingHorizontal: 10 }}
                      onPress={() => setTransferForm((p) => ({ ...p, to_manager_id: String(m.id) }))}
                    />
                  ))}
              </ScrollView>

              <DatePickerField
                label={_t("Effective Date")}
                value={transferForm.transfer_date}
                onChange={(v) => setTransferForm((p) => ({ ...p, transfer_date: v }))}
              />
              <FieldInput
                label={_t("Reason / Remarks")}
                value={transferForm.reason}
                onChangeText={(v) => setTransferForm((p) => ({ ...p, reason: v }))}
                multiline
              />
              <Button title={_t("Confirm Transfer")} loading={savingTransfer} onPress={handleSubmitTransfer} />
            </ScrollView>
          </Card>
      </KeyboardModal>

      {/* Initiate Resignation Modal */}
      <KeyboardModal visible={visible && resignModalOpen} onRequestClose={() => setResignModalOpen(false)} align="center">
          <Card style={{ maxHeight: '90%', gap: 12 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{_t("Initiate Resignation")}</Text>
              <TouchableOpacity onPress={() => setResignModalOpen(false)}>
                <X size={18} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12 }}>
              <DatePickerField
                label={_t("Resignation Date")}
                value={resignForm.resignation_date}
                onChange={(v) => setResignForm((p) => ({ ...p, resignation_date: v }))}
              />
              <FieldInput
                label={_t("Notice Period (Days)")}
                value={resignForm.notice_period_days}
                onChangeText={(v) => setResignForm((p) => ({ ...p, notice_period_days: v }))}
                keyboardType="numeric"
              />
              <DatePickerField
                label={_t("Requested Last Day (optional)")}
                value={resignForm.requested_last_date}
                clearable
                onChange={(v) => setResignForm((p) => ({ ...p, requested_last_date: v }))}
              />
              <FieldInput
                label={_t("Reason")}
                value={resignForm.reason}
                onChangeText={(v) => setResignForm((p) => ({ ...p, reason: v }))}
                multiline
              />
              <Button title={_t("Submit Resignation")} variant="danger" loading={savingResign} onPress={handleSubmitResignation} />
            </ScrollView>
          </Card>
      </KeyboardModal>

      {/* Relieving Certificate Preview Modal */}
      <KeyboardModal visible={visible && relievingOpen} onRequestClose={() => setRelievingOpen(false)} align="center" backdropColor="rgba(0,0,0,0.6)">
          <Card style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{_t("Relieving & Experience Letter")}</Text>
              <TouchableOpacity onPress={() => setRelievingOpen(false)}>
                <X size={18} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            <Card style={{ backgroundColor: colors.cardMuted, gap: 8 }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                {user?.tenant_name || 'Organization HR Department'}
              </Text>
              <Text style={{ fontSize: 12, color: colors.text, lineHeight: 19 }}>
                {_t("This is to certify that")} {activeEmp.first_name} {activeEmp.last_name} ({activeEmp.emp_code}) was
                employed with us from {activeEmp.date_of_joining || 'Joining Date'} {_t("to")}{' '}
                {resignation?.approved_last_date || resignation?.requested_last_date || 'Last Working Day'} {_t("as")}{' '}
                {activeEmp.designation_name || 'Employee'} {_t("in")} {activeEmp.department_name || 'Operations'}.
              </Text>
            </Card>
            <Button
              title={_t("Share / Copy Certificate Text")}
              onPress={() =>
                shareTextOrCopy(
                  'Relieving Certificate',
                  `Relieving & Experience Certificate\nEmployee: ${activeEmp.first_name} ${activeEmp.last_name} (${activeEmp.emp_code})\nRole: ${activeEmp.designation_name || 'Staff'} - ${activeEmp.department_name || ''}\nTenure: ${activeEmp.date_of_joining || ''} to ${resignation?.approved_last_date || resignation?.requested_last_date || ''}`
                )
              }
            />
          </Card>
      </KeyboardModal>
    </>
  );
};
