import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  Switch,
  Linking,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import {
  GitBranch,
  BookOpen,
  GraduationCap,
  Plus,
  ChevronDown,
  ChevronRight,
  Building2,
  MapPin,
  Mail,
  Phone,
  CheckCircle2,
  Clock,
  FileText,
  ExternalLink,
  Edit2,
  Trash2,
  UserCheck,
  Award,
  X,
  Upload,
} from 'lucide-react-native';
import { apiFetch, getDefaultApiBaseUrl } from '../../../src/api/client';
import { useTheme } from '../../../src/context/ThemeContext';
import { useAuth } from '../../../src/context/AuthContext';
import { Card, Badge, Button, FieldInput, KeyboardModal, SearchBar } from '../../../src/components/ui/Primitives';
import { confirmAction, notify } from '../../../src/utils/feedback';
import { useI18n } from '../../../src/i18n/I18nContext';

type HubTab = 'org' | 'policies' | 'trainings';

const POLICY_CATEGORIES = ['HR Policy', 'Code of Conduct', 'IT & Security', 'Leave & Attendance', 'Safety & Compliance'];
const TRAINING_CATEGORIES = ['Onboarding', 'Compliance', 'Technical', 'Soft Skills', 'Safety'];

interface PickedFile {
  uri: string;
  name: string;
  mimeType: string;
}

function getInitials(first = '', last = '') {
  return `${(first || '').charAt(0)}${(last || '').charAt(0)}`.toUpperCase() || '?';
}

function hasMatchInSubtree(node: any, matchSet: Set<number>): boolean {
  if (matchSet.has(Number(node.id))) return true;
  return (node.children || []).some((c: any) => hasMatchInSubtree(c, matchSet));
}

