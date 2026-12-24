import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
} from 'react-native';
import {
  Laptop,
  CheckCircle2,
  Package,
  Wrench,
  Plus,
  Edit2,
  Trash2,
  Eye,
  UserCheck,
  RotateCcw,
  X,
  ArrowLeft,
  Smartphone,
  Monitor,
} from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { apiFetch } from '../../../src/api/client';
import { useAuth } from '../../../src/context/AuthContext';
import { useTheme } from '../../../src/context/ThemeContext';
import { Card, Badge, Button, FieldInput, KeyboardModal, SearchBar } from '../../../src/components/ui/Primitives';
import { DatePickerField } from '../../../src/components/ui/DateTimePickerField';
import {
  ASSET_CATEGORIES,
  ASSET_CONDITIONS,
  ASSET_STATUSES,
  getLocalDateString,
  getStatusTone,
} from '../../../src/constants/hrms';
import { confirmAction, notify } from '../../../src/utils/feedback';
import { useI18n } from '../../../src/i18n/I18nContext';

export default function HRMSAssetsScreen() {
  const { t: _t } = useI18n();
  const router = useRouter();
  const { user } = useAuth();
  const { colors } = useTheme();
  const isAdmin = ['Admin', 'Manager', 'Superadmin'].includes(user?.role || '');

  const [assets, setAssets] = useState<any[]>([]);
  const [stats, setStats] = useState<any>({});
  const [employees, setEmployees] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');

  // Modals
  const [assetModalOpen, setAssetModalOpen] = useState(false);
  const [editingAsset, setEditingAsset] = useState<any>(null);
  const [assetForm, setAssetForm] = useState({
    asset_code: '',
    category: 'Laptop',
    brand_model: '',
    serial_number: '',
    location: 'Head Office',
    purchase_date: '',
    purchase_cost: '',
    warranty_end_date: '',
    amc_details: '',
    asset_condition: 'Good',
    status: 'Available',
  });

  const [assignAsset, setAssignAsset] = useState<any>(null);
  const [assignForm, setAssignForm] = useState({
    employee_id: '',
    assigned_date: getLocalDateString(),
    expected_return_date: '',
    assignment_condition: 'Good',
    notes: '',
  });

  const [returnTarget, setReturnTarget] = useState<{ asset: any; assignmentId: number } | null>(null);
  const [returnForm, setReturnForm] = useState({
    actual_return_date: getLocalDateString(),
    return_condition: 'Good',
    notes: '',
  });

  const [detailAsset, setDetailAsset] = useState<any>(null);
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      if (!isAdmin) {
        const res = await apiFetch('/hrms/assets?employee_id=me');
        if (res.success && Array.isArray(res.data)) setAssets(res.data);
        return;
      }

      const qsParts: string[] = [];
      if (search.trim()) qsParts.push(`search=${encodeURIComponent(search.trim())}`);
      if (categoryFilter !== 'All') qsParts.push(`category=${encodeURIComponent(categoryFilter)}`);
      if (statusFilter !== 'All') qsParts.push(`status=${encodeURIComponent(statusFilter)}`);
      const listUrl = qsParts.length > 0 ? `/hrms/assets?${qsParts.join('&')}` : '/hrms/assets';

      const [aRes, sRes, eRes] = await Promise.all([
        apiFetch(listUrl).catch(() => ({ success: false })),
        apiFetch('/hrms/assets?action=stats').catch(() => ({ success: false })),
        apiFetch('/hrms/employees?status=Active').catch(() => ({ success: false })),
      ]);
      if (aRes?.success && Array.isArray(aRes.data)) setAssets(aRes.data);
      if (sRes?.success && sRes.data) setStats(sRes.data);
      if (eRes?.success && Array.isArray(eRes.data)) setEmployees(eRes.data);
    } finally {
      setLoading(false);
    }
  }, [isAdmin, search, categoryFilter, statusFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleAcknowledge = async (assignmentId: number) => {
    const res = await apiFetch('/hrms/assets?action=acknowledge', {
      method: 'PUT',
      body: JSON.stringify({ assignment_id: assignmentId }),
    });
    if (res.success) {
      notify(_t("Acknowledged"), _t("Receipt confirmed."));
      loadData();
    } else {
      notify(_t("Error"), res.error || 'Could not acknowledge.');
    }
  };

  const openAddAsset = () => {
    setEditingAsset(null);
    setAssetForm({
      asset_code: '',
      category: 'Laptop',
      brand_model: '',
      serial_number: '',
      location: 'Head Office',
      purchase_date: '',
      purchase_cost: '',
      warranty_end_date: '',
      amc_details: '',
      asset_condition: 'Good',
      status: 'Available',
    });
    setAssetModalOpen(true);
  };

  const openEditAsset = (a: any) => {
    setEditingAsset(a);
    setAssetForm({
      asset_code: a.asset_code || '',
      category: a.category || 'Laptop',
      brand_model: a.brand_model || '',
      serial_number: a.serial_number || '',
      location: a.location || 'Head Office',
      purchase_date: a.purchase_date || '',
      purchase_cost: a.purchase_cost ? String(a.purchase_cost) : '',
      warranty_end_date: a.warranty_end_date || '',
      amc_details: a.amc_details || '',
      asset_condition: a.asset_condition || 'Good',
      status: a.status || 'Available',
    });
    setAssetModalOpen(true);
  };

  const handleSaveAsset = async () => {
    if (!assetForm.brand_model.trim()) {
      notify(_t("Validation"), _t("Brand & Model is required."));
      return;
    }
    setSaving(true);
    try {
      const isEdit = Boolean(editingAsset?.id);
      const res = await apiFetch('/hrms/assets', {
        method: isEdit ? 'PUT' : 'POST',
        body: JSON.stringify({
          ...(isEdit ? { id: editingAsset.id } : {}),
          ...assetForm,
          brand_model: assetForm.brand_model.trim(),
        }),
      });
      if (res.success) {
        notify(_t("Saved"), res.message || 'Asset saved.');
        setAssetModalOpen(false);
        loadData();
      } else {
        notify(_t("Error"), res.error || 'Failed to save asset.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleAssignSubmit = async () => {
    if (!assignAsset?.id || !assignForm.employee_id) {
      notify(_t("Validation"), _t("Please select an employee."));
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch('/hrms/assets?action=assign', {
        method: 'POST',
        body: JSON.stringify({
          asset_id: assignAsset.id,
          employee_id: Number(assignForm.employee_id),
          assigned_date: assignForm.assigned_date || getLocalDateString(),
          expected_return_date: assignForm.expected_return_date.trim() || null,
          assignment_condition: assignForm.assignment_condition,
          notes: assignForm.notes.trim(),
        }),
      });
      if (res.success) {
        notify(_t("Assigned"), res.message || 'Asset allocated.');
        setAssignAsset(null);
        loadData();
      } else {
        notify(_t("Error"), res.error || 'Could not assign asset.');
      }
    } finally {
      setSaving(false);
    }
  };

  const openReturnModal = async (asset: any) => {
    const res = await apiFetch(`/hrms/assets?id=${asset.id}`);
    const hist: any[] = res?.success && Array.isArray(res.data?.assignment_history) ? res.data.assignment_history : [];
    const activeAssign = hist.find((h) => !h.actual_return_date);
    if (!activeAssign?.id) {
      notify(_t("Not Found"), _t("No active assignment record found for this asset."));
      return;
    }
    setReturnForm({
      actual_return_date: getLocalDateString(),
      return_condition: 'Good',
      notes: '',
    });
    setReturnTarget({ asset, assignmentId: activeAssign.id });
  };

  const handleReturnSubmit = async () => {
    if (!returnTarget) return;
    setSaving(true);
    try {
      const res = await apiFetch('/hrms/assets?action=return', {
        method: 'PUT',
        body: JSON.stringify({
          assignment_id: returnTarget.assignmentId,
          actual_return_date: returnForm.actual_return_date || getLocalDateString(),
          return_condition: returnForm.return_condition,
          notes: returnForm.notes.trim(),
        }),
      });
      if (res.success) {
        notify(_t("Returned"), res.message || 'Asset checked back into stock.');
        setReturnTarget(null);
        loadData();
      } else {
        notify(_t("Error"), res.error || 'Could not process return.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleViewDetails = async (asset: any) => {
    const res = await apiFetch(`/hrms/assets?id=${asset.id}`);
    setDetailAsset(res?.success && res.data ? res.data : asset);
  };

  const handleDeleteAsset = async (asset: any) => {
    const ok = await confirmAction(_t("Delete Asset"), `Remove "${asset.brand_model}" (${asset.asset_code})?`, 'Delete', true);
    if (!ok) return;
    const res = await apiFetch(`/hrms/assets?id=${asset.id}`, { method: 'DELETE' });
    if (res.success) {
      notify(_t("Deleted"), _t("Asset removed."));
      loadData();
    } else {
      notify(_t("Blocked"), res.error || 'Cannot delete asset.');
    }
  };

  // ESS SELF-SERVICE VIEW
  if (!isAdmin) {
    return (
      <ScrollView keyboardShouldPersistTaps="handled"
        style={{ flex: 1, backgroundColor: colors.bg }}
        contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 32 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={loadData} />}
      >
        <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text }}>{_t("My Allocated IT Assets")}</Text>
        {assets.length === 0 ? (
          <Card>
            <Text style={{ textAlign: 'center', fontSize: 13, color: colors.textMuted, paddingVertical: 24 }}>
              {_t("No IT hardware is currently allocated to your account.")}
            </Text>
          </Card>
        ) : (
          assets.map((item) => (
            <Card key={String(item.id)} style={{ gap: 8 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>
                    {item.brand_model || item.asset_code}
                  </Text>
                  <Text style={{ fontSize: 11, color: colors.textMuted }}>
                    {item.asset_code} • {item.category} {_t("• SN:")} {item.serial_number || '—'}
                  </Text>
                </View>
                <Badge
                  label={item.actual_return_date ? 'Returned' : item.ack_status || 'Pending'}
                  tone={item.actual_return_date ? 'neutral' : getStatusTone(item.ack_status || 'Pending')}
                />
              </View>
              <Text style={{ fontSize: 11, color: colors.textSubtle }}>
                {_t("Assigned:")} {item.assigned_date || '—'} {_t("• Location:")} {item.location || 'HQ'}
              </Text>
              {!item.actual_return_date && item.ack_status !== 'Acknowledged' ? (
                <Button title={_t("Acknowledge Receipt")} onPress={() => handleAcknowledge(item.id)} />
              ) : null}
            </Card>
          ))
        )}
      </ScrollView>
    );
  }

  const renderAssetCategoryIcon = (cat?: string) => {
    const lower = (cat || '').toLowerCase();
    if (lower.includes('phone') || lower.includes('mobile') || lower.includes('tablet')) {
      return <Smartphone size={18} color={colors.accent} />;
    }
    if (lower.includes('monitor') || lower.includes('desktop')) {
      return <Monitor size={18} color={colors.text} />;
    }
    if (lower.includes('laptop')) {
      return <Laptop size={18} color={colors.accent} />;
    }
    return <Package size={18} color={colors.textMuted} />;
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 36 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={loadData} />}
      >
        {/* Stitch #24 Context Header: <- More | Asset Management | + Add */}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <TouchableOpacity
            activeOpacity={0.75}
            onPress={() => router.push('/(app)/more' as any)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 4 }}
          >
            <ArrowLeft size={16} color={colors.accent} />
            <Text style={{ fontSize: 13, fontWeight: '700', color: colors.accent }}>{_t("More")}</Text>
          </TouchableOpacity>
          <Text style={{ fontSize: 17, fontWeight: '800', color: colors.text, flex: 1, textAlign: 'center' }} numberOfLines={1}>
            {_t("Asset Management")}
          </Text>
          <Button
            title={_t("Add")}
            style={{ height: 34, paddingHorizontal: 12, backgroundColor: colors.accent }}
            icon={<Plus size={14} color="#ffffff" />}
            onPress={openAddAsset}
          />
        </View>

        {/* 4-Cell Inventory Summary Strip (Stitch #24) */}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Card style={{ flex: 1, paddingVertical: 10, paddingHorizontal: 8, gap: 2 }}>
            <Text style={{ fontSize: 10, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' }}>{_t("Total")}</Text>
            <Text style={{ fontSize: 19, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] }}>
              {stats.total_assets ?? assets.length}
            </Text>
          </Card>
          <Card accentColor={colors.accent} style={{ flex: 1, paddingVertical: 10, paddingHorizontal: 8, gap: 2 }}>
            <Text style={{ fontSize: 10, fontWeight: '700', color: colors.accent, textTransform: 'uppercase' }}>{_t("Assigned")}</Text>
            <Text style={{ fontSize: 19, fontWeight: '800', color: colors.accent, fontVariant: ['tabular-nums'] }}>
              {stats.assigned_assets ?? 0}
            </Text>
          </Card>
          <Card style={{ flex: 1, paddingVertical: 10, paddingHorizontal: 8, gap: 2 }}>
            <Text style={{ fontSize: 10, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' }}>{_t("Available")}</Text>
            <Text style={{ fontSize: 19, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] }}>
              {stats.available_assets ?? 0}
            </Text>
          </Card>
          <Card accentColor={colors.danger} style={{ flex: 1, paddingVertical: 10, paddingHorizontal: 8, gap: 2 }}>
            <Text style={{ fontSize: 10, fontWeight: '700', color: colors.danger, textTransform: 'uppercase' }}>{_t("Maint.")}</Text>
            <Text style={{ fontSize: 19, fontWeight: '800', color: colors.danger, fontVariant: ['tabular-nums'] }}>
              {stats.under_repair_assets ?? 0}
            </Text>
          </Card>
        </View>

        {/* Voice Search Bar */}
        <SearchBar
          value={search}
          onChangeText={setSearch}
          placeholder={_t("Search asset ID, model, or assignee...")}
          speechFieldId="assets-admin-search"
        />

        {/* Status Chips */}
        <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7 }}>
          {['All', ...ASSET_STATUSES].map((st) => {
            const active = statusFilter === st;
            return (
              <TouchableOpacity
                key={st}
                activeOpacity={0.8}
                onPress={() => setStatusFilter(st)}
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
                  {_t(st)}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Category Filter Chips */}
        <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          {['All', ...ASSET_CATEGORIES].map((cat) => (
            <Button
              key={cat}
              title={cat === 'All' ? _t("All Categories") : cat}
              variant={categoryFilter === cat ? 'primary' : 'outline'}
              style={{ height: 28, paddingHorizontal: 10 }}
              onPress={() => setCategoryFilter(cat)}
            />
          ))}
        </ScrollView>

        {assets.length === 0 ? (
          <Card>
            <Text style={{ textAlign: 'center', fontSize: 13, color: colors.textMuted, paddingVertical: 20 }}>
              {_t("No IT assets match the selected filters.")}
            </Text>
          </Card>
        ) : (
          assets.map((item) => {
            const isAssigned = item.status === 'Assigned';
            const isRepair = item.status === 'Under Repair';
            return (
              <Card key={String(item.id)} style={{ gap: 10, padding: 14 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 11 }}>
                  <View
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 10,
                      backgroundColor: colors.cardMuted,
                      borderWidth: 1,
                      borderColor: colors.borderSubtle,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {renderAssetCategoryIcon(item.category)}
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                      <Text style={{ fontSize: 11.5, fontWeight: '800', color: colors.textSubtle, fontVariant: ['tabular-nums'] }}>
                        {item.asset_code}
                      </Text>
                      <Badge
                        label={item.status || 'Available'}
                        tone={isAssigned ? 'accent' : isRepair ? 'danger' : 'neutral'}
                      />
                    </View>
                    <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text, marginTop: 2 }} numberOfLines={1}>
                      {item.brand_model || item.asset_code}
                    </Text>
                    <Text style={{ fontSize: 11.5, color: colors.textMuted, marginTop: 1 }} numberOfLines={1}>
                      {item.category} • {item.location || 'HQ'} {item.serial_number ? `• SN: ${item.serial_number}` : ''}
                    </Text>
                  </View>
                </View>

                {/* Status / Assignee Sub-bar */}
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                    borderRadius: 10,
                    backgroundColor: colors.cardMuted,
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                    {isAssigned ? (
                      <UserCheck size={13} color={colors.accent} />
                    ) : isRepair ? (
                      <Wrench size={13} color={colors.danger} />
                    ) : (
                      <Package size={13} color={colors.textMuted} />
                    )}
                    <Text style={{ fontSize: 12, fontWeight: '600', color: colors.textMuted }} numberOfLines={1}>
                      {item.assigned_employee_name
                        ? item.assigned_employee_name
                        : isRepair
                        ? _t("IT Repair Queue")
                        : _t("Ready in central stock")}
                    </Text>
                  </View>
                  {item.assigned_employee_name ? (
                    <Badge label={item.ack_status || 'Pending Ack'} tone={getStatusTone(item.ack_status || 'Pending')} />
                  ) : null}
                </View>

                <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                  <Button
                    title={_t("Details")}
                    variant="outline"
                    style={{ height: 32, paddingHorizontal: 10 }}
                    icon={<Eye size={12} color={colors.text} />}
                    onPress={() => handleViewDetails(item)}
                  />
                  {item.status === 'Available' ? (
                    <Button
                      title={_t("Assign")}
                      style={{ height: 32, paddingHorizontal: 12, backgroundColor: colors.accent }}
                      icon={<UserCheck size={12} color="#ffffff" />}
                      onPress={() => {
                        setAssignForm({
                          employee_id: employees[0]?.id ? String(employees[0].id) : '',
                          assigned_date: getLocalDateString(),
                          expected_return_date: '',
                          assignment_condition: item.asset_condition || 'Good',
                          notes: '',
                        });
                        setAssignAsset(item);
                      }}
                    />
                  ) : null}
                  {item.status === 'Assigned' ? (
                    <Button
                      title={_t("Return")}
                      variant="outline"
                      style={{ height: 32, paddingHorizontal: 10 }}
                      icon={<RotateCcw size={12} color={colors.warning} />}
                      onPress={() => openReturnModal(item)}
                    />
                  ) : null}
                  <Button
                    title={_t("Edit")}
                    variant="outline"
                    style={{ height: 32, paddingHorizontal: 10 }}
                    icon={<Edit2 size={12} color={colors.text} />}
                    onPress={() => openEditAsset(item)}
                  />
                  {item.status !== 'Assigned' ? (
                    <TouchableOpacity onPress={() => handleDeleteAsset(item)} style={{ padding: 6 }}>
                      <Trash2 size={15} color={colors.danger} />
                    </TouchableOpacity>
                  ) : null}
                </View>
              </Card>
            );
          })
        )}
      </ScrollView>

      {/* Add / Edit Asset Modal */}
      <KeyboardModal visible={assetModalOpen} onRequestClose={() => setAssetModalOpen(false)}>
          <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '92%', paddingBottom: 24, gap: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>
                {editingAsset ? _t("Edit IT Asset") : _t("Register IT Asset")}
              </Text>
              <TouchableOpacity onPress={() => setAssetModalOpen(false)}>
                <X size={20} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10, paddingBottom: 16 }}>
              <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {ASSET_CATEGORIES.map((cat) => (
                  <Button
                    key={cat}
                    title={cat}
                    variant={assetForm.category === cat ? 'primary' : 'outline'}
                    style={{ height: 30, paddingHorizontal: 10 }}
                    onPress={() => setAssetForm((p) => ({ ...p, category: cat }))}
                  />
                ))}
              </ScrollView>
              <FieldInput
                label={_t("Brand & Model *")}
                value={assetForm.brand_model}
                onChangeText={(v) => setAssetForm((p) => ({ ...p, brand_model: v }))}
                placeholder={_t("MacBook Pro M3 16GB")}
              />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <FieldInput
                    label={_t("Asset Code (auto if blank)")}
                    value={assetForm.asset_code}
                    onChangeText={(v) => setAssetForm((p) => ({ ...p, asset_code: v }))}
                    placeholder={_t("LAP-0101")}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <FieldInput
                    label={_t("Serial Number")}
                    value={assetForm.serial_number}
                    onChangeText={(v) => setAssetForm((p) => ({ ...p, serial_number: v }))}
                  />
                </View>
              </View>
              <FieldInput
                label={_t("Location")}
                value={assetForm.location}
                onChangeText={(v) => setAssetForm((p) => ({ ...p, location: v }))}
              />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <DatePickerField
                    label={_t("Purchase Date")}
                    value={assetForm.purchase_date}
                    onChange={(v) => setAssetForm((p) => ({ ...p, purchase_date: v }))}
                    clearable
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <FieldInput
                    label={_t("Purchase Cost")}
                    value={assetForm.purchase_cost}
                    onChangeText={(v) => setAssetForm((p) => ({ ...p, purchase_cost: v }))}
                    keyboardType="numeric"
                  />
                </View>
              </View>
              <DatePickerField
                label={_t("Warranty End Date")}
                value={assetForm.warranty_end_date}
                onChange={(v) => setAssetForm((p) => ({ ...p, warranty_end_date: v }))}
                clearable
              />
              <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {ASSET_CONDITIONS.map((cond) => (
                  <Button
                    key={cond}
                    title={cond}
                    variant={assetForm.asset_condition === cond ? 'primary' : 'outline'}
                    style={{ height: 28, paddingHorizontal: 10 }}
                    onPress={() => setAssetForm((p) => ({ ...p, asset_condition: cond }))}
                  />
                ))}
              </ScrollView>
              <Button title={_t("Save Asset")} loading={saving} onPress={handleSaveAsset} />
            </ScrollView>
          </Card>
      </KeyboardModal>

      {/* Assign Asset Modal */}
      <KeyboardModal visible={Boolean(assignAsset)} onRequestClose={() => setAssignAsset(null)}>
          <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '85%', paddingBottom: 24, gap: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>
                {_t("Assign")} {assignAsset?.brand_model}
              </Text>
              <TouchableOpacity onPress={() => setAssignAsset(null)}>
                <X size={20} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted }}>{_t("SELECT EMPLOYEE *")}</Text>
              <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {employees.map((e) => (
                  <Button
                    key={e.id}
                    title={`${e.first_name} ${e.last_name}`}
                    variant={assignForm.employee_id === String(e.id) ? 'primary' : 'outline'}
                    style={{ height: 30, paddingHorizontal: 10 }}
                    onPress={() => setAssignForm((p) => ({ ...p, employee_id: String(e.id) }))}
                  />
                ))}
              </ScrollView>
              <DatePickerField
                label={_t("Assigned Date")}
                value={assignForm.assigned_date}
                onChange={(v) => setAssignForm((p) => ({ ...p, assigned_date: v }))}
              />
              <DatePickerField
                label={_t("Expected Return Date (optional)")}
                value={assignForm.expected_return_date}
                onChange={(v) => setAssignForm((p) => ({ ...p, expected_return_date: v }))}
                clearable
              />
              <FieldInput
                label={_t("Handover Notes")}
                value={assignForm.notes}
                onChangeText={(v) => setAssignForm((p) => ({ ...p, notes: v }))}
                multiline
              />
              <Button title={_t("Confirm Assignment")} loading={saving} onPress={handleAssignSubmit} />
            </ScrollView>
          </Card>
      </KeyboardModal>

      {/* Return Asset Modal */}
      <KeyboardModal visible={Boolean(returnTarget)} onRequestClose={() => setReturnTarget(null)} align="center">
          <Card style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>
                {_t("Return")} {returnTarget?.asset?.brand_model}
              </Text>
              <TouchableOpacity onPress={() => setReturnTarget(null)}>
                <X size={18} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            <DatePickerField
              label={_t("Return Date")}
              value={returnForm.actual_return_date}
              onChange={(v) => setReturnForm((p) => ({ ...p, actual_return_date: v }))}
            />
            <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {ASSET_CONDITIONS.map((cond) => (
                <Button
                  key={cond}
                  title={cond}
                  variant={returnForm.return_condition === cond ? 'primary' : 'outline'}
                  style={{ height: 28, paddingHorizontal: 10 }}
                  onPress={() => setReturnForm((p) => ({ ...p, return_condition: cond }))}
                />
              ))}
            </ScrollView>
            <FieldInput
              label={_t("Inspection Remarks")}
              value={returnForm.notes}
              onChangeText={(v) => setReturnForm((p) => ({ ...p, notes: v }))}
              multiline
            />
            <Button title={_t("Complete Check-In")} loading={saving} onPress={handleReturnSubmit} />
          </Card>
      </KeyboardModal>

      {/* Asset Details & Assignment History Modal */}
      <KeyboardModal visible={Boolean(detailAsset)} onRequestClose={() => setDetailAsset(null)}>
          <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '88%', paddingBottom: 24, gap: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View>
                <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{detailAsset?.brand_model}</Text>
                <Text style={{ fontSize: 11, color: colors.textMuted }}>
                  {detailAsset?.asset_code} • {detailAsset?.category}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setDetailAsset(null)}>
                <X size={20} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8 }}>
              <Card style={{ backgroundColor: colors.cardMuted, gap: 4 }}>
                <Text style={{ fontSize: 12, color: colors.text }}>{_t("Serial:")} {detailAsset?.serial_number || '—'}</Text>
                <Text style={{ fontSize: 12, color: colors.text }}>{_t("Location:")} {detailAsset?.location || '—'}</Text>
                <Text style={{ fontSize: 12, color: colors.text }}>
                  {_t("Condition:")} {detailAsset?.asset_condition || 'Good'} {_t("• Status:")} {detailAsset?.status}
                </Text>
                <Text style={{ fontSize: 12, color: colors.text }}>
                  {_t("Warranty:")} {detailAsset?.warranty_end_date || '—'}
                </Text>
              </Card>
              <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textMuted }}>{_t("ASSIGNMENT AUDIT TRAIL")}</Text>
              {(detailAsset?.assignment_history || []).length === 0 ? (
                <Text style={{ fontSize: 12, color: colors.textSubtle }}>{_t("No assignment history yet.")}</Text>
              ) : (
                (detailAsset.assignment_history || []).map((h: any, idx: number) => (
                  <Card key={String(h.id || idx)} style={{ gap: 4 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                      <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{h.employee_name}</Text>
                      <Badge label={h.actual_return_date ? 'Returned' : h.ack_status || 'Active'} tone="info" />
                    </View>
                    <Text style={{ fontSize: 11, color: colors.textMuted }}>
                      {_t("From")} {h.assigned_date} {h.actual_return_date ? `to ${h.actual_return_date}` : '(Current Holder)'}
                    </Text>
                  </Card>
                ))
              )}
            </ScrollView>
          </Card>
      </KeyboardModal>
    </View>
  );
}
