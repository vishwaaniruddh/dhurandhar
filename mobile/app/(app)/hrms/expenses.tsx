import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  Switch,
  Linking,
  Image,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import {
  Receipt,
  Plus,
  Settings,
  Trash2,
  X,
  Check,
  Car,
  ChevronLeft,
  ChevronRight,
  Camera,
  Upload,
  Eye,
  Banknote,
  MapPin,
} from 'lucide-react-native';
import { apiFetch, getDefaultApiBaseUrl } from '../../../src/api/client';
import { useTheme } from '../../../src/context/ThemeContext';
import { useAuth } from '../../../src/context/AuthContext';
import { Card, Badge, Button, FieldInput, KeyboardModal, SearchBar } from '../../../src/components/ui/Primitives';
import { DatePickerField } from '../../../src/components/ui/DateTimePickerField';
import {
  EXPENSE_STATUSES,
  EXPENSE_CATEGORIES,
  MONTH_NAMES,
  formatMoneyExact,
  getLocalDateString,
  getLocalMonthYear,
  getStatusTone,
} from '../../../src/constants/hrms';
import { confirmAction, notify } from '../../../src/utils/feedback';
import { useI18n } from '../../../src/i18n/I18nContext';

interface PickedFile {
  uri: string;
  name: string;
  mimeType: string;
}

