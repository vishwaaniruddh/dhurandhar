import { useState, useEffect, useCallback, useMemo } from 'react';
import { apiBaseUrl } from '../../../utils/env.js';
import { useHRMS } from '../context/HRMSContext';
import { useAuth } from '../../../context/AuthContext';
import {
  GitBranch, BookOpen, GraduationCap, Search, RefreshCw, Plus,
  ChevronDown, ChevronRight, Building2, MapPin, Mail, Phone, Users,
  CheckCircle2, Clock, FileText, Download, ExternalLink, Edit3, Trash2,
  UserCheck, Award, ShieldCheck, Layers, Sparkles
} from 'lucide-react';
import { Card, CardContent } from '../../../components/ui/card';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Select } from '../../../components/ui/select';
import { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '../../../components/ui/dialog';
import { useI18n } from '../../../i18n/I18nContext';

const POLICY_CATEGORIES = ['HR Policy', 'Code of Conduct', 'IT & Security', 'Leave & Attendance', 'Safety & Compliance'];
const TRAINING_CATEGORIES = ['Onboarding', 'Compliance', 'Technical', 'Soft Skills', 'Safety'];

function getInitials(first = '', last = '') {
  return `${(first || '').charAt(0)}${(last || '').charAt(0)}`.toUpperCase() || '?';
}

function OrgTreeNode({ node, depth = 0, expandedMap, toggleNode, onSelect, myEmpId, searchMatchIds }) {
  const hasChildren = Array.isArray(node.children) && node.children.length > 0;
  const isExpanded = expandedMap[node.id] ?? depth < 2;
  const isMe = myEmpId && Number(node.id) === Number(myEmpId);
  const isMatch = searchMatchIds ? searchMatchIds.has(Number(node.id)) : true;

  if (searchMatchIds && !isMatch && !(node.children || []).some(c => hasMatchInSubtree(c, searchMatchIds))) {
    return null;
  }

  const fullName = `${node.first_name || ''} ${node.last_name || ''}`.trim();

  return (
    <div className="select-none">
      <div
        className={`group flex items-center gap-3 rounded-xl border p-3 transition-all cursor-pointer ${
          isMe
            ? 'border-blue-400 bg-blue-50/70 dark:border-blue-700 dark:bg-blue-950/30 shadow-sm'
            : 'border-neutral-200 bg-white hover:border-neutral-300 hover:shadow-sm dark:border-neutral-800 dark:bg-neutral-900 dark:hover:border-neutral-700'
        }`}
        onClick={() => onSelect(node)}
      >
        {hasChildren ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggleNode(node.id);
            }}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-neutral-200 bg-neutral-50 text-neutral-600 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
            title={isExpanded ? 'Collapse team' : 'Expand team'}
          >
            {isExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          </button>
        ) : (
          <span className="flex h-7 w-7 shrink-0 items-center justify-center text-neutral-300 dark:text-neutral-700">
            •
          </span>
        )}

        <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
          depth === 0
            ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900'
            : 'bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200'
        }`}>
          {getInitials(node.first_name, node.last_name)}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate font-semibold text-sm text-neutral-900 dark:text-white">
              {fullName}
            </span>
            {node.emp_code && (
              <span className="rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] font-medium text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
                {node.emp_code}
              </span>
            )}
            {isMe && (
              <Badge className="bg-blue-600 text-white text-[10px] px-1.5 py-0">You</Badge>
            )}
            {node.user_role && (
              <Badge variant="outline" className="text-[10px]">{node.user_role}</Badge>
            )}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-neutral-500 dark:text-neutral-400">
            <span>{node.designation_name || 'Staff Member'}</span>
            {node.department_name && (
              <span className="inline-flex items-center gap-1">
                <Building2 className="h-3 w-3" /> {node.department_name}
              </span>
            )}
            {node.office_name && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3 w-3" /> {node.office_name}
              </span>
            )}
          </div>
        </div>

        {hasChildren && (
          <div className="hidden sm:flex items-center gap-2 shrink-0">
            <span className="rounded-full bg-neutral-100 px-2.5 py-1 text-[11px] font-medium text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
              {node.direct_reports_count} direct · {node.total_team_size} team
            </span>
          </div>
        )}
      </div>

      {hasChildren && isExpanded && (
        <div className="mt-2 ml-5 border-l-2 border-neutral-200 pl-4 space-y-2 dark:border-neutral-800">
          {node.children.map((child) => (
            <OrgTreeNode
              key={child.id}
              node={child}
              depth={depth + 1}
              expandedMap={expandedMap}
              toggleNode={toggleNode}
              onSelect={onSelect}
              myEmpId={myEmpId}
              searchMatchIds={searchMatchIds}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function hasMatchInSubtree(node, matchSet) {
  if (matchSet.has(Number(node.id))) return true;
  return (node.children || []).some(c => hasMatchInSubtree(c, matchSet));
}

const OrgPolicyHub = () => {
  const { t: _t } = useI18n();
  const { toast, tenantId, departments = [] } = useHRMS();
  const { user } = useAuth();
  const isHRMSAdmin = ['Admin', 'Manager', 'Superadmin'].includes(user?.role);

  const [activeTab, setActiveTab] = useState('org'); // 'org' | 'policies' | 'trainings'
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // Org Chart State
  const [orgTree, setOrgTree] = useState([]);
  const [orgNodes, setOrgNodes] = useState([]);
  const [myEmpId, setMyEmpId] = useState(null);
  const [orgViewMode, setOrgViewMode] = useState('tree'); // 'tree' | 'departments'
  const [deptFilter, setDeptFilter] = useState('');
  const [orgSearch, setOrgSearch] = useState('');
  const [expandedMap, setExpandedMap] = useState({});
  const [selectedNode, setSelectedNode] = useState(null);
  const [newManagerId, setNewManagerId] = useState('');

  // Policies State
  const [policies, setPolicies] = useState([]);
  const [totalActiveStaff, setTotalActiveStaff] = useState(0);
  const [policyCat, setPolicyCat] = useState('All');
  const [policySearch, setPolicySearch] = useState('');
  const [readPolicy, setReadPolicy] = useState(null);
  const [policyModalOpen, setPolicyModalOpen] = useState(false);
  const [policyFile, setPolicyFile] = useState(null);
  const [policyForm, setPolicyForm] = useState({
    id: null,
    title: '',
    category: 'HR Policy',
    version: '1.0',
    summary: '',
    content: '',
    requires_ack: true,
    status: 'Published',
  });

  // Trainings State
  const [trainings, setTrainings] = useState([]);
  const [trainingCat, setTrainingCat] = useState('All');
  const [trainingSearch, setTrainingSearch] = useState('');
  const [trainingModalOpen, setTrainingModalOpen] = useState(false);
  const [trainingFile, setTrainingFile] = useState(null);
  const [trainingForm, setTrainingForm] = useState({
    id: null,
    title: '',
    category: 'Onboarding',
    description: '',
    content_url: '',
    duration_minutes: 30,
    is_mandatory: true,
    status: 'Active',
    enroll_all: true,
  });

  const fetchAllData = useCallback(() => {
    setLoading(true);
    const qDept = deptFilter ? `&department_id=${deptFilter}` : '';
    Promise.all([
      fetch(`${apiBaseUrl}/hrms/org-chart?action=org_chart&tenant_id=${tenantId}${qDept}`).then(r => r.json()),
      fetch(`${apiBaseUrl}/hrms/policies?action=policies&tenant_id=${tenantId}`).then(r => r.json()),
      fetch(`${apiBaseUrl}/hrms/trainings?action=trainings&tenant_id=${tenantId}`).then(r => r.json()),
    ])
      .then(([orgRes, polRes, trRes]) => {
        if (orgRes?.success && orgRes.data) {
          setOrgTree(orgRes.data.tree || []);
          setOrgNodes(orgRes.data.nodes || []);
          if (orgRes.data.my_employee_id != null) setMyEmpId(orgRes.data.my_employee_id);
        }
        if (polRes?.success) {
          setPolicies(polRes.data || []);
          setTotalActiveStaff(polRes.total_active_staff || 0);
        }
        if (trRes?.success) {
          setTrainings(trRes.data || []);
        }
      })
      .catch(() => toast.error(_t('Unable to load Org & Policy Hub data.')))
      .finally(() => setLoading(false));
  }, [tenantId, deptFilter, toast, _t]);

  useEffect(() => {
    fetchAllData();
  }, [fetchAllData]);

  // Expand / collapse helpers
  const toggleNode = (id) => {
    setExpandedMap(prev => ({ ...prev, [id]: !(prev[id] ?? true) }));
  };

  const setAllExpanded = (expanded) => {
    const next = {};
    orgNodes.forEach(n => { next[n.id] = expanded; });
    setExpandedMap(next);
  };

  const searchMatchIds = useMemo(() => {
    const q = orgSearch.trim().toLowerCase();
    if (!q) return null;
    const set = new Set();
    orgNodes.forEach(n => {
      const hay = `${n.first_name || ''} ${n.last_name || ''} ${n.emp_code || ''} ${n.designation_name || ''} ${n.department_name || ''} ${n.office_name || ''}`.toLowerCase();
      if (hay.includes(q)) set.add(Number(n.id));
    });
    return set;
  }, [orgNodes, orgSearch]);

  const deptGroups = useMemo(() => {
    const map = {};
    const q = orgSearch.trim().toLowerCase();
    orgNodes.forEach(n => {
      const hay = `${n.first_name || ''} ${n.last_name || ''} ${n.emp_code || ''} ${n.designation_name || ''} ${n.department_name || ''}`.toLowerCase();
      if (q && !hay.includes(q)) return;
      const key = n.department_name || 'Unassigned Department';
      if (!map[key]) map[key] = [];
      map[key].push(n);
    });
    return Object.entries(map).sort((a, b) => a[0].localeCompare(b[0]));
  }, [orgNodes, orgSearch]);

  const myDirectReportsCount = useMemo(() => {
    if (!myEmpId) return 0;
    return orgNodes.filter(n => Number(n.reporting_manager_id) === Number(myEmpId)).length;
  }, [orgNodes, myEmpId]);

  const openNodeInspector = (node) => {
    setSelectedNode(node);
    setNewManagerId(node.reporting_manager_id ? String(node.reporting_manager_id) : '');
  };

  const handleAssignManager = async (e) => {
    e.preventDefault();
    if (!selectedNode) return;
    setSubmitting(true);
    try {
      const res = await fetch(`${apiBaseUrl}/hrms/org-chart?action=assign_manager&tenant_id=${tenantId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employee_id: selectedNode.id,
          reporting_manager_id: newManagerId ? Number(newManagerId) : null,
        }),
      }).then(r => r.json());
      if (res?.success) {
        toast.success(res.message || _t('Reporting manager updated.'));
        setSelectedNode(null);
        fetchAllData();
      } else {
        toast.error(res?.error || _t('Failed to assign manager.'));
      }
    } catch {
      toast.error(_t('Network error while updating reporting line.'));
    } finally {
      setSubmitting(false);
    }
  };

  // Policies Handlers
  const filteredPolicies = useMemo(() => {
    const q = policySearch.trim().toLowerCase();
    return policies.filter(p => {
      if (policyCat !== 'All' && p.category !== policyCat) return false;
      if (q) {
        const hay = `${p.title || ''} ${p.summary || ''} ${p.category || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [policies, policyCat, policySearch]);

  const openCreatePolicy = () => {
    setPolicyForm({
      id: null,
      title: '',
      category: 'HR Policy',
      version: '1.0',
      summary: '',
      content: '',
      requires_ack: true,
      status: 'Published',
    });
    setPolicyFile(null);
    setPolicyModalOpen(true);
  };

  const openEditPolicy = (p) => {
    setPolicyForm({
      id: p.id,
      title: p.title || '',
      category: p.category || 'HR Policy',
      version: p.version || '1.0',
      summary: p.summary || '',
      content: p.content || '',
      requires_ack: Boolean(Number(p.requires_ack)),
      status: p.status || 'Published',
    });
    setPolicyFile(null);
    setPolicyModalOpen(true);
  };

  const handleSavePolicy = async (e) => {
    e.preventDefault();
    if (!policyForm.title.trim()) {
      toast.error(_t('Policy title is required.'));
      return;
    }
    setSubmitting(true);
    try {
      const fd = new FormData();
      if (policyForm.id) fd.append('id', String(policyForm.id));
      fd.append('title', policyForm.title.trim());
      fd.append('category', policyForm.category);
      fd.append('version', policyForm.version.trim() || '1.0');
      fd.append('summary', policyForm.summary.trim());
      fd.append('content', policyForm.content);
      fd.append('requires_ack', policyForm.requires_ack ? '1' : '0');
      fd.append('status', policyForm.status);
      if (policyFile) fd.append('attachment', policyFile);

      const res = await fetch(`${apiBaseUrl}/hrms/policies?action=policy&tenant_id=${tenantId}`, {
        method: 'POST',
        body: fd,
      }).then(r => r.json());

      if (res?.success) {
        toast.success(res.message || _t('Policy saved.'));
        setPolicyModalOpen(false);
        fetchAllData();
      } else {
        toast.error(res?.error || _t('Failed to save policy.'));
      }
    } catch {
      toast.error(_t('Network error while saving policy.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleAckPolicy = async (policyId) => {
    setSubmitting(true);
    try {
      const res = await fetch(`${apiBaseUrl}/hrms/policies?action=ack_policy&tenant_id=${tenantId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ policy_id: policyId }),
      }).then(r => r.json());

      if (res?.success) {
        toast.success(res.message || _t('Policy acknowledged.'));
        setReadPolicy(null);
        fetchAllData();
      } else {
        toast.error(res?.error || _t('Could not record acknowledgement.'));
      }
    } catch {
      toast.error(_t('Network error while acknowledging policy.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeletePolicy = async (id) => {
    if (!window.confirm(_t('Delete this HR policy permanently?'))) return;
    try {
      const res = await fetch(`${apiBaseUrl}/hrms/policies?action=policy&id=${id}&tenant_id=${tenantId}`, {
        method: 'DELETE',
      }).then(r => r.json());
      if (res?.success) {
        toast.success(_t('Policy deleted.'));
        fetchAllData();
      } else {
        toast.error(res?.error || _t('Delete failed.'));
      }
    } catch {
      toast.error(_t('Network error.'));
    }
  };

  // Trainings Handlers
  const filteredTrainings = useMemo(() => {
    const q = trainingSearch.trim().toLowerCase();
    return trainings.filter(tr => {
      if (trainingCat !== 'All' && tr.category !== trainingCat) return false;
      if (q) {
        const hay = `${tr.title || ''} ${tr.description || ''} ${tr.category || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [trainings, trainingCat, trainingSearch]);

  const openCreateTraining = () => {
    setTrainingForm({
      id: null,
      title: '',
      category: 'Onboarding',
      description: '',
      content_url: '',
      duration_minutes: 30,
      is_mandatory: true,
      status: 'Active',
      enroll_all: true,
    });
    setTrainingFile(null);
    setTrainingModalOpen(true);
  };

  const openEditTraining = (tr) => {
    setTrainingForm({
      id: tr.id,
      title: tr.title || '',
      category: tr.category || 'Onboarding',
      description: tr.description || '',
      content_url: tr.content_url || '',
      duration_minutes: tr.duration_minutes || 30,
      is_mandatory: Boolean(Number(tr.is_mandatory)),
      status: tr.status || 'Active',
      enroll_all: false,
    });
    setTrainingFile(null);
    setTrainingModalOpen(true);
  };

  const handleSaveTraining = async (e) => {
    e.preventDefault();
    if (!trainingForm.title.trim()) {
      toast.error(_t('Training title is required.'));
      return;
    }
    setSubmitting(true);
    try {
      const fd = new FormData();
      if (trainingForm.id) fd.append('id', String(trainingForm.id));
      fd.append('title', trainingForm.title.trim());
      fd.append('category', trainingForm.category);
      fd.append('description', trainingForm.description);
      fd.append('content_url', trainingForm.content_url.trim());
      fd.append('duration_minutes', String(trainingForm.duration_minutes || 30));
      fd.append('is_mandatory', trainingForm.is_mandatory ? '1' : '0');
      fd.append('status', trainingForm.status);
      if (!trainingForm.id && trainingForm.enroll_all) fd.append('enroll_all', '1');
      if (trainingFile) fd.append('attachment', trainingFile);

      const res = await fetch(`${apiBaseUrl}/hrms/trainings?action=training&tenant_id=${tenantId}`, {
        method: 'POST',
        body: fd,
      }).then(r => r.json());

      if (res?.success) {
        toast.success(res.message || _t('Training saved.'));
        setTrainingModalOpen(false);
        fetchAllData();
      } else {
        toast.error(res?.error || _t('Failed to save training course.'));
      }
    } catch {
      toast.error(_t('Network error while saving course.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateProgress = async (trainingId, progress) => {
    try {
      const res = await fetch(`${apiBaseUrl}/hrms/trainings?action=training_progress&tenant_id=${tenantId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ training_id: trainingId, progress }),
      }).then(r => r.json());
      if (res?.success) {
        toast.success(progress >= 100 ? _t('Training marked as Completed!') : _t('Progress updated.'));
        fetchAllData();
      } else {
        toast.error(res?.error || _t('Could not update progress.'));
      }
    } catch {
      toast.error(_t('Network error.'));
    }
  };

  const handleEnrollAll = async (trainingId) => {
    try {
      const res = await fetch(`${apiBaseUrl}/hrms/trainings?action=assign_training&tenant_id=${tenantId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ training_id: trainingId, employee_ids: [] }),
      }).then(r => r.json());
      if (res?.success) {
        toast.success(res.message || _t('Staff enrolled.'));
        fetchAllData();
      } else {
        toast.error(res?.error || _t('Enroll failed.'));
      }
    } catch {
      toast.error(_t('Network error.'));
    }
  };

  const handleDeleteTraining = async (id) => {
    if (!window.confirm(_t('Delete this training module permanently?'))) return;
    try {
      const res = await fetch(`${apiBaseUrl}/hrms/trainings?action=training&id=${id}&tenant_id=${tenantId}`, {
        method: 'DELETE',
      }).then(r => r.json());
      if (res?.success) {
        toast.success(_t('Training deleted.'));
        fetchAllData();
      } else {
        toast.error(res?.error || _t('Delete failed.'));
      }
    } catch {
      toast.error(_t('Network error.'));
    }
  };

  const pendingPolicyCount = useMemo(
    () => policies.filter(p => Number(p.requires_ack) === 1 && !p.my_acknowledged && p.status === 'Published').length,
    [policies]
  );

  return (
    <div className="space-y-6 p-4 md:p-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-neutral-900 dark:text-white flex items-center gap-2">
            <GitBranch className="h-6 w-6 text-blue-600" />
            {_t('Org Chart, HR Policies & LMS Hub')}
          </h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            {_t('Reporting structure, company policy sign-offs, and employee training courses.')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={fetchAllData} disabled={loading}>
            <RefreshCw className={`mr-1.5 h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            {_t('Refresh')}
          </Button>
          {isHRMSAdmin && activeTab === 'policies' && (
            <Button size="sm" onClick={openCreatePolicy}>
              <Plus className="mr-1.5 h-4 w-4" /> {_t('Publish Policy')}
            </Button>
          )}
          {isHRMSAdmin && activeTab === 'trainings' && (
            <Button size="sm" onClick={openCreateTraining}>
              <Plus className="mr-1.5 h-4 w-4" /> {_t('Add Training')}
            </Button>
          )}
        </div>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-neutral-500">{_t('Active Workforce')}</p>
              <p className="mt-1 text-2xl font-bold text-neutral-900 dark:text-white">{orgNodes.length}</p>
            </div>
            <Users className="h-8 w-8 text-blue-500/80" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-neutral-500">{_t('My Direct Reports')}</p>
              <p className="mt-1 text-2xl font-bold text-neutral-900 dark:text-white">{myDirectReportsCount}</p>
            </div>
            <GitBranch className="h-8 w-8 text-indigo-500/80" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-neutral-500">{_t('Published Policies')}</p>
              <p className="mt-1 text-2xl font-bold text-neutral-900 dark:text-white">{policies.length}</p>
              {pendingPolicyCount > 0 && (
                <p className="text-[11px] font-medium text-amber-600">{pendingPolicyCount} pending sign-off</p>
              )}
            </div>
            <BookOpen className="h-8 w-8 text-emerald-500/80" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-neutral-500">{_t('Training Modules')}</p>
              <p className="mt-1 text-2xl font-bold text-neutral-900 dark:text-white">{trainings.length}</p>
            </div>
            <GraduationCap className="h-8 w-8 text-purple-500/80" />
          </CardContent>
        </Card>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-neutral-200 pb-2 dark:border-neutral-800">
        {[
          { id: 'org', label: 'Interactive Org Chart', icon: GitBranch },
          { id: 'policies', label: 'HR Policy Handbook', icon: BookOpen, badge: pendingPolicyCount || null },
          { id: 'trainings', label: 'Training & LMS Hub', icon: GraduationCap },
        ].map(t => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id)}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors ${
                active
                  ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900'
                  : 'text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800'
              }`}
            >
              <Icon className="h-4 w-4" />
              {_t(t.label)}
              {t.badge ? (
                <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                  {t.badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {/* TAB 1: ORG CHART */}
      {activeTab === 'org' && (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="flex flex-1 flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[220px] max-w-sm">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-neutral-400" />
                <Input
                  value={orgSearch}
                  onChange={(e) => setOrgSearch(e.target.value)}
                  placeholder={_t('Search employee, role, department...')}
                  className="pl-9"
                />
              </div>
              <Select
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="w-48"
              >
                <option value="">{_t('All Departments')}</option>
                {departments.map(d => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </Select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {orgViewMode === 'tree' && (
                <>
                  <Button variant="outline" size="sm" onClick={() => setAllExpanded(true)}>
                    {_t('Expand All')}
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => setAllExpanded(false)}>
                    {_t('Collapse All')}
                  </Button>
                </>
              )}
              <div className="inline-flex rounded-lg border border-neutral-200 p-0.5 dark:border-neutral-800">
                <button
                  type="button"
                  onClick={() => setOrgViewMode('tree')}
                  className={`rounded-md px-3 py-1 text-xs font-medium ${orgViewMode === 'tree' ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900' : 'text-neutral-600'}`}
                >
                  {_t('Hierarchy Tree')}
                </button>
                <button
                  type="button"
                  onClick={() => setOrgViewMode('departments')}
                  className={`rounded-md px-3 py-1 text-xs font-medium ${orgViewMode === 'departments' ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900' : 'text-neutral-600'}`}
                >
                  {_t('By Department')}
                </button>
              </div>
            </div>
          </div>

          {orgViewMode === 'tree' ? (
            <div className="space-y-3">
              {orgTree.length === 0 ? (
                <Card>
                  <CardContent className="p-8 text-center text-sm text-neutral-500">
                    {loading ? _t('Loading hierarchy...') : _t('No active employees found for this filter.')}
                  </CardContent>
                </Card>
              ) : (
                orgTree.map(root => (
                  <OrgTreeNode
                    key={root.id}
                    node={root}
                    depth={0}
                    expandedMap={expandedMap}
                    toggleNode={toggleNode}
                    onSelect={openNodeInspector}
                    myEmpId={myEmpId}
                    searchMatchIds={searchMatchIds}
                  />
                ))
              )}
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {deptGroups.map(([deptName, members]) => (
                <Card key={deptName}>
                  <CardContent className="p-4 space-y-3">
                    <div className="flex items-center justify-between border-b border-neutral-100 pb-2 dark:border-neutral-800">
                      <h3 className="font-semibold text-sm flex items-center gap-2">
                        <Layers className="h-4 w-4 text-blue-600" />
                        {deptName}
                      </h3>
                      <Badge variant="outline">{members.length} staff</Badge>
                    </div>
                    <div className="space-y-2">
                      {members.map(m => (
                        <div
                          key={m.id}
                          onClick={() => openNodeInspector(m)}
                          className="flex items-center justify-between rounded-lg border border-neutral-100 p-2.5 hover:bg-neutral-50 cursor-pointer dark:border-neutral-800 dark:hover:bg-neutral-800/50"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-xs font-bold dark:bg-neutral-800">
                              {getInitials(m.first_name, m.last_name)}
                            </div>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium">{m.first_name} {m.last_name}</p>
                              <p className="truncate text-xs text-neutral-500">{m.designation_name || 'Staff'}</p>
                            </div>
                          </div>
                          {m.office_name && (
                            <span className="text-[11px] text-neutral-400 shrink-0">{m.office_name}</span>
                          )}
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: HR POLICIES */}
      {activeTab === 'policies' && (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              {['All', ...POLICY_CATEGORIES].map(cat => (
                <button
                  key={cat}
                  onClick={() => setPolicyCat(cat)}
                  className={`rounded-full px-3 py-1 text-xs font-medium border transition-colors ${
                    policyCat === cat
                      ? 'bg-neutral-900 text-white border-neutral-900 dark:bg-white dark:text-neutral-900'
                      : 'border-neutral-200 text-neutral-600 hover:bg-neutral-100 dark:border-neutral-800 dark:text-neutral-300'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
            <div className="relative w-full md:w-64">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-neutral-400" />
              <Input
                value={policySearch}
                onChange={(e) => setPolicySearch(e.target.value)}
                placeholder={_t('Search policies...')}
                className="pl-9"
              />
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {filteredPolicies.length === 0 ? (
              <Card className="col-span-full">
                <CardContent className="p-8 text-center text-sm text-neutral-500">
                  {_t('No HR policies published yet.')}
                </CardContent>
              </Card>
            ) : (
              filteredPolicies.map(p => {
                const reqAck = Number(p.requires_ack) === 1;
                const acked = Boolean(p.my_acknowledged);
                return (
                  <Card key={p.id} className="flex flex-col justify-between">
                    <CardContent className="p-5 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="outline" className="text-[11px]">{p.category}</Badge>
                          <span className="rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] font-medium dark:bg-neutral-800">
                            v{p.version || '1.0'}
                          </span>
                          {p.status !== 'Published' && (
                            <Badge className="bg-amber-100 text-amber-800 text-[10px]">{p.status}</Badge>
                          )}
                        </div>
                        {isHRMSAdmin && (
                          <div className="flex items-center gap-1">
                            <button onClick={() => openEditPolicy(p)} className="p-1 text-neutral-400 hover:text-neutral-700" title="Edit">
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button onClick={() => handleDeletePolicy(p.id)} className="p-1 text-neutral-400 hover:text-rose-600" title="Delete">
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      <div>
                        <h3 className="font-semibold text-base text-neutral-900 dark:text-white">{p.title}</h3>
                        {p.summary && (
                          <p className="mt-1 line-clamp-2 text-xs text-neutral-500 dark:text-neutral-400">{p.summary}</p>
                        )}
                      </div>

                      {p.attachment_path && (
                        <a
                          href={`${apiBaseUrl}/${p.attachment_path}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:underline"
                        >
                          <Download className="h-3.5 w-3.5" />
                          {p.attachment_name || _t('Download Policy PDF')}
                        </a>
                      )}

                      <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-between gap-2">
                        <div className="text-xs">
                          {acked ? (
                            <span className="inline-flex items-center gap-1 font-medium text-emerald-600">
                              <CheckCircle2 className="h-3.5 w-3.5" /> {_t('Signed')}
                            </span>
                          ) : reqAck ? (
                            <span className="inline-flex items-center gap-1 font-medium text-amber-600">
                              <Clock className="h-3.5 w-3.5" /> {_t('Sign-off Required')}
                            </span>
                          ) : (
                            <span className="text-neutral-400">{_t('Informational')}</span>
                          )}
                          {isHRMSAdmin && (
                            <p className="text-[11px] text-neutral-400">
                              {p.ack_count || 0}/{p.total_active_staff || totalActiveStaff} signed
                            </p>
                          )}
                        </div>
                        <Button size="sm" variant={reqAck && !acked ? 'default' : 'outline'} onClick={() => setReadPolicy(p)}>
                          {reqAck && !acked ? _t('Read & Sign') : _t('View Policy')}
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 3: TRAININGS / LMS */}
      {activeTab === 'trainings' && (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              {['All', ...TRAINING_CATEGORIES].map(cat => (
                <button
                  key={cat}
                  onClick={() => setTrainingCat(cat)}
                  className={`rounded-full px-3 py-1 text-xs font-medium border transition-colors ${
                    trainingCat === cat
                      ? 'bg-neutral-900 text-white border-neutral-900 dark:bg-white dark:text-neutral-900'
                      : 'border-neutral-200 text-neutral-600 hover:bg-neutral-100 dark:border-neutral-800 dark:text-neutral-300'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
            <div className="relative w-full md:w-64">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-neutral-400" />
              <Input
                value={trainingSearch}
                onChange={(e) => setTrainingSearch(e.target.value)}
                placeholder={_t('Search courses...')}
                className="pl-9"
              />
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {filteredTrainings.length === 0 ? (
              <Card className="col-span-full">
                <CardContent className="p-8 text-center text-sm text-neutral-500">
                  {_t('No training courses available yet.')}
                </CardContent>
              </Card>
            ) : (
              filteredTrainings.map(tr => {
                const progress = Number(tr.my_progress || 0);
                const completed = tr.my_status === 'Completed' || progress >= 100;
                return (
                  <Card key={tr.id} className="flex flex-col justify-between">
                    <CardContent className="p-5 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="outline" className="text-[11px]">{tr.category}</Badge>
                          {Number(tr.is_mandatory) === 1 ? (
                            <Badge className="bg-rose-100 text-rose-700 text-[10px] border-0">Mandatory</Badge>
                          ) : (
                            <Badge className="bg-neutral-100 text-neutral-600 text-[10px] border-0">Optional</Badge>
                          )}
                          <span className="text-[11px] text-neutral-400">{tr.duration_minutes || 30} min</span>
                        </div>
                        {isHRMSAdmin && (
                          <div className="flex items-center gap-1">
                            <button onClick={() => openEditTraining(tr)} className="p-1 text-neutral-400 hover:text-neutral-700" title="Edit">
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button onClick={() => handleDeleteTraining(tr.id)} className="p-1 text-neutral-400 hover:text-rose-600" title="Delete">
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      <div>
                        <h3 className="font-semibold text-base text-neutral-900 dark:text-white">{tr.title}</h3>
                        {tr.description && (
                          <p className="mt-1 line-clamp-3 text-xs text-neutral-500 dark:text-neutral-400">{tr.description}</p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-xs">
                        {tr.content_url && (
                          <a
                            href={tr.content_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline"
                          >
                            <ExternalLink className="h-3.5 w-3.5" /> {_t('Open Course Link')}
                          </a>
                        )}
                        {tr.attachment_path && (
                          <a
                            href={`${apiBaseUrl}/${tr.attachment_path}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline"
                          >
                            <Download className="h-3.5 w-3.5" /> {tr.attachment_name || _t('Course Handout')}
                          </a>
                        )}
                      </div>

                      {/* Progress Bar */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className={completed ? 'font-medium text-emerald-600' : 'text-neutral-500'}>
                            {completed ? _t('Completed') : `${_t('Progress')}: ${progress}%`}
                          </span>
                          {isHRMSAdmin && (
                            <span className="text-[11px] text-neutral-400">
                              {tr.completed_count || 0}/{tr.enrolled_count || 0} completed
                            </span>
                          )}
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                          <div
                            className={`h-full transition-all ${completed ? 'bg-emerald-500' : 'bg-blue-600'}`}
                            style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
                          />
                        </div>
                      </div>

                      <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-2">
                        {isHRMSAdmin && (
                          <Button size="sm" variant="outline" onClick={() => handleEnrollAll(tr.id)}>
                            <UserCheck className="mr-1 h-3.5 w-3.5" /> {_t('Enroll All')}
                          </Button>
                        )}
                        <div className="flex items-center gap-1.5 ml-auto">
                          {!completed && progress < 50 && (
                            <Button size="sm" variant="outline" onClick={() => handleUpdateProgress(tr.id, 50)}>
                              {_t('Start (50%)')}
                            </Button>
                          )}
                          {!completed ? (
                            <Button size="sm" onClick={() => handleUpdateProgress(tr.id, 100)}>
                              <Award className="mr-1 h-3.5 w-3.5" /> {_t('Complete')}
                            </Button>
                          ) : (
                            <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200">
                              <CheckCircle2 className="mr-1 h-3 w-3" /> {_t('Done')}
                            </Badge>
                          )}
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Node Inspector & Reassign Reporting Manager Modal */}
      <Dialog open={Boolean(selectedNode)} onOpenChange={(open) => !open && setSelectedNode(null)}>
        {selectedNode && (
          <div className="space-y-4">
            <DialogHeader>
              <DialogTitle>
                {selectedNode.first_name} {selectedNode.last_name}
              </DialogTitle>
              <DialogDescription>
                {selectedNode.emp_code || ''} · {selectedNode.designation_name || 'Staff Member'}
              </DialogDescription>
            </DialogHeader>

            <div className="grid grid-cols-2 gap-3 rounded-lg bg-neutral-50 p-3 text-xs dark:bg-neutral-900">
              <div>
                <p className="text-neutral-400">{_t('Department')}</p>
                <p className="font-medium">{selectedNode.department_name || '—'}</p>
              </div>
              <div>
                <p className="text-neutral-400">{_t('Office')}</p>
                <p className="font-medium">{selectedNode.office_name || '—'}</p>
              </div>
              <div className="flex items-center gap-1.5 col-span-2">
                <Mail className="h-3.5 w-3.5 text-neutral-400" />
                <span>{selectedNode.email || '—'}</span>
              </div>
              <div className="flex items-center gap-1.5 col-span-2">
                <Phone className="h-3.5 w-3.5 text-neutral-400" />
                <span>{selectedNode.phone || '—'}</span>
              </div>
            </div>

            {isHRMSAdmin ? (
              <form onSubmit={handleAssignManager} className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                    {_t('Reporting Manager')}
                  </label>
                  <Select
                    value={newManagerId}
                    onChange={(e) => setNewManagerId(e.target.value)}
                  >
                    <option value="">{_t('No Manager (Top-Level / Executive)')}</option>
                    {orgNodes
                      .filter(n => Number(n.id) !== Number(selectedNode.id))
                      .map(n => (
                        <option key={n.id} value={n.id}>
                          {n.first_name} {n.last_name} {n.designation_name ? `(${n.designation_name})` : ''}
                        </option>
                      ))}
                  </Select>
                </div>
                <DialogFooter>
                  <Button type="button" variant="outline" onClick={() => setSelectedNode(null)}>
                    {_t('Close')}
                  </Button>
                  <Button type="submit" disabled={submitting}>
                    {submitting ? _t('Saving...') : _t('Update Reporting Line')}
                  </Button>
                </DialogFooter>
              </form>
            ) : (
              <DialogFooter>
                <Button variant="outline" onClick={() => setSelectedNode(null)}>{_t('Close')}</Button>
              </DialogFooter>
            )}
          </div>
        )}
      </Dialog>

      {/* Read & Acknowledge Policy Modal */}
      <Dialog open={Boolean(readPolicy)} onOpenChange={(open) => !open && setReadPolicy(null)}>
        {readPolicy && (
          <div className="space-y-4">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-blue-600" />
                {readPolicy.title}
              </DialogTitle>
              <DialogDescription>
                {readPolicy.category} · v{readPolicy.version || '1.0'}
              </DialogDescription>
            </DialogHeader>

            {readPolicy.attachment_path && (
              <a
                href={`${apiBaseUrl}/${readPolicy.attachment_path}`}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-between rounded-lg border border-blue-200 bg-blue-50/70 p-3 text-xs font-medium text-blue-700 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-300"
              >
                <span className="flex items-center gap-2">
                  <FileText className="h-4 w-4" />
                  {readPolicy.attachment_name || _t('Attached Policy Document')}
                </span>
                <Download className="h-4 w-4" />
              </a>
            )}

            <div className="max-h-72 overflow-y-auto rounded-lg border border-neutral-200 bg-neutral-50 p-4 text-sm whitespace-pre-wrap leading-relaxed dark:border-neutral-800 dark:bg-neutral-900">
              {readPolicy.content || readPolicy.summary || _t('See attached document for full policy details.')}
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setReadPolicy(null)}>
                {_t('Close')}
              </Button>
              {Number(readPolicy.requires_ack) === 1 && !readPolicy.my_acknowledged && (
                <Button onClick={() => handleAckPolicy(readPolicy.id)} disabled={submitting}>
                  <CheckCircle2 className="mr-1.5 h-4 w-4" />
                  {submitting ? _t('Recording...') : _t('I Have Read & Acknowledge')}
                </Button>
              )}
            </DialogFooter>
          </div>
        )}
      </Dialog>

      {/* Admin Publish Policy Modal */}
      <Dialog open={policyModalOpen} onOpenChange={setPolicyModalOpen}>
        <form onSubmit={handleSavePolicy} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{policyForm.id ? _t('Edit HR Policy') : _t('Publish HR Policy')}</DialogTitle>
            <DialogDescription>{_t('Employees will be able to read and sign off on published policies.')}</DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div>
              <label className="text-xs font-medium">{_t('Title')} *</label>
              <Input
                value={policyForm.title}
                onChange={(e) => setPolicyForm(f => ({ ...f, title: e.target.value }))}
                placeholder="e.g. Employee Code of Conduct 2026"
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium">{_t('Category')}</label>
                <Select
                  value={policyForm.category}
                  onChange={(e) => setPolicyForm(f => ({ ...f, category: e.target.value }))}
                >
                  {POLICY_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                </Select>
              </div>
              <div>
                <label className="text-xs font-medium">{_t('Version')}</label>
                <Input
                  value={policyForm.version}
                  onChange={(e) => setPolicyForm(f => ({ ...f, version: e.target.value }))}
                  placeholder="1.0"
                />
              </div>
            </div>
            <div>
              <label className="text-xs font-medium">{_t('Summary')}</label>
              <Input
                value={policyForm.summary}
                onChange={(e) => setPolicyForm(f => ({ ...f, summary: e.target.value }))}
                placeholder="Short overview shown on handbook card"
              />
            </div>
            <div>
              <label className="text-xs font-medium">{_t('Policy Content')}</label>
              <textarea
                rows={4}
                value={policyForm.content}
                onChange={(e) => setPolicyForm(f => ({ ...f, content: e.target.value }))}
                className="w-full rounded-md border border-neutral-200 bg-transparent px-3 py-2 text-sm dark:border-neutral-800"
                placeholder="Full policy text and guidelines..."
              />
            </div>
            <div className="grid grid-cols-2 gap-3 items-center">
              <div>
                <label className="text-xs font-medium">{_t('Attachment (PDF/Image)')}</label>
                <input
                  type="file"
                  accept=".pdf,.doc,.docx,.png,.jpg,.jpeg,.webp"
                  onChange={(e) => setPolicyFile(e.target.files?.[0] || null)}
                  className="mt-1 block w-full text-xs text-neutral-500"
                />
              </div>
              <div className="space-y-2 pt-3">
                <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={policyForm.requires_ack}
                    onChange={(e) => setPolicyForm(f => ({ ...f, requires_ack: e.target.checked }))}
                  />
                  {_t('Require Employee Sign-off')}
                </label>
                <Select
                  value={policyForm.status}
                  onChange={(e) => setPolicyForm(f => ({ ...f, status: e.target.value }))}
                >
                  <option value="Published">Published</option>
                  <option value="Draft">Draft</option>
                </Select>
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setPolicyModalOpen(false)}>{_t('Cancel')}</Button>
            <Button type="submit" disabled={submitting}>{submitting ? _t('Saving...') : _t('Save Policy')}</Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Admin Add/Edit Training Modal */}
      <Dialog open={trainingModalOpen} onOpenChange={setTrainingModalOpen}>
        <form onSubmit={handleSaveTraining} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{trainingForm.id ? _t('Edit Training Module') : _t('Add Training Course')}</DialogTitle>
            <DialogDescription>{_t('Publish onboarding or compliance courses with completion tracking.')}</DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div>
              <label className="text-xs font-medium">{_t('Course Title')} *</label>
              <Input
                value={trainingForm.title}
                onChange={(e) => setTrainingForm(f => ({ ...f, title: e.target.value }))}
                placeholder="e.g. Data Privacy & Security Essentials"
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium">{_t('Category')}</label>
                <Select
                  value={trainingForm.category}
                  onChange={(e) => setTrainingForm(f => ({ ...f, category: e.target.value }))}
                >
                  {TRAINING_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                </Select>
              </div>
              <div>
                <label className="text-xs font-medium">{_t('Duration (mins)')}</label>
                <Input
                  type="number"
                  min={5}
                  value={trainingForm.duration_minutes}
                  onChange={(e) => setTrainingForm(f => ({ ...f, duration_minutes: Number(e.target.value) || 30 }))}
                />
              </div>
            </div>
            <div>
              <label className="text-xs font-medium">{_t('Course Link / Video URL')}</label>
              <Input
                value={trainingForm.content_url}
                onChange={(e) => setTrainingForm(f => ({ ...f, content_url: e.target.value }))}
                placeholder="https://..."
              />
            </div>
            <div>
              <label className="text-xs font-medium">{_t('Description')}</label>
              <textarea
                rows={3}
                value={trainingForm.description}
                onChange={(e) => setTrainingForm(f => ({ ...f, description: e.target.value }))}
                className="w-full rounded-md border border-neutral-200 bg-transparent px-3 py-2 text-sm dark:border-neutral-800"
                placeholder="Learning objectives and instructions..."
              />
            </div>
            <div className="grid grid-cols-2 gap-3 items-center">
              <div>
                <label className="text-xs font-medium">{_t('Course Handout (PDF/Doc)')}</label>
                <input
                  type="file"
                  accept=".pdf,.doc,.docx,.png,.jpg,.jpeg,.webp"
                  onChange={(e) => setTrainingFile(e.target.files?.[0] || null)}
                  className="mt-1 block w-full text-xs text-neutral-500"
                />
              </div>
              <div className="space-y-2 pt-3">
                <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={trainingForm.is_mandatory}
                    onChange={(e) => setTrainingForm(f => ({ ...f, is_mandatory: e.target.checked }))}
                  />
                  {_t('Mandatory Course')}
                </label>
                {!trainingForm.id && (
                  <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={trainingForm.enroll_all}
                      onChange={(e) => setTrainingForm(f => ({ ...f, enroll_all: e.target.checked }))}
                    />
                    {_t('Auto-enroll All Staff')}
                  </label>
                )}
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setTrainingModalOpen(false)}>{_t('Cancel')}</Button>
            <Button type="submit" disabled={submitting}>{submitting ? _t('Saving...') : _t('Save Course')}</Button>
          </DialogFooter>
        </form>
      </Dialog>
    </div>
  );
};

export default OrgPolicyHub;
