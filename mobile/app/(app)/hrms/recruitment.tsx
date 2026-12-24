import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  Linking,
  Platform,
  Switch,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import {
  Plus,
  Briefcase,
  Users,
  Calendar,
  Edit2,
  Trash2,
  Upload,
  FileText,
  Star,
  UserPlus,
  X,
  ShieldAlert,
  ArrowLeft,
  ArrowRight,
  Clock,
} from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { apiFetch, getDefaultApiBaseUrl } from '../../../src/api/client';
import { useAuth } from '../../../src/context/AuthContext';
import { useTheme } from '../../../src/context/ThemeContext';
import { Card, Badge, Button, FieldInput, KeyboardModal, SearchBar, SegmentedControl } from '../../../src/components/ui/Primitives';
import { DateTimePickerField } from '../../../src/components/ui/DateTimePickerField';
import {
  CANDIDATE_SOURCES,
  CANDIDATE_STAGES,
  formatMoney,
  getLocalDateString,
  getStatusTone,
} from '../../../src/constants/hrms';
import { confirmAction, notify, shareTextOrCopy } from '../../../src/utils/feedback';
import { useI18n } from '../../../src/i18n/I18nContext';

type AtsTab = 'jobs' | 'pipeline' | 'interviews';

export default function HRMSRecruitmentScreen() {
  const { t: _t } = useI18n();
  const router = useRouter();
  const { user } = useAuth();
  const { colors } = useTheme();
  const currency = user?.currency_symbol || '₹';
  const apiBase = getDefaultApiBaseUrl();
  const isAdmin = ['Admin', 'Manager', 'Superadmin'].includes(user?.role || '');

  const [tab, setTab] = useState<AtsTab>('pipeline');
  const [jobs, setJobs] = useState<any[]>([]);
  const [candidates, setCandidates] = useState<any[]>([]);
  const [interviews, setInterviews] = useState<any[]>([]);
  const [employees, setEmployees] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [designations, setDesignations] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [stageFilter, setStageFilter] = useState<string>('All');
  const [search, setSearch] = useState('');

  // Job Modal
  const [jobModalOpen, setJobModalOpen] = useState(false);
  const [editingJob, setEditingJob] = useState<any>(null);
  const [jobForm, setJobForm] = useState({
    title: '',
    department_id: '',
    designation_id: '',
    description: '',
    requirements: '',
    experience_required: '2-4 Years',
    vacancies: '1',
    status: 'Open',
  });

  // Add Candidate Modal
  const [candModalOpen, setCandModalOpen] = useState(false);
  const [candForm, setCandForm] = useState({
    job_opening_id: '',
    first_name: '',
    last_name: '',
    email: '',
    phone: '',
    source: 'Direct',
    experience_years: '2',
  });
  const [resumeAsset, setResumeAsset] = useState<DocumentPicker.DocumentPickerAsset | null>(null);

  // Schedule / Feedback Interview
  const [interviewOpen, setInterviewOpen] = useState(false);
  const [intForm, setIntForm] = useState({
    candidate_id: '',
    interviewer_employee_id: '',
    interview_date: `${getLocalDateString()} 11:00:00`,
    round_name: 'Technical Round 1',
  });
  const [feedbackInt, setFeedbackInt] = useState<any>(null);
  const [fbForm, setFbForm] = useState({ rating: 4, feedback: '', status: 'Completed' });

  // Candidate Drawer + Offer Letter + Hire & Onboard
  const [selectedCand, setSelectedCand] = useState<any>(null);
  const [offerModalOpen, setOfferModalOpen] = useState(false);
  const [offerForm, setOfferForm] = useState({
    job_title: '',
    joining_date: getLocalDateString(),
    annual_ctc: '600000',
    basic_monthly: '25000',
    hra_monthly: '15000',
    allowances_monthly: '10000',
    deductions_monthly: '2000',
    net_monthly: '48000',
    work_location: 'Headquarters',
    terms: 'Standard full-time employment agreement subject to background verification.',
    status: 'Issued',
  });

  const [onboardModalOpen, setOnboardModalOpen] = useState(false);
  const [onboardPhone, setOnboardPhone] = useState('');
  const [onboardCreateLogin, setOnboardCreateLogin] = useState(true);
  const [onboardRole, setOnboardRole] = useState('Employee');
  const [saving, setSaving] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [jRes, cRes, iRes, eRes, dRes, desRes] = await Promise.all([
        apiFetch('/hrms/jobs').catch(() => ({ success: false })),
        apiFetch('/hrms/candidates').catch(() => ({ success: false })),
        apiFetch('/hrms/interviews').catch(() => ({ success: false })),
        apiFetch('/hrms/employees?status=Active').catch(() => ({ success: false })),
        apiFetch('/hrms/departments').catch(() => ({ success: false })),
        apiFetch('/hrms/designations').catch(() => ({ success: false })),
      ]);
      if (jRes?.success && Array.isArray(jRes.data)) setJobs(jRes.data);
      if (cRes?.success && Array.isArray(cRes.data)) setCandidates(cRes.data);
      if (iRes?.success && Array.isArray(iRes.data)) setInterviews(iRes.data);
      if (eRes?.success && Array.isArray(eRes.data)) setEmployees(eRes.data);
      if (dRes?.success && Array.isArray(dRes.data)) setDepartments(dRes.data);
      if (desRes?.success && Array.isArray(desRes.data)) setDesignations(desRes.data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const stageCounts = useMemo(() => {
    const map: Record<string, number> = {
      Applied: 0,
      Screening: 0,
      Interviewing: 0,
      Offered: 0,
      Hired: 0,
      Rejected: 0,
    };
    candidates.forEach((c) => {
      const st = c.stage || 'Applied';
      map[st] = (map[st] || 0) + 1;
    });
    return map;
  }, [candidates]);

  const filteredCandidates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return candidates.filter((c) => {
      if (stageFilter !== 'All' && c.stage !== stageFilter) return false;
      if (!q) return true;
      return `${c.first_name || ''} ${c.last_name || ''} ${c.email || ''} ${c.job_title || ''} ${c.source || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [candidates, stageFilter, search]);

  const filteredJobs = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return jobs;
    return jobs.filter((j) =>
      `${j.title || ''} ${j.department_name || ''} ${j.designation_name || ''}`.toLowerCase().includes(q)
    );
  }, [jobs, search]);

  const filteredInterviews = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return interviews;
    return interviews.filter((iv) =>
      `${iv.candidate_first_name || ''} ${iv.candidate_last_name || ''} ${iv.job_title || ''} ${iv.interviewer_name || ''} ${iv.round_name || ''}`
        .toLowerCase()
        .includes(q)
    );
  }, [interviews, search]);

  const getNextStage = (cur?: string): string | null => {
    if (!cur || cur === 'Applied') return 'Screening';
    if (cur === 'Screening') return 'Interviewing';
    if (cur === 'Interviewing') return 'Offered';
    return null;
  };

  const getStageAccentColor = (stage?: string) => {
    if (stage === 'Interviewing') return colors.accent;
    if (stage === 'Offered') return colors.danger;
    if (stage === 'Screening') return colors.text;
    if (stage === 'Hired') return colors.success;
    return colors.border;
  };

  const openJobModal = (job: any = null) => {
    setEditingJob(job);
    if (job) {
      setJobForm({
        title: job.title || '',
        department_id: job.department_id ? String(job.department_id) : '',
        designation_id: job.designation_id ? String(job.designation_id) : '',
        description: job.description || '',
        requirements: job.requirements || '',
        experience_required: job.experience_required || '2-4 Years',
        vacancies: String(job.vacancies || 1),
        status: job.status || 'Open',
      });
    } else {
      setJobForm({
        title: '',
        department_id: departments[0]?.id ? String(departments[0].id) : '',
        designation_id: '',
        description: '',
        requirements: '',
        experience_required: '2-4 Years',
        vacancies: '1',
        status: 'Open',
      });
    }
    setJobModalOpen(true);
  };

  const handleSaveJob = async () => {
    if (!jobForm.title.trim()) {
      notify(_t("Validation"), _t("Job Title is required."));
      return;
    }
    setSaving(true);
    try {
      const isEdit = Boolean(editingJob?.id);
      const res = await apiFetch('/hrms/jobs', {
        method: isEdit ? 'PUT' : 'POST',
        body: JSON.stringify({
          ...(isEdit ? { id: editingJob.id } : {}),
          title: jobForm.title.trim(),
          department_id: jobForm.department_id ? Number(jobForm.department_id) : null,
          designation_id: jobForm.designation_id ? Number(jobForm.designation_id) : null,
          description: jobForm.description.trim(),
          requirements: jobForm.requirements.trim(),
          experience_required: jobForm.experience_required.trim(),
          vacancies: Number(jobForm.vacancies || 1),
          status: jobForm.status,
        }),
      });
      if (res.success) {
        notify(_t("Saved"), res.message || 'Job opening saved.');
        setJobModalOpen(false);
        loadAll();
      } else {
        notify(_t("Error"), res.error || 'Could not save job.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteJob = async (job: any) => {
    const ok = await confirmAction(_t("Delete Job"), `Delete job opening "${job.title}"?`, 'Delete', true);
    if (!ok) return;
    const res = await apiFetch(`/hrms/jobs?id=${job.id}`, { method: 'DELETE' });
    if (res.success) {
      notify(_t("Deleted"), _t("Job opening removed."));
      loadAll();
    } else {
      notify(_t("Error"), res.error || 'Delete failed.');
    }
  };

  const handlePickResume = async () => {
    const picked = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
    if (!picked.canceled && picked.assets && picked.assets[0]) {
      setResumeAsset(picked.assets[0]);
    }
  };

  const handleSaveCandidate = async () => {
    if (!candForm.job_opening_id || !candForm.first_name.trim() || !candForm.last_name.trim() || !candForm.email.trim()) {
      notify(_t("Validation"), _t("Job Opening, First Name, Last Name, and Email are required."));
      return;
    }
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('job_opening_id', candForm.job_opening_id);
      fd.append('first_name', candForm.first_name.trim());
      fd.append('last_name', candForm.last_name.trim());
      fd.append('email', candForm.email.trim());
      fd.append('phone', candForm.phone.trim());
      fd.append('source', candForm.source);
      fd.append('experience_years', candForm.experience_years || '0');

      if (resumeAsset) {
        if (Platform.OS === 'web') {
          const blob = await fetch(resumeAsset.uri).then((r) => r.blob());
          fd.append('resume', blob, resumeAsset.name || 'resume.pdf');
        } else {
          fd.append('resume', {
            uri: resumeAsset.uri,
            name: resumeAsset.name || 'resume.pdf',
            type: resumeAsset.mimeType || 'application/pdf',
          } as any);
        }
      }

      const res = await apiFetch('/hrms/candidates', { method: 'POST', body: fd });
      if (res.success) {
        notify(_t("Added"), res.message || 'Candidate added to pipeline.');
        setCandModalOpen(false);
        setResumeAsset(null);
        loadAll();
      } else {
        notify(_t("Error"), res.error || 'Failed to add candidate.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleStageUpdate = async (candId: number, stage: string) => {
    const res = await apiFetch('/hrms/candidates', {
      method: 'PUT',
      body: JSON.stringify({ id: candId, stage }),
    });
    if (res.success) {
      notify(_t("Stage Updated"), `Moved candidate to ${stage}.`);
      setSelectedCand((prev: any) => (prev ? { ...prev, stage } : null));
      loadAll();
    } else {
      notify(_t("Error"), res.error || 'Could not update stage.');
    }
  };

  const handleScheduleInterview = async () => {
    if (!intForm.candidate_id || !intForm.interviewer_employee_id || !intForm.round_name.trim()) {
      notify(_t("Validation"), _t("Candidate, Interviewer, and Round Name are required."));
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch('/hrms/interviews', {
        method: 'POST',
        body: JSON.stringify({
          candidate_id: Number(intForm.candidate_id),
          interviewer_employee_id: Number(intForm.interviewer_employee_id),
          interview_date: intForm.interview_date,
          round_name: intForm.round_name.trim(),
          status: 'Scheduled',
        }),
      });
      if (res.success) {
        notify(_t("Scheduled"), _t("Interview booked."));
        setInterviewOpen(false);
        loadAll();
      } else {
        notify(_t("Error"), res.error || 'Could not schedule interview.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleFeedbackSubmit = async () => {
    if (!feedbackInt?.id) return;
    setSaving(true);
    try {
      const res = await apiFetch('/hrms/interviews', {
        method: 'PUT',
        body: JSON.stringify({
          id: feedbackInt.id,
          rating: fbForm.rating,
          feedback: fbForm.feedback.trim(),
          status: fbForm.status,
        }),
      });
      if (res.success) {
        notify(_t("Saved"), _t("Interview evaluation recorded."));
        setFeedbackInt(null);
        loadAll();
      } else {
        notify(_t("Error"), res.error || 'Failed.');
      }
    } finally {
      setSaving(false);
    }
  };

  const openOfferBuilder = async (cand: any) => {
    const existing = await apiFetch(`/hrms/offer_letters?candidate_id=${cand.id}`).catch(() => ({ success: false }));
    if (existing?.success && existing.data) {
      const o = existing.data;
      setOfferForm({
        job_title: o.job_title || cand.job_title || '',
        joining_date: o.joining_date || getLocalDateString(),
        annual_ctc: String(o.annual_ctc || '600000'),
        basic_monthly: String(o.basic_monthly || '25000'),
        hra_monthly: String(o.hra_monthly || '15000'),
        allowances_monthly: String(o.allowances_monthly || '10000'),
        deductions_monthly: String(o.deductions_monthly || '2000'),
        net_monthly: String(o.net_monthly || '48000'),
        work_location: o.work_location || 'Headquarters',
        terms: o.terms || '',
        status: o.status || 'Issued',
      });
    } else {
      setOfferForm((p) => ({ ...p, job_title: cand.job_title || '' }));
    }
    setOfferModalOpen(true);
  };

  const updateOfferCtc = (annualStr: string) => {
    const ann = parseFloat(annualStr) || 0;
    const gross = Math.round(ann / 12);
    const basic = Math.round(gross * 0.5);
    const hra = Math.round(gross * 0.3);
    const allow = Math.max(0, gross - basic - hra);
    const ded = 2000;
    const net = Math.max(0, gross - ded);
    setOfferForm((p) => ({
      ...p,
      annual_ctc: annualStr,
      basic_monthly: String(basic),
      hra_monthly: String(hra),
      allowances_monthly: String(allow),
      deductions_monthly: String(ded),
      net_monthly: String(net),
    }));
  };

  const handleSaveOffer = async () => {
    if (!selectedCand?.id) return;
    setSaving(true);
    try {
      const jobObj = jobs.find((j) => Number(j.id) === Number(selectedCand.job_opening_id));
      const res = await apiFetch('/hrms/offer_letters', {
        method: 'POST',
        body: JSON.stringify({
          candidate_id: selectedCand.id,
          job_title: offerForm.job_title.trim(),
          department_id: jobObj?.department_id || null,
          designation_id: jobObj?.designation_id || null,
          joining_date: offerForm.joining_date || getLocalDateString(),
          annual_ctc: parseFloat(offerForm.annual_ctc) || 0,
          basic_monthly: parseFloat(offerForm.basic_monthly) || 0,
          hra_monthly: parseFloat(offerForm.hra_monthly) || 0,
          allowances_monthly: parseFloat(offerForm.allowances_monthly) || 0,
          deductions_monthly: parseFloat(offerForm.deductions_monthly) || 0,
          net_monthly: parseFloat(offerForm.net_monthly) || 0,
          work_location: offerForm.work_location.trim(),
          terms: offerForm.terms.trim(),
          status: offerForm.status,
        }),
      });
      if (res.success) {
        notify(_t("Offer Saved"), _t("Offer letter issued & candidate moved to Offered."));
        setOfferModalOpen(false);
        loadAll();
      } else {
        notify(_t("Error"), res.error || 'Could not save offer letter.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleHireAndOnboard = async () => {
    if (!selectedCand) return;
    const phone = (onboardPhone || selectedCand.phone || '').trim();
    if (phone.replace(/\D/g, '').length < 7) {
      notify(_t("Validation"), _t("A valid 7-15 digit phone number is required to register as employee."));
      return;
    }
    setSaving(true);
    try {
      const jobObj = jobs.find((j) => Number(j.id) === Number(selectedCand.job_opening_id));
      const res = await apiFetch('/hrms/employees', {
        method: 'POST',
        body: JSON.stringify({
          first_name: selectedCand.first_name,
          last_name: selectedCand.last_name,
          email: selectedCand.email,
          phone,
          department_id: jobObj?.department_id || null,
          designation_id: jobObj?.designation_id || null,
          date_of_joining: getLocalDateString(),
          employment_type: 'Full-time',
          status: 'Active',
          create_login: onboardCreateLogin,
          user_role: onboardRole,
          assigned_apps: onboardRole === 'Sales Associate' ? ['crm', 'hrms'] : ['hrms'],
        }),
      });
      if (res.success) {
        await apiFetch('/hrms/candidates', {
          method: 'PUT',
          body: JSON.stringify({ id: selectedCand.id, stage: 'Hired' }),
        });
        const ua = res.user_account;
        const loginNote = ua?.created
          ? ` Login active (${ua.role})${ua.generated_password ? ` • Temp password: ${ua.generated_password}` : ''}`
          : '';
        notify(_t("Hired!"), `${selectedCand.first_name} onboarded as ${res.emp_code || 'Employee'}.${loginNote}`);
        setOnboardModalOpen(false);
        setSelectedCand(null);
        loadAll();
      } else {
        notify(_t("Error"), res.error || 'Could not complete onboarding.');
      }
    } finally {
      setSaving(false);
    }
  };

  if (!isAdmin) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, justifyContent: 'center', padding: 20 }}>
        <Card style={{ alignItems: 'center', gap: 12, paddingVertical: 28 }}>
          <ShieldAlert size={36} color={colors.warning} />
          <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{_t("Restricted Access")}</Text>
          <Text style={{ fontSize: 13, color: colors.textMuted, textAlign: 'center' }}>
            {_t("Recruitment & Applicant Tracking (ATS) is available to HR Admins & Managers only.")}
          </Text>
          <Button title={_t("Back to HR Dashboard")} onPress={() => router.replace('/(app)/hrms' as any)} />
        </Card>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 92 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={loadAll} />}
      >
        {/* Stitch #27 Context Header: <- More | Recruitment Pipeline */}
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
            {_t("Recruitment Pipeline")}
          </Text>
          <View style={{ width: 52 }} />
        </View>

        {/* Voice Search Bar */}
        <SearchBar
          value={search}
          onChangeText={setSearch}
          placeholder={_t("Search candidate, role, or interviewer...")}
          speechFieldId="recruitment-ats-search"
        />

        {/* 3 Main Tabs */}
        <SegmentedControl
          value={tab}
          onChange={setTab}
          options={[
            { key: 'pipeline', label: `Pipeline (${candidates.length})` },
            { key: 'jobs', label: `Jobs (${jobs.length})` },
            { key: 'interviews', label: `Interviews (${interviews.length})` },
          ]}
        />

        {/* TAB 1: JOB OPENINGS */}
        {tab === 'jobs' ? (
          filteredJobs.length === 0 ? (
            <Card>
              <Text style={{ textAlign: 'center', fontSize: 13, color: colors.textMuted, paddingVertical: 20 }}>
                {_t("No open job requisitions found.")}
              </Text>
            </Card>
          ) : (
            filteredJobs.map((j) => (
              <Card key={String(j.id)} accentColor={j.status === 'Open' ? colors.accent : colors.border} style={{ gap: 10, padding: 14 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Briefcase size={15} color={colors.accent} />
                      <Text style={{ fontSize: 15.5, fontWeight: '800', color: colors.text }}>{j.title}</Text>
                    </View>
                    <Text style={{ fontSize: 11.5, color: colors.textMuted, marginTop: 2 }}>
                      {j.department_name || 'General'} • {j.designation_name || 'Role'} • {j.experience_required || 'Open'}
                    </Text>
                  </View>
                  <Badge label={j.status || 'Open'} tone={j.status === 'Open' ? 'accent' : getStatusTone(j.status)} />
                </View>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Badge label={`${j.vacancies || 1} Vacancies`} tone="info" />
                  <Badge label={`${j.candidates_count || 0} Applicants`} tone="neutral" />
                </View>
                {j.description ? (
                  <Text style={{ fontSize: 12, color: colors.textMuted }} numberOfLines={2}>
                    {j.description}
                  </Text>
                ) : null}
                <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
                  <Button
                    title={_t("Edit")}
                    variant="outline"
                    style={{ height: 32, paddingHorizontal: 12 }}
                    icon={<Edit2 size={12} color={colors.text} />}
                    onPress={() => openJobModal(j)}
                  />
                  <Button
                    title={_t("Delete")}
                    variant="danger"
                    style={{ height: 32, paddingHorizontal: 12 }}
                    icon={<Trash2 size={12} color="#ffffff" />}
                    onPress={() => handleDeleteJob(j)}
                  />
                </View>
              </Card>
            ))
          )
        ) : null}

        {/* TAB 2: CANDIDATE PIPELINE */}
        {tab === 'pipeline' ? (
          <>
            {/* 4-Stage Counts / Funnel Strip (Stitch #27) */}
            <View style={{ flexDirection: 'row', gap: 7 }}>
              {[
                { key: 'Applied', label: 'Applied' },
                { key: 'Screening', label: 'Screening' },
                { key: 'Interviewing', label: 'Interview' },
                { key: 'Offered', label: 'Offer' },
              ].map((st) => {
                const active = stageFilter === st.key;
                return (
                  <TouchableOpacity
                    key={st.key}
                    activeOpacity={0.82}
                    onPress={() => setStageFilter(active ? 'All' : st.key)}
                    style={{
                      flex: 1,
                      paddingVertical: 10,
                      paddingHorizontal: 6,
                      borderRadius: 12,
                      backgroundColor: active ? colors.accent : colors.card,
                      borderWidth: 1,
                      borderColor: active ? colors.accent : colors.border,
                      alignItems: 'center',
                      gap: 2,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 10.5,
                        fontWeight: '700',
                        color: active ? '#ffffff' : colors.textMuted,
                      }}
                      numberOfLines={1}
                    >
                      {_t(st.label)}
                    </Text>
                    <Text
                      style={{
                        fontSize: 18,
                        fontWeight: '800',
                        color: active ? '#ffffff' : colors.text,
                        fontVariant: ['tabular-nums'],
                      }}
                    >
                      {stageCounts[st.key] || 0}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Optional extra stages Hired / Rejected if present */}
            {(stageCounts.Hired > 0 || stageCounts.Rejected > 0) ? (
              <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {CANDIDATE_STAGES.filter((s) => s === 'Hired' || s === 'Rejected').map((st) => (
                  <Button
                    key={st}
                    title={`${st} (${stageCounts[st] || 0})`}
                    variant={stageFilter === st ? 'primary' : 'outline'}
                    style={{ height: 28, paddingHorizontal: 10 }}
                    onPress={() => setStageFilter(stageFilter === st ? 'All' : st)}
                  />
                ))}
              </ScrollView>
            ) : null}

            {/* Section Header: Active Candidates + Show All */}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.text }}>
                {_t("Active Candidates")} ({filteredCandidates.length})
              </Text>
              {stageFilter !== 'All' ? (
                <TouchableOpacity onPress={() => setStageFilter('All')}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: colors.accent }}>{_t("Show All")}</Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {filteredCandidates.length === 0 ? (
              <Card>
                <Text style={{ textAlign: 'center', fontSize: 13, color: colors.textMuted, paddingVertical: 20 }}>
                  {_t("No candidates match this stage filter.")}
                </Text>
              </Card>
            ) : (
              filteredCandidates.map((c) => {
                const nextStage = getNextStage(c.stage);
                return (
                  <Card key={String(c.id)} accentColor={getStageAccentColor(c.stage)} style={{ gap: 10, padding: 14 }}>
                    <TouchableOpacity onPress={() => setSelectedCand(c)} activeOpacity={0.84} style={{ gap: 8 }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontSize: 15.5, fontWeight: '800', color: colors.text }}>
                            {c.first_name} {c.last_name}
                          </Text>
                          <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 2 }}>
                            {c.job_title} • {c.experience_years || 0} {_t("yrs exp")}
                          </Text>
                        </View>
                        <Badge
                          label={c.stage}
                          tone={c.stage === 'Interviewing' ? 'accent' : c.stage === 'Offered' ? 'danger' : getStatusTone(c.stage)}
                        />
                      </View>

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
                          <Clock size={12} color={colors.textSubtle} />
                          <Text style={{ fontSize: 11.5, color: colors.textMuted }} numberOfLines={1}>
                            {c.email || '—'}
                          </Text>
                        </View>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textSubtle }}>
                            {c.source || 'Direct'}
                          </Text>
                          {c.resume_path ? <Badge label={_t("CV")} tone="info" /> : null}
                        </View>
                      </View>
                    </TouchableOpacity>

                    {/* 2-Col Action Row: Schedule & Advance Stage / Review */}
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <TouchableOpacity
                        activeOpacity={0.8}
                        onPress={() => {
                          setIntForm({
                            candidate_id: String(c.id),
                            interviewer_employee_id: employees[0]?.id ? String(employees[0].id) : '',
                            interview_date: `${getLocalDateString()} 11:00:00`,
                            round_name: 'Technical Round 1',
                          });
                          setInterviewOpen(true);
                        }}
                        style={{
                          flex: 1,
                          height: 36,
                          borderRadius: 9,
                          borderWidth: 1,
                          borderColor: colors.border,
                          backgroundColor: colors.card,
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 5,
                        }}
                      >
                        <Calendar size={13} color={colors.text} />
                        <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>{_t("Schedule")}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        activeOpacity={0.85}
                        onPress={() => {
                          if (nextStage) {
                            handleStageUpdate(c.id, nextStage);
                          } else {
                            setSelectedCand(c);
                          }
                        }}
                        style={{
                          flex: 1.2,
                          height: 36,
                          borderRadius: 9,
                          backgroundColor: colors.accentBg,
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 5,
                        }}
                      >
                        <Text style={{ fontSize: 12, fontWeight: '800', color: colors.accent }}>
                          {nextStage ? _t("Advance Stage") : _t("Offer / Hire")}
                        </Text>
                        <ArrowRight size={13} color={colors.accent} />
                      </TouchableOpacity>
                    </View>
                  </Card>
                );
              })
            )}
          </>
        ) : null}

        {/* TAB 3: INTERVIEWS */}
        {tab === 'interviews' ? (
          filteredInterviews.length === 0 ? (
            <Card>
              <Text style={{ textAlign: 'center', fontSize: 13, color: colors.textMuted, paddingVertical: 20 }}>
                {_t("No interviews scheduled yet.")}
              </Text>
            </Card>
          ) : (
            filteredInterviews.map((iv) => (
              <Card key={String(iv.id)} accentColor={iv.status === 'Completed' ? colors.success : colors.accent} style={{ gap: 8, padding: 14 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 14.5, fontWeight: '800', color: colors.text }}>
                      {iv.candidate_first_name} {iv.candidate_last_name} — {iv.round_name}
                    </Text>
                    <Text style={{ fontSize: 11.5, color: colors.textMuted, marginTop: 2 }}>
                      {iv.job_title} {_t("• Interviewer:")} {iv.interviewer_name}
                    </Text>
                    <Text style={{ fontSize: 11, color: colors.textSubtle, marginTop: 2 }}>{iv.interview_date}</Text>
                  </View>
                  <Badge label={iv.status || 'Scheduled'} tone={iv.status === 'Scheduled' ? 'accent' : getStatusTone(iv.status)} />
                </View>

                {iv.status === 'Completed' && iv.rating ? (
                  <Text style={{ fontSize: 12, color: colors.warning, fontWeight: '700' }}>
                    {_t("Rating:")} {'★'.repeat(Number(iv.rating))} ({iv.rating}/5) {iv.feedback ? `— ${iv.feedback}` : ''}
                  </Text>
                ) : (
                  <Button
                    title={_t("Submit Evaluation / Feedback")}
                    variant="outline"
                    style={{ height: 34 }}
                    onPress={() => {
                      setFeedbackInt(iv);
                      setFbForm({ rating: Number(iv.rating || 4), feedback: iv.feedback || '', status: 'Completed' });
                    }}
                  />
                )}
              </Card>
            ))
          )
        ) : null}
      </ScrollView>

      {/* Stitch #27 Sticky Bottom Primary CTA */}
      <View
        style={{
          paddingHorizontal: 16,
          paddingVertical: 10,
          backgroundColor: colors.card,
          borderTopWidth: 1,
          borderTopColor: colors.border,
        }}
      >
        <Button
          title={
            tab === 'pipeline'
              ? _t("Add Candidate")
              : tab === 'jobs'
              ? _t("Post Job Opening")
              : _t("Schedule Interview")
          }
          style={{ height: 46, backgroundColor: colors.accent }}
          icon={<Plus size={16} color="#ffffff" />}
          onPress={() => {
            if (tab === 'jobs') openJobModal();
            else if (tab === 'pipeline') {
              setCandForm({
                job_opening_id: jobs.find((j) => j.status === 'Open')?.id
                  ? String(jobs.find((j) => j.status === 'Open').id)
                  : jobs[0]?.id
                  ? String(jobs[0].id)
                  : '',
                first_name: '',
                last_name: '',
                email: '',
                phone: '',
                source: 'Direct',
                experience_years: '2',
              });
              setCandModalOpen(true);
            } else {
              setIntForm({
                candidate_id: candidates[0]?.id ? String(candidates[0].id) : '',
                interviewer_employee_id: employees[0]?.id ? String(employees[0].id) : '',
                interview_date: `${getLocalDateString()} 11:00:00`,
                round_name: 'Technical Round 1',
              });
              setInterviewOpen(true);
            }
          }}
        />
      </View>

      {/* Post/Edit Job Modal */}
      <KeyboardModal visible={jobModalOpen} onRequestClose={() => setJobModalOpen(false)}>
          <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '90%', paddingBottom: 24, gap: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>
                {editingJob ? _t("Edit Job Opening") : _t("Post Job Opening")}
              </Text>
              <TouchableOpacity onPress={() => setJobModalOpen(false)}>
                <X size={20} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10, paddingBottom: 16 }}>
              <FieldInput label={_t("Job Title *")} value={jobForm.title} onChangeText={(v) => setJobForm((p) => ({ ...p, title: v }))} />
              {departments.length > 0 ? (
                <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                  {departments.map((d) => (
                    <Button
                      key={d.id}
                      title={d.name}
                      variant={jobForm.department_id === String(d.id) ? 'primary' : 'outline'}
                      style={{ height: 28, paddingHorizontal: 10 }}
                      onPress={() => setJobForm((p) => ({ ...p, department_id: String(d.id) }))}
                    />
                  ))}
                </ScrollView>
              ) : null}
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <FieldInput
                    label={_t("Vacancies")}
                    value={jobForm.vacancies}
                    onChangeText={(v) => setJobForm((p) => ({ ...p, vacancies: v }))}
                    keyboardType="numeric"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <FieldInput
                    label={_t("Experience")}
                    value={jobForm.experience_required}
                    onChangeText={(v) => setJobForm((p) => ({ ...p, experience_required: v }))}
                  />
                </View>
              </View>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {['Open', 'On Hold', 'Closed'].map((st) => (
                  <Button
                    key={st}
                    title={st}
                    variant={jobForm.status === st ? 'primary' : 'outline'}
                    style={{ flex: 1, height: 30 }}
                    onPress={() => setJobForm((p) => ({ ...p, status: st }))}
                  />
                ))}
              </View>
              <FieldInput
                label={_t("Job Description")}
                value={jobForm.description}
                onChangeText={(v) => setJobForm((p) => ({ ...p, description: v }))}
                multiline
              />
              <Button title={_t("Save Job Opening")} loading={saving} onPress={handleSaveJob} />
            </ScrollView>
          </Card>
      </KeyboardModal>

      {/* Add Candidate Modal */}
      <KeyboardModal visible={candModalOpen} onRequestClose={() => setCandModalOpen(false)}>
          <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '90%', paddingBottom: 24, gap: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{_t("Add Candidate")}</Text>
              <TouchableOpacity onPress={() => setCandModalOpen(false)}>
                <X size={20} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10, paddingBottom: 16 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted }}>{_t("JOB OPENING *")}</Text>
              <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {jobs.map((j) => (
                  <Button
                    key={j.id}
                    title={j.title}
                    variant={candForm.job_opening_id === String(j.id) ? 'primary' : 'outline'}
                    style={{ height: 30, paddingHorizontal: 10 }}
                    onPress={() => setCandForm((p) => ({ ...p, job_opening_id: String(j.id) }))}
                  />
                ))}
              </ScrollView>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <FieldInput
                    label={_t("First Name *")}
                    value={candForm.first_name}
                    onChangeText={(v) => setCandForm((p) => ({ ...p, first_name: v }))}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <FieldInput
                    label={_t("Last Name *")}
                    value={candForm.last_name}
                    onChangeText={(v) => setCandForm((p) => ({ ...p, last_name: v }))}
                  />
                </View>
              </View>
              <FieldInput
                label={_t("Email *")}
                value={candForm.email}
                onChangeText={(v) => setCandForm((p) => ({ ...p, email: v }))}
                autoCapitalize="none"
              />
              <FieldInput
                label={_t("Phone")}
                value={candForm.phone}
                onChangeText={(v) => setCandForm((p) => ({ ...p, phone: v }))}
              />
              <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {CANDIDATE_SOURCES.map((src) => (
                  <Button
                    key={src}
                    title={src}
                    variant={candForm.source === src ? 'primary' : 'outline'}
                    style={{ height: 28, paddingHorizontal: 10 }}
                    onPress={() => setCandForm((p) => ({ ...p, source: src }))}
                  />
                ))}
              </ScrollView>
              <Button
                title={resumeAsset ? `Resume: ${resumeAsset.name}` : _t("Attach Resume (PDF/DOCX)")}
                variant="outline"
                icon={<Upload size={14} color={colors.text} />}
                onPress={handlePickResume}
              />
              <Button title={_t("Add to Pipeline")} loading={saving} onPress={handleSaveCandidate} />
            </ScrollView>
          </Card>
      </KeyboardModal>

      {/* Candidate Detail Sheet Modal */}
      <KeyboardModal visible={Boolean(selectedCand)} onRequestClose={() => setSelectedCand(null)}>
          <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '90%', paddingBottom: 24, gap: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 17, fontWeight: '800', color: colors.text }}>
                  {selectedCand?.first_name} {selectedCand?.last_name}
                </Text>
                <Text style={{ fontSize: 12, color: colors.textMuted }}>
                  {selectedCand?.job_title} • {selectedCand?.email}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setSelectedCand(null)}>
                <X size={20} color={colors.textMuted} />
              </TouchableOpacity>
            </View>

            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10, paddingBottom: 16 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted }}>{_t("MOVE PIPELINE STAGE")}</Text>
              <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {CANDIDATE_STAGES.map((st) => (
                  <Button
                    key={st}
                    title={st}
                    variant={selectedCand?.stage === st ? 'primary' : 'outline'}
                    style={{ height: 30, paddingHorizontal: 10 }}
                    onPress={() => handleStageUpdate(selectedCand.id, st)}
                  />
                ))}
              </ScrollView>

              {selectedCand?.resume_path ? (
                <Button
                  title={_t("Open Attached Resume")}
                  variant="outline"
                  icon={<FileText size={14} color={colors.accent} />}
                  onPress={() =>
                    Linking.openURL(`${apiBase}/${String(selectedCand.resume_path).replace(/^\/+/, '')}`).catch(() => {})
                  }
                />
              ) : null}

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Button
                  title={_t("Schedule Round")}
                  variant="outline"
                  style={{ flex: 1 }}
                  icon={<Calendar size={14} color={colors.text} />}
                  onPress={() => {
                    setIntForm({
                      candidate_id: String(selectedCand.id),
                      interviewer_employee_id: employees[0]?.id ? String(employees[0].id) : '',
                      interview_date: `${getLocalDateString()} 15:00:00`,
                      round_name: 'Technical Round',
                    });
                    setInterviewOpen(true);
                  }}
                />
                <Button
                  title={_t("Offer Letter")}
                  style={{ flex: 1 }}
                  icon={<FileText size={14} color={colors.primaryText} />}
                  onPress={() => openOfferBuilder(selectedCand)}
                />
              </View>

              {selectedCand?.stage === 'Offered' ? (
                <Button
                  title={_t("Hire & Onboard as Employee")}
                  icon={<UserPlus size={14} color={colors.primaryText} />}
                  onPress={() => {
                    setOnboardPhone(selectedCand.phone || '');
                    setOnboardModalOpen(true);
                  }}
                />
              ) : null}
            </ScrollView>
          </Card>
      </KeyboardModal>

      {/* Schedule Interview Modal */}
      <KeyboardModal visible={interviewOpen} onRequestClose={() => setInterviewOpen(false)} align="center">
          <Card style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{_t("Schedule Interview")}</Text>
              <TouchableOpacity onPress={() => setInterviewOpen(false)}>
                <X size={18} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {employees.slice(0, 20).map((e) => (
                <Button
                  key={e.id}
                  title={`${e.first_name} ${e.last_name}`}
                  variant={intForm.interviewer_employee_id === String(e.id) ? 'primary' : 'outline'}
                  style={{ height: 28, paddingHorizontal: 10 }}
                  onPress={() => setIntForm((p) => ({ ...p, interviewer_employee_id: String(e.id) }))}
                />
              ))}
            </ScrollView>
            <FieldInput
              label={_t("Round Name *")}
              value={intForm.round_name}
              onChangeText={(v) => setIntForm((p) => ({ ...p, round_name: v }))}
            />
            <DateTimePickerField
              label={_t("Date & Time *")}
              value={intForm.interview_date}
              includeSeconds
              onChange={(v) => setIntForm((p) => ({ ...p, interview_date: v }))}
            />
            <Button title={_t("Schedule Interview")} loading={saving} onPress={handleScheduleInterview} />
          </Card>
      </KeyboardModal>

      {/* Feedback Modal */}
      <KeyboardModal visible={Boolean(feedbackInt)} onRequestClose={() => setFeedbackInt(null)} align="center">
          <Card style={{ gap: 10 }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{_t("Interview Evaluation")}</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {[1, 2, 3, 4, 5].map((st) => (
                <TouchableOpacity key={st} onPress={() => setFbForm((p) => ({ ...p, rating: st }))}>
                  <Star
                    size={26}
                    color={st <= fbForm.rating ? colors.warning : colors.border}
                    fill={st <= fbForm.rating ? colors.warning : _t("transparent")}
                  />
                </TouchableOpacity>
              ))}
            </View>
            <FieldInput
              label={_t("Feedback Notes")}
              value={fbForm.feedback}
              onChangeText={(v) => setFbForm((p) => ({ ...p, feedback: v }))}
              multiline
            />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button title={_t("Cancel")} variant="outline" onPress={() => setFeedbackInt(null)} style={{ flex: 1 }} />
              <Button title={_t("Save Feedback")} loading={saving} onPress={handleFeedbackSubmit} style={{ flex: 1 }} />
            </View>
          </Card>
      </KeyboardModal>

      {/* Offer Letter Modal */}
      <KeyboardModal visible={offerModalOpen} onRequestClose={() => setOfferModalOpen(false)}>
          <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '90%', paddingBottom: 24, gap: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{_t("Offer Letter Builder")}</Text>
              <TouchableOpacity onPress={() => setOfferModalOpen(false)}>
                <X size={20} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10, paddingBottom: 16 }}>
              <FieldInput
                label={_t("Offered Title")}
                value={offerForm.job_title}
                onChangeText={(v) => setOfferForm((p) => ({ ...p, job_title: v }))}
              />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <FieldInput
                    label={_t("Annual CTC")}
                    value={offerForm.annual_ctc}
                    onChangeText={updateOfferCtc}
                    keyboardType="numeric"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <FieldInput
                    label={_t("Joining Date")}
                    value={offerForm.joining_date}
                    onChangeText={(v) => setOfferForm((p) => ({ ...p, joining_date: v }))}
                  />
                </View>
              </View>
              <Card style={{ backgroundColor: colors.cardMuted, gap: 4 }}>
                <Text style={{ fontSize: 12, color: colors.text }}>
                  {_t("Monthly Split: Basic")} {formatMoney(offerForm.basic_monthly, currency)} {_t("• HRA")}{' '}
                  {formatMoney(offerForm.hra_monthly, currency)} {_t("• Allowances")}{' '}
                  {formatMoney(offerForm.allowances_monthly, currency)}
                </Text>
                <Text style={{ fontSize: 13, fontWeight: '800', color: colors.success }}>
                  {_t("Est. Monthly Net:")} {formatMoney(offerForm.net_monthly, currency)}
                </Text>
              </Card>
              <FieldInput
                label={_t("Work Location")}
                value={offerForm.work_location}
                onChangeText={(v) => setOfferForm((p) => ({ ...p, work_location: v }))}
              />
              <FieldInput
                label={_t("Terms")}
                value={offerForm.terms}
                onChangeText={(v) => setOfferForm((p) => ({ ...p, terms: v }))}
                multiline
              />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Button
                  title={_t("Copy Letter")}
                  variant="outline"
                  style={{ flex: 1 }}
                  onPress={() =>
                    shareTextOrCopy(
                      'Offer Letter',
                      `OFFER OF EMPLOYMENT\nCandidate: ${selectedCand?.first_name} ${selectedCand?.last_name}\nRole: ${offerForm.job_title}\nAnnual CTC: ${formatMoney(
                        offerForm.annual_ctc,
                        currency
                      )}\nJoining Date: ${offerForm.joining_date}\nLocation: ${offerForm.work_location}`
                    )
                  }
                />
                <Button title={_t("Issue Offer")} loading={saving} onPress={handleSaveOffer} style={{ flex: 1 }} />
              </View>
            </ScrollView>
          </Card>
      </KeyboardModal>

      {/* Hire & Onboard Modal */}
      <KeyboardModal visible={onboardModalOpen} onRequestClose={() => setOnboardModalOpen(false)} align="center">
          <Card style={{ maxHeight: '88%', gap: 10 }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>
              {_t("Onboard")} {selectedCand?.first_name} {selectedCand?.last_name}
            </Text>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10 }}>
              <FieldInput
                label={_t("Phone Number (7-15 digits) *")}
                value={onboardPhone}
                onChangeText={setOnboardPhone}
                keyboardType="phone-pad"
              />
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: 10,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.cardMuted,
                }}
              >
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>
                    {_t("Grant System Login Access")}
                  </Text>
                  <Text style={{ fontSize: 10, color: colors.textMuted }}>
                    {_t("Creates User account and sends credentials.")}
                  </Text>
                </View>
                <Switch value={onboardCreateLogin} onValueChange={setOnboardCreateLogin} />
              </View>
              {onboardCreateLogin ? (
                <View style={{ gap: 6 }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' }}>
                    {_t("Login Role")}
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                    {['Employee', 'Sales Associate', 'Manager', 'Admin'].map((r) => (
                      <Button
                        key={r}
                        title={r}
                        variant={onboardRole === r ? 'primary' : 'outline'}
                        style={{ height: 30, paddingHorizontal: 10 }}
                        onPress={() => setOnboardRole(r)}
                      />
                    ))}
                  </View>
                </View>
              ) : null}
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Button title={_t("Cancel")} variant="outline" onPress={() => setOnboardModalOpen(false)} style={{ flex: 1 }} />
                <Button title={_t("Complete Hire")} loading={saving} onPress={handleHireAndOnboard} style={{ flex: 1 }} />
              </View>
            </ScrollView>
          </Card>
      </KeyboardModal>
    </View>
  );
}
