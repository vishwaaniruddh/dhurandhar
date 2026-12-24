import { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiBaseUrl } from '../../../utils/env.js';
import { useHRMS } from '../context/HRMSContext';
import { useAuth } from '../../../context/AuthContext';
import {
  Target, Trophy, Star, Plus, RefreshCw, CheckCircle2,
  Award, MessageSquare, Search, Users, Edit3, Trash2,
  ArrowUpRight, Sparkles, Lock, UserCheck
} from 'lucide-react';
import { Card, CardContent } from '../../../components/ui/card';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Select } from '../../../components/ui/select';
import { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '../../../components/ui/dialog';
import { useI18n } from '../../../i18n/I18nContext';

const GOAL_CATEGORIES = ['Delivery', 'Revenue / Growth', 'Quality', 'Learning', 'Leadership'];
const GOAL_STATUSES = ['Not Started', 'In Progress', 'Completed', 'At Risk'];
const DEFAULT_COMPETENCIES = [
  'Execution & Ownership',
  'Technical / Functional Craft',
  'Collaboration & Communication',
  'Problem Solving',
];

const statusBadgeMap = {
  'Completed': 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300',
  'Acknowledged': 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300',
  'Active': 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300',
  'In Progress': 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300',
  'Pending Self-Review': 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300',
  'Pending Manager Review': 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300',
  'At Risk': 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300',
  'Not Started': 'bg-neutral-100 text-neutral-600 border-neutral-200 dark:bg-neutral-800 dark:text-neutral-300',
};

const Performance = () => {
  const { t: _t } = useI18n();
  const navigate = useNavigate();
  const { toast, tenantId } = useHRMS();
  const { user } = useAuth();
  const isHRMSAdmin = ['Admin', 'Manager', 'Superadmin'].includes(user?.role);

  const [activeTab, setActiveTab] = useState('okrs'); // 'okrs' | 'appraisals' | 'feedback' | 'cycles'
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState({});
  const [cycles, setCycles] = useState([]);
  const [selectedCycleId, setSelectedCycleId] = useState('');
  const [goals, setGoals] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [feedbackList, setFeedbackList] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [myEmpId, setMyEmpId] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');

  // Modals
  const [cycleModal, setCycleModal] = useState(false);
  const [cycleForm, setCycleForm] = useState({
    name: `Annual Appraisal ${new Date().getFullYear()}`,
    period_type: 'Annual',
    start_date: `${new Date().getFullYear()}-01-01`,
    end_date: `${new Date().getFullYear()}-12-31`,
    self_review_deadline: `${new Date().getFullYear()}-12-20`,
    manager_review_deadline: `${new Date().getFullYear()}-12-28`,
    okr_weightage: 60,
    competency_weightage: 40,
    launch_reviews: true,
  });

  const [goalModal, setGoalModal] = useState(false);
  const [goalForm, setGoalForm] = useState({
    id: null,
    employee_id: '',
    cycle_id: '',
    title: '',
    description: '',
    category: 'Delivery',
    weightage: 25,
    progress: 0,
    due_date: '',
    status: 'In Progress',
    key_results: [{ title: '', target_val: 100, current_val: 0, unit: '%' }],
  });

  const [reviewModal, setReviewModal] = useState(null); // { item, mode: 'self' | 'manager' }
  const [reviewForm, setReviewForm] = useState({
    self_rating: 4,
    self_comments: '',
    manager_rating: 4,
    manager_comments: '',
    strengths: '',
    areas_of_improvement: '',
    recommended_hike_pct: '',
    promotion_recommended: false,
    competencies: DEFAULT_COMPETENCIES.map(name => ({ name, self_rating: 4, manager_rating: 4 })),
  });

  const [feedbackForm, setFeedbackForm] = useState({
    employee_id: '',
    feedback_type: 'Kudos',
    message: '',
    is_private: false,
  });
  const [submitting, setSubmitting] = useState(false);

  const fetchPmsData = useCallback(() => {
    setLoading(true);
    const qCycle = selectedCycleId ? `&cycle_id=${selectedCycleId}` : '';
    const qEss = isHRMSAdmin ? '' : '&ess=1';

    Promise.all([
      fetch(`${apiBaseUrl}/hrms/pms?tenant_id=${tenantId}${qCycle}${qEss}`).then(r => r.json()),
      fetch(`${apiBaseUrl}/hrms/pms?action=cycles&tenant_id=${tenantId}`).then(r => r.json()),
      fetch(`${apiBaseUrl}/hrms/pms?action=goals&tenant_id=${tenantId}${qCycle}${qEss}`).then(r => r.json()),
      fetch(`${apiBaseUrl}/hrms/pms?action=reviews&tenant_id=${tenantId}${qCycle}${qEss}`).then(r => r.json()),
      fetch(`${apiBaseUrl}/hrms/pms?action=feedback&tenant_id=${tenantId}${qEss}`).then(r => r.json()),
    ])
      .then(([sumRes, cycRes, gRes, rRes, fRes]) => {
        if (sumRes?.success && sumRes.data) {
          setSummary(sumRes.data);
          if (sumRes.data.my_employee_id != null) setMyEmpId(sumRes.data.my_employee_id);
        }
        if (cycRes?.success) setCycles(cycRes.data || []);
        if (gRes?.success) setGoals(gRes.data || []);
        if (rRes?.success) setReviews(rRes.data || []);
        if (fRes?.success) setFeedbackList(fRes.data || []);
      })
      .catch(() => toast.error(_t("Unable to fetch performance data.")))
      .finally(() => setLoading(false));
  }, [tenantId, selectedCycleId, isHRMSAdmin, toast, _t]);

  useEffect(() => {
    fetchPmsData();
  }, [fetchPmsData]);

  useEffect(() => {
    fetch(`${apiBaseUrl}/hrms/employees?tenant_id=${tenantId}&status=Active`)
      .then(r => r.json())
      .then(res => {
        if (res.success) setEmployees(res.data || []);
      })
      .catch(() => {});
  }, [tenantId]);

  const openNewGoal = () => {
    setGoalForm({
      id: null,
      employee_id: myEmpId ? String(myEmpId) : (employees[0]?.id ? String(employees[0].id) : ''),
      cycle_id: selectedCycleId || (cycles[0]?.id ? String(cycles[0].id) : ''),
      title: '',
      description: '',
      category: 'Delivery',
      weightage: 25,
      progress: 0,
      due_date: cycles[0]?.end_date || '',
      status: 'In Progress',
      key_results: [{ title: '', target_val: 100, current_val: 0, unit: '%' }],
    });
    setGoalModal(true);
  };

  const openEditGoal = (g) => {
    setGoalForm({
      id: g.id,
      employee_id: String(g.employee_id),
      cycle_id: g.cycle_id ? String(g.cycle_id) : '',
      title: g.title || '',
      description: g.description || '',
      category: g.category || 'Delivery',
      weightage: Number(g.weightage ?? 25),
      progress: Number(g.progress ?? 0),
      due_date: g.due_date || '',
      status: g.status || 'In Progress',
      key_results: Array.isArray(g.key_results) && g.key_results.length > 0
        ? g.key_results
        : [{ title: '', target_val: 100, current_val: Number(g.progress ?? 0), unit: '%' }],
    });
    setGoalModal(true);
  };

  const handleSaveGoal = (e) => {
    e.preventDefault();
    if (!goalForm.title.trim()) {
      toast.error(_t("Objective title is required."));
      return;
    }
    const cleanKrs = (goalForm.key_results || []).filter(kr => kr.title && kr.title.trim() !== '');
    setSubmitting(true);
    fetch(`${apiBaseUrl}/hrms/pms?action=goal&tenant_id=${tenantId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...goalForm,
        key_results: cleanKrs,
        tenant_id: tenantId,
      }),
    })
      .then(r => r.json())
      .then(res => {
        if (res.success) {
          toast.success(res.message || _t("OKR saved."));
          setGoalModal(false);
          fetchPmsData();
        } else {
          toast.error(res.error || _t("Could not save OKR."));
        }
      })
      .catch(() => toast.error(_t("Network error saving OKR.")))
      .finally(() => setSubmitting(false));
  };

  const handleDeleteGoal = (id) => {
    fetch(`${apiBaseUrl}/hrms/pms?action=goal&id=${id}&tenant_id=${tenantId}`, { method: 'DELETE' })
      .then(r => r.json())
      .then(res => {
        if (res.success) {
          toast.success(_t("OKR deleted."));
          fetchPmsData();
        } else {
          toast.error(res.error || _t("Delete failed."));
        }
      });
  };

  const handleCreateCycle = (e) => {
    e.preventDefault();
    if (!cycleForm.name.trim()) return;
    setSubmitting(true);
    fetch(`${apiBaseUrl}/hrms/pms?action=cycle&tenant_id=${tenantId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...cycleForm, tenant_id: tenantId }),
    })
      .then(r => r.json())
      .then(res => {
        if (res.success) {
          toast.success(res.message || _t("Appraisal cycle created."));
          setCycleModal(false);
          fetchPmsData();
        } else {
          toast.error(res.error || _t("Could not create cycle."));
        }
      })
      .finally(() => setSubmitting(false));
  };

  const handleLaunchReviews = (cycleId) => {
    fetch(`${apiBaseUrl}/hrms/pms?action=launch_reviews&tenant_id=${tenantId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cycle_id: cycleId, tenant_id: tenantId }),
    })
      .then(r => r.json())
      .then(res => {
        if (res.success) {
          toast.success(res.message || _t("Employees enrolled in appraisal cycle."));
          fetchPmsData();
        } else {
          toast.error(res.error || _t("Failed to enroll staff."));
        }
      });
  };

  const openReviewModal = (item, mode) => {
    const comps = Array.isArray(item.competencies) && item.competencies.length > 0
      ? item.competencies
      : DEFAULT_COMPETENCIES.map(name => ({ name, self_rating: 4, manager_rating: 4 }));
    setReviewForm({
      self_rating: Number(item.self_rating || 4),
      self_comments: item.self_comments || '',
      manager_rating: Number(item.manager_rating || 4),
      manager_comments: item.manager_comments || '',
      strengths: item.strengths || '',
      areas_of_improvement: item.areas_of_improvement || '',
      recommended_hike_pct: item.recommended_hike_pct ?? '',
      promotion_recommended: Boolean(Number(item.promotion_recommended)),
      competencies: comps,
    });
    setReviewModal({ item, mode });
  };

  const handleSubmitReview = (e) => {
    e.preventDefault();
    if (!reviewModal) return;
    const { item, mode } = reviewModal;
    const action = mode === 'self' ? 'self_review' : 'manager_review';

    setSubmitting(true);
    fetch(`${apiBaseUrl}/hrms/pms?action=${action}&tenant_id=${tenantId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: item.id,
        ...reviewForm,
        tenant_id: tenantId,
      }),
    })
      .then(r => r.json())
      .then(res => {
        if (res.success) {
          toast.success(res.message || _t("Appraisal saved."));
          setReviewModal(null);
          fetchPmsData();
        } else {
          toast.error(res.error || _t("Failed to submit review."));
        }
      })
      .finally(() => setSubmitting(false));
  };

  const handleAcknowledge = (id) => {
    fetch(`${apiBaseUrl}/hrms/pms?action=acknowledge&tenant_id=${tenantId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, tenant_id: tenantId }),
    })
      .then(r => r.json())
      .then(res => {
        if (res.success) {
          toast.success(_t("Appraisal acknowledged."));
          fetchPmsData();
        }
      });
  };

  const handlePostFeedback = (e) => {
    e.preventDefault();
    const empId = feedbackForm.employee_id || myEmpId || employees[0]?.id;
    if (!empId || !feedbackForm.message.trim()) {
      toast.error(_t("Select an employee and enter a message."));
      return;
    }
    setSubmitting(true);
    fetch(`${apiBaseUrl}/hrms/pms?action=feedback&tenant_id=${tenantId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...feedbackForm, employee_id: empId, tenant_id: tenantId }),
    })
      .then(r => r.json())
      .then(res => {
        if (res.success) {
          toast.success(res.message || _t("Feedback posted."));
          setFeedbackForm({ employee_id: '', feedback_type: 'Kudos', message: '', is_private: false });
          fetchPmsData();
        } else {
          toast.error(res.error || _t("Could not post feedback."));
        }
      })
      .finally(() => setSubmitting(false));
  };

  const filteredGoals = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return goals;
    return goals.filter(g =>
      `${g.title || ''} ${g.employee_name || ''} ${g.category || ''}`.toLowerCase().includes(q)
    );
  }, [goals, searchTerm]);

  const filteredReviews = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return reviews;
    return reviews.filter(r =>
      `${r.employee_name || ''} ${r.cycle_name || ''} ${r.performance_band || ''}`.toLowerCase().includes(q)
    );
  }, [reviews, searchTerm]);

  return (
    <div className="space-y-6 pb-12 animate-in fade-in-50">
      {/* Header */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 pb-4 border-b border-neutral-200/80 dark:border-neutral-800">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
              {_t("Performance Management (OKRs & Appraisals)")}
            </h1>
            <Badge variant="outline" className="text-xs">
              {summary.active_cycles || 0} {_t("Active Cycles")}
            </Badge>
          </div>
          <p className="text-xs text-neutral-500 mt-1">
            {_t("Set weighted Objectives & Key Results, run self + manager appraisal cycles, recommend hikes, and share continuous kudos.")}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Select value={selectedCycleId} onChange={e => setSelectedCycleId(e.target.value)} className="h-8 text-xs w-48">
            <option value="">{_t("All Appraisal Cycles")}</option>
            {cycles.map(c => (
              <option key={c.id} value={String(c.id)}>{c.name}</option>
            ))}
          </Select>

          {(myEmpId || isHRMSAdmin) && (
            <Button type="button" size="sm" onClick={openNewGoal} className="h-8 text-xs gap-1.5 bg-blue-600 hover:bg-blue-700 text-white">
              <Plus className="h-3.5 w-3.5" /> {_t("New OKR / Goal")}
            </Button>
          )}

          {isHRMSAdmin && (
            <Button type="button" size="sm" variant="outline" onClick={() => setCycleModal(true)} className="h-8 text-xs gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-purple-600" /> {_t("Launch Cycle")}
            </Button>
          )}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">{_t("Avg OKR Achievement")}</p>
              <p className="text-2xl font-bold font-mono text-blue-600 dark:text-blue-400 mt-1">{summary.avg_okr_progress || 0}%</p>
              <p className="text-[11px] text-neutral-500 mt-0.5">{summary.completed_goals || 0}/{summary.total_goals || 0} {_t("goals done")}</p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-blue-600 flex items-center justify-center">
              <Target className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">{_t("Pending Reviews")}</p>
              <p className="text-2xl font-bold font-mono text-amber-600 dark:text-amber-400 mt-1">
                {(summary.pending_self_reviews || 0) + (summary.pending_manager_reviews || 0)}
              </p>
              <p className="text-[11px] text-neutral-500 mt-0.5">
                {summary.pending_self_reviews || 0} self • {summary.pending_manager_reviews || 0} manager
              </p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 flex items-center justify-center">
              <UserCheck className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">{_t("Avg Final Rating")}</p>
              <p className="text-2xl font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-1">
                {summary.avg_final_rating > 0 ? `${summary.avg_final_rating}/5` : '—'}
              </p>
              <p className="text-[11px] text-neutral-500 mt-0.5">{summary.completed_reviews || 0} {_t("completed")}</p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 flex items-center justify-center">
              <Trophy className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">{_t("Kudos & 1:1 Notes")}</p>
              <p className="text-2xl font-bold font-mono text-purple-600 dark:text-purple-400 mt-1">{summary.feedback_count || 0}</p>
              <p className="text-[11px] text-neutral-500 mt-0.5">{_t("Continuous check-ins")}</p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-purple-50 dark:bg-purple-950/50 text-purple-600 flex items-center justify-center">
              <MessageSquare className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Tabs + Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center bg-neutral-100 dark:bg-neutral-800 p-1 rounded-lg border border-neutral-200 dark:border-neutral-700 flex-wrap">
          {[
            { id: 'okrs', label: `OKRs & Goals (${goals.length})` },
            { id: 'appraisals', label: `Appraisal Reviews (${reviews.length})` },
            { id: 'feedback', label: `Kudos & 1:1 (${feedbackList.length})` },
            ...(isHRMSAdmin ? [{ id: 'cycles', label: `Cycles (${cycles.length})` }] : []),
          ].map(t => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
                activeTab === t.id ? 'bg-white dark:bg-neutral-900 font-semibold shadow-2xs text-neutral-900 dark:text-white' : 'text-neutral-500'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-neutral-400 absolute left-2.5 top-2.5" />
            <Input value={searchTerm} onChange={e => setSearchTerm(e.target.value)} placeholder={_t("Search goals, staff, band...")} className="h-8 pl-8 text-xs w-56" />
          </div>
          <Button type="button" variant="outline" size="sm" onClick={fetchPmsData} className="h-8 px-2.5">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>

      {/* TAB 1: OKRs & GOALS */}
      {activeTab === 'okrs' && (
        filteredGoals.length === 0 ? (
          <Card className="p-12 text-center space-y-2 border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900">
            <Target className="h-9 w-9 mx-auto text-neutral-300" />
            <p className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">{_t("No OKRs or goals defined yet")}</p>
            <p className="text-[11px] text-neutral-500">{_t("Create weighted Objectives and track measurable Key Results cleanly.")}</p>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredGoals.map(g => (
              <Card key={g.id} className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <Badge variant="outline" className="text-[10px]">{g.category}</Badge>
                      <Badge variant="outline" className={`text-[10px] ${statusBadgeMap[g.status] || ''}`}>{g.status}</Badge>
                      <span className="text-[10px] font-mono text-neutral-500">{_t("Weight:")} {g.weightage}%</span>
                    </div>
                    <h3 className="text-sm font-bold text-neutral-900 dark:text-neutral-100 mt-1.5">{g.title}</h3>
                    <p className="text-[11px] text-neutral-500">
                      {g.employee_name} {g.cycle_name ? `• ${g.cycle_name}` : ''} {g.due_date ? `• Due ${g.due_date}` : ''}
                    </p>
                  </div>
                  <div className="text-right font-mono text-lg font-bold text-blue-600 dark:text-blue-400">
                    {g.progress}%
                  </div>
                </div>

                {/* Progress Bar */}
                <div className="h-2 rounded-full bg-neutral-100 dark:bg-neutral-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${g.progress >= 80 ? 'bg-emerald-500' : g.status === 'At Risk' ? 'bg-rose-500' : 'bg-blue-600'}`}
                    style={{ width: `${Math.min(100, Math.max(0, Number(g.progress || 0)))}%` }}
                  />
                </div>

                {Array.isArray(g.key_results) && g.key_results.length > 0 && (
                  <div className="space-y-1.5 pt-1 border-t border-neutral-100 dark:border-neutral-800 text-[11px]">
                    {g.key_results.map((kr, idx) => (
                      <div key={idx} className="flex items-center justify-between gap-2 text-neutral-600 dark:text-neutral-400">
                        <span className="truncate">• {kr.title}</span>
                        <span className="font-mono shrink-0">
                          {kr.current_val ?? 0}/{kr.target_val ?? 100} {kr.unit || '%'} ({kr.progress ?? 0}%)
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-end gap-1.5 pt-1">
                  <Button type="button" size="sm" variant="outline" onClick={() => openEditGoal(g)} className="h-7 px-2.5 text-[11px] gap-1">
                    <Edit3 className="h-3 w-3" /> {_t("Check-In / Edit")}
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => handleDeleteGoal(g.id)} className="h-7 w-7 p-0 text-neutral-400 hover:text-rose-600">
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        )
      )}

      {/* TAB 2: APPRAISAL REVIEWS */}
      {activeTab === 'appraisals' && (
        <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden">
          {filteredReviews.length === 0 ? (
            <div className="p-12 text-center text-xs text-neutral-500 space-y-2">
              <Award className="h-9 w-9 mx-auto text-neutral-300" />
              <p className="font-semibold text-neutral-700 dark:text-neutral-300">{_t("No appraisal reviews in this cycle")}</p>
              <p>{_t("Launch an appraisal cycle to enroll staff for self-reviews & manager evaluations.")}</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/60 text-[11px] uppercase tracking-wider text-neutral-500">
                    <th className="py-2.5 px-4">{_t("Employee & Cycle")}</th>
                    <th className="py-2.5 px-3 text-right">{_t("OKR Score")}</th>
                    <th className="py-2.5 px-3 text-right">{_t("Self / Mgr")}</th>
                    <th className="py-2.5 px-3 text-right">{_t("Final Rating & Band")}</th>
                    <th className="py-2.5 px-3 text-right">{_t("Hike Rec.")}</th>
                    <th className="py-2.5 px-3">{_t("Status")}</th>
                    <th className="py-2.5 px-4 text-right">{_t("Actions")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800/80">
                  {filteredReviews.map(r => (
                    <tr key={r.id} className="hover:bg-neutral-50/60 dark:hover:bg-neutral-800/30">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-neutral-900 dark:text-neutral-100">{r.employee_name}</div>
                        <div className="text-[11px] text-neutral-500">{r.cycle_name} • {r.designation_name || r.emp_code || ''}</div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-semibold text-blue-600">
                        {Number(r.status === 'Completed' || r.status === 'Acknowledged' ? r.okr_score_pct : r.live_okr_pct || 0).toFixed(0)}%
                      </td>
                      <td className="py-3 px-3 text-right font-mono">
                        <span>{r.self_rating ? `${r.self_rating}/5` : '—'}</span>
                        {' / '}
                        <span className="font-semibold">{r.manager_rating ? `${r.manager_rating}/5` : '—'}</span>
                      </td>
                      <td className="py-3 px-3 text-right">
                        {r.final_rating ? (
                          <div>
                            <div className="font-mono font-bold text-emerald-600 dark:text-emerald-400">{r.final_rating}/5</div>
                            <div className="text-[10px] text-neutral-500">{r.performance_band}</div>
                          </div>
                        ) : (
                          <span className="text-neutral-400">—</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono">
                        {r.recommended_hike_pct != null ? (
                          <span className="font-semibold text-purple-700 dark:text-purple-300">
                            +{r.recommended_hike_pct}% {Number(r.promotion_recommended) === 1 ? '★ Promo' : ''}
                          </span>
                        ) : '—'}
                      </td>
                      <td className="py-3 px-3">
                        <Badge variant="outline" className={`text-[10px] ${statusBadgeMap[r.status] || ''}`}>{r.status}</Badge>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {(Number(r.employee_id) === Number(myEmpId) || isHRMSAdmin) && r.status === 'Pending Self-Review' && (
                            <Button type="button" size="sm" variant="outline" onClick={() => openReviewModal(r, 'self')} className="h-7 px-2 text-[11px]">
                              {_t("Self Review")}
                            </Button>
                          )}
                          {isHRMSAdmin && ['Pending Self-Review', 'Pending Manager Review', 'Completed'].includes(r.status) && (
                            <Button type="button" size="sm" onClick={() => openReviewModal(r, 'manager')} className="h-7 px-2 text-[11px] bg-blue-600 text-white">
                              {_t("Evaluate")}
                            </Button>
                          )}
                          {r.status === 'Completed' && Number(r.employee_id) === Number(myEmpId) && (
                            <Button type="button" size="sm" onClick={() => handleAcknowledge(r.id)} className="h-7 px-2 text-[11px] bg-emerald-600 text-white">
                              {_t("Acknowledge")}
                            </Button>
                          )}
                          {isHRMSAdmin && (r.status === 'Completed' || r.status === 'Acknowledged') && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => navigate('/feature/hrms/payroll?tab=structures')}
                              className="h-7 px-2 text-[11px] gap-1"
                              title={_t("Open Salary Structures to process appraisal increment")}
                            >
                              {_t("Revise CTC")} <ArrowUpRight className="h-3 w-3" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* TAB 3: CONTINUOUS FEEDBACK & KUDOS */}
      {activeTab === 'feedback' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-3 h-fit">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-purple-600" />
              {_t("Post Kudos or 1:1 Note")}
            </h3>
            <form onSubmit={handlePostFeedback} className="space-y-3 text-xs">
              <div>
                <label className="font-medium">{_t("Team Member *")}</label>
                <Select value={feedbackForm.employee_id} onChange={e => setFeedbackForm({ ...feedbackForm, employee_id: e.target.value })} required>
                  <option value="">{_t("Select employee...")}</option>
                  {employees.map(emp => (
                    <option key={emp.id} value={String(emp.id)}>{emp.first_name} {emp.last_name} ({emp.emp_code || `#${emp.id}`})</option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="font-medium">{_t("Type")}</label>
                <Select value={feedbackForm.feedback_type} onChange={e => setFeedbackForm({ ...feedbackForm, feedback_type: e.target.value })}>
                  <option value="Kudos">{_t("Public Kudos / Appreciation")}</option>
                  <option value="1-on-1 Note">{_t("1-on-1 Check-in Note")}</option>
                  <option value="Coaching">{_t("Coaching / Constructive")}</option>
                </Select>
              </div>
              <div>
                <label className="font-medium">{_t("Message *")}</label>
                <textarea
                  rows={3}
                  value={feedbackForm.message}
                  onChange={e => setFeedbackForm({ ...feedbackForm, message: e.target.value })}
                  placeholder={_t("Share recognition, sprint highlights, or 1:1 action items...")}
                  className="w-full rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 px-3 py-2 text-xs"
                  required
                />
              </div>
              {isHRMSAdmin && (
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={feedbackForm.is_private} onChange={e => setFeedbackForm({ ...feedbackForm, is_private: e.target.checked })} />
                  <span>{_t("Private Manager Note (hidden from employee)")}</span>
                </label>
              )}
              <Button type="submit" disabled={submitting} className="w-full h-8 text-xs">
                {submitting ? _t("Posting...") : _t("Post Feedback")}
              </Button>
            </form>
          </Card>

          <div className="lg:col-span-2 space-y-3">
            {feedbackList.length === 0 ? (
              <Card className="p-10 text-center text-xs text-neutral-500">{_t("No feedback or kudos posted yet.")}</Card>
            ) : (
              feedbackList.map(fb => (
                <Card key={fb.id} className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="text-[10px] bg-purple-50 text-purple-700 border-purple-200">{fb.feedback_type}</Badge>
                      <span className="text-xs font-bold">{fb.employee_name}</span>
                      {Number(fb.is_private) === 1 && (
                        <Badge variant="outline" className="text-[10px] gap-1 text-amber-700"><Lock className="h-2.5 w-2.5" /> Private</Badge>
                      )}
                    </div>
                    <span className="text-[11px] text-neutral-400">{fb.created_at}</span>
                  </div>
                  <p className="text-xs text-neutral-700 dark:text-neutral-300">{fb.message}</p>
                  <p className="text-[10px] text-neutral-400">{_t("From:")} {fb.author_name || 'Team'}</p>
                </Card>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 4: APPRAISAL CYCLES (ADMIN) */}
      {activeTab === 'cycles' && isHRMSAdmin && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {cycles.map(c => (
            <Card key={c.id} className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold">{c.name}</h4>
                  <p className="text-[11px] text-neutral-500">{c.period_type} • {c.start_date} → {c.end_date}</p>
                </div>
                <Badge variant="outline" className={`text-[10px] ${statusBadgeMap[c.status] || ''}`}>{c.status}</Badge>
              </div>
              <div className="text-xs text-neutral-600 dark:text-neutral-300 flex items-center gap-3 flex-wrap">
                <span>{_t("Weights:")} {c.okr_weightage}% OKR / {c.competency_weightage}% Competency</span>
                <span>• {c.completed_reviews || 0}/{c.total_reviews || 0} {_t("reviews done")}</span>
              </div>
              <div className="flex justify-end">
                <Button type="button" size="sm" variant="outline" onClick={() => handleLaunchReviews(c.id)} className="h-7 text-xs gap-1">
                  <Users className="h-3 w-3" /> {_t("Enroll Unassigned Staff")}
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* MODAL: NEW / CHECK-IN OKR GOAL */}
      {goalModal && (
        <Dialog open={goalModal} onClose={() => setGoalModal(false)} maxWidth="max-w-lg">
          <DialogHeader>
            <DialogTitle>{goalForm.id ? _t("Update OKR / Check-In Progress") : _t("Create Objective & Key Results")}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveGoal} className="space-y-3 pt-2 text-xs">
            {isHRMSAdmin && employees.length > 0 && !goalForm.id && (
              <div>
                <label className="font-medium">{_t("Owner")}</label>
                <Select value={goalForm.employee_id} onChange={e => setGoalForm({ ...goalForm, employee_id: e.target.value })}>
                  {employees.map(emp => (
                    <option key={emp.id} value={String(emp.id)}>{emp.first_name} {emp.last_name}</option>
                  ))}
                </Select>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-medium">{_t("Cycle")}</label>
                <Select value={goalForm.cycle_id} onChange={e => setGoalForm({ ...goalForm, cycle_id: e.target.value })}>
                  <option value="">{_t("General / Unassigned")}</option>
                  {cycles.map(c => <option key={c.id} value={String(c.id)}>{c.name}</option>)}
                </Select>
              </div>
              <div>
                <label className="font-medium">{_t("Category")}</label>
                <Select value={goalForm.category} onChange={e => setGoalForm({ ...goalForm, category: e.target.value })}>
                  {GOAL_CATEGORIES.map(cat => <option key={cat} value={cat}>{cat}</option>)}
                </Select>
              </div>
            </div>
            <div>
              <label className="font-medium">{_t("Objective Title *")}</label>
              <Input value={goalForm.title} onChange={e => setGoalForm({ ...goalForm, title: e.target.value })} placeholder="e.g., Ship HRMS v2 & reduce ticket SLA by 30%" required />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="font-medium">{_t("Weightage (%)")}</label>
                <Input type="number" min="0" max="100" value={goalForm.weightage} onChange={e => setGoalForm({ ...goalForm, weightage: e.target.value })} />
              </div>
              <div>
                <label className="font-medium">{_t("Due Date")}</label>
                <Input type="date" value={goalForm.due_date} onChange={e => setGoalForm({ ...goalForm, due_date: e.target.value })} />
              </div>
              <div>
                <label className="font-medium">{_t("Status")}</label>
                <Select value={goalForm.status} onChange={e => setGoalForm({ ...goalForm, status: e.target.value })}>
                  {GOAL_STATUSES.map(st => <option key={st} value={st}>{st}</option>)}
                </Select>
              </div>
            </div>

            <div className="space-y-2 p-2.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/40">
              <div className="flex items-center justify-between">
                <span className="font-semibold">{_t("Key Results (auto-calculates % progress)")}</span>
                <button
                  type="button"
                  onClick={() => setGoalForm({ ...goalForm, key_results: [...goalForm.key_results, { title: '', target_val: 100, current_val: 0, unit: '%' }] })}
                  className="text-blue-600 font-semibold hover:underline"
                >
                  + {_t("Add KR")}
                </button>
              </div>
              {goalForm.key_results.map((kr, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                  <Input
                    className="col-span-6 h-7 text-xs"
                    placeholder="Key result metric"
                    value={kr.title}
                    onChange={e => {
                      const next = [...goalForm.key_results];
                      next[idx] = { ...next[idx], title: e.target.value };
                      setGoalForm({ ...goalForm, key_results: next });
                    }}
                  />
                  <Input
                    type="number"
                    className="col-span-2 h-7 text-xs"
                    placeholder="Now"
                    value={kr.current_val}
                    onChange={e => {
                      const next = [...goalForm.key_results];
                      next[idx] = { ...next[idx], current_val: e.target.value };
                      setGoalForm({ ...goalForm, key_results: next });
                    }}
                  />
                  <Input
                    type="number"
                    className="col-span-2 h-7 text-xs"
                    placeholder="Target"
                    value={kr.target_val}
                    onChange={e => {
                      const next = [...goalForm.key_results];
                      next[idx] = { ...next[idx], target_val: e.target.value };
                      setGoalForm({ ...goalForm, key_results: next });
                    }}
                  />
                  <Input
                    className="col-span-2 h-7 text-xs"
                    placeholder="%"
                    value={kr.unit}
                    onChange={e => {
                      const next = [...goalForm.key_results];
                      next[idx] = { ...next[idx], unit: e.target.value };
                      setGoalForm({ ...goalForm, key_results: next });
                    }}
                  />
                </div>
              ))}
            </div>

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setGoalModal(false)}>{_t("Cancel")}</Button>
              <Button type="submit" disabled={submitting}>{submitting ? _t("Saving...") : _t("Save OKR")}</Button>
            </DialogFooter>
          </form>
        </Dialog>
      )}

      {/* MODAL: LAUNCH CYCLE */}
      {cycleModal && (
        <Dialog open={cycleModal} onClose={() => setCycleModal(false)} maxWidth="max-w-md">
          <DialogHeader>
            <DialogTitle>{_t("Launch Appraisal Cycle")}</DialogTitle>
            <DialogDescription>{_t("Configure OKR vs Competency weights and enroll active staff.")}</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateCycle} className="space-y-3 pt-2 text-xs">
            <div>
              <label className="font-medium">{_t("Cycle Name *")}</label>
              <Input value={cycleForm.name} onChange={e => setCycleForm({ ...cycleForm, name: e.target.value })} required />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="font-medium">{_t("Start Date")}</label>
                <Input type="date" value={cycleForm.start_date} onChange={e => setCycleForm({ ...cycleForm, start_date: e.target.value })} />
              </div>
              <div>
                <label className="font-medium">{_t("End Date")}</label>
                <Input type="date" value={cycleForm.end_date} onChange={e => setCycleForm({ ...cycleForm, end_date: e.target.value })} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="font-medium">{_t("OKR Weight (%)")}</label>
                <Input type="number" value={cycleForm.okr_weightage} onChange={e => setCycleForm({ ...cycleForm, okr_weightage: e.target.value })} />
              </div>
              <div>
                <label className="font-medium">{_t("Competency Weight (%)")}</label>
                <Input type="number" value={cycleForm.competency_weightage} onChange={e => setCycleForm({ ...cycleForm, competency_weightage: e.target.value })} />
              </div>
            </div>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={cycleForm.launch_reviews} onChange={e => setCycleForm({ ...cycleForm, launch_reviews: e.target.checked })} />
              <span>{_t("Immediately enroll all Active staff for Self-Review")}</span>
            </label>
            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setCycleModal(false)}>{_t("Cancel")}</Button>
              <Button type="submit" disabled={submitting}>{submitting ? _t("Launching...") : _t("Create & Launch")}</Button>
            </DialogFooter>
          </form>
        </Dialog>
      )}

      {/* MODAL: SELF / MANAGER APPRAISAL REVIEW */}
      {reviewModal && (
        <Dialog open={Boolean(reviewModal)} onClose={() => setReviewModal(null)} maxWidth="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {reviewModal.mode === 'self' ? _t("Self Appraisal Submission") : _t("Manager Evaluation & Rating")}
            </DialogTitle>
            <DialogDescription>
              {reviewModal.item.employee_name} • {reviewModal.item.cycle_name} (Live OKR Achievement: {Number(reviewModal.item.live_okr_pct || 0).toFixed(0)}%)
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmitReview} className="space-y-3 pt-2 text-xs">
            <div className="space-y-2 p-2.5 rounded-lg bg-neutral-50 dark:bg-neutral-900/50 border border-neutral-200 dark:border-neutral-800">
              <div className="font-semibold">{_t("Competency Ratings (1–5)")}</div>
              {reviewForm.competencies.map((c, idx) => (
                <div key={c.name} className="flex items-center justify-between gap-2">
                  <span className="text-neutral-700 dark:text-neutral-300">{c.name}</span>
                  <Input
                    type="number"
                    min="1"
                    max="5"
                    step="0.5"
                    className="w-20 h-7 text-xs"
                    value={reviewModal.mode === 'self' ? c.self_rating : c.manager_rating}
                    onChange={e => {
                      const val = Number(e.target.value);
                      const next = [...reviewForm.competencies];
                      next[idx] = reviewModal.mode === 'self'
                        ? { ...next[idx], self_rating: val }
                        : { ...next[idx], manager_rating: val };
                      setReviewForm({ ...reviewForm, competencies: next });
                    }}
                  />
                </div>
              ))}
            </div>

            {reviewModal.mode === 'self' ? (
              <>
                <div>
                  <label className="font-medium">{_t("Overall Self Rating (1–5) *")}</label>
                  <Input type="number" step="0.1" min="1" max="5" value={reviewForm.self_rating} onChange={e => setReviewForm({ ...reviewForm, self_rating: e.target.value })} required />
                </div>
                <div>
                  <label className="font-medium">{_t("Key Wins & Self Reflection *")}</label>
                  <textarea rows={3} value={reviewForm.self_comments} onChange={e => setReviewForm({ ...reviewForm, self_comments: e.target.value })} className="w-full rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 px-3 py-2 text-xs" required />
                </div>
              </>
            ) : (
              <>
                {reviewModal.item.self_comments && (
                  <div className="p-2.5 rounded bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800">
                    <span className="font-semibold">{_t("Employee Self-Review")} ({reviewModal.item.self_rating}/5):</span>{' '}
                    {reviewModal.item.self_comments}
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="font-medium">{_t("Competency / Manager Rating (1–5) *")}</label>
                    <Input type="number" step="0.1" min="1" max="5" value={reviewForm.manager_rating} onChange={e => setReviewForm({ ...reviewForm, manager_rating: e.target.value })} required />
                  </div>
                  <div>
                    <label className="font-medium">{_t("Recommended Hike % (blank = auto)")}</label>
                    <Input type="number" step="0.5" min="0" value={reviewForm.recommended_hike_pct} onChange={e => setReviewForm({ ...reviewForm, recommended_hike_pct: e.target.value })} placeholder="Auto from band" />
                  </div>
                </div>
                <div>
                  <label className="font-medium">{_t("Strengths & Manager Feedback")}</label>
                  <textarea rows={2} value={reviewForm.manager_comments} onChange={e => setReviewForm({ ...reviewForm, manager_comments: e.target.value })} className="w-full rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 px-3 py-2 text-xs" />
                </div>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={reviewForm.promotion_recommended} onChange={e => setReviewForm({ ...reviewForm, promotion_recommended: e.target.checked })} />
                  <span>{_t("Recommend Promotion")}</span>
                </label>
              </>
            )}

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setReviewModal(null)}>{_t("Cancel")}</Button>
              <Button type="submit" disabled={submitting} className="bg-blue-600 text-white">
                {submitting ? _t("Saving...") : _t("Submit Evaluation")}
              </Button>
            </DialogFooter>
          </form>
        </Dialog>
      )}
    </div>
  );
};

export default Performance;
