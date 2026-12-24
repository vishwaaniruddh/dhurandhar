import { useState, useEffect, useCallback } from 'react';
import { apiBaseUrl } from '../../../utils/env.js';
import { useHRMS } from '../context/HRMSContext';
import { useAuth } from '../../../context/AuthContext';
import {
  Banknote, Calculator, CheckCircle2, Clock, Plus, RefreshCw,
  Trash2, UserMinus, XCircle, ShieldCheck, AlertTriangle, Check, IndianRupee
} from 'lucide-react';
import { Card, CardContent } from '../../../components/ui/card';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Select } from '../../../components/ui/select';
import { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '../../../components/ui/dialog';
import { useI18n } from '../../../i18n/I18nContext';

const formatCurrency = (val) => `₹${(parseFloat(val) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const statusBadgeMap = {
  Pending: 'bg-amber-50 text-amber-700 border-amber-200',
  Active: 'bg-blue-50 text-blue-700 border-blue-200',
  Approved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Completed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Settled: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Draft: 'bg-neutral-100 text-neutral-700 border-neutral-200',
  Rejected: 'bg-rose-50 text-rose-700 border-rose-200',
};

const LoansAndExit = () => {
  const { t: _t } = useI18n();
  const { toast, tenantId } = useHRMS();
  const { user } = useAuth();
  const isHRMSAdmin = ['Admin', 'Manager', 'Superadmin'].includes(user?.role);

  const [activeTab, setActiveTab] = useState('loans'); // 'loans' | 'fnf'
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [employees, setEmployees] = useState([]);

  // Loans State
  const [loans, setLoans] = useState([]);
  const [loanSummary, setLoanSummary] = useState({});
  const [loanModal, setLoanModal] = useState(false);
  const [loanForm, setLoanForm] = useState({
    employee_id: '',
    loan_type: 'Salary Advance',
    principal_amount: '',
    interest_rate: 0,
    total_installments: 1,
    start_month: new Date().getMonth() + 1,
    start_year: new Date().getFullYear(),
    reason: '',
    auto_approve: true,
  });
  const [repayLoan, setRepayLoan] = useState(null);
  const [repayAmount, setRepayAmount] = useState('');

  // Exit & F&F State
  const [resignations, setResignations] = useState([]);
  const [resignModal, setResignModal] = useState(false);
  const [resignForm, setResignForm] = useState({
    employee_id: '',
    resignation_date: new Date().toISOString().split('T')[0],
    notice_period_days: 30,
    requested_last_date: '',
    reason: '',
  });
  const [fnfModal, setFnfModal] = useState(null); // { resignation, calc }

  const fetchAll = useCallback(() => {
    setLoading(true);
    const qEss = isHRMSAdmin ? '&list=1' : '&ess=1&list=1';
    Promise.all([
      fetch(`${apiBaseUrl}/hrms/loans?tenant_id=${tenantId}${isHRMSAdmin ? '' : '&ess=1'}`).then(r => r.json()),
      fetch(`${apiBaseUrl}/hrms/resignations?tenant_id=${tenantId}${qEss}`).then(r => r.json()),
    ])
      .then(([lRes, rRes]) => {
        if (lRes?.success) {
          setLoans(lRes.data || []);
          setLoanSummary(lRes.summary || {});
        }
        if (rRes?.success) {
          setResignations(Array.isArray(rRes.data) ? rRes.data : (rRes.data ? [rRes.data] : []));
        }
      })
      .catch(() => toast.error(_t('Unable to load Loans & Exit data.')))
      .finally(() => setLoading(false));
  }, [tenantId, isHRMSAdmin, toast, _t]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  useEffect(() => {
    if (!isHRMSAdmin) return;
    fetch(`${apiBaseUrl}/hrms/employees?tenant_id=${tenantId}&status=Active`)
      .then(r => r.json())
      .then(res => { if (res?.success) setEmployees(res.data || []); })
      .catch(() => {});
  }, [tenantId, isHRMSAdmin]);

  // Loan Actions
  const handleCreateLoan = (e) => {
    e.preventDefault();
    if (!loanForm.principal_amount || Number(loanForm.principal_amount) <= 0) {
      return toast.error(_t('Enter a valid loan/advance amount.'));
    }
    setSubmitting(true);
    fetch(`${apiBaseUrl}/hrms/loans?tenant_id=${tenantId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...loanForm, tenant_id: tenantId }),
    })
      .then(r => r.json())
      .then(res => {
        if (res?.success) {
          toast.success(res.message || _t('Loan request submitted.'));
          setLoanModal(false);
          fetchAll();
        } else toast.error(res?.error || _t('Failed to create loan.'));
      })
      .finally(() => setSubmitting(false));
  };

  const handleLoanStatus = (id, status) => {
    fetch(`${apiBaseUrl}/hrms/loans?tenant_id=${tenantId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, status, tenant_id: tenantId }),
    })
      .then(r => r.json())
      .then(res => {
        if (res?.success) {
          toast.success(res.message || _t('Loan updated.'));
          fetchAll();
        } else toast.error(res?.error || _t('Update failed.'));
      });
  };

  const handleManualRepay = (e) => {
    e.preventDefault();
    if (!repayLoan || !Number(repayAmount)) return;
    setSubmitting(true);
    fetch(`${apiBaseUrl}/hrms/loans?action=repay&tenant_id=${tenantId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: repayLoan.id, amount: Number(repayAmount), tenant_id: tenantId }),
    })
      .then(r => r.json())
      .then(res => {
        if (res?.success) {
          toast.success(res.message || _t('Repayment recorded.'));
          setRepayLoan(null);
          setRepayAmount('');
          fetchAll();
        } else toast.error(res?.error || _t('Repayment failed.'));
      })
      .finally(() => setSubmitting(false));
  };

  const handleDeleteLoan = (id) => {
    if (!window.confirm(_t('Delete this loan record?'))) return;
    fetch(`${apiBaseUrl}/hrms/loans?id=${id}&tenant_id=${tenantId}`, { method: 'DELETE' })
      .then(r => r.json())
      .then(res => { if (res?.success) { toast.success(_t('Deleted.')); fetchAll(); } });
  };

  // Exit & F&F Actions
  const handleSubmitResignation = (e) => {
    e.preventDefault();
    setSubmitting(true);
    fetch(`${apiBaseUrl}/hrms/resignations?tenant_id=${tenantId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...resignForm, tenant_id: tenantId }),
    })
      .then(r => r.json())
      .then(res => {
        if (res?.success) {
          toast.success(res.message || _t('Resignation submitted.'));
          setResignModal(false);
          fetchAll();
        } else toast.error(res?.error || _t('Failed to submit resignation.'));
      })
      .finally(() => setSubmitting(false));
  };

  const handleToggleClearance = (resItem, field) => {
    fetch(`${apiBaseUrl}/hrms/resignations?tenant_id=${tenantId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: resItem.id, [field]: !Number(resItem[field]), tenant_id: tenantId }),
    })
      .then(r => r.json())
      .then(res => { if (res?.success) fetchAll(); });
  };

  const openFnfCalculator = (resItem) => {
    const saved = resItem.fnf_settlement;
    const base = saved || resItem.fnf_preview || {};
    setFnfModal({
      resignation: resItem,
      calc: {
        resignation_id: resItem.id,
        employee_id: resItem.employee_id,
        last_working_date: base.last_working_date || resItem.approved_last_date || resItem.requested_last_date || new Date().toISOString().split('T')[0],
        prorata_salary: Number(base.prorata_salary || 0),
        leave_encashment: Number(base.leave_encashment || 0),
        pending_reimbursements: Number(base.pending_reimbursements || 0),
        pending_overtime: Number(base.pending_overtime || 0),
        bonus_amount: Number(base.bonus_amount || 0),
        notice_recovery: Number(base.notice_recovery || 0),
        loan_recovery: Number(base.loan_recovery || 0),
        asset_recovery: Number(base.asset_recovery || 0),
        other_deductions: Number(base.other_deductions || 0),
        pending_assets_count: Number(resItem.pending_assets_count || 0),
        settlement_mode: base.settlement_mode || 'Bank Transfer',
        notes: base.notes || '',
        override_pending_assets: false,
      },
    });
  };

  const computeNet = (c) => {
    const earn = (Number(c.prorata_salary) || 0) + (Number(c.leave_encashment) || 0) + (Number(c.pending_reimbursements) || 0) + (Number(c.pending_overtime) || 0) + (Number(c.bonus_amount) || 0);
    const ded = (Number(c.notice_recovery) || 0) + (Number(c.loan_recovery) || 0) + (Number(c.asset_recovery) || 0) + (Number(c.other_deductions) || 0);
    return earn - ded;
  };

  const handleSaveFnf = (status) => {
    if (!fnfModal) return;
    setSubmitting(true);
    fetch(`${apiBaseUrl}/hrms/resignations?action=fnf&tenant_id=${tenantId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...fnfModal.calc, status, tenant_id: tenantId }),
    })
      .then(r => r.json())
      .then(res => {
        if (res?.success) {
          toast.success(res.message || _t('F&F settlement saved.'));
          setFnfModal(null);
          fetchAll();
        } else toast.error(res?.error || _t('Could not save F&F settlement.'));
      })
      .finally(() => setSubmitting(false));
  };

  return (
    <div className="space-y-6 p-4 md:p-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-neutral-900 dark:text-white flex items-center gap-2">
            <IndianRupee className="h-6 w-6 text-blue-600" />
            {_t('Loans, Salary Advances & Exit (F&F)')}
          </h1>
          <p className="text-sm text-neutral-500">
            {_t('Manage employee salary advances with automatic payroll EMI recovery, plus Full & Final exit settlements.')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={fetchAll} disabled={loading}>
            <RefreshCw className={`h-4 w-4 mr-1.5 ${loading ? 'animate-spin' : ''}`} /> {_t('Refresh')}
          </Button>
          {activeTab === 'loans' ? (
            <Button size="sm" onClick={() => setLoanModal(true)}>
              <Plus className="h-4 w-4 mr-1.5" /> {_t('Request Loan / Advance')}
            </Button>
          ) : (
            <Button size="sm" onClick={() => setResignModal(true)}>
              <UserMinus className="h-4 w-4 mr-1.5" /> {_t('Initiate Resignation')}
            </Button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Card><CardContent className="p-4">
          <p className="text-xs text-neutral-500">{_t('Active Loans / Advances')}</p>
          <p className="text-2xl font-bold mt-1">{loanSummary?.active_count || 0}</p>
        </CardContent></Card>
        <Card><CardContent className="p-4">
          <p className="text-xs text-neutral-500">{_t('Outstanding Principal')}</p>
          <p className="text-2xl font-bold mt-1 text-amber-600">{formatCurrency(loanSummary?.total_outstanding || 0)}</p>
        </CardContent></Card>
        <Card><CardContent className="p-4">
          <p className="text-xs text-neutral-500">{_t('Monthly Payroll EMI Recovery')}</p>
          <p className="text-2xl font-bold mt-1 text-blue-600">{formatCurrency(loanSummary?.monthly_emi_exposure || 0)}</p>
        </CardContent></Card>
        <Card><CardContent className="p-4">
          <p className="text-xs text-neutral-500">{_t('Active Exits / F&F')}</p>
          <p className="text-2xl font-bold mt-1">{resignations.filter(r => r.status !== 'Completed').length}</p>
        </CardContent></Card>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-neutral-200 dark:border-neutral-800 pb-2">
        <button
          onClick={() => setActiveTab('loans')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium ${activeTab === 'loans' ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900' : 'text-neutral-600 hover:bg-neutral-100'}`}
        >
          <Banknote className="h-4 w-4" /> {_t('Loans & Advances')}
        </button>
        <button
          onClick={() => setActiveTab('fnf')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium ${activeTab === 'fnf' ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900' : 'text-neutral-600 hover:bg-neutral-100'}`}
        >
          <Calculator className="h-4 w-4" /> {_t('Resignations & F&F Settlement')}
        </button>
      </div>

      {/* TAB 1: LOANS */}
      {activeTab === 'loans' && (
        <Card>
          <CardContent className="p-0 overflow-x-auto">
            {loans.length === 0 ? (
              <div className="p-8 text-center text-sm text-neutral-500">{_t('No loan or salary advance records found.')}</div>
            ) : (
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-neutral-50 dark:bg-neutral-900/60 border-b border-neutral-200 dark:border-neutral-800 text-neutral-500">
                  <tr>
                    <th className="py-3 px-4">{_t('Loan # / Employee')}</th>
                    <th className="py-3 px-4">{_t('Type')}</th>
                    <th className="py-3 px-4">{_t('Principal')}</th>
                    <th className="py-3 px-4">{_t('Monthly EMI')}</th>
                    <th className="py-3 px-4">{_t('Remaining Balance')}</th>
                    <th className="py-3 px-4">{_t('Start Period')}</th>
                    <th className="py-3 px-4">{_t('Status')}</th>
                    <th className="py-3 px-4 text-right">{_t('Actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                  {loans.map(ln => (
                    <tr key={ln.id}>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-neutral-900 dark:text-white">{ln.employee_name}</p>
                        <p className="text-[11px] font-mono text-neutral-500">{ln.loan_number} · {ln.emp_code}</p>
                      </td>
                      <td className="py-3 px-4">{ln.loan_type}</td>
                      <td className="py-3 px-4 font-mono">{formatCurrency(ln.principal_amount)}</td>
                      <td className="py-3 px-4 font-mono">{formatCurrency(ln.emi_amount)} ({ln.installments_paid}/{ln.total_installments})</td>
                      <td className="py-3 px-4 font-mono font-bold text-amber-600">{formatCurrency(ln.remaining_balance)}</td>
                      <td className="py-3 px-4">{ln.start_month}/{ln.start_year}</td>
                      <td className="py-3 px-4">
                        <Badge className={`text-[11px] ${statusBadgeMap[ln.status] || ''}`}>{ln.status}</Badge>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {isHRMSAdmin && ln.status === 'Pending' && (
                            <>
                              <Button size="sm" variant="outline" onClick={() => handleLoanStatus(ln.id, 'Active')} className="h-7 text-[11px] text-emerald-700">
                                <Check className="h-3 w-3 mr-1" /> {_t('Approve')}
                              </Button>
                              <Button size="sm" variant="outline" onClick={() => handleLoanStatus(ln.id, 'Rejected')} className="h-7 text-[11px] text-rose-600">
                                <XCircle className="h-3 w-3 mr-1" /> {_t('Reject')}
                              </Button>
                            </>
                          )}
                          {isHRMSAdmin && (ln.status === 'Active' || ln.status === 'Approved') && Number(ln.remaining_balance) > 0 && (
                            <Button size="sm" variant="outline" onClick={() => { setRepayLoan(ln); setRepayAmount(String(ln.emi_amount)); }} className="h-7 text-[11px]">
                              {_t('Record Pay')}
                            </Button>
                          )}
                          {(ln.status === 'Pending' || (isHRMSAdmin && ln.status === 'Rejected')) && (
                            <button onClick={() => handleDeleteLoan(ln.id)} className="p-1 text-neutral-400 hover:text-rose-600">
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>
      )}

      {/* TAB 2: RESIGNATIONS & F&F */}
      {activeTab === 'fnf' && (
        <div className="space-y-4">
          {resignations.length === 0 ? (
            <Card><CardContent className="p-8 text-center text-sm text-neutral-500">{_t('No resignation or exit F&F records.')}</CardContent></Card>
          ) : (
            resignations.map(r => {
              const fnf = r.fnf_settlement || r.fnf_preview || {};
              return (
                <Card key={r.id}>
                  <CardContent className="p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="font-bold text-base text-neutral-900 dark:text-white">{r.first_name} {r.last_name}</h3>
                          <Badge className={`text-xs ${statusBadgeMap[r.status] || ''}`}>{r.status}</Badge>
                          {r.fnf_settlement && (
                            <Badge className={`text-xs ${statusBadgeMap[r.fnf_settlement.status] || ''}`}>F&F: {r.fnf_settlement.status}</Badge>
                          )}
                        </div>
                        <p className="text-xs text-neutral-500 mt-0.5">
                          {r.emp_code} · {r.department_name || '—'} · Resigned {r.resignation_date} · LWD {r.approved_last_date || r.requested_last_date}
                        </p>
                      </div>
                      {isHRMSAdmin && (
                        <Button size="sm" onClick={() => openFnfCalculator(r)}>
                          <Calculator className="h-3.5 w-3.5 mr-1.5" />
                          {r.fnf_settlement ? _t('View / Edit F&F Settlement') : _t('Calculate F&F Settlement')}
                        </Button>
                      )}
                    </div>

                    {/* Clearances & F&F Snapshot */}
                    <div className="grid grid-cols-2 md:grid-cols-5 gap-3 bg-neutral-50 dark:bg-neutral-900/50 rounded-xl p-3 text-xs">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input type="checkbox" disabled={!isHRMSAdmin} checked={Boolean(Number(r.it_clearance))} onChange={() => handleToggleClearance(r, 'it_clearance')} />
                        <span>{_t('IT Clearance')} {r.pending_assets_count > 0 ? `(${r.pending_assets_count} assets)` : ''}</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input type="checkbox" disabled={!isHRMSAdmin} checked={Boolean(Number(r.finance_clearance))} onChange={() => handleToggleClearance(r, 'finance_clearance')} />
                        <span>{_t('Finance Clearance')}</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input type="checkbox" disabled={!isHRMSAdmin} checked={Boolean(Number(r.hr_clearance))} onChange={() => handleToggleClearance(r, 'hr_clearance')} />
                        <span>{_t('HR Clearance')}</span>
                      </label>
                      <div>
                        <p className="text-neutral-400">{_t('Leave Encashment')}</p>
                        <p className="font-semibold text-emerald-600">{formatCurrency(fnf.leave_encashment || 0)}</p>
                      </div>
                      <div>
                        <p className="text-neutral-400">{_t('Net F&F Payout')}</p>
                        <p className="font-bold text-blue-600">{formatCurrency(fnf.net_settlement || 0)}</p>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })
          )}
        </div>
      )}

      {/* Request Loan Modal */}
      <Dialog open={loanModal} onOpenChange={setLoanModal}>
        <form onSubmit={handleCreateLoan} className="space-y-3">
          <DialogHeader>
            <DialogTitle>{_t('Request Employee Loan / Salary Advance')}</DialogTitle>
            <DialogDescription>{_t('Active loans are automatically deducted as EMIs in monthly payroll.')}</DialogDescription>
          </DialogHeader>
          {isHRMSAdmin && (
            <div>
              <label className="text-xs font-medium">{_t('Employee *')}</label>
              <Select value={loanForm.employee_id} onChange={e => setLoanForm(f => ({ ...f, employee_id: e.target.value }))} required>
                <option value="">{_t('-- Select Employee --')}</option>
                {employees.map(emp => <option key={emp.id} value={emp.id}>{emp.first_name} {emp.last_name} ({emp.emp_code})</option>)}
              </Select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium">{_t('Type')}</label>
              <Select value={loanForm.loan_type} onChange={e => setLoanForm(f => ({ ...f, loan_type: e.target.value, total_installments: e.target.value === 'Salary Advance' ? 1 : 6 }))}>
                <option value="Salary Advance">Salary Advance</option>
                <option value="Personal Loan">Personal Loan</option>
                <option value="Emergency Loan">Emergency Loan</option>
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium">{_t('Amount (₹) *')}</label>
              <Input type="number" min="1" value={loanForm.principal_amount} onChange={e => setLoanForm(f => ({ ...f, principal_amount: e.target.value }))} required />
            </div>
            <div>
              <label className="text-xs font-medium">{_t('EMI Installments')}</label>
              <Input type="number" min="1" max="60" value={loanForm.total_installments} onChange={e => setLoanForm(f => ({ ...f, total_installments: Number(e.target.value) || 1 }))} />
            </div>
            <div>
              <label className="text-xs font-medium">{_t('Interest (% p.a.)')}</label>
              <Input type="number" step="0.5" min="0" value={loanForm.interest_rate} onChange={e => setLoanForm(f => ({ ...f, interest_rate: Number(e.target.value) || 0 }))} />
            </div>
            <div>
              <label className="text-xs font-medium">{_t('Recovery Start Month')}</label>
              <Input type="number" min="1" max="12" value={loanForm.start_month} onChange={e => setLoanForm(f => ({ ...f, start_month: Number(e.target.value) || 1 }))} />
            </div>
            <div>
              <label className="text-xs font-medium">{_t('Recovery Start Year')}</label>
              <Input type="number" min="2024" max="2030" value={loanForm.start_year} onChange={e => setLoanForm(f => ({ ...f, start_year: Number(e.target.value) || 2026 }))} />
            </div>
          </div>
          <div>
            <label className="text-xs font-medium">{_t('Reason / Purpose')}</label>
            <Input value={loanForm.reason} onChange={e => setLoanForm(f => ({ ...f, reason: e.target.value }))} placeholder="Medical emergency / Advance against salary" />
          </div>
          {isHRMSAdmin && (
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input type="checkbox" checked={loanForm.auto_approve} onChange={e => setLoanForm(f => ({ ...f, auto_approve: e.target.checked }))} />
              {_t('Approve & Activate Immediately')}
            </label>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setLoanModal(false)}>{_t('Cancel')}</Button>
            <Button type="submit" disabled={submitting}>{submitting ? _t('Saving...') : _t('Submit Request')}</Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Manual Loan Repayment Modal */}
      <Dialog open={Boolean(repayLoan)} onOpenChange={o => !o && setRepayLoan(null)}>
        {repayLoan && (
          <form onSubmit={handleManualRepay} className="space-y-3">
            <DialogHeader>
              <DialogTitle>{_t('Record Manual Loan Repayment')}</DialogTitle>
              <DialogDescription>{repayLoan.loan_number} · Remaining: {formatCurrency(repayLoan.remaining_balance)}</DialogDescription>
            </DialogHeader>
            <div>
              <label className="text-xs font-medium">{_t('Repayment Amount (₹) *')}</label>
              <Input type="number" step="0.01" min="1" max={repayLoan.remaining_balance} value={repayAmount} onChange={e => setRepayAmount(e.target.value)} required />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRepayLoan(null)}>{_t('Cancel')}</Button>
              <Button type="submit" disabled={submitting}>{_t('Record Payment')}</Button>
            </DialogFooter>
          </form>
        )}
      </Dialog>

      {/* Initiate Resignation Modal */}
      <Dialog open={resignModal} onOpenChange={setResignModal}>
        <form onSubmit={handleSubmitResignation} className="space-y-3">
          <DialogHeader>
            <DialogTitle>{_t('Initiate Resignation / Offboarding')}</DialogTitle>
            <DialogDescription>{_t('Start exit clearances and Full & Final settlement tracking.')}</DialogDescription>
          </DialogHeader>
          {isHRMSAdmin && (
            <div>
              <label className="text-xs font-medium">{_t('Employee *')}</label>
              <Select value={resignForm.employee_id} onChange={e => setResignForm(f => ({ ...f, employee_id: e.target.value }))} required>
                <option value="">{_t('-- Select Employee --')}</option>
                {employees.map(emp => <option key={emp.id} value={emp.id}>{emp.first_name} {emp.last_name} ({emp.emp_code})</option>)}
              </Select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium">{_t('Resignation Date')}</label>
              <Input type="date" value={resignForm.resignation_date} onChange={e => setResignForm(f => ({ ...f, resignation_date: e.target.value }))} />
            </div>
            <div>
              <label className="text-xs font-medium">{_t('Notice Period (days)')}</label>
              <Input type="number" min="0" value={resignForm.notice_period_days} onChange={e => setResignForm(f => ({ ...f, notice_period_days: Number(e.target.value) || 0 }))} />
            </div>
          </div>
          <div>
            <label className="text-xs font-medium">{_t('Requested Last Working Day (optional)')}</label>
            <Input type="date" value={resignForm.requested_last_date} onChange={e => setResignForm(f => ({ ...f, requested_last_date: e.target.value }))} />
          </div>
          <div>
            <label className="text-xs font-medium">{_t('Reason / Exit Notes')}</label>
            <Input value={resignForm.reason} onChange={e => setResignForm(f => ({ ...f, reason: e.target.value }))} placeholder="Personal / Career growth" />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setResignModal(false)}>{_t('Cancel')}</Button>
            <Button type="submit" disabled={submitting}>{_t('Submit Resignation')}</Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* F&F Calculator Modal */}
      <Dialog open={Boolean(fnfModal)} onOpenChange={o => !o && setFnfModal(null)} maxWidth="lg">
        {fnfModal && (
          <div className="space-y-4">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-blue-600" />
                {_t('Full & Final (F&F) Settlement')}: {fnfModal.resignation.first_name} {fnfModal.resignation.last_name}
              </DialogTitle>
              <DialogDescription>LWD: {fnfModal.calc.last_working_date} · Verify pro-rata pay, leave encashment, and loan/notice recoveries.</DialogDescription>
            </DialogHeader>

            {fnfModal.calc.pending_assets_count > 0 && (
              <div className="flex items-center justify-between gap-2 rounded-lg bg-amber-50 border border-amber-200 p-3 text-xs text-amber-800">
                <span className="flex items-center gap-2"><AlertTriangle className="h-4 w-4 shrink-0" /> {fnfModal.calc.pending_assets_count} unreturned IT asset(s) pending return.</span>
                <label className="flex items-center gap-1.5 font-semibold cursor-pointer">
                  <input type="checkbox" checked={fnfModal.calc.override_pending_assets} onChange={e => setFnfModal(m => ({ ...m, calc: { ...m.calc, override_pending_assets: e.target.checked } }))} />
                  Override
                </label>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div><label className="font-medium text-emerald-700">+ Pro-rata Exit Salary</label>
                <Input type="number" step="0.01" value={fnfModal.calc.prorata_salary} onChange={e => setFnfModal(m => ({ ...m, calc: { ...m.calc, prorata_salary: e.target.value } }))} /></div>
              <div><label className="font-medium text-emerald-700">+ Leave Encashment</label>
                <Input type="number" step="0.01" value={fnfModal.calc.leave_encashment} onChange={e => setFnfModal(m => ({ ...m, calc: { ...m.calc, leave_encashment: e.target.value } }))} /></div>
              <div><label className="font-medium text-emerald-700">+ Approved Expenses ({formatCurrency(fnfModal.calc.pending_reimbursements)})</label>
                <Input type="number" value={fnfModal.calc.pending_reimbursements} disabled /></div>
              <div><label className="font-medium text-emerald-700">+ Ex-gratia / Bonus</label>
                <Input type="number" step="0.01" value={fnfModal.calc.bonus_amount} onChange={e => setFnfModal(m => ({ ...m, calc: { ...m.calc, bonus_amount: e.target.value } }))} /></div>
              <div><label className="font-medium text-rose-600">- Notice Period Recovery</label>
                <Input type="number" step="0.01" value={fnfModal.calc.notice_recovery} onChange={e => setFnfModal(m => ({ ...m, calc: { ...m.calc, notice_recovery: e.target.value } }))} /></div>
              <div><label className="font-medium text-rose-600">- Loan Balance Recovery</label>
                <Input type="number" step="0.01" value={fnfModal.calc.loan_recovery} onChange={e => setFnfModal(m => ({ ...m, calc: { ...m.calc, loan_recovery: e.target.value } }))} /></div>
              <div><label className="font-medium text-rose-600">- Asset Damage Recovery</label>
                <Input type="number" step="0.01" value={fnfModal.calc.asset_recovery} onChange={e => setFnfModal(m => ({ ...m, calc: { ...m.calc, asset_recovery: e.target.value } }))} /></div>
              <div><label className="font-medium text-rose-600">- Other Deductions</label>
                <Input type="number" step="0.01" value={fnfModal.calc.other_deductions} onChange={e => setFnfModal(m => ({ ...m, calc: { ...m.calc, other_deductions: e.target.value } }))} /></div>
            </div>

            <div className="flex items-center justify-between rounded-xl bg-neutral-900 text-white p-4">
              <span className="text-sm font-medium">{_t('Net Full & Final Payable')}</span>
              <span className="text-xl font-bold font-mono">{formatCurrency(computeNet(fnfModal.calc))}</span>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setFnfModal(null)}>{_t('Cancel')}</Button>
              <Button variant="outline" disabled={submitting} onClick={() => handleSaveFnf('Draft')}>{_t('Save Draft')}</Button>
              <Button disabled={submitting} onClick={() => handleSaveFnf('Settled')}>
                <CheckCircle2 className="h-4 w-4 mr-1.5" /> {_t('Settle & Offboard')}
              </Button>
            </DialogFooter>
          </div>
        )}
      </Dialog>
    </div>
  );
};

export default LoansAndExit;
