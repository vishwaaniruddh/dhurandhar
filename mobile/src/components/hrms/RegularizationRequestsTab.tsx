import React, { useState, useEffect, useCallback } from 'react';
import { View, Text, ScrollView, TouchableOpacity } from 'react-native';
import {
  CheckCircle2,
  XCircle,
  Clock,
  Home,
  Plus,
  Trash2,
  X,
} from 'lucide-react-native';
import { apiFetch } from '../../api/client';
import { useTheme } from '../../context/ThemeContext';
import { Card, Badge, Button, FieldInput, KeyboardModal } from '../ui/Primitives';
import { getLocalDateString } from '../../constants/hrms';
import { notify } from '../../utils/feedback';
import { useI18n } from '../../i18n/I18nContext';

interface Props {
  isAdmin: boolean;
  myEmpId: number | null;
  employees: any[];
  allowWfh: boolean;
  wfhRequiresApproval: boolean;
  prefillRequest?: { key: number; request_type: 'Regularization' | 'WFH' } | null;
  onSummaryChange?: (pendingCount: number) => void;
  onApprovedRefresh?: () => void;
}

export const RegularizationRequestsTab: React.FC<Props> = ({
  isAdmin,
  myEmpId,
  employees,
  allowWfh,
  wfhRequiresApproval,
  prefillRequest,
  onSummaryChange,
  onApprovedRefresh,
}) => {
  const { t: _t } = useI18n();
  const { colors } = useTheme();
  const todayStr = getLocalDateString();

  const [requests, setRequests] = useState<any[]>([]);
  const [summary, setSummary] = useState({ pending_count: 0, approved_count: 0 });
  const [loading, setLoading] = useState(true);
  const [scope, setScope] = useState<'team' | 'mine'>(isAdmin ? 'team' : 'mine');
  const [statusFilter, setStatusFilter] = useState<string>('');

  const [modalOpen, setModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({
    request_type: 'Regularization' as 'Regularization' | 'WFH' | 'On-Duty',
    employee_id: myEmpId ? String(myEmpId) : 'me',
    from_date: todayStr,
    to_date: todayStr,
    requested_clock_in: '09:30',
    requested_clock_out: '18:30',
    requested_status: 'Present',
    requested_work_mode: 'office' as 'office' | 'wfh',
    reason: '',
  });

  const [reviewItem, setReviewItem] = useState<{ item: any; action: 'Approved' | 'Rejected' } | null>(null);
  const [reviewNotes, setReviewNotes] = useState('');
  const [reviewing, setReviewing] = useState(false);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (!isAdmin || scope === 'mine') qs.set('ess', '1');
      if (statusFilter) qs.set('status', statusFilter);
      const res = await apiFetch(`/hrms/attendance/regularizations?${qs.toString()}`);
      if (res?.success) {
        setRequests(Array.isArray(res.data) ? res.data : []);
        const nextSum = res.summary || { pending_count: 0, approved_count: 0 };
        setSummary(nextSum);
        if (onSummaryChange) onSummaryChange(Number(nextSum.pending_count || 0));
      }
    } finally {
      setLoading(false);
    }
  }, [isAdmin, scope, statusFilter, onSummaryChange]);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  useEffect(() => {
    if (!prefillRequest) return;
    const rt = prefillRequest.request_type || 'Regularization';
    setForm({
      request_type: rt,
      employee_id: myEmpId ? String(myEmpId) : 'me',
      from_date: todayStr,
      to_date: todayStr,
      requested_clock_in: rt === 'Regularization' ? '09:30' : '',
      requested_clock_out: rt === 'Regularization' ? '18:30' : '',
      requested_status: 'Present',
      requested_work_mode: rt === 'WFH' ? 'wfh' : 'office',
      reason: '',
    });
    setModalOpen(true);
  }, [prefillRequest, myEmpId, todayStr]);

  const openModal = (type: 'Regularization' | 'WFH') => {
    setForm({
      request_type: type,
      employee_id: myEmpId ? String(myEmpId) : (employees[0]?.id ? String(employees[0].id) : 'me'),
      from_date: todayStr,
      to_date: todayStr,
      requested_clock_in: type === 'Regularization' ? '09:30' : '',
      requested_clock_out: type === 'Regularization' ? '18:30' : '',
      requested_status: 'Present',
      requested_work_mode: type === 'WFH' ? 'wfh' : 'office',
      reason: '',
    });
    setModalOpen(true);
  };

  const handleSubmit = async () => {
    if (!form.reason.trim()) {
      notify(_t("Required"), _t("Please provide a reason."));
      return;
    }
    setSubmitting(true);
    try {
      const payload: Record<string, any> = {
        request_type: form.request_type,
        from_date: form.from_date.trim(),
        to_date: form.request_type === 'Regularization' ? form.from_date.trim() : (form.to_date.trim() || form.from_date.trim()),
        requested_clock_in: form.request_type !== 'WFH' ? (form.requested_clock_in.trim() || null) : null,
        requested_clock_out: form.request_type !== 'WFH' ? (form.requested_clock_out.trim() || null) : null,
        requested_status: form.requested_status,
        requested_work_mode: form.request_type === 'WFH' ? 'wfh' : form.requested_work_mode,
        reason: form.reason.trim(),
      };
      if (isAdmin && form.employee_id) {
        payload.employee_id = form.employee_id;
      }
      const res = await apiFetch('/hrms/attendance/regularizations', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (res.success) {
        notify(_t("Submitted"), res.message || _t("Request submitted."));
        setModalOpen(false);
        loadRequests();
      } else {
        notify(_t("Error"), res.error || _t("Could not submit request."));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleReviewConfirm = async () => {
    if (!reviewItem) return;
    setReviewing(true);
    try {
      const res = await apiFetch('/hrms/attendance/regularizations', {
        method: 'PUT',
        body: JSON.stringify({
          id: reviewItem.item.id,
          status: reviewItem.action,
          reviewer_notes: reviewNotes.trim(),
        }),
      });
      if (res.success) {
        notify(_t("Updated"), res.message || _t("Request updated."));
        setReviewItem(null);
        setReviewNotes('');
        loadRequests();
        if (onApprovedRefresh) onApprovedRefresh();
      } else {
        notify(_t("Error"), res.error || _t("Failed to update request."));
      }
    } finally {
      setReviewing(false);
    }
  };

  const handleCancel = async (id: number) => {
    const res = await apiFetch(`/hrms/attendance/regularizations?id=${id}`, { method: 'DELETE' });
    if (res.success) {
      notify(_t("Cancelled"), _t("Request cancelled."));
      loadRequests();
    } else {
      notify(_t("Error"), res.error || _t("Could not cancel request."));
    }
  };

  const getTone = (st: string) => {
    if (st === 'Approved') return 'success' as const;
    if (st === 'Rejected') return 'danger' as const;
    return 'warning' as const;
  };

  return (
    <View style={{ gap: 12 }}>
      {allowWfh ? (
        <Card style={{ backgroundColor: colors.cardMuted, padding: 11 }}>
          <Text style={{ fontSize: 11.5, color: colors.textMuted, lineHeight: 17 }}>
            {wfhRequiresApproval
              ? _t("WFH Policy: Manager pre-approval is required before clocking in from Home.")
              : _t("WFH Policy: Direct WFH check-in is active. Use this screen for missed punch regularizations or planned WFH notices.")}
          </Text>
        </Card>
      ) : null}

      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Card style={{ flex: 1, padding: 12 }}>
          <Text style={{ fontSize: 10.5, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' }}>
            {_t("Pending")}
          </Text>
          <Text style={{ fontSize: 20, fontWeight: '800', color: colors.warning, marginTop: 2 }}>
            {summary.pending_count || 0}
          </Text>
        </Card>
        <Card style={{ flex: 1, padding: 12 }}>
          <Text style={{ fontSize: 10.5, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' }}>
            {_t("Approved")}
          </Text>
          <Text style={{ fontSize: 20, fontWeight: '800', color: colors.success, marginTop: 2 }}>
            {summary.approved_count || 0}
          </Text>
        </Card>
      </View>

      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button
          title={_t("Regularize Punch")}
          icon={<Plus size={14} color="#ffffff" />}
          style={{ flex: 1, height: 36, backgroundColor: colors.accent }}
          onPress={() => openModal('Regularization')}
        />
        {allowWfh ? (
          <Button
            title={_t("Request WFH")}
            variant="outline"
            icon={<Home size={14} color={colors.accent} />}
            style={{ flex: 1, height: 36 }}
            onPress={() => openModal('WFH')}
          />
        ) : null}
      </View>

      {isAdmin ? (
        <View style={{ flexDirection: 'row', gap: 6 }}>
          <Button
            title={_t("Team Queue")}
            variant={scope === 'team' ? 'primary' : 'outline'}
            style={{ flex: 1, height: 32 }}
            onPress={() => setScope('team')}
          />
          <Button
            title={_t("My Requests")}
            variant={scope === 'mine' ? 'primary' : 'outline'}
            style={{ flex: 1, height: 32 }}
            onPress={() => setScope('mine')}
          />
        </View>
      ) : null}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
        {[
          { val: '', label: 'All' },
          { val: 'Pending', label: 'Pending' },
          { val: 'Approved', label: 'Approved' },
          { val: 'Rejected', label: 'Rejected' },
        ].map((f) => (
          <Button
            key={f.val || 'all'}
            title={_t(f.label)}
            variant={statusFilter === f.val ? 'primary' : 'outline'}
            style={{ height: 30, paddingHorizontal: 12 }}
            onPress={() => setStatusFilter(f.val)}
          />
        ))}
      </ScrollView>

      {loading ? (
        <Card>
          <Text style={{ textAlign: 'center', color: colors.textMuted, paddingVertical: 18, fontSize: 12 }}>
            {_t("Loading requests...")}
          </Text>
        </Card>
      ) : requests.length === 0 ? (
        <Card>
          <Text style={{ textAlign: 'center', color: colors.textMuted, paddingVertical: 20, fontSize: 12.5 }}>
            {_t("No regularization or WFH requests found.")}
          </Text>
        </Card>
      ) : (
        requests.map((item) => (
          <Card key={String(item.id)} style={{ gap: 8 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>{item.employee_name}</Text>
                <Text style={{ fontSize: 11, color: colors.textMuted }}>
                  {item.emp_code || `#${item.employee_id}`} • {item.from_date}
                  {item.to_date !== item.from_date ? ` → ${item.to_date}` : ''}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 4 }}>
                <Badge label={item.request_type} tone={item.request_type === 'WFH' ? 'info' : 'accent'} />
                <Badge label={item.status} tone={getTone(item.status)} />
              </View>
            </View>

            {item.request_type !== 'WFH' ? (
              <Text style={{ fontSize: 11.5, fontWeight: '600', color: colors.text }}>
                {_t("Requested:")} {item.requested_clock_in || '—'} – {item.requested_clock_out || '—'} • {item.requested_status || 'Present'} ({item.requested_work_mode === 'wfh' ? 'WFH' : 'Office'})
              </Text>
            ) : null}

            <Text style={{ fontSize: 12, color: colors.textMuted }}>{item.reason}</Text>
            {item.reviewer_notes ? (
              <Text style={{ fontSize: 11, color: colors.textSubtle, fontStyle: 'italic' }}>
                {_t("Reviewer Note:")} {item.reviewer_notes}
              </Text>
            ) : null}

            {item.status === 'Pending' ? (
              <View style={{ flexDirection: 'row', gap: 8, paddingTop: 2 }}>
                {isAdmin ? (
                  <>
                    <Button
                      title={_t("Approve")}
                      style={{ flex: 1, height: 32, backgroundColor: colors.success }}
                      icon={<CheckCircle2 size={13} color="#ffffff" />}
                      onPress={() => {
                        setReviewNotes('');
                        setReviewItem({ item, action: 'Approved' });
                      }}
                    />
                    <Button
                      title={_t("Reject")}
                      variant="danger"
                      style={{ flex: 1, height: 32 }}
                      icon={<XCircle size={13} color="#ffffff" />}
                      onPress={() => {
                        setReviewNotes('');
                        setReviewItem({ item, action: 'Rejected' });
                      }}
                    />
                  </>
                ) : null}
                {Number(item.employee_id) === Number(myEmpId) || isAdmin ? (
                  <Button
                    title={_t("Cancel")}
                    variant="outline"
                    style={{ height: 32, paddingHorizontal: 12 }}
                    icon={<Trash2 size={13} color={colors.textMuted} />}
                    onPress={() => handleCancel(Number(item.id))}
                  />
                ) : null}
              </View>
            ) : null}
          </Card>
        ))
      )}

      {/* Create Request Modal */}
      <KeyboardModal visible={modalOpen} onRequestClose={() => setModalOpen(false)}>
        <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '90%', paddingBottom: 24, gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Clock size={17} color={colors.accent} />
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>
                {form.request_type === 'WFH' ? _t("Work From Home Request") : _t("Attendance Regularization")}
              </Text>
            </View>
            <TouchableOpacity onPress={() => setModalOpen(false)}>
              <X size={20} color={colors.textMuted} />
            </TouchableOpacity>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {(allowWfh ? (['Regularization', 'WFH', 'On-Duty'] as const) : (['Regularization', 'On-Duty'] as const)).map((rt) => (
                <Button
                  key={rt}
                  title={rt}
                  variant={form.request_type === rt ? 'primary' : 'outline'}
                  style={{ flex: 1, height: 32 }}
                  onPress={() =>
                    setForm((p) => ({
                      ...p,
                      request_type: rt,
                      requested_work_mode: rt === 'WFH' ? 'wfh' : 'office',
                      to_date: rt === 'Regularization' ? p.from_date : p.to_date,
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
                    variant={form.employee_id === String(e.id) ? 'primary' : 'outline'}
                    style={{ height: 28, paddingHorizontal: 10 }}
                    onPress={() => setForm((p) => ({ ...p, employee_id: String(e.id) }))}
                  />
                ))}
              </ScrollView>
            ) : null}

            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <FieldInput
                  label={form.request_type === 'Regularization' ? _t("Date (YYYY-MM-DD)") : _t("From Date")}
                  value={form.from_date}
                  onChangeText={(v) => setForm((p) => ({ ...p, from_date: v, to_date: p.request_type === 'Regularization' ? v : p.to_date }))}
                  placeholder="2026-12-16"
                />
              </View>
              {form.request_type !== 'Regularization' ? (
                <View style={{ flex: 1 }}>
                  <FieldInput
                    label={_t("To Date")}
                    value={form.to_date}
                    onChangeText={(v) => setForm((p) => ({ ...p, to_date: v }))}
                    placeholder="2026-12-16"
                  />
                </View>
              ) : null}
            </View>

            {form.request_type !== 'WFH' ? (
              <>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <FieldInput
                      label={_t("Clock In (HH:MM)")}
                      value={form.requested_clock_in}
                      onChangeText={(v) => setForm((p) => ({ ...p, requested_clock_in: v }))}
                      placeholder="09:30"
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <FieldInput
                      label={_t("Clock Out (HH:MM)")}
                      value={form.requested_clock_out}
                      onChangeText={(v) => setForm((p) => ({ ...p, requested_clock_out: v }))}
                      placeholder="18:30"
                    />
                  </View>
                </View>

                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {(['Present', 'Late', 'Half-Day'] as const).map((st) => (
                    <Button
                      key={st}
                      title={st}
                      variant={form.requested_status === st ? 'primary' : 'outline'}
                      style={{ flex: 1, height: 30 }}
                      onPress={() => setForm((p) => ({ ...p, requested_status: st }))}
                    />
                  ))}
                </View>

                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <Button
                    title={_t("From Office")}
                    variant={form.requested_work_mode === 'office' ? 'primary' : 'outline'}
                    style={{ flex: 1, height: 30 }}
                    onPress={() => setForm((p) => ({ ...p, requested_work_mode: 'office' }))}
                  />
                  <Button
                    title={_t("WFH")}
                    variant={form.requested_work_mode === 'wfh' ? 'primary' : 'outline'}
                    style={{ flex: 1, height: 30 }}
                    onPress={() => setForm((p) => ({ ...p, requested_work_mode: 'wfh' }))}
                  />
                </View>
              </>
            ) : null}

            <FieldInput
              label={_t("Reason *")}
              value={form.reason}
              onChangeText={(v) => setForm((p) => ({ ...p, reason: v }))}
              placeholder={form.request_type === 'WFH' ? _t("Working remotely...") : _t("Forgot to clock out...")}
              multiline
            />

            <Button
              title={_t("Submit Request")}
              loading={submitting}
              onPress={handleSubmit}
              style={{ backgroundColor: colors.accent, marginTop: 4 }}
            />
          </ScrollView>
        </Card>
      </KeyboardModal>

      {/* Approve / Reject Modal */}
      <KeyboardModal visible={Boolean(reviewItem)} onRequestClose={() => setReviewItem(null)}>
        <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, paddingBottom: 24, gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>
              {reviewItem?.action === 'Approved' ? _t("Approve Request") : _t("Reject Request")}
            </Text>
            <TouchableOpacity onPress={() => setReviewItem(null)}>
              <X size={20} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
          {reviewItem ? (
            <Text style={{ fontSize: 12, color: colors.textMuted }}>
              {reviewItem.item.employee_name} • {reviewItem.item.request_type} ({reviewItem.item.from_date})
            </Text>
          ) : null}
          <FieldInput
            label={_t("Reviewer Note (optional)")}
            value={reviewNotes}
            onChangeText={setReviewNotes}
            placeholder={_t("Optional note...")}
          />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button title={_t("Cancel")} variant="outline" style={{ flex: 1 }} onPress={() => setReviewItem(null)} />
            <Button
              title={reviewItem?.action === 'Approved' ? _t("Confirm Approve") : _t("Confirm Reject")}
              loading={reviewing}
              style={{
                flex: 1.4,
                backgroundColor: reviewItem?.action === 'Approved' ? colors.success : colors.danger,
              }}
              onPress={handleReviewConfirm}
            />
          </View>
        </Card>
      </KeyboardModal>
    </View>
  );
};
