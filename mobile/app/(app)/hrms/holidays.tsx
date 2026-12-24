import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
} from 'react-native';
import { ChevronLeft, ChevronRight, Plus, Edit2, Trash2, Calendar, X, Clock, Users } from 'lucide-react-native';
import { apiFetch } from '../../../src/api/client';
import { useAuth } from '../../../src/context/AuthContext';
import { useTheme } from '../../../src/context/ThemeContext';
import { Card, Badge, Button, FieldInput, KeyboardModal, SegmentedControl } from '../../../src/components/ui/Primitives';
import { DatePickerField, TimePickerField } from '../../../src/components/ui/DateTimePickerField';
import { MONTH_NAMES, getLocalDateString } from '../../../src/constants/hrms';
import { confirmAction, notify } from '../../../src/utils/feedback';
import { useI18n } from '../../../src/i18n/I18nContext';

export default function HRMSHolidaysScreen() {
  const { t: _t } = useI18n();
  const { user } = useAuth();
  const { colors } = useTheme();
  const isAdmin = ['Admin', 'Manager', 'Superadmin'].includes(user?.role || '');

  const [year, setYear] = useState(new Date().getFullYear());
  const [subTab, setSubTab] = useState<'holidays' | 'shifts'>('holidays');
  const [holidays, setHolidays] = useState<any[]>([]);
  const [shifts, setShifts] = useState<any[]>([]);
  const [rosters, setRosters] = useState<any[]>([]);
  const [myShift, setMyShift] = useState<any>(null);
  const [employees, setEmployees] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingHoliday, setEditingHoliday] = useState<any>(null);
  const [name, setName] = useState('');
  const [date, setDate] = useState(`${new Date().getFullYear()}-01-01`);
  const [saving, setSaving] = useState(false);

  const [shiftModalOpen, setShiftModalOpen] = useState(false);
  const [shiftForm, setShiftForm] = useState({
    id: 0,
    name: '',
    code: '',
    start_time: '09:30',
    end_time: '18:30',
    grace_minutes: '15',
    half_day_hours: '4.5',
    full_day_hours: '8.0',
    weekly_offs: 'Sun',
    is_night_shift: false,
  });
  const [rosterModalOpen, setRosterModalOpen] = useState(false);
  const [rosterForm, setRosterForm] = useState({
    shift_id: '',
    employee_id: '',
    effective_from: getLocalDateString(),
    day_of_week: '',
  });

  const loadHolidays = useCallback(async () => {
    setLoading(true);
    try {
      const [hRes, sRes, rRes, mRes] = await Promise.all([
        apiFetch(`/hrms/holidays?year=${year}`),
        apiFetch('/hrms/shifts'),
        apiFetch('/hrms/shifts?action=rosters'),
        apiFetch('/hrms/shifts?action=my_shift'),
      ]);
      if (hRes.success && Array.isArray(hRes.data)) setHolidays(hRes.data);
      if (sRes.success && Array.isArray(sRes.data)) setShifts(sRes.data);
      if (rRes.success && Array.isArray(rRes.data)) setRosters(rRes.data);
      if (mRes.success) setMyShift(mRes.data || null);
      if (isAdmin) {
        const eRes = await apiFetch('/hrms/employees?status=Active');
        if (eRes.success && Array.isArray(eRes.data)) setEmployees(eRes.data);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [year, isAdmin]);

  useEffect(() => {
    loadHolidays();
  }, [loadHolidays]);

  const groupedByMonth = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? holidays.filter((h) => `${h.name || ''} ${h.date || ''}`.toLowerCase().includes(q))
      : holidays;

    const groups: Record<number, any[]> = {};
    list.forEach((h) => {
      const dStr = String(h.date || '');
      const monthIdx = Math.max(0, Math.min(11, parseInt(dStr.slice(5, 7) || '1', 10) - 1));
      if (!groups[monthIdx]) groups[monthIdx] = [];
      groups[monthIdx].push(h);
    });
    return Object.entries(groups)
      .map(([m, items]) => ({ monthIdx: Number(m), items }))
      .sort((a, b) => a.monthIdx - b.monthIdx);
  }, [holidays, search]);

  const openCreateModal = () => {
    setEditingHoliday(null);
    setName('');
    setDate(`${year}-01-01`);
    setModalOpen(true);
  };

  const openEditModal = (h: any) => {
    setEditingHoliday(h);
    setName(h.name || '');
    setDate(h.date || `${year}-01-01`);
    setModalOpen(true);
  };

  const handleSave = async () => {
    if (!name.trim()) {
      notify(_t("Validation"), _t("Holiday name is required."));
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date.trim())) {
      notify(_t("Validation"), _t("Date must be YYYY-MM-DD."));
      return;
    }
    setSaving(true);
    try {
      const isEdit = Boolean(editingHoliday?.id);
      const res = await apiFetch('/hrms/holidays', {
        method: isEdit ? 'PUT' : 'POST',
        body: JSON.stringify({
          ...(isEdit ? { id: editingHoliday.id } : {}),
          name: name.trim(),
          date: date.trim(),
        }),
      });
      if (res.success) {
        notify(_t("Saved"), res.message || 'Holiday saved.');
        setModalOpen(false);
        loadHolidays();
      } else {
        notify(_t("Error"), res.error || 'Could not save holiday.');
      }
    } catch {
      notify(_t("Error"), _t("Network error."));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (h: any) => {
    const ok = await confirmAction(_t("Delete Holiday"), `Remove "${h.name}" (${h.date})?`, 'Delete', true);
    if (!ok) return;
    const res = await apiFetch(`/hrms/holidays?id=${h.id}`, { method: 'DELETE' });
    if (res.success) {
      notify(_t("Deleted"), _t("Holiday removed."));
      loadHolidays();
    } else {
      notify(_t("Error"), res.error || 'Could not delete.');
    }
  };

  const handleSaveShift = async () => {
    if (!shiftForm.name.trim()) {
      notify(_t('Required'), _t('Shift name is required.'));
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch('/hrms/shifts?action=shift', {
        method: 'POST',
        body: JSON.stringify({
          ...shiftForm,
          grace_minutes: parseInt(shiftForm.grace_minutes, 10) || 15,
          half_day_hours: parseFloat(shiftForm.half_day_hours) || 4.5,
          full_day_hours: parseFloat(shiftForm.full_day_hours) || 8.0,
          weekly_offs: shiftForm.weekly_offs || 'Sun',
          is_night_shift: shiftForm.is_night_shift ? 1 : 0,
        }),
      });
      if (res.success) {
        notify(_t('Saved'), res.message || _t('Shift saved.'));
        setShiftModalOpen(false);
        loadHolidays();
      } else notify(_t('Error'), res.error || _t('Failed.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteShift = async (s: any) => {
    const ok = await confirmAction(_t('Delete Shift'), `Remove "${s.name}" and its roster assignments?`, 'Delete', true);
    if (!ok) return;
    const res = await apiFetch(`/hrms/shifts?action=shift&id=${s.id}`, { method: 'DELETE' });
    if (res.success) {
      notify(_t('Deleted'), _t('Shift deleted.'));
      loadHolidays();
    } else notify(_t('Error'), res.error || _t('Failed.'));
  };

  const handleDeleteRoster = async (r: any) => {
    const ok = await confirmAction(_t('Remove Roster'), `Remove ${r.employee_name} from ${r.shift_name}?`, 'Remove', true);
    if (!ok) return;
    const res = await apiFetch(`/hrms/shifts?action=roster&id=${r.id}`, { method: 'DELETE' });
    if (res.success) {
      notify(_t('Removed'), _t('Roster assignment removed.'));
      loadHolidays();
    } else notify(_t('Error'), res.error || _t('Failed.'));
  };

  const handleAssignRoster = async () => {
    if (!rosterForm.shift_id || !rosterForm.employee_id) {
      notify(_t('Required'), _t('Select both shift and employee.'));
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch('/hrms/shifts?action=assign_roster', {
        method: 'POST',
        body: JSON.stringify(rosterForm),
      });
      if (res.success) {
        notify(_t('Assigned'), res.message || _t('Roster updated.'));
        setRosterModalOpen(false);
        loadHolidays();
      } else notify(_t('Error'), res.error || _t('Failed.'));
    } finally {
      setSaving(false);
    }
  };

  const todayStr = getLocalDateString();

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ padding: 14, backgroundColor: colors.card, borderBottomWidth: 1, borderBottomColor: colors.border }}>
        <SegmentedControl
          value={subTab}
          onChange={setSubTab}
          options={[
            { key: 'holidays', label: _t('Holidays') },
            { key: 'shifts', label: _t('Shift Rosters') },
          ]}
        />
      </View>
      <ScrollView keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 32 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={loadHolidays} />}
      >
        {subTab === 'shifts' ? (
          <>
            {myShift ? (
              <Card style={{ backgroundColor: colors.accentBg, borderColor: colors.accentBorder, gap: 4 }}>
                <Text style={{ fontSize: 12.5, fontWeight: '800', color: colors.accent }}>
                  {_t('Active Shift Today')}: {myShift.shift_name}
                </Text>
                <Text style={{ fontSize: 11.5, color: colors.textMuted }}>
                  {String(myShift.shift_start).slice(0, 5)} – {String(myShift.shift_end).slice(0, 5)} · Grace {myShift.grace_minutes}m · Half-Day &lt; {myShift.half_day_hours}h
                </Text>
              </Card>
            ) : null}

            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <Text style={{ fontSize: 17, fontWeight: '800', color: colors.text }}>{_t('Shifts & Rosters')}</Text>
              {isAdmin ? (
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <Button title={_t('Roster')} variant="outline" style={{ height: 34, paddingHorizontal: 10 }} icon={<Users size={13} color={colors.text} />} onPress={() => { setRosterForm((f) => ({ ...f, shift_id: shifts[0]?.id ? String(shifts[0].id) : '', day_of_week: '' })); setRosterModalOpen(true); }} />
                  <Button
                    title={_t('New Shift')}
                    style={{ height: 34, paddingHorizontal: 10 }}
                    icon={<Plus size={13} color={colors.primaryText} />}
                    onPress={() => {
                      setShiftForm({ id: 0, name: '', code: '', start_time: '09:30', end_time: '18:30', grace_minutes: '15', half_day_hours: '4.5', full_day_hours: '8.0', weekly_offs: 'Sun', is_night_shift: false });
                      setShiftModalOpen(true);
                    }}
                  />
                </View>
              ) : null}
            </View>

            {shifts.length === 0 ? (
              <Card><Text style={{ textAlign: 'center', color: colors.textMuted, paddingVertical: 16 }}>{_t('Using default Attendance Settings shift.')}</Text></Card>
            ) : (
              shifts.map((s) => (
                <Card key={String(s.id)} style={{ gap: 6 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                      <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>{s.name}</Text>
                      {Number(s.is_night_shift) === 1 ? <Badge label="Night" tone="info" /> : null}
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Badge label={`${s.assigned_count || 0} staff`} tone="info" />
                      {isAdmin ? (
                        <>
                          <TouchableOpacity
                            onPress={() => {
                              setShiftForm({
                                id: Number(s.id),
                                name: s.name || '',
                                code: s.code || '',
                                start_time: String(s.start_time || '09:30').slice(0, 5),
                                end_time: String(s.end_time || '18:30').slice(0, 5),
                                grace_minutes: String(s.grace_minutes ?? 15),
                                half_day_hours: String(s.half_day_hours ?? 4.5),
                                full_day_hours: String(s.full_day_hours ?? 8.0),
                                weekly_offs: s.weekly_offs || 'Sun',
                                is_night_shift: Boolean(Number(s.is_night_shift)),
                              });
                              setShiftModalOpen(true);
                            }}
                            style={{ padding: 4 }}
                          >
                            <Edit2 size={14} color={colors.accent} />
                          </TouchableOpacity>
                          <TouchableOpacity onPress={() => void handleDeleteShift(s)} style={{ padding: 4 }}>
                            <Trash2 size={14} color={colors.danger} />
                          </TouchableOpacity>
                        </>
                      ) : null}
                    </View>
                  </View>
                  <Text style={{ fontSize: 12, color: colors.textMuted }}>
                    <Clock size={12} color={colors.textMuted} /> {String(s.start_time).slice(0, 5)} – {String(s.end_time).slice(0, 5)} · Grace {s.grace_minutes}m · Half &lt; {s.half_day_hours}h · Off: {s.weekly_offs || 'Sun'}
                  </Text>
                </Card>
              ))
            )}

            {rosters.length > 0 ? (
              <Card style={{ gap: 8 }}>
                <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>{_t('Roster Assignments')}</Text>
                {rosters.map((r) => (
                  <View key={String(r.id)} style={{ paddingVertical: 6, borderTopWidth: 1, borderTopColor: colors.border, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{r.employee_name} → {r.shift_name}</Text>
                      <Text style={{ fontSize: 11, color: colors.textMuted }}>
                        {r.effective_from}{r.effective_to ? ` → ${r.effective_to}` : ''} · {String(r.start_time).slice(0, 5)}–{String(r.end_time).slice(0, 5)} · {r.day_of_week || _t('All Days')}
                      </Text>
                    </View>
                    {isAdmin ? (
                      <TouchableOpacity onPress={() => void handleDeleteRoster(r)} style={{ padding: 6 }}>
                        <Trash2 size={14} color={colors.danger} />
                      </TouchableOpacity>
                    ) : null}
                  </View>
                ))}
              </Card>
            ) : null}
          </>
        ) : (
          <>
        {/* Header & Year Switcher */}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text }}>{_t("Holiday Calendar")}</Text>
            <Badge label={`${holidays.length} holidays`} tone="info" />
          </View>
          {isAdmin ? (
            <Button
              title={_t("Add Holiday")}
              style={{ height: 36, paddingHorizontal: 12 }}
              icon={<Plus size={14} color={colors.primaryText} />}
              onPress={openCreateModal}
            />
          ) : null}
        </View>

        <Card style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 10 }}>
          <Button
            title=""
            variant="outline"
            style={{ width: 38, height: 34, paddingHorizontal: 0 }}
            icon={<ChevronLeft size={16} color={colors.text} />}
            onPress={() => setYear((y) => y - 1)}
          />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Calendar size={15} color={colors.accent} />
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{year}</Text>
          </View>
          <Button
            title=""
            variant="outline"
            style={{ width: 38, height: 34, paddingHorizontal: 0 }}
            icon={<ChevronRight size={16} color={colors.text} />}
            onPress={() => setYear((y) => y + 1)}
          />
        </Card>

        <FieldInput value={search} onChangeText={setSearch} placeholder={_t("Search holiday by name or date...")} />

        {groupedByMonth.length === 0 ? (
          <Card>
            <Text style={{ textAlign: 'center', fontSize: 13, color: colors.textMuted, paddingVertical: 20 }}>
              {_t("No holidays configured for")} {year}.
            </Text>
          </Card>
        ) : (
          groupedByMonth.map(({ monthIdx, items }) => (
            <Card key={monthIdx} style={{ gap: 10 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>{MONTH_NAMES[monthIdx]}</Text>
                <Badge label={`${items.length} day${items.length > 1 ? 's' : ''}`} tone="neutral" />
              </View>

              {items.map((h, idx) => {
                const parsed = new Date(`${h.date}T00:00:00`);
                const dayNum = String(h.date || '').slice(8, 10);
                const weekday = !isNaN(parsed.getTime())
                  ? parsed.toLocaleDateString('en-US', { weekday: 'long' })
                  : '';
                const isPast = String(h.date || '') < todayStr;

                return (
                  <View
                    key={String(h.id)}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 10,
                      paddingTop: idx > 0 ? 8 : 0,
                      borderTopWidth: idx > 0 ? 1 : 0,
                      borderTopColor: colors.border,
                      opacity: isPast ? 0.58 : 1,
                    }}
                  >
                    <View
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: 10,
                        backgroundColor: colors.cardMuted,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>{dayNum}</Text>
                      <Text style={{ fontSize: 9, fontWeight: '700', color: colors.textSubtle }}>
                        {MONTH_NAMES[monthIdx].slice(0, 3).toUpperCase()}
                      </Text>
                    </View>

                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>{h.name}</Text>
                      <Text style={{ fontSize: 11, color: colors.textMuted }}>
                        {weekday} • {h.date}
                      </Text>
                    </View>

                    {isAdmin ? (
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        <TouchableOpacity onPress={() => openEditModal(h)} style={{ padding: 6 }}>
                          <Edit2 size={15} color={colors.accent} />
                        </TouchableOpacity>
                        <TouchableOpacity onPress={() => handleDelete(h)} style={{ padding: 6 }}>
                          <Trash2 size={15} color={colors.danger} />
                        </TouchableOpacity>
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </Card>
          ))
        )}
          </>
        )}
      </ScrollView>

      {/* Add / Edit Shift Modal */}
      <KeyboardModal visible={shiftModalOpen} onRequestClose={() => setShiftModalOpen(false)}>
        <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '88%', gap: 10, paddingBottom: 24 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{shiftForm.id ? _t('Edit Shift') : _t('New Shift')}</Text>
            <TouchableOpacity onPress={() => setShiftModalOpen(false)}><X size={20} color={colors.textMuted} /></TouchableOpacity>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10 }}>
            <FieldInput label={_t('Shift Name *')} value={shiftForm.name} onChangeText={(v) => setShiftForm((f) => ({ ...f, name: v }))} placeholder="Morning / General" />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}><TimePickerField label={_t('Start Time')} value={shiftForm.start_time} onChange={(v) => setShiftForm((f) => ({ ...f, start_time: v }))} /></View>
              <View style={{ flex: 1 }}><TimePickerField label={_t('End Time')} value={shiftForm.end_time} onChange={(v) => setShiftForm((f) => ({ ...f, end_time: v }))} /></View>
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}><FieldInput label={_t('Grace (mins)')} value={shiftForm.grace_minutes} onChangeText={(v) => setShiftForm((f) => ({ ...f, grace_minutes: v }))} keyboardType="numeric" /></View>
              <View style={{ flex: 1 }}><FieldInput label={_t('Half-Day Hrs')} value={shiftForm.half_day_hours} onChangeText={(v) => setShiftForm((f) => ({ ...f, half_day_hours: v }))} keyboardType="numeric" /></View>
              <View style={{ flex: 1 }}><FieldInput label={_t('Full-Day Hrs')} value={shiftForm.full_day_hours} onChangeText={(v) => setShiftForm((f) => ({ ...f, full_day_hours: v }))} keyboardType="numeric" /></View>
            </View>
            <View style={{ gap: 6 }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textMuted }}>{_t('Weekly Offs')}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => {
                  const list = (shiftForm.weekly_offs || '').split(',').map((x) => x.trim()).filter(Boolean);
                  const active = list.includes(d);
                  return (
                    <TouchableOpacity
                      key={d}
                      onPress={() => {
                        const next = active ? list.filter((x) => x !== d) : [...list, d];
                        setShiftForm((f) => ({ ...f, weekly_offs: next.join(',') }));
                      }}
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 5,
                        borderRadius: 999,
                        borderWidth: 1,
                        borderColor: active ? colors.accent : colors.border,
                        backgroundColor: active ? colors.accent : 'transparent',
                      }}
                    >
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: active ? colors.primaryText : colors.text }}>{d}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
            <TouchableOpacity
              onPress={() => setShiftForm((f) => ({ ...f, is_night_shift: !f.is_night_shift }))}
              style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6 }}
            >
              <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>{_t('Overnight / Night Shift')}</Text>
              <Badge label={shiftForm.is_night_shift ? 'Yes' : 'No'} tone={shiftForm.is_night_shift ? 'info' : 'neutral'} />
            </TouchableOpacity>
            <Button title={_t('Save Shift')} onPress={handleSaveShift} loading={saving} />
          </ScrollView>
        </Card>
      </KeyboardModal>

      {/* Assign Roster Modal */}
      <KeyboardModal visible={rosterModalOpen} onRequestClose={() => setRosterModalOpen(false)}>
        <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '85%', gap: 10, paddingBottom: 24 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{_t('Assign Shift Roster')}</Text>
            <TouchableOpacity onPress={() => setRosterModalOpen(false)}><X size={20} color={colors.textMuted} /></TouchableOpacity>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {shifts.map((s) => (
              <Button key={String(s.id)} title={s.name} variant={rosterForm.shift_id === String(s.id) ? 'primary' : 'outline'} style={{ height: 30, paddingHorizontal: 10 }} onPress={() => setRosterForm((f) => ({ ...f, shift_id: String(s.id) }))} />
            ))}
          </ScrollView>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {employees.map((e) => (
              <Button key={String(e.id)} title={`${e.first_name} ${e.last_name}`} variant={rosterForm.employee_id === String(e.id) ? 'primary' : 'outline'} style={{ height: 30, paddingHorizontal: 10 }} onPress={() => setRosterForm((f) => ({ ...f, employee_id: String(e.id) }))} />
            ))}
          </ScrollView>
          <DatePickerField label={_t('Effective From')} value={rosterForm.effective_from} onChange={(v) => setRosterForm((f) => ({ ...f, effective_from: v }))} />
          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textMuted }}>{_t('Day Rule (Optional)')}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
                <Button
                  key={d || 'all'}
                  title={d || _t('All Days')}
                  variant={rosterForm.day_of_week === d ? 'primary' : 'outline'}
                  style={{ height: 30, paddingHorizontal: 10 }}
                  onPress={() => setRosterForm((f) => ({ ...f, day_of_week: d }))}
                />
              ))}
            </ScrollView>
          </View>
          <Button title={_t('Assign Shift')} onPress={handleAssignRoster} loading={saving} />
        </Card>
      </KeyboardModal>

      {/* Add / Edit Holiday Modal */}
      <KeyboardModal visible={modalOpen} onRequestClose={() => setModalOpen(false)}>
          <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '88%', gap: 12, paddingBottom: 24 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>
                {editingHoliday ? _t("Edit Holiday") : _t("Add Company Holiday")}
              </Text>
              <TouchableOpacity onPress={() => setModalOpen(false)}>
                <X size={20} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12 }}>
              <FieldInput label={_t("Holiday Name *")} value={name} onChangeText={setName} placeholder={_t("Diwali / New Year")} />
              <DatePickerField label={_t("Holiday Date *")} value={date} onChange={setDate} />
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <Button title={_t("Cancel")} variant="outline" onPress={() => setModalOpen(false)} style={{ flex: 1 }} />
                <Button title={_t("Save Holiday")} onPress={handleSave} loading={saving} style={{ flex: 1 }} />
              </View>
            </ScrollView>
          </Card>
      </KeyboardModal>
    </View>
  );
}
