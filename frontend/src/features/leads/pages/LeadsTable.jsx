import { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { createPortal } from 'react-dom';
import {
  Search, Plus, X, Check, Edit2, Trash2, UserPlus,
  MessageSquare, Clock, PlusCircle, Mail, Phone, Tag,
  Upload, Download, CheckSquare, Square, Flame, Zap, Snowflake,
  Sparkles, FileText, RotateCcw, GitMerge, Sliders, Paperclip,
  ArrowRightLeft, Building2, CheckCircle2, Globe, ShieldAlert,
  ShieldCheck, ShieldX, Bot, MoreVertical, Wrench, ChevronDown,
  LayoutGrid, Table2, Calendar, MapPin, Activity, RefreshCw
} from 'lucide-react';
import { useCRM } from '../context/CRMContext';
import LeadFormResolver from '../components/LeadFormResolver';
import LeadImportModal from '../components/LeadImportModal';
import AIInsightsModal from '../components/AIInsightsModal';
import ProposalBuilderModal from '../components/ProposalBuilderModal';
import BulkEmailModal from '../components/BulkEmailModal';
import LeadAttachments from '../components/LeadAttachments';
import LeadConvertModal from '../components/LeadConvertModal';
import UnifiedLeadTimeline from '../components/UnifiedLeadTimeline';
import AdvancedFilterBuilder, { DEFAULT_FILTER_STATE, matchesAdvancedFilters } from '../components/AdvancedFilterBuilder';
import { apiBaseUrl, crmFetch } from '../../../utils/env.js';
import { filterCrmRepUsers } from '../../../utils/roles.js';
import { cn } from '../../../utils/cn';
import {
  Card,
  Button,
  Select,
  Badge,
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogFooter
} from '../../../components/ui';
import { useI18n } from '../../../i18n/I18nContext';

const formatRemarks = (remarks) => {
  if (!remarks) return '';
  const trimmed = remarks.trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const json = JSON.parse(trimmed);
      const parts = [];
      if (json.industry_sector) parts.push(json.industry_sector);
      if (json.company_size) parts.push(`Size: ${json.company_size}`);
      if (json.text_remarks) parts.push(json.text_remarks);
      return parts.join(' | ');
    } catch {
      return remarks;
    }
  }
  return remarks;
};

const formatDateParts = (dateInput) => {
  if (!dateInput) return { date: '—', time: '' };
  const norm = typeof dateInput === 'string' && !dateInput.includes('T')
    ? dateInput.replace(' ', 'T')
    : dateInput;
  const d = new Date(norm);
  if (Number.isNaN(d.getTime())) return { date: String(dateInput), time: '' };
  return {
    date: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
    time: d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  };
};

