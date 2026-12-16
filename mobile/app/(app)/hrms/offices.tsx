import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  FlatList,
  RefreshControl,
  ScrollView,
  TouchableOpacity,
  Switch,
  Linking,
} from 'react-native';
import * as Location from 'expo-location';
import {
  MapPin,
  Plus,
  Edit2,
  Trash2,
  Navigation,
  Users,
  X,
  Star,
  ExternalLink,
  RefreshCw,
  UserPlus,
  AlertTriangle,
  Check,
} from 'lucide-react-native';
import { apiFetch } from '../../../src/api/client';
import { useAuth } from '../../../src/context/AuthContext';
import { useTheme } from '../../../src/context/ThemeContext';
import {
  Card,
  Badge,
  Button,
  FieldInput,
  KeyboardModal,
  SearchBar,
} from '../../../src/components/ui/Primitives';
import { confirmAction, notify } from '../../../src/utils/feedback';
import { useI18n } from '../../../src/i18n/I18nContext';

export default function HRMSOfficesScreen() {
  const { t: _t } = useI18n();
  const { user } = useAuth();
  const { colors } = useTheme();
  const isAdmin = ['Admin', 'Manager', 'Superadmin'].includes(user?.role || '');

  const [offices, setOffices] = useState<any[]>([]);
  const [unassignedCount, setUnassignedCount] = useState(0);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [assignOffice, setAssignOffice] = useState<any>(null);
  const [assignMembers, setAssignMembers] = useState<any[]>([]);
  const [assignLoading, setAssignLoading] = useState(false);
  const [assignSaving, setAssignSaving] = useState(false);
  const [assignSearch, setAssignSearch] = useState('');
  const [selectedEmpIds, setSelectedEmpIds] = useState<number[]>([]);
  const [selectedUserIds, setSelectedUserIds] = useState<number[]>([]);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);

  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [country, setCountry] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [radiusMeters, setRadiusMeters] = useState('');
  const [isDefault, setIsDefault] = useState(false);
  const [isActive, setIsActive] = useState(true);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/hrms/offices?include_inactive=1').catch(() => ({ success: false }));
      if (res?.success && Array.isArray(res.data)) {
        setOffices(res.data);
        setUnassignedCount(Number(res.unassigned_employee_count ?? 0));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setCode('');
    setAddress('');
    setCity('');
    setStateName('');
    setCountry('');
    setLatitude('');
    setLongitude('');
    setRadiusMeters('');
    setIsDefault(offices.length === 0);
    setIsActive(true);
    setModalOpen(true);
  };

  const openEdit = (o: any) => {
    setEditing(o);
    setName(o.name || '');
    setCode(o.code || '');
    setAddress(o.address || '');
    setCity(o.city || '');
    setStateName(o.state || '');
    setCountry(o.country || '');
    setLatitude(o.latitude != null ? String(o.latitude) : '');
    setLongitude(o.longitude != null ? String(o.longitude) : '');
    setRadiusMeters(o.radius_meters != null ? String(o.radius_meters) : '');
    setIsDefault(Boolean(Number(o.is_default)));
    setIsActive(Number(o.is_active ?? 1) === 1);
    setModalOpen(true);
  };

  const handleUseCurrentGps = async () => {
    setLocating(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        notify(_t("Location permission required"), _t("Please allow location access to capture office coordinates."));
        return;
      }
      let pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }).catch(() => null);
      if (!pos) {
        pos = await Location.getLastKnownPositionAsync().catch(() => null);
      }
      if (!pos) {
        notify(_t("GPS unavailable"), _t("Could not fetch GPS position. Try stepping near a window or enter coordinates manually."));
        return;
      }
      const lat = pos.coords.latitude;
      const lng = pos.coords.longitude;
      setLatitude(lat.toFixed(7));
      setLongitude(lng.toFixed(7));

      try {
        const geo = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lng });
        if (geo && geo[0]) {
          const g = geo[0];
          const line = [g.name, g.street, g.subregion || g.district].filter(Boolean).join(', ');
          if (!address.trim() && line) setAddress(line);
          if (!city.trim() && g.city) setCity(g.city);
          if (!stateName.trim() && g.region) setStateName(g.region);
          if (!country.trim() && g.country) setCountry(g.country);
        }
      } catch {
        // ignore reverse-geocode failures
      }
      notify(_t("Coordinates captured"), `${lat.toFixed(6)}, ${lng.toFixed(6)}`);
    } finally {
      setLocating(false);
    }
  };

  const handleLatChange = (val: string) => {
    if (val.includes(',')) {
      const parts = val.split(',').map((s) => s.trim());
      if (parts.length >= 2 && !Number.isNaN(Number(parts[0])) && !Number.isNaN(Number(parts[1]))) {
        setLatitude(parts[0]);
        setLongitude(parts[1]);
        return;
      }
    }
    setLatitude(val);
  };

  const handleSave = async () => {
    if (!name.trim()) {
      notify(_t("Validation"), _t("Office name is required."));
      return;
    }
    if (!latitude.trim() || !longitude.trim() || Number.isNaN(Number(latitude)) || Number.isNaN(Number(longitude))) {
      notify(_t("Validation"), _t("Valid Latitude and Longitude are required."));
      return;
    }
    setSaving(true);
    try {
      const isEdit = Boolean(editing?.id);
      const res = await apiFetch('/hrms/offices', {
        method: isEdit ? 'PUT' : 'POST',
        body: JSON.stringify({
          ...(isEdit ? { id: editing.id } : {}),
          name: name.trim(),
          code: code.trim(),
          address: address.trim(),
          city: city.trim(),
          state: stateName.trim(),
          country: country.trim(),
          latitude: Number(latitude),
          longitude: Number(longitude),
          radius_meters: radiusMeters.trim() !== '' ? Number(radiusMeters) : null,
          is_default: isDefault ? 1 : 0,
          is_active: isActive ? 1 : 0,
        }),
      });
      if (res.success) {
        notify(_t("Saved"), res.message || _t("Office location saved."));
        setModalOpen(false);
        loadData();
      } else {
        notify(_t("Error"), res.error || _t("Could not save office."));
      }
    } catch {
      notify(_t("Error"), _t("Network error saving office."));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (o: any) => {
    const ok = await confirmAction(_t("Delete Office"), `Delete "${o.name}"?`, 'Delete', true);
    if (!ok) return;
    const res = await apiFetch(`/hrms/offices?id=${o.id}`, { method: 'DELETE' });
    if (res.success) {
      notify(_t("Deleted"), res.message || _t("Office removed."));
      loadData();
    } else {
      notify(_t("Error"), res.error || _t("Could not delete office."));
    }
  };

  const openAssignModal = async (office: any) => {
    setAssignOffice(office);
    setAssignSearch('');
    setAssignLoading(true);
    try {
      const [empRes, userRes] = await Promise.all([
        apiFetch('/hrms/employees?status=Active').catch(() => ({ success: false })),
        apiFetch('/users').catch(() => ({ success: false })),
      ]);
      const emps = empRes?.success && Array.isArray(empRes.data) ? empRes.data : [];
      const usrs = userRes?.success && Array.isArray(userRes.data) ? userRes.data : [];
      const linkedUserIds = new Set(emps.filter((e: any) => e.user_id).map((e: any) => Number(e.user_id)));

      const rows = [
        ...emps.map((e: any) => ({
          key: `emp-${e.id}`,
          kind: 'employee' as const,
          empId: Number(e.id),
          userId: e.user_id ? Number(e.user_id) : null,
          name: `${e.first_name || ''} ${e.last_name || ''}`.trim(),
          subtitle: `${e.emp_code || 'EMP'}${e.email ? ` • ${e.email}` : ''}`,
          officeId: e.office_id ? Number(e.office_id) : null,
          officeName: e.office_name || '',
        })),
        ...usrs
          .filter((u: any) => Number(u.is_active ?? 1) === 1 && !linkedUserIds.has(Number(u.id)) && !u.employee_id)
          .map((u: any) => ({
            key: `usr-${u.id}`,
            kind: 'user' as const,
            empId: null,
            userId: Number(u.id),
            name: `${u.first_name || ''} ${u.last_name || ''}`.trim(),
            subtitle: `${u.role || 'User'} • ${u.email || ''}`,
            officeId: u.office_id ? Number(u.office_id) : null,
            officeName: u.office_name || '',
          })),
      ];

      setSelectedEmpIds(rows.filter((r) => r.kind === 'employee' && r.officeId === Number(office.id)).map((r) => r.empId!));
      setSelectedUserIds(rows.filter((r) => r.kind === 'user' && r.officeId === Number(office.id)).map((r) => r.userId!));
      setAssignMembers(rows);
    } finally {
      setAssignLoading(false);
    }
  };

  const toggleMember = (row: any) => {
    if (row.kind === 'employee') {
      setSelectedEmpIds((prev) =>
        prev.includes(row.empId) ? prev.filter((id) => id !== row.empId) : [...prev, row.empId]
      );
    } else {
      setSelectedUserIds((prev) =>
        prev.includes(row.userId) ? prev.filter((id) => id !== row.userId) : [...prev, row.userId]
      );
    }
  };

  const handleSaveAssign = async () => {
    if (!assignOffice) return;
    setAssignSaving(true);
    try {
      const res = await apiFetch('/hrms/offices?action=assign_members', {
        method: 'POST',
        body: JSON.stringify({
          office_id: assignOffice.id,
          employee_ids: selectedEmpIds,
          user_ids: selectedUserIds,
        }),
      });
      if (res.success) {
        notify(_t("Assigned"), res.message || _t("Staff assigned to office."));
        setAssignOffice(null);
        loadData();
      } else {
        notify(_t("Error"), res.error || _t("Could not assign staff."));
      }
    } finally {
      setAssignSaving(false);
    }
  };

  const handleAssignAllUnassigned = async (targetOffice: any) => {
    if (!targetOffice) return;
    const res = await apiFetch('/hrms/offices?action=assign_unassigned', {
      method: 'POST',
      body: JSON.stringify({ office_id: targetOffice.id }),
    });
    if (res.success) {
      notify(_t("Assigned"), res.message || _t("Unassigned staff linked."));
      loadData();
    } else {
      notify(_t("Error"), res.error || _t("Could not assign staff."));
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return offices;
    return offices.filter((o) =>
      `${o.name || ''} ${o.code || ''} ${o.address || ''} ${o.city || ''}`.toLowerCase().includes(q)
    );
  }, [offices, search]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <FlatList
        data={filtered}
        keyExtractor={(o) => String(o.id)}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={loadData} />}
        contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 32 }}
        ListHeaderComponent={
          <View style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 10.5, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase', color: colors.textSubtle }}>
                  {_t("Geofence Locations")}
                </Text>
                <Text style={{ fontSize: 22, fontWeight: '800', color: colors.text, letterSpacing: -0.5, marginTop: 2 }}>
                  {_t("Offices")} ({offices.length})
                </Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <TouchableOpacity
                  onPress={loadData}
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
                    title={_t("Add Office")}
                    icon={<Plus size={14} color="#ffffff" />}
                    style={{ height: 36, paddingHorizontal: 13, backgroundColor: colors.accent }}
                    onPress={openCreate}
                  />
                ) : null}
              </View>
            </View>

            <SearchBar
              value={search}
              onChangeText={setSearch}
              placeholder={_t("Search office name, code, city...")}
              speechFieldId="offices-search"
            />

            {isAdmin && unassignedCount > 0 && offices.length > 0 ? (
              <Card style={{ backgroundColor: colors.warningBg, borderColor: colors.warningBorder, gap: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <AlertTriangle size={16} color={colors.warning} />
                  <Text style={{ flex: 1, fontSize: 12, fontWeight: '700', color: colors.text }}>
                    {unassignedCount} {_t("active employee(s) have no office assigned.")}
                  </Text>
                </View>
                <Button
                  title={`${_t("Assign Unassigned to")} ${(offices.find((o) => Number(o.is_default) === 1 && Number(o.is_active) === 1) || offices.find((o) => Number(o.is_active) === 1) || offices[0])?.name}`}
                  variant="outline"
                  style={{ height: 32 }}
                  onPress={() =>
                    handleAssignAllUnassigned(
                      offices.find((o) => Number(o.is_default) === 1 && Number(o.is_active) === 1) ||
                        offices.find((o) => Number(o.is_active) === 1) ||
                        offices[0]
                    )
                  }
                />
              </Card>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          !loading ? (
            <Card style={{ padding: 24, alignItems: 'center', gap: 8 }}>
              <MapPin size={28} color={colors.textSubtle} />
              <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>
                {_t("No office locations yet")}
              </Text>
              <Text style={{ fontSize: 12, color: colors.textMuted, textAlign: 'center' }}>
                {_t("Add office locations with GPS coordinates so employees can clock in/out within range.")}
              </Text>
            </Card>
          ) : undefined
        }
        renderItem={({ item }) => (
          <Card accentColor={Number(item.is_default) === 1 ? colors.accent : undefined} style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
              <View style={{ flex: 1, gap: 4 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <MapPin size={15} color={colors.accent} />
                  <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>{item.name}</Text>
                  {item.code ? <Badge label={item.code} tone="neutral" /> : null}
                  {Number(item.is_default) === 1 ? <Badge label="Default" tone="accent" /> : null}
                  {Number(item.is_active ?? 1) === 0 ? <Badge label="Inactive" tone="danger" /> : null}
                </View>
                {item.address || item.city ? (
                  <Text style={{ fontSize: 12, color: colors.textMuted }}>
                    {[item.address, item.city, item.state, item.country].filter(Boolean).join(', ')}
                  </Text>
                ) : null}
              </View>

              {isAdmin ? (
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <TouchableOpacity
                    onPress={() => openEdit(item)}
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: 8,
                      backgroundColor: colors.cardMuted,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Edit2 size={14} color={colors.text} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => handleDelete(item)}
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: 8,
                      backgroundColor: colors.dangerBg,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Trash2 size={14} color={colors.danger} />
                  </TouchableOpacity>
                </View>
              ) : null}
            </View>

            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: 10,
                borderRadius: 10,
                backgroundColor: colors.cardMuted,
              }}
            >
              <Text style={{ fontSize: 11.5, fontWeight: '600', color: colors.text, fontVariant: ['tabular-nums'] }}>
                {Number(item.latitude).toFixed(6)}, {Number(item.longitude).toFixed(6)}
                {item.radius_meters ? ` • ${item.radius_meters}m` : ''}
              </Text>
              <TouchableOpacity
                onPress={() => Linking.openURL(`https://maps.google.com/?q=${item.latitude},${item.longitude}`).catch(() => {})}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
              >
                <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.accent }}>{_t("Map")}</Text>
                <ExternalLink size={12} color={colors.accent} />
              </TouchableOpacity>
            </View>

            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Users size={13} color={colors.textSubtle} />
                <Text style={{ fontSize: 11.5, color: colors.textMuted }}>
                  {item.employee_count || 0} {_t("Assigned")}
                </Text>
              </View>
              {isAdmin ? (
                <Button
                  title={_t("Assign Users")}
                  variant="outline"
                  icon={<UserPlus size={12} color={colors.accent} />}
                  style={{ height: 30, paddingHorizontal: 10 }}
                  onPress={() => openAssignModal(item)}
                />
              ) : null}
            </View>
          </Card>
        )}
      />

      <KeyboardModal visible={modalOpen} onRequestClose={() => setModalOpen(false)}>
        <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '90%', paddingBottom: 24, gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>
              {editing ? _t("Edit Office Location") : _t("Add Office Location")}
            </Text>
            <TouchableOpacity onPress={() => setModalOpen(false)}>
              <X size={20} color={colors.textMuted} />
            </TouchableOpacity>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10, paddingBottom: 16 }}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 2 }}>
                <FieldInput label={_t("Office Name *")} value={name} onChangeText={setName} placeholder="e.g. Mumbai HQ" />
              </View>
              <View style={{ flex: 1 }}>
                <FieldInput label={_t("Code")} value={code} onChangeText={setCode} placeholder="MUM-HQ" />
              </View>
            </View>

            <Card style={{ backgroundColor: colors.cardMuted, gap: 8, padding: 12 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <Text style={{ fontSize: 12, fontWeight: '800', color: colors.text }}>{_t("GPS Coordinates *")}</Text>
                <Button
                  title={locating ? _t("Locating...") : _t("Use Current GPS")}
                  variant="outline"
                  loading={locating}
                  icon={<Navigation size={13} color={colors.accent} />}
                  style={{ height: 30, paddingHorizontal: 10 }}
                  onPress={handleUseCurrentGps}
                />
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <FieldInput
                    label={_t("Latitude *")}
                    value={latitude}
                    onChangeText={handleLatChange}
                    keyboardType="numeric"
                    placeholder="19.076090"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <FieldInput
                    label={_t("Longitude *")}
                    value={longitude}
                    onChangeText={setLongitude}
                    keyboardType="numeric"
                    placeholder="72.877426"
                  />
                </View>
              </View>
            </Card>

            <FieldInput
              label={_t("Office Address")}
              value={address}
              onChangeText={setAddress}
              multiline
              placeholder="Building, street, area..."
            />

            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <FieldInput label={_t("City")} value={city} onChangeText={setCity} placeholder="Mumbai" />
              </View>
              <View style={{ flex: 1 }}>
                <FieldInput label={_t("State")} value={stateName} onChangeText={setStateName} placeholder="MH" />
              </View>
            </View>

            <FieldInput
              label={_t("Custom Radius (meters, optional)")}
              value={radiusMeters}
              onChangeText={setRadiusMeters}
              keyboardType="numeric"
              placeholder={_t("Blank = use tenant default (100m)")}
            />

            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Star size={14} color={colors.warning} />
                <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>{_t("Default Office")}</Text>
              </View>
              <Switch value={isDefault} onValueChange={setIsDefault} />
            </View>

            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4 }}>
              <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>{_t("Active")}</Text>
              <Switch value={isActive} onValueChange={setIsActive} />
            </View>

            <Button title={editing ? _t("Save Office") : _t("Create Office")} loading={saving} onPress={handleSave} />
          </ScrollView>
        </Card>
      </KeyboardModal>

      <KeyboardModal visible={Boolean(assignOffice)} onRequestClose={() => setAssignOffice(null)}>
        <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '88%', paddingBottom: 24, gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View style={{ flex: 1, paddingRight: 8 }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }} numberOfLines={1}>
                {_t("Assign Users to")} {assignOffice?.name}
              </Text>
              <Text style={{ fontSize: 11.5, color: colors.textMuted }}>
                {_t("Selected members will be linked to this office for punch geofencing.")}
              </Text>
            </View>
            <TouchableOpacity onPress={() => setAssignOffice(null)}>
              <X size={20} color={colors.textMuted} />
            </TouchableOpacity>
          </View>

          <SearchBar
            value={assignSearch}
            onChangeText={setAssignSearch}
            placeholder={_t("Search name, code, email...")}
            speechFieldId="assign-office-search"
          />

          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8, paddingBottom: 10 }}>
            {assignLoading ? (
              <Text style={{ textAlign: 'center', fontSize: 12, color: colors.textMuted, paddingVertical: 20 }}>
                {_t("Loading employees & users...")}
              </Text>
            ) : (
              assignMembers
                .filter((m) => !assignSearch.trim() || `${m.name} ${m.subtitle}`.toLowerCase().includes(assignSearch.trim().toLowerCase()))
                .map((row) => {
                  const checked =
                    row.kind === 'employee'
                      ? selectedEmpIds.includes(row.empId)
                      : selectedUserIds.includes(row.userId);
                  return (
                    <TouchableOpacity
                      key={row.key}
                      activeOpacity={0.78}
                      onPress={() => toggleMember(row)}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        padding: 10,
                        borderRadius: 10,
                        borderWidth: 1,
                        borderColor: checked ? colors.accent : colors.border,
                        backgroundColor: checked ? colors.accentBg : colors.cardMuted,
                      }}
                    >
                      <View
                        style={{
                          width: 20,
                          height: 20,
                          borderRadius: 6,
                          borderWidth: 1,
                          borderColor: checked ? colors.accent : colors.border,
                          backgroundColor: checked ? colors.accent : colors.card,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        {checked ? <Check size={12} color="#ffffff" /> : null}
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }} numberOfLines={1}>
                          {row.name}
                        </Text>
                        <Text style={{ fontSize: 11, color: colors.textMuted }} numberOfLines={1}>
                          {row.subtitle}
                        </Text>
                      </View>
                      <Badge
                        label={row.officeName || _t("Unassigned")}
                        tone={row.officeId === Number(assignOffice?.id) ? 'accent' : row.officeName ? 'neutral' : 'warning'}
                      />
                    </TouchableOpacity>
                  );
                })
            )}
          </ScrollView>

          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button title={_t("Cancel")} variant="outline" onPress={() => setAssignOffice(null)} style={{ flex: 1 }} />
            <Button
              title={`${_t("Assign")} (${selectedEmpIds.length + selectedUserIds.length})`}
              loading={assignSaving}
              disabled={selectedEmpIds.length + selectedUserIds.length === 0}
              onPress={handleSaveAssign}
              style={{ flex: 1.4, backgroundColor: colors.accent }}
            />
          </View>
        </Card>
      </KeyboardModal>
    </View>
  );
}
