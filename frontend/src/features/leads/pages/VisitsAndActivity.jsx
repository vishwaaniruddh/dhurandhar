import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import * as XLSX from 'xlsx';
import {
  MapPin,
  Navigation,
  Users,
  UserCheck,
  PhoneCall,
  Calendar,
  MessageSquare,
  CheckCircle2,
  Clock,
  Search,
  RefreshCw,
  Plus,
  Download,
  ExternalLink,
  UserPlus,
  Building2,
  ArrowRight,
  LogOut,
  Check,
  Filter,
  Activity,
  Briefcase,
} from 'lucide-react';
import { apiBaseUrl, crmFetch } from '../../../utils/env.js';
import { isManagementRole } from '../../../utils/roles.js';
import { useCRM } from '../context/CRMContext';
import { useAuth } from '../../../context/AuthContext';
import {
  Card,
  CardHeader,
  CardTitle,
  CardContent,
  Button,
  Badge,
  Input,
  Select,
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '../../../components/ui';
import { useI18n } from '../../../i18n/I18nContext';

const VISIT_TYPES = ['Site Visit', 'Client Meeting', 'Demo', 'Follow-Up Visit', 'Cold Visit', 'Payment Collection'];
const OUTCOME_OPTIONS = ['Interested', 'Proposal Requested', 'Follow-up Required', 'Order Closed', 'Not Available', 'Not Interested'];

function getTodayStr() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function shiftDateStr(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function formatDateTime(ts) {
  if (!ts) return '—';
  const norm = String(ts).includes('T') ? String(ts) : String(ts).replace(' ', 'T');
  const d = new Date(norm);
  if (Number.isNaN(d.getTime())) return String(ts);
  return d.toLocaleString([], {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function visitStatusBadge(status) {
  switch (status) {
    case 'Checked In':
      return 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800';
    case 'Completed':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800';
    case 'Cancelled':
    case 'Missed':
      return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800';
    default:
      return 'bg-neutral-100 text-neutral-700 border-neutral-200';
  }
}

function activityTypeBadge(type) {
  const t = String(type || '').toLowerCase();
  if (t.includes('visit')) return 'bg-blue-50 text-blue-700 border-blue-200';
  if (t === 'call') return 'bg-teal-50 text-teal-700 border-teal-200';
  if (t === 'meeting') return 'bg-amber-50 text-amber-700 border-amber-200';
  if (t.includes('stage')) return 'bg-purple-50 text-purple-700 border-purple-200';
  if (t === 'email') return 'bg-sky-50 text-sky-700 border-sky-200';
  return 'bg-neutral-100 text-neutral-700 border-neutral-200';
}

export default function VisitsAndActivity() {
  const { t: _t } = useI18n();
  const navigate = useNavigate();
  const { toast, currencySymbol } = useCRM();
  const { user } = useAuth();
  const isManagerOrAdmin = isManagementRole(user?.role);

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);
  const [leads, setLeads] = useState([]);

  // Scope & Filters
  const [scopeMode, setScopeMode] = useState(isManagerOrAdmin ? 'all' : 'my_team');
  const [supervisorFilter, setSupervisorFilter] = useState('');
  const [selectedAssociateId, setSelectedAssociateId] = useState(null); // null = All in scope
  const [datePreset, setDatePreset] = useState('7d'); // 'today' | 'yesterday' | '7d' | 'month' | 'all' | 'custom'
  const [dateFrom, setDateFrom] = useState(() => shiftDateStr(-7));
  const [dateTo, setDateTo] = useState(() => getTodayStr());
  const [visitStatusFilter, setVisitStatusFilter] = useState('All');
  const [actTypeFilter, setActTypeFilter] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState('visits'); // 'visits' | 'updates' | 'scorecard'

  // Check-In / Log Visit Modal
  const [visitModalOpen, setVisitModalOpen] = useState(false);
  const [submittingVisit, setSubmittingVisit] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [visitForm, setVisitForm] = useState({
    lead_id: '',
    client_company: '',
    contact_person: '',
    contact_phone: '',
    visit_type: 'Site Visit',
    visit_status: 'Checked In',
    outcome: '',
    summary: '',
    next_followup_date: '',
    checkin_lat: null,
    checkin_lng: null,
    checkin_address: '',
  });

  // Check-Out Modal
  const [checkoutVisit, setCheckoutVisit] = useState(null);
  const [checkoutForm, setCheckoutForm] = useState({
    outcome: 'Interested',
    summary: '',
    next_followup_date: '',
    checkout_lat: null,
    checkout_lng: null,
    checkout_address: '',
  });
  const [submittingCheckout, setSubmittingCheckout] = useState(false);

  // Assign Reporting Team Modal (Admin / Manager)
  const [teamModalOpen, setTeamModalOpen] = useState(false);
  const [supervisorToEdit, setSupervisorToEdit] = useState('');
  const [selectedTeamUserIds, setSelectedTeamUserIds] = useState([]);
  const [savingTeam, setSavingTeam] = useState(false);

  const applyDatePreset = (preset) => {
    setDatePreset(preset);
    const today = getTodayStr();
    if (preset === 'today') {
      setDateFrom(today);
      setDateTo(today);
    } else if (preset === 'yesterday') {
      const y = shiftDateStr(-1);
      setDateFrom(y);
      setDateTo(y);
    } else if (preset === '7d') {
      setDateFrom(shiftDateStr(-7));
      setDateTo(today);
    } else if (preset === 'month') {
      const d = new Date();
      const first = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
      setDateFrom(first);
      setDateTo(today);
    } else if (preset === 'all') {
      setDateFrom('');
      setDateTo('');
    }
  };

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (isManagerOrAdmin) {
        params.set('scope', scopeMode);
        if (supervisorFilter) params.set('supervisor_user_id', supervisorFilter);
      }
      if (selectedAssociateId) params.set('agent_user_id', String(selectedAssociateId));
      if (dateFrom) params.set('date_from', dateFrom);
      if (dateTo) params.set('date_to', dateTo);
      if (visitStatusFilter !== 'All') params.set('visit_status', visitStatusFilter);
      if (actTypeFilter !== 'All') params.set('activity_type', actTypeFilter);
      if (searchQuery.trim()) params.set('search', searchQuery.trim());

      const res = await crmFetch(`${apiBaseUrl}/crm-visits?${params.toString()}`);
      const json = await res.json();
      if (json.success) {
        setData(json);
      } else {
        toast?.error?.(json.error || _t('Failed to load visits & team activity.'));
      }
    } catch {
      toast?.error?.(_t('Network error loading visits & team activity.'));
    } finally {
      setLoading(false);
    }
  }, [
    isManagerOrAdmin,
    scopeMode,
    supervisorFilter,
    selectedAssociateId,
    dateFrom,
    dateTo,
    visitStatusFilter,
    actTypeFilter,
    searchQuery,
    toast,
    _t,
  ]);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  useEffect(() => {
    crmFetch(`${apiBaseUrl}/leads`)
      .then((r) => r.json())
      .then((res) => {
        if (res.success && Array.isArray(res.data)) setLeads(res.data);
      })
      .catch(() => {});
  }, []);

  const captureBrowserGps = (onResult) => {
    if (!navigator.geolocation) {
      toast?.error?.(_t('Geolocation is not supported by this browser.'));
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(7));
        const lng = Number(pos.coords.longitude.toFixed(7));
        onResult(lat, lng, `GPS ${lat.toFixed(5)}, ${lng.toFixed(5)}`);
        setLocatingGps(false);
        toast?.success?.(_t('GPS location captured.'));
      },
      () => {
        setLocatingGps(false);
        toast?.warning?.(_t('Could not fetch GPS coordinates. You can enter the address manually.'));
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleOpenVisitModal = () => {
    setVisitForm({
      lead_id: '',
      client_company: '',
      contact_person: '',
      contact_phone: '',
      visit_type: 'Site Visit',
      visit_status: 'Checked In',
      outcome: '',
      summary: '',
      next_followup_date: '',
      checkin_lat: null,
      checkin_lng: null,
      checkin_address: '',
    });
    setVisitModalOpen(true);
  };

  const handleSubmitVisit = async (e) => {
    e.preventDefault();
    if (!visitForm.lead_id && !visitForm.client_company.trim() && !visitForm.contact_person.trim()) {
      toast?.error?.(_t('Select a Lead or enter Client / Company / Contact name.'));
      return;
    }
    setSubmittingVisit(true);
    try {
      const res = await crmFetch(`${apiBaseUrl}/crm-visits`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: visitForm.visit_status === 'Completed' ? 'log_visit' : 'checkin',
          ...visitForm,
          lead_id: visitForm.lead_id ? Number(visitForm.lead_id) : null,
        }),
      });
      const json = await res.json();
      if (json.success) {
        toast?.success?.(json.message || _t('Visit recorded.'));
        setVisitModalOpen(false);
        fetchOverview();
      } else {
        toast?.error?.(json.error || _t('Failed to record visit.'));
      }
    } catch {
      toast?.error?.(_t('Network error recording visit.'));
    } finally {
      setSubmittingVisit(false);
    }
  };

  const handleOpenCheckout = (visit) => {
    setCheckoutVisit(visit);
    setCheckoutForm({
      outcome: visit.outcome || 'Interested',
      summary: visit.summary || '',
      next_followup_date: visit.next_followup_date || '',
      checkout_lat: null,
      checkout_lng: null,
      checkout_address: '',
    });
  };

  const handleConfirmCheckout = async (e) => {
    e.preventDefault();
    if (!checkoutVisit) return;
    setSubmittingCheckout(true);
    try {
      const res = await crmFetch(`${apiBaseUrl}/crm-visits?action=checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: checkoutVisit.id,
          visit_status: 'Completed',
          ...checkoutForm,
        }),
      });
      const json = await res.json();
      if (json.success) {
        toast?.success?.(json.message || _t('Visit checked out.'));
        setCheckoutVisit(null);
        fetchOverview();
      } else {
        toast?.error?.(json.error || _t('Check-out failed.'));
      }
    } catch {
      toast?.error?.(_t('Network error checking out.'));
    } finally {
      setSubmittingCheckout(false);
    }
  };

  const handleOpenTeamModal = () => {
    const allUsers = data?.all_users || [];
    const defaultSup =
      supervisorFilter ||
      (allUsers.find((u) => Number(u.user_id) === Number(user?.id)) ? String(user.id) : '') ||
      (allUsers[0] ? String(allUsers[0].user_id) : '');
    setSupervisorToEdit(defaultSup);
    if (defaultSup) {
      const existingIds = allUsers
        .filter((u) => Number(u.reports_to_user_id) === Number(defaultSup))
        .map((u) => Number(u.user_id));
      setSelectedTeamUserIds(existingIds);
    } else {
      setSelectedTeamUserIds([]);
    }
    setTeamModalOpen(true);
  };

  const handleChangeSupervisorToEdit = (supIdStr) => {
    setSupervisorToEdit(supIdStr);
    const allUsers = data?.all_users || [];
    if (!supIdStr) {
      setSelectedTeamUserIds([]);
      return;
    }
    const existingIds = allUsers
      .filter((u) => Number(u.reports_to_user_id) === Number(supIdStr))
      .map((u) => Number(u.user_id));
    setSelectedTeamUserIds(existingIds);
  };

  const toggleAssociateForTeam = (uid) => {
    setSelectedTeamUserIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const handleSaveTeamAssignment = async (e) => {
    e.preventDefault();
    if (!supervisorToEdit) {
      toast?.error?.(_t('Please select a Supervisor / Manager.'));
      return;
    }
    setSavingTeam(true);
    try {
      const res = await crmFetch(`${apiBaseUrl}/crm-visits?action=assign_team`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          supervisor_user_id: Number(supervisorToEdit),
          associate_user_ids: selectedTeamUserIds,
        }),
      });
      const json = await res.json();
      if (json.success) {
        toast?.success?.(json.message || _t('Reporting team updated!'));
        setTeamModalOpen(false);
        fetchOverview();
      } else {
        toast?.error?.(json.error || _t('Could not update reporting team.'));
      }
    } catch {
      toast?.error?.(_t('Network error updating reporting team.'));
    } finally {
      setSavingTeam(false);
    }
  };

  const handleExportExcel = () => {
    if (!data) return;
    const wb = XLSX.utils.book_new();
    const visitRows = (data.visits || []).map((v) => ({
      'Visit ID': v.id,
      Associate: v.agent_name,
      Lead: v.linked_lead_name || v.lead_name || '',
      Company: v.client_company || '',
      Contact: v.contact_person || '',
      Phone: v.contact_phone || '',
      Type: v.visit_type,
      Status: v.visit_status,
      Outcome: v.outcome || '',
      'Check-In': v.checkin_at || '',
      'Check-Out': v.checkout_at || '',
      'Duration (min)': v.duration_minutes ?? '',
      'Location / Address': v.checkout_address || v.checkin_address || '',
      Summary: v.summary || '',
      'Next Follow-Up': v.next_followup_date || '',
    }));
    const actRows = (data.activities || []).map((a) => ({
      Date: a.logged_at || '',
      Associate: a.agent_name,
      Lead: a.lead_name || `#${a.lead_id}`,
      Type: a.activity_type,
      Outcome: a.outcome || '',
      Details: a.details || '',
      Location: a.location_address || '',
    }));
    const teamRows = (data.team_members || []).map((m) => ({
      Associate: m.full_name,
      Role: m.role,
      'Reports To': m.reports_to_name || '—',
      'Total Visits': m.visits_total,
      'Checked In': m.visits_checked_in,
      Completed: m.visits_completed,
      Calls: m.calls_count,
      Meetings: m.meetings_count,
      'Notes / Updates': m.updates_count,
      'Leads Touched': m.leads_touched,
      'Last Location': m.last_location_address || '',
      'Last Activity': m.last_activity_at || m.last_visit_at || '',
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(teamRows), 'Team Scorecard');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(visitRows), 'Field Visits');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(actRows), 'Lead Updates');
    XLSX.writeFile(wb, `Sales_Visits_Team_Activity_${dateFrom || 'all'}_to_${dateTo || 'now'}.xlsx`);
    toast?.success?.(_t('Exported Visits & Team Activity report to Excel!'));
  };

  const kpis = data?.kpis || {};
  const teamMembers = data?.team_members || [];
  const visits = data?.visits || [];
  const activities = data?.activities || [];
  const allUsers = data?.all_users || [];

  const supervisorsWithReports = useMemo(() => {
    const counts = {};
    allUsers.forEach((u) => {
      if (u.reports_to_user_id) {
        counts[u.reports_to_user_id] = (counts[u.reports_to_user_id] || 0) + 1;
      }
    });
    return allUsers.filter((u) => counts[u.user_id] > 0 || ['Manager', 'Admin'].includes(u.role));
  }, [allUsers]);

  const selectedMemberObj = useMemo(
    () => teamMembers.find((m) => Number(m.user_id) === Number(selectedAssociateId)) || null,
    [teamMembers, selectedAssociateId]
  );

  return (
    <div className="space-y-4 pb-12">
      {/* Header Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-neutral-200/80 dark:border-neutral-800">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
              {_t('Field Visits & Team Activity')}
            </h1>
            {data?.has_team ? (
              <Badge variant="outline" className="text-xs bg-blue-50 text-blue-700 border-blue-200">
                {kpis.assigned_reports_count || 0} {_t('Assigned Associates')}
              </Badge>
            ) : null}
          </div>
          <p className="text-xs text-neutral-500 mt-1">
            {_t('Track client visits, GPS check-ins, lead calls, and daily updates across each assigned sales associate.')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isManagerOrAdmin && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleOpenTeamModal}
              className="h-8 text-xs gap-1.5"
            >
              <UserPlus className="h-3.5 w-3.5 text-blue-600" />
              {_t('Assign Reporting Team')}
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleExportExcel}
            className="h-8 text-xs gap-1.5"
          >
            <Download className="h-3.5 w-3.5 text-emerald-600" />
            {_t('Export Excel')}
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={handleOpenVisitModal}
            className="h-8 text-xs gap-1.5 bg-neutral-900 hover:bg-neutral-800 text-white"
          >
            <Plus className="h-3.5 w-3.5" />
            {_t('Check In / Log Visit')}
          </Button>
        </div>
      </div>

      {/* Filters Toolbar */}
      <Card className="p-3.5 border border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Date Presets */}
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { k: 'today', label: 'Today' },
              { k: 'yesterday', label: 'Yesterday' },
              { k: '7d', label: 'Last 7 Days' },
              { k: 'month', label: 'This Month' },
              { k: 'all', label: 'All Time' },
            ].map((p) => (
              <Button
                key={p.k}
                type="button"
                size="sm"
                variant={datePreset === p.k ? 'default' : 'outline'}
                onClick={() => applyDatePreset(p.k)}
                className="h-7 text-xs px-2.5"
              >
                {_t(p.label)}
              </Button>
            ))}
            <div className="flex items-center gap-1 ml-1">
              <Input
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setDatePreset('custom');
                  setDateFrom(e.target.value);
                }}
                className="h-7 text-xs w-32"
              />
              <span className="text-xs text-neutral-400">–</span>
              <Input
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setDatePreset('custom');
                  setDateTo(e.target.value);
                }}
                className="h-7 text-xs w-32"
              />
            </div>
          </div>

          {/* Scope / Supervisor Filter + Refresh */}
          <div className="flex flex-wrap items-center gap-2">
            {isManagerOrAdmin && (
              <>
                <div className="inline-flex rounded-lg border border-neutral-200 p-0.5 bg-neutral-50">
                  <button
                    type="button"
                    onClick={() => {
                      setScopeMode('all');
                      setSupervisorFilter('');
                      setSelectedAssociateId(null);
                    }}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                      scopeMode === 'all' && !supervisorFilter
                        ? 'bg-white text-neutral-900 shadow-2xs font-semibold'
                        : 'text-neutral-500'
                    }`}
                  >
                    {_t('All Organization')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setScopeMode('my_team');
                      setSupervisorFilter('');
                      setSelectedAssociateId(null);
                    }}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                      scopeMode === 'my_team' && !supervisorFilter
                        ? 'bg-white text-neutral-900 shadow-2xs font-semibold'
                        : 'text-neutral-500'
                    }`}
                  >
                    {_t('My Direct Team')}
                  </button>
                </div>

                <Select
                  value={supervisorFilter}
                  onChange={(e) => {
                    setSupervisorFilter(e.target.value);
                    setSelectedAssociateId(null);
                  }}
                  className="h-8 text-xs w-48"
                >
                  <option value="">{_t('Filter by Reporting Lead...')}</option>
                  {supervisorsWithReports.map((sup) => (
                    <option key={sup.user_id} value={String(sup.user_id)}>
                      {sup.full_name} ({sup.role})
                    </option>
                  ))}
                </Select>
              </>
            )}

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={fetchOverview}
              className="h-8 w-8 p-0"
              title={_t('Refresh')}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </Button>
          </div>
        </div>

        {/* Assigned Team Individual Selector Strip */}
        {teamMembers.length > 0 && (
          <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500 flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5 text-blue-600" />
                {_t('Track Individual Associate')} ({teamMembers.length})
              </span>
              {selectedMemberObj && (
                <button
                  type="button"
                  onClick={() => setSelectedAssociateId(null)}
                  className="text-xs font-medium text-blue-600 hover:underline cursor-pointer"
                >
                  {_t('Show All Associates')}
                </button>
              )}
            </div>

            <div className="flex items-stretch gap-2 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setSelectedAssociateId(null)}
                className={`shrink-0 text-left px-3 py-2 rounded-xl border transition-all cursor-pointer min-w-[140px] ${
                  selectedAssociateId === null
                    ? 'border-neutral-900 bg-neutral-900 text-white shadow-xs'
                    : 'border-neutral-200 bg-neutral-50/70 hover:bg-neutral-100 text-neutral-800'
                }`}
              >
                <div className="text-xs font-bold">{_t('All Team Members')}</div>
                <div className={`text-[11px] mt-0.5 ${selectedAssociateId === null ? 'text-neutral-300' : 'text-neutral-500'}`}>
                  {teamMembers.length} {_t('staff')} · {teamMembers.reduce((s, m) => s + m.visits_total, 0)} {_t('visits')}
                </div>
              </button>

              {teamMembers.map((m) => {
                const active = Number(selectedAssociateId) === Number(m.user_id);
                return (
                  <button
                    key={m.user_id}
                    type="button"
                    onClick={() => setSelectedAssociateId(active ? null : m.user_id)}
                    className={`shrink-0 text-left px-3 py-2 rounded-xl border transition-all cursor-pointer min-w-[195px] max-w-[230px] ${
                      active
                        ? 'border-blue-600 bg-blue-50/90 ring-1 ring-blue-600 text-neutral-900 shadow-xs'
                        : 'border-neutral-200 bg-white hover:border-neutral-300 text-neutral-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-xs font-bold truncate">
                        {m.full_name}
                        {m.is_self ? ' (You)' : ''}
                      </span>
                      {m.visits_checked_in > 0 && (
                        <span className="shrink-0 h-2 w-2 rounded-full bg-emerald-500 animate-pulse" title={_t('Currently checked in on visit')} />
                      )}
                    </div>
                    <div className="text-[10.5px] text-neutral-500 mt-0.5 flex items-center gap-2">
                      <span>{m.visits_total} {_t('visits')}</span>
                      <span>·</span>
                      <span>{m.activities_count} {_t('updates')}</span>
                      <span>·</span>
                      <span>{m.leads_touched} {_t('leads')}</span>
                    </div>
                    {m.last_location_address && (
                      <div className="text-[10px] text-neutral-400 truncate mt-0.5 flex items-center gap-1">
                        <MapPin className="h-2.5 w-2.5 shrink-0 text-blue-500" />
                        <span className="truncate">{m.last_location_address}</span>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </Card>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="p-3.5 border border-neutral-200/80 dark:border-neutral-800">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">{_t('Client / Field Visits')}</div>
          <div className="text-2xl font-bold text-neutral-900 dark:text-neutral-100 mt-1">{kpis.total_visits || 0}</div>
          <div className="text-[11px] text-neutral-500 mt-0.5">
            {kpis.active_checkins || 0} {_t('active')} · {kpis.completed_visits || 0} {_t('completed')}
          </div>
        </Card>

        <Card className="p-3.5 border border-neutral-200/80 dark:border-neutral-800">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">{_t('Lead Updates Logged')}</div>
          <div className="text-2xl font-bold text-neutral-900 dark:text-neutral-100 mt-1">{kpis.total_activities || 0}</div>
          <div className="text-[11px] text-neutral-500 mt-0.5">
            {kpis.calls_count || 0} {_t('calls')} · {kpis.meetings_count || 0} {_t('meetings')}
          </div>
        </Card>

        <Card className="p-3.5 border border-neutral-200/80 dark:border-neutral-800">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">{_t('Leads Touched')}</div>
          <div className="text-2xl font-bold text-neutral-900 dark:text-neutral-100 mt-1">{kpis.leads_touched || 0}</div>
          <div className="text-[11px] text-neutral-500 mt-0.5">
            {selectedMemberObj ? selectedMemberObj.full_name : _t('Across visible associates')}
          </div>
        </Card>

        <Card className="p-3.5 border border-neutral-200/80 dark:border-neutral-800">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">{_t('Tracked Team Size')}</div>
          <div className="text-2xl font-bold text-neutral-900 dark:text-neutral-100 mt-1">{kpis.team_size || 0}</div>
          <div className="text-[11px] text-neutral-500 mt-0.5">
            {data?.has_team ? `${kpis.assigned_reports_count || 0} ${_t('reporting to you')}` : _t('Active CRM roster')}
          </div>
        </Card>
      </div>

      {/* Main Content Card with Sub-Tabs + Search */}
      <Card className="border border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden">
        <div className="p-3.5 border-b border-neutral-200/80 dark:border-neutral-800 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 flex-wrap">
            {[
              { id: 'visits', label: `Field Visits (${visits.length})` },
              { id: 'updates', label: `Lead Updates & Calls (${activities.length})` },
              { id: 'scorecard', label: `Associate Scorecard (${teamMembers.length})` },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  activeTab === t.id
                    ? 'bg-neutral-900 text-white'
                    : 'bg-neutral-100 text-neutral-600 hover:text-neutral-900'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeTab === 'visits' && (
              <Select
                value={visitStatusFilter}
                onChange={(e) => setVisitStatusFilter(e.target.value)}
                className="h-8 text-xs w-36"
              >
                <option value="All">{_t('All Statuses')}</option>
                <option value="Checked In">{_t('Checked In')}</option>
                <option value="Completed">{_t('Completed')}</option>
                <option value="Cancelled">{_t('Cancelled')}</option>
              </Select>
            )}
            {activeTab === 'updates' && (
              <Select
                value={actTypeFilter}
                onChange={(e) => setActTypeFilter(e.target.value)}
                className="h-8 text-xs w-36"
              >
                <option value="All">{_t('All Types')}</option>
                <option value="Visit">{_t('Visit')}</option>
                <option value="Call">{_t('Call')}</option>
                <option value="Meeting">{_t('Meeting')}</option>
                <option value="Note">{_t('Note')}</option>
                <option value="Stage Change">{_t('Stage Change')}</option>
                <option value="Email">{_t('Email')}</option>
              </Select>
            )}
            <div className="relative w-56">
              <Search className="h-3.5 w-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={_t('Search lead, client, notes...')}
                className="pl-8 h-8 text-xs"
              />
            </div>
          </div>
        </div>

        {/* TAB 1: VISITS */}
        {activeTab === 'visits' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-neutral-50/70 border-b border-neutral-200 text-neutral-500 text-[11px] uppercase font-semibold">
                  <th className="py-2.5 px-3.5">{_t('Associate')}</th>
                  <th className="py-2.5 px-3">{_t('Client / Lead')}</th>
                  <th className="py-2.5 px-3">{_t('Type & Status')}</th>
                  <th className="py-2.5 px-3">{_t('Check-In / Out')}</th>
                  <th className="py-2.5 px-3">{_t('GPS / Address')}</th>
                  <th className="py-2.5 px-3">{_t('Outcome & Notes')}</th>
                  <th className="py-2.5 px-3 text-right">{_t('Action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200/70">
                {loading && !data ? (
                  <tr>
                    <td colSpan="7" className="py-10 text-center text-neutral-400">
                      <RefreshCw className="h-5 w-5 animate-spin mx-auto mb-2" />
                      {_t('Loading visits...')}
                    </td>
                  </tr>
                ) : visits.length === 0 ? (
                  <tr>
                    <td colSpan="7" className="py-10 text-center text-neutral-400">
                      {_t('No field visits recorded for the selected filters.')}
                    </td>
                  </tr>
                ) : (
                  visits.map((v) => {
                    const lat = v.checkout_lat ?? v.checkin_lat;
                    const lng = v.checkout_lng ?? v.checkin_lng;
                    const addr = v.checkout_address || v.checkin_address;
                    return (
                      <tr key={v.id} className="hover:bg-neutral-50/60">
                        <td className="py-2.5 px-3.5 font-semibold text-neutral-900">
                          {v.agent_name}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-neutral-900">
                            {v.linked_lead_name || v.lead_name || v.client_company || '—'}
                          </div>
                          {(v.client_company || v.contact_person) && (
                            <div className="text-[11px] text-neutral-500">
                              {[v.client_company, v.contact_person, v.contact_phone].filter(Boolean).join(' · ')}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex flex-col gap-1 items-start">
                            <span className="font-medium text-neutral-700">{v.visit_type}</span>
                            <span className={`inline-flex px-1.5 py-0.5 rounded border text-[10px] font-semibold ${visitStatusBadge(v.visit_status)}`}>
                              {v.visit_status}
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-neutral-700">
                          <div>In: {formatDateTime(v.checkin_at)}</div>
                          {v.checkout_at ? (
                            <div className="text-neutral-500">
                              Out: {formatDateTime(v.checkout_at)}
                              {v.duration_minutes != null ? ` (${v.duration_minutes}m)` : ''}
                            </div>
                          ) : null}
                        </td>
                        <td className="py-2.5 px-3 max-w-[200px]">
                          {addr || (lat && lng) ? (
                            <div className="space-y-0.5">
                              {addr && <div className="text-[11px] text-neutral-700 truncate" title={addr}>{addr}</div>}
                              {lat && lng && (
                                <a
                                  href={`https://www.google.com/maps?q=${lat},${lng}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[10.5px] font-medium text-blue-600 hover:underline"
                                >
                                  <MapPin className="h-3 w-3" />
                                  {_t('View Map')}
                                </a>
                              )}
                            </div>
                          ) : (
                            <span className="text-neutral-400">—</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 max-w-[250px]">
                          {v.outcome && (
                            <Badge variant="outline" className="text-[10px] mb-1">
                              {v.outcome}
                            </Badge>
                          )}
                          <div className="text-[11.5px] text-neutral-600 line-clamp-2">{v.summary || '—'}</div>
                          {v.next_followup_date && (
                            <div className="text-[10.5px] text-amber-700 font-medium mt-0.5">
                              Next Follow-up: {v.next_followup_date}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {v.visit_status === 'Checked In' ? (
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => handleOpenCheckout(v)}
                              className="h-7 text-xs gap-1 bg-emerald-600 hover:bg-emerald-700 text-white"
                            >
                              <LogOut className="h-3 w-3" />
                              {_t('Check Out')}
                            </Button>
                          ) : v.lead_id && isManagerOrAdmin ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => navigate(`/feature/leads/leads?lead_id=${v.lead_id}`)}
                              className="h-7 text-xs"
                            >
                              {_t('Open Lead')}
                            </Button>
                          ) : (
                            <span className="text-neutral-400 text-[11px]">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 2: LEAD UPDATES & ACTIVITY STREAM */}
        {activeTab === 'updates' && (
          <div className="divide-y divide-neutral-200/70">
            {activities.length === 0 ? (
              <div className="py-10 text-center text-xs text-neutral-400">
                {_t('No lead updates or call logs matched your filters.')}
              </div>
            ) : (
              activities.map((a) => (
                <div key={a.id} className="p-3.5 hover:bg-neutral-50/50 flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-neutral-900">{a.agent_name}</span>
                      <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${activityTypeBadge(a.activity_type)}`}>
                        {a.activity_type}
                      </span>
                      {a.lead_name && (
                        <span className="text-xs font-medium text-neutral-700">
                          on <strong>{a.lead_name}</strong>
                          {a.lead_status ? ` (${a.lead_status})` : ''}
                        </span>
                      )}
                      {a.outcome && (
                        <Badge variant="outline" className="text-[10px]">
                          {a.outcome}
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-neutral-700 leading-relaxed">{a.details}</p>
                    {a.location_address && (
                      <div className="text-[11px] text-neutral-500 flex items-center gap-1">
                        <MapPin className="h-3 w-3 text-blue-500" />
                        <span>{a.location_address}</span>
                      </div>
                    )}
                  </div>
                  <div className="text-[11px] text-neutral-400 font-mono shrink-0">
                    {formatDateTime(a.logged_at)}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* TAB 3: ASSOCIATE SCORECARD */}
        {activeTab === 'scorecard' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-neutral-50/70 border-b border-neutral-200 text-neutral-500 text-[11px] uppercase font-semibold">
                  <th className="py-2.5 px-3.5">{_t('Associate')}</th>
                  <th className="py-2.5 px-3">{_t('Reports To')}</th>
                  <th className="py-2.5 px-3 text-center">{_t('Visits')}</th>
                  <th className="py-2.5 px-3 text-center">{_t('Calls')}</th>
                  <th className="py-2.5 px-3 text-center">{_t('Meetings')}</th>
                  <th className="py-2.5 px-3 text-center">{_t('Notes / Updates')}</th>
                  <th className="py-2.5 px-3 text-center">{_t('Leads Touched')}</th>
                  <th className="py-2.5 px-3">{_t('Last Location & Time')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200/70">
                {teamMembers.length === 0 ? (
                  <tr>
                    <td colSpan="8" className="py-10 text-center text-neutral-400">
                      {_t('No associates found in this reporting scope.')}
                    </td>
                  </tr>
                ) : (
                  teamMembers.map((m) => (
                    <tr
                      key={m.user_id}
                      onClick={() => {
                        setSelectedAssociateId(m.user_id);
                        setActiveTab('visits');
                      }}
                      className="hover:bg-neutral-50/80 cursor-pointer"
                    >
                      <td className="py-2.5 px-3.5">
                        <div className="font-semibold text-neutral-900">
                          {m.full_name}
                          {m.is_self ? ' (You)' : ''}
                        </div>
                        <div className="text-[10.5px] text-neutral-400">{m.role}</div>
                      </td>
                      <td className="py-2.5 px-3 text-neutral-600">{m.reports_to_name || '—'}</td>
                      <td className="py-2.5 px-3 text-center font-mono font-bold text-blue-700">{m.visits_total}</td>
                      <td className="py-2.5 px-3 text-center font-mono">{m.calls_count}</td>
                      <td className="py-2.5 px-3 text-center font-mono">{m.meetings_count}</td>
                      <td className="py-2.5 px-3 text-center font-mono">{m.updates_count}</td>
                      <td className="py-2.5 px-3 text-center font-mono font-semibold">{m.leads_touched}</td>
                      <td className="py-2.5 px-3">
                        <div className="text-[11px] text-neutral-700 truncate max-w-[210px]">
                          {m.last_location_address || '—'}
                        </div>
                        <div className="text-[10px] text-neutral-400 font-mono">
                          {formatDateTime(m.last_visit_at || m.last_activity_at || m.last_gps_at)}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* CHECK-IN / LOG VISIT DIALOG */}
      <Dialog open={visitModalOpen} onClose={() => setVisitModalOpen(false)} maxWidth="max-w-lg">
        <DialogHeader>
          <DialogTitle>{_t('Check In / Log Client Visit')}</DialogTitle>
          <DialogDescription>
            {_t('Record a field visit or client update with optional GPS capture and next follow-up reminder.')}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmitVisit} className="space-y-3 text-xs">
          <div>
            <label className="block font-medium text-neutral-700 mb-1">{_t('Linked Lead (Optional)')}</label>
            <Select
              value={visitForm.lead_id}
              onChange={(e) => setVisitForm({ ...visitForm, lead_id: e.target.value })}
            >
              <option value="">{_t('— Walk-in / Cold Visit (No Lead Linked) —')}</option>
              {leads.map((l) => (
                <option key={l.id} value={String(l.id)}>
                  {l.name}{l.company_name ? ` (${l.company_name})` : ''} · {l.status}
                </option>
              ))}
            </Select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-neutral-700 mb-1">
                {_t('Client / Company Name')} {!visitForm.lead_id ? '*' : ''}
              </label>
              <Input
                value={visitForm.client_company}
                onChange={(e) => setVisitForm({ ...visitForm, client_company: e.target.value })}
                placeholder={_t('e.g. Acme Distributors')}
              />
            </div>
            <div>
              <label className="block font-medium text-neutral-700 mb-1">{_t('Contact Person')}</label>
              <Input
                value={visitForm.contact_person}
                onChange={(e) => setVisitForm({ ...visitForm, contact_person: e.target.value })}
                placeholder={_t('Person met')}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-neutral-700 mb-1">{_t('Visit Type')}</label>
              <Select
                value={visitForm.visit_type}
                onChange={(e) => setVisitForm({ ...visitForm, visit_type: e.target.value })}
              >
                {VISIT_TYPES.map((vt) => (
                  <option key={vt} value={vt}>{vt}</option>
                ))}
              </Select>
            </div>
            <div>
              <label className="block font-medium text-neutral-700 mb-1">{_t('Visit Mode')}</label>
              <Select
                value={visitForm.visit_status}
                onChange={(e) => setVisitForm({ ...visitForm, visit_status: e.target.value })}
              >
                <option value="Checked In">{_t('Live Check-In (Will check out later)')}</option>
                <option value="Completed">{_t('Log Completed Visit Now')}</option>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-neutral-700 mb-1">{_t('Outcome (Optional)')}</label>
              <Select
                value={visitForm.outcome}
                onChange={(e) => setVisitForm({ ...visitForm, outcome: e.target.value })}
              >
                <option value="">{_t('Select Outcome...')}</option>
                {OUTCOME_OPTIONS.map((o) => (
                  <option key={o} value={o}>{o}</option>
                ))}
              </Select>
            </div>
            <div>
              <label className="block font-medium text-neutral-700 mb-1">{_t('Next Follow-Up Date')}</label>
              <Input
                type="date"
                value={visitForm.next_followup_date}
                onChange={(e) => setVisitForm({ ...visitForm, next_followup_date: e.target.value })}
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="font-medium text-neutral-700">{_t('Location / Address')}</label>
              <button
                type="button"
                disabled={locatingGps}
                onClick={() =>
                  captureBrowserGps((lat, lng, label) =>
                    setVisitForm((p) => ({
                      ...p,
                      checkin_lat: lat,
                      checkin_lng: lng,
                      checkin_address: p.checkin_address || label,
                    }))
                  )
                }
                className="text-[11px] font-semibold text-blue-600 hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <Navigation className="h-3 w-3" />
                {locatingGps ? _t('Locating...') : _t('Capture GPS')}
              </button>
            </div>
            <Input
              value={visitForm.checkin_address}
              onChange={(e) => setVisitForm({ ...visitForm, checkin_address: e.target.value })}
              placeholder={_t('Address / Area / Landmark')}
            />
          </div>

          <div>
            <label className="block font-medium text-neutral-700 mb-1">{_t('Visit Notes / Discussion Summary')}</label>
            <textarea
              rows={3}
              value={visitForm.summary}
              onChange={(e) => setVisitForm({ ...visitForm, summary: e.target.value })}
              placeholder={_t('Requirements discussed, pricing feedback, action items...')}
              className="w-full rounded-lg border border-neutral-300 p-2 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={() => setVisitModalOpen(false)}>
              {_t('Cancel')}
            </Button>
            <Button type="submit" size="sm" disabled={submittingVisit} className="bg-neutral-900 hover:bg-neutral-800 text-white">
              {submittingVisit
                ? _t('Saving...')
                : visitForm.visit_status === 'Completed'
                  ? _t('Log Completed Visit')
                  : _t('Check In Now')}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* CHECK-OUT DIALOG */}
      <Dialog open={Boolean(checkoutVisit)} onClose={() => setCheckoutVisit(null)} maxWidth="max-w-md">
        <DialogHeader>
          <DialogTitle>{_t('Complete & Check Out Visit')}</DialogTitle>
          <DialogDescription>
            {checkoutVisit?.linked_lead_name || checkoutVisit?.client_company || checkoutVisit?.lead_name}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleConfirmCheckout} className="space-y-3 text-xs">
          <div>
            <label className="block font-medium text-neutral-700 mb-1">{_t('Visit Outcome')}</label>
            <Select
              value={checkoutForm.outcome}
              onChange={(e) => setCheckoutForm({ ...checkoutForm, outcome: e.target.value })}
            >
              {OUTCOME_OPTIONS.map((o) => (
                <option key={o} value={o}>{o}</option>
              ))}
            </Select>
          </div>
          <div>
            <label className="block font-medium text-neutral-700 mb-1">{_t('Next Follow-Up Date (Optional)')}</label>
            <Input
              type="date"
              value={checkoutForm.next_followup_date}
              onChange={(e) => setCheckoutForm({ ...checkoutForm, next_followup_date: e.target.value })}
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="font-medium text-neutral-700">{_t('Check-Out Location')}</label>
              <button
                type="button"
                disabled={locatingGps}
                onClick={() =>
                  captureBrowserGps((lat, lng, label) =>
                    setCheckoutForm((p) => ({
                      ...p,
                      checkout_lat: lat,
                      checkout_lng: lng,
                      checkout_address: p.checkout_address || label,
                    }))
                  )
                }
                className="text-[11px] font-semibold text-blue-600 hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <Navigation className="h-3 w-3" />
                {locatingGps ? _t('Locating...') : _t('Capture GPS')}
              </button>
            </div>
            <Input
              value={checkoutForm.checkout_address}
              onChange={(e) => setCheckoutForm({ ...checkoutForm, checkout_address: e.target.value })}
              placeholder={_t('Optional check-out address')}
            />
          </div>
          <div>
            <label className="block font-medium text-neutral-700 mb-1">{_t('Visit Summary')}</label>
            <textarea
              rows={3}
              value={checkoutForm.summary}
              onChange={(e) => setCheckoutForm({ ...checkoutForm, summary: e.target.value })}
              placeholder={_t('Key takeaways and agreed next steps...')}
              className="w-full rounded-lg border border-neutral-300 p-2 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={() => setCheckoutVisit(null)}>
              {_t('Cancel')}
            </Button>
            <Button type="submit" size="sm" disabled={submittingCheckout} className="bg-emerald-600 hover:bg-emerald-700 text-white">
              {submittingCheckout ? _t('Completing...') : _t('Complete Visit')}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* ASSIGN REPORTING TEAM DIALOG (ADMIN / MANAGER) */}
      <Dialog open={teamModalOpen} onClose={() => setTeamModalOpen(false)} maxWidth="max-w-lg">
        <DialogHeader>
          <DialogTitle>{_t('Assign Sales Reporting Team')}</DialogTitle>
          <DialogDescription>
            {_t('Select a Reporting User / Manager and tick the Sales Associates who report to them so they can track all assigned individuals’ visits & lead updates.')}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSaveTeamAssignment} className="space-y-3 text-xs">
          <div>
            <label className="block font-medium text-neutral-700 mb-1">{_t('Reporting User / Team Lead *')}</label>
            <Select
              value={supervisorToEdit}
              onChange={(e) => handleChangeSupervisorToEdit(e.target.value)}
              required
            >
              <option value="">{_t('Select Supervisor / Manager...')}</option>
              {allUsers.map((u) => (
                <option key={u.user_id} value={String(u.user_id)}>
                  {u.full_name} ({u.role})
                </option>
              ))}
            </Select>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="font-medium text-neutral-700">
                {_t('Assigned Associates Reporting to Them')} ({selectedTeamUserIds.length})
              </label>
            </div>
            <div className="max-h-64 overflow-y-auto border border-neutral-200 rounded-lg divide-y divide-neutral-100">
              {allUsers
                .filter((u) => String(u.user_id) !== String(supervisorToEdit))
                .map((u) => {
                  const checked = selectedTeamUserIds.includes(Number(u.user_id));
                  return (
                    <label
                      key={u.user_id}
                      className="flex items-center justify-between px-3 py-2 hover:bg-neutral-50 cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleAssociateForTeam(Number(u.user_id))}
                          className="h-4 w-4 rounded border-neutral-300"
                        />
                        <div>
                          <div className="font-semibold text-neutral-900">{u.full_name}</div>
                          <div className="text-[10.5px] text-neutral-400">
                            {u.role}
                            {u.reports_to_name && Number(u.reports_to_user_id) !== Number(supervisorToEdit)
                              ? ` · Currently reports to ${u.reports_to_name}`
                              : ''}
                          </div>
                        </div>
                      </div>
                      {checked && <Check className="h-3.5 w-3.5 text-emerald-600" />}
                    </label>
                  );
                })}
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={() => setTeamModalOpen(false)}>
              {_t('Cancel')}
            </Button>
            <Button type="submit" size="sm" disabled={savingTeam} className="bg-neutral-900 hover:bg-neutral-800 text-white">
              {savingTeam ? _t('Saving...') : _t('Save Reporting Team')}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>
    </div>
  );
}
