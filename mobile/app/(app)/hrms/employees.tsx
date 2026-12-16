import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  FlatList,
  RefreshControl,
  TouchableOpacity,
  ScrollView,
  Linking,
} from 'react-native';
import {
  UserPlus,
  RefreshCw,
  Edit3,
  Phone,
  ChevronRight,
  Building2,
  MapPin,
  UserCheck,
  GitMerge,
  X,
} from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { apiFetch } from '../../../src/api/client';
import { useAuth } from '../../../src/context/AuthContext';
import { useTheme } from '../../../src/context/ThemeContext';
import { Card, Badge, Button, SearchBar, KeyboardModal } from '../../../src/components/ui/Primitives';
import { EMPLOYMENT_TYPES, getStatusTone } from '../../../src/constants/hrms';
import { EmployeeFormModal } from '../../../src/components/hrms/EmployeeFormModal';
import { EmployeeDetailModal } from '../../../src/components/hrms/EmployeeDetailModal';
import { confirmAction, notify } from '../../../src/utils/feedback';
import { getStorageItem, setStorageItem } from '../../../src/utils/storage';
import { useI18n } from '../../../src/i18n/I18nContext';

type StatusTab = 'All' | 'Active' | 'Probation' | 'Offboarded';

export default function HRMSEmployeesScreen() {
  const { t: _t } = useI18n();
  const router = useRouter();
  const { user, fetchUser } = useAuth();
  const { colors } = useTheme();
  const activeRole = String(user?.role || '').trim();
  const isAdmin = ['admin', 'manager', 'superadmin'].includes(activeRole.toLowerCase());

  const [employees, setEmployees] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [designations, setDesignations] = useState<any[]>([]);
  const [offices, setOffices] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);

  const [statusTab, setStatusTab] = useState<StatusTab>('All');
  const [deptFilter, setDeptFilter] = useState('All');
  const [officeFilter, setOfficeFilter] = useState('All');
  const [typeFilter, setTypeFilter] = useState('All');
  const [search, setSearch] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editingEmp, setEditingEmp] = useState<any>(null);
  const [detailEmp, setDetailEmp] = useState<any>(null);
  const [officePickEmp, setOfficePickEmp] = useState<any>(null);
  const [savingOfficeId, setSavingOfficeId] = useState(false);

  const [mergeOpen, setMergeOpen] = useState(false);
  const [mergeTargetId, setMergeTargetId] = useState('');
  const [mergeSourceId, setMergeSourceId] = useState('');
  const [merging, setMerging] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [eRes, dRes, desRes, oRes] = await Promise.all([
        apiFetch('/hrms/employees').catch(() => ({ success: false })),
        apiFetch('/hrms/departments').catch(() => ({ success: false })),
        apiFetch('/hrms/designations').catch(() => ({ success: false })),
        apiFetch('/hrms/offices').catch(() => ({ success: false })),
      ]);
      if (eRes?.success && Array.isArray(eRes.data)) setEmployees(eRes.data);
      if (dRes?.success && Array.isArray(dRes.data)) setDepartments(dRes.data);
      if (desRes?.success && Array.isArray(desRes.data)) setDesignations(desRes.data);
      if (oRes?.success && Array.isArray(oRes.data)) setOffices(oRes.data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSyncAndRefresh = async () => {
    if (!isAdmin) {
      loadAll();
      return;
    }
    setSyncing(true);
    try {
      const res = await apiFetch('/hrms/employees', {
        method: 'POST',
        body: JSON.stringify({ action: 'sync_users' }),
      });
      if (res?.success && Number(res.synced || 0) > 0) {
        notify(_t("Synced"), res.message || _t("Users synced to Employees."));
      }
    } catch {
      // Ignore sync warning and refresh list
    } finally {
      setSyncing(false);
      loadAll();
    }
  };

  const handleImpersonate = async (emp: any) => {
    if (!emp?.user_id) return;
    const fullName = `${emp.first_name || ''} ${emp.last_name || ''}`.trim();
    const ok = await confirmAction(
      _t("Impersonate Employee"),
      `Sign in as ${fullName} (${emp.user_role || 'Employee'})?`,
      'Impersonate'
    );
    if (!ok) return;

    try {
      const currentToken = await getStorageItem('crm_token');
      const res = await apiFetch('/users', {
        method: 'POST',
        body: JSON.stringify({ action: 'impersonate', user_id: emp.user_id }),
      });
      if (res?.success && res.token) {
        if (currentToken) {
          if (activeRole === 'Superadmin') {
            await setStorageItem('crm_superadmin_token', currentToken);
          } else {
            await setStorageItem('crm_tenant_admin_token', currentToken);
          }
        }
        await setStorageItem('crm_token', res.token);
        await fetchUser(res.token);
        setDetailEmp(null);
        notify(_t("Impersonating"), `Signed in as ${fullName}`);
        router.replace('/' as any);
      } else {
        notify(_t("Error"), res?.error || 'Failed to impersonate.');
      }
    } catch {
      notify(_t("Error"), _t("Network error during impersonation."));
    }
  };

  const duplicateGroups = useMemo(() => {
    const groupsMap = new Map<string, any[]>();
    for (const emp of employees) {
      const normName = `${emp.first_name || ''} ${emp.last_name || ''}`
        .trim()
        .replace(/\s+/g, ' ')
        .toLowerCase();
      if (!normName) continue;
      if (!groupsMap.has(normName)) groupsMap.set(normName, []);
      groupsMap.get(normName)!.push(emp);
    }
    const groups: { key: string; label: string; items: any[] }[] = [];
    for (const [key, list] of groupsMap.entries()) {
      if (list.length > 1) {
        const sorted = [...list].sort((a, b) => {
          const aScore = (a.user_id ? 2 : 0) + (a.status === 'Active' ? 1 : 0);
          const bScore = (b.user_id ? 2 : 0) + (b.status === 'Active' ? 1 : 0);
          if (bScore !== aScore) return bScore - aScore;
          return Number(a.id) - Number(b.id);
        });
        groups.push({ key, label: `${sorted[0].first_name || ''} ${sorted[0].last_name || ''}`.trim(), items: sorted });
      }
    }
    return groups;
  }, [employees]);

  const openMergeModal = (group?: { items: any[] }) => {
    if (group && group.items?.length >= 2) {
      setMergeTargetId(String(group.items[0].id));
      setMergeSourceId(String(group.items[1].id));
    } else if (duplicateGroups.length > 0) {
      setMergeTargetId(String(duplicateGroups[0].items[0].id));
      setMergeSourceId(String(duplicateGroups[0].items[1].id));
    } else {
      setMergeTargetId(employees[0] ? String(employees[0].id) : '');
      setMergeSourceId(employees[1] ? String(employees[1].id) : '');
    }
    setMergeOpen(true);
  };

  const handleConfirmMerge = async () => {
    if (!mergeTargetId || !mergeSourceId || mergeTargetId === mergeSourceId) {
      notify(_t("Error"), _t("Select two different employees to merge."));
      return;
    }
    const targetEmp = employees.find((x) => String(x.id) === mergeTargetId);
    const sourceEmp = employees.find((x) => String(x.id) === mergeSourceId);
    if (!targetEmp || !sourceEmp) return;

    const ok = await confirmAction(
      _t("Confirm Merge"),
      `Merge ${sourceEmp.first_name} ${sourceEmp.last_name} (${sourceEmp.emp_code}) into ${targetEmp.first_name} ${targetEmp.last_name} (${targetEmp.emp_code})? Attendance, leaves, payroll, GPS logs, and logins will move to ${targetEmp.emp_code}.`,
      'Merge',
      true
    );
    if (!ok) return;

    setMerging(true);
    try {
      const res = await apiFetch('/hrms/employees', {
        method: 'POST',
        body: JSON.stringify({
          action: 'merge',
          target_employee_id: Number(mergeTargetId),
          source_employee_id: Number(mergeSourceId),
        }),
      });
      if (res?.success) {
        notify(_t("Merged"), res.message || _t("Employees merged successfully."));
        setMergeOpen(false);
        loadAll();
      } else {
        notify(_t("Error"), res?.error || _t("Failed to merge employees."));
      }
    } catch {
      notify(_t("Error"), _t("Network error merging employees."));
    } finally {
      setMerging(false);
    }
  };

  const handleQuickAssignOffice = async (emp: any, nextOfficeId: number | null) => {
    setSavingOfficeId(true);
    try {
      const res = await apiFetch('/hrms/employees', {
        method: 'PUT',
        body: JSON.stringify({ id: emp.id, office_id: nextOfficeId }),
      });
      if (res?.success) {
        const chosen = offices.find((o) => Number(o.id) === nextOfficeId);
        setEmployees((prev) =>
          prev.map((row) =>
            row.id === emp.id
              ? { ...row, office_id: nextOfficeId, office_name: chosen ? chosen.name : null }
              : row
          )
        );
        setOfficePickEmp(null);
        notify(
          _t("Updated"),
          chosen ? `Assigned to ${chosen.name}` : _t("Removed office assignment.")
        );
      } else {
        notify(_t("Error"), res?.error || _t("Failed to update office."));
      }
    } catch {
      notify(_t("Error"), _t("Network error updating office."));
    } finally {
      setSavingOfficeId(false);
    }
  };

  const counts = useMemo(() => {
    const active = employees.filter((e) => e.status === 'Active').length;
    const probation = employees.filter((e) => e.status === 'Probation' || e.status === 'On Probation').length;
    const offboarded = employees.filter((e) => ['Resigned', 'Terminated'].includes(e.status)).length;
    const fullTime = employees.filter((e) => (e.employment_type || 'Full-time') === 'Full-time').length;
    const contract = employees.filter((e) => (e.employment_type || '').toLowerCase().includes('contract')).length;
    const unassignedOffice = employees.filter((e) => !e.office_id && e.status !== 'Terminated').length;
    return { all: employees.length, active, probation, offboarded, fullTime, contract, unassignedOffice };
  }, [employees]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter((e) => {
      if (statusTab === 'Active' && e.status !== 'Active') return false;
      if (statusTab === 'Probation' && e.status !== 'Probation' && e.status !== 'On Probation') return false;
      if (statusTab === 'Offboarded' && !['Resigned', 'Terminated'].includes(e.status)) return false;
      if (deptFilter !== 'All' && String(e.department_id) !== deptFilter) return false;
      if (officeFilter === 'Unassigned' && e.office_id) return false;
      if (officeFilter !== 'All' && officeFilter !== 'Unassigned' && String(e.office_id) !== officeFilter) return false;
      if (typeFilter !== 'All' && (e.employment_type || 'Full-time') !== typeFilter) return false;
      if (!q) return true;
      return `${e.first_name || ''} ${e.last_name || ''} ${e.emp_code || ''} ${e.email || ''} ${e.department_name || ''} ${e.designation_name || ''} ${e.office_name || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [employees, statusTab, deptFilter, officeFilter, typeFilter, search]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <FlatList
        data={filtered}
        keyExtractor={(e) => String(e.id)}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={loadAll} />}
        contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 32 }}
        ListHeaderComponent={
          <View style={{ gap: 12 }}>
            {/* Stitch #21 Header: HRMS Directory / Team + Add Employee CTA */}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 10.5, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase', color: colors.textSubtle }}>
                  {_t("HRMS Directory")}
                </Text>
                <Text style={{ fontSize: 22, fontWeight: '800', color: colors.text, letterSpacing: -0.5, marginTop: 2 }}>
                  {_t("Team")}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                {isAdmin && employees.length >= 2 ? (
                  <TouchableOpacity
                    activeOpacity={0.78}
                    onPress={() => openMergeModal()}
                    accessibilityLabel={_t("Merge Duplicates")}
                    style={{
                      height: 36,
                      paddingHorizontal: 10,
                      borderRadius: 10,
                      backgroundColor: duplicateGroups.length > 0 ? colors.warningBg : colors.card,
                      borderWidth: 1,
                      borderColor: duplicateGroups.length > 0 ? colors.warning : colors.border,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    <GitMerge size={14} color={duplicateGroups.length > 0 ? colors.warning : colors.text} />
                    {duplicateGroups.length > 0 ? (
                      <Text style={{ fontSize: 11, fontWeight: '800', color: colors.warning }}>
                        {duplicateGroups.length}
                      </Text>
                    ) : null}
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity
                  activeOpacity={0.78}
                  onPress={handleSyncAndRefresh}
                  disabled={syncing}
                  accessibilityLabel={_t("Sync")}
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 10,
                    backgroundColor: colors.card,
                    borderWidth: 1,
                    borderColor: colors.border,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <RefreshCw size={15} color={colors.text} />
                </TouchableOpacity>
                {isAdmin ? (
                  <Button
                    title={_t("Add Employee")}
                    style={{ height: 36, paddingHorizontal: 13, backgroundColor: colors.accent }}
                    icon={<UserPlus size={14} color="#ffffff" />}
                    onPress={() => {
                      setEditingEmp(null);
                      setFormOpen(true);
                    }}
                  />
                ) : null}
              </View>
            </View>

            {/* 3-Column Headcount Summary Strip with Bauhaus Accent Bars */}
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Card accentColor={colors.text} style={{ flex: 1, paddingVertical: 11, paddingHorizontal: 10, gap: 2 }}>
                <Text style={{ fontSize: 10.5, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' }}>{_t("Total")}</Text>
                <Text style={{ fontSize: 21, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] }}>{counts.all}</Text>
              </Card>
              <Card accentColor={colors.accent} style={{ flex: 1, paddingVertical: 11, paddingHorizontal: 10, gap: 2 }}>
                <Text style={{ fontSize: 10.5, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' }}>{_t("Full-Time")}</Text>
                <Text style={{ fontSize: 21, fontWeight: '800', color: colors.accent, fontVariant: ['tabular-nums'] }}>{counts.fullTime}</Text>
              </Card>
              <Card accentColor={colors.danger} style={{ flex: 1, paddingVertical: 11, paddingHorizontal: 10, gap: 2 }}>
                <Text style={{ fontSize: 10.5, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' }}>{_t("Contract")}</Text>
                <Text style={{ fontSize: 21, fontWeight: '800', color: colors.danger, fontVariant: ['tabular-nums'] }}>{counts.contract}</Text>
              </Card>
            </View>

            {/* Voice-Enabled Search Bar */}
            <SearchBar
              value={search}
              onChangeText={setSearch}
              placeholder={_t("Search name, ID, or role...")}
              speechFieldId="team-dir-search"
            />

            {/* Filter Chips Row 1: Status */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7 }}>
              {(
                [
                  { id: 'All', label: `${_t("All")} (${counts.all})` },
                  { id: 'Active', label: `${_t("Active")} (${counts.active})` },
                  { id: 'Probation', label: `${_t("Probation")} (${counts.probation})` },
                  { id: 'Offboarded', label: `${_t("Offboarded")} (${counts.offboarded})` },
                ] as { id: StatusTab; label: string }[]
              ).map((tab) => {
                const active = statusTab === tab.id;
                return (
                  <TouchableOpacity
                    key={tab.id}
                    activeOpacity={0.8}
                    onPress={() => setStatusTab(tab.id)}
                    style={{
                      paddingHorizontal: 13,
                      paddingVertical: 7,
                      borderRadius: 999,
                      backgroundColor: active ? colors.text : colors.card,
                      borderWidth: 1,
                      borderColor: active ? colors.text : colors.border,
                    }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '700', color: active ? colors.bg : colors.textMuted }}>
                      {tab.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {/* Office Filters */}
            {offices.length > 0 || counts.unassignedOffice > 0 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                <Button
                  title={_t("All Offices")}
                  variant={officeFilter === 'All' ? 'primary' : 'outline'}
                  style={{ height: 28, paddingHorizontal: 10 }}
                  onPress={() => setOfficeFilter('All')}
                />
                {counts.unassignedOffice > 0 ? (
                  <Button
                    title={`${_t("Unassigned")} (${counts.unassignedOffice})`}
                    variant={officeFilter === 'Unassigned' ? 'primary' : 'outline'}
                    style={{ height: 28, paddingHorizontal: 10 }}
                    onPress={() => setOfficeFilter('Unassigned')}
                  />
                ) : null}
                {offices.map((o) => (
                  <Button
                    key={`off-${o.id}`}
                    title={o.name}
                    variant={officeFilter === String(o.id) ? 'primary' : 'outline'}
                    style={{ height: 28, paddingHorizontal: 10 }}
                    onPress={() => setOfficeFilter(String(o.id))}
                  />
                ))}
              </ScrollView>
            ) : null}

            {/* Department & Employment Type Filters */}
            {departments.length > 0 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                <Button
                  title={_t("All Depts")}
                  variant={deptFilter === 'All' ? 'primary' : 'outline'}
                  style={{ height: 28, paddingHorizontal: 10 }}
                  onPress={() => setDeptFilter('All')}
                />
                {departments.map((d) => (
                  <Button
                    key={d.id}
                    title={d.name}
                    variant={deptFilter === String(d.id) ? 'primary' : 'outline'}
                    style={{ height: 28, paddingHorizontal: 10 }}
                    onPress={() => setDeptFilter(String(d.id))}
                  />
                ))}
              </ScrollView>
            ) : null}

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {['All', ...EMPLOYMENT_TYPES].map((et) => (
                <Button
                  key={et}
                  title={et === 'All' ? _t("All Types") : et}
                  variant={typeFilter === et ? 'primary' : 'outline'}
                  style={{ height: 28, paddingHorizontal: 10 }}
                  onPress={() => setTypeFilter(et)}
                />
              ))}
            </ScrollView>
          </View>
        }
        ListEmptyComponent={
          <Card>
            <Text style={{ textAlign: 'center', fontSize: 13, color: colors.textMuted, paddingVertical: 24 }}>
              {_t("No matching employees")}
            </Text>
          </Card>
        }
        renderItem={({ item }) => (
          <Card style={{ gap: 10, padding: 14 }}>
            <TouchableOpacity onPress={() => setDetailEmp(item)} activeOpacity={0.82} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View
                style={{
                  width: 48,
                  height: 48,
                  borderRadius: 12,
                  backgroundColor: colors.cardMuted,
                  borderWidth: 1,
                  borderColor: colors.border,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text style={{ fontSize: 15, fontWeight: '800', color: colors.accent }}>
                  {`${(item.first_name || '').charAt(0)}${(item.last_name || '').charAt(0)}`.toUpperCase() || 'E'}
                </Text>
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text }} numberOfLines={1}>
                    {item.first_name} {item.last_name}
                  </Text>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textSubtle, fontVariant: ['tabular-nums'] }}>
                    {item.emp_code}
                  </Text>
                </View>
                <Text style={{ fontSize: 12, color: colors.textMuted }} numberOfLines={1}>
                  {item.designation_name || 'Staff'}
                </Text>
              </View>
              <Badge
                label={item.status || 'Active'}
                tone={item.status === 'Active' ? 'accent' : getStatusTone(item.status)}
              />
            </TouchableOpacity>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Building2 size={12} color={colors.textSubtle} />
                <Text style={{ fontSize: 11.5, color: colors.textMuted }}>{item.department_name || _t("Unassigned")}</Text>
              </View>
              {isAdmin && offices.length > 0 ? (
                <TouchableOpacity
                  activeOpacity={0.75}
                  onPress={() => setOfficePickEmp(item)}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    paddingHorizontal: 8,
                    paddingVertical: 3,
                    borderRadius: 8,
                    backgroundColor: item.office_name ? colors.accentBg : colors.warningBg,
                    borderWidth: 1,
                    borderColor: item.office_name ? colors.border : colors.warning,
                  }}
                >
                  <MapPin size={11} color={item.office_name ? colors.accent : colors.warning} />
                  <Text style={{ fontSize: 11, fontWeight: '700', color: item.office_name ? colors.accent : colors.warning }}>
                    {item.office_name || _t("Assign Office")}
                  </Text>
                </TouchableOpacity>
              ) : item.office_name || item.work_location || item.city ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <MapPin size={12} color={colors.accent} />
                  <Text style={{ fontSize: 11.5, color: colors.textMuted }}>{item.office_name || item.work_location || item.city}</Text>
                </View>
              ) : offices.length > 0 ? (
                <Badge label={_t("No Office Assigned")} tone="warning" />
              ) : null}
            </View>

            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.borderSubtle }}>
              <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', flex: 1 }}>
                <Badge label={item.employment_type || 'Full-time'} tone="neutral" />
                {item.user_id ? (
                  Number(item.user_is_active ?? 1) === 0 ? (
                    <Badge label={_t("Login Disabled")} tone="danger" />
                  ) : (
                    <Badge label={`Login: ${item.user_role || 'Employee'}`} tone="info" />
                  )
                ) : (
                  <Badge label={_t("HR Only")} tone="neutral" />
                )}
                {Array.isArray(item.user_apps) && item.user_apps.length > 0 ? (
                  <Badge label={item.user_apps.map((a: string) => a.toUpperCase()).join(' · ')} tone="neutral" />
                ) : null}
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                {isAdmin && item.user_id && Number(item.user_id) !== Number(user?.id) && Number(item.user_is_active ?? 1) !== 0 ? (
                  <TouchableOpacity
                    activeOpacity={0.78}
                    onPress={() => handleImpersonate(item)}
                    accessibilityLabel={_t("Impersonate")}
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: 10,
                      backgroundColor: colors.cardMuted,
                      borderWidth: 1,
                      borderColor: colors.border,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <UserCheck size={15} color={colors.accent} />
                  </TouchableOpacity>
                ) : null}
                {item.phone ? (
                  <TouchableOpacity
                    activeOpacity={0.78}
                    onPress={() => Linking.openURL(`tel:${item.phone}`).catch(() => {})}
                    accessibilityLabel={_t("Call")}
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: 10,
                      backgroundColor: colors.accentBg,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Phone size={15} color={colors.accent} />
                  </TouchableOpacity>
                ) : null}
                {isAdmin ? (
                  <TouchableOpacity
                    activeOpacity={0.78}
                    onPress={() => {
                      setEditingEmp(item);
                      setFormOpen(true);
                    }}
                    accessibilityLabel={_t("Edit")}
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: 10,
                      backgroundColor: colors.cardMuted,
                      borderWidth: 1,
                      borderColor: colors.border,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Edit3 size={15} color={colors.text} />
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity
                  activeOpacity={0.78}
                  onPress={() => setDetailEmp(item)}
                  accessibilityLabel={_t("Profile")}
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 10,
                    backgroundColor: colors.cardMuted,
                    borderWidth: 1,
                    borderColor: colors.border,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <ChevronRight size={17} color={colors.text} />
                </TouchableOpacity>
              </View>
            </View>
          </Card>
        )}
      />

      <EmployeeFormModal
        visible={formOpen}
        employee={editingEmp}
        departments={departments}
        designations={designations}
        offices={offices}
        managers={employees}
        onClose={() => {
          setFormOpen(false);
          setEditingEmp(null);
        }}
        onSaved={() => {
          setFormOpen(false);
          setEditingEmp(null);
          loadAll();
        }}
      />

      <EmployeeDetailModal
        visible={Boolean(detailEmp)}
        employee={detailEmp}
        departments={departments}
        designations={designations}
        employees={employees}
        isAdmin={isAdmin}
        onClose={() => setDetailEmp(null)}
        onImpersonate={handleImpersonate}
        onEdit={async (emp) => {
          setDetailEmp(null);
          // Fetch full record so bank details are populated in Edit modal
          try {
            const fullRes = await apiFetch(`/hrms/employees?id=${emp.id}`);
            setEditingEmp(fullRes?.success && fullRes.data ? fullRes.data : emp);
          } catch {
            setEditingEmp(emp);
          }
          setFormOpen(true);
        }}
        onRefreshList={loadAll}
      />

      <KeyboardModal visible={mergeOpen} onRequestClose={() => setMergeOpen(false)}>
        <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '90%', paddingBottom: 20, gap: 12 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>
                {_t("Map & Merge Duplicates")}
              </Text>
              <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 2 }}>
                {_t("Consolidate duplicate employee or login records safely into one primary employee.")}
              </Text>
            </View>
            <TouchableOpacity onPress={() => setMergeOpen(false)}>
              <X size={20} color={colors.textMuted} />
            </TouchableOpacity>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 14, paddingBottom: 8 }}>
            {duplicateGroups.length > 0 ? (
              <View style={{ gap: 6 }}>
                <Text style={{ fontSize: 11, fontWeight: '800', color: colors.warning, textTransform: 'uppercase' }}>
                  {_t("Detected Duplicate Groups")} ({duplicateGroups.length})
                </Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                  {duplicateGroups.map((g) => (
                    <Button
                      key={g.key}
                      title={`${g.label} (${g.items.map((x) => x.emp_code).join(' / ')})`}
                      variant="outline"
                      style={{ height: 32, paddingHorizontal: 10 }}
                      onPress={() => {
                        setMergeTargetId(String(g.items[0].id));
                        setMergeSourceId(String(g.items[1].id));
                      }}
                    />
                  ))}
                </ScrollView>
              </View>
            ) : null}

            <View style={{ gap: 6 }}>
              <Text style={{ fontSize: 11, fontWeight: '800', color: colors.success, textTransform: 'uppercase' }}>
                {_t("Keep Primary Employee")}
              </Text>
              <ScrollView style={{ maxHeight: 150 }} nestedScrollEnabled>
                <View style={{ gap: 6 }}>
                  {employees.map((emp) => {
                    const selected = mergeTargetId === String(emp.id);
                    return (
                      <TouchableOpacity
                        key={`t-${emp.id}`}
                        onPress={() => setMergeTargetId(String(emp.id))}
                        style={{
                          padding: 10,
                          borderRadius: 10,
                          borderWidth: 1,
                          borderColor: selected ? colors.success : colors.border,
                          backgroundColor: selected ? colors.successBg : colors.card,
                        }}
                      >
                        <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.text }}>
                          {emp.first_name} {emp.last_name} ({emp.emp_code})
                        </Text>
                        <Text style={{ fontSize: 11, color: colors.textMuted }}>
                          {emp.email || _t("No email")} • {emp.user_id ? (emp.user_role || 'Active') : _t('HR Only')}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </ScrollView>
            </View>

            <View style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 11, fontWeight: '800', color: colors.danger, textTransform: 'uppercase' }}>
                  {_t("Duplicate to Merge & Remove")}
                </Text>
                <TouchableOpacity
                  onPress={() => {
                    const prev = mergeTargetId;
                    setMergeTargetId(mergeSourceId);
                    setMergeSourceId(prev);
                  }}
                >
                  <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.accent }}>{_t("Swap")}</Text>
                </TouchableOpacity>
              </View>
              <ScrollView style={{ maxHeight: 150 }} nestedScrollEnabled>
                <View style={{ gap: 6 }}>
                  {employees.map((emp) => {
                    const selected = mergeSourceId === String(emp.id);
                    return (
                      <TouchableOpacity
                        key={`s-${emp.id}`}
                        onPress={() => setMergeSourceId(String(emp.id))}
                        style={{
                          padding: 10,
                          borderRadius: 10,
                          borderWidth: 1,
                          borderColor: selected ? colors.danger : colors.border,
                          backgroundColor: selected ? colors.dangerBg : colors.card,
                        }}
                      >
                        <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.text }}>
                          {emp.first_name} {emp.last_name} ({emp.emp_code})
                        </Text>
                        <Text style={{ fontSize: 11, color: colors.textMuted }}>
                          {emp.email || _t("No email")} • {emp.user_id ? (emp.user_role || 'Active') : _t('HR Only')}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </ScrollView>
            </View>
          </ScrollView>

          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button title={_t("Cancel")} variant="outline" style={{ flex: 1 }} onPress={() => setMergeOpen(false)} />
            <Button
              title={merging ? _t("Merging...") : _t("Merge into Primary")}
              style={{ flex: 1 }}
              loading={merging}
              disabled={!mergeTargetId || !mergeSourceId || mergeTargetId === mergeSourceId}
              onPress={handleConfirmMerge}
            />
          </View>
        </Card>
      </KeyboardModal>

      <KeyboardModal visible={Boolean(officePickEmp)} onRequestClose={() => setOfficePickEmp(null)}>
        <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '75%', paddingBottom: 20, gap: 12 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View>
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>
                {_t("Assign Office")}
              </Text>
              {officePickEmp ? (
                <Text style={{ fontSize: 12, color: colors.textMuted }}>
                  {officePickEmp.first_name} {officePickEmp.last_name} ({officePickEmp.emp_code})
                </Text>
              ) : null}
            </View>
            <TouchableOpacity onPress={() => setOfficePickEmp(null)}>
              <X size={20} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={{ gap: 8 }}>
            {offices.map((o) => {
              const selected = Number(officePickEmp?.office_id) === Number(o.id);
              return (
                <TouchableOpacity
                  key={o.id}
                  disabled={savingOfficeId}
                  onPress={() => officePickEmp && handleQuickAssignOffice(officePickEmp, Number(o.id))}
                  style={{
                    padding: 12,
                    borderRadius: 10,
                    borderWidth: 1,
                    borderColor: selected ? colors.accent : colors.border,
                    backgroundColor: selected ? colors.accentBg : colors.card,
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 13.5, fontWeight: '700', color: colors.text }}>{o.name}</Text>
                    {o.city || o.address ? (
                      <Text style={{ fontSize: 11, color: colors.textMuted }} numberOfLines={1}>
                        {o.city || o.address}
                      </Text>
                    ) : null}
                  </View>
                  {selected ? <Badge label={_t("Current")} tone="info" /> : null}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
          {officePickEmp?.office_id ? (
            <Button
              title={_t("Clear Office Assignment")}
              variant="outline"
              disabled={savingOfficeId}
              onPress={() => officePickEmp && handleQuickAssignOffice(officePickEmp, null)}
            />
          ) : null}
        </Card>
      </KeyboardModal>
    </View>
  );
}
