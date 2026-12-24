import { useState, useEffect, useCallback } from 'react';
import { apiBaseUrl } from '../../../utils/env.js';
import { useHRMS } from '../context/HRMSContext';
import { useAuth } from '../../../context/AuthContext';
import {
  Plus, Check, X, Clock, Calendar, Search, RefreshCw,
  User, FileText, CheckCircle2, XCircle, Settings,
  AlertCircle, CalendarRange
} from 'lucide-react';
import { Card, CardContent } from '../../../components/ui/card';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Select } from '../../../components/ui/select';
import { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '../../../components/ui/dialog';
import { useI18n } from '../../../i18n/I18nContext';

const avatarGradients = [
  'bg-sky-500/15 text-sky-300 border-sky-500/30',
  'bg-purple-500/15 text-purple-300 border-purple-500/30',
  'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  'bg-amber-500/15 text-amber-300 border-amber-500/30',
  'bg-rose-500/15 text-rose-300 border-rose-500/30',
  'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
];

const getAvatarColor = (name) => {
  let hash = 0;
  for (let i = 0; i < (name || '').length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return avatarGradients[Math.abs(hash) % avatarGradients.length];
};

const formatDate = (dateStr) => {
  if (!dateStr || dateStr === '0000-00-00' || String(dateStr).startsWith('0000')) return '—';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

const LeaveManagement = () => {
  const { t: _t } = useI18n();
  const { toast, tenantId } = useHRMS();
  const { user } = useAuth();
  const isHRMSAdmin = ['Admin', 'Manager', 'Superadmin'].includes(user?.role);

  const [leaves, setLeaves] = useState([]);
  const [leaveTypes, setLeaveTypes] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(true);

  // Filters & Tabs
  const [activeTab, setActiveTab] = useState('requests'); // 'requests' | 'types'
  const [filterStatus, setFilterStatus] = useState('All'); // 'All' | 'Pending' | 'Approved' | 'Rejected'
  const [filterType, setFilterType] = useState('');
  const [searchTerm, setSearchTerm] = useState('');

  // Modals
  const [showApplyModal, setShowApplyModal] = useState(false);
  const [showTypeModal, setShowTypeModal] = useState(false);
  const [typeForm, setTypeForm] = useState({ name: '', default_days: 12, is_paid: 1 });
  const [editingType, setEditingType] = useState(null);

  const [applyForm, setApplyForm] = useState({
    employee_id: isHRMSAdmin ? '' : 'me',
    leave_type_id: '',
    from_date: '',
    to_date: '',
    reason: ''
  });

  const fetchData = useCallback(() => {
    setLoading(true);
    Promise.all([
      fetch(`${apiBaseUrl}/hrms/leaves?tenant_id=${tenantId}`).then(r => r.json()),
      fetch(`${apiBaseUrl}/hrms/leaves?action=types&tenant_id=${tenantId}`).then(r => r.json()),
      fetch(`${apiBaseUrl}/hrms/employees?tenant_id=${tenantId}&status=Active`).then(r => r.json()),
    ]).then(([leavesRes, typesRes, empRes]) => {
      if (leavesRes.success) setLeaves(leavesRes.data || []);
      if (typesRes.success) setLeaveTypes(typesRes.data || []);
      if (empRes.success) setEmployees(empRes.data || []);
    }).finally(() => setLoading(false));
  }, [tenantId]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const handleApply = (e) => {
    e.preventDefault();
    if (!applyForm.employee_id || !applyForm.leave_type_id || !applyForm.from_date || !applyForm.to_date) {
      toast.error(_t("All required fields must be filled."));
      return;
    }

    fetch(`${apiBaseUrl}/hrms/leaves`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...applyForm, tenant_id: tenantId })
    })
      .then(r => r.json())
      .then(data => {
        if (data.success) {
          toast.success(_t("Leave request submitted!"));
          setShowApplyModal(false);
          setApplyForm({
            employee_id: isHRMSAdmin ? '' : 'me',
            leave_type_id: '',
            from_date: '',
            to_date: '',
            reason: ''
          });
          fetchData();
        } else {
          toast.error(data.error || 'Failed to submit request.');
        }
      });
  };

  const handleAction = (id, status) => {
    fetch(`${apiBaseUrl}/hrms/leaves`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, status, tenant_id: tenantId })
    })
      .then(r => r.json())
      .then(data => {
        if (data.success) {
          toast.success(`Leave marked as ${status.toLowerCase()}.`);
          fetchData();
        } else {
          toast.error(data.error || 'Action failed.');
        }
      });
  };

  const handleTypeSubmit = (e) => {
    e.preventDefault();
    if (!typeForm.name) { toast.error(_t("Leave policy name is required.")); return; }

    const payload = { ...typeForm, tenant_id: tenantId };
    if (editingType) payload.id = editingType.id;

    fetch(`${apiBaseUrl}/hrms/leaves?action=types`, {
      method: editingType ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
      .then(r => r.json())
      .then(data => {
        if (data.success) {
          toast.success(data.message || 'Leave policy saved.');
          setShowTypeModal(false);
          setEditingType(null);
          setTypeForm({ name: '', default_days: 12, is_paid: 1 });
          fetchData();
        } else {
          toast.error(data.error || 'Failed to update policy.');
        }
      });
  };

  // Status counts
  const totalCount = leaves.length;
  const pendingCount = leaves.filter(l => l.status === 'Pending').length;
  const approvedCount = leaves.filter(l => l.status === 'Approved').length;
  const rejectedCount = leaves.filter(l => l.status === 'Rejected').length;

  // Filtered requests
  const filteredLeaves = leaves.filter(lr => {
    if (filterStatus !== 'All' && lr.status !== filterStatus) return false;
    if (filterType && String(lr.leave_type_id) !== String(filterType)) return false;

    if (searchTerm) {
      const q = searchTerm.toLowerCase();
      const emp = (lr.employee_name || '').toLowerCase();
      const code = (lr.emp_code || '').toLowerCase();
      const typeName = (lr.leave_type_name || '').toLowerCase();
      const reason = (lr.reason || '').toLowerCase();
      if (!emp.includes(q) && !code.includes(q) && !typeName.includes(q) && !reason.includes(q)) {
        return false;
      }
    }
    return true;
  });

  return (
    <div className="space-y-6 pb-12">
      {/* Top Command Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-neutral-200/80 dark:border-neutral-800">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
              {_t("Leave Management & Approvals")}
            </h1>
            <Badge variant="outline" className="text-xs px-2.5 py-0.5 border-neutral-200 dark:border-neutral-800">
              {totalCount} {_t("Total Requests")}
            </Badge>
          </div>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
            {_t("Review employee time-off requests, configure annual leave policies, and monitor team availability.")}
          </p>
        </div>

        {/* Right Actions */}
        <div className="flex items-center gap-2 ml-auto lg:ml-0">
          <Button
            variant="outline"
            size="sm"
            onClick={fetchData}
            className="gap-1.5 border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 text-xs h-8 shadow-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> {_t("Sync")}
          </Button>

          {activeTab === 'requests' ? (
            <Button
              size="sm"
              onClick={() => setShowApplyModal(true)}
              className="gap-1.5 bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-white dark:text-neutral-900 font-semibold text-xs h-8 shadow-xs"
            >
              <Plus className="h-3.5 w-3.5" /> {_t("Apply for Leave")}
            </Button>
          ) : (
            <Button
              size="sm"
              onClick={() => {
                setEditingType(null);
                setTypeForm({ name: '', default_days: 12, is_paid: 1 });
                setShowTypeModal(true);
              }}
              className="gap-1.5 bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-white dark:text-neutral-900 font-semibold text-xs h-8 shadow-xs"
            >
              <Plus className="h-3.5 w-3.5" /> {_t("Add Policy")}
            </Button>
          )}
        </div>
      </div>

      {/* Tabs Bar */}
      <div className="flex items-center gap-2.5 flex-wrap">
        {/* Main View Mode Tabs */}
        <div className="flex items-center bg-neutral-100 dark:bg-neutral-800 p-1 rounded-xl border border-neutral-200/80 dark:border-neutral-700">
          <button
            onClick={() => setActiveTab('requests')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              activeTab === 'requests'
                ? 'bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 shadow-2xs'
                : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900'
            }`}
          >
            <CalendarRange className="h-3.5 w-3.5" /> {_t("Leave Requests")}
          </button>
          {isHRMSAdmin && (
            <button
              onClick={() => setActiveTab('types')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                activeTab === 'types'
                  ? 'bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 shadow-2xs'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900'
              }`}
            >
              <Settings className="h-3.5 w-3.5" /> {_t("Leave Policies")}
            </button>
          )}
        </div>

        {/* Status Filter Tabs (for Requests view) */}
        {activeTab === 'requests' && (
          <div className="flex items-center gap-1.5 p-1 rounded-xl bg-neutral-100 dark:bg-neutral-800 border border-neutral-200/80 dark:border-neutral-700 flex-wrap sm:flex-nowrap">
            {[
              { id: 'All', label: 'All', count: totalCount, dot: null },
              { id: 'Pending', label: 'Pending', count: pendingCount, dot: 'bg-amber-500' },
              { id: 'Approved', label: 'Approved', count: approvedCount, dot: 'bg-emerald-500' },
              { id: 'Rejected', label: 'Rejected', count: rejectedCount, dot: 'bg-rose-500' },
            ].map(tab => {
              const isActive = filterStatus === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setFilterStatus(tab.id)}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-all ${
                    isActive
                      ? 'bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 shadow-2xs'
                      : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900'
                  }`}
                >
                  {tab.dot && <span className={`h-1.5 w-1.5 rounded-full ${tab.dot}`} />}
                  <span>{tab.label}</span>
                  <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono font-bold ${
                    isActive ? 'bg-neutral-100 dark:bg-neutral-800 text-neutral-900' : 'bg-neutral-200/60 dark:bg-neutral-700 text-neutral-600'
                  }`}>
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* REQUESTS VIEW */}
      {activeTab === 'requests' && (
        <>
          {/* Sub-bar Filter Strip */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-neutral-500 pointer-events-none" />
              <Input
                type="text"
                placeholder={_t("Search by employee, code, leave type, or reason...")}
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                className="pl-9 pr-8 h-8 text-xs border-neutral-800 bg-neutral-900/60 focus:bg-neutral-900"
              />
              {searchTerm && (
                <button
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-500 hover:text-neutral-300"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <Select
                value={filterType}
                onChange={e => setFilterType(e.target.value)}
                className="w-full sm:w-44 h-8 text-xs border-neutral-800 bg-neutral-900/60"
              >
                <option value="">{_t("All Leave Types")}</option>
                {leaveTypes.map(lt => (
                  <option key={lt.id} value={lt.id}>{lt.name}</option>
                ))}
              </Select>

              {(searchTerm || filterType || filterStatus !== 'All') && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setSearchTerm('');
                    setFilterType('');
                    setFilterStatus('All');
                  }}
                  className="text-xs text-neutral-400 hover:text-neutral-200 h-8 px-2"
                >
                  {_t("Reset")}
                </Button>
              )}

              <div className="text-xs text-neutral-500 ml-auto sm:ml-2 font-mono whitespace-nowrap">
                {filteredLeaves.length} {_t("of")} {totalCount}
              </div>
            </div>
          </div>

          {/* Leave Requests Table Card */}
          <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-neutral-50/70 dark:bg-neutral-900/50 border-b border-neutral-200/80 dark:border-neutral-800 text-neutral-500 font-semibold uppercase tracking-wider text-[11px]">
                    <th className="py-2.5 px-3 w-12 text-neutral-400 font-mono text-center">#</th>
                    <th className="py-2.5 px-3.5 min-w-[200px]">{_t("Employee")}</th>
                    <th className="py-2.5 px-3 w-32">{_t("Leave Type")}</th>
                    <th className="py-2.5 px-3 w-28">{_t("From")}</th>
                    <th className="py-2.5 px-3 w-28">{_t("To")}</th>
                    <th className="py-2.5 px-3 w-20 text-center">{_t("Days")}</th>
                    <th className="py-2.5 px-3.5 min-w-[180px]">{_t("Reason")}</th>
                    <th className="py-2.5 px-3 w-28 text-center">{_t("Status")}</th>
                    {isHRMSAdmin && (
                      <th className="py-2.5 px-3.5 w-36 text-right pr-4">{_t("Actions")}</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800/60">
                  {loading ? (
                    <tr>
                      <td colSpan={isHRMSAdmin ? 9 : 8} className="text-center py-12 text-neutral-400">
                        <RefreshCw className="h-5 w-5 animate-spin mx-auto mb-2 text-neutral-400" />
                        {_t("Loading leave requests...")}
                      </td>
                    </tr>
                  ) : filteredLeaves.length === 0 ? (
                    <tr>
                      <td colSpan={isHRMSAdmin ? 9 : 8} className="text-center py-12 text-neutral-400">
                        <Calendar className="h-7 w-7 mx-auto mb-2 text-neutral-300" />
                        {_t("No leave requests found matching criteria.")}
                      </td>
                    </tr>
                  ) : filteredLeaves.map((lr, index) => {
                    const avatarStyle = getAvatarColor(lr.employee_name || 'E');
                    const initials = (lr.employee_name || 'Staff')
                      .split(' ')
                      .map(p => p[0])
                      .slice(0, 2)
                      .join('');

                    return (
                      <tr key={lr.id} className="hover:bg-neutral-50/80 dark:hover:bg-neutral-900/50 transition-colors">
                        <td className="py-2.5 px-3 text-neutral-400 font-mono text-[11px] text-center">
                          {index + 1}
                        </td>
                        <td className="py-2.5 px-3.5">
                          <div className="flex items-center gap-2.5">
                            <div className={`h-7 w-7 rounded-lg border font-bold text-xs flex items-center justify-center flex-shrink-0 shadow-2xs ${avatarStyle}`}>
                              {initials}
                            </div>
                            <div className="min-w-0">
                              <div className="font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                                {lr.employee_name}
                              </div>
                              <div className="text-[11px] text-neutral-500 font-mono mt-0.5">
                                {lr.emp_code} {lr.department_name ? `• ${lr.department_name}` : ''}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <Badge variant="outline" className="text-[11px] font-semibold border-neutral-200 bg-neutral-100 text-neutral-700">
                            {lr.leave_type_name}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-3 text-neutral-600 dark:text-neutral-300 font-mono text-[11px]">
                          {formatDate(lr.from_date)}
                        </td>
                        <td className="py-2.5 px-3 text-neutral-600 dark:text-neutral-300 font-mono text-[11px]">
                          {formatDate(lr.to_date)}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <span className="font-bold text-neutral-900 dark:text-neutral-100 font-mono text-xs">
                            {lr.days}
                          </span>
                        </td>
                        <td className="py-2.5 px-3.5 text-neutral-500 text-xs">
                          <div className="max-w-xs truncate" title={lr.reason}>
                            {lr.reason || '—'}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${
                            lr.status === 'Approved' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' :
                            lr.status === 'Pending' ? 'border-amber-200 bg-amber-50 text-amber-700' :
                            'border-rose-200 bg-rose-50 text-rose-700'
                          }`}>
                            <span className={`h-1.5 w-1.5 rounded-full ${
                              lr.status === 'Approved' ? 'bg-emerald-500' :
                              lr.status === 'Pending' ? 'bg-amber-500' :
                              'bg-rose-500'
                            }`} />
                            {lr.status}
                          </span>
                        </td>
                        {isHRMSAdmin && (
                          <td className="py-2.5 px-3.5 text-right pr-4">
                            {lr.status === 'Pending' ? (
                              <div className="flex items-center justify-end gap-1.5">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => handleAction(lr.id, 'Approved')}
                                  className="h-7 text-xs px-2 border-emerald-300 text-emerald-700 hover:bg-emerald-50 font-semibold gap-1"
                                >
                                  <Check className="h-3 w-3" /> {_t("Approve")}
                                </Button>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => handleAction(lr.id, 'Rejected')}
                                  className="h-7 text-xs px-2 border-rose-300 text-rose-700 hover:bg-rose-50 font-semibold gap-1"
                                >
                                  <X className="h-3 w-3" /> {_t("Reject")}
                                </Button>
                              </div>
                            ) : (
                              <span className="text-[11px] text-neutral-500 font-medium">
                                {lr.approver_name ? `By ${lr.approver_name}` : 'Decided'}
                              </span>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}

      {/* POLICIES / TYPES VIEW */}
      {activeTab === 'types' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {leaveTypes.map(lt => (
            <Card key={lt.id} className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 flex flex-col justify-between shadow-xs hover:shadow-sm transition-all">
              <div>
                <div className="flex items-center justify-between mb-3">
                  <div className="h-8 w-8 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200/80 dark:border-blue-800/60 flex items-center justify-center text-blue-600 dark:text-blue-400">
                    <CalendarRange className="h-4 w-4" />
                  </div>
                  <Badge
                    variant="outline"
                    className={`text-[10px] font-mono ${
                      Number(lt.is_paid ?? 1) === 0
                        ? 'border-rose-200 text-rose-700 bg-rose-50 dark:border-rose-800/60 dark:bg-rose-950/40 dark:text-rose-300'
                        : 'border-neutral-200 text-neutral-700 bg-neutral-100'
                    }`}
                  >
                    {Number(lt.is_paid ?? 1) === 0 ? _t("Unpaid / LOP") : `${lt.default_days} ${_t("days / yr")}`}
                  </Badge>
                </div>
                <h3 className="text-sm font-bold text-neutral-900 dark:text-neutral-100">{lt.name}</h3>
                <p className="text-xs text-neutral-500 mt-1">
                  {_t("Default yearly entitlement for all staff members.")}
                </p>
              </div>

              <div className="mt-4 pt-3 border-t border-neutral-100 dark:border-neutral-800 flex justify-end">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setEditingType(lt);
                    setTypeForm({ name: lt.name, default_days: lt.default_days, is_paid: Number(lt.is_paid ?? 1) });
                    setShowTypeModal(true);
                  }}
                  className="h-7 text-xs text-neutral-600 hover:text-neutral-900"
                >
                  {_t("Edit Policy")}
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* APPLY FOR LEAVE DIALOG */}
      <Dialog open={showApplyModal} onClose={() => setShowApplyModal(false)} maxWidth="max-w-md">
        <DialogHeader>
          <DialogTitle>
            <CalendarRange className="h-5 w-5 text-neutral-400" />
            {_t("Apply for Leave")}
          </DialogTitle>
          <DialogDescription>
            {_t("Submit an official time-off or leave request for approval.")}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleApply} className="space-y-3 mt-1 text-xs sm:text-sm">
          {isHRMSAdmin && (
            <div>
              <label className="block text-xs font-medium text-neutral-300 mb-1">{_t("Employee Profile *")}</label>
              <Select
                value={applyForm.employee_id}
                onChange={e => setApplyForm({ ...applyForm, employee_id: e.target.value })}
                required
              >
                <option value="">{_t("Select Employee")}</option>
                {employees.map(emp => (
                  <option key={emp.id} value={emp.id}>
                    {emp.first_name} {emp.last_name} ({emp.emp_code})
                  </option>
                ))}
              </Select>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-neutral-300 mb-1">{_t("Leave Policy / Type *")}</label>
            <Select
              value={applyForm.leave_type_id}
              onChange={e => setApplyForm({ ...applyForm, leave_type_id: e.target.value })}
              required
            >
              <option value="">{_t("Select Leave Type")}</option>
              {leaveTypes.map(lt => (
                <option key={lt.id} value={lt.id}>
                  {lt.name} ({lt.default_days} {_t("days/yr)")}
                </option>
              ))}
            </Select>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-medium text-neutral-300 mb-1">{_t("From Date *")}</label>
              <Input
                type="date"
                value={applyForm.from_date}
                onChange={e => setApplyForm({ ...applyForm, from_date: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-300 mb-1">{_t("To Date *")}</label>
              <Input
                type="date"
                value={applyForm.to_date}
                onChange={e => setApplyForm({ ...applyForm, to_date: e.target.value })}
                required
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-300 mb-1">{_t("Reason / Notes")}</label>
            <textarea
              className="flex min-h-[70px] w-full rounded-lg border border-neutral-700/80 bg-neutral-900 px-3 py-2 text-xs text-neutral-100 placeholder:text-neutral-500 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-neutral-300 resize-y"
              placeholder={_t("e.g. Medical emergency, planned vacation, personal commitments...")}
              value={applyForm.reason}
              onChange={e => setApplyForm({ ...applyForm, reason: e.target.value })}
            />
          </div>

          <DialogFooter className="pt-2 border-t border-neutral-800">
            <Button type="button" variant="outline" size="sm" onClick={() => setShowApplyModal(false)}>
              {_t("Cancel")}
            </Button>
            <Button type="submit" size="sm" className="bg-neutral-100 hover:bg-white text-neutral-900 font-medium">
              {_t("Submit Request")}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* LEAVE TYPE POLICY DIALOG */}
      <Dialog open={showTypeModal} onClose={() => setShowTypeModal(false)} maxWidth="max-w-sm">
        <DialogHeader>
          <DialogTitle>
            <Settings className="h-5 w-5 text-neutral-400" />
            {editingType ? _t("Edit Leave Policy") : _t("Create Leave Policy")}
          </DialogTitle>
          <DialogDescription>
            {_t("Set annual leave quota entitlement for organizational staff.")}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleTypeSubmit} className="space-y-3 mt-1 text-xs sm:text-sm">
          <div>
            <label className="block text-xs font-medium text-neutral-300 mb-1">{_t("Policy / Leave Name *")}</label>
            <Input
              placeholder={_t("e.g. Annual Leave, Sick Leave, Paternity Leave")}
              value={typeForm.name}
              onChange={e => setTypeForm({ ...typeForm, name: e.target.value })}
              required
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-300 mb-1">{_t("Annual Quota (Days / Year)")}</label>
            <Input
              type="number"
              value={typeForm.default_days}
              onChange={e => setTypeForm({ ...typeForm, default_days: e.target.value })}
              min="0"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-neutral-300 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={Number(typeForm.is_paid ?? 1) === 1}
              onChange={e => setTypeForm({ ...typeForm, is_paid: e.target.checked ? 1 : 0 })}
              className="h-4 w-4 rounded border-neutral-600"
            />
            <span>{_t("Paid Leave (uncheck for Loss of Pay / Unpaid Leave)")}</span>
          </label>

          <DialogFooter className="pt-2 border-t border-neutral-800">
            <Button type="button" variant="outline" size="sm" onClick={() => setShowTypeModal(false)}>
              {_t("Cancel")}
            </Button>
            <Button type="submit" size="sm" className="bg-neutral-100 hover:bg-white text-neutral-900 font-medium">
              {editingType ? _t("Save Policy") : _t("Create Policy")}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>
    </div>
  );
};

export default LeaveManagement;
