import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  Switch,
} from 'react-native';
import {
  Trophy,
  Plus,
  Edit2,
  Trash2,
  X,
  MessageSquare,
  Sparkles,
  Users,
} from 'lucide-react-native';
import { apiFetch } from '../../../src/api/client';
import { useTheme } from '../../../src/context/ThemeContext';
import { useAuth } from '../../../src/context/AuthContext';
import { Card, Badge, Button, FieldInput, KeyboardModal, SearchBar } from '../../../src/components/ui/Primitives';
import { getLocalDateString, getStatusTone } from '../../../src/constants/hrms';
import { confirmAction, notify } from '../../../src/utils/feedback';
import { useI18n } from '../../../src/i18n/I18nContext';

type PmsTab = 'okrs' | 'appraisals' | 'feedback' | 'cycles';

const GOAL_CATEGORIES = ['Delivery', 'Revenue / Growth', 'Quality', 'Learning', 'Leadership'];
const GOAL_STATUSES = ['Not Started', 'In Progress', 'Completed', 'At Risk'];

export default function HRMSPerformanceScreen() {
  const { t: _t } = useI18n();
  const { colors } = useTheme();
  const { user } = useAuth();
  const isAdmin = ['Admin', 'Manager', 'Superadmin'].includes(user?.role || '');

  const [tab, setTab] = useState<PmsTab>('okrs');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');

  const [summary, setSummary] = useState<any>({});
  const [cycles, setCycles] = useState<any[]>([]);
  const [goals, setGoals] = useState<any[]>([]);
  const [reviews, setReviews] = useState<any[]>([]);
  const [feedbackList, setFeedbackList] = useState<any[]>([]);
  const [employees, setEmployees] = useState<any[]>([]);
  const [myEmpId, setMyEmpId] = useState<number | null>(null);

  // Goal Modal
  const [goalOpen, setGoalOpen] = useState(false);
  const [goalForm, setGoalForm] = useState({
    id: 0,
    employee_id: '',
    cycle_id: '',
    title: '',
    category: 'Delivery',
    weightage: '25',
    progress: '0',
    due_date: '',
    status: 'In Progress',
    krTitle: '',
    krCurrent: '0',
    krTarget: '100',
  });

  // Cycle Modal
  const [cycleOpen, setCycleOpen] = useState(false);
  const [cycleForm, setCycleForm] = useState({
    name: `Annual Appraisal ${new Date().getFullYear()}`,
    start_date: `${new Date().getFullYear()}-01-01`,
    end_date: `${new Date().getFullYear()}-12-31`,
    okr_weightage: '60',
    competency_weightage: '40',
    launch_reviews: true,
  });

  // Review Modal
  const [reviewModal, setReviewModal] = useState<{ item: any; mode: 'self' | 'manager' } | null>(null);
  const [reviewForm, setReviewForm] = useState({
    self_rating: '4',
    self_comments: '',
    manager_rating: '4',
    manager_comments: '',
    recommended_hike_pct: '',
    promotion_recommended: false,
  });

  // Feedback Modal
  const [fbOpen, setFbOpen] = useState(false);
  const [fbForm, setFbForm] = useState({
    employee_id: '',
    feedback_type: 'Kudos',
    message: '',
    is_private: false,
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qEss = isAdmin ? '' : '&ess=1';
      const [sRes, cRes, gRes, rRes, fRes, eRes] = await Promise.all([
        apiFetch(`/hrms/pms?${isAdmin ? '' : 'ess=1'}`).catch(() => null),
        apiFetch('/hrms/pms?action=cycles').catch(() => null),
        apiFetch(`/hrms/pms?action=goals${qEss}`).catch(() => null),
        apiFetch(`/hrms/pms?action=reviews${qEss}`).catch(() => null),
        apiFetch(`/hrms/pms?action=feedback${qEss}`).catch(() => null),
        apiFetch('/hrms/employees?status=Active').catch(() => null),
      ]);

      if (sRes?.success && sRes.data) {
        setSummary(sRes.data);
        if (sRes.data.my_employee_id != null) setMyEmpId(Number(sRes.data.my_employee_id));
      }
      if (cRes?.success && Array.isArray(cRes.data)) setCycles(cRes.data);
      if (gRes?.success && Array.isArray(gRes.data)) setGoals(gRes.data);
      if (rRes?.success && Array.isArray(rRes.data)) setReviews(rRes.data);
      if (fRes?.success && Array.isArray(fRes.data)) setFeedbackList(fRes.data);
      if (eRes?.success && Array.isArray(eRes.data)) setEmployees(eRes.data);
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openNewGoal = () => {
    setGoalForm({
      id: 0,
      employee_id: myEmpId ? String(myEmpId) : (employees[0]?.id ? String(employees[0].id) : ''),
      cycle_id: cycles[0]?.id ? String(cycles[0].id) : '',
      title: '',
      category: 'Delivery',
      weightage: '25',
      progress: '0',
      due_date: cycles[0]?.end_date || getLocalDateString(),
      status: 'In Progress',
      krTitle: '',
      krCurrent: '0',
      krTarget: '100',
    });
    setGoalOpen(true);
  };

  const openEditGoal = (g: any) => {
    const firstKr = Array.isArray(g.key_results) && g.key_results[0] ? g.key_results[0] : null;
    setGoalForm({
      id: Number(g.id),
      employee_id: String(g.employee_id),
      cycle_id: g.cycle_id ? String(g.cycle_id) : '',
      title: g.title || '',
      category: g.category || 'Delivery',
      weightage: String(g.weightage ?? '25'),
      progress: String(g.progress ?? '0'),
      due_date: g.due_date || '',
      status: g.status || 'In Progress',
      krTitle: firstKr?.title || '',
      krCurrent: String(firstKr?.current_val ?? g.progress ?? '0'),
      krTarget: String(firstKr?.target_val ?? '100'),
    });
    setGoalOpen(true);
  };

  const handleSaveGoal = async () => {
    if (!goalForm.title.trim()) {
      notify(_t("Required"), _t("Enter objective title."));
      return;
    }
    setSaving(true);
    try {
      const krs = goalForm.krTitle.trim()
        ? [{
            title: goalForm.krTitle.trim(),
            current_val: parseFloat(goalForm.krCurrent) || 0,
            target_val: parseFloat(goalForm.krTarget) || 100,
            unit: '%',
          }]
        : [];
      const res = await apiFetch('/hrms/pms?action=goal', {
        method: 'POST',
        body: JSON.stringify({
          id: goalForm.id || undefined,
          employee_id: goalForm.employee_id || undefined,
          cycle_id: goalForm.cycle_id ? Number(goalForm.cycle_id) : null,
          title: goalForm.title.trim(),
          category: goalForm.category,
          weightage: parseFloat(goalForm.weightage) || 25,
          progress: parseFloat(goalForm.progress) || 0,
          due_date: goalForm.due_date.trim() || null,
          status: goalForm.status,
          key_results: krs,
        }),
      });
      if (res.success) {
        notify(_t("Saved"), res.message || _t("OKR saved."));
        setGoalOpen(false);
        void loadData();
      } else {
        notify(_t("Error"), res.error || _t("Failed to save OKR."));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteGoal = async (id: number) => {
    const ok = await confirmAction(_t("Delete OKR"), _t("Remove this objective?"), _t("Delete"), true);
    if (!ok) return;
    const res = await apiFetch(`/hrms/pms?action=goal&id=${id}`, { method: 'DELETE' });
    if (res.success) {
      notify(_t("Deleted"), _t("OKR deleted."));
      void loadData();
    } else {
      notify(_t("Error"), res.error || _t("Could not delete."));
    }
  };

  const handleCreateCycle = async () => {
    if (!cycleForm.name.trim()) return;
    setSaving(true);
    try {
      const res = await apiFetch('/hrms/pms?action=cycle', {
        method: 'POST',
        body: JSON.stringify({
          name: cycleForm.name.trim(),
          start_date: cycleForm.start_date.trim(),
          end_date: cycleForm.end_date.trim(),
          okr_weightage: parseFloat(cycleForm.okr_weightage) || 60,
          competency_weightage: parseFloat(cycleForm.competency_weightage) || 40,
          launch_reviews: cycleForm.launch_reviews,
        }),
      });
      if (res.success) {
        notify(_t("Launched"), res.message || _t("Appraisal cycle created."));
        setCycleOpen(false);
        void loadData();
      } else {
        notify(_t("Error"), res.error || _t("Failed to create cycle."));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitReview = async () => {
    if (!reviewModal) return;
    const { item, mode } = reviewModal;
    setSaving(true);
    try {
      const action = mode === 'self' ? 'self_review' : 'manager_review';
      const res = await apiFetch(`/hrms/pms?action=${action}`, {
        method: 'POST',
        body: JSON.stringify({
          id: item.id,
          self_rating: parseFloat(reviewForm.self_rating) || 4,
          self_comments: reviewForm.self_comments.trim(),
          manager_rating: parseFloat(reviewForm.manager_rating) || 4,
          manager_comments: reviewForm.manager_comments.trim(),
          recommended_hike_pct: reviewForm.recommended_hike_pct.trim() !== '' ? parseFloat(reviewForm.recommended_hike_pct) : '',
          promotion_recommended: reviewForm.promotion_recommended ? 1 : 0,
        }),
      });
      if (res.success) {
        notify(_t("Saved"), res.message || _t("Evaluation saved."));
        setReviewModal(null);
        void loadData();
      } else {
        notify(_t("Error"), res.error || _t("Failed to save review."));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleAcknowledge = async (id: number) => {
    const res = await apiFetch('/hrms/pms?action=acknowledge', {
      method: 'POST',
      body: JSON.stringify({ id }),
    });
    if (res.success) {
      notify(_t("Acknowledged"), _t("Appraisal acknowledged."));
      void loadData();
    }
  };

  const handlePostFeedback = async () => {
    const empId = fbForm.employee_id || (myEmpId ? String(myEmpId) : (employees[0]?.id ? String(employees[0].id) : ''));
    if (!empId || !fbForm.message.trim()) {
      notify(_t("Required"), _t("Select employee and write feedback."));
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch('/hrms/pms?action=feedback', {
        method: 'POST',
        body: JSON.stringify({
          employee_id: Number(empId),
          feedback_type: fbForm.feedback_type,
          message: fbForm.message.trim(),
          is_private: fbForm.is_private ? 1 : 0,
        }),
      });
      if (res.success) {
        notify(_t("Posted"), res.message || _t("Feedback shared."));
        setFbOpen(false);
        setFbForm({ employee_id: '', feedback_type: 'Kudos', message: '', is_private: false });
        void loadData();
      } else {
        notify(_t("Error"), res.error || _t("Failed to post feedback."));
      }
    } finally {
      setSaving(false);
    }
  };

  const q = search.trim().toLowerCase();
  const visibleGoals = q
    ? goals.filter((g) => `${g.title || ''} ${g.employee_name || ''} ${g.category || ''}`.toLowerCase().includes(q))
    : goals;
  const visibleReviews = q
    ? reviews.filter((r) => `${r.employee_name || ''} ${r.cycle_name || ''} ${r.performance_band || ''}`.toLowerCase().includes(q))
    : reviews;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ backgroundColor: colors.card, borderBottomWidth: 1, borderBottomColor: colors.border }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ padding: 10, gap: 6 }}>
          <Button title={`${_t("OKRs")} (${goals.length})`} variant={tab === 'okrs' ? 'primary' : 'outline'} style={{ height: 32, paddingHorizontal: 12 }} onPress={() => setTab('okrs')} />
          <Button title={`${_t("Appraisals")} (${reviews.length})`} variant={tab === 'appraisals' ? 'primary' : 'outline'} style={{ height: 32, paddingHorizontal: 12 }} onPress={() => setTab('appraisals')} />
          <Button title={`${_t("Kudos")} (${feedbackList.length})`} variant={tab === 'feedback' ? 'primary' : 'outline'} style={{ height: 32, paddingHorizontal: 12 }} onPress={() => setTab('feedback')} />
          {isAdmin ? (
            <Button title={`${_t("Cycles")} (${cycles.length})`} variant={tab === 'cycles' ? 'primary' : 'outline'} style={{ height: 32, paddingHorizontal: 12 }} onPress={() => setTab('cycles')} />
          ) : null}
        </ScrollView>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={loadData} />}
      >
        {/* Summary KPI Strip */}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Card style={{ flex: 1, padding: 11 }}>
            <Text style={{ fontSize: 10, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' }}>{_t("Avg OKR")}</Text>
            <Text style={{ fontSize: 18, fontWeight: '800', color: colors.accent, marginTop: 2 }}>{summary.avg_okr_progress || 0}%</Text>
          </Card>
          <Card style={{ flex: 1, padding: 11 }}>
            <Text style={{ fontSize: 10, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' }}>{_t("Pending")}</Text>
            <Text style={{ fontSize: 18, fontWeight: '800', color: colors.warning, marginTop: 2 }}>
              {(summary.pending_self_reviews || 0) + (summary.pending_manager_reviews || 0)}
            </Text>
          </Card>
          <Card style={{ flex: 1, padding: 11 }}>
            <Text style={{ fontSize: 10, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' }}>{_t("Avg Rating")}</Text>
            <Text style={{ fontSize: 18, fontWeight: '800', color: colors.success, marginTop: 2 }}>
              {summary.avg_final_rating > 0 ? `${summary.avg_final_rating}/5` : '—'}
            </Text>
          </Card>
        </View>

        {/* Actions */}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button
            title={_t("New OKR")}
            icon={<Plus size={14} color="#ffffff" />}
            style={{ flex: 1, height: 36, backgroundColor: colors.accent }}
            onPress={openNewGoal}
          />
          <Button
            title={_t("Give Kudos")}
            variant="outline"
            icon={<MessageSquare size={14} color={colors.accent} />}
            style={{ flex: 1, height: 36 }}
            onPress={() => {
              setFbForm({ employee_id: employees[0]?.id ? String(employees[0].id) : '', feedback_type: 'Kudos', message: '', is_private: false });
              setFbOpen(true);
            }}
          />
          {isAdmin ? (
            <Button
              title={_t("Cycle")}
              variant="outline"
              icon={<Sparkles size={14} color={colors.accent} />}
              style={{ height: 36, paddingHorizontal: 12 }}
              onPress={() => setCycleOpen(true)}
            />
          ) : null}
        </View>

        <SearchBar value={search} onChangeText={setSearch} placeholder={_t("Search OKRs, staff, cycles...")} />

        {/* OKRs TAB */}
        {tab === 'okrs' ? (
          visibleGoals.length === 0 ? (
            <Card><Text style={{ textAlign: 'center', color: colors.textMuted, paddingVertical: 18 }}>{_t("No OKRs defined yet.")}</Text></Card>
          ) : (
            visibleGoals.map((g) => (
              <Card key={String(g.id)} style={{ gap: 8 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>{g.title}</Text>
                    <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 1 }}>
                      {g.employee_name} • {g.category} ({g.weightage}%)
                    </Text>
                  </View>
                  <Text style={{ fontSize: 16, fontWeight: '800', color: colors.accent }}>{g.progress}%</Text>
                </View>

                <View style={{ height: 6, borderRadius: 999, backgroundColor: colors.cardMuted, overflow: 'hidden' }}>
                  <View style={{ width: `${Math.min(100, Math.max(0, Number(g.progress || 0)))}%`, height: '100%', backgroundColor: colors.accent }} />
                </View>

                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Badge label={g.status} tone={getStatusTone(g.status)} />
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    <Button title={_t("Check-In")} variant="outline" style={{ height: 28, paddingHorizontal: 10 }} icon={<Edit2 size={12} color={colors.accent} />} onPress={() => openEditGoal(g)} />
                    <Button title="" variant="outline" style={{ width: 32, height: 28, paddingHorizontal: 0 }} icon={<Trash2 size={12} color={colors.danger} />} onPress={() => handleDeleteGoal(Number(g.id))} />
                  </View>
                </View>
              </Card>
            ))
          )
        ) : null}

        {/* APPRAISALS TAB */}
        {tab === 'appraisals' ? (
          visibleReviews.length === 0 ? (
            <Card><Text style={{ textAlign: 'center', color: colors.textMuted, paddingVertical: 18 }}>{_t("No appraisal reviews yet.")}</Text></Card>
          ) : (
            visibleReviews.map((r) => (
              <Card key={String(r.id)} style={{ gap: 8 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>{r.employee_name}</Text>
                    <Text style={{ fontSize: 11, color: colors.textMuted }}>{r.cycle_name}</Text>
                  </View>
                  <Badge label={r.status} tone={getStatusTone(r.status)} />
                </View>
                <Text style={{ fontSize: 11.5, color: colors.textMuted }}>
                  OKR: {Number(r.status === 'Completed' || r.status === 'Acknowledged' ? r.okr_score_pct : r.live_okr_pct || 0).toFixed(0)}%
                  {' • '}Self: {r.self_rating || '—'}/5
                  {' • '}Mgr: {r.manager_rating || '—'}/5
                </Text>
                {r.final_rating ? (
                  <Text style={{ fontSize: 13, fontWeight: '800', color: colors.success }}>
                    Final: {r.final_rating}/5 ({r.performance_band})
                    {r.recommended_hike_pct != null ? ` • +${r.recommended_hike_pct}% Hike` : ''}
                  </Text>
                ) : null}
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {(Number(r.employee_id) === Number(myEmpId) || isAdmin) && r.status === 'Pending Self-Review' ? (
                    <Button
                      title={_t("Self Review")}
                      variant="outline"
                      style={{ flex: 1, height: 32 }}
                      onPress={() => {
                        setReviewForm({
                          self_rating: String(r.self_rating || '4'),
                          self_comments: r.self_comments || '',
                          manager_rating: String(r.manager_rating || '4'),
                          manager_comments: r.manager_comments || '',
                          recommended_hike_pct: '',
                          promotion_recommended: false,
                        });
                        setReviewModal({ item: r, mode: 'self' });
                      }}
                    />
                  ) : null}
                  {isAdmin && ['Pending Self-Review', 'Pending Manager Review', 'Completed'].includes(r.status) ? (
                    <Button
                      title={_t("Evaluate")}
                      style={{ flex: 1, height: 32, backgroundColor: colors.accent }}
                      onPress={() => {
                        setReviewForm({
                          self_rating: String(r.self_rating || '4'),
                          self_comments: r.self_comments || '',
                          manager_rating: String(r.manager_rating || '4'),
                          manager_comments: r.manager_comments || '',
                          recommended_hike_pct: r.recommended_hike_pct != null ? String(r.recommended_hike_pct) : '',
                          promotion_recommended: Boolean(Number(r.promotion_recommended)),
                        });
                        setReviewModal({ item: r, mode: 'manager' });
                      }}
                    />
                  ) : null}
                  {r.status === 'Completed' && Number(r.employee_id) === Number(myEmpId) ? (
                    <Button title={_t("Acknowledge")} style={{ flex: 1, height: 32, backgroundColor: colors.success }} onPress={() => handleAcknowledge(Number(r.id))} />
                  ) : null}
                </View>
              </Card>
            ))
          )
        ) : null}

        {/* FEEDBACK / KUDOS TAB */}
        {tab === 'feedback' ? (
          feedbackList.length === 0 ? (
            <Card><Text style={{ textAlign: 'center', color: colors.textMuted, paddingVertical: 18 }}>{_t("No kudos or 1:1 notes yet.")}</Text></Card>
          ) : (
            feedbackList.map((fb) => (
              <Card key={String(fb.id)} style={{ gap: 6 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.text }}>{fb.employee_name}</Text>
                  <Badge label={fb.feedback_type} tone="info" />
                </View>
                <Text style={{ fontSize: 12.5, color: colors.text }}>{fb.message}</Text>
                <Text style={{ fontSize: 10.5, color: colors.textSubtle }}>
                  {_t("From:")} {fb.author_name || 'Team'} • {fb.created_at}
                </Text>
              </Card>
            ))
          )
        ) : null}

        {/* CYCLES TAB (ADMIN) */}
        {tab === 'cycles' && isAdmin ? (
          cycles.map((c) => (
            <Card key={String(c.id)} style={{ gap: 8 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>{c.name}</Text>
                <Badge label={c.status} tone={getStatusTone(c.status)} />
              </View>
              <Text style={{ fontSize: 11.5, color: colors.textMuted }}>
                {c.start_date} → {c.end_date} • OKR {c.okr_weightage}% / Comp {c.competency_weightage}%
              </Text>
              <Button
                title={_t("Enroll Active Staff")}
                variant="outline"
                style={{ height: 32 }}
                icon={<Users size={13} color={colors.accent} />}
                onPress={async () => {
                  const res = await apiFetch('/hrms/pms?action=launch_reviews', {
                    method: 'POST',
                    body: JSON.stringify({ cycle_id: c.id }),
                  });
                  if (res.success) {
                    notify(_t("Enrolled"), res.message || _t("Staff enrolled."));
                    void loadData();
                  }
                }}
              />
            </Card>
          ))
        ) : null}
      </ScrollView>

      {/* Create / Check-In OKR Modal */}
      <KeyboardModal visible={goalOpen} onRequestClose={() => setGoalOpen(false)}>
        <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '90%', paddingBottom: 24, gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{goalForm.id ? _t("Update OKR") : _t("New OKR / Goal")}</Text>
            <TouchableOpacity onPress={() => setGoalOpen(false)}><X size={20} color={colors.textMuted} /></TouchableOpacity>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10 }}>
            {isAdmin && !goalForm.id && employees.length > 0 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {employees.slice(0, 20).map((e) => (
                  <Button
                    key={e.id}
                    title={`${e.first_name} ${e.last_name}`}
                    variant={goalForm.employee_id === String(e.id) ? 'primary' : 'outline'}
                    style={{ height: 28, paddingHorizontal: 10 }}
                    onPress={() => setGoalForm((p) => ({ ...p, employee_id: String(e.id) }))}
                  />
                ))}
              </ScrollView>
            ) : null}
            <FieldInput label={_t("Objective Title *")} value={goalForm.title} onChangeText={(v) => setGoalForm((p) => ({ ...p, title: v }))} placeholder="Ship milestone / revenue target" />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {GOAL_CATEGORIES.map((c) => (
                <Button key={c} title={c} variant={goalForm.category === c ? 'primary' : 'outline'} style={{ height: 28, paddingHorizontal: 10 }} onPress={() => setGoalForm((p) => ({ ...p, category: c }))} />
              ))}
            </ScrollView>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <FieldInput label={_t("Weight (%)")} value={goalForm.weightage} onChangeText={(v) => setGoalForm((p) => ({ ...p, weightage: v }))} keyboardType="numeric" />
              </View>
              <View style={{ flex: 1 }}>
                <FieldInput label={_t("Progress (%)")} value={goalForm.progress} onChangeText={(v) => setGoalForm((p) => ({ ...p, progress: v }))} keyboardType="numeric" />
              </View>
            </View>
            <FieldInput label={_t("Key Result (Optional Metric)")} value={goalForm.krTitle} onChangeText={(v) => setGoalForm((p) => ({ ...p, krTitle: v }))} placeholder="e.g., Close 15 enterprise deals" />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <FieldInput label={_t("KR Current")} value={goalForm.krCurrent} onChangeText={(v) => setGoalForm((p) => ({ ...p, krCurrent: v }))} keyboardType="numeric" />
              </View>
              <View style={{ flex: 1 }}>
                <FieldInput label={_t("KR Target")} value={goalForm.krTarget} onChangeText={(v) => setGoalForm((p) => ({ ...p, krTarget: v }))} keyboardType="numeric" />
              </View>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {GOAL_STATUSES.map((st) => (
                <Button key={st} title={st} variant={goalForm.status === st ? 'primary' : 'outline'} style={{ height: 28, paddingHorizontal: 10 }} onPress={() => setGoalForm((p) => ({ ...p, status: st }))} />
              ))}
            </ScrollView>
            <Button title={_t("Save OKR")} loading={saving} onPress={handleSaveGoal} style={{ backgroundColor: colors.accent }} />
          </ScrollView>
        </Card>
      </KeyboardModal>

      {/* Self / Manager Review Modal */}
      <KeyboardModal visible={Boolean(reviewModal)} onRequestClose={() => setReviewModal(null)}>
        <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, paddingBottom: 24, gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>
              {reviewModal?.mode === 'self' ? _t("Self Appraisal") : _t("Manager Evaluation")}
            </Text>
            <TouchableOpacity onPress={() => setReviewModal(null)}><X size={20} color={colors.textMuted} /></TouchableOpacity>
          </View>
          {reviewModal?.mode === 'self' ? (
            <>
              <FieldInput label={_t("Self Rating (1–5)")} value={reviewForm.self_rating} onChangeText={(v) => setReviewForm((p) => ({ ...p, self_rating: v }))} keyboardType="numeric" />
              <FieldInput label={_t("Self Reflection / Achievements")} value={reviewForm.self_comments} onChangeText={(v) => setReviewForm((p) => ({ ...p, self_comments: v }))} multiline />
            </>
          ) : (
            <>
              <FieldInput label={_t("Competency Rating (1–5)")} value={reviewForm.manager_rating} onChangeText={(v) => setReviewForm((p) => ({ ...p, manager_rating: v }))} keyboardType="numeric" />
              <FieldInput label={_t("Recommended Hike % (blank = auto)")} value={reviewForm.recommended_hike_pct} onChangeText={(v) => setReviewForm((p) => ({ ...p, recommended_hike_pct: v }))} keyboardType="numeric" placeholder="Auto" />
              <FieldInput label={_t("Manager Comments")} value={reviewForm.manager_comments} onChangeText={(v) => setReviewForm((p) => ({ ...p, manager_comments: v }))} multiline />
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 12.5, fontWeight: '600', color: colors.text }}>{_t("Recommend Promotion")}</Text>
                <Switch value={reviewForm.promotion_recommended} onValueChange={(v) => setReviewForm((p) => ({ ...p, promotion_recommended: v }))} />
              </View>
            </>
          )}
          <Button title={_t("Submit Evaluation")} loading={saving} onPress={handleSubmitReview} style={{ backgroundColor: colors.accent }} />
        </Card>
      </KeyboardModal>

      {/* Give Kudos Modal */}
      <KeyboardModal visible={fbOpen} onRequestClose={() => setFbOpen(false)}>
        <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, paddingBottom: 24, gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{_t("Post Kudos or 1:1 Note")}</Text>
            <TouchableOpacity onPress={() => setFbOpen(false)}><X size={20} color={colors.textMuted} /></TouchableOpacity>
          </View>
          {employees.length > 0 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {employees.slice(0, 20).map((e) => (
                <Button key={e.id} title={`${e.first_name} ${e.last_name}`} variant={fbForm.employee_id === String(e.id) ? 'primary' : 'outline'} style={{ height: 28, paddingHorizontal: 10 }} onPress={() => setFbForm((p) => ({ ...p, employee_id: String(e.id) }))} />
              ))}
            </ScrollView>
          ) : null}
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {(['Kudos', '1-on-1 Note', 'Coaching'] as const).map((ft) => (
              <Button key={ft} title={ft} variant={fbForm.feedback_type === ft ? 'primary' : 'outline'} style={{ flex: 1, height: 30 }} onPress={() => setFbForm((p) => ({ ...p, feedback_type: ft }))} />
            ))}
          </View>
          <FieldInput label={_t("Message *")} value={fbForm.message} onChangeText={(v) => setFbForm((p) => ({ ...p, message: v }))} multiline />
          <Button title={_t("Post Feedback")} loading={saving} onPress={handlePostFeedback} style={{ backgroundColor: colors.accent }} />
        </Card>
      </KeyboardModal>

      {/* Launch Cycle Modal */}
      <KeyboardModal visible={cycleOpen} onRequestClose={() => setCycleOpen(false)}>
        <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, paddingBottom: 24, gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{_t("Launch Appraisal Cycle")}</Text>
            <TouchableOpacity onPress={() => setCycleOpen(false)}><X size={20} color={colors.textMuted} /></TouchableOpacity>
          </View>
          <FieldInput label={_t("Cycle Name *")} value={cycleForm.name} onChangeText={(v) => setCycleForm((p) => ({ ...p, name: v }))} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <FieldInput label={_t("OKR Weight %")} value={cycleForm.okr_weightage} onChangeText={(v) => setCycleForm((p) => ({ ...p, okr_weightage: v }))} keyboardType="numeric" />
            </View>
            <View style={{ flex: 1 }}>
              <FieldInput label={_t("Comp Weight %")} value={cycleForm.competency_weightage} onChangeText={(v) => setCycleForm((p) => ({ ...p, competency_weightage: v }))} keyboardType="numeric" />
            </View>
          </View>
          <Button title={_t("Create & Enroll Staff")} loading={saving} onPress={handleCreateCycle} style={{ backgroundColor: colors.accent }} />
        </Card>
      </KeyboardModal>
    </View>
  );
}
