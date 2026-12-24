import { useState, useEffect, useCallback } from 'react';
import {
  CheckCircle2, XCircle, Clock, Home, Building2, Plus, Trash2,
  Calendar, RefreshCw, AlertCircle, FileCheck2, ShieldAlert
} from 'lucide-react';
import { apiBaseUrl } from '../../../utils/env.js';
import { Card, CardContent } from '../../../components/ui/card';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Select } from '../../../components/ui/select';
import { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '../../../components/ui/dialog';

const statusBadgeClass = {
  Pending: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800',
  Approved: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800',
  Rejected: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800',
};

const typeBadgeClass = {
  Regularization: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800',
  WFH: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800',
  'On-Duty': 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800',
};

const RegularizationRequestsView = ({
  tenantId,
  isHRMSAdmin,
  myEmpId,
  allowWfh,
  wfhRequiresApproval,
  employees,
  toast,
  _t,
  prefillRequest,
  onSummaryChange,
  onApprovedRefresh,
}) => {
  const todayStr = new Date().toISOString().split('T')[0];

  const [requests, setRequests] = useState([]);
  const [summary, setSummary] = useState({
    pending_count: 0,
    pending_regularizations: 0,
    pending_wfh: 0,
    approved_count: 0,
    rejected_count: 0,
  });
  const [loading, setLoading] = useState(true);
  const [scope, setScope] = useState(isHRMSAdmin ? 'team' : 'mine');
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({
    request_type: 'Regularization',
    employee_id: myEmpId ? String(myEmpId) : 'me',
    from_date: todayStr,
    to_date: todayStr,
    requested_clock_in: '09:30',
    requested_clock_out: '18:30',
    requested_status: 'Present',
    requested_work_mode: 'office',
    reason: '',
  });

  const [reviewModal, setReviewModal] = useState(null); // { item, action: 'Approved' | 'Rejected' }
  const [reviewNotes, setReviewNotes] = useState('');
  const [reviewingId, setReviewingId] = useState(null);

  const fetchRequests = useCallback(() => {
    setLoading(true);
    const params = new URLSearchParams({ tenant_id: String(tenantId || 1) });
    if (!isHRMSAdmin || scope === 'mine') params.set('ess', '1');
    if (typeFilter) params.set('request_type', typeFilter);
    if (statusFilter) params.set('status', statusFilter);

    fetch(`${apiBaseUrl}/hrms/attendance/regularizations?${params.toString()}`)
      .then(r => r.json())
      .then(res => {
        if (res.success) {
          setRequests(res.data || []);
          const nextSum = res.summary || {};
          setSummary(nextSum);
          if (onSummaryChange) onSummaryChange(nextSum);
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [tenantId, isHRMSAdmin, scope, typeFilter, statusFilter, onSummaryChange]);

  useEffect(() => {
    fetchRequests();
  }, [fetchRequests]);

  useEffect(() => {
    if (!prefillRequest) return;
    const rt = prefillRequest.request_type || 'Regularization';
    const dt = prefillRequest.from_date || todayStr;
    setForm({
      request_type: rt,
      employee_id: myEmpId ? String(myEmpId) : 'me',
      from_date: dt,
      to_date: prefillRequest.to_date || dt,
      requested_clock_in: rt === 'Regularization' ? '09:30' : '',
      requested_clock_out: rt === 'Regularization' ? '18:30' : '',
      requested_status: 'Present',
      requested_work_mode: rt === 'WFH' ? 'wfh' : 'office',
      reason: '',
    });
    setModalOpen(true);
  }, [prefillRequest, myEmpId, todayStr]);

  const openNewModal = (type) => {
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

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!form.reason.trim()) {
      toast.error(_t("Please enter a reason."));
      return;
    }
    setSubmitting(true);
    const payload = {
      tenant_id: tenantId,
      request_type: form.request_type,
      from_date: form.from_date,
      to_date: form.request_type === 'Regularization' ? form.from_date : (form.to_date || form.from_date),
      requested_clock_in: form.request_type !== 'WFH' ? (form.requested_clock_in || null) : null,
      requested_clock_out: form.request_type !== 'WFH' ? (form.requested_clock_out || null) : null,
      requested_status: form.requested_status,
      requested_work_mode: form.request_type === 'WFH' ? 'wfh' : form.requested_work_mode,
      reason: form.reason.trim(),
    };
    if (isHRMSAdmin && form.employee_id) {
      payload.employee_id = form.employee_id;
    }

    fetch(`${apiBaseUrl}/hrms/attendance/regularizations?tenant_id=${tenantId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
      .then(r => r.json())
      .then(res => {
        if (res.success) {
          toast.success(res.message || _t("Request submitted."));
          setModalOpen(false);
          fetchRequests();
        } else {
          toast.error(res.error || _t("Could not submit request."));
        }
      })
      .catch(() => toast.error(_t("Network error submitting request.")))
      .finally(() => setSubmitting(false));
  };

  const handleReviewConfirm = (item, action, notes) => {
    setReviewingId(item.id);
    fetch(`${apiBaseUrl}/hrms/attendance/regularizations?tenant_id=${tenantId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: item.id,
        status: action,
        reviewer_notes: notes,
        tenant_id: tenantId,
      }),
    })
      .then(r => r.json())
      .then(res => {
        if (res.success) {
          toast.success(res.message || `${item.request_type} ${action}.`);
          setReviewModal(null);
          setReviewNotes('');
          fetchRequests();
          if (onApprovedRefresh) onApprovedRefresh();
        } else {
          toast.error(res.error || _t("Action failed."));
        }
      })
      .catch(() => toast.error(_t("Network error reviewing request.")))
      .finally(() => setReviewingId(null));
  };

  const handleCancel = (item) => {
    fetch(`${apiBaseUrl}/hrms/attendance/regularizations?id=${item.id}&tenant_id=${tenantId}`, {
      method: 'DELETE',
    })
      .then(r => r.json())
      .then(res => {
        if (res.success) {
          toast.success(_t("Request cancelled."));
          fetchRequests();
        } else {
          toast.error(res.error || _t("Could not cancel request."));
        }
      })
      .catch(() => toast.error(_t("Network error cancelling request.")));
  };

  return (
    <div className="space-y-4">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900">
          <CardContent className="p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">{_t("Pending Approval")}</p>
            <p className="text-xl font-bold font-mono text-amber-600 dark:text-amber-400 mt-1">{summary.pending_count || 0}</p>
          </CardContent>
        </Card>
        <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900">
          <CardContent className="p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">{_t("Regularizations Pending")}</p>
            <p className="text-xl font-bold font-mono text-blue-600 dark:text-blue-400 mt-1">{summary.pending_regularizations || 0}</p>
          </CardContent>
        </Card>
        <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900">
          <CardContent className="p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">{_t("WFH Pending")}</p>
            <p className="text-xl font-bold font-mono text-purple-600 dark:text-purple-400 mt-1">{summary.pending_wfh || 0}</p>
          </CardContent>
        </Card>
        <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900">
          <CardContent className="p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">{_t("Approved Total")}</p>
            <p className="text-xl font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-1">{summary.approved_count || 0}</p>
          </CardContent>
        </Card>
      </div>

      {/* Policy Banner */}
      {allowWfh && (
        <div className={`px-3.5 py-2.5 rounded-lg border text-xs flex items-center justify-between gap-3 flex-wrap ${
          wfhRequiresApproval
            ? 'bg-purple-50/70 border-purple-200 text-purple-900 dark:bg-purple-950/30 dark:border-purple-800 dark:text-purple-200'
            : 'bg-neutral-50 border-neutral-200 text-neutral-700 dark:bg-neutral-900 dark:border-neutral-800 dark:text-neutral-300'
        }`}>
          <div className="flex items-center gap-2">
            <Home className="h-3.5 w-3.5 text-purple-600 shrink-0" />
            <span>
              {wfhRequiresApproval
                ? _t("WFH Policy: Manager pre-approval is required before employees can clock in from Home.")
                : _t("WFH Policy: Employees may clock in from Home directly without pre-approval, or log planned WFH requests here.")}
            </span>
          </div>
        </div>
      )}

      {/* Toolbar */}
      <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            {isHRMSAdmin && (
              <div className="inline-flex bg-neutral-100 dark:bg-neutral-800 p-0.5 rounded-lg border border-neutral-200 dark:border-neutral-700">
                <button
                  type="button"
                  onClick={() => setScope('team')}
                  className={`px-2.5 py-1 text-xs rounded-md font-medium ${scope === 'team' ? 'bg-white dark:bg-neutral-900 shadow-2xs font-semibold text-neutral-900 dark:text-white' : 'text-neutral-500'}`}
                >
                  {_t("Team Queue")}
                </button>
                <button
                  type="button"
                  onClick={() => setScope('mine')}
                  className={`px-2.5 py-1 text-xs rounded-md font-medium ${scope === 'mine' ? 'bg-white dark:bg-neutral-900 shadow-2xs font-semibold text-neutral-900 dark:text-white' : 'text-neutral-500'}`}
                >
                  {_t("My Requests")}
                </button>
              </div>
            )}

            <Select value={typeFilter} onChange={e => setTypeFilter(e.target.value)} className="h-8 text-xs w-40">
              <option value="">{_t("All Types")}</option>
              <option value="Regularization">{_t("Regularization")}</option>
              <option value="WFH">{_t("WFH Approval")}</option>
              <option value="On-Duty">{_t("On-Duty")}</option>
            </Select>

            <Select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className="h-8 text-xs w-36">
              <option value="">{_t("All Statuses")}</option>
              <option value="Pending">{_t("Pending")}</option>
              <option value="Approved">{_t("Approved")}</option>
              <option value="Rejected">{_t("Rejected")}</option>
            </Select>

            <Button type="button" variant="outline" size="sm" onClick={fetchRequests} className="h-8 px-2.5 text-xs gap-1">
              <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
              {_t("Refresh")}
            </Button>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {(myEmpId || isHRMSAdmin) && (
              <>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => openNewModal('Regularization')}
                  className="h-8 text-xs gap-1.5 bg-blue-600 hover:bg-blue-700 text-white"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {_t("Request Regularization")}
                </Button>
                {allowWfh && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => openNewModal('WFH')}
                    className="h-8 text-xs gap-1.5 border-purple-300 text-purple-700 hover:bg-purple-50 dark:border-purple-800 dark:text-purple-300"
                  >
                    <Home className="h-3.5 w-3.5" />
                    {_t("Request WFH")}
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
      </Card>

      {/* Requests Table */}
      <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-xs text-neutral-500">{_t("Loading attendance & WFH requests...")}</div>
        ) : requests.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <FileCheck2 className="h-8 w-8 mx-auto text-neutral-300 dark:text-neutral-700" />
            <p className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">{_t("No requests match your filters")}</p>
            <p className="text-[11px] text-neutral-500">
              {_t("Submit missed-punch regularizations or planned Work From Home approvals here.")}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50/80 dark:bg-neutral-900/60 text-[11px] uppercase tracking-wider text-neutral-500">
                  <th className="py-2.5 px-4 font-semibold">{_t("Employee")}</th>
                  <th className="py-2.5 px-3 font-semibold">{_t("Type")}</th>
                  <th className="py-2.5 px-3 font-semibold">{_t("Date(s)")}</th>
                  <th className="py-2.5 px-3 font-semibold">{_t("Requested Punch / Mode")}</th>
                  <th className="py-2.5 px-3 font-semibold">{_t("Reason")}</th>
                  <th className="py-2.5 px-3 font-semibold">{_t("Status")}</th>
                  <th className="py-2.5 px-4 font-semibold text-right">{_t("Actions")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800/80">
                {requests.map(item => (
                  <tr key={item.id} className="hover:bg-neutral-50/60 dark:hover:bg-neutral-800/30 transition-colors">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-neutral-900 dark:text-neutral-100">{item.employee_name}</div>
                      <div className="text-[11px] text-neutral-500 font-mono">
                        {item.emp_code || `#${item.employee_id}`} {item.department_name ? `• ${item.department_name}` : ''}
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <Badge variant="outline" className={`text-[11px] font-semibold ${typeBadgeClass[item.request_type] || ''}`}>
                        {item.request_type}
                      </Badge>
                    </td>
                    <td className="py-3 px-3 font-mono text-[11px] whitespace-nowrap">
                      {item.from_date === item.to_date ? item.from_date : `${item.from_date} → ${item.to_date}`}
                    </td>
                    <td className="py-3 px-3">
                      {item.request_type === 'WFH' ? (
                        <span className="inline-flex items-center gap-1 text-purple-700 dark:text-purple-300 font-medium">
                          <Home className="h-3 w-3" /> {_t("Work From Home")}
                        </span>
                      ) : (
                        <div className="space-y-0.5">
                          <div className="font-mono text-[11px] text-neutral-800 dark:text-neutral-200">
                            {item.requested_clock_in || '—'} – {item.requested_clock_out || '—'}
                          </div>
                          <div className="text-[10px] text-neutral-500">
                            {item.requested_status || 'Present'} • {item.requested_work_mode === 'wfh' ? 'WFH' : 'Office'}
                          </div>
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 max-w-xs">
                      <p className="text-neutral-700 dark:text-neutral-300 line-clamp-2">{item.reason}</p>
                      {item.reviewer_notes && (
                        <p className="text-[10px] text-neutral-500 mt-0.5 italic">
                          {_t("Note:")} {item.reviewer_notes}
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      <Badge variant="outline" className={`text-[11px] font-semibold ${statusBadgeClass[item.status] || ''}`}>
                        {item.status}
                      </Badge>
                    </td>
                    <td className="py-3 px-4 text-right">
                      {item.status === 'Pending' ? (
                        <div className="inline-flex items-center gap-1.5">
                          {isHRMSAdmin && (
                            <>
                              <Button
                                type="button"
                                size="sm"
                                disabled={reviewingId === item.id}
                                onClick={() => { setReviewNotes(''); setReviewModal({ item, action: 'Approved' }); }}
                                className="h-7 px-2.5 text-[11px] gap-1 bg-emerald-600 hover:bg-emerald-700 text-white"
                              >
                                <CheckCircle2 className="h-3 w-3" /> {_t("Approve")}
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={reviewingId === item.id}
                                onClick={() => { setReviewNotes(''); setReviewModal({ item, action: 'Rejected' }); }}
                                className="h-7 px-2.5 text-[11px] gap-1 border-rose-200 text-rose-600 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-400"
                              >
                                <XCircle className="h-3 w-3" /> {_t("Reject")}
                              </Button>
                            </>
                          )}
                          {(Number(item.employee_id) === Number(myEmpId) || isHRMSAdmin) && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => handleCancel(item)}
                              title={_t("Cancel request")}
                              className="h-7 w-7 p-0 text-neutral-400 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      ) : (
                        <span className="text-[11px] text-neutral-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* New Regularization / WFH Request Modal */}
      {modalOpen && (
        <Dialog open={modalOpen} onClose={() => setModalOpen(false)} maxWidth="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {form.request_type === 'WFH' ? <Home className="h-4 w-4 text-purple-600" /> : <Clock className="h-4 w-4 text-blue-600" />}
              {form.request_type === 'WFH'
                ? _t("Submit Work From Home Request")
                : _t("Submit Attendance Regularization")}
            </DialogTitle>
            <DialogDescription>
              {form.request_type === 'WFH'
                ? _t("Request manager approval for remote work dates. Approved dates unlock WFH Clock-In.")
                : _t("Request a correction for a missed clock-in, clock-out, or missing attendance day.")}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-3.5 pt-2">
            <div className="grid grid-cols-3 gap-1.5 bg-neutral-100 dark:bg-neutral-800 p-1 rounded-lg">
              {['Regularization', ...(allowWfh ? ['WFH'] : []), 'On-Duty'].map(rt => (
                <button
                  key={rt}
                  type="button"
                  onClick={() => setForm(f => ({
                    ...f,
                    request_type: rt,
                    requested_work_mode: rt === 'WFH' ? 'wfh' : 'office',
                    to_date: rt === 'Regularization' ? f.from_date : f.to_date,
                  }))}
                  className={`py-1.5 text-xs rounded-md font-medium transition-all ${
                    form.request_type === rt
                      ? 'bg-white dark:bg-neutral-900 font-semibold shadow-2xs text-neutral-900 dark:text-white'
                      : 'text-neutral-500'
                  }`}
                >
                  {rt}
                </button>
              ))}
            </div>

            {isHRMSAdmin && employees.length > 0 && (
              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">{_t("Employee")}</label>
                <Select
                  value={form.employee_id}
                  onChange={e => setForm({ ...form, employee_id: e.target.value })}
                >
                  {employees.map(emp => (
                    <option key={emp.id} value={String(emp.id)}>
                      {emp.first_name} {emp.last_name} ({emp.emp_code || `#${emp.id}`})
                    </option>
                  ))}
                </Select>
              </div>
            )}

            <div className={`grid ${form.request_type === 'Regularization' ? 'grid-cols-1' : 'grid-cols-2'} gap-3`}>
              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                  {form.request_type === 'Regularization' ? _t("Attendance Date *") : _t("From Date *")}
                </label>
                <Input
                  type="date"
                  value={form.from_date}
                  onChange={e => setForm({
                    ...form,
                    from_date: e.target.value,
                    to_date: form.request_type === 'Regularization' ? e.target.value : (form.to_date < e.target.value ? e.target.value : form.to_date),
                  })}
                  required
                />
              </div>
              {form.request_type !== 'Regularization' && (
                <div className="space-y-1">
                  <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">{_t("To Date *")}</label>
                  <Input
                    type="date"
                    value={form.to_date}
                    min={form.from_date}
                    onChange={e => setForm({ ...form, to_date: e.target.value })}
                    required
                  />
                </div>
              )}
            </div>

            {form.request_type !== 'WFH' && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">{_t("Correct Clock-In")}</label>
                    <Input
                      type="time"
                      value={form.requested_clock_in}
                      onChange={e => setForm({ ...form, requested_clock_in: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">{_t("Correct Clock-Out")}</label>
                    <Input
                      type="time"
                      value={form.requested_clock_out}
                      onChange={e => setForm({ ...form, requested_clock_out: e.target.value })}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">{_t("Requested Status")}</label>
                    <Select
                      value={form.requested_status}
                      onChange={e => setForm({ ...form, requested_status: e.target.value })}
                    >
                      <option value="Present">{_t("Present")}</option>
                      <option value="Late">{_t("Late")}</option>
                      <option value="Half-Day">{_t("Half-Day")}</option>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">{_t("Work Location")}</label>
                    <Select
                      value={form.requested_work_mode}
                      onChange={e => setForm({ ...form, requested_work_mode: e.target.value })}
                    >
                      <option value="office">{_t("From Office")}</option>
                      <option value="wfh">{_t("Work From Home (WFH)")}</option>
                    </Select>
                  </div>
                </div>
              </>
            )}

            <div className="space-y-1">
              <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">{_t("Reason / Justification *")}</label>
              <textarea
                rows={3}
                value={form.reason}
                onChange={e => setForm({ ...form, reason: e.target.value })}
                placeholder={form.request_type === 'WFH'
                  ? _t("e.g., Working remotely on sprint release; deliverables tracked online.")
                  : _t("e.g., Forgot to punch out after client deployment at 6:30 PM.")}
                className="w-full rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 px-3 py-2 text-xs text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                required
              />
            </div>

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>{_t("Cancel")}</Button>
              <Button type="submit" disabled={submitting} className="bg-blue-600 hover:bg-blue-700 text-white">
                {submitting ? _t("Submitting...") : _t("Submit Request")}
              </Button>
            </DialogFooter>
          </form>
        </Dialog>
      )}

      {/* Review Confirm Modal */}
      {reviewModal && (
        <Dialog open={Boolean(reviewModal)} onClose={() => setReviewModal(null)} maxWidth="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {reviewModal.action === 'Approved'
                ? <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                : <XCircle className="h-4 w-4 text-rose-600" />}
              {reviewModal.action === 'Approved' ? _t("Approve Request") : _t("Reject Request")}
            </DialogTitle>
            <DialogDescription>
              {reviewModal.item.employee_name} • {reviewModal.item.request_type} ({reviewModal.item.from_date}
              {reviewModal.item.to_date !== reviewModal.item.from_date ? ` → ${reviewModal.item.to_date}` : ''})
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 pt-2 text-xs">
            <div className="p-2.5 rounded-lg bg-neutral-50 dark:bg-neutral-800/60 border border-neutral-200 dark:border-neutral-800 space-y-1">
              <div className="font-semibold text-neutral-800 dark:text-neutral-200">{_t("Reason:")}</div>
              <div className="text-neutral-600 dark:text-neutral-400">{reviewModal.item.reason}</div>
              {reviewModal.action === 'Approved' && reviewModal.item.request_type !== 'WFH' && (
                <div className="text-[11px] text-emerald-700 dark:text-emerald-400 pt-1">
                  {_t("Approving will automatically update this employee's attendance log & working hours.")}
                </div>
              )}
              {reviewModal.action === 'Approved' && reviewModal.item.request_type === 'WFH' && (
                <div className="text-[11px] text-purple-700 dark:text-purple-300 pt-1">
                  {_t("Approving will authorize WFH clock-in for the requested date(s).")}
                </div>
              )}
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">{_t("Reviewer Note (optional)")}</label>
              <Input
                value={reviewNotes}
                onChange={e => setReviewNotes(e.target.value)}
                placeholder={_t("Add note for employee...")}
              />
            </div>
          </div>

          <DialogFooter className="pt-3">
            <Button type="button" variant="outline" onClick={() => setReviewModal(null)}>{_t("Cancel")}</Button>
            <Button
              type="button"
              disabled={reviewingId === reviewModal.item.id}
              onClick={() => handleReviewConfirm(reviewModal.item, reviewModal.action, reviewNotes)}
              className={reviewModal.action === 'Approved'
                ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                : 'bg-rose-600 hover:bg-rose-700 text-white'}
            >
              {reviewModal.action === 'Approved' ? _t("Confirm Approve") : _t("Confirm Reject")}
            </Button>
          </DialogFooter>
        </Dialog>
      )}
    </div>
  );
};

export default RegularizationRequestsView;