const getInitials = (name = '') => {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'UN';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

const STAGE_CAPSULES = [
  { key: 'All', label: 'All Leads' },
  { key: 'New', label: 'New' },
  { key: 'Contacted', label: 'Contacted' },
  { key: 'Qualified', label: 'Qualified' },
  { key: 'Closed', label: 'Converted' },
  { key: 'Lost', label: 'Lost' },
];

const LeadsTable = () => {
  const { t: _t } = useI18n();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { toast, confirm, currencySymbol, user: currentUser } = useCRM();
  const activeAgent = currentUser ? `${currentUser.first_name || ''} ${currentUser.last_name || ''}`.trim() : 'Agent';

  const [leads, setLeads] = useState([]);
  const [loadingLeads, setLoadingLeads] = useState(true);
  const autoOpenedLeadRef = useRef(null);
  const [agentsList, setAgentsList] = useState(['Unassigned']);
  const [advancedFilters, setAdvancedFilters] = useState(DEFAULT_FILTER_STATE);
  const [availableTags, setAvailableTags] = useState([]);
  const [viewLayout, setViewLayout] = useState('table'); // 'table' | 'cards'

  // Menus (Tools dropdown + per-row overflow menu positioned via portal)
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const [rowMenuState, setRowMenuState] = useState(null); // { lead, top, right }
  const toolsRef = useRef(null);

  // Bulk Selection & Operations State
  const [selectedLeadIds, setSelectedLeadIds] = useState([]);
  const [bulkAgent, setBulkAgent] = useState('');
  const [bulkStatus, setBulkStatus] = useState('Contacted');
  const [isBulkProcessing, setIsBulkProcessing] = useState(false);

  // Modals visibility
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isBulkEmailModalOpen, setIsBulkEmailModalOpen] = useState(false);
  const [isDelegateModalOpen, setIsDelegateModalOpen] = useState(false);
  const [aiInsightsLead, setAiInsightsLead] = useState(null);
  const [proposalLead, setProposalLead] = useState(null);
  const [editingLeadId, setEditingLeadId] = useState(null);
  const [convertModalLead, setConvertModalLead] = useState(null);

  const [savingLead, setSavingLead] = useState(false);
  const [selectedLead, setSelectedLead] = useState(null);
  const [delegationAgent, setDelegationAgent] = useState('Unassigned');
  const [delegationStatus, setDelegationStatus] = useState('Pending');

  // Lead 360° Timeline & Attachments Drawer/Modal
  const [selectedLogLead, setSelectedLogLead] = useState(null);
  const [drawerTab, setDrawerTab] = useState('timeline');
  const [isLogModalOpen, setIsLogModalOpen] = useState(false);
  const [logModalLead, setLogModalLead] = useState(null);
  const [logForm, setLogForm] = useState({ type: 'Note', details: '' });
  const [savingLog, setSavingLog] = useState(false);
  const [sendLogEmail, setSendLogEmail] = useState(false);

  useEffect(() => {
    crmFetch(`${apiBaseUrl}/tags`)
      .then(res => res.json())
      .then(data => {
        if (data.success && Array.isArray(data.data)) setAvailableTags(data.data);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const closeMenus = (e) => {
      if (toolsRef.current && !toolsRef.current.contains(e.target)) {
        setToolsMenuOpen(false);
      }
      setRowMenuState(null);
    };
    window.addEventListener('click', closeMenus);
    window.addEventListener('scroll', () => setRowMenuState(null), true);
    return () => {
      window.removeEventListener('click', closeMenus);
      window.removeEventListener('scroll', () => setRowMenuState(null), true);
    };
  }, []);

  const fetchLeads = () => {
    setLoadingLeads(true);
    crmFetch(`${apiBaseUrl}/leads`)
      .then(res => res.json())
      .then(data => {
        if (data.success && Array.isArray(data.data)) {
          setLeads(data.data);
        }
      })
      .catch(err => console.warn('Error fetching leads:', err))
      .finally(() => setLoadingLeads(false));
  };

  const fetchAgents = () => {
    crmFetch(`${apiBaseUrl}/users`)
      .then(res => res.json())
      .then(data => {
        if (data.success && data.data) {
          const names = filterCrmRepUsers(data.data)
            .map(u => `${u.first_name || ''} ${u.last_name || ''}`.trim())
            .filter(Boolean);
          setAgentsList(['Unassigned', ...new Set(names)]);
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    fetchLeads();
    fetchAgents();
  }, []);

  useEffect(() => {
    const targetLeadId = searchParams.get('lead_id');
    if (!targetLeadId || leads.length === 0) return;
    if (autoOpenedLeadRef.current === targetLeadId) return;
    const match = leads.find(l => String(l.id) === String(targetLeadId));
    if (match) {
      autoOpenedLeadRef.current = targetLeadId;
      setSelectedLogLead(match);
      setDrawerTab('timeline');
    }
  }, [searchParams, leads]);

  const getLeadAgeDays = (dateStr) => {
    if (!dateStr) return 0;
    const normalized = typeof dateStr === 'string' && !dateStr.includes('T') ? dateStr.replace(' ', 'T') : dateStr;
    const d = new Date(normalized);
    if (Number.isNaN(d.getTime())) return 0;
    return Math.max(0, Math.floor((Date.now() - d.getTime()) / (1000 * 60 * 60 * 24)));
  };

  const isLeadStale = (lead) => {
    if (!lead) return false;
    if (['Closed', 'Won', 'Lost'].includes(lead.status)) return false;
    const days = lead.days_since_last_activity !== undefined && lead.days_since_last_activity !== null
      ? parseInt(lead.days_since_last_activity, 10)
      : getLeadAgeDays(lead.last_activity_at || lead.updated_at || lead.created_at);
    return days >= 7;
  };

  const openCreateModal = () => {
    setEditingLeadId(null);
    setIsCreateModalOpen(true);
  };

  const openEditModal = (lead) => {
    setEditingLeadId(lead.id);
    setIsCreateModalOpen(true);
  };

  const openDelegateModal = (lead) => {
    setSelectedLead(lead);
    setDelegationAgent(lead.agent || 'Unassigned');
    setDelegationStatus(lead.delegation_status || 'Pending');
    setIsDelegateModalOpen(true);
  };

  const openLeadLog = (lead, defaultTab = 'timeline') => {
    setSelectedLogLead(lead);
    setDrawerTab(defaultTab);
  };

  const openLogModal = (lead) => {
    setLogModalLead(lead);
    setLogForm({ type: 'Note', details: '' });
    setSendLogEmail(false);
    setIsLogModalOpen(true);
  };

  const openRowMenu = (e, lead) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const menuHeight = 310;
    const spaceBelow = window.innerHeight - rect.bottom;
    const top = spaceBelow >= menuHeight ? rect.bottom + 6 : Math.max(12, rect.top - menuHeight - 6);
    const right = Math.max(12, window.innerWidth - rect.right);
    setRowMenuState({ lead, top, right });
  };

  const handleRecycleLead = async (leadId) => {
    const ok = await confirm('Recycle this lead back to the active nurture pool? Its status will be reset to New.', 'Recycle Lead');
    if (!ok) return;
    try {
      const res = await crmFetch(`${apiBaseUrl}/leads?action=recycle_lead`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lead_id: leadId })
      });
      const data = await res.json();
      if (data.success) {
        toast.success(data.message || 'Lead recycled successfully');
        fetchLeads();
      } else {
        toast.error(data.error || 'Failed to recycle lead');
      }
    } catch {
      toast.error(_t("Network error recycling lead"));
    }
  };

  const handleLogModalSubmit = (e) => {
    e.preventDefault();
    if (!logForm.details.trim()) {
      toast.warning(_t("Please enter activity details."));
      return;
    }

    setSavingLog(true);
    crmFetch(`${apiBaseUrl}/lead-activities`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lead_id: logModalLead.id,
        activity_type: logForm.type,
        details: logForm.details.trim()
      })
    })
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          toast.success(_t("Activity logged successfully."));
          if (sendLogEmail && logModalLead?.email) {
            crmFetch(`${apiBaseUrl}/send-lead-email`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                lead_id: logModalLead.id,
                template_key: 'lead_activity_update',
                activity_type: logForm.type,
                details: logForm.details.trim(),
                agent_name: activeAgent,
                currency_symbol: currencySymbol
              })
            }).catch(() => {});
          }
          setIsLogModalOpen(false);
          fetchLeads();
        } else {
          toast.error(data.error || 'Failed to log activity.');
        }
      })
      .catch(() => toast.error(_t("Network error logging activity.")))
      .finally(() => setSavingLog(false));
  };

  const handleLeadSubmitDirect = (formData) => {
    setSavingLead(true);
    const method = editingLeadId !== null ? 'PUT' : 'POST';
    const payload = editingLeadId !== null ? { ...formData, id: editingLeadId } : formData;

    crmFetch(`${apiBaseUrl}/leads`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          toast.success(editingLeadId !== null ? 'Lead updated successfully!' : 'Lead created successfully!');
          setIsCreateModalOpen(false);
          fetchLeads();
        } else {
          toast.error(data.error || 'Failed to save lead.');
        }
      })
      .catch(() => toast.error(_t("Network error while saving lead.")))
      .finally(() => setSavingLead(false));
  };

  const handleDelegateSubmit = (e) => {
    e.preventDefault();
    if (!selectedLead) return;

    crmFetch(`${apiBaseUrl}/leads`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: selectedLead.id,
        agent: delegationAgent,
        delegation_status: delegationStatus
      })
    })
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          toast.success(`Lead delegated to ${delegationAgent}!`);
          setIsDelegateModalOpen(false);
          fetchLeads();
        } else {
          toast.error(data.error || 'Failed to delegate lead.');
        }
      })
      .catch(() => toast.error(_t("Network error during delegation.")));
  };

  const handleDeleteLead = async (leadId, leadName) => {
    const confirmed = await confirm(`Are you sure you want to delete lead "${leadName}"?`, 'Delete Lead');
    if (!confirmed) return;

    crmFetch(`${apiBaseUrl}/leads?id=${leadId}`, { method: 'DELETE' })
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          toast.success(_t("Lead deleted successfully."));
          fetchLeads();
          if (selectedLogLead && selectedLogLead.id === leadId) setSelectedLogLead(null);
        } else {
          toast.error(data.error || 'Failed to delete lead.');
        }
      })
      .catch(() => toast.error(_t("Network error deleting lead.")));
  };

  // Bulk handlers
  const toggleSelectLead = (id) => {
    setSelectedLeadIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  };

  const toggleSelectAll = (visibleLeads) => {
    const visibleIds = visibleLeads.map(l => l.id);
    const allSelected = visibleIds.length > 0 && visibleIds.every(id => selectedLeadIds.includes(id));
    if (allSelected) {
      setSelectedLeadIds(prev => prev.filter(id => !visibleIds.includes(id)));
    } else {
      setSelectedLeadIds(prev => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const handleBulkAssign = async () => {
    if (!bulkAgent || selectedLeadIds.length === 0) {
      toast.warning(_t("Please select an agent for assignment."));
      return;
    }
    const ok = await confirm(`Assign ${selectedLeadIds.length} selected leads to ${bulkAgent}?`, 'Confirm Bulk Assignment');
    if (!ok) return;

    setIsBulkProcessing(true);
    try {
      const res = await crmFetch(`${apiBaseUrl}/leads?action=bulk_assign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lead_ids: selectedLeadIds, agent: bulkAgent })
      });
      const data = await res.json();
      if (data.success) {
        toast.success(`Assigned ${data.affected || selectedLeadIds.length} leads to ${bulkAgent}!`);
        setSelectedLeadIds([]);
        fetchLeads();
      } else {
        toast.error(data.error || 'Bulk assignment failed.');
      }
    } catch {
      toast.error(_t("Network error during bulk assign."));
    } finally {
      setIsBulkProcessing(false);
    }
  };

  const handleBulkStatus = async () => {
    if (!bulkStatus || selectedLeadIds.length === 0) return;
    const ok = await confirm(`Update ${selectedLeadIds.length} selected leads to stage "${bulkStatus}"?`, 'Confirm Bulk Status Change');
    if (!ok) return;

    setIsBulkProcessing(true);
    try {
      const res = await crmFetch(`${apiBaseUrl}/leads?action=bulk_status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lead_ids: selectedLeadIds, status: bulkStatus })
      });
      const data = await res.json();
      if (data.success) {
        toast.success(`Updated ${data.affected || selectedLeadIds.length} leads to ${bulkStatus}!`);
        setSelectedLeadIds([]);
        fetchLeads();
      } else {
        toast.error(data.error || 'Bulk status change failed.');
      }
    } catch {
      toast.error(_t("Network error during bulk status update."));
    } finally {
      setIsBulkProcessing(false);
    }
  };

  const handleBulkDelete = async () => {
    if (selectedLeadIds.length === 0) return;
    const ok = await confirm(`Delete ${selectedLeadIds.length} selected leads?`, 'Bulk Delete Leads');
    if (!ok) return;

    setIsBulkProcessing(true);
    try {
      const res = await crmFetch(`${apiBaseUrl}/leads?action=bulk_delete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lead_ids: selectedLeadIds })
      });
      const data = await res.json();
      if (data.success) {
        toast.success(`Deleted ${data.affected || selectedLeadIds.length} leads.`);
        setSelectedLeadIds([]);
        fetchLeads();
      } else {
        toast.error(data.error || 'Bulk deletion failed.');
      }
    } catch {
      toast.error(_t("Network error during bulk delete."));
    } finally {
      setIsBulkProcessing(false);
    }
  };

  const exportCsvRows = (rowsToExport, filenamePrefix = 'leads_export') => {
    if (!rowsToExport.length) {
      toast.warning(_t("No leads available to export."));
      return;
    }
    const headers = [
      'ID', 'Name', 'Account/Company', 'Email', 'Contact Number', 'Source', 'Territory',
      'Status', 'Deal Value', 'Collected', 'Agent', 'Delegation', 'Score', 'Tags',
      'Activities', 'Visits', 'Next Follow-Up', 'Created At', 'Latest Update', 'Remarks'
    ];
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = rowsToExport.map(l => [
      l.id,
      esc(l.name),
      esc(l.account_name || l.company_name || ''),
      esc(l.email || ''),
      esc(l.contact_number || ''),
      esc(l.source || ''),
      esc(l.territory || ''),
      esc(l.status || ''),
      l.value || 0,
      l.received_payment || 0,
      esc(l.agent || ''),
      esc(l.delegation_status || ''),
      l.lead_score ?? 50,
      esc(l.tags || ''),
      l.activities_count ?? 0,
      l.visits_count ?? 0,
      esc(l.next_followup_date || ''),
      esc(l.created_at || ''),
      esc(l.last_activity_at || l.updated_at || ''),
      esc(formatRemarks(l.remarks))
    ].join(','));

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...lines].join('\n');
    const link = document.createElement('a');
    link.setAttribute('href', encodeURI(csvContent));
    link.setAttribute('download', `${filenamePrefix}_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success(`Exported ${rowsToExport.length} leads to CSV.`);
  };

  const renderScoreBadge = (score) => {
    const s = parseInt(score !== undefined && score !== null ? score : 50, 10);
    let tierColor = 'text-rose-700 bg-rose-50 border-rose-200';
    let barColor = 'bg-rose-500';
    let Icon = Flame;
    let label = 'Hot';

    if (s < 40) {
      tierColor = 'text-sky-700 bg-sky-50 border-sky-200';
      barColor = 'bg-sky-500';
      Icon = Snowflake;
      label = 'Cold';
    } else if (s < 70) {
      tierColor = 'text-amber-700 bg-amber-50 border-amber-200';
      barColor = 'bg-amber-500';
      Icon = Zap;
      label = 'Warm';
    }

    return (
      <div className="flex flex-col gap-1 min-w-[70px]">
        <span className={cn("inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold border w-fit", tierColor)} title={`Score: ${s}/100 (${label})`}>
          <Icon className="h-2.5 w-2.5 shrink-0" />
          <span>{s} {label}</span>
        </span>
        <div className="w-16 h-1 rounded-full bg-neutral-200 overflow-hidden">
          <div className={cn("h-full transition-all duration-300", barColor)} style={{ width: `${s}%` }} />
        </div>
      </div>
    );
  };

  const renderStatusBadge = (status) => {
    switch (status) {
      case 'New':
        return <Badge variant="secondary" className="bg-sky-50 text-sky-700 border border-sky-200/80 font-medium whitespace-nowrap">{_t("New")}</Badge>;
      case 'Contacted':
        return <Badge variant="secondary" className="bg-amber-50 text-amber-700 border border-amber-200/80 font-medium whitespace-nowrap">{_t("Contacted")}</Badge>;
      case 'Qualified':
        return <Badge variant="secondary" className="bg-emerald-50 text-emerald-700 border border-emerald-200/80 font-medium whitespace-nowrap">{_t("Qualified")}</Badge>;
      case 'Closed':
      case 'Won':
        return (
          <Badge variant="secondary" className="bg-emerald-100/70 text-emerald-800 border border-emerald-300/80 font-medium inline-flex items-center gap-1 whitespace-nowrap">
            <Check className="h-3 w-3" /> {_t("Converted")}
          </Badge>
        );
      case 'Lost':
        return <Badge variant="destructive" className="bg-red-50 text-red-700 border border-red-200/80 font-medium whitespace-nowrap">{_t("Lost")}</Badge>;
      default:
        return <Badge variant="outline" className="whitespace-nowrap">{status}</Badge>;
    }
  };

  const renderDelegationBadge = (status) => {
    switch (status) {
      case 'Accepted':
        return <span className="inline-flex px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">{_t("Accepted")}</span>;
      case 'Pending':
        return <span className="inline-flex px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">{_t("Pending")}</span>;
      case 'Rejected':
        return <span className="inline-flex px-1.5 py-0.5 rounded text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">{_t("Rejected")}</span>;
      default:
        return null;
    }
  };

  const renderAgingPill = (lead) => {
    if (['Closed', 'Won', 'Lost'].includes(lead.status)) {
      return (
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-neutral-100 text-neutral-600 border border-neutral-200">
          <CheckCircle2 className="h-2.5 w-2.5 text-neutral-400" />
          {_t("Settled")}
        </span>
      );
    }
    const days = lead.days_since_last_activity !== undefined && lead.days_since_last_activity !== null
      ? parseInt(lead.days_since_last_activity, 10)
      : getLeadAgeDays(lead.last_activity_at || lead.updated_at || lead.created_at);

    if (days === 0) {
      return (
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          {_t("Updated Today")}
        </span>
      );
    }
    if (days < 3) {
      return (
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          {days}{_t("d ago")}
        </span>
      );
    }
    if (days <= 7) {
      return (
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
          {days}{_t("d idle")}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
        <span className="h-1.5 w-1.5 rounded-full bg-rose-600 animate-pulse" />
        {_t("Stale")} {days}d
      </span>
    );
  };

  const filteredLeads = useMemo(() => {
    return leads.filter(lead => {
      if (advancedFilters.status === 'Closed' && (lead.status === 'Closed' || lead.status === 'Won')) {
        return matchesAdvancedFilters({ ...lead, status: 'Closed' }, advancedFilters);
      }
      return matchesAdvancedFilters(lead, advancedFilters);
    });
  }, [leads, advancedFilters]);

  const stageCounts = useMemo(() => {
    const map = { All: leads.length, New: 0, Contacted: 0, Qualified: 0, Closed: 0, Lost: 0 };
    leads.forEach((l) => {
      const st = l.status === 'Won' ? 'Closed' : (l.status || 'New');
      if (map[st] !== undefined) map[st] += 1;
    });
    return map;
  }, [leads]);

  const kpis = useMemo(() => {
    let totalValue = 0;
    let hotCount = 0;
    let activeTodayCount = 0;
    let staleCount = 0;
    filteredLeads.forEach((l) => {
      totalValue += parseFloat(l.value || 0) || 0;
      if (parseInt(l.lead_score ?? 50, 10) >= 70) hotCount++;
      const days = l.days_since_last_activity !== undefined && l.days_since_last_activity !== null
        ? parseInt(l.days_since_last_activity, 10)
        : getLeadAgeDays(l.last_activity_at || l.updated_at || l.created_at);
      if (days === 0) activeTodayCount++;
      if (isLeadStale(l)) staleCount++;
    });
    return { totalValue, hotCount, activeTodayCount, staleCount };
  }, [filteredLeads]);

  return (
    <div className="space-y-4 pb-10">
      {/* Clean Page Header (3 focused controls: Tools Menu, Import, + Add Lead) */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-neutral-900">
              {_t("Leads Management")}
            </h1>
            <span className="px-2.5 py-0.5 text-xs font-semibold rounded-full bg-neutral-100 text-neutral-700 border border-neutral-200">
              {filteredLeads.length} {_t("of")} {leads.length}
            </span>
          </div>
          <p className="text-xs text-neutral-500 mt-0.5">
            {_t("Creation & latest update timestamps, activity cadence, deal values, and pipeline actions")}
          </p>
        </div>

        <div className="flex items-center flex-wrap gap-2">
          {/* Table / Card Switcher */}
          <div className="inline-flex items-center rounded-lg border border-neutral-200 bg-white p-0.5 shadow-2xs">
            <button
              type="button"
              onClick={() => setViewLayout('table')}
              className={cn(
                "px-2 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1 cursor-pointer transition-colors",
                viewLayout === 'table' ? "bg-neutral-900 text-white" : "text-neutral-500 hover:text-neutral-900"
              )}
              title={_t("Table View")}
            >
              <Table2 className="h-3.5 w-3.5" />
              <span className="hidden md:inline">{_t("Table")}</span>
            </button>
            <button
              type="button"
              onClick={() => setViewLayout('cards')}
              className={cn(
                "px-2 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1 cursor-pointer transition-colors",
                viewLayout === 'cards' ? "bg-neutral-900 text-white" : "text-neutral-500 hover:text-neutral-900"
              )}
              title={_t("Card View")}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span className="hidden md:inline">{_t("Cards")}</span>
            </button>
          </div>

          {/* Mobile-style Single Tools Dropdown */}
          <div className="relative" ref={toolsRef}>
            <Button
              type="button"
              variant="outline"
              onClick={(e) => {
                e.stopPropagation();
                setToolsMenuOpen(v => !v);
              }}
              className="gap-1.5 h-9 text-xs bg-white hover:bg-neutral-50 shadow-2xs whitespace-nowrap"
            >
              <Wrench className="h-3.5 w-3.5 text-neutral-600" />
              <span>{_t("Tools")}</span>
              <ChevronDown className="h-3.5 w-3.5 text-neutral-400" />
            </Button>

            {toolsMenuOpen && (
              <div className="absolute right-0 mt-1.5 w-56 rounded-xl border border-neutral-200 bg-white shadow-xl py-1.5 z-50 text-xs">
                <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-neutral-400">
                  {_t("CRM Configuration & Tools")}
                </div>
                <button
                  type="button"
                  onClick={() => { setToolsMenuOpen(false); navigate('/feature/leads/workflows'); }}
                  className="w-full px-3 py-2 text-left hover:bg-neutral-50 flex items-center gap-2.5 text-neutral-700 cursor-pointer"
                >
                  <Zap className="h-3.5 w-3.5 text-amber-500" />
                  <span>{_t("Workflows & Rules")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => { setToolsMenuOpen(false); navigate('/feature/leads/auto-delegation'); }}
                  className="w-full px-3 py-2 text-left hover:bg-neutral-50 flex items-center gap-2.5 text-neutral-700 cursor-pointer"
                >
                  <Bot className="h-3.5 w-3.5 text-blue-600" />
                  <span>{_t("Auto-Delegation")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => { setToolsMenuOpen(false); navigate('/feature/leads/deduplicate'); }}
                  className="w-full px-3 py-2 text-left hover:bg-neutral-50 flex items-center gap-2.5 text-neutral-700 cursor-pointer"
                >
                  <GitMerge className="h-3.5 w-3.5 text-purple-600" />
                  <span>{_t("Deduplicate Leads")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => { setToolsMenuOpen(false); navigate('/feature/leads/custom-fields'); }}
                  className="w-full px-3 py-2 text-left hover:bg-neutral-50 flex items-center gap-2.5 text-neutral-700 cursor-pointer"
                >
                  <Sliders className="h-3.5 w-3.5 text-sky-600" />
                  <span>{_t("Custom Fields")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => { setToolsMenuOpen(false); navigate('/feature/leads/tags'); }}
                  className="w-full px-3 py-2 text-left hover:bg-neutral-50 flex items-center gap-2.5 text-neutral-700 cursor-pointer"
                >
                  <Tag className="h-3.5 w-3.5 text-indigo-600" />
                  <span>{_t("Tags & Labels")}</span>
                </button>
                <div className="my-1 border-t border-neutral-100" />
                <button
                  type="button"
                  onClick={() => { setToolsMenuOpen(false); exportCsvRows(filteredLeads, 'visible_leads'); }}
                  className="w-full px-3 py-2 text-left hover:bg-neutral-50 flex items-center gap-2.5 text-emerald-700 font-medium cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5 text-emerald-600" />
                  <span>{_t("Export Visible CSV")}</span>
                </button>
              </div>
            )}
          </div>

          <Button
            variant="outline"
            onClick={() => setIsImportModalOpen(true)}
            className="gap-1.5 h-9 text-xs bg-white hover:bg-neutral-50 shadow-2xs whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{_t("Import")}</span>
          </Button>

          <Button
            onClick={openCreateModal}
            className="gap-1.5 h-9 shadow-xs whitespace-nowrap text-xs bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>{_t("Add Lead")}</span>
          </Button>
        </div>
      </div>

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="p-3.5 border border-neutral-200/80 bg-white shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">{_t("Filtered Leads")}</div>
          <div className="text-xl font-bold text-neutral-900 mt-0.5">{filteredLeads.length}</div>
          <div className="text-[11px] text-neutral-500 mt-0.5 font-medium">
            {currencySymbol}{kpis.totalValue.toLocaleString(undefined, { maximumFractionDigits: 0 })} {_t("total value")}
          </div>
        </Card>

        <Card
          onClick={() => setAdvancedFilters(p => ({ ...p, lead_score_filter: p.lead_score_filter === 'Hot' ? 'All' : 'Hot' }))}
          className={cn(
            "p-3.5 border bg-white shadow-2xs cursor-pointer transition-all",
            advancedFilters.lead_score_filter === 'Hot' ? "border-rose-400 ring-1 ring-rose-300" : "border-neutral-200/80 hover:border-neutral-300"
          )}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 flex items-center justify-between">
            <span>{_t("Hot Leads (≥70)")}</span>
            <Flame className="h-3.5 w-3.5 text-rose-500" />
          </div>
          <div className="text-xl font-bold text-rose-600 mt-0.5">{kpis.hotCount}</div>
          <div className="text-[11px] text-neutral-500 mt-0.5">{_t("Click to quick-filter")}</div>
        </Card>

        <Card className="p-3.5 border border-neutral-200/80 bg-white shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 flex items-center justify-between">
            <span>{_t("Touched Today")}</span>
            <Activity className="h-3.5 w-3.5 text-emerald-500" />
          </div>
          <div className="text-xl font-bold text-emerald-600 mt-0.5">{kpis.activeTodayCount}</div>
          <div className="text-[11px] text-neutral-500 mt-0.5">{_t("Updated in last 24h")}</div>
        </Card>

        <Card
          onClick={() => setAdvancedFilters(p => ({ ...p, stale_only: !p.stale_only }))}
          className={cn(
            "p-3.5 border bg-white shadow-2xs cursor-pointer transition-all",
            advancedFilters.stale_only ? "border-amber-400 ring-1 ring-amber-300" : "border-neutral-200/80 hover:border-neutral-300"
          )}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 flex items-center justify-between">
            <span>{_t("Stale (>7d Idle)")}</span>
            <Clock className="h-3.5 w-3.5 text-amber-500" />
          </div>
          <div className="text-xl font-bold text-amber-600 mt-0.5">{kpis.staleCount}</div>
          <div className="text-[11px] text-neutral-500 mt-0.5">{_t("Click to focus follow-ups")}</div>
        </Card>
      </div>

      {/* Stage Capsule Pills (matching Mobile Directory) */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {STAGE_CAPSULES.map((st) => {
          const active = advancedFilters.status === st.key;
          return (
            <button
              key={st.key}
              type="button"
              onClick={() => setAdvancedFilters(prev => ({ ...prev, status: st.key }))}
              className={cn(
                "shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border transition-all cursor-pointer flex items-center gap-1.5",
                active
                  ? "bg-neutral-900 text-white border-neutral-900 shadow-2xs"
                  : "bg-white text-neutral-600 border-neutral-200 hover:bg-neutral-50 hover:text-neutral-900"
              )}
            >
              <span>{_t(st.label)}</span>
              <span className={cn(
                "text-[10px] px-1.5 py-0.2 rounded-full font-mono",
                active ? "bg-neutral-700 text-neutral-100" : "bg-neutral-100 text-neutral-600"
              )}>
                {stageCounts[st.key] ?? 0}
              </span>
            </button>
          );
        })}
      </div>

      {/* Advanced Filter Builder & Saved Presets Toolbar */}
      <Card className="p-4 bg-white border border-neutral-200/80 shadow-xs rounded-xl">
        <AdvancedFilterBuilder
          filters={advancedFilters}
          onChange={setAdvancedFilters}
          onReset={() => setAdvancedFilters(DEFAULT_FILTER_STATE)}
          availableTags={availableTags}
          availableAgents={agentsList}
          currencySymbol={currencySymbol}
        />
      </Card>

      {/* Bulk Operations Action Bar */}
      {selectedLeadIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-neutral-900 text-white rounded-xl shadow-lg border border-neutral-800 animate-in fade-in slide-in-from-top-2 duration-150">
          <div className="flex items-center gap-3">
            <span className="px-2.5 py-1 text-xs font-bold rounded-md bg-white/20 text-white">
              {selectedLeadIds.length} {selectedLeadIds.length === 1 ? _t("lead") : _t("leads")} {_t("selected")}
            </span>
            <button
              onClick={() => setSelectedLeadIds([])}
              className="text-xs text-neutral-400 hover:text-white underline cursor-pointer"
            >
              {_t("Clear selection")}
            </button>
          </div>

          <div className="flex items-center flex-wrap gap-2 text-xs">
            <div className="flex items-center gap-1.5 bg-neutral-800/80 px-2 py-1 rounded-lg border border-neutral-700">
              <span className="text-neutral-400">{_t("Assign:")}</span>
              <select
                value={bulkAgent}
                onChange={(e) => setBulkAgent(e.target.value)}
                className="bg-neutral-900 text-white border-0 text-xs rounded px-1.5 py-0.5 focus:ring-1 focus:ring-white"
              >
                <option value="">{_t("Select agent...")}</option>
                {agentsList.map(a => <option key={a} value={a}>{a}</option>)}
              </select>
              <Button
                size="sm"
                variant="outline"
                onClick={handleBulkAssign}
                disabled={!bulkAgent || isBulkProcessing}
                className="h-6 px-2 text-[11px] bg-white text-neutral-900 hover:bg-neutral-100 border-0"
              >
                {_t("Apply")}
              </Button>
            </div>

            <div className="flex items-center gap-1.5 bg-neutral-800/80 px-2 py-1 rounded-lg border border-neutral-700">
              <span className="text-neutral-400">{_t("Status:")}</span>
              <select
                value={bulkStatus}
                onChange={(e) => setBulkStatus(e.target.value)}
                className="bg-neutral-900 text-white border-0 text-xs rounded px-1.5 py-0.5 focus:ring-1 focus:ring-white"
              >
                <option value="New">{_t("New")}</option>
                <option value="Contacted">{_t("Contacted")}</option>
                <option value="Qualified">{_t("Qualified")}</option>
                <option value="Closed">{_t("Closed")}</option>
                <option value="Lost">{_t("Lost")}</option>
              </select>
              <Button
                size="sm"
                variant="outline"
                onClick={handleBulkStatus}
                disabled={isBulkProcessing}
                className="h-6 px-2 text-[11px] bg-white text-neutral-900 hover:bg-neutral-100 border-0"
              >
                {_t("Update")}
              </Button>
            </div>

            <Button
              size="sm"
              variant="outline"
              onClick={() => exportCsvRows(leads.filter(l => selectedLeadIds.includes(l.id)), 'selected_leads')}
              className="h-8 gap-1.5 text-xs bg-neutral-800 text-white border-neutral-700 hover:bg-neutral-700"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{_t("Export")}</span>
            </Button>

            <Button
              size="sm"
              variant="outline"
              onClick={() => setIsBulkEmailModalOpen(true)}
              className="h-8 gap-1.5 text-xs bg-neutral-800 text-white border-neutral-700 hover:bg-neutral-700 cursor-pointer"
            >
              <Mail className="h-3.5 w-3.5 text-sky-400" />
              <span>{_t("Send Email")}</span>
            </Button>

            <Button
              size="sm"
              variant="destructive"
              onClick={handleBulkDelete}
              disabled={isBulkProcessing}
              className="h-8 gap-1.5 text-xs bg-rose-600 hover:bg-rose-700 text-white border-0"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{_t("Delete")}</span>
            </Button>
          </div>
        </div>
      )}

      {/* TABLE VIEW */}
      {viewLayout === 'table' ? (
        <Card className="w-full overflow-hidden border border-neutral-200/80 shadow-xs bg-white rounded-xl">
          <Table>
            <TableHeader>
              <TableRow className="bg-neutral-50/80">
                <TableHead className="w-9 text-center p-2">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-neutral-300 text-neutral-900 focus:ring-0 cursor-pointer"
                    checked={filteredLeads.length > 0 && filteredLeads.every(l => selectedLeadIds.includes(l.id))}
                    onChange={() => toggleSelectAll(filteredLeads)}
                  />
                </TableHead>
                <TableHead className="w-9 text-center">#</TableHead>
                <TableHead className="min-w-[210px]">{_t("Lead & Account")}</TableHead>
                <TableHead className="min-w-[165px]">{_t("Contact & Origin")}</TableHead>
                <TableHead className="min-w-[130px]">{_t("Stage & Score")}</TableHead>
                <TableHead className="min-w-[125px]">{_t("Deal Value")}</TableHead>
                <TableHead className="min-w-[135px]">{_t("Assigned Owner")}</TableHead>
                <TableHead className="min-w-[160px]">{_t("Created & Latest Update")}</TableHead>
                <TableHead className="min-w-[195px]">{_t("Activity & Next Step")}</TableHead>
                <TableHead className="text-right w-[95px]">{_t("Actions")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loadingLeads && leads.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={10} className="h-36 text-center text-neutral-400 text-sm">
                    <RefreshCw className="h-5 w-5 animate-spin mx-auto mb-2" />
                    {_t("Loading leads...")}
                  </TableCell>
                </TableRow>
              ) : filteredLeads.length > 0 ? (
                filteredLeads.map((lead, idx) => {
                  const created = formatDateParts(lead.created_at);
                  const updated = formatDateParts(lead.last_activity_at || lead.updated_at || lead.created_at);
                  const val = parseFloat(lead.value || 0) || 0;
                  const paid = parseFloat(lead.received_payment || 0) || 0;
                  const actCount = Number(lead.activities_count || 0);
                  const visitCount = Number(lead.visits_count || 0);
                  const remarksClean = formatRemarks(lead.remarks);

                  return (
                    <TableRow
                      key={lead.id || idx}
                      className={cn(
                        "transition-colors hover:bg-neutral-50/70",
                        selectedLeadIds.includes(lead.id) && "bg-blue-50/35",
                        selectedLogLead?.id === lead.id && "bg-blue-50/50"
                      )}
                    >
                      <TableCell className="text-center p-2 align-top pt-3">
                        <input
                          type="checkbox"
                          className="h-4 w-4 rounded border-neutral-300 text-neutral-900 focus:ring-0 cursor-pointer"
                          checked={selectedLeadIds.includes(lead.id)}
                          onChange={() => toggleSelectLead(lead.id)}
                        />
                      </TableCell>

                      <TableCell className="font-mono text-xs text-neutral-400 text-center align-top pt-3">
                        {idx + 1}
                      </TableCell>

                      {/* 1. Lead & Account */}
                      <TableCell className="align-top py-2.5">
                        <div className="space-y-1">
                          <button
                            type="button"
                            onClick={() => openLeadLog(lead, 'timeline')}
                            className="font-semibold text-neutral-900 hover:text-blue-600 text-sm text-left transition-colors cursor-pointer"
                          >
                            {lead.name}
                          </button>

                          <div className="flex flex-wrap items-center gap-1">
                            {(lead.account_name || lead.company_name) && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-blue-50 text-blue-700 border border-blue-200">
                                <Building2 className="h-2.5 w-2.5 text-blue-600" />
                                <span>{lead.account_name || lead.company_name}</span>
                              </span>
                            )}
                            {lead.is_converted ? (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                <CheckCircle2 className="h-2.5 w-2.5 text-emerald-600" />
                                <span>{_t("Converted")}</span>
                              </span>
                            ) : null}
                            {lead.approval_status === 'Pending' && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-300">
                                <ShieldAlert className="h-2.5 w-2.5 text-amber-600" />
                                <span>{_t("Approval Pending")}</span>
                              </span>
                            )}
                            {lead.approval_status === 'Approved' && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-300">
                                <ShieldCheck className="h-2.5 w-2.5 text-emerald-600" />
                                <span>{_t("Approved")}</span>
                              </span>
                            )}
                            {lead.approval_status === 'Rejected' && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-rose-50 text-rose-800 border border-rose-300">
                                <ShieldX className="h-2.5 w-2.5 text-rose-600" />
                                <span>{_t("Rejected")}</span>
                              </span>
                            )}
                          </div>

                          {lead.tags && (
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              {lead.tags.split(',').map(t => t.trim()).filter(Boolean).slice(0, 3).map(tag => {
                                const found = availableTags.find(at => at.name.toLowerCase() === tag.toLowerCase()) ||
                                  (lead.tags_list && lead.tags_list.find(tl => tl.name.toLowerCase() === tag.toLowerCase()));
                                const color = found?.color || '#3b82f6';
                                const bg = found?.bg_color || '#eff6ff';
                                return (
                                  <button
                                    type="button"
                                    key={tag}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setAdvancedFilters(prev => {
                                        const cur = Array.isArray(prev.tags) ? [...prev.tags] : [];
                                        const exists = cur.some(t => t.toLowerCase() === tag.toLowerCase());
                                        return { ...prev, tags: exists ? cur.filter(t => t.toLowerCase() !== tag.toLowerCase()) : [...cur, tag] };
                                      });
                                    }}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold rounded-full border cursor-pointer"
                                    style={{ color, backgroundColor: bg, borderColor: `${color}40` }}
                                  >
                                    <Tag className="h-2 w-2" />
                                    <span>{tag}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          {remarksClean && (
                            <div className="text-[11px] text-neutral-500 max-w-[230px] truncate" title={remarksClean}>
                              {remarksClean}
                            </div>
                          )}
                        </div>
                      </TableCell>

                      {/* 2. Contact & Origin */}
                      <TableCell className="align-top py-2.5">
                        <div className="space-y-1 text-xs">
                          {lead.contact_number && (
                            <a href={`tel:${lead.contact_number}`} className="flex items-center gap-1 text-neutral-800 hover:text-blue-600 font-medium">
                              <Phone className="h-3 w-3 text-neutral-400 shrink-0" />
                              <span>{lead.contact_number}</span>
                            </a>
                          )}
                          {lead.email && (
                            <a href={`mailto:${lead.email}`} className="flex items-center gap-1 text-neutral-500 hover:text-blue-600 max-w-[175px] truncate" title={lead.email}>
                              <Mail className="h-3 w-3 text-neutral-400 shrink-0" />
                              <span className="truncate">{lead.email}</span>
                            </a>
                          )}
                          {!lead.contact_number && !lead.email && (
                            <span className="text-neutral-400 italic text-[11px]">{_t("No contact info")}</span>
                          )}
                          <div className="flex flex-wrap items-center gap-1 pt-0.5">
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-neutral-100 text-neutral-700 border border-neutral-200/70">
                              {lead.source || 'Direct'}
                            </span>
                            {lead.territory && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-purple-50 text-purple-700 border border-purple-200/80">
                                <Globe className="h-2.5 w-2.5" />
                                <span>{lead.territory}</span>
                              </span>
                            )}
                          </div>
                        </div>
                      </TableCell>

                      {/* 3. Stage & Score */}
                      <TableCell className="align-top py-2.5">
                        <div className="space-y-1.5">
                          {renderStatusBadge(lead.status)}
                          {renderScoreBadge(lead.lead_score)}
                        </div>
                      </TableCell>

                      {/* 4. Deal Value & Payment */}
                      <TableCell className="align-top py-2.5">
                        <div className="font-bold text-neutral-900 text-sm whitespace-nowrap">
                          {currencySymbol}{val.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                        </div>
                        {paid > 0 && (
                          <div className="text-[10.5px] text-emerald-700 font-medium mt-0.5 whitespace-nowrap">
                            {_t("Paid:")} {currencySymbol}{paid.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                            {val > 0 ? ` (${Math.min(100, Math.round((paid / val) * 100))}%)` : ''}
                          </div>
                        )}
                      </TableCell>

                      {/* 5. Owner & Delegation */}
                      <TableCell className="align-top py-2.5">
                        <div className="flex items-center gap-2">
                          <div className="h-6 w-6 rounded-full bg-neutral-100 border border-neutral-200 text-neutral-700 text-[10px] font-bold flex items-center justify-center shrink-0">
                            {getInitials(lead.agent)}
                          </div>
                          <div className="min-w-0">
                            <div className={cn(
                              "text-xs font-medium truncate max-w-[110px]",
                              lead.agent === 'Unassigned' || !lead.agent ? "text-neutral-400 italic" : "text-neutral-800"
                            )}>
                              {lead.agent || 'Unassigned'}
                            </div>
                            {renderDelegationBadge(lead.delegation_status)}
                          </div>
                        </div>
                      </TableCell>

                      {/* 6. Created & Latest Update Dates */}
                      <TableCell className="align-top py-2.5 whitespace-nowrap">
                        <div className="space-y-1 text-[11px]">
                          <div>
                            <span className="text-neutral-400">{_t("Created:")} </span>
                            <span className="font-medium text-neutral-800">{created.date}</span>
                            {created.time && <span className="text-neutral-400 ml-1">{created.time}</span>}
                          </div>
                          <div>
                            <span className="text-neutral-400">{_t("Updated:")} </span>
                            <span className="font-semibold text-neutral-900">{updated.date}</span>
                            {updated.time && <span className="text-neutral-400 ml-1">{updated.time}</span>}
                          </div>
                          <div className="pt-0.5">{renderAgingPill(lead)}</div>
                        </div>
                      </TableCell>

                      {/* 7. Activity & Next Step */}
                      <TableCell className="align-top py-2.5">
                        <div className="space-y-1 text-[11px] max-w-[215px]">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="px-1.5 py-0.5 rounded bg-neutral-100 text-neutral-700 font-semibold border border-neutral-200">
                              {actCount} {_t(actCount === 1 ? 'log' : 'logs')}
                            </span>
                            {visitCount > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 font-semibold border border-blue-200 inline-flex items-center gap-0.5">
                                <MapPin className="h-2.5 w-2.5" />
                                {visitCount} {_t(visitCount === 1 ? 'visit' : 'visits')}
                              </span>
                            )}
                          </div>
                          {lead.last_activity_summary ? (
                            <div className="text-neutral-600 truncate" title={lead.last_activity_summary}>
                              <strong className="text-neutral-800">{lead.last_activity_type || 'Note'}:</strong> {lead.last_activity_summary}
                            </div>
                          ) : (
                            <div className="text-neutral-400 italic">{_t("No interactions logged yet")}</div>
                          )}
                          {lead.next_followup_date && (
                            <div className="text-[10.5px] font-semibold text-amber-700 inline-flex items-center gap-1">
                              <Calendar className="h-2.5 w-2.5" />
                              <span>{_t("Next:")} {lead.next_followup_date}</span>
                            </div>
                          )}
                        </div>
                      </TableCell>

                      {/* 8. Clean Mobile-Style Actions (2 buttons: 360° Timeline + ⋯ More Menu) */}
                      <TableCell className="text-right align-top py-2.5 whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => openLeadLog(lead, 'timeline')}
                            title={_t("Open 360° Timeline, Visits & Details")}
                            className="h-7 px-2 text-xs gap-1 border-neutral-200 hover:border-blue-300 hover:text-blue-700 cursor-pointer"
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                            <span className="font-mono text-[10.5px]">{actCount}</span>
                          </Button>

                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={(e) => openRowMenu(e, lead)}
                            title={_t("More Lead Actions")}
                            className="h-7 w-7 text-neutral-600 hover:text-neutral-900 hover:bg-neutral-100 cursor-pointer"
                          >
                            <MoreVertical className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              ) : (
                <TableRow>
                  <TableCell colSpan={10} className="h-36 text-center text-neutral-500 text-sm">
                    {_t("No leads found matching the filter criteria.")}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </Card>
      ) : (
        /* MOBILE-INSPIRED CARD VIEW */
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {filteredLeads.length === 0 ? (
            <Card className="col-span-full p-10 text-center text-sm text-neutral-500">
              {_t("No leads found matching the filter criteria.")}
            </Card>
          ) : (
            filteredLeads.map((lead) => {
              const created = formatDateParts(lead.created_at);
              const updated = formatDateParts(lead.last_activity_at || lead.updated_at || lead.created_at);
              const val = parseFloat(lead.value || 0) || 0;
              const isSelected = selectedLeadIds.includes(lead.id);
              return (
                <Card
                  key={lead.id}
                  className={cn(
                    "p-4 bg-white border transition-all space-y-3",
                    isSelected ? "border-blue-500 ring-1 ring-blue-300" : "border-neutral-200/80 hover:border-neutral-300"
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectLead(lead.id)}
                        className="mt-1 h-4 w-4 rounded border-neutral-300 cursor-pointer"
                      />
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => openLeadLog(lead, 'timeline')}
                          className="font-bold text-sm text-neutral-900 hover:text-blue-600 text-left truncate block max-w-full cursor-pointer"
                        >
                          {lead.name}
                        </button>
                        <div className="text-[11px] text-neutral-500 truncate">
                          {lead.account_name || lead.company_name || lead.source || 'Direct'}
                          {lead.territory ? ` · ${lead.territory}` : ''}
                        </div>
                      </div>
                    </div>
                    <div className="font-bold text-sm text-neutral-900 shrink-0">
                      {currencySymbol}{val.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {renderStatusBadge(lead.status)}
                    {renderScoreBadge(lead.lead_score)}
                    {renderAgingPill(lead)}
                  </div>

                  <div className="text-xs text-neutral-600 space-y-1">
                    {(lead.contact_number || lead.email) && (
                      <div className="truncate">
                        {[lead.contact_number, lead.email].filter(Boolean).join(' · ')}
                      </div>
                    )}
                    <div className="text-[11px] text-neutral-500 flex items-center justify-between gap-2">
                      <span>{_t("Created:")} <strong>{created.date}</strong></span>
                      <span>{_t("Updated:")} <strong>{updated.date}</strong></span>
                    </div>
                    {lead.last_activity_summary && (
                      <div className="text-[11px] text-neutral-600 bg-neutral-50 p-2 rounded-lg border border-neutral-100 truncate">
                        <strong>{lead.last_activity_type || 'Update'}:</strong> {lead.last_activity_summary}
                      </div>
                    )}
                  </div>

                  <div className="pt-2 border-t border-neutral-100 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="h-6 w-6 rounded-full bg-neutral-100 border border-neutral-200 text-neutral-700 text-[10px] font-bold flex items-center justify-center shrink-0">
                        {getInitials(lead.agent)}
                      </div>
                      <span className="text-xs text-neutral-600 truncate">{lead.agent || 'Unassigned'}</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => openLeadLog(lead, 'timeline')}
                        className="h-7 px-2 text-xs gap-1"
                      >
                        <MessageSquare className="h-3.5 w-3.5" />
                        <span>{lead.activities_count || 0}</span>
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={(e) => openRowMenu(e, lead)}
                        className="h-7 w-7"
                      >
                        <MoreVertical className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </Card>
              );
            })
          )}
        </div>
      )}

      {/* FIXED PORTAL ROW ACTIONS OVERFLOW MENU */}
      {rowMenuState && createPortal(
        <div
          onClick={(e) => e.stopPropagation()}
          style={{ top: rowMenuState.top, right: rowMenuState.right }}
          className="fixed w-52 rounded-xl border border-neutral-200 bg-white shadow-xl py-1.5 z-[9999] text-xs"
        >
          <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-neutral-400 truncate">
            {rowMenuState.lead.name}
          </div>
          <button
            type="button"
            onClick={() => { const l = rowMenuState.lead; setRowMenuState(null); openLeadLog(l, 'timeline'); }}
            className="w-full px-3 py-1.5 text-left hover:bg-neutral-50 flex items-center gap-2 text-neutral-700 cursor-pointer"
          >
            <MessageSquare className="h-3.5 w-3.5 text-cyan-600" />
            <span>{_t("360° Timeline & Visits")}</span>
          </button>
          <button
            type="button"
            onClick={() => { const l = rowMenuState.lead; setRowMenuState(null); openLogModal(l); }}
            className="w-full px-3 py-1.5 text-left hover:bg-neutral-50 flex items-center gap-2 text-neutral-700 cursor-pointer"
          >
            <PlusCircle className="h-3.5 w-3.5 text-amber-600" />
            <span>{_t("Quick Log Action")}</span>
          </button>
          <button
            type="button"
            onClick={() => { const l = rowMenuState.lead; setRowMenuState(null); setAiInsightsLead(l); }}
            className="w-full px-3 py-1.5 text-left hover:bg-neutral-50 flex items-center gap-2 text-neutral-700 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
            <span>{_t("AI Insights & Win Score")}</span>
          </button>
          <button
            type="button"
            onClick={() => { const l = rowMenuState.lead; setRowMenuState(null); setProposalLead(l); }}
            className="w-full px-3 py-1.5 text-left hover:bg-neutral-50 flex items-center gap-2 text-neutral-700 cursor-pointer"
          >
            <FileText className="h-3.5 w-3.5 text-neutral-600" />
            <span>{_t("Create Proposal / Quote")}</span>
          </button>
          <button
            type="button"
            onClick={() => { const l = rowMenuState.lead; setRowMenuState(null); openLeadLog(l, 'files'); }}
            className="w-full px-3 py-1.5 text-left hover:bg-neutral-50 flex items-center gap-2 text-neutral-700 cursor-pointer"
          >
            <Paperclip className="h-3.5 w-3.5 text-emerald-600" />
            <span>{_t("Documents & KYC")}</span>
          </button>
          {!rowMenuState.lead.is_converted && (
            <button
              type="button"
              onClick={() => { const l = rowMenuState.lead; setRowMenuState(null); setConvertModalLead(l); }}
              className="w-full px-3 py-1.5 text-left hover:bg-neutral-50 flex items-center gap-2 text-blue-700 font-medium cursor-pointer"
            >
              <ArrowRightLeft className="h-3.5 w-3.5 text-blue-600" />
              <span>{_t("Convert to Account/Deal")}</span>
            </button>
          )}
          {rowMenuState.lead.status === 'Lost' && (
            <button
              type="button"
              onClick={() => { const l = rowMenuState.lead; setRowMenuState(null); handleRecycleLead(l.id); }}
              className="w-full px-3 py-1.5 text-left hover:bg-neutral-50 flex items-center gap-2 text-amber-700 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5 text-amber-600" />
              <span>{_t("Recycle Lead")}</span>
            </button>
          )}
          <div className="my-1 border-t border-neutral-100" />
          <button
            type="button"
            onClick={() => { const l = rowMenuState.lead; setRowMenuState(null); openDelegateModal(l); }}
            className="w-full px-3 py-1.5 text-left hover:bg-neutral-50 flex items-center gap-2 text-neutral-700 cursor-pointer"
          >
            <UserPlus className="h-3.5 w-3.5 text-blue-600" />
            <span>{_t("Delegate Agent")}</span>
          </button>
          <button
            type="button"
            onClick={() => { const l = rowMenuState.lead; setRowMenuState(null); openEditModal(l); }}
            className="w-full px-3 py-1.5 text-left hover:bg-neutral-50 flex items-center gap-2 text-neutral-700 cursor-pointer"
          >
            <Edit2 className="h-3.5 w-3.5 text-neutral-600" />
            <span>{_t("Edit Lead")}</span>
          </button>
          <button
            type="button"
            onClick={() => { const l = rowMenuState.lead; setRowMenuState(null); handleDeleteLead(l.id, l.name); }}
            className="w-full px-3 py-1.5 text-left hover:bg-rose-50 flex items-center gap-2 text-rose-600 font-medium cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>{_t("Delete Lead")}</span>
          </button>
        </div>,
        document.body
      )}

      {/* LEAD 360° INTERACTION & ATTACHMENTS MODAL */}
      {selectedLogLead && (
        <Dialog
          open={!!selectedLogLead}
          onClose={() => setSelectedLogLead(null)}
          maxWidth="5xl"
          className="p-0 overflow-hidden flex flex-col max-h-[90vh]"
        >
          <div className="p-6 border-b border-neutral-200 bg-neutral-50/70">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-3 flex-wrap">
                  <h2 className="text-lg font-bold text-neutral-900 tracking-tight">
                    {selectedLogLead.name}
                  </h2>
                  {renderStatusBadge(selectedLogLead.status)}
                  {selectedLogLead.territory && (
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-purple-50 text-purple-700 border border-purple-200">
                      {selectedLogLead.territory}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-4 text-xs text-neutral-600 mt-1.5">
                  {selectedLogLead.email && (
                    <span className="flex items-center gap-1 text-neutral-500">
                      <Mail className="h-3.5 w-3.5" />
                      <span>{selectedLogLead.email}</span>
                    </span>
                  )}
                  {selectedLogLead.contact_number && (
                    <span className="flex items-center gap-1 text-neutral-500">
                      <Phone className="h-3.5 w-3.5" />
                      <span>{selectedLogLead.contact_number}</span>
                    </span>
                  )}
                  {selectedLogLead.agent && (
                    <span className="text-neutral-700 font-medium">
                      {_t("Rep:")} <strong className="text-neutral-900">{selectedLogLead.agent}</strong>
                    </span>
                  )}
                  <span className="font-bold text-neutral-900 bg-white px-2 py-0.5 rounded border border-neutral-200 shadow-2xs">
                    {_t("Deal:")} {currencySymbol}{parseFloat(selectedLogLead.value || 0).toLocaleString()}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-4 text-[11px] text-neutral-500 mt-2">
                  <span>{_t("Created:")} <strong className="text-neutral-700">{formatDateParts(selectedLogLead.created_at).date} {formatDateParts(selectedLogLead.created_at).time}</strong></span>
                  <span>{_t("Latest Update:")} <strong className="text-neutral-700">{formatDateParts(selectedLogLead.last_activity_at || selectedLogLead.updated_at || selectedLogLead.created_at).date} {formatDateParts(selectedLogLead.last_activity_at || selectedLogLead.updated_at || selectedLogLead.created_at).time}</strong></span>
                </div>
              </div>

              {/* Clean Quick Actions Toolbar inside Modal */}
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setAiInsightsLead(selectedLogLead)}
                  className="h-8 text-xs gap-1"
                >
                  <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
                  <span>{_t("AI Insights")}</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setProposalLead(selectedLogLead)}
                  className="h-8 text-xs gap-1"
                >
                  <FileText className="h-3.5 w-3.5" />
                  <span>{_t("Proposal")}</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => openDelegateModal(selectedLogLead)}
                  className="h-8 text-xs gap-1"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>{_t("Delegate")}</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => { const l = selectedLogLead; setSelectedLogLead(null); openEditModal(l); }}
                  className="h-8 text-xs gap-1"
                >
                  <Edit2 className="h-3.5 w-3.5" />
                  <span>{_t("Edit")}</span>
                </Button>
                {selectedLogLead.is_converted ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>{_t("Converted")}</span>
                  </span>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      const l = selectedLogLead;
                      setSelectedLogLead(null);
                      setConvertModalLead(l);
                    }}
                    className="h-8 text-xs font-semibold gap-1.5 bg-blue-600 hover:bg-blue-700 text-white"
                  >
                    <ArrowRightLeft className="h-3.5 w-3.5" />
                    <span>{_t("Convert Deal")}</span>
                  </Button>
                )}
              </div>
            </div>

            <div className="flex gap-2 mt-4 border-b border-neutral-200 -mb-6 px-1 text-xs">
              <button
                type="button"
                onClick={() => setDrawerTab('timeline')}
                className={`pb-3 px-4 font-bold flex items-center gap-2 border-b-2 text-sm transition-all cursor-pointer ${
                  drawerTab === 'timeline'
                    ? 'border-blue-600 text-blue-600'
                    : 'border-transparent text-neutral-500 hover:text-neutral-800'
                }`}
              >
                <Clock className="h-4 w-4" />
                <span>{_t("Unified Interaction Log & Visits")}</span>
              </button>
              <button
                type="button"
                onClick={() => setDrawerTab('files')}
                className={`pb-3 px-4 font-bold flex items-center gap-2 border-b-2 text-sm transition-all cursor-pointer ${
                  drawerTab === 'files'
                    ? 'border-blue-600 text-blue-600'
                    : 'border-transparent text-neutral-500 hover:text-neutral-800'
                }`}
              >
                <Paperclip className="h-4 w-4" />
                <span>{_t("Lead Documents & Attachments")}</span>
              </button>
            </div>
          </div>

          <div className="p-6 overflow-y-auto flex-1 bg-white">
            {drawerTab === 'timeline' && (
              <UnifiedLeadTimeline
                lead={selectedLogLead}
                leadId={selectedLogLead.id}
                currencySymbol={currencySymbol}
                onActivityLogged={fetchLeads}
              />
            )}
            {drawerTab === 'files' && (
              <LeadAttachments
                leadId={selectedLogLead.id}
                leadName={selectedLogLead.name}
              />
            )}
          </div>
        </Dialog>
      )}

      {/* CREATE / EDIT LEAD MODAL */}
      {isCreateModalOpen && createPortal(
        <div className="modal-overlay" onClick={() => setIsCreateModalOpen(false)}>
          <div className="modal-container" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="text-base font-semibold text-neutral-900">
                {editingLeadId !== null ? _t("Edit Lead Account") : _t("Create New Lead")}
              </h3>
              <button className="modal-close-btn" onClick={() => setIsCreateModalOpen(false)}>
                <X size={18} />
              </button>
            </div>
            <LeadFormResolver
              initialData={editingLeadId !== null ? leads.find(l => l.id === editingLeadId) : null}
              onSubmit={handleLeadSubmitDirect}
              onCancel={() => setIsCreateModalOpen(false)}
              agentsList={agentsList}
              showAgentAssignment={true}
              currencySymbol={currencySymbol}
              saving={savingLead}
            />
          </div>
        </div>,
        document.body
      )}

      {/* DELEGATE LEAD DIALOG */}
      <Dialog
        open={isDelegateModalOpen && !!selectedLead}
        onClose={() => setIsDelegateModalOpen(false)}
        maxWidth="sm"
      >
        <DialogHeader>
          <DialogTitle>{_t("Delegate Lead:")} {selectedLead?.name}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleDelegateSubmit} className="space-y-4">
          <p className="text-xs text-neutral-500">
            {_t("Assign this lead to an agent and set their initial delegation status.")}
          </p>
          <div className="space-y-1.5">
            <label className="text-xs font-semibold uppercase tracking-wider text-neutral-600">
              {_t("Select Agent")}
            </label>
            <Select
              value={delegationAgent}
              onChange={(e) => {
                const agent = e.target.value;
                setDelegationAgent(agent);
                if (agent === 'Unassigned') setDelegationStatus('None');
                else if (delegationStatus === 'None') setDelegationStatus('Pending');
              }}
              className="bg-white"
            >
              {agentsList.map(a => <option key={a}>{a}</option>)}
            </Select>
          </div>

          {delegationAgent !== 'Unassigned' && (
            <div className="space-y-1.5">
              <label className="text-xs font-semibold uppercase tracking-wider text-neutral-600">
                {_t("Delegation Status")}
              </label>
              <Select
                value={delegationStatus}
                onChange={(e) => setDelegationStatus(e.target.value)}
                className="bg-white"
              >
                <option>{_t("Pending")}</option>
                <option>{_t("Accepted")}</option>
                <option>{_t("Rejected")}</option>
              </Select>
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setIsDelegateModalOpen(false)}>
              {_t("Cancel")}
            </Button>
            <Button type="submit">{_t("Save Changes")}</Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* QUICK LOG ACTION DIALOG */}
      <Dialog
        open={isLogModalOpen && !!logModalLead}
        onClose={() => setIsLogModalOpen(false)}
        maxWidth="sm"
      >
        <DialogHeader>
          <DialogTitle>{_t("Log Action:")} {logModalLead?.name}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleLogModalSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold uppercase tracking-wider text-neutral-600">
              {_t("Activity Type")}
            </label>
            <Select
              value={logForm.type}
              onChange={(e) => setLogForm({ ...logForm, type: e.target.value })}
              className="bg-white"
            >
              <option>{_t("Note")}</option>
              <option>{_t("Call")}</option>
              <option>{_t("Email")}</option>
              <option>{_t("Meeting")}</option>
            </Select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold uppercase tracking-wider text-neutral-600">
              {_t("Details / Remark")} <span className="text-red-500">*</span>
            </label>
            <textarea
              rows={4}
              required
              placeholder={_t("Enter details of action, conversation, or remark...")}
              value={logForm.details}
              onChange={(e) => setLogForm({ ...logForm, details: e.target.value })}
              className="flex w-full rounded-lg border border-neutral-200 bg-white px-3.5 py-2 text-sm text-neutral-900 shadow-sm placeholder:text-neutral-400 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-neutral-900 resize-y"
            />
          </div>

          {logModalLead?.email && (
            <div className="p-3 bg-blue-50/70 rounded-xl border border-blue-200/80 flex items-center justify-between">
              <label className="flex items-center gap-2.5 cursor-pointer text-xs font-medium text-neutral-800">
                <input
                  type="checkbox"
                  checked={sendLogEmail}
                  onChange={(e) => setSendLogEmail(e.target.checked)}
                  className="rounded border-neutral-300 text-blue-600 focus:ring-0 h-4 w-4"
                />
                <div>
                  <span className="font-semibold block text-neutral-900">{_t("Send update email to client")}</span>
                  <span className="text-[11px] text-neutral-500">{_t("Recipient:")} {logModalLead.email}</span>
                </div>
              </label>
              <Mail className="h-4 w-4 text-blue-500 shrink-0" />
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setIsLogModalOpen(false)}>
              {_t("Cancel")}
            </Button>
            <Button type="submit" disabled={savingLog}>
              {savingLog ? _t("Saving...") : _t("Add Log Entry")}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      <LeadImportModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        onSuccess={fetchLeads}
        agentsList={agentsList}
        currencySymbol={currencySymbol}
      />

      <AIInsightsModal
        isOpen={!!aiInsightsLead}
        onClose={() => setAiInsightsLead(null)}
        lead={aiInsightsLead}
        currencySymbol={currencySymbol}
      />

      <ProposalBuilderModal
        isOpen={!!proposalLead}
        onClose={() => setProposalLead(null)}
        lead={proposalLead}
        currencySymbol={currencySymbol}
      />

      <BulkEmailModal
        isOpen={isBulkEmailModalOpen}
        onClose={() => setIsBulkEmailModalOpen(false)}
        selectedLeadIds={selectedLeadIds}
        leads={leads}
        onSuccess={() => {
          setSelectedLeadIds([]);
          fetchLeads();
        }}
      />

      <LeadConvertModal
        isOpen={!!convertModalLead}
        onClose={() => setConvertModalLead(null)}
        lead={convertModalLead}
        onConversionSuccess={() => {
          setConvertModalLead(null);
          fetchLeads();
        }}
        currencySymbol={currencySymbol}
      />
    </div>
  );
};

export default LeadsTable;