export default function HRMSExpensesScreen() {
  const { t: _t } = useI18n();
  const { colors } = useTheme();
  const { user } = useAuth();
  const currency = user?.currency_symbol || '₹';
  const apiBase = getDefaultApiBaseUrl();
  const isAdmin = ['Admin', 'Manager', 'Superadmin'].includes(user?.role || '');

  const nowMY = getLocalMonthYear();
  const [month, setMonth] = useState(nowMY.month);
  const [year, setYear] = useState(nowMY.year);
  const [allTime, setAllTime] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [search, setSearch] = useState('');

  const [claims, setClaims] = useState<any[]>([]);
  const [metrics, setMetrics] = useState<any>({});
  const [employees, setEmployees] = useState<any[]>([]);
  const [myEmpId, setMyEmpId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [policy, setPolicy] = useState({
    mileage_rate_per_km: '10',
    per_diem_limit: '1500',
    require_receipt_above: '500',
    auto_sync_to_payroll: true,
  });

  // Submit Modal
  const [submitOpen, setSubmitOpen] = useState(false);
  const [claimForm, setClaimForm] = useState({
    claim_type: 'Expense' as 'Expense' | 'Travel' | 'Mileage',
    employee_id: '',
    title: '',
    category: 'General',
    expense_date: getLocalDateString(),
    travel_from: '',
    travel_to: '',
    distance_km: '',
    mileage_rate: '10',
    amount: '',
    merchant: '',
    description: '',
    auto_approve: false,
  });
  const [pickedReceipt, setPickedReceipt] = useState<PickedFile | null>(null);

  // Review / Pay Modal
  const [reviewModal, setReviewModal] = useState<{ item: any; mode: 'Approve' | 'Reject' | 'Pay' } | null>(null);
  const [reviewForm, setReviewForm] = useState({
    approved_amount: '',
    reviewer_notes: '',
    payout_mode: 'Direct Bank',
  });

  // Policy Modal
  const [policyOpen, setPolicyOpen] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (!allTime) {
        qs.set('month', String(month));
        qs.set('year', String(year));
      }
      if (statusFilter !== 'All') qs.set('status', statusFilter);

      const sumQs = new URLSearchParams({ action: 'summary' });
      if (!allTime) {
        sumQs.set('month', String(month));
        sumQs.set('year', String(year));
      }

      const [listRes, sumRes, empRes] = await Promise.all([
        apiFetch(`/hrms/expenses?${qs.toString()}`).catch(() => ({ success: false })),
        apiFetch(`/hrms/expenses?${sumQs.toString()}`).catch(() => ({ success: false })),
        isAdmin ? apiFetch('/hrms/employees?status=Active').catch(() => ({ success: false })) : Promise.resolve({ success: false }),
      ]);

      if (listRes?.success && Array.isArray(listRes.data)) {
        setClaims(listRes.data);
        if (listRes.my_employee_id != null) setMyEmpId(Number(listRes.my_employee_id));
      }
      const sObj = (sumRes as any)?.data?.settings || (listRes as any)?.settings;
      if (sObj) {
        setPolicy({
          mileage_rate_per_km: String(sObj.mileage_rate_per_km ?? '10'),
          per_diem_limit: String(sObj.per_diem_limit ?? '1500'),
          require_receipt_above: String(sObj.require_receipt_above ?? '500'),
          auto_sync_to_payroll: Boolean(Number(sObj.auto_sync_to_payroll ?? 1)),
        });
      }
      if ((sumRes as any)?.success && (sumRes as any).data?.metrics) {
        setMetrics((sumRes as any).data.metrics);
      }
      if ((empRes as any)?.success && Array.isArray((empRes as any).data)) {
        setEmployees((empRes as any).data);
      }
    } finally {
      setLoading(false);
    }
  }, [month, year, allTime, statusFilter, isAdmin]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredClaims = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return claims;
    return claims.filter((c) =>
      `${c.claim_number || ''} ${c.title || ''} ${c.employee_name || ''} ${c.emp_code || ''} ${c.merchant || ''} ${c.travel_from || ''} ${c.travel_to || ''}`
        .toLowerCase()
        .includes(q)
    );
  }, [claims, search]);

  const openNewClaimModal = (type: 'Expense' | 'Travel' | 'Mileage' = 'Expense') => {
    setClaimForm({
      claim_type: type,
      employee_id: myEmpId ? String(myEmpId) : (employees[0]?.id ? String(employees[0].id) : ''),
      title: '',
      category: type === 'Mileage' ? 'Mileage' : type === 'Travel' ? 'Travel' : 'General',
      expense_date: getLocalDateString(),
      travel_from: '',
      travel_to: '',
      distance_km: '',
      mileage_rate: policy.mileage_rate_per_km || '10',
      amount: '',
      merchant: '',
      description: '',
      auto_approve: false,
    });
    setPickedReceipt(null);
    setSubmitOpen(true);
  };

  const updateMileageCalc = (field: 'distance_km' | 'mileage_rate', val: string) => {
    setClaimForm((prev) => {
      const next = { ...prev, [field]: val };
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

  const handleAutoFillGpsMileage = async () => {
    const d = claimForm.expense_date || getLocalDateString();
    const qEmp = isAdmin && claimForm.employee_id ? `&employee_id=${claimForm.employee_id}` : '';
    const res = await apiFetch(`/hrms/expenses?action=gps_mileage&date=${d}${qEmp}`);
    if (res.success && res.data) {
      const { distance_km, mileage_rate, suggested_amount, points_count, start_address, end_address } = res.data;
      if (!distance_km || Number(distance_km) <= 0) {
        notify(_t('No GPS Trail'), `${_t('No GPS movement distance found for')} ${d}.`);
        return;
      }
      setClaimForm((prev) => {
        const rate = parseFloat(prev.mileage_rate || mileage_rate || '10') || 10;
        const amt = suggested_amount ? String(suggested_amount) : (Number(distance_km) * rate).toFixed(2);
        return {
          ...prev,
          distance_km: String(distance_km),
          mileage_rate: String(rate),
          amount: amt,
          travel_from: prev.travel_from || (start_address || '').slice(0, 80),
          travel_to: prev.travel_to || (end_address || '').slice(0, 80),
        };
      });
      notify(_t('GPS Calculated'), `${distance_km} km ${_t('from')} ${points_count} ${_t('GPS points')}.`);
    } else {
      notify(_t('Error'), res.error || _t('Could not compute GPS mileage.'));
    }
  };

  const pickPhotoFromCamera = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync().catch(() => ({ granted: false }));
    if (!perm.granted) {
      notify(_t("Permission Needed"), _t("Allow camera permission to capture bill photos."));
      return;
    }
    const res = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      quality: 0.75,
    }).catch(() => null);
    if (res && !res.canceled && res.assets?.[0]) {
      const a = res.assets[0];
      setPickedReceipt({
        uri: a.uri,
        name: a.fileName || `receipt_${Date.now()}.jpg`,
        mimeType: a.mimeType || 'image/jpeg',
      });
    }
  };

  const pickReceiptFile = async () => {
    const res = await DocumentPicker.getDocumentAsync({
      type: ['image/*', 'application/pdf'],
      copyToCacheDirectory: true,
    }).catch(() => null);
    if (res && !res.canceled && res.assets?.[0]) {
      const a = res.assets[0];
      setPickedReceipt({
        uri: a.uri,
        name: a.name || `receipt_${Date.now()}`,
        mimeType: a.mimeType || 'application/octet-stream',
      });
    }
  };

  const handleSubmitClaim = async () => {
    if (!claimForm.title.trim()) {
      notify(_t("Required"), _t("Enter a title for this expense claim."));
      return;
    }
    const amtNum = parseFloat(claimForm.amount) || 0;
    if (amtNum <= 0) {
      notify(_t("Invalid Amount"), _t("Claim amount must be greater than zero."));
      return;
    }
    const threshold = parseFloat(policy.require_receipt_above) || 0;
    if (!isAdmin && claimForm.claim_type !== 'Mileage' && threshold > 0 && amtNum > threshold && !pickedReceipt) {
      notify(_t("Receipt Required"), `${_t("Claims above")} ${currency}${threshold} ${_t("require a bill or photo receipt.")}`);
      return;
    }

    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('claim_type', claimForm.claim_type);
      fd.append('title', claimForm.title.trim());
      fd.append('category', claimForm.category);
      fd.append('expense_date', claimForm.expense_date.trim());
      fd.append('amount', String(amtNum));
      if (isAdmin && claimForm.employee_id) fd.append('employee_id', claimForm.employee_id);
      if (claimForm.travel_from.trim()) fd.append('travel_from', claimForm.travel_from.trim());
      if (claimForm.travel_to.trim()) fd.append('travel_to', claimForm.travel_to.trim());
      if (claimForm.distance_km.trim()) fd.append('distance_km', claimForm.distance_km.trim());
      if (claimForm.mileage_rate.trim()) fd.append('mileage_rate', claimForm.mileage_rate.trim());
      if (claimForm.merchant.trim()) fd.append('merchant', claimForm.merchant.trim());
      if (claimForm.description.trim()) fd.append('description', claimForm.description.trim());
      if (isAdmin && claimForm.auto_approve) fd.append('auto_approve', '1');
      if (pickedReceipt) {
        fd.append('receipt', {
          uri: pickedReceipt.uri,
          name: pickedReceipt.name,
          type: pickedReceipt.mimeType,
        } as any);
      }

      const res = await apiFetch('/hrms/expenses', {
        method: 'POST',
        body: fd,
      });
      if (res.success) {
        notify(_t("Submitted"), res.message || _t("Expense claim submitted."));
        setSubmitOpen(false);
        void loadData();
      } else {
        notify(_t("Error"), res.error || _t("Could not submit claim."));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmReview = async () => {
    if (!reviewModal) return;
    const { item, mode } = reviewModal;
    const targetStatus = mode === 'Approve' ? 'Approved' : mode === 'Pay' ? 'Paid' : 'Rejected';
    setSaving(true);
    try {
      const res = await apiFetch('/hrms/expenses', {
        method: 'PUT',
        body: JSON.stringify({
          id: item.id,
          status: targetStatus,
          approved_amount: mode === 'Approve' ? (reviewForm.approved_amount || item.amount) : undefined,
          reviewer_notes: reviewForm.reviewer_notes.trim(),
          payout_mode: mode === 'Pay' ? reviewForm.payout_mode : undefined,
        }),
      });
      if (res.success) {
        notify(_t("Updated"), res.message || _t("Claim updated."));
        setReviewModal(null);
        void loadData();
      } else {
        notify(_t("Error"), res.error || _t("Could not update claim."));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item: any) => {
    const ok = await confirmAction(
      _t("Delete Claim"),
      `${_t("Remove")} ${item.claim_number || item.title}?`,
      _t("Delete"),
      true
    );
    if (!ok) return;
    const res = await apiFetch(`/hrms/expenses?id=${item.id}`, { method: 'DELETE' });
    if (res.success) {
      notify(_t("Removed"), _t("Expense claim deleted."));
      void loadData();
    } else {
      notify(_t("Error"), res.error || _t("Could not remove claim."));
    }
  };

  const handleSavePolicy = async () => {
    setSaving(true);
    try {
      const res = await apiFetch('/hrms/expenses?action=settings', {
        method: 'POST',
        body: JSON.stringify({
          mileage_rate_per_km: parseFloat(policy.mileage_rate_per_km) || 10,
          per_diem_limit: parseFloat(policy.per_diem_limit) || 1500,
          require_receipt_above: parseFloat(policy.require_receipt_above) || 500,
          auto_sync_to_payroll: policy.auto_sync_to_payroll ? 1 : 0,
        }),
      });
      if (res.success) {
        notify(_t("Saved"), _t("Expense policy updated."));
        setPolicyOpen(false);
      } else {
        notify(_t("Error"), res.error || _t("Could not update policy."));
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={loadData} />}
      >
        {/* Header & Month Stepper */}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 21, fontWeight: '800', color: colors.text }}>
              {_t("Expenses & Travel")}
            </Text>
            <Text style={{ fontSize: 11.5, color: colors.textMuted }}>
              {_t("Claims, receipts, mileage & payroll sync")}
            </Text>
          </View>
          {isAdmin ? (
            <Button
              title={_t("Policy")}
              variant="outline"
              style={{ height: 32, paddingHorizontal: 10 }}
              icon={<Settings size={13} color={colors.text} />}
              onPress={() => setPolicyOpen(true)}
            />
          ) : null}
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          {!allTime ? (
            <Card style={{ flex: 1, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 8 }}>
              <TouchableOpacity
                style={{ padding: 4 }}
                onPress={() => {
                  if (month === 1) {
                    setMonth(12);
                    setYear((y) => y - 1);
                  } else setMonth((m) => m - 1);
                }}
              >
                <ChevronLeft size={17} color={colors.text} />
              </TouchableOpacity>
              <Text style={{ fontSize: 13, fontWeight: '800', color: colors.text }}>
                {MONTH_NAMES[month - 1].slice(0, 3)} {year}
              </Text>
              <TouchableOpacity
                style={{ padding: 4 }}
                onPress={() => {
                  if (month === 12) {
                    setMonth(1);
                    setYear((y) => y + 1);
                  } else setMonth((m) => m + 1);
                }}
              >
                <ChevronRight size={17} color={colors.text} />
              </TouchableOpacity>
            </Card>
          ) : (
            <Card style={{ flex: 1, padding: 10 }}>
              <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.text }}>{_t("Showing All Months")}</Text>
            </Card>
          )}
          <Button
            title={allTime ? _t("By Month") : _t("All Time")}
            variant="outline"
            style={{ height: 36, paddingHorizontal: 12 }}
            onPress={() => setAllTime((v) => !v)}
          />
        </View>

        {/* KPI Cards */}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Card style={{ flex: 1, padding: 11 }}>
            <Text style={{ fontSize: 10, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' }}>{_t("Pending")}</Text>
            <Text style={{ fontSize: 15, fontWeight: '800', color: colors.warning, marginTop: 2 }}>
              {formatMoneyExact(metrics.pending_amount || 0, currency)}
            </Text>
            <Text style={{ fontSize: 10, color: colors.textSubtle }}>{metrics.pending_count || 0} {_t("claims")}</Text>
          </Card>
          <Card style={{ flex: 1, padding: 11 }}>
            <Text style={{ fontSize: 10, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' }}>{_t("Approved")}</Text>
            <Text style={{ fontSize: 15, fontWeight: '800', color: colors.accent, marginTop: 2 }}>
              {formatMoneyExact(metrics.approved_amount || 0, currency)}
            </Text>
            <Text style={{ fontSize: 10, color: colors.textSubtle }}>{metrics.approved_count || 0} {_t("queued")}</Text>
          </Card>
          <Card style={{ flex: 1, padding: 11 }}>
            <Text style={{ fontSize: 10, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' }}>{_t("Paid")}</Text>
            <Text style={{ fontSize: 15, fontWeight: '800', color: colors.success, marginTop: 2 }}>
              {formatMoneyExact(metrics.paid_amount || 0, currency)}
            </Text>
            <Text style={{ fontSize: 10, color: colors.textSubtle }}>{metrics.paid_count || 0} {_t("settled")}</Text>
          </Card>
        </View>

        {/* Action Buttons */}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button
            title={_t("Submit Claim")}
            icon={<Plus size={14} color="#ffffff" />}
            style={{ flex: 1.2, height: 38, backgroundColor: colors.accent }}
            onPress={() => openNewClaimModal('Expense')}
          />
          <Button
            title={_t("Log Mileage")}
            variant="outline"
            icon={<Car size={14} color={colors.accent} />}
            style={{ flex: 1, height: 38 }}
            onPress={() => openNewClaimModal('Mileage')}
          />
        </View>

        <SearchBar value={search} onChangeText={setSearch} placeholder={_t("Search title, #EXP, staff, route...")} />

        {/* Status Chips */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          {EXPENSE_STATUSES.map((st) => (
            <Button
              key={st}
              title={st}
              variant={statusFilter === st ? 'primary' : 'outline'}
              style={{ height: 30, paddingHorizontal: 12 }}
              onPress={() => setStatusFilter(st)}
            />
          ))}
        </ScrollView>

        {/* Claims List */}
        {filteredClaims.length === 0 ? (
          <Card style={{ alignItems: 'center', paddingVertical: 26, gap: 6 }}>
            <Receipt size={26} color={colors.textSubtle} />
            <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{_t("No expense claims found")}</Text>
            <Text style={{ fontSize: 11.5, color: colors.textMuted }}>{_t("Tap Submit Claim or Log Mileage to add a reimbursement.")}</Text>
          </Card>
        ) : (
          filteredClaims.map((item) => (
            <Card key={String(item.id)} style={{ gap: 8 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>{item.title}</Text>
                  <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 1 }}>
                    {item.claim_number || `#${item.id}`} • {item.employee_name} • {item.expense_date}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] }}>
                    {formatMoneyExact(item.status === 'Approved' || item.status === 'Paid' ? (item.approved_amount ?? item.amount) : item.amount, currency)}
                  </Text>
                  <Badge label={item.status} tone={getStatusTone(item.status)} />
                </View>
              </View>

              <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <Badge label={item.claim_type} tone="info" />
                <Badge label={item.category} tone="neutral" />
                {item.payout_mode && item.status === 'Paid' ? (
                  <Badge label={item.payout_mode} tone="success" />
                ) : null}
              </View>

              {item.travel_from || item.travel_to || Number(item.distance_km || 0) > 0 ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  <MapPin size={12} color={colors.accent} />
                  <Text style={{ fontSize: 11.5, color: colors.textMuted }}>
                    {item.travel_from || 'Start'} → {item.travel_to || 'End'}
                    {Number(item.distance_km || 0) > 0 ? ` (${item.distance_km} km @ ${currency}${item.mileage_rate || policy.mileage_rate_per_km}/km)` : ''}
                  </Text>
                </View>
              ) : null}

              {item.merchant ? (
                <Text style={{ fontSize: 11.5, color: colors.textMuted }}>{_t("Merchant:")} {item.merchant}</Text>
              ) : null}
              {item.description ? (
                <Text style={{ fontSize: 11.5, color: colors.textSubtle }}>{item.description}</Text>
              ) : null}
              {item.reviewer_notes ? (
                <Text style={{ fontSize: 11, color: colors.textMuted, fontStyle: 'italic' }}>
                  {_t("Reviewer:")} {item.reviewer_notes}
                </Text>
              ) : null}

              <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', paddingTop: 2 }}>
                {item.receipt_path ? (
                  <Button
                    title={_t("View Receipt")}
                    variant="outline"
                    style={{ height: 30, paddingHorizontal: 10 }}
                    icon={<Eye size={12} color={colors.accent} />}
                    onPress={() => Linking.openURL(`${apiBase}/${item.receipt_path}`).catch(() => {})}
                  />
                ) : null}

                {isAdmin && item.status === 'Pending' ? (
                  <>
                    <Button
                      title={_t("Approve")}
                      style={{ height: 30, paddingHorizontal: 12, backgroundColor: colors.accent }}
                      icon={<Check size={12} color="#ffffff" />}
                      onPress={() => {
                        setReviewForm({ approved_amount: String(item.amount), reviewer_notes: '', payout_mode: 'Direct Bank' });
                        setReviewModal({ item, mode: 'Approve' });
                      }}
                    />
                    <Button
                      title={_t("Reject")}
                      variant="danger"
                      style={{ height: 30, paddingHorizontal: 12 }}
                      onPress={() => {
                        setReviewForm({ approved_amount: '0', reviewer_notes: '', payout_mode: 'Direct Bank' });
                        setReviewModal({ item, mode: 'Reject' });
                      }}
                    />
                  </>
                ) : null}

                {isAdmin && item.status === 'Approved' ? (
                  <Button
                    title={_t("Mark Paid")}
                    style={{ height: 30, paddingHorizontal: 12, backgroundColor: colors.success }}
                    icon={<Banknote size={12} color="#ffffff" />}
                    onPress={() => {
                      setReviewForm({ approved_amount: String(item.approved_amount ?? item.amount), reviewer_notes: '', payout_mode: 'Direct Bank' });
                      setReviewModal({ item, mode: 'Pay' });
                    }}
                  />
                ) : null}

                {item.status === 'Pending' || (isAdmin && item.status === 'Rejected') ? (
                  <Button
                    title={_t("Delete")}
                    variant="outline"
                    style={{ height: 30, paddingHorizontal: 10 }}
                    icon={<Trash2 size={12} color={colors.danger} />}
                    onPress={() => handleDelete(item)}
                  />
                ) : null}
              </View>
            </Card>
          ))
        )}
      </ScrollView>

      {/* Submit Claim Modal */}
      <KeyboardModal visible={submitOpen} onRequestClose={() => setSubmitOpen(false)}>
        <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '92%', paddingBottom: 24, gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{_t("New Expense / Travel Claim")}</Text>
            <TouchableOpacity onPress={() => setSubmitOpen(false)}>
              <X size={20} color={colors.textMuted} />
            </TouchableOpacity>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {(['Expense', 'Travel', 'Mileage'] as const).map((ct) => (
                <Button
                  key={ct}
                  title={ct}
                  variant={claimForm.claim_type === ct ? 'primary' : 'outline'}
                  style={{ flex: 1, height: 32 }}
                  onPress={() =>
                    setClaimForm((p) => ({
                      ...p,
                      claim_type: ct,
                      category: ct === 'Mileage' ? 'Mileage' : ct === 'Travel' ? 'Travel' : (p.category === 'Mileage' ? 'General' : p.category),
                    }))
                  }
                />
              ))}
            </View>

            {isAdmin && employees.length > 0 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {employees.slice(0, 25).map((e) => (
                  <Button
                    key={e.id}
                    title={`${e.first_name} ${e.last_name}`}
                    variant={claimForm.employee_id === String(e.id) ? 'primary' : 'outline'}
                    style={{ height: 28, paddingHorizontal: 10 }}
                    onPress={() => setClaimForm((p) => ({ ...p, employee_id: String(e.id) }))}
                  />
                ))}
              </ScrollView>
            ) : null}

            <FieldInput
              label={_t("Claim Title *")}
              value={claimForm.title}
              onChangeText={(v) => setClaimForm((p) => ({ ...p, title: v }))}
              placeholder={claimForm.claim_type === 'Mileage' ? _t("Client site trip") : _t("Hotel / Flight / Meal")}
            />

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {EXPENSE_CATEGORIES.map((c) => (
                <Button
                  key={c}
                  title={c}
                  variant={claimForm.category === c ? 'primary' : 'outline'}
                  style={{ height: 28, paddingHorizontal: 10 }}
                  onPress={() => setClaimForm((p) => ({ ...p, category: c }))}
                />
              ))}
            </ScrollView>

            <DatePickerField
              label={_t("Expense Date")}
              value={claimForm.expense_date}
              onChange={(v) => setClaimForm((p) => ({ ...p, expense_date: v }))}
            />

            {claimForm.claim_type === 'Travel' || claimForm.claim_type === 'Mileage' ? (
              <Card style={{ backgroundColor: colors.cardMuted, gap: 8 }}>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <FieldInput
                      label={_t("From")}
                      value={claimForm.travel_from}
                      onChangeText={(v) => setClaimForm((p) => ({ ...p, travel_from: v }))}
                      placeholder="Origin"
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <FieldInput
                      label={_t("To")}
                      value={claimForm.travel_to}
                      onChangeText={(v) => setClaimForm((p) => ({ ...p, travel_to: v }))}
                      placeholder="Destination"
                    />
                  </View>
                </View>
                {claimForm.claim_type === 'Mileage' ? (
                  <View style={{ gap: 8 }}>
                    <Button
                      title={_t("Auto-Fill GPS Distance")}
                      variant="outline"
                      icon={<MapPin size={13} color={colors.accent} />}
                      style={{ height: 32 }}
                      onPress={handleAutoFillGpsMileage}
                    />
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <View style={{ flex: 1 }}>
                        <FieldInput
                          label={_t("Distance (km) *")}
                          value={claimForm.distance_km}
                          onChangeText={(v) => updateMileageCalc('distance_km', v)}
                          keyboardType="numeric"
                          placeholder="40"
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <FieldInput
                          label={`${_t("Rate")} (${currency}/km)`}
                          value={claimForm.mileage_rate}
                          onChangeText={(v) => updateMileageCalc('mileage_rate', v)}
                          keyboardType="numeric"
                        />
                      </View>
                    </View>
                  </View>
                ) : null}
              </Card>
            ) : null}

            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <FieldInput
                  label={`${_t("Amount")} (${currency}) *`}
                  value={claimForm.amount}
                  onChangeText={(v) => setClaimForm((p) => ({ ...p, amount: v }))}
                  keyboardType="numeric"
                  placeholder="0.00"
                />
              </View>
              <View style={{ flex: 1 }}>
                <FieldInput
                  label={_t("Merchant")}
                  value={claimForm.merchant}
                  onChangeText={(v) => setClaimForm((p) => ({ ...p, merchant: v }))}
                  placeholder="Uber / IndiGo"
                />
              </View>
            </View>

            {/* Receipt Attachment */}
            <Card style={{ backgroundColor: colors.cardMuted, gap: 8 }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>
                {_t("Bill / Receipt Photo")}
                {claimForm.claim_type !== 'Mileage' && Number(policy.require_receipt_above) > 0
                  ? ` (${_t("Required >")} ${currency}${policy.require_receipt_above})`
                  : ''}
              </Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Button
                  title={_t("Camera")}
                  variant="outline"
                  icon={<Camera size={13} color={colors.accent} />}
                  style={{ flex: 1, height: 34 }}
                  onPress={pickPhotoFromCamera}
                />
                <Button
                  title={_t("File / PDF")}
                  variant="outline"
                  icon={<Upload size={13} color={colors.accent} />}
                  style={{ flex: 1, height: 34 }}
                  onPress={pickReceiptFile}
                />
              </View>
              {pickedReceipt ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  {pickedReceipt.mimeType.startsWith('image/') ? (
                    <Image source={{ uri: pickedReceipt.uri }} style={{ width: 42, height: 42, borderRadius: 6 }} />
                  ) : null}
                  <Text style={{ flex: 1, fontSize: 11.5, color: colors.text }} numberOfLines={1}>
                    {pickedReceipt.name}
                  </Text>
                  <TouchableOpacity onPress={() => setPickedReceipt(null)}>
                    <X size={16} color={colors.danger} />
                  </TouchableOpacity>
                </View>
              ) : null}
            </Card>

            <FieldInput
              label={_t("Business Notes")}
              value={claimForm.description}
              onChangeText={(v) => setClaimForm((p) => ({ ...p, description: v }))}
              placeholder={_t("Optional notes...")}
              multiline
            />

            {isAdmin ? (
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 12.5, fontWeight: '600', color: colors.text }}>{_t("Auto-Approve Claim")}</Text>
                <Switch
                  value={claimForm.auto_approve}
                  onValueChange={(v) => setClaimForm((p) => ({ ...p, auto_approve: v }))}
                />
              </View>
            ) : null}

            <Button
              title={_t("Submit Expense Claim")}
              loading={saving}
              onPress={handleSubmitClaim}
              style={{ backgroundColor: colors.accent, marginTop: 4 }}
            />
          </ScrollView>
        </Card>
      </KeyboardModal>

      {/* Approve / Reject / Mark Paid Modal */}
      <KeyboardModal visible={Boolean(reviewModal)} onRequestClose={() => setReviewModal(null)}>
        <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, paddingBottom: 24, gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>
              {reviewModal?.mode === 'Approve'
                ? _t("Approve Claim")
                : reviewModal?.mode === 'Pay'
                  ? _t("Mark Reimbursed")
                  : _t("Reject Claim")}
            </Text>
            <TouchableOpacity onPress={() => setReviewModal(null)}>
              <X size={20} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
          {reviewModal ? (
            <Text style={{ fontSize: 12, color: colors.textMuted }}>
              {reviewModal.item.claim_number} • {reviewModal.item.employee_name} ({formatMoneyExact(reviewModal.item.amount, currency)})
            </Text>
          ) : null}
          {reviewModal?.mode === 'Approve' ? (
            <FieldInput
              label={`${_t("Approved Amount")} (${currency})`}
              value={reviewForm.approved_amount}
              onChangeText={(v) => setReviewForm((p) => ({ ...p, approved_amount: v }))}
              keyboardType="numeric"
            />
          ) : null}
          {reviewModal?.mode === 'Pay' ? (
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {(['Direct Bank', 'UPI', 'Cash'] as const).map((pm) => (
                <Button
                  key={pm}
                  title={pm}
                  variant={reviewForm.payout_mode === pm ? 'primary' : 'outline'}
                  style={{ flex: 1, height: 32 }}
                  onPress={() => setReviewForm((p) => ({ ...p, payout_mode: pm }))}
                />
              ))}
            </View>
          ) : null}
          <FieldInput
            label={_t("Reviewer Note (optional)")}
            value={reviewForm.reviewer_notes}
            onChangeText={(v) => setReviewForm((p) => ({ ...p, reviewer_notes: v }))}
            placeholder={_t("Optional comment...")}
          />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button title={_t("Cancel")} variant="outline" style={{ flex: 1 }} onPress={() => setReviewModal(null)} />
            <Button
              title={_t("Confirm")}
              loading={saving}
              style={{
                flex: 1.4,
                backgroundColor:
                  reviewModal?.mode === 'Reject'
                    ? colors.danger
                    : reviewModal?.mode === 'Pay'
                      ? colors.success
                      : colors.accent,
              }}
              onPress={handleConfirmReview}
            />
          </View>
        </Card>
      </KeyboardModal>

      {/* Policy Modal */}
      <KeyboardModal visible={policyOpen} onRequestClose={() => setPolicyOpen(false)}>
        <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, paddingBottom: 24, gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{_t("Expense & Travel Policy")}</Text>
            <TouchableOpacity onPress={() => setPolicyOpen(false)}>
              <X size={20} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <FieldInput
                label={`${_t("Mileage")} (${currency}/km)`}
                value={policy.mileage_rate_per_km}
                onChangeText={(v) => setPolicy((p) => ({ ...p, mileage_rate_per_km: v }))}
                keyboardType="numeric"
              />
            </View>
            <View style={{ flex: 1 }}>
              <FieldInput
                label={`${_t("Receipt Above")} (${currency})`}
                value={policy.require_receipt_above}
                onChangeText={(v) => setPolicy((p) => ({ ...p, require_receipt_above: v }))}
                keyboardType="numeric"
              />
            </View>
          </View>
          <FieldInput
            label={`${_t("Daily Per-Diem Guide")} (${currency})`}
            value={policy.per_diem_limit}
            onChangeText={(v) => setPolicy((p) => ({ ...p, per_diem_limit: v }))}
            keyboardType="numeric"
          />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View style={{ flex: 1, paddingRight: 8 }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{_t("Auto-Sync to Monthly Payroll")}</Text>
              <Text style={{ fontSize: 11, color: colors.textMuted }}>
                {_t("Include approved claims automatically in employee payslips.")}
              </Text>
            </View>
            <Switch
              value={policy.auto_sync_to_payroll}
              onValueChange={(v) => setPolicy((p) => ({ ...p, auto_sync_to_payroll: v }))}
            />
          </View>
          <Button title={_t("Save Policy")} loading={saving} onPress={handleSavePolicy} style={{ backgroundColor: colors.accent }} />
        </Card>
      </KeyboardModal>
    </View>
  );
}