export default function HRMSOrgPolicyHubScreen() {
  const { t: _t } = useI18n();
  const { colors } = useTheme();
  const { user } = useAuth();
  const apiBase = getDefaultApiBaseUrl();
  const isAdmin = ['Admin', 'Manager', 'Superadmin'].includes(user?.role || '');

  const [tab, setTab] = useState<HubTab>('org');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Org Chart State
  const [orgTree, setOrgTree] = useState<any[]>([]);
  const [orgNodes, setOrgNodes] = useState<any[]>([]);
  const [myEmpId, setMyEmpId] = useState<number | null>(null);
  const [orgSearch, setOrgSearch] = useState('');
  const [orgViewMode, setOrgViewMode] = useState<'tree' | 'departments'>('tree');
  const [expandedMap, setExpandedMap] = useState<Record<number, boolean>>({});
  const [selectedNode, setSelectedNode] = useState<any>(null);
  const [newManagerId, setNewManagerId] = useState<string>('');

  // Policies State
  const [policies, setPolicies] = useState<any[]>([]);
  const [totalActiveStaff, setTotalActiveStaff] = useState(0);
  const [policyCat, setPolicyCat] = useState('All');
  const [policySearch, setPolicySearch] = useState('');
  const [readPolicy, setReadPolicy] = useState<any>(null);
  const [policyModalOpen, setPolicyModalOpen] = useState(false);
  const [policyFile, setPolicyFile] = useState<PickedFile | null>(null);
  const [policyForm, setPolicyForm] = useState({
    id: 0,
    title: '',
    category: 'HR Policy',
    version: '1.0',
    summary: '',
    content: '',
    requires_ack: true,
    status: 'Published',
  });

  // Trainings State
  const [trainings, setTrainings] = useState<any[]>([]);
  const [trainingCat, setTrainingCat] = useState('All');
  const [trainingSearch, setTrainingSearch] = useState('');
  const [trainingModalOpen, setTrainingModalOpen] = useState(false);
  const [trainingFile, setTrainingFile] = useState<PickedFile | null>(null);
  const [trainingForm, setTrainingForm] = useState({
    id: 0,
    title: '',
    category: 'Onboarding',
    description: '',
    content_url: '',
    duration_minutes: '30',
    is_mandatory: true,
    status: 'Active',
    enroll_all: true,
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [orgRes, polRes, trRes] = await Promise.all([
        apiFetch('/hrms/org-chart?action=org_chart'),
        apiFetch('/hrms/policies?action=policies'),
        apiFetch('/hrms/trainings?action=trainings'),
      ]);
      if (orgRes?.success && orgRes.data) {
        setOrgTree(orgRes.data.tree || []);
        setOrgNodes(orgRes.data.nodes || []);
        if (orgRes.data.my_employee_id != null) setMyEmpId(Number(orgRes.data.my_employee_id));
      }
      if (polRes?.success) {
        setPolicies(polRes.data || []);
        setTotalActiveStaff(Number(polRes.total_active_staff || 0));
      }
      if (trRes?.success) {
        setTrainings(trRes.data || []);
      }
    } catch {
      notify(_t('Error'), _t('Failed to load Org & Policy Hub data.'));
    } finally {
      setLoading(false);
    }
  }, [_t]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const toggleNode = (id: number) => {
    setExpandedMap((prev) => ({ ...prev, [id]: !(prev[id] ?? true) }));
  };

  const setAllExpanded = (expanded: boolean) => {
    const next: Record<number, boolean> = {};
    orgNodes.forEach((n) => {
      next[Number(n.id)] = expanded;
    });
    setExpandedMap(next);
  };

  const searchMatchIds = useMemo(() => {
    const q = orgSearch.trim().toLowerCase();
    if (!q) return null;
    const set = new Set<number>();
    orgNodes.forEach((n) => {
      const hay = `${n.first_name || ''} ${n.last_name || ''} ${n.emp_code || ''} ${n.designation_name || ''} ${n.department_name || ''} ${n.office_name || ''}`.toLowerCase();
      if (hay.includes(q)) set.add(Number(n.id));
    });
    return set;
  }, [orgNodes, orgSearch]);

  const deptGroups = useMemo(() => {
    const map: Record<string, any[]> = {};
    const q = orgSearch.trim().toLowerCase();
    orgNodes.forEach((n) => {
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
    return orgNodes.filter((n) => Number(n.reporting_manager_id) === Number(myEmpId)).length;
  }, [orgNodes, myEmpId]);

  const pendingPolicyCount = useMemo(
    () => policies.filter((p) => Number(p.requires_ack) === 1 && !p.my_acknowledged && p.status === 'Published').length,
    [policies]
  );

  const openNodeInspector = (node: any) => {
    setSelectedNode(node);
    setNewManagerId(node.reporting_manager_id ? String(node.reporting_manager_id) : '');
  };

  const handleAssignManager = async () => {
    if (!selectedNode) return;
    setSaving(true);
    try {
      const res = await apiFetch('/hrms/org-chart?action=assign_manager', {
        method: 'POST',
        body: JSON.stringify({
          employee_id: selectedNode.id,
          reporting_manager_id: newManagerId ? Number(newManagerId) : null,
        }),
      });
      if (res.success) {
        notify(_t('Updated'), res.message || _t('Reporting manager updated.'));
        setSelectedNode(null);
        loadData();
      } else {
        notify(_t('Error'), res.error || _t('Could not update reporting line.'));
      }
    } finally {
      setSaving(false);
    }
  };

  const pickAttachment = async (setter: (f: PickedFile | null) => void) => {
    const res = await DocumentPicker.getDocumentAsync({
      type: ['application/pdf', 'image/*', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
      copyToCacheDirectory: true,
    });
    if (res && !res.canceled && res.assets?.[0]) {
      const a = res.assets[0];
      setter({
        uri: a.uri,
        name: a.name || `document_${Date.now()}`,
        mimeType: a.mimeType || 'application/octet-stream',
      });
    }
  };

  const openUrl = (relativeOrAbsolute: string) => {
    if (!relativeOrAbsolute) return;
    const url = /^https?:\/\//i.test(relativeOrAbsolute)
      ? relativeOrAbsolute
      : `${apiBase.replace(/\/$/, '')}/${relativeOrAbsolute.replace(/^\//, '')}`;
    Linking.openURL(url).catch(() => notify(_t('Error'), _t('Unable to open file or URL.')));
  };

  // Policy Handlers
  const filteredPolicies = useMemo(() => {
    const q = policySearch.trim().toLowerCase();
    return policies.filter((p) => {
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
      id: 0,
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

  const openEditPolicy = (p: any) => {
    setPolicyForm({
      id: Number(p.id),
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

  const handleSavePolicy = async () => {
    if (!policyForm.title.trim()) {
      notify(_t('Required'), _t('Policy title is required.'));
      return;
    }
    setSaving(true);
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
      if (policyFile) {
        fd.append('attachment', {
          uri: policyFile.uri,
          name: policyFile.name,
          type: policyFile.mimeType,
        } as any);
      }
      const res = await apiFetch('/hrms/policies?action=policy', { method: 'POST', body: fd });
      if (res.success) {
        notify(_t('Saved'), res.message || _t('HR Policy saved.'));
        setPolicyModalOpen(false);
        loadData();
      } else {
        notify(_t('Error'), res.error || _t('Failed to save policy.'));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleAckPolicy = async (policyId: number) => {
    setSaving(true);
    try {
      const res = await apiFetch('/hrms/policies?action=ack_policy', {
        method: 'POST',
        body: JSON.stringify({ policy_id: policyId }),
      });
      if (res.success) {
        notify(_t('Signed'), res.message || _t('Policy acknowledgement recorded.'));
        setReadPolicy(null);
        loadData();
      } else {
        notify(_t('Error'), res.error || _t('Failed to acknowledge policy.'));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePolicy = async (id: number) => {
    const ok = await confirmAction(_t('Delete Policy'), _t('Remove this HR policy permanently?'), _t('Delete'), true);
    if (!ok) return;
    const res = await apiFetch(`/hrms/policies?action=policy&id=${id}`, { method: 'DELETE' });
    if (res.success) {
      notify(_t('Deleted'), _t('Policy removed.'));
      loadData();
    } else {
      notify(_t('Error'), res.error || _t('Delete failed.'));
    }
  };

  // Trainings Handlers
  const filteredTrainings = useMemo(() => {
    const q = trainingSearch.trim().toLowerCase();
    return trainings.filter((tr) => {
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
      id: 0,
      title: '',
      category: 'Onboarding',
      description: '',
      content_url: '',
      duration_minutes: '30',
      is_mandatory: true,
      status: 'Active',
      enroll_all: true,
    });
    setTrainingFile(null);
    setTrainingModalOpen(true);
  };

  const openEditTraining = (tr: any) => {
    setTrainingForm({
      id: Number(tr.id),
      title: tr.title || '',
      category: tr.category || 'Onboarding',
      description: tr.description || '',
      content_url: tr.content_url || '',
      duration_minutes: String(tr.duration_minutes || 30),
      is_mandatory: Boolean(Number(tr.is_mandatory)),
      status: tr.status || 'Active',
      enroll_all: false,
    });
    setTrainingFile(null);
    setTrainingModalOpen(true);
  };

  const handleSaveTraining = async () => {
    if (!trainingForm.title.trim()) {
      notify(_t('Required'), _t('Course title is required.'));
      return;
    }
    setSaving(true);
    try {
      const fd = new FormData();
      if (trainingForm.id) fd.append('id', String(trainingForm.id));
      fd.append('title', trainingForm.title.trim());
      fd.append('category', trainingForm.category);
      fd.append('description', trainingForm.description);
      fd.append('content_url', trainingForm.content_url.trim());
      fd.append('duration_minutes', String(parseInt(trainingForm.duration_minutes, 10) || 30));
      fd.append('is_mandatory', trainingForm.is_mandatory ? '1' : '0');
      fd.append('status', trainingForm.status);
      if (!trainingForm.id && trainingForm.enroll_all) fd.append('enroll_all', '1');
      if (trainingFile) {
        fd.append('attachment', {
          uri: trainingFile.uri,
          name: trainingFile.name,
          type: trainingFile.mimeType,
        } as any);
      }
      const res = await apiFetch('/hrms/trainings?action=training', { method: 'POST', body: fd });
      if (res.success) {
        notify(_t('Saved'), res.message || _t('Training saved.'));
        setTrainingModalOpen(false);
        loadData();
      } else {
        notify(_t('Error'), res.error || _t('Failed to save training.'));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateProgress = async (trainingId: number, progress: number) => {
    const res = await apiFetch('/hrms/trainings?action=training_progress', {
      method: 'POST',
      body: JSON.stringify({ training_id: trainingId, progress }),
    });
    if (res.success) {
      notify(_t('Updated'), progress >= 100 ? _t('Course marked Completed!') : _t('Progress updated.'));
      loadData();
    } else {
      notify(_t('Error'), res.error || _t('Failed to update progress.'));
    }
  };

  const handleEnrollAll = async (trainingId: number) => {
    const res = await apiFetch('/hrms/trainings?action=assign_training', {
      method: 'POST',
      body: JSON.stringify({ training_id: trainingId, employee_ids: [] }),
    });
    if (res.success) {
      notify(_t('Enrolled'), res.message || _t('Staff enrolled.'));
      loadData();
    } else {
      notify(_t('Error'), res.error || _t('Enroll failed.'));
    }
  };

  const handleDeleteTraining = async (id: number) => {
    const ok = await confirmAction(_t('Delete Course'), _t('Remove this training module permanently?'), _t('Delete'), true);
    if (!ok) return;
    const res = await apiFetch(`/hrms/trainings?action=training&id=${id}`, { method: 'DELETE' });
    if (res.success) {
      notify(_t('Deleted'), _t('Training removed.'));
      loadData();
    } else {
      notify(_t('Error'), res.error || _t('Delete failed.'));
    }
  };

  const sheetStyle = {
    backgroundColor: colors.card,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    maxHeight: '88%' as const,
  };

  const compactBtnStyle = { height: 36, paddingHorizontal: 12 };

  const renderTreeNode = (node: any, depth = 0): React.ReactNode => {
    if (searchMatchIds && !searchMatchIds.has(Number(node.id)) && !(node.children || []).some((c: any) => hasMatchInSubtree(c, searchMatchIds))) {
      return null;
    }
    const hasChildren = Array.isArray(node.children) && node.children.length > 0;
    const isExpanded = expandedMap[Number(node.id)] ?? depth < 2;
    const isMe = myEmpId && Number(node.id) === Number(myEmpId);

    return (
      <View key={node.id} style={{ marginTop: 8 }}>
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => openNodeInspector(node)}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            padding: 12,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: isMe ? colors.accent : colors.border,
            backgroundColor: isMe ? colors.accentBg : colors.card,
          }}
        >
          {hasChildren ? (
            <TouchableOpacity
              onPress={() => toggleNode(Number(node.id))}
              style={{
                width: 28,
                height: 28,
                borderRadius: 8,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: colors.cardMuted,
              }}
            >
              {isExpanded ? <ChevronDown size={16} color={colors.text} /> : <ChevronRight size={16} color={colors.text} />}
            </TouchableOpacity>
          ) : (
            <View style={{ width: 20, alignItems: 'center' }}>
              <Text style={{ color: colors.textMuted }}>•</Text>
            </View>
          )}

          <View
            style={{
              width: 38,
              height: 38,
              borderRadius: 19,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: depth === 0 ? colors.primary : colors.cardMuted,
            }}
          >
            <Text style={{ fontWeight: '700', fontSize: 12, color: depth === 0 ? colors.primaryText : colors.text }}>
              {getInitials(node.first_name, node.last_name)}
            </Text>
          </View>

          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
              <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>
                {node.first_name} {node.last_name}
              </Text>
              {isMe ? <Badge label={_t('You')} tone="info" /> : null}
              {node.emp_code ? (
                <Text style={{ fontSize: 10, color: colors.textMuted, fontWeight: '600' }}>{node.emp_code}</Text>
              ) : null}
            </View>
            <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 2 }}>
              {node.designation_name || 'Staff Member'}
              {node.department_name ? ` · ${node.department_name}` : ''}
            </Text>
            {(node.office_name || hasChildren) ? (
              <Text style={{ fontSize: 11, color: colors.textSubtle, marginTop: 2 }}>
                {node.office_name ? `${node.office_name}` : ''}
                {node.office_name && hasChildren ? ' · ' : ''}
                {hasChildren ? `${node.direct_reports_count} direct (${node.total_team_size} team)` : ''}
              </Text>
            ) : null}
          </View>
        </TouchableOpacity>

        {hasChildren && isExpanded ? (
          <View style={{ marginLeft: 18, paddingLeft: 12, borderLeftWidth: 2, borderLeftColor: colors.border }}>
            {node.children.map((child: any) => renderTreeNode(child, depth + 1))}
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={loadData} tintColor={colors.primary} />}
      >
        {/* Top Action & KPI Row */}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 20, fontWeight: '800', color: colors.text }}>{_t('Org, Policies & LMS')}</Text>
            <Text style={{ fontSize: 12, color: colors.textMuted }}>
              {orgNodes.length} {_t('staff')} · {policies.length} {_t('policies')} · {trainings.length} {_t('courses')}
            </Text>
          </View>
          {isAdmin && tab === 'policies' ? (
            <Button title={_t('Publish')} icon={<Plus size={14} color={colors.primaryText} />} onPress={openCreatePolicy} style={compactBtnStyle} />
          ) : null}
          {isAdmin && tab === 'trainings' ? (
            <Button title={_t('Add Course')} icon={<Plus size={14} color={colors.primaryText} />} onPress={openCreateTraining} style={compactBtnStyle} />
          ) : null}
        </View>

        {/* Subtabs */}
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14 }}>
          {[
            { id: 'org' as HubTab, label: _t('Org Chart'), icon: GitBranch },
            { id: 'policies' as HubTab, label: pendingPolicyCount ? `${_t('Policies')} (${pendingPolicyCount})` : _t('Policies'), icon: BookOpen },
            { id: 'trainings' as HubTab, label: _t('Trainings'), icon: GraduationCap },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <TouchableOpacity
                key={item.id}
                onPress={() => setTab(item.id)}
                style={{
                  flex: 1,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  paddingVertical: 10,
                  borderRadius: 10,
                  backgroundColor: active ? colors.primary : colors.card,
                  borderWidth: 1,
                  borderColor: active ? colors.primary : colors.border,
                }}
              >
                <Icon size={15} color={active ? colors.primaryText : colors.textMuted} />
                <Text style={{ fontSize: 12, fontWeight: '700', color: active ? colors.primaryText : colors.text }}>
                  {item.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* TAB 1: ORG CHART */}
        {tab === 'org' && (
          <View>
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
              <Card style={{ flex: 1, padding: 12 }}>
                <Text style={{ fontSize: 11, color: colors.textMuted }}>{_t('Active Staff')}</Text>
                <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text, marginTop: 2 }}>{orgNodes.length}</Text>
              </Card>
              <Card style={{ flex: 1, padding: 12 }}>
                <Text style={{ fontSize: 11, color: colors.textMuted }}>{_t('My Direct Reports')}</Text>
                <Text style={{ fontSize: 18, fontWeight: '800', color: colors.accent, marginTop: 2 }}>{myDirectReportsCount}</Text>
              </Card>
            </View>

            <SearchBar value={orgSearch} onChangeText={setOrgSearch} placeholder={_t('Search staff, role or department...')} />

            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 10, marginBottom: 4 }}>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {(['tree', 'departments'] as const).map((mode) => (
                  <TouchableOpacity
                    key={mode}
                    onPress={() => setOrgViewMode(mode)}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      borderRadius: 8,
                      backgroundColor: orgViewMode === mode ? colors.primary : colors.cardMuted,
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '700', color: orgViewMode === mode ? colors.primaryText : colors.textMuted }}>
                      {mode === 'tree' ? _t('Hierarchy') : _t('By Department')}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              {orgViewMode === 'tree' && (
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <TouchableOpacity onPress={() => setAllExpanded(true)}>
                    <Text style={{ fontSize: 12, fontWeight: '600', color: colors.accent }}>{_t('Expand')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => setAllExpanded(false)}>
                    <Text style={{ fontSize: 12, fontWeight: '600', color: colors.textMuted }}>{_t('Collapse')}</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>

            {orgViewMode === 'tree' ? (
              orgTree.length === 0 ? (
                <Card style={{ marginTop: 10, padding: 20, alignItems: 'center' }}>
                  <Text style={{ color: colors.textMuted }}>{_t('No active employees found.')}</Text>
                </Card>
              ) : (
                orgTree.map((root) => renderTreeNode(root, 0))
              )
            ) : (
              <View style={{ gap: 10, marginTop: 8 }}>
                {deptGroups.map(([dept, members]) => (
                  <Card key={dept} style={{ padding: 12 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 }}>
                      <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>{dept}</Text>
                      <Badge label={`${members.length} staff`} tone="neutral" />
                    </View>
                    <View style={{ gap: 8 }}>
                      {members.map((m) => (
                        <TouchableOpacity
                          key={m.id}
                          onPress={() => openNodeInspector(m)}
                          style={{
                            flexDirection: 'row',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            padding: 10,
                            borderRadius: 8,
                            backgroundColor: colors.cardMuted,
                          }}
                        >
                          <View style={{ flex: 1 }}>
                            <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                              {m.first_name} {m.last_name}
                            </Text>
                            <Text style={{ fontSize: 11, color: colors.textMuted }}>{m.designation_name || 'Staff'}</Text>
                          </View>
                          {m.office_name ? (
                            <Text style={{ fontSize: 11, color: colors.textSubtle }}>{m.office_name}</Text>
                          ) : null}
                        </TouchableOpacity>
                      ))}
                    </View>
                  </Card>
                ))}
              </View>
            )}
          </View>
        )}

        {/* TAB 2: POLICIES */}
        {tab === 'policies' && (
          <View style={{ gap: 10 }}>
            <SearchBar value={policySearch} onChangeText={setPolicySearch} placeholder={_t('Search HR policies...')} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 4 }}>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {['All', ...POLICY_CATEGORIES].map((cat) => (
                  <TouchableOpacity
                    key={cat}
                    onPress={() => setPolicyCat(cat)}
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 6,
                      borderRadius: 16,
                      backgroundColor: policyCat === cat ? colors.primary : colors.card,
                      borderWidth: 1,
                      borderColor: policyCat === cat ? colors.primary : colors.border,
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '600', color: policyCat === cat ? colors.primaryText : colors.text }}>
                      {cat}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </ScrollView>

            {filteredPolicies.length === 0 ? (
              <Card style={{ padding: 24, alignItems: 'center' }}>
                <Text style={{ color: colors.textMuted }}>{_t('No HR policies published yet.')}</Text>
              </Card>
            ) : (
              filteredPolicies.map((p) => {
                const reqAck = Number(p.requires_ack) === 1;
                const acked = Boolean(p.my_acknowledged);
                return (
                  <Card key={p.id} style={{ padding: 14, gap: 8 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                        <Badge label={p.category} tone="neutral" />
                        <Text style={{ fontSize: 11, color: colors.textMuted }}>v{p.version || '1.0'}</Text>
                      </View>
                      {isAdmin && (
                        <View style={{ flexDirection: 'row', gap: 12 }}>
                          <TouchableOpacity onPress={() => openEditPolicy(p)}>
                            <Edit2 size={15} color={colors.textMuted} />
                          </TouchableOpacity>
                          <TouchableOpacity onPress={() => handleDeletePolicy(Number(p.id))}>
                            <Trash2 size={15} color={colors.danger} />
                          </TouchableOpacity>
                        </View>
                      )}
                    </View>

                    <Text style={{ fontSize: 15, fontWeight: '700', color: colors.text }}>{p.title}</Text>
                    {p.summary ? <Text style={{ fontSize: 12, color: colors.textMuted }}>{p.summary}</Text> : null}

                    {p.attachment_path ? (
                      <TouchableOpacity onPress={() => openUrl(p.attachment_path)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <FileText size={14} color={colors.accent} />
                        <Text style={{ fontSize: 12, fontWeight: '600', color: colors.accent }}>
                          {p.attachment_name || _t('Open Policy Attachment')}
                        </Text>
                      </TouchableOpacity>
                    ) : null}

                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.border }}>
                      <View>
                        {acked ? (
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                            <CheckCircle2 size={14} color={colors.success} />
                            <Text style={{ fontSize: 12, fontWeight: '600', color: colors.success }}>{_t('Signed')}</Text>
                          </View>
                        ) : reqAck ? (
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                            <Clock size={14} color={colors.warning} />
                            <Text style={{ fontSize: 12, fontWeight: '600', color: colors.warning }}>{_t('Sign-off Required')}</Text>
                          </View>
                        ) : (
                          <Text style={{ fontSize: 11, color: colors.textMuted }}>{_t('Informational')}</Text>
                        )}
                        {isAdmin && (
                          <Text style={{ fontSize: 10, color: colors.textSubtle, marginTop: 2 }}>
                            {p.ack_count || 0}/{p.total_active_staff || totalActiveStaff} signed
                          </Text>
                        )}
                      </View>
                      <Button
                        variant={reqAck && !acked ? 'primary' : 'outline'}
                        title={reqAck && !acked ? _t('Read & Sign') : _t('View Policy')}
                        onPress={() => setReadPolicy(p)}
                        style={compactBtnStyle}
                      />
                    </View>
                  </Card>
                );
              })
            )}
          </View>
        )}

        {/* TAB 3: TRAININGS */}
        {tab === 'trainings' && (
          <View style={{ gap: 10 }}>
            <SearchBar value={trainingSearch} onChangeText={setTrainingSearch} placeholder={_t('Search training courses...')} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 4 }}>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {['All', ...TRAINING_CATEGORIES].map((cat) => (
                  <TouchableOpacity
                    key={cat}
                    onPress={() => setTrainingCat(cat)}
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 6,
                      borderRadius: 16,
                      backgroundColor: trainingCat === cat ? colors.primary : colors.card,
                      borderWidth: 1,
                      borderColor: trainingCat === cat ? colors.primary : colors.border,
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '600', color: trainingCat === cat ? colors.primaryText : colors.text }}>
                      {cat}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </ScrollView>

            {filteredTrainings.length === 0 ? (
              <Card style={{ padding: 24, alignItems: 'center' }}>
                <Text style={{ color: colors.textMuted }}>{_t('No training courses available yet.')}</Text>
              </Card>
            ) : (
              filteredTrainings.map((tr) => {
                const progress = Number(tr.my_progress || 0);
                const completed = tr.my_status === 'Completed' || progress >= 100;
                return (
                  <Card key={tr.id} style={{ padding: 14, gap: 8 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                        <Badge label={tr.category} tone="neutral" />
                        <Badge label={Number(tr.is_mandatory) === 1 ? 'Mandatory' : 'Optional'} tone={Number(tr.is_mandatory) === 1 ? 'danger' : 'info'} />
                        <Text style={{ fontSize: 11, color: colors.textMuted }}>{tr.duration_minutes || 30} min</Text>
                      </View>
                      {isAdmin && (
                        <View style={{ flexDirection: 'row', gap: 12 }}>
                          <TouchableOpacity onPress={() => openEditTraining(tr)}>
                            <Edit2 size={15} color={colors.textMuted} />
                          </TouchableOpacity>
                          <TouchableOpacity onPress={() => handleDeleteTraining(Number(tr.id))}>
                            <Trash2 size={15} color={colors.danger} />
                          </TouchableOpacity>
                        </View>
                      )}
                    </View>

                    <Text style={{ fontSize: 15, fontWeight: '700', color: colors.text }}>{tr.title}</Text>
                    {tr.description ? <Text style={{ fontSize: 12, color: colors.textMuted }}>{tr.description}</Text> : null}

                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
                      {tr.content_url ? (
                        <TouchableOpacity onPress={() => openUrl(tr.content_url)} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                          <ExternalLink size={14} color={colors.accent} />
                          <Text style={{ fontSize: 12, fontWeight: '600', color: colors.accent }}>{_t('Open Course')}</Text>
                        </TouchableOpacity>
                      ) : null}
                      {tr.attachment_path ? (
                        <TouchableOpacity onPress={() => openUrl(tr.attachment_path)} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                          <FileText size={14} color={colors.accent} />
                          <Text style={{ fontSize: 12, fontWeight: '600', color: colors.accent }}>{tr.attachment_name || _t('Handout')}</Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>

                    {/* Progress bar */}
                    <View style={{ gap: 4 }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                        <Text style={{ fontSize: 11, fontWeight: '600', color: completed ? colors.success : colors.textMuted }}>
                          {completed ? _t('Completed') : `${_t('Progress')}: ${progress}%`}
                        </Text>
                        {isAdmin && (
                          <Text style={{ fontSize: 11, color: colors.textSubtle }}>
                            {tr.completed_count || 0}/{tr.enrolled_count || 0} completed
                          </Text>
                        )}
                      </View>
                      <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.cardMuted, overflow: 'hidden' }}>
                        <View
                          style={{
                            width: `${Math.min(100, Math.max(0, progress))}%`,
                            height: '100%',
                            backgroundColor: completed ? colors.success : colors.accent,
                          }}
                        />
                      </View>
                    </View>

                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.border }}>
                      {isAdmin ? (
                        <Button variant="outline" title={_t('Enroll All')} icon={<UserCheck size={13} color={colors.text} />} onPress={() => handleEnrollAll(Number(tr.id))} style={compactBtnStyle} />
                      ) : <View />}
                      <View style={{ flexDirection: 'row', gap: 8 }}>
                        {!completed && progress < 50 ? (
                          <Button variant="outline" title={_t('Start 50%')} onPress={() => handleUpdateProgress(Number(tr.id), 50)} style={compactBtnStyle} />
                        ) : null}
                        {!completed ? (
                          <Button title={_t('Complete')} icon={<Award size={13} color={colors.primaryText} />} onPress={() => handleUpdateProgress(Number(tr.id), 100)} style={compactBtnStyle} />
                        ) : (
                          <Badge label={_t('Done')} tone="success" />
                        )}
                      </View>
                    </View>
                  </Card>
                );
              })
            )}
          </View>
        )}
      </ScrollView>

      {/* Node Inspector Modal */}
      <KeyboardModal visible={Boolean(selectedNode)} onRequestClose={() => setSelectedNode(null)}>
        <View style={sheetStyle}>
          {selectedNode ? (
            <ScrollView showsVerticalScrollIndicator={false}>
              <View style={{ gap: 12 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 17, fontWeight: '800', color: colors.text }}>
                      {selectedNode.first_name} {selectedNode.last_name}
                    </Text>
                    <Text style={{ fontSize: 12, color: colors.textMuted }}>
                      {selectedNode.emp_code || ''} · {selectedNode.designation_name || 'Staff'}
                    </Text>
                  </View>
                  <TouchableOpacity onPress={() => setSelectedNode(null)}>
                    <X size={20} color={colors.textMuted} />
                  </TouchableOpacity>
                </View>

                <View style={{ padding: 12, borderRadius: 10, backgroundColor: colors.cardMuted, gap: 6 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Building2 size={13} color={colors.textMuted} />
                    <Text style={{ fontSize: 12, color: colors.text }}>{selectedNode.department_name || '—'}</Text>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <MapPin size={13} color={colors.textMuted} />
                    <Text style={{ fontSize: 12, color: colors.text }}>{selectedNode.office_name || '—'}</Text>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Mail size={13} color={colors.textMuted} />
                    <Text style={{ fontSize: 12, color: colors.text }}>{selectedNode.email || '—'}</Text>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Phone size={13} color={colors.textMuted} />
                    <Text style={{ fontSize: 12, color: colors.text }}>{selectedNode.phone || '—'}</Text>
                  </View>
                </View>

                {isAdmin && (
                  <View style={{ gap: 8 }}>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>{_t('Assign Reporting Manager')}</Text>
                    <ScrollView style={{ maxHeight: 170, borderWidth: 1, borderColor: colors.border, borderRadius: 10 }}>
                      <TouchableOpacity
                        onPress={() => setNewManagerId('')}
                        style={{
                          padding: 10,
                          borderBottomWidth: 1,
                          borderBottomColor: colors.border,
                          backgroundColor: newManagerId === '' ? colors.accentBg : 'transparent',
                        }}
                      >
                        <Text style={{ fontSize: 12, fontWeight: '600', color: colors.text }}>{_t('No Manager (Executive / Root)')}</Text>
                      </TouchableOpacity>
                      {orgNodes
                        .filter((n) => Number(n.id) !== Number(selectedNode.id))
                        .map((n) => {
                          const sel = String(n.id) === newManagerId;
                          return (
                            <TouchableOpacity
                              key={n.id}
                              onPress={() => setNewManagerId(String(n.id))}
                              style={{
                                padding: 10,
                                borderBottomWidth: 1,
                                borderBottomColor: colors.border,
                                backgroundColor: sel ? colors.accentBg : 'transparent',
                              }}
                            >
                              <Text style={{ fontSize: 12, fontWeight: sel ? '700' : '500', color: colors.text }}>
                                {n.first_name} {n.last_name} {n.designation_name ? `(${n.designation_name})` : ''}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                    </ScrollView>
                    <Button title={saving ? _t('Saving...') : _t('Update Reporting Line')} onPress={handleAssignManager} disabled={saving} />
                  </View>
                )}
              </View>
            </ScrollView>
          ) : <View />}
        </View>
      </KeyboardModal>

      {/* Policy Reader Modal */}
      <KeyboardModal visible={Boolean(readPolicy)} onRequestClose={() => setReadPolicy(null)}>
        <View style={sheetStyle}>
          {readPolicy ? (
            <View style={{ gap: 12 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{readPolicy.title}</Text>
                  <Text style={{ fontSize: 12, color: colors.textMuted }}>{readPolicy.category} · v{readPolicy.version || '1.0'}</Text>
                </View>
                <TouchableOpacity onPress={() => setReadPolicy(null)}>
                  <X size={20} color={colors.textMuted} />
                </TouchableOpacity>
              </View>

              {readPolicy.attachment_path ? (
                <Button
                  variant="outline"
                  title={readPolicy.attachment_name || _t('Open Policy PDF')}
                  icon={<FileText size={14} color={colors.accent} />}
                  onPress={() => openUrl(readPolicy.attachment_path)}
                  style={compactBtnStyle}
                />
              ) : null}

              <ScrollView style={{ maxHeight: 260, padding: 12, borderRadius: 10, backgroundColor: colors.cardMuted }}>
                <Text style={{ fontSize: 13, lineHeight: 20, color: colors.text }}>
                  {readPolicy.content || readPolicy.summary || _t('See attached document for details.')}
                </Text>
              </ScrollView>

              {Number(readPolicy.requires_ack) === 1 && !readPolicy.my_acknowledged ? (
                <Button
                  title={saving ? _t('Signing...') : _t('I Have Read & Acknowledge')}
                  icon={<CheckCircle2 size={15} color={colors.primaryText} />}
                  onPress={() => handleAckPolicy(Number(readPolicy.id))}
                  disabled={saving}
                />
              ) : (
                <Button variant="outline" title={_t('Close')} onPress={() => setReadPolicy(null)} />
              )}
            </View>
          ) : <View />}
        </View>
      </KeyboardModal>

      {/* Admin Policy Modal */}
      <KeyboardModal visible={policyModalOpen} onRequestClose={() => setPolicyModalOpen(false)}>
        <View style={sheetStyle}>
          <ScrollView showsVerticalScrollIndicator={false}>
            <View style={{ gap: 10 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 17, fontWeight: '800', color: colors.text }}>
                  {policyForm.id ? _t('Edit HR Policy') : _t('Publish HR Policy')}
                </Text>
                <TouchableOpacity onPress={() => setPolicyModalOpen(false)}>
                  <X size={20} color={colors.textMuted} />
                </TouchableOpacity>
              </View>

              <FieldInput
                label={_t('Policy Title')}
                value={policyForm.title}
                onChangeText={(v) => setPolicyForm((f) => ({ ...f, title: v }))}
                placeholder="e.g. Leave & Attendance Handbook"
              />

              <View>
                <Text style={{ fontSize: 12, fontWeight: '600', color: colors.textMuted, marginBottom: 4 }}>{_t('Category')}</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {POLICY_CATEGORIES.map((c) => (
                      <TouchableOpacity
                        key={c}
                        onPress={() => setPolicyForm((f) => ({ ...f, category: c }))}
                        style={{
                          paddingHorizontal: 10,
                          paddingVertical: 6,
                          borderRadius: 12,
                          backgroundColor: policyForm.category === c ? colors.primary : colors.cardMuted,
                        }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: '600', color: policyForm.category === c ? colors.primaryText : colors.text }}>{c}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </ScrollView>
              </View>

              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <FieldInput
                    label={_t('Version')}
                    value={policyForm.version}
                    onChangeText={(v) => setPolicyForm((f) => ({ ...f, version: v }))}
                    placeholder="1.0"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <FieldInput
                    label={_t('Summary')}
                    value={policyForm.summary}
                    onChangeText={(v) => setPolicyForm((f) => ({ ...f, summary: v }))}
                    placeholder="Short overview"
                  />
                </View>
              </View>

              <FieldInput
                label={_t('Policy Content')}
                value={policyForm.content}
                onChangeText={(v) => setPolicyForm((f) => ({ ...f, content: v }))}
                multiline
                numberOfLines={4}
                placeholder="Write full policy guidelines..."
              />

              <Button
                variant="outline"
                title={policyFile ? policyFile.name : _t('Attach Policy Document (PDF/Image)')}
                icon={<Upload size={14} color={colors.text} />}
                onPress={() => pickAttachment(setPolicyFile)}
                style={compactBtnStyle}
              />

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>{_t('Require Employee Sign-off')}</Text>
                <Switch value={policyForm.requires_ack} onValueChange={(v) => setPolicyForm((f) => ({ ...f, requires_ack: v }))} />
              </View>

              <Button title={saving ? _t('Saving...') : _t('Save Policy')} onPress={handleSavePolicy} disabled={saving} />
            </View>
          </ScrollView>
        </View>
      </KeyboardModal>

      {/* Admin Training Modal */}
      <KeyboardModal visible={trainingModalOpen} onRequestClose={() => setTrainingModalOpen(false)}>
        <View style={sheetStyle}>
          <ScrollView showsVerticalScrollIndicator={false}>
            <View style={{ gap: 10 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 17, fontWeight: '800', color: colors.text }}>
                  {trainingForm.id ? _t('Edit Training Course') : _t('Add Training Course')}
                </Text>
                <TouchableOpacity onPress={() => setTrainingModalOpen(false)}>
                  <X size={20} color={colors.textMuted} />
                </TouchableOpacity>
              </View>

              <FieldInput
                label={_t('Course Title')}
                value={trainingForm.title}
                onChangeText={(v) => setTrainingForm((f) => ({ ...f, title: v }))}
                placeholder="e.g. Information Security Onboarding"
              />

              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {TRAINING_CATEGORIES.map((c) => (
                    <TouchableOpacity
                      key={c}
                      onPress={() => setTrainingForm((f) => ({ ...f, category: c }))}
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 6,
                        borderRadius: 12,
                        backgroundColor: trainingForm.category === c ? colors.primary : colors.cardMuted,
                      }}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '600', color: trainingForm.category === c ? colors.primaryText : colors.text }}>{c}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </ScrollView>

              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <FieldInput
                    label={_t('Duration (mins)')}
                    value={trainingForm.duration_minutes}
                    onChangeText={(v) => setTrainingForm((f) => ({ ...f, duration_minutes: v }))}
                    keyboardType="numeric"
                  />
                </View>
                <View style={{ flex: 2 }}>
                  <FieldInput
                    label={_t('Course Link (URL)')}
                    value={trainingForm.content_url}
                    onChangeText={(v) => setTrainingForm((f) => ({ ...f, content_url: v }))}
                    placeholder="https://..."
                  />
                </View>
              </View>

              <FieldInput
                label={_t('Description')}
                value={trainingForm.description}
                onChangeText={(v) => setTrainingForm((f) => ({ ...f, description: v }))}
                multiline
                numberOfLines={3}
                placeholder="Course objectives & summary..."
              />

              <Button
                variant="outline"
                title={trainingFile ? trainingFile.name : _t('Attach Handout (PDF/Doc)')}
                icon={<Upload size={14} color={colors.text} />}
                onPress={() => pickAttachment(setTrainingFile)}
                style={compactBtnStyle}
              />

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>{_t('Mandatory Course')}</Text>
                <Switch value={trainingForm.is_mandatory} onValueChange={(v) => setTrainingForm((f) => ({ ...f, is_mandatory: v }))} />
              </View>

              {!trainingForm.id && (
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>{_t('Auto-enroll All Staff')}</Text>
                  <Switch value={trainingForm.enroll_all} onValueChange={(v) => setTrainingForm((f) => ({ ...f, enroll_all: v }))} />
                </View>
              )}

              <Button title={saving ? _t('Saving...') : _t('Save Course')} onPress={handleSaveTraining} disabled={saving} />
            </View>
          </ScrollView>
        </View>
      </KeyboardModal>
    </View>
  );
}
