import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  Linking,
  Switch,
} from 'react-native';
import * as Location from 'expo-location';
import {
  MapPin,
  Navigation,
  Users,
  Plus,
  LogOut,
  Check,
  Clock,
  PhoneCall,
  Calendar,
  UserPlus,
  RefreshCw,
} from 'lucide-react-native';
import { apiFetch } from '../../../src/api/client';
import { useAuth } from '../../../src/context/AuthContext';
import { useTheme } from '../../../src/context/ThemeContext';
import {
  Card,
  Badge,
  Button,
  KpiCard,
  SearchBar,
  FieldInput,
  KeyboardModal,
  SegmentedControl,
} from '../../../src/components/ui/Primitives';
import { DatePickerField } from '../../../src/components/ui/DateTimePickerField';
import { notify } from '../../../src/utils/feedback';
import { useI18n } from '../../../src/i18n/I18nContext';

const VISIT_TYPES = ['Site Visit', 'Client Meeting', 'Demo', 'Follow-Up Visit', 'Cold Visit', 'Payment Collection'];
const OUTCOMES = ['Interested', 'Proposal Requested', 'Follow-up Required', 'Order Closed', 'Not Available', 'Not Interested'];

function getTodayStr() {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function shiftDate(days: number) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function fmtTime(ts?: string) {
  if (!ts) return '—';
  const norm = String(ts).includes('T') ? String(ts) : String(ts).replace(' ', 'T');
  const d = new Date(norm);
  if (isNaN(d.getTime())) return String(ts);
  return d.toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export default function CRMVisitsAndActivityScreen() {
  const { t: _t } = useI18n();
  const { user } = useAuth();
  const { colors } = useTheme();
  const isManagerOrAdmin = ['Admin', 'Manager', 'Superadmin'].includes(user?.role || '');

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);
  const [leads, setLeads] = useState<any[]>([]);

  const [scopeMode, setScopeMode] = useState<'my_team' | 'all'>(isManagerOrAdmin ? 'all' : 'my_team');
  const [selectedAssocId, setSelectedAssocId] = useState<number | null>(null);
  const [datePreset, setDatePreset] = useState<'today' | '7d' | 'month' | 'all'>('7d');
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<'visits' | 'updates' | 'team'>('visits');

  // Check-in / Log Visit Modal
  const [visitOpen, setVisitOpen] = useState(false);
  const [locating, setLocating] = useState(false);
  const [savingVisit, setSavingVisit] = useState(false);
  const [leadId, setLeadId] = useState<string>('');
  const [clientCompany, setClientCompany] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [visitType, setVisitType] = useState('Site Visit');
  const [completedNow, setCompletedNow] = useState(false);
  const [outcome, setOutcome] = useState('');
  const [summary, setSummary] = useState('');
  const [followupDate, setFollowupDate] = useState('');
  const [gpsAddress, setGpsAddress] = useState('');
  const [gpsCoords, setGpsCoords] = useState<{ lat: number; lng: number } | null>(null);

  // Check-out Modal
  const [checkoutVisit, setCheckoutVisit] = useState<any>(null);
  const [outOutcome, setOutOutcome] = useState('Interested');
  const [outSummary, setOutSummary] = useState('');
  const [outFollowup, setOutFollowup] = useState('');
  const [savingCheckout, setSavingCheckout] = useState(false);

  // Assign Team Modal (Admin/Manager)
  const [teamModalOpen, setTeamModalOpen] = useState(false);
  const [supervisorId, setSupervisorId] = useState<number | null>(null);
  const [selectedSubIds, setSelectedSubIds] = useState<number[]>([]);
  const [savingTeam, setSavingTeam] = useState(false);

  const dateParams = useMemo(() => {
    const today = getTodayStr();
    if (datePreset === 'today') return { from: today, to: today };
    if (datePreset === '7d') return { from: shiftDate(-7), to: today };
    if (datePreset === 'month') {
      const d = new Date();
      return { from: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`, to: today };
    }
    return { from: '', to: '' };
  }, [datePreset]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (isManagerOrAdmin) params.set('scope', scopeMode);
      if (selectedAssocId) params.set('agent_user_id', String(selectedAssocId));
      if (dateParams.from) params.set('date_from', dateParams.from);
      if (dateParams.to) params.set('date_to', dateParams.to);
      if (search.trim()) params.set('search', search.trim());

      const res = await apiFetch(`/crm-visits?${params.toString()}`).catch(() => ({ success: false }));
      if (res?.success) setData(res);
    } finally {
      setLoading(false);
    }
  }, [isManagerOrAdmin, scopeMode, selectedAssocId, dateParams.from, dateParams.to, search]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    apiFetch('/leads')
      .then((res) => {
        if (res?.success && Array.isArray(res.data)) setLeads(res.data);
      })
      .catch(() => {});
  }, []);

  const captureGps = async (onDone?: (lat: number, lng: number, addr: string) => void) => {
    setLocating(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        notify(_t('Location Permission'), _t('Enable location permission to attach GPS coordinates.'));
        return null;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const lat = Number(pos.coords.latitude.toFixed(7));
      const lng = Number(pos.coords.longitude.toFixed(7));
      let addr = `GPS ${lat.toFixed(5)}, ${lng.toFixed(5)}`;
      try {
        const rev = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lng });
        if (rev?.[0]) {
          addr = [rev[0].name, rev[0].street, rev[0].city, rev[0].region].filter(Boolean).join(', ') || addr;
        }
      } catch {
        // fallback to coords label
      }
      if (onDone) onDone(lat, lng, addr);
      return { lat, lng, addr };
    } catch {
      notify(_t('GPS Error'), _t('Could not fetch current GPS location.'));
      return null;
    } finally {
      setLocating(false);
    }
  };

  const openLogVisit = async () => {
    setLeadId('');
    setClientCompany('');
    setContactPerson('');
    setVisitType('Site Visit');
    setCompletedNow(false);
    setOutcome('');
    setSummary('');
    setFollowupDate('');
    setGpsAddress('');
    setGpsCoords(null);
    setVisitOpen(true);
    void captureGps((lat, lng, addr) => {
      setGpsCoords({ lat, lng });
      setGpsAddress(addr);
    });
  };

  const handleSubmitVisit = async () => {
    if (!leadId && !clientCompany.trim() && !contactPerson.trim()) {
      notify(_t('Validation'), _t('Select a Lead or enter Client / Contact name.'));
      return;
    }
    setSavingVisit(true);
    try {
      const res = await apiFetch('/crm-visits', {
        method: 'POST',
        body: JSON.stringify({
          action: completedNow ? 'log_visit' : 'checkin',
          lead_id: leadId ? Number(leadId) : null,
          client_company: clientCompany.trim(),
          contact_person: contactPerson.trim(),
          visit_type: visitType,
          visit_status: completedNow ? 'Completed' : 'Checked In',
          outcome: outcome || null,
          summary: summary.trim(),
          next_followup_date: followupDate.trim() || null,
          checkin_lat: gpsCoords?.lat ?? null,
          checkin_lng: gpsCoords?.lng ?? null,
          checkin_address: gpsAddress.trim() || null,
        }),
      });
      if (res?.success) {
        notify(_t('Saved'), res.message || _t('Visit recorded.'));
        setVisitOpen(false);
        loadData();
      } else {
        notify(_t('Error'), res?.error || _t('Failed to save visit.'));
      }
    } finally {
      setSavingVisit(false);
    }
  };

  const handleCheckoutConfirm = async () => {
    if (!checkoutVisit) return;
    setSavingCheckout(true);
    try {
      const coords = await captureGps();
      const res = await apiFetch('/crm-visits?action=checkout', {
        method: 'POST',
        body: JSON.stringify({
          id: checkoutVisit.id,
          visit_status: 'Completed',
          outcome: outOutcome || null,
          summary: outSummary.trim(),
          next_followup_date: outFollowup.trim() || null,
          checkout_lat: coords?.lat ?? null,
          checkout_lng: coords?.lng ?? null,
          checkout_address: coords?.addr ?? null,
        }),
      });
      if (res?.success) {
        notify(_t('Completed'), res.message || _t('Visit checked out.'));
        setCheckoutVisit(null);
        loadData();
      } else {
        notify(_t('Error'), res?.error || _t('Check-out failed.'));
      }
    } finally {
      setSavingCheckout(false);
    }
  };

  const openTeamAssign = () => {
    const allUsers = data?.all_users || [];
    const sup =
      allUsers.find((u: any) => Number(u.user_id) === Number(user?.id))?.user_id ||
      allUsers[0]?.user_id ||
      null;
    setSupervisorId(sup ? Number(sup) : null);
    if (sup) {
      setSelectedSubIds(
        allUsers
          .filter((u: any) => Number(u.reports_to_user_id) === Number(sup))
          .map((u: any) => Number(u.user_id))
      );
    } else {
      setSelectedSubIds([]);
    }
    setTeamModalOpen(true);
  };

  const handleSelectSupervisor = (supUid: number) => {
    setSupervisorId(supUid);
    const allUsers = data?.all_users || [];
    setSelectedSubIds(
      allUsers
        .filter((u: any) => Number(u.reports_to_user_id) === supUid)
        .map((u: any) => Number(u.user_id))
    );
  };

  const handleSaveTeam = async () => {
    if (!supervisorId) return;
    setSavingTeam(true);
    try {
      const res = await apiFetch('/crm-visits?action=assign_team', {
        method: 'POST',
        body: JSON.stringify({
          supervisor_user_id: supervisorId,
          associate_user_ids: selectedSubIds,
        }),
      });
      if (res?.success) {
        notify(_t('Updated'), res.message || _t('Reporting team updated.'));
        setTeamModalOpen(false);
        loadData();
      } else {
        notify(_t('Error'), res?.error || _t('Could not update reporting team.'));
      }
    } finally {
      setSavingTeam(false);
    }
  };

  const kpis = data?.kpis || {};
  const teamMembers = data?.team_members || [];
  const visits = data?.visits || [];
  const activities = data?.activities || [];
  const allUsers = data?.all_users || [];

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={loadData} />}
      >
        {/* Top Action Row */}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text }}>
              {_t('Visits & Team Activity')}
            </Text>
            <Text style={{ fontSize: 12, color: colors.textMuted }}>
              {data?.has_team
                ? `${kpis.assigned_reports_count || 0} ${_t('assigned associate(s) reporting to you')}`
                : _t('Field visits, check-ins & lead updates')}
            </Text>
          </View>
          <Button
            title={_t('Log Visit')}
            style={{ height: 36, paddingHorizontal: 12 }}
            icon={<Plus size={14} color={colors.primaryText} />}
            onPress={openLogVisit}
          />
        </View>

        {/* Scope & Date Filter Bar */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          {isManagerOrAdmin && (
            <>
              <Button
                title={_t('All Reps')}
                variant={scopeMode === 'all' ? 'primary' : 'outline'}
                style={{ height: 32, paddingHorizontal: 10 }}
                onPress={() => {
                  setScopeMode('all');
                  setSelectedAssocId(null);
                }}
              />
              <Button
                title={_t('My Team')}
                variant={scopeMode === 'my_team' ? 'primary' : 'outline'}
                style={{ height: 32, paddingHorizontal: 10 }}
                onPress={() => {
                  setScopeMode('my_team');
                  setSelectedAssocId(null);
                }}
              />
              <Button
                title={_t('Assign Team')}
                variant="outline"
                style={{ height: 32, paddingHorizontal: 10 }}
                icon={<UserPlus size={13} color={colors.accent} />}
                onPress={openTeamAssign}
              />
            </>
          )}
          {(
            [
              { k: 'today', l: 'Today' },
              { k: '7d', l: '7 Days' },
              { k: 'month', l: 'Month' },
              { k: 'all', l: 'All' },
            ] as const
          ).map((d) => (
            <Button
              key={d.k}
              title={d.l}
              variant={datePreset === d.k ? 'primary' : 'outline'}
              style={{ height: 32, paddingHorizontal: 10 }}
              onPress={() => setDatePreset(d.k)}
            />
          ))}
        </ScrollView>

        {/* Individual Associate Selector Strip */}
        {teamMembers.length > 0 ? (
          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textSubtle, textTransform: 'uppercase' }}>
              {_t('Assigned Individuals')} ({teamMembers.length})
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              <TouchableOpacity
                onPress={() => setSelectedAssocId(null)}
                style={{
                  paddingHorizontal: 12,
                  paddingVertical: 9,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: selectedAssocId === null ? colors.primary : colors.border,
                  backgroundColor: selectedAssocId === null ? colors.primary : colors.card,
                  minWidth: 105,
                }}
              >
                <Text style={{ fontSize: 12, fontWeight: '800', color: selectedAssocId === null ? colors.primaryText : colors.text }}>
                  {_t('All Team')}
                </Text>
                <Text style={{ fontSize: 10.5, color: selectedAssocId === null ? colors.primaryText : colors.textMuted }}>
                  {teamMembers.length} {_t('staff')}
                </Text>
              </TouchableOpacity>

              {teamMembers.map((m: any) => {
                const active = Number(selectedAssocId) === Number(m.user_id);
                return (
                  <TouchableOpacity
                    key={m.user_id}
                    onPress={() => setSelectedAssocId(active ? null : m.user_id)}
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 9,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: active ? colors.accent : colors.border,
                      backgroundColor: active ? colors.accentBg : colors.card,
                      minWidth: 145,
                      maxWidth: 190,
                    }}
                  >
                    <Text style={{ fontSize: 12.5, fontWeight: '800', color: colors.text }} numberOfLines={1}>
                      {m.full_name}{m.is_self ? ' (You)' : ''}
                    </Text>
                    <Text style={{ fontSize: 10.5, color: colors.textMuted, marginTop: 1 }} numberOfLines={1}>
                      {m.visits_total} visits • {m.activities_count} updates
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        ) : null}

        {/* KPI Cards */}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <KpiCard
            label={_t('Client Visits')}
            value={kpis.total_visits || 0}
            subtitle={`${kpis.active_checkins || 0} active • ${kpis.completed_visits || 0} done`}
            icon={<MapPin size={16} color={colors.accent} />}
          />
          <KpiCard
            label={_t('Lead Updates')}
            value={kpis.total_activities || 0}
            subtitle={`${kpis.calls_count || 0} calls • ${kpis.leads_touched || 0} leads`}
            icon={<PhoneCall size={16} color={colors.success} />}
          />
        </View>

        <SearchBar
          value={search}
          onChangeText={setSearch}
          placeholder={_t('Search lead, client, location, or notes...')}
        />

        <SegmentedControl
          value={tab}
          onChange={(v) => setTab(v as any)}
          options={[
            { key: 'visits', label: `${_t('Visits')} (${visits.length})` },
            { key: 'updates', label: `${_t('Updates')} (${activities.length})` },
            { key: 'team', label: `${_t('Team')} (${teamMembers.length})` },
          ]}
        />

        {tab === 'visits' ? (
          visits.length === 0 ? (
            <Card style={{ padding: 20, alignItems: 'center' }}>
              <Text style={{ fontSize: 12.5, color: colors.textMuted }}>{_t('No visits recorded for this filter.')}</Text>
            </Card>
          ) : (
            visits.map((v: any) => {
              const lat = v.checkout_lat ?? v.checkin_lat;
              const lng = v.checkout_lng ?? v.checkin_lng;
              const addr = v.checkout_address || v.checkin_address;
              return (
                <Card key={v.id} style={{ gap: 8, padding: 14 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 14.5, fontWeight: '800', color: colors.text }} numberOfLines={1}>
                        {v.linked_lead_name || v.lead_name || v.client_company || v.contact_person}
                      </Text>
                      <Text style={{ fontSize: 11.5, color: colors.textMuted }}>
                        {v.agent_name} • {v.visit_type}
                      </Text>
                    </View>
                    <Badge
                      label={v.visit_status}
                      tone={v.visit_status === 'Completed' ? 'success' : v.visit_status === 'Checked In' ? 'accent' : 'danger'}
                    />
                  </View>

                  <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <Text style={{ fontSize: 11.5, color: colors.textMuted }}>
                      In: {fmtTime(v.checkin_at)}
                      {v.checkout_at ? ` → Out: ${fmtTime(v.checkout_at)}` : ''}
                      {v.duration_minutes != null ? ` (${v.duration_minutes}m)` : ''}
                    </Text>
                    {v.outcome ? <Badge label={v.outcome} tone="info" /> : null}
                  </View>

                  {addr ? (
                    <TouchableOpacity
                      onPress={() => lat && lng && Linking.openURL(`https://www.google.com/maps?q=${lat},${lng}`).catch(() => {})}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                    >
                      <MapPin size={13} color={colors.accent} />
                      <Text style={{ fontSize: 11.5, color: colors.accent, flex: 1 }} numberOfLines={1}>
                        {addr}
                      </Text>
                    </TouchableOpacity>
                  ) : null}

                  {v.summary ? (
                    <Text style={{ fontSize: 12.5, color: colors.text, lineHeight: 18 }}>{v.summary}</Text>
                  ) : null}

                  {v.visit_status === 'Checked In' ? (
                    <Button
                      title={_t('Check Out & Complete Visit')}
                      style={{ height: 34, marginTop: 2 }}
                      icon={<LogOut size={13} color={colors.primaryText} />}
                      onPress={() => {
                        setCheckoutVisit(v);
                        setOutOutcome(v.outcome || 'Interested');
                        setOutSummary(v.summary || '');
                        setOutFollowup(v.next_followup_date || '');
                      }}
                    />
                  ) : null}
                </Card>
              );
            })
          )
        ) : null}

        {tab === 'updates' ? (
          activities.length === 0 ? (
            <Card style={{ padding: 20, alignItems: 'center' }}>
              <Text style={{ fontSize: 12.5, color: colors.textMuted }}>{_t('No lead updates found.')}</Text>
            </Card>
          ) : (
            activities.map((a: any) => (
              <Card key={a.id} style={{ gap: 6, padding: 13 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                    <Badge label={a.activity_type} tone="accent" />
                    <Text style={{ fontSize: 13, fontWeight: '800', color: colors.text }} numberOfLines={1}>
                      {a.agent_name}
                    </Text>
                  </View>
                  <Text style={{ fontSize: 10.5, color: colors.textSubtle }}>{fmtTime(a.logged_at)}</Text>
                </View>
                {a.lead_name ? (
                  <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textMuted }}>
                    Lead: {a.lead_name}{a.lead_status ? ` (${a.lead_status})` : ''}
                  </Text>
                ) : null}
                <Text style={{ fontSize: 12.5, color: colors.text, lineHeight: 17 }}>{a.details}</Text>
              </Card>
            ))
          )
        ) : null}

        {tab === 'team' ? (
          teamMembers.map((m: any) => (
            <TouchableOpacity
              key={m.user_id}
              onPress={() => {
                setSelectedAssocId(m.user_id);
                setTab('visits');
              }}
              activeOpacity={0.8}
            >
              <Card style={{ gap: 6, padding: 13 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <View>
                    <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>
                      {m.full_name}{m.is_self ? ' (You)' : ''}
                    </Text>
                    <Text style={{ fontSize: 11.5, color: colors.textMuted }}>
                      {m.role}{m.reports_to_name ? ` • Reports to ${m.reports_to_name}` : ''}
                    </Text>
                  </View>
                  <Badge label={`${m.visits_total} visits`} tone="accent" />
                </View>
                <Text style={{ fontSize: 11.5, color: colors.textMuted }}>
                  Calls: {m.calls_count} • Meetings: {m.meetings_count} • Updates: {m.updates_count} • Leads: {m.leads_touched}
                </Text>
                {m.last_location_address ? (
                  <Text style={{ fontSize: 11, color: colors.textSubtle }} numberOfLines={1}>
                    Last seen: {m.last_location_address}
                  </Text>
                ) : null}
              </Card>
            </TouchableOpacity>
          ))
        ) : null}
      </ScrollView>

      {/* CHECK IN / LOG VISIT MODAL */}
      <KeyboardModal visible={visitOpen} onRequestClose={() => setVisitOpen(false)}>
        <Card style={{ width: '100%', padding: 16, gap: 10, maxHeight: '92%' }}>
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{_t('Check In / Log Visit')}</Text>

            <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted }}>{_t('LINKED LEAD (OPTIONAL)')}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              <Button
                title={_t('Walk-in / No Lead')}
                variant={leadId === '' ? 'primary' : 'outline'}
                style={{ height: 30, paddingHorizontal: 10 }}
                onPress={() => setLeadId('')}
              />
              {leads.slice(0, 20).map((l: any) => (
                <Button
                  key={l.id}
                  title={l.name}
                  variant={leadId === String(l.id) ? 'primary' : 'outline'}
                  style={{ height: 30, paddingHorizontal: 10 }}
                  onPress={() => setLeadId(String(l.id))}
                />
              ))}
            </ScrollView>

            <FieldInput
              label={_t('Client / Company Name')}
              value={clientCompany}
              onChangeText={setClientCompany}
              placeholder={_t('e.g. Acme Distributors')}
            />
            <FieldInput
              label={_t('Contact Person')}
              value={contactPerson}
              onChangeText={setContactPerson}
              placeholder={_t('Person met')}
            />

            <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted }}>{_t('VISIT TYPE')}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {VISIT_TYPES.map((vt) => (
                <Button
                  key={vt}
                  title={vt}
                  variant={visitType === vt ? 'primary' : 'outline'}
                  style={{ height: 30, paddingHorizontal: 10 }}
                  onPress={() => setVisitType(vt)}
                />
              ))}
            </ScrollView>

            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 12.5, fontWeight: '600', color: colors.text }}>{_t('Mark Completed Immediately')}</Text>
              <Switch value={completedNow} onValueChange={setCompletedNow} />
            </View>

            <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted }}>{_t('OUTCOME (OPTIONAL)')}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {OUTCOMES.map((o) => (
                <Button
                  key={o}
                  title={o}
                  variant={outcome === o ? 'primary' : 'outline'}
                  style={{ height: 30, paddingHorizontal: 10 }}
                  onPress={() => setOutcome(outcome === o ? '' : o)}
                />
              ))}
            </ScrollView>

            <FieldInput
              label={_t('Location / Address')}
              value={gpsAddress}
              onChangeText={setGpsAddress}
              placeholder={locating ? _t('Capturing GPS...') : _t('Address or GPS location')}
            />
            <Button
              title={locating ? _t('Locating GPS...') : _t('Refresh GPS Location')}
              variant="outline"
              style={{ height: 32 }}
              icon={<Navigation size={13} color={colors.accent} />}
              onPress={() =>
                captureGps((lat, lng, addr) => {
                  setGpsCoords({ lat, lng });
                  setGpsAddress(addr);
                })
              }
            />

            <DatePickerField
              label={_t('Next Follow-up Date')}
              value={followupDate}
              clearable
              onChange={setFollowupDate}
            />
            <FieldInput
              label={_t('Visit Summary / Notes')}
              value={summary}
              onChangeText={setSummary}
              multiline
              placeholder={_t('Discussion notes, requirements, next steps...')}
            />

            <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
              <Button title={_t('Cancel')} variant="outline" style={{ flex: 1 }} onPress={() => setVisitOpen(false)} />
              <Button
                title={completedNow ? _t('Log Visit') : _t('Check In')}
                loading={savingVisit}
                style={{ flex: 1 }}
                onPress={handleSubmitVisit}
              />
            </View>
          </ScrollView>
        </Card>
      </KeyboardModal>

      {/* CHECK-OUT MODAL */}
      <KeyboardModal visible={Boolean(checkoutVisit)} onRequestClose={() => setCheckoutVisit(null)}>
        <Card style={{ width: '100%', padding: 16, gap: 10 }}>
          <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{_t('Complete & Check Out')}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {OUTCOMES.map((o) => (
              <Button
                key={o}
                title={o}
                variant={outOutcome === o ? 'primary' : 'outline'}
                style={{ height: 30, paddingHorizontal: 10 }}
                onPress={() => setOutOutcome(o)}
              />
            ))}
          </ScrollView>
          <DatePickerField
            label={_t('Next Follow-up Date')}
            value={outFollowup}
            clearable
            onChange={setOutFollowup}
          />
          <FieldInput
            label={_t('Visit Outcome Notes')}
            value={outSummary}
            onChangeText={setOutSummary}
            multiline
            placeholder={_t('Summarize visit outcome...')}
          />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button title={_t('Cancel')} variant="outline" style={{ flex: 1 }} onPress={() => setCheckoutVisit(null)} />
            <Button title={_t('Complete Visit')} loading={savingCheckout} style={{ flex: 1 }} onPress={handleCheckoutConfirm} />
          </View>
        </Card>
      </KeyboardModal>

      {/* ASSIGN REPORTING TEAM MODAL (ADMIN/MANAGER) */}
      <KeyboardModal visible={teamModalOpen} onRequestClose={() => setTeamModalOpen(false)}>
        <Card style={{ width: '100%', padding: 16, gap: 10, maxHeight: '90%' }}>
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{_t('Assign Sales Reporting Team')}</Text>
            <Text style={{ fontSize: 11.5, color: colors.textMuted }}>
              {_t('Select a Supervisor/User, then tap the Sales Associates who report to them.')}
            </Text>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {allUsers.map((u: any) => (
                <Button
                  key={u.user_id}
                  title={u.full_name}
                  variant={supervisorId === Number(u.user_id) ? 'primary' : 'outline'}
                  style={{ height: 30, paddingHorizontal: 10 }}
                  onPress={() => handleSelectSupervisor(Number(u.user_id))}
                />
              ))}
            </ScrollView>

            <View style={{ gap: 6 }}>
              {allUsers
                .filter((u: any) => Number(u.user_id) !== supervisorId)
                .map((u: any) => {
                  const checked = selectedSubIds.includes(Number(u.user_id));
                  return (
                    <TouchableOpacity
                      key={u.user_id}
                      onPress={() =>
                        setSelectedSubIds((p) =>
                          p.includes(Number(u.user_id))
                            ? p.filter((x) => x !== Number(u.user_id))
                            : [...p, Number(u.user_id)]
                        )
                      }
                      style={{
                        flexDirection: 'row',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: 10,
                        borderRadius: 10,
                        borderWidth: 1,
                        borderColor: checked ? colors.accent : colors.border,
                        backgroundColor: checked ? colors.accentBg : colors.card,
                      }}
                    >
                      <View>
                        <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{u.full_name}</Text>
                        <Text style={{ fontSize: 11, color: colors.textMuted }}>{u.role}</Text>
                      </View>
                      {checked ? <Check size={16} color={colors.accent} /> : null}
                    </TouchableOpacity>
                  );
                })}
            </View>

            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button title={_t('Cancel')} variant="outline" style={{ flex: 1 }} onPress={() => setTeamModalOpen(false)} />
              <Button title={_t('Save Team')} loading={savingTeam} style={{ flex: 1 }} onPress={handleSaveTeam} />
            </View>
          </ScrollView>
        </Card>
      </KeyboardModal>
    </View>
  );
}
