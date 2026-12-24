import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  Switch,
} from 'react-native';
import {
  Banknote,
  Calculator,
  Plus,
  Check,
  X,
  Trash2,
  UserMinus,
  IndianRupee,
} from 'lucide-react-native';
import { apiFetch } from '../../../src/api/client';
import { useTheme } from '../../../src/context/ThemeContext';
import { useAuth } from '../../../src/context/AuthContext';
import { Card, Badge, Button, FieldInput, KeyboardModal, SegmentedControl } from '../../../src/components/ui/Primitives';
import { formatMoney, getLocalDateString, getStatusTone } from '../../../src/constants/hrms';
import { confirmAction, notify } from '../../../src/utils/feedback';
import { useI18n } from '../../../src/i18n/I18nContext';

type Tab = 'loans' | 'fnf';

export default function HRMSLoansAndExitScreen() {
  const { t: _t } = useI18n();
  const { colors } = useTheme();
  const { user } = useAuth();
  const currency = user?.currency_symbol || '₹';
  const isAdmin = ['Admin', 'Manager', 'Superadmin'].includes(user?.role || '');

  const [tab, setTab] = useState<Tab>('loans');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [employees, setEmployees] = useState<any[]>([]);
  const [loans, setLoans] = useState<any[]>([]);
  const [loanSummary, setLoanSummary] = useState<any>({});
  const [resignations, setResignations] = useState<any[]>([]);

  // Request Loan Modal
  const [loanModal, setLoanModal] = useState(false);
  const [loanForm, setLoanForm] = useState({
    employee_id: '',
    loan_type: 'Salary Advance',
    principal_amount: '',
    interest_rate: '0',
    total_installments: '1',
    start_month: String(new Date().getMonth() + 1),
    start_year: String(new Date().getFullYear()),
    reason: '',
    auto_approve: true,
  });

  // Resignation Modal
  const [resignModal, setResignModal] = useState(false);
  const [resignForm, setResignForm] = useState({
    employee_id: '',
    resignation_date: getLocalDateString(),
    notice_period_days: '30',
    requested_last_date: '',
    reason: '',
  });

  // F&F Modal
  const [fnfModal, setFnfModal] = useState<any>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [lRes, rRes] = await Promise.all([
        apiFetch(`/hrms/loans${isAdmin ? '' : '?ess=1'}`),
        apiFetch(`/hrms/resignations?list=1${isAdmin ? '' : '&ess=1'}`),
      ]);
      if (lRes.success) {
        setLoans(lRes.data || []);
        setLoanSummary(lRes.summary || {});
      }
      if (rRes.success) {
        setResignations(Array.isArray(rRes.data) ? rRes.data : rRes.data ? [rRes.data] : []);
      }
      if (isAdmin) {
        const eRes = await apiFetch('/hrms/employees?status=Active');
        if (eRes.success && Array.isArray(eRes.data)) setEmployees(eRes.data);
      }
    } catch {
      notify(_t('Error'), _t('Failed to load Loans & Exit data.'));
    } finally {
      setLoading(false);
    }
  }, [isAdmin, _t]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSubmitLoan = async () => {
    const amt = parseFloat(loanForm.principal_amount) || 0;
    if (amt <= 0) {
      notify(_t('Required'), _t('Enter a valid loan amount.'));
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch('/hrms/loans', {
        method: 'POST',
        body: JSON.stringify({
          ...loanForm,
          principal_amount: amt,
          interest_rate: parseFloat(loanForm.interest_rate) || 0,
          total_installments: parseInt(loanForm.total_installments, 10) || 1,
          start_month: parseInt(loanForm.start_month, 10) || 1,
          start_year: parseInt(loanForm.start_year, 10) || new Date().getFullYear(),
        }),
      });
      if (res.success) {
        notify(_t('Submitted'), res.message || _t('Loan saved.'));
        setLoanModal(false);
        loadData();
      } else {
        notify(_t('Error'), res.error || _t('Failed to save loan.'));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleLoanStatus = async (id: number, status: string) => {
    const res = await apiFetch('/hrms/loans', {
      method: 'PUT',
      body: JSON.stringify({ id, status }),
    });
    if (res.success) {
      notify(_t('Updated'), res.message || _t('Loan updated.'));
      loadData();
    } else {
      notify(_t('Error'), res.error || _t('Failed.'));
    }
  };

  const handleDeleteLoan = async (id: number) => {
    const ok = await confirmAction(_t('Delete Loan'), _t('Remove this loan record?'), _t('Delete'), true);
    if (!ok) return;
    const res = await apiFetch(`/hrms/loans?id=${id}`, { method: 'DELETE' });
    if (res.success) {
      notify(_t('Deleted'), _t('Loan removed.'));
      loadData();
    }
  };

  const handleSubmitResignation = async () => {
    setSaving(true);
    try {
      const res = await apiFetch('/hrms/resignations', {
        method: 'POST',
        body: JSON.stringify({
          ...resignForm,
          notice_period_days: parseInt(resignForm.notice_period_days, 10) || 30,
        }),
      });
      if (res.success) {
        notify(_t('Submitted'), res.message || _t('Resignation submitted.'));
        setResignModal(false);
        loadData();
      } else {
        notify(_t('Error'), res.error || _t('Submission failed.'));
      }
    } finally {
      setSaving(false);
    }
  };

  const openFnf = (r: any) => {
    const base = r.fnf_settlement || r.fnf_preview || {};
    setFnfModal({
      resignation: r,
      resignation_id: r.id,
      employee_id: r.employee_id,
      last_working_date: base.last_working_date || r.approved_last_date || r.requested_last_date || getLocalDateString(),
      prorata_salary: String(base.prorata_salary || 0),
      leave_encashment: String(base.leave_encashment || 0),
      pending_reimbursements: String(base.pending_reimbursements || 0),
      bonus_amount: String(base.bonus_amount || 0),
      notice_recovery: String(base.notice_recovery || 0),
      loan_recovery: String(base.loan_recovery || 0),
      other_deductions: String(base.other_deductions || 0),
      pending_assets_count: Number(r.pending_assets_count || 0),
      override_pending_assets: false,
    });
  };

  const fnfNet = fnfModal
    ? (parseFloat(fnfModal.prorata_salary) || 0) +
      (parseFloat(fnfModal.leave_encashment) || 0) +
      (parseFloat(fnfModal.pending_reimbursements) || 0) +
      (parseFloat(fnfModal.bonus_amount) || 0) -
      (parseFloat(fnfModal.notice_recovery) || 0) -
      (parseFloat(fnfModal.loan_recovery) || 0) -
      (parseFloat(fnfModal.other_deductions) || 0)
    : 0;

  const handleSaveFnf = async (status: 'Draft' | 'Settled') => {
    if (!fnfModal) return;
    setSaving(true);
    try {
      const res = await apiFetch('/hrms/resignations?action=fnf', {
        method: 'POST',
        body: JSON.stringify({ ...fnfModal, status }),
      });
      if (res.success) {
        notify(_t('Saved'), res.message || _t('F&F saved.'));
        setFnfModal(null);
        loadData();
      } else {
        notify(_t('Error'), res.error || _t('Could not save F&F.'));
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ padding: 14, backgroundColor: colors.card, borderBottomWidth: 1, borderBottomColor: colors.border }}>
        <SegmentedControl
          value={tab}
          onChange={setTab}
          options={[
            { key: 'loans', label: _t('Loans & Advances') },
            { key: 'fnf', label: _t('Exit & F&F') },
          ]}
        />
      </View>

      <ScrollView
        contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={loadData} tintColor={colors.primary} />}
      >
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 19, fontWeight: '800', color: colors.text }}>
              {tab === 'loans' ? _t('Loans & Advances') : _t('Resignations & F&F')}
            </Text>
            <Text style={{ fontSize: 12, color: colors.textMuted }}>
              {tab === 'loans'
                ? `${_t('Outstanding')}: ${formatMoney(loanSummary?.total_outstanding || 0, currency)}`
                : `${resignations.length} ${_t('exit records')}`}
            </Text>
          </View>
          {tab === 'loans' ? (
            <Button
              title={_t('Request')}
              icon={<Plus size={14} color={colors.primaryText} />}
              onPress={() => setLoanModal(true)}
              style={{ height: 36, paddingHorizontal: 12 }}
            />
          ) : (
            <Button
              title={_t('Resign')}
              icon={<UserMinus size={14} color={colors.primaryText} />}
              onPress={() => setResignModal(true)}
              style={{ height: 36, paddingHorizontal: 12 }}
            />
          )}
        </View>

        {tab === 'loans' ? (
          loans.length === 0 ? (
            <Card style={{ padding: 24, alignItems: 'center' }}>
              <Text style={{ color: colors.textMuted }}>{_t('No loan or salary advance records.')}</Text>
            </Card>
          ) : (
            loans.map((ln) => (
              <Card key={String(ln.id)} style={{ gap: 8 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>{ln.employee_name}</Text>
                    <Text style={{ fontSize: 11, color: colors.textMuted }}>
                      {ln.loan_number} · {ln.loan_type} · {ln.installments_paid}/{ln.total_installments} EMIs
                    </Text>
                  </View>
                  <Badge label={ln.status} tone={getStatusTone(ln.status)} />
                </View>

                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1, padding: 10, borderRadius: 8, backgroundColor: colors.cardMuted }}>
                    <Text style={{ fontSize: 10.5, color: colors.textMuted }}>{_t('Principal')}</Text>
                    <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>{formatMoney(ln.principal_amount, currency)}</Text>
                  </View>
                  <View style={{ flex: 1, padding: 10, borderRadius: 8, backgroundColor: colors.cardMuted }}>
                    <Text style={{ fontSize: 10.5, color: colors.textMuted }}>{_t('Remaining')}</Text>
                    <Text style={{ fontSize: 14, fontWeight: '800', color: colors.warning }}>{formatMoney(ln.remaining_balance, currency)}</Text>
                  </View>
                  <View style={{ flex: 1, padding: 10, borderRadius: 8, backgroundColor: colors.cardMuted }}>
                    <Text style={{ fontSize: 10.5, color: colors.textMuted }}>{_t('EMI')}</Text>
                    <Text style={{ fontSize: 14, fontWeight: '800', color: colors.accent }}>{formatMoney(ln.emi_amount, currency)}</Text>
                  </View>
                </View>

                <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
                  {isAdmin && ln.status === 'Pending' ? (
                    <>
                      <Button title={_t('Approve')} onPress={() => handleLoanStatus(Number(ln.id), 'Active')} style={{ height: 32, paddingHorizontal: 10 }} />
                      <Button title={_t('Reject')} variant="outline" onPress={() => handleLoanStatus(Number(ln.id), 'Rejected')} style={{ height: 32, paddingHorizontal: 10 }} />
                    </>
                  ) : null}
                  {(ln.status === 'Pending' || (isAdmin && ln.status === 'Rejected')) ? (
                    <TouchableOpacity onPress={() => handleDeleteLoan(Number(ln.id))} style={{ padding: 6 }}>
                      <Trash2 size={15} color={colors.danger} />
                    </TouchableOpacity>
                  ) : null}
                </View>
              </Card>
            ))
          )
        ) : resignations.length === 0 ? (
          <Card style={{ padding: 24, alignItems: 'center' }}>
            <Text style={{ color: colors.textMuted }}>{_t('No resignation or F&F records.')}</Text>
          </Card>
        ) : (
          resignations.map((r) => {
            const fnf = r.fnf_settlement || r.fnf_preview || {};
            return (
              <Card key={String(r.id)} style={{ gap: 8 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>
                      {r.first_name} {r.last_name}
                    </Text>
                    <Text style={{ fontSize: 11, color: colors.textMuted }}>
                      {r.emp_code} · Resigned {r.resignation_date} · LWD {r.approved_last_date || r.requested_last_date}
                    </Text>
                  </View>
                  <Badge label={r.fnf_settlement ? `F&F: ${r.fnf_settlement.status}` : r.status} tone={getStatusTone(r.fnf_settlement?.status || r.status)} />
                </View>

                <View style={{ flexDirection: 'row', justifyContent: 'space-between', padding: 10, borderRadius: 8, backgroundColor: colors.cardMuted }}>
                  <View>
                    <Text style={{ fontSize: 10.5, color: colors.textMuted }}>{_t('Leave Encashment')}</Text>
                    <Text style={{ fontSize: 13.5, fontWeight: '700', color: colors.success }}>{formatMoney(fnf.leave_encashment || 0, currency)}</Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={{ fontSize: 10.5, color: colors.textMuted }}>{_t('Net F&F Payout')}</Text>
                    <Text style={{ fontSize: 14, fontWeight: '800', color: colors.accent }}>{formatMoney(fnf.net_settlement || 0, currency)}</Text>
                  </View>
                </View>

                {isAdmin ? (
                  <Button
                    title={r.fnf_settlement ? _t('View / Edit F&F') : _t('Calculate F&F')}
                    icon={<Calculator size={14} color={colors.primaryText} />}
                    onPress={() => openFnf(r)}
                    style={{ height: 36 }}
                  />
                ) : null}
              </Card>
            );
          })
        )}
      </ScrollView>

      {/* Request Loan Modal */}
      <KeyboardModal visible={loanModal} onRequestClose={() => setLoanModal(false)}>
        <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '88%', gap: 10, paddingBottom: 24 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{_t('Request Loan / Advance')}</Text>
            <TouchableOpacity onPress={() => setLoanModal(false)}><X size={20} color={colors.textMuted} /></TouchableOpacity>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10 }}>
            {isAdmin && employees.length > 0 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {employees.map((e) => (
                  <Button
                    key={String(e.id)}
                    title={`${e.first_name} ${e.last_name}`}
                    variant={loanForm.employee_id === String(e.id) ? 'primary' : 'outline'}
                    style={{ height: 30, paddingHorizontal: 10 }}
                    onPress={() => setLoanForm((f) => ({ ...f, employee_id: String(e.id) }))}
                  />
                ))}
              </ScrollView>
            ) : null}

            <View style={{ flexDirection: 'row', gap: 6 }}>
              {['Salary Advance', 'Personal Loan', 'Emergency Loan'].map((lt) => (
                <Button
                  key={lt}
                  title={lt}
                  variant={loanForm.loan_type === lt ? 'primary' : 'outline'}
                  style={{ flex: 1, height: 32, paddingHorizontal: 6 }}
                  onPress={() => setLoanForm((f) => ({ ...f, loan_type: lt, total_installments: lt === 'Salary Advance' ? '1' : '6' }))}
                />
              ))}
            </View>

            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <FieldInput label={`${_t('Amount')} (${currency}) *`} value={loanForm.principal_amount} onChangeText={(v) => setLoanForm((f) => ({ ...f, principal_amount: v }))} keyboardType="numeric" />
              </View>
              <View style={{ flex: 1 }}>
                <FieldInput label={_t('Installments')} value={loanForm.total_installments} onChangeText={(v) => setLoanForm((f) => ({ ...f, total_installments: v }))} keyboardType="numeric" />
              </View>
            </View>

            <FieldInput label={_t('Reason')} value={loanForm.reason} onChangeText={(v) => setLoanForm((f) => ({ ...f, reason: v }))} placeholder="Purpose..." />

            {isAdmin ? (
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>{_t('Approve & Activate Immediately')}</Text>
                <Switch value={loanForm.auto_approve} onValueChange={(v) => setLoanForm((f) => ({ ...f, auto_approve: v }))} />
              </View>
            ) : null}

            <Button title={saving ? _t('Saving...') : _t('Submit Loan Request')} onPress={handleSubmitLoan} loading={saving} />
          </ScrollView>
        </Card>
      </KeyboardModal>

      {/* Resignation Modal */}
      <KeyboardModal visible={resignModal} onRequestClose={() => setResignModal(false)}>
        <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '85%', gap: 10, paddingBottom: 24 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{_t('Initiate Resignation')}</Text>
            <TouchableOpacity onPress={() => setResignModal(false)}><X size={20} color={colors.textMuted} /></TouchableOpacity>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10 }}>
            {isAdmin && employees.length > 0 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {employees.map((e) => (
                  <Button
                    key={String(e.id)}
                    title={`${e.first_name} ${e.last_name}`}
                    variant={resignForm.employee_id === String(e.id) ? 'primary' : 'outline'}
                    style={{ height: 30, paddingHorizontal: 10 }}
                    onPress={() => setResignForm((f) => ({ ...f, employee_id: String(e.id) }))}
                  />
                ))}
              </ScrollView>
            ) : null}
            <FieldInput label={_t('Resignation Date')} value={resignForm.resignation_date} onChangeText={(v) => setResignForm((f) => ({ ...f, resignation_date: v }))} />
            <FieldInput label={_t('Notice Period (Days)')} value={resignForm.notice_period_days} onChangeText={(v) => setResignForm((f) => ({ ...f, notice_period_days: v }))} keyboardType="numeric" />
            <FieldInput label={_t('Reason')} value={resignForm.reason} onChangeText={(v) => setResignForm((f) => ({ ...f, reason: v }))} placeholder="Exit reason..." />
            <Button title={_t('Submit Resignation')} onPress={handleSubmitResignation} loading={saving} />
          </ScrollView>
        </Card>
      </KeyboardModal>

      {/* F&F Modal */}
      <KeyboardModal visible={Boolean(fnfModal)} onRequestClose={() => setFnfModal(null)}>
        <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '90%', gap: 10, paddingBottom: 24 }}>
          {fnfModal ? (
            <>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>
                  {_t('F&F Settlement')}: {fnfModal.resignation.first_name}
                </Text>
                <TouchableOpacity onPress={() => setFnfModal(null)}><X size={20} color={colors.textMuted} /></TouchableOpacity>
              </View>
              <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8 }}>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <FieldInput label="+ Pro-rata Pay" value={fnfModal.prorata_salary} onChangeText={(v) => setFnfModal((m: any) => ({ ...m, prorata_salary: v }))} keyboardType="numeric" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <FieldInput label="+ Leave Encashment" value={fnfModal.leave_encashment} onChangeText={(v) => setFnfModal((m: any) => ({ ...m, leave_encashment: v }))} keyboardType="numeric" />
                  </View>
                </View>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <FieldInput label="+ Bonus" value={fnfModal.bonus_amount} onChangeText={(v) => setFnfModal((m: any) => ({ ...m, bonus_amount: v }))} keyboardType="numeric" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <FieldInput label="- Loan Recovery" value={fnfModal.loan_recovery} onChangeText={(v) => setFnfModal((m: any) => ({ ...m, loan_recovery: v }))} keyboardType="numeric" />
                  </View>
                </View>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <FieldInput label="- Notice Recovery" value={fnfModal.notice_recovery} onChangeText={(v) => setFnfModal((m: any) => ({ ...m, notice_recovery: v }))} keyboardType="numeric" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <FieldInput label="- Other Ded." value={fnfModal.other_deductions} onChangeText={(v) => setFnfModal((m: any) => ({ ...m, other_deductions: v }))} keyboardType="numeric" />
                  </View>
                </View>
                <Card style={{ backgroundColor: colors.primary, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ color: colors.primaryText, fontWeight: '700' }}>{_t('Net F&F Payout')}</Text>
                  <Text style={{ color: colors.primaryText, fontSize: 18, fontWeight: '800' }}>{formatMoney(fnfNet, currency)}</Text>
                </Card>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Button title={_t('Save Draft')} variant="outline" style={{ flex: 1 }} onPress={() => handleSaveFnf('Draft')} loading={saving} />
                  <Button title={_t('Settle & Offboard')} style={{ flex: 1 }} onPress={() => handleSaveFnf('Settled')} loading={saving} />
                </View>
              </ScrollView>
            </>
          ) : null}
        </Card>
      </KeyboardModal>
    </View>
  );
}
