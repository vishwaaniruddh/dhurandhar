import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  FlatList,
  RefreshControl,
  ScrollView,
  TouchableOpacity,
} from 'react-native';
import {
  Plus,
  Check,
  Calendar,
  CheckCircle2,
  Trash2,
  Link2,
  Edit3,
  X,
  UserCheck,
} from 'lucide-react-native';
import { apiFetch } from '../../../src/api/client';
import { useAuth } from '../../../src/context/AuthContext';
import { useTheme } from '../../../src/context/ThemeContext';
import { Card, Button, FieldInput, KeyboardModal, SearchBar } from '../../../src/components/ui/Primitives';
import { DatePickerField } from '../../../src/components/ui/DateTimePickerField';
import { extractAgentNames, uniqueCleanNames, formatMoney, subscribeLeadSaved } from '../../../src/constants/leads';
import { confirmAction, notify } from '../../../src/utils/feedback';
import { useI18n } from '../../../src/i18n/I18nContext';

type TaskFilterTab = 'Pending' | 'Overdue' | 'Completed' | 'All';

const formatDateIso = (offsetDays = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const isTaskOverdue = (dueDate?: string | null, status?: string) => {
  if (status === 'Completed' || !dueDate) return false;
  return dueDate.slice(0, 10) < formatDateIso(0);
};

function getInitials(name?: string | null): string {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'UN';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export default function CRMTasksScreen() {
  const { t: _t } = useI18n();
  const { user } = useAuth();
  const { colors } = useTheme();
  const fullName = `${user?.first_name || ''} ${user?.last_name || ''}`.trim() || 'Sales Associate';
  const currency = user?.currency_symbol || '₹';
  const isManager = ['Superadmin', 'Admin', 'Manager'].includes(user?.role || '');

  const [tasks, setTasks] = useState<any[]>([]);
  const [leads, setLeads] = useState<any[]>([]);
  const [agents, setAgents] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  const [filterTab, setFilterTab] = useState<TaskFilterTab>('Pending');
  const [agentFilter, setAgentFilter] = useState<string>('All');
  const [search, setSearch] = useState('');

  // Create / Edit Task Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<any>(null);
  const [title, setTitle] = useState('');
  const [dueDate, setDueDate] = useState(formatDateIso(0));
  const [leadId, setLeadId] = useState<string>('');
  const [assignedAgent, setAssignedAgent] = useState<string>(fullName);
  const [saving, setSaving] = useState(false);

  const todayIso = useMemo(() => formatDateIso(0), []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [tRes, lRes, uRes] = await Promise.all([
        apiFetch('/tasks').catch(() => ({ success: false })),
        apiFetch('/leads').catch(() => ({ success: false })),
        isManager ? apiFetch('/users').catch(() => ({ success: false })) : Promise.resolve({ success: false }),
      ]);

      if (tRes?.success && Array.isArray(tRes.data)) setTasks(tRes.data);
      if (lRes?.success && Array.isArray(lRes.data)) {
        const usable = lRes.data.filter((l: any) => l.delegation_status !== 'Rejected');
        setLeads(usable);
      }
      if (uRes && (uRes as any).success && Array.isArray((uRes as any).data)) {
        setAgents(extractAgentNames((uRes as any).data));
      }
    } finally {
      setLoading(false);
    }
  }, [isManager]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => subscribeLeadSaved(loadAll), [loadAll]);

  const counts = useMemo(() => {
    const overdue = tasks.filter((t) => isTaskOverdue(t.due_date, t.status)).length;
    const completed = tasks.filter((t) => t.status === 'Completed').length;
    const pending = tasks.filter((t) => t.status !== 'Completed').length;
    return { total: tasks.length, pending, overdue, completed };
  }, [tasks]);

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks.filter((t) => {
      const overdue = isTaskOverdue(t.due_date, t.status);
      if (filterTab === 'Completed' && t.status !== 'Completed') return false;
      if (filterTab === 'Pending' && t.status === 'Completed') return false;
      if (filterTab === 'Overdue' && !overdue) return false;
      if (isManager && agentFilter !== 'All' && (t.agent_name || '') !== agentFilter) return false;
      if (!q) return true;
      return (
        (t.title || '').toLowerCase().includes(q) ||
        (t.lead_name || '').toLowerCase().includes(q) ||
        (t.agent_name || '').toLowerCase().includes(q)
      );
    });
  }, [tasks, filterTab, isManager, agentFilter, search]);

  const openCreateModal = () => {
    setEditingTask(null);
    setTitle('');
    setDueDate(formatDateIso(0));
    setLeadId('');
    setAssignedAgent(fullName);
    setModalOpen(true);
  };

  const openEditModal = (t: any) => {
    setEditingTask(t);
    setTitle(t.title || '');
    setDueDate((t.due_date || formatDateIso(0)).slice(0, 10));
    setLeadId(t.lead_id ? String(t.lead_id) : '');
    setAssignedAgent(t.agent_name || fullName);
    setModalOpen(true);
  };

  const handleSaveTask = async () => {
    if (!title.trim()) {
      notify(_t("Validation"), _t("Please enter a task title."));
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate.trim())) {
      notify(_t("Validation"), _t("Due date must be in YYYY-MM-DD format."));
      return;
    }
    setSaving(true);
    try {
      if (editingTask) {
        const res = await apiFetch('/tasks', {
          method: 'PUT',
          body: JSON.stringify({
            id: editingTask.id,
            title: title.trim(),
            due_date: dueDate.trim(),
          }),
        });
        if (res.success) {
          notify(_t("Updated"), _t("Task updated successfully."));
          setModalOpen(false);
          loadAll();
        } else {
          notify(_t("Error"), res.error || 'Could not update task.');
        }
      } else {
        const res = await apiFetch('/tasks', {
          method: 'POST',
          body: JSON.stringify({
            title: title.trim(),
            due_date: dueDate.trim(),
            lead_id: leadId ? Number(leadId) : null,
            agent_name: assignedAgent || fullName,
            status: 'Pending',
          }),
        });
        if (res.success) {
          notify(_t("Created"), _t("Follow-up task added."));
          setModalOpen(false);
          loadAll();
        } else {
          notify(_t("Error"), res.error || 'Could not create task.');
        }
      }
    } catch {
      notify(_t("Error"), _t("Network error."));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (t: any) => {
    const nextStatus = t.status === 'Completed' ? 'Pending' : 'Completed';
    try {
      const res = await apiFetch('/tasks', {
        method: 'PUT',
        body: JSON.stringify({ id: t.id, status: nextStatus }),
      });
      if (res.success) {
        notify(_t("Updated"), nextStatus === 'Completed' ? 'Task completed!' : 'Moved back to Pending.');
        loadAll();
      } else {
        notify(_t("Error"), res.error || 'Update failed.');
      }
    } catch {
      notify(_t("Error"), _t("Network error."));
    }
  };

  const handleDelete = async (t: any) => {
    const ok = await confirmAction(_t("Delete Task"), `Delete "${t.title}"?`, 'Delete', true);
    if (!ok) return;
    try {
      const res = await apiFetch(`/tasks?id=${t.id}`, { method: 'DELETE' });
      if (res.success) {
        notify(_t("Deleted"), _t("Task removed."));
        loadAll();
      } else {
        notify(_t("Error"), res.error || 'Delete failed.');
      }
    } catch {
      notify(_t("Error"), _t("Network error."));
    }
  };

  const cleanAgents = useMemo(() => uniqueCleanNames(agents, ['All']), [agents]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <FlatList
        data={filteredTasks}
        keyExtractor={(item) => String(item.id)}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={loadAll} />}
        contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 88 }}
        ListHeaderComponent={
          <View style={{ gap: 12 }}>
            {/* Stitch 10 Top 3-Column Compact KPI Strip */}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {(
                [
                  { tab: 'Pending' as TaskFilterTab, label: 'PENDING', count: counts.pending, color: colors.text },
                  { tab: 'Overdue' as TaskFilterTab, label: 'OVERDUE', count: counts.overdue, color: colors.danger },
                  { tab: 'Completed' as TaskFilterTab, label: 'COMPLETED', count: counts.completed, color: colors.success },
                ]
              ).map((kpi) => {
                const selected = filterTab === kpi.tab;
                return (
                  <TouchableOpacity
                    key={kpi.tab}
                    activeOpacity={0.82}
                    onPress={() => setFilterTab(kpi.tab)}
                    style={{
                      flex: 1,
                      backgroundColor: colors.card,
                      borderRadius: 14,
                      borderWidth: 1,
                      borderColor: selected ? colors.accent : colors.border,
                      paddingHorizontal: 12,
                      paddingVertical: 12,
                      gap: 4,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 10.5,
                        fontWeight: '700',
                        letterSpacing: 0.6,
                        color: colors.textSubtle,
                        textTransform: 'uppercase',
                      }}
                      numberOfLines={1}
                    >
                      {_t(kpi.label)}
                    </Text>
                    <Text style={{ fontSize: 22, fontWeight: '800', color: kpi.color, letterSpacing: -0.4 }}>
                      {kpi.count}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Filter Pills + Right Primary + Add Task Pill */}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <ScrollView
                keyboardShouldPersistTaps="handled"
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ flex: 1 }}
                contentContainerStyle={{ gap: 7, alignItems: 'center' }}
              >
                {(
                  [
                    { id: 'Pending', label: 'Pending' },
                    { id: 'Overdue', label: 'Overdue' },
                    { id: 'Completed', label: 'Completed' },
                    { id: 'All', label: 'All' },
                  ] as { id: TaskFilterTab; label: string }[]
                ).map((tab) => {
                  const active = filterTab === tab.id;
                  return (
                    <TouchableOpacity
                      key={tab.id}
                      onPress={() => setFilterTab(tab.id)}
                      activeOpacity={0.8}
                      style={{
                        paddingHorizontal: 13,
                        paddingVertical: 7.5,
                        borderRadius: 999,
                        borderWidth: 1,
                        borderColor: active ? colors.primary : colors.border,
                        backgroundColor: active ? colors.primary : colors.card,
                      }}
                    >
                      <Text style={{ fontSize: 12.5, fontWeight: '700', color: active ? colors.primaryText : colors.text }}>
                        {_t(tab.label)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              <TouchableOpacity
                onPress={openCreateModal}
                activeOpacity={0.84}
                style={{
                  flexShrink: 0,
                  height: 36,
                  paddingHorizontal: 14,
                  borderRadius: 999,
                  backgroundColor: colors.accent,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 5,
                }}
              >
                <Plus size={15} color="#FFFFFF" />
                <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#FFFFFF' }}>{_t("Add Task")}</Text>
              </TouchableOpacity>
            </View>

            {/* Full-Width Stitch Voice Search Bar */}
            <SearchBar
              value={search}
              onChangeText={setSearch}
              placeholder={_t("Search tasks or linked deal...")}
              speechFieldId="crm-tasks-search"
            />

            {/* Optional Rep Filter for Managers */}
            {isManager && cleanAgents.length > 0 ? (
              <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {['All', ...cleanAgents].map((ag) => {
                  const active = agentFilter === ag;
                  return (
                    <TouchableOpacity
                      key={ag}
                      onPress={() => setAgentFilter(ag)}
                      style={{
                        paddingHorizontal: 11,
                        paddingVertical: 5.5,
                        borderRadius: 999,
                        borderWidth: 1,
                        borderColor: active ? colors.accent : colors.border,
                        backgroundColor: active ? colors.accentBg : colors.card,
                      }}
                    >
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: active ? colors.accent : colors.textMuted }}>
                        {ag === 'All' ? _t('All Reps') : ag}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          <Card style={{ alignItems: 'center', paddingVertical: 28 }}>
            <Text style={{ textAlign: 'center', fontSize: 13, color: colors.textMuted }}>
              {_t("No tasks in \"")}{filterTab}{_t("\" view.")}
            </Text>
          </Card>
        }
        renderItem={({ item }) => {
          const isCompleted = item.status === 'Completed';
          const overdue = isTaskOverdue(item.due_date, item.status);
          const cleanDue = String(item.due_date || '').slice(0, 10);
          const isDueToday = !isCompleted && cleanDue === todayIso;
          const accentStripe = isCompleted ? undefined : overdue ? colors.danger : isDueToday ? colors.accent : undefined;
          const assigneeName = String(item.agent_name || fullName).trim();
          const isMine = assigneeName.toLowerCase() === fullName.toLowerCase();
          const dealAmt = Number(item.deal_value ?? 0);

          return (
            <Card
              accentColor={accentStripe}
              style={{
                gap: 11,
                padding: 15,
                borderRadius: 15,
                opacity: isCompleted ? 0.72 : 1,
              }}
            >
              {/* Top Section: Check Toggle + Title + Status/Linked Deal Pills */}
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 11 }}>
                <TouchableOpacity
                  onPress={() => handleToggleStatus(item)}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  style={{ marginTop: 1 }}
                >
                  {isCompleted ? (
                    <CheckCircle2 size={24} color={colors.success} />
                  ) : (
                    <View
                      style={{
                        width: 23,
                        height: 23,
                        borderRadius: 7,
                        borderWidth: 1.75,
                        borderColor: overdue ? colors.dangerBorder : colors.border,
                        backgroundColor: colors.card,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    />
                  )}
                </TouchableOpacity>

                <View style={{ flex: 1, gap: 7 }}>
                  <Text
                    style={{
                      fontSize: 15,
                      fontWeight: '700',
                      color: isCompleted ? colors.textMuted : colors.text,
                      textDecorationLine: isCompleted ? 'line-through' : 'none',
                    }}
                  >
                    {item.title}
                  </Text>

                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                    {!isCompleted ? (
                      <View
                        style={{
                          paddingHorizontal: 9,
                          paddingVertical: 3.5,
                          borderRadius: 999,
                          backgroundColor: overdue ? colors.dangerBg : isDueToday ? colors.accentBg : colors.cardMuted,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: '700',
                            color: overdue ? colors.danger : isDueToday ? colors.accent : colors.textMuted,
                          }}
                        >
                          {overdue
                            ? `${_t("Overdue")} • ${cleanDue}`
                            : isDueToday
                            ? _t("Today")
                            : cleanDue || '—'}
                        </Text>
                      </View>
                    ) : null}

                    {item.lead_name ? (
                      <View
                        style={{
                          paddingHorizontal: 9,
                          paddingVertical: 3.5,
                          borderRadius: 999,
                          backgroundColor: colors.cardMuted,
                          borderWidth: 1,
                          borderColor: colors.borderSubtle,
                        }}
                      >
                        <Text style={{ fontSize: 11.5, fontWeight: '600', color: colors.textMuted }} numberOfLines={1}>
                          {dealAmt > 0 ? `${item.lead_name} • ${formatMoney(dealAmt, currency)}` : item.lead_name}
                        </Text>
                      </View>
                    ) : null}

                    {isCompleted ? (
                      <Text style={{ fontSize: 11.5, fontWeight: '600', color: colors.textSubtle }}>
                        {_t("Completed")} {cleanDue ? `• ${cleanDue}` : ''}
                      </Text>
                    ) : null}
                  </View>
                </View>
              </View>

              {/* Thin Hairline Divider + Assignee & Clean Action Icons */}
              {!isCompleted ? (
                <>
                  <View style={{ height: 1, backgroundColor: colors.borderSubtle }} />
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                      <View
                        style={{
                          width: 24,
                          height: 24,
                          borderRadius: 12,
                          backgroundColor: isMine ? colors.primary : colors.cardMuted,
                          borderWidth: isMine ? 0 : 1,
                          borderColor: colors.border,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 10,
                            fontWeight: '800',
                            color: isMine ? colors.primaryText : colors.textMuted,
                          }}
                        >
                          {getInitials(assigneeName)}
                        </Text>
                      </View>
                      <Text style={{ fontSize: 12.5, fontWeight: '600', color: colors.textMuted }} numberOfLines={1}>
                        {assigneeName}
                      </Text>
                    </View>

                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                      <TouchableOpacity
                        onPress={() => openEditModal(item)}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Edit3 size={16} color={colors.textMuted} />
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => handleDelete(item)}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Trash2 size={16} color={colors.danger} />
                      </TouchableOpacity>
                    </View>
                  </View>
                </>
              ) : (
                <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 14 }}>
                  <TouchableOpacity
                    onPress={() => handleToggleStatus(item)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '700', color: colors.accent }}>{_t("Reopen")}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => handleDelete(item)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Trash2 size={15} color={colors.danger} />
                  </TouchableOpacity>
                </View>
              )}
            </Card>
          );
        }}
      />

      {/* Create / Edit Task Modal */}
      <KeyboardModal visible={modalOpen} onRequestClose={() => setModalOpen(false)}>
        <Card style={{ width: '100%', borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '88%' }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>
              {editingTask ? _t("Edit Follow-up Task") : _t("New Follow-up Task")}
            </Text>
            <TouchableOpacity onPress={() => setModalOpen(false)}>
              <X size={20} color={colors.textMuted} />
            </TouchableOpacity>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" style={{ flexShrink: 1 }} contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
            <FieldInput
              label={_t("Task Title *")}
              value={title}
              onChangeText={setTitle}
              placeholder={_t("e.g. Call client to finalize revised pricing")}
            />

            <View style={{ gap: 6 }}>
              <DatePickerField
                label={_t("Due Date *")}
                value={dueDate}
                onChange={setDueDate}
              />
              <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                {[
                  { label: 'Today', offset: 0 },
                  { label: 'Tomorrow', offset: 1 },
                  { label: '+3 Days', offset: 3 },
                  { label: '+1 Week', offset: 7 },
                ].map((q) => (
                  <TouchableOpacity
                    key={q.label}
                    onPress={() => setDueDate(formatDateIso(q.offset))}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 5,
                      borderRadius: 8,
                      borderWidth: 1,
                      borderColor: colors.border,
                      backgroundColor: colors.cardMuted,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    <Calendar size={11} color={colors.textMuted} />
                    <Text style={{ fontSize: 11, fontWeight: '600', color: colors.text }}>{_t(q.label)}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            {!editingTask ? (
              <>
                {/* Link to Deal / Lead */}
                <View style={{ gap: 6 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Link2 size={13} color={colors.textMuted} />
                    <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' }}>
                      {_t("Link to Lead (Optional)")}
                    </Text>
                  </View>
                  <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                    <TouchableOpacity
                      onPress={() => setLeadId('')}
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 6,
                        borderRadius: 8,
                        borderWidth: 1,
                        borderColor: leadId === '' ? colors.primary : colors.border,
                        backgroundColor: leadId === '' ? colors.primary : colors.card,
                      }}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: leadId === '' ? colors.primaryText : colors.text }}>
                        {_t("None / General")}
                      </Text>
                    </TouchableOpacity>
                    {leads.slice(0, 30).map((l) => {
                      const active = String(l.id) === leadId;
                      return (
                        <TouchableOpacity
                          key={String(l.id)}
                          onPress={() => setLeadId(String(l.id))}
                          style={{
                            paddingHorizontal: 10,
                            paddingVertical: 6,
                            borderRadius: 8,
                            borderWidth: 1,
                            borderColor: active ? colors.primary : colors.border,
                            backgroundColor: active ? colors.primary : colors.card,
                          }}
                        >
                          <Text style={{ fontSize: 11, fontWeight: '700', color: active ? colors.primaryText : colors.text }}>
                            {l.name}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                </View>

                {/* Assignee Picker for Admin/Manager */}
                {isManager && cleanAgents.length > 0 ? (
                  <View style={{ gap: 6 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <UserCheck size={13} color={colors.textMuted} />
                      <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' }}>
                        {_t("Assign To")}
                      </Text>
                    </View>
                    <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                      {cleanAgents.map((ag) => {
                        const active = assignedAgent === ag;
                        return (
                          <TouchableOpacity
                            key={ag}
                            onPress={() => setAssignedAgent(ag)}
                            style={{
                              paddingHorizontal: 10,
                              paddingVertical: 6,
                              borderRadius: 8,
                              borderWidth: 1,
                              borderColor: active ? colors.primary : colors.border,
                              backgroundColor: active ? colors.primary : colors.card,
                            }}
                          >
                            <Text style={{ fontSize: 11, fontWeight: '700', color: active ? colors.primaryText : colors.text }}>
                              {ag}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </ScrollView>
                  </View>
                ) : null}
              </>
            ) : null}

            <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
              <Button title="Cancel" variant="outline" onPress={() => setModalOpen(false)} style={{ flex: 1 }} />
              <Button
                title={editingTask ? 'Save Changes' : 'Create Task'}
                onPress={handleSaveTask}
                loading={saving}
                style={{ flex: 1 }}
              />
            </View>
          </ScrollView>
        </Card>
      </KeyboardModal>
    </View>
  );
}
