import { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import * as XLSX from 'xlsx';
import {
  Building2, Mail, Layers, MapPin, Clock, Users, CheckCircle2,
  ChevronRight, ChevronLeft, Sparkles, Navigation, Plus, Trash2, Upload,
  Download, FileSpreadsheet, Send, ShieldCheck, XCircle,
  Loader2, Check, KeyRound, ArrowRight, RefreshCw
} from 'lucide-react';
import { apiBaseUrl } from '../utils/env.js';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/NotificationContext';
import { ERP_ROLE_OPTIONS, APP_OPTIONS } from '../utils/roles.js';
import { useI18n } from '../i18n/I18nContext';
import { cn } from '../utils/cn';
import {
  Card, CardHeader, CardTitle, CardDescription, CardContent,
  Button, Input, Select, Badge
} from '../components/ui';

const STEPS = [
  { id: 'org_mail', title: 'Org & Mail (SMTP)', subtitle: 'Identity & outgoing mail', icon: Mail },
  { id: 'departments', title: 'Departments', subtitle: 'Org teams & units', icon: Layers },
  { id: 'offices', title: 'Office Locations', subtitle: 'Address & GPS geofence', icon: MapPin },
  { id: 'shifts', title: 'Work Shifts', subtitle: 'Hours & weekly offs', icon: Clock },
  { id: 'team', title: 'Team & Users', subtitle: 'Single & bulk import', icon: Users },
];

const CURRENCIES = [
  { name: 'Indian Rupee', symbol: '₹' },
  { name: 'US Dollar', symbol: '$' },
  { name: 'Euro', symbol: '€' },
  { name: 'British Pound', symbol: '£' },
  { name: 'UAE Dirham', symbol: 'AED' },
  { name: 'Singapore Dollar', symbol: 'S$' },
];

const STARTER_DEPARTMENTS = [
  'Sales & Business Dev',
  'Operations',
  'Human Resources',
  'Finance & Accounts',
  'Customer Support',
  'Engineering & IT',
];

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const normalizeHeaderKey = (rawKey) => {
  const k = String(rawKey || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const aliases = {
    firstname: 'first_name',
    first: 'first_name',
    lastname: 'last_name',
    last: 'last_name',
    email_id: 'email',
    email_address: 'email',
    phone_number: 'phone',
    contact: 'phone',
    contact_no: 'phone',
    mobile: 'phone',
    office: 'office_name',
    location: 'office_name',
    assigned_apps: 'apps',
    modules: 'apps',
    dept: 'department',
  };
  return aliases[k] || k;
};

const OrgSetupWizard = () => {
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const { t } = useI18n();

  const [stepIdx, setStepIdx] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState(null);

  // Step 1: Company + SMTP
  const [companyForm, setCompanyForm] = useState({
    name: '',
    software_name: '',
    currency_name: 'Indian Rupee',
    currency_symbol: '₹',
  });
  const [smtpForm, setSmtpForm] = useState({
    host: '',
    port: 465,
    encryption: 'ssl',
    username: '',
    password: '',
    from_name: '',
    from_email: '',
  });
  const [testEmailTo, setTestEmailTo] = useState('');
  const [smtpTestBusy, setSmtpTestBusy] = useState(false);

  // Step 2: Departments
  const [deptForm, setDeptForm] = useState({ name: '', description: '' });
  const [selectedStarters, setSelectedStarters] = useState(['Sales & Business Dev', 'Operations', 'Finance & Accounts']);

  // Step 3: Offices
  const [officeForm, setOfficeForm] = useState({
    name: '',
    code: '',
    address: '',
    city: '',
    state: '',
    country: 'India',
    latitude: '28.6139',
    longitude: '77.2090',
    radius_meters: '150',
    is_default: true,
    assign_unassigned: true,
  });
  const [locating, setLocating] = useState(false);

  // Step 4: Shifts
  const [shiftForm, setShiftForm] = useState({
    name: 'General Shift',
    code: 'GEN',
    start_time: '09:30',
    end_time: '18:30',
    grace_minutes: '15',
    half_day_hours: '4.5',
    full_day_hours: '8.0',
    weekly_offs: ['Sun'],
    is_night_shift: false,
  });

  // Step 5: Team (Single & Bulk)
  const [teamTab, setTeamTab] = useState('single'); // 'single' | 'bulk'
  const [singleUser, setSingleUser] = useState({
    first_name: '',
    last_name: '',
    email: '',
    phone: '',
    role: 'Sales Associate',
    department_id: '',
    office_id: '',
    password: '',
    assigned_apps: [],
    send_welcome_email: false,
  });
  const [lastCreatedCreds, setLastCreatedCreds] = useState(null);

  // Bulk Import states
  const [bulkFile, setBulkFile] = useState(null);
  const [bulkRows, setBulkRows] = useState([]);
  const [bulkValidation, setBulkValidation] = useState(null);
  const [bulkDefaults, setBulkDefaults] = useState({
    default_role: 'Sales Associate',
    default_office_id: '',
    default_apps: [],
    send_welcome_emails: false,
    strict_atomic: true,
  });

  const hydrateForms = useCallback((data) => {
    if (!data) return;
    setState(data);
    setCompanyForm({
      name: data.company?.name || '',
      software_name: data.company?.software_name || '',
      currency_name: data.company?.currency_name || 'Indian Rupee',
      currency_symbol: data.company?.currency_symbol || '₹',
    });
    setSmtpForm({
      host: data.smtp?.host || '',
      port: data.smtp?.port || 465,
      encryption: data.smtp?.encryption || 'ssl',
      username: data.smtp?.username || '',
      password: data.smtp?.password || '',
      from_name: data.smtp?.from_name || data.company?.name || '',
      from_email: data.smtp?.from_email || '',
    });
    const licensed = Array.isArray(data.tenant_apps) && data.tenant_apps.length > 0 ? data.tenant_apps : ['crm'];
    const defOfficeId = data.offices?.[0]?.id ? String(data.offices[0].id) : '';
    setSingleUser((prev) => ({
      ...prev,
      assigned_apps: prev.assigned_apps.length > 0
        ? prev.assigned_apps.filter((a) => licensed.includes(a))
        : licensed,
      office_id: prev.office_id || defOfficeId,
      role: licensed.includes('crm') ? prev.role : (licensed.includes('hrms') ? 'Employee' : prev.role),
    }));
    setBulkDefaults((prev) => ({
      ...prev,
      default_apps: prev.default_apps.length > 0
        ? prev.default_apps.filter((a) => licensed.includes(a))
        : licensed,
      default_office_id: prev.default_office_id || defOfficeId,
    }));
  }, []);

  const fetchSetupState = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBaseUrl}/org-setup`);
      const data = await res.json();
      if (data.success && data.data) {
        hydrateForms(data.data);
      } else {
        toast.error(data.error || 'Failed to load setup state.');
      }
    } catch {
      toast.error('Network error loading organization setup.');
    } finally {
      setLoading(false);
    }
  }, [hydrateForms, toast]);

  useEffect(() => {
    fetchSetupState();
  }, [fetchSetupState]);

  const licensedAppOptions = useMemo(() => {
    const allowed = state?.tenant_apps || [];
    if (!allowed.length) return APP_OPTIONS.filter((a) => a.id === 'crm');
    return APP_OPTIONS.filter((a) => allowed.includes(a.id));
  }, [state]);

  const postAction = async (payload, successMsg = null) => {
    setBusy(true);
    try {
      const res = await fetch(`${apiBaseUrl}/org-setup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || 'Operation failed.');
        return data;
      }
      if (data.state) hydrateForms(data.state);
      window.dispatchEvent(new Event('crm:org-setup-updated'));
      if (successMsg || data.message) toast.success(successMsg || data.message);
      return data;
    } catch {
      toast.error('Network error processing request.');
      return { success: false };
    } finally {
      setBusy(false);
    }
  };

  // Step 1 Handlers
  const handleSaveOrgAndMail = async (e, advance = false) => {
    if (e) e.preventDefault();
    const res1 = await postAction({ action: 'save_company', ...companyForm });
    if (!res1?.success) return;

    if (smtpForm.host.trim() && (smtpForm.username.trim() || smtpForm.from_email.trim())) {
      const res2 = await postAction({ action: 'save_smtp', ...smtpForm }, 'Organization profile & mail server saved.');
      if (!res2?.success) return;
    } else {
      toast.success('Organization profile saved.');
    }
    if (advance) setStepIdx(1);
  };

  const handleTestSmtpConnection = async () => {
    if (!smtpForm.host.trim()) return toast.warning('Enter SMTP host first.');
    setSmtpTestBusy(true);
    try {
      const res = await fetch(`${apiBaseUrl}/org-setup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'test_smtp', ...smtpForm }),
      });
      const data = await res.json();
      if (data.success) toast.success(data.message || 'SMTP connection verified!');
      else toast.error(data.error || 'Connection test failed.');
    } catch {
      toast.error('SMTP connection test failed.');
    } finally {
      setSmtpTestBusy(false);
    }
  };

  const handleSendTestMail = async () => {
    if (!testEmailTo.trim()) return toast.warning('Enter a recipient email address.');
    const saveRes = await postAction({ action: 'save_smtp', ...smtpForm });
    if (!saveRes?.success) return;
    setSmtpTestBusy(true);
    try {
      const res = await fetch(`${apiBaseUrl}/org-setup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'send_test_smtp', to_email: testEmailTo.trim() }),
      });
      const data = await res.json();
      if (data.success) toast.success(data.message || 'Test email sent!');
      else toast.error(data.error || 'Failed to send test email.');
    } catch {
      toast.error('Failed to send test email.');
    } finally {
      setSmtpTestBusy(false);
    }
  };

  // Step 2 Handlers
  const handleAddDepartment = async (e) => {
    e.preventDefault();
    if (!deptForm.name.trim()) return toast.warning('Department name is required.');
    const res = await postAction({ action: 'save_department', ...deptForm });
    if (res?.success) setDeptForm({ name: '', description: '' });
  };

  const handleSeedDepartments = async () => {
    if (!selectedStarters.length) return toast.warning('Select at least one department template.');
    await postAction({ action: 'seed_default_departments', names: selectedStarters });
  };

  // Step 3 Handlers
  const handleDetectLocation = () => {
    if (!navigator.geolocation) {
      toast.error('Geolocation is not supported by your browser.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setOfficeForm((prev) => ({
          ...prev,
          latitude: pos.coords.latitude.toFixed(6),
          longitude: pos.coords.longitude.toFixed(6),
        }));
        setLocating(false);
        toast.success('Current GPS coordinates detected.');
      },
      () => {
        setLocating(false);
        toast.error('Unable to retrieve GPS coordinates. Check browser location permissions.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSaveOffice = async (e) => {
    e.preventDefault();
    if (!officeForm.name.trim()) return toast.warning('Office name is required.');
    const res = await postAction({ action: 'save_office', ...officeForm });
    if (res?.success) {
      setOfficeForm((prev) => ({
        ...prev,
        name: '',
        code: '',
        address: '',
        city: '',
        state: '',
        is_default: false,
      }));
    }
  };

  // Step 4 Handlers
  const handleSaveShift = async (e) => {
    e.preventDefault();
    if (!shiftForm.name.trim()) return toast.warning('Shift name is required.');
    await postAction({
      action: 'save_shift',
      ...shiftForm,
      weekly_offs: (shiftForm.weekly_offs || ['Sun']).join(','),
    });
  };

  const applyShiftPreset = (preset) => {
    setShiftForm((prev) => ({ ...prev, ...preset }));
  };

  // Step 5 Single User
  const handleCreateSingleUser = async (e) => {
    e.preventDefault();
    if (!singleUser.first_name.trim() || !singleUser.last_name.trim() || !singleUser.email.trim()) {
      return toast.warning('First name, last name, and email are required.');
    }
    const res = await postAction({ action: 'create_user', ...singleUser });
    if (res?.success) {
      setLastCreatedCreds({
        name: `${singleUser.first_name} ${singleUser.last_name}`,
        email: singleUser.email,
        password: res.generated_password,
      });
      setSingleUser((prev) => ({
        ...prev,
        first_name: '',
        last_name: '',
        email: '',
        phone: '',
        password: '',
      }));
    }
  };

  // Step 5 Bulk Users
  const handleDownloadTemplate = () => {
    const licensed = state?.tenant_apps?.length ? state.tenant_apps : ['crm'];
    const sampleOffice = state?.offices?.[0]?.name || '';
    const columns = ['first_name', 'last_name', 'email', 'phone', 'role', 'department', 'designation', 'office_name', 'apps', 'password'];
    const rows = [
      ['Aarav', 'Sharma', 'aarav@company.com', '+919876543210', licensed.includes('crm') ? 'Sales Associate' : 'Employee', state?.departments?.[0]?.name || 'Sales & Business Dev', 'Executive', sampleOffice, licensed.join(','), 'Welcome@123'],
      ['Priya', 'Verma', 'priya@company.com', '+919811223344', 'Manager', state?.departments?.[1]?.name || 'Operations', 'Operations Manager', sampleOffice, licensed.join(','), ''],
    ];
    const ws = XLSX.utils.aoa_to_sheet([columns, ...rows]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Team_Import');
    XLSX.writeFile(wb, 'organization_team_template.xlsx');
    toast.success('Template downloaded.');
  };

  const handleBulkFileChange = async (fileObj) => {
    if (!fileObj) return;
    setBulkFile(fileObj);
    setBulkValidation(null);
    try {
      const buf = await fileObj.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rawJson = XLSX.utils.sheet_to_json(sheet, { defval: '' });
      if (!rawJson.length) {
        toast.warning('Uploaded sheet has no data rows.');
        return;
      }
      const normalized = rawJson.map((r) => {
        const out = {};
        Object.entries(r).forEach(([k, v]) => {
          out[normalizeHeaderKey(k)] = v;
        });
        return out;
      });
      setBulkRows(normalized);
      const valRes = await postAction({
        action: 'bulk_users_validate',
        rows: normalized,
        options: bulkDefaults,
      });
      if (valRes?.success && valRes.data) {
        setBulkValidation(valRes.data);
      }
    } catch {
      toast.error('Failed to read Excel/CSV file.');
    }
  };

  const handleCommitBulkUsers = async () => {
    if (!bulkRows.length) return;
    const res = await postAction({
      action: 'bulk_users_commit',
      rows: bulkRows,
      options: bulkDefaults,
    });
    if (res?.success) {
      setBulkFile(null);
      setBulkRows([]);
      setBulkValidation(null);
    }
  };

  const handleFinishWizard = () => {
    const apps = state?.tenant_apps || user?.apps || [];
    if (apps.includes('crm')) navigate('/feature/leads');
    else if (apps.includes('hrms')) navigate('/feature/hrms');
    else navigate('/select-app');
  };

  if (loading && !state) {
    return (
      <div className="flex items-center justify-center min-h-[60vh] gap-3 text-slate-500">
        <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
        <span className="text-sm font-medium">{t('Loading organization setup...')}</span>
      </div>
    );
  }

  const completion = state?.completion || {};
  const stepDoneMap = [
    Boolean(completion.company_done && completion.smtp_done),
    Boolean(completion.departments_done),
    Boolean(completion.offices_done),
    Boolean(completion.shifts_done),
    Boolean(completion.team_done),
  ];

  return (
    <div className="w-full space-y-6 pb-16">
      {/* Executive Setup Hero Header */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-6 shadow-xs flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2.5 flex-wrap">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-[11px] font-bold uppercase tracking-wider">
              <Sparkles className="h-3.5 w-3.5" /> Workspace Onboarding
            </span>
            <Badge variant="outline" className="text-xs font-semibold text-slate-700 border-slate-200">
              {state?.company?.name || user?.tenant_name || 'Organization'}
            </Badge>
            <div className="flex items-center gap-1">
              {(state?.tenant_apps || []).map((appId) => (
                <Badge key={appId} className="bg-slate-900 text-white text-[10px] uppercase tracking-wider px-2 py-0.5">
                  {appId}
                </Badge>
              ))}
            </div>
          </div>
          <h1 className="font-headline text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
            {t('Organization Setup Wizard')}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 max-w-2xl">
            {t('Configure your outgoing mail server, departments, office GPS geofences, work shifts, and onboard your team individually or via Excel.')}
          </p>
        </div>

        {/* Readiness Progress Gauge */}
        <div className="bg-slate-50 border border-slate-200/80 rounded-xl px-5 py-3.5 min-w-[250px] space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
            <span>{t('Setup Readiness')}</span>
            <span className="text-blue-700 font-bold">{completion.percent ?? 0}% ({completion.completed_steps ?? 0}/5)</span>
          </div>
          <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
            <div
              className="h-full bg-blue-600 rounded-full transition-all duration-500"
              style={{ width: `${Math.min(100, Math.max(4, completion.percent ?? 0))}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-500">
            <span>{state?.users?.length || 0} active member(s)</span>
            <button
              type="button"
              onClick={handleFinishWizard}
              className="font-semibold text-slate-900 hover:text-blue-600 inline-flex items-center gap-1"
            >
              Go to Workspace <ArrowRight className="h-3 w-3" />
            </button>
          </div>
        </div>
      </div>

      {/* Horizontal Stepper */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {STEPS.map((st, idx) => {
          const Icon = st.icon;
          const isCurrent = idx === stepIdx;
          const isDone = stepDoneMap[idx];
          return (
            <button
              key={st.id}
              type="button"
              onClick={() => setStepIdx(idx)}
              className={cn(
                'text-left p-3.5 rounded-xl border transition-all flex items-center gap-3',
                isCurrent
                  ? 'bg-[#0A0F1C] text-white border-[#0A0F1C] shadow-md'
                  : isDone
                  ? 'bg-emerald-50/60 border-emerald-200 text-slate-900 hover:bg-emerald-50'
                  : 'bg-white border-slate-200/80 text-slate-700 hover:border-slate-300'
              )}
            >
              <div
                className={cn(
                  'h-9 w-9 rounded-lg flex items-center justify-center shrink-0',
                  isCurrent
                    ? 'bg-blue-600 text-white'
                    : isDone
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-100 text-slate-500'
                )}
              >
                {isDone && !isCurrent ? <Check className="h-4 w-4" /> : <Icon className="h-4 w-4" />}
              </div>
              <div className="min-w-0">
                <div className={cn('text-[10px] font-bold uppercase tracking-wider', isCurrent ? 'text-blue-300' : 'text-slate-400')}>
                  Step {idx + 1}
                </div>
                <div className="text-xs font-bold truncate">{st.title}</div>
                <div className={cn('text-[10px] truncate', isCurrent ? 'text-slate-300' : 'text-slate-500')}>
                  {st.subtitle}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* STEP 1: ORG IDENTITY & SMTP MAIL */}
      {stepIdx === 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Card className="lg:col-span-5 border-slate-200/80 bg-white shadow-xs">
            <CardHeader className="border-b border-slate-100 pb-4">
              <CardTitle className="text-base font-bold flex items-center gap-2">
                <Building2 className="h-4 w-4 text-blue-600" />
                Organization Identity
              </CardTitle>
              <CardDescription className="text-xs">
                Workspace legal name, portal branding title, and base currency.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-5 space-y-4">
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">Organization Name *</label>
                <Input
                  value={companyForm.name}
                  onChange={(e) => setCompanyForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="e.g. Sunshine Recycling Pvt Ltd"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">Portal Header Title</label>
                <Input
                  value={companyForm.software_name}
                  onChange={(e) => setCompanyForm((p) => ({ ...p, software_name: e.target.value }))}
                  placeholder="Optional custom header title"
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">Currency</label>
                  <Select
                    value={companyForm.currency_name}
                    onChange={(e) => {
                      const match = CURRENCIES.find((c) => c.name === e.target.value);
                      setCompanyForm((p) => ({
                        ...p,
                        currency_name: e.target.value,
                        currency_symbol: match ? match.symbol : p.currency_symbol,
                      }));
                    }}
                  >
                    {CURRENCIES.map((c) => (
                      <option key={c.name} value={c.name}>{c.name} ({c.symbol})</option>
                    ))}
                  </Select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">Symbol</label>
                  <Input
                    value={companyForm.currency_symbol}
                    onChange={(e) => setCompanyForm((p) => ({ ...p, currency_symbol: e.target.value }))}
                    placeholder="₹"
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="lg:col-span-7 border-slate-200/80 bg-white shadow-xs">
            <CardHeader className="border-b border-slate-100 pb-4 flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base font-bold flex items-center gap-2">
                  <Mail className="h-4 w-4 text-blue-600" />
                  Organization Mail Server (SMTP)
                </CardTitle>
                <CardDescription className="text-xs">
                  Used for user welcome credentials, lead outreach, OTP verification, and notifications.
                </CardDescription>
              </div>
              {state?.smtp?.configured && (
                <Badge className="bg-emerald-50 text-emerald-700 border border-emerald-200">Configured</Badge>
              )}
            </CardHeader>
            <CardContent className="pt-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label className="text-xs font-semibold text-slate-700 block mb-1">SMTP Host *</label>
                  <Input
                    value={smtpForm.host}
                    onChange={(e) => setSmtpForm((p) => ({ ...p, host: e.target.value }))}
                    placeholder="smtp.gmail.com / smtp.hostinger.com"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">Port & Security</label>
                  <div className="flex gap-2">
                    <Input
                      type="number"
                      value={smtpForm.port}
                      onChange={(e) => setSmtpForm((p) => ({ ...p, port: e.target.value }))}
                      className="w-20"
                    />
                    <Select
                      value={smtpForm.encryption}
                      onChange={(e) => setSmtpForm((p) => ({ ...p, encryption: e.target.value }))}
                    >
                      <option value="tls">TLS</option>
                      <option value="ssl">SSL</option>
                      <option value="none">None</option>
                    </Select>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">SMTP Username *</label>
                  <Input
                    value={smtpForm.username}
                    onChange={(e) => setSmtpForm((p) => ({ ...p, username: e.target.value }))}
                    placeholder="noreply@company.com"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">SMTP / App Password</label>
                  <Input
                    type="password"
                    value={smtpForm.password}
                    onChange={(e) => setSmtpForm((p) => ({ ...p, password: e.target.value }))}
                    placeholder="Enter SMTP password"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">Sender Display Name</label>
                  <Input
                    value={smtpForm.from_name}
                    onChange={(e) => setSmtpForm((p) => ({ ...p, from_name: e.target.value }))}
                    placeholder="Sunshine Recycling Team"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">From Email Address *</label>
                  <Input
                    type="email"
                    value={smtpForm.from_email}
                    onChange={(e) => setSmtpForm((p) => ({ ...p, from_email: e.target.value }))}
                    placeholder="hello@company.com"
                  />
                </div>
              </div>

              {/* Verify & Test Email Bar */}
              <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
                <div className="flex items-center gap-2 flex-1">
                  <Input
                    type="email"
                    value={testEmailTo}
                    onChange={(e) => setTestEmailTo(e.target.value)}
                    placeholder="Send test email to..."
                    className="max-w-xs"
                  />
                  <Button type="button" variant="outline" size="sm" disabled={smtpTestBusy} onClick={handleSendTestMail}>
                    <Send className="h-3.5 w-3.5 mr-1.5" /> Send Test
                  </Button>
                </div>
                <Button type="button" variant="outline" size="sm" disabled={smtpTestBusy} onClick={handleTestSmtpConnection}>
                  <ShieldCheck className="h-3.5 w-3.5 mr-1.5" /> Verify SMTP
                </Button>
              </div>
            </CardContent>
          </Card>

          <div className="lg:col-span-12 flex items-center justify-between pt-2">
            <span className="text-xs text-slate-500">You can always update SMTP settings later in System Settings.</span>
            <div className="flex items-center gap-3">
              <Button type="button" variant="outline" disabled={busy} onClick={(e) => handleSaveOrgAndMail(e, false)}>
                Save Only
              </Button>
              <Button type="button" className="bg-[#0A0F1C] hover:bg-slate-800 text-white" disabled={busy} onClick={(e) => handleSaveOrgAndMail(e, true)}>
                Save & Continue <ChevronRight className="h-4 w-4 ml-1" />
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* STEP 2: DEPARTMENTS */}
      {stepIdx === 1 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Card className="lg:col-span-5 border-slate-200/80 bg-white shadow-xs">
            <CardHeader className="border-b border-slate-100 pb-4">
              <CardTitle className="text-base font-bold flex items-center gap-2">
                <Layers className="h-4 w-4 text-blue-600" />
                Add Department
              </CardTitle>
              <CardDescription className="text-xs">
                Organize employees and sales teams into functional units.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-5 space-y-5">
              <form onSubmit={handleAddDepartment} className="space-y-4">
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">Department Name *</label>
                  <Input
                    value={deptForm.name}
                    onChange={(e) => setDeptForm((p) => ({ ...p, name: e.target.value }))}
                    placeholder="e.g. Sales & Marketing"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">Description</label>
                  <Input
                    value={deptForm.description}
                    onChange={(e) => setDeptForm((p) => ({ ...p, description: e.target.value }))}
                    placeholder="Optional team scope"
                  />
                </div>
                <Button type="submit" disabled={busy} className="w-full bg-[#0A0F1C] text-white">
                  <Plus className="h-4 w-4 mr-1.5" /> Add Department
                </Button>
              </form>

              <div className="pt-4 border-t border-slate-100 space-y-3">
                <div className="text-xs font-bold text-slate-700 uppercase tracking-wider">Quick Starter Templates</div>
                <div className="flex flex-wrap gap-2">
                  {STARTER_DEPARTMENTS.map((name) => {
                    const checked = selectedStarters.includes(name);
                    return (
                      <button
                        key={name}
                        type="button"
                        onClick={() =>
                          setSelectedStarters((prev) =>
                            checked ? prev.filter((x) => x !== name) : [...prev, name]
                          )
                        }
                        className={cn(
                          'px-2.5 py-1.5 rounded-lg text-xs font-medium border transition',
                          checked
                            ? 'bg-blue-50 text-blue-700 border-blue-300'
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                        )}
                      >
                        {checked ? '✓ ' : '+ '}{name}
                      </button>
                    );
                  })}
                </div>
                <Button type="button" variant="outline" size="sm" disabled={busy} onClick={handleSeedDepartments} className="w-full">
                  <Sparkles className="h-3.5 w-3.5 mr-1.5" /> Add Selected Starter Departments
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card className="lg:col-span-7 border-slate-200/80 bg-white shadow-xs">
            <CardHeader className="border-b border-slate-100 pb-4 flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base font-bold">Configured Departments ({state?.departments?.length || 0})</CardTitle>
                <CardDescription className="text-xs">Available across employee directory and user onboarding.</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="pt-4">
              {!state?.departments?.length ? (
                <div className="py-12 text-center text-slate-400 text-sm">
                  No departments created yet. Use Quick Starter Templates or add one on the left.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {state.departments.map((d) => (
                    <div key={d.id} className="py-3 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-sm font-semibold text-slate-900">{d.name}</div>
                        <div className="text-xs text-slate-500">{d.description || 'Active organizational unit'}</div>
                      </div>
                      <div className="flex items-center gap-3">
                        <Badge variant="outline" className="text-xs">{d.employee_count || 0} staff</Badge>
                        <button
                          type="button"
                          onClick={() => postAction({ action: 'delete_department', id: d.id })}
                          className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50"
                          title="Remove department"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <div className="lg:col-span-12 flex items-center justify-between pt-2">
            <Button type="button" variant="outline" onClick={() => setStepIdx(0)}>
              <ChevronLeft className="h-4 w-4 mr-1" /> Previous
            </Button>
            <Button type="button" className="bg-[#0A0F1C] text-white" onClick={() => setStepIdx(2)}>
              Next: Office Locations <ChevronRight className="h-4 w-4 ml-1" />
            </Button>
          </div>
        </div>
      )}

      {/* STEP 3: OFFICES & GPS GEOFENCE */}
      {stepIdx === 2 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Card className="lg:col-span-5 border-slate-200/80 bg-white shadow-xs">
            <CardHeader className="border-b border-slate-100 pb-4">
              <CardTitle className="text-base font-bold flex items-center gap-2">
                <MapPin className="h-4 w-4 text-blue-600" />
                Add Office / Branch Location
              </CardTitle>
              <CardDescription className="text-xs">
                Required for live field map origin, geofence radius, and attendance check-in boundaries.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-5">
              <form onSubmit={handleSaveOffice} className="space-y-4">
                <div className="grid grid-cols-3 gap-3">
                  <div className="col-span-2">
                    <label className="text-xs font-semibold text-slate-700 block mb-1">Office Name *</label>
                    <Input
                      value={officeForm.name}
                      onChange={(e) => setOfficeForm((p) => ({ ...p, name: e.target.value }))}
                      placeholder="e.g. Head Office - Raipur"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-700 block mb-1">Code</label>
                    <Input
                      value={officeForm.code}
                      onChange={(e) => setOfficeForm((p) => ({ ...p, code: e.target.value }))}
                      placeholder="HQ"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">Street Address</label>
                  <Input
                    value={officeForm.address}
                    onChange={(e) => setOfficeForm((p) => ({ ...p, address: e.target.value }))}
                    placeholder="Plot / Building / Road"
                  />
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-slate-700 block mb-1">City</label>
                    <Input value={officeForm.city} onChange={(e) => setOfficeForm((p) => ({ ...p, city: e.target.value }))} placeholder="Raipur" />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-700 block mb-1">State</label>
                    <Input value={officeForm.state} onChange={(e) => setOfficeForm((p) => ({ ...p, state: e.target.value }))} placeholder="CG" />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-700 block mb-1">Radius (m)</label>
                    <Input type="number" value={officeForm.radius_meters} onChange={(e) => setOfficeForm((p) => ({ ...p, radius_meters: e.target.value }))} />
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-700">GPS Coordinates</span>
                    <button
                      type="button"
                      onClick={handleDetectLocation}
                      disabled={locating}
                      className="text-xs font-semibold text-blue-600 hover:text-blue-700 inline-flex items-center gap-1"
                    >
                      <Navigation className="h-3.5 w-3.5" />
                      {locating ? 'Detecting...' : 'Use Current GPS'}
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] text-slate-500">Latitude *</label>
                      <Input value={officeForm.latitude} onChange={(e) => setOfficeForm((p) => ({ ...p, latitude: e.target.value }))} />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-500">Longitude *</label>
                      <Input value={officeForm.longitude} onChange={(e) => setOfficeForm((p) => ({ ...p, longitude: e.target.value }))} />
                    </div>
                  </div>
                </div>

                <div className="space-y-2 text-xs text-slate-700">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={officeForm.is_default}
                      onChange={(e) => setOfficeForm((p) => ({ ...p, is_default: e.target.checked }))}
                    />
                    Set as default primary office
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={officeForm.assign_unassigned}
                      onChange={(e) => setOfficeForm((p) => ({ ...p, assign_unassigned: e.target.checked }))}
                    />
                    Assign existing staff without an office to this branch
                  </label>
                </div>

                <Button type="submit" disabled={busy} className="w-full bg-[#0A0F1C] text-white">
                  <Plus className="h-4 w-4 mr-1.5" /> Save Office Location
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card className="lg:col-span-7 border-slate-200/80 bg-white shadow-xs">
            <CardHeader className="border-b border-slate-100 pb-4">
              <CardTitle className="text-base font-bold">Configured Offices ({state?.offices?.length || 0})</CardTitle>
              <CardDescription className="text-xs">Branches active for team check-in and directory assignments.</CardDescription>
            </CardHeader>
            <CardContent className="pt-4">
              {!state?.offices?.length ? (
                <div className="py-12 text-center text-slate-400 text-sm">
                  No office branches configured yet. Add your primary headquarters on the left.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {state.offices.map((o) => (
                    <div key={o.id} className="p-4 rounded-xl border border-slate-200 bg-slate-50/40 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-slate-900">{o.name}</span>
                            {Number(o.is_default) === 1 && (
                              <Badge className="bg-blue-50 text-blue-700 border border-blue-200 text-[10px]">Default</Badge>
                            )}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {[o.city, o.state, o.country].filter(Boolean).join(', ') || o.address || 'Active location'}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => postAction({ action: 'delete_office', id: o.id })}
                          className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500 pt-2 border-t border-slate-200/70">
                        <span className="font-mono">{Number(o.latitude).toFixed(4)}, {Number(o.longitude).toFixed(4)}</span>
                        <span>Radius: {o.radius_meters || 150}m · {o.employee_count || 0} staff</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <div className="lg:col-span-12 flex items-center justify-between pt-2">
            <Button type="button" variant="outline" onClick={() => setStepIdx(1)}>
              <ChevronLeft className="h-4 w-4 mr-1" /> Previous
            </Button>
            <Button type="button" className="bg-[#0A0F1C] text-white" onClick={() => setStepIdx(3)}>
              Next: Work Shifts <ChevronRight className="h-4 w-4 ml-1" />
            </Button>
          </div>
        </div>
      )}

      {/* STEP 4: WORK SHIFTS */}
      {stepIdx === 3 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {!state?.has_hrms && (
            <div className="lg:col-span-12 bg-blue-50/80 border border-blue-200 rounded-xl px-4 py-3 text-xs text-blue-900 flex items-center justify-between gap-4">
              <span>
                <strong>Note:</strong> Your organization does not currently have the HRMS module enabled. Configuring shifts is optional now and ensures accurate working-hour alerts if you enable HRMS later.
              </span>
              <Button type="button" size="sm" variant="outline" onClick={() => setStepIdx(4)} className="shrink-0 bg-white">
                Skip to Team Setup <ChevronRight className="h-3.5 w-3.5 ml-1" />
              </Button>
            </div>
          )}

          <Card className="lg:col-span-5 border-slate-200/80 bg-white shadow-xs">
            <CardHeader className="border-b border-slate-100 pb-4">
              <CardTitle className="text-base font-bold flex items-center gap-2">
                <Clock className="h-4 w-4 text-blue-600" />
                Define Work Shift
              </CardTitle>
              <CardDescription className="text-xs">
                Configure start/end timings, grace period, and weekly off days.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-5 space-y-4">
              <div className="flex flex-wrap gap-2">
                {[
                  { name: 'General Shift', code: 'GEN', start_time: '09:30', end_time: '18:30', is_night_shift: false },
                  { name: 'Morning Shift', code: 'MRN', start_time: '08:00', end_time: '17:00', is_night_shift: false },
                  { name: 'Evening Shift', code: 'EVE', start_time: '14:00', end_time: '23:00', is_night_shift: false },
                ].map((preset) => (
                  <button
                    key={preset.code}
                    type="button"
                    onClick={() => applyShiftPreset(preset)}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-medium text-slate-700"
                  >
                    {preset.name} ({preset.start_time}–{preset.end_time})
                  </button>
                ))}
              </div>

              <form onSubmit={handleSaveShift} className="space-y-4">
                <div className="grid grid-cols-3 gap-3">
                  <div className="col-span-2">
                    <label className="text-xs font-semibold text-slate-700 block mb-1">Shift Name *</label>
                    <Input value={shiftForm.name} onChange={(e) => setShiftForm((p) => ({ ...p, name: e.target.value }))} />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-700 block mb-1">Code</label>
                    <Input value={shiftForm.code} onChange={(e) => setShiftForm((p) => ({ ...p, code: e.target.value }))} />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-slate-700 block mb-1">Start Time</label>
                    <Input type="time" value={shiftForm.start_time} onChange={(e) => setShiftForm((p) => ({ ...p, start_time: e.target.value }))} />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-700 block mb-1">End Time</label>
                    <Input type="time" value={shiftForm.end_time} onChange={(e) => setShiftForm((p) => ({ ...p, end_time: e.target.value }))} />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-700 block mb-1">Grace (min)</label>
                    <Input type="number" value={shiftForm.grace_minutes} onChange={(e) => setShiftForm((p) => ({ ...p, grace_minutes: e.target.value }))} />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1.5">Weekly Off Days</label>
                  <div className="flex flex-wrap gap-1.5">
                    {WEEKDAYS.map((day) => {
                      const active = shiftForm.weekly_offs.includes(day);
                      return (
                        <button
                          key={day}
                          type="button"
                          onClick={() =>
                            setShiftForm((p) => ({
                              ...p,
                              weekly_offs: active
                                ? p.weekly_offs.filter((d) => d !== day)
                                : [...p.weekly_offs, day],
                            }))
                          }
                          className={cn(
                            'px-2.5 py-1 rounded-md text-xs font-semibold border',
                            active
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                          )}
                        >
                          {day}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <Button type="submit" disabled={busy} className="w-full bg-[#0A0F1C] text-white">
                  <Plus className="h-4 w-4 mr-1.5" /> Add Shift
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card className="lg:col-span-7 border-slate-200/80 bg-white shadow-xs">
            <CardHeader className="border-b border-slate-100 pb-4">
              <CardTitle className="text-base font-bold">Active Work Shifts ({state?.shifts?.length || 0})</CardTitle>
              <CardDescription className="text-xs">Used by attendance, overtime rules, and daily work-update windows.</CardDescription>
            </CardHeader>
            <CardContent className="pt-4">
              {!state?.shifts?.length ? (
                <div className="py-12 text-center text-slate-400 text-sm">
                  No shifts configured yet. Add a default shift on the left or continue to Team onboarding.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {state.shifts.map((sh) => (
                    <div key={sh.id} className="py-3.5 flex items-center justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-slate-900">{sh.name}</span>
                          {sh.code && <Badge variant="outline" className="text-[10px] font-mono">{sh.code}</Badge>}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {String(sh.start_time).slice(0, 5)} – {String(sh.end_time).slice(0, 5)} · Grace {sh.grace_minutes}m · Weekly Off: {sh.weekly_offs || 'Sun'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => postAction({ action: 'delete_shift', id: sh.id })}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <div className="lg:col-span-12 flex items-center justify-between pt-2">
            <Button type="button" variant="outline" onClick={() => setStepIdx(2)}>
              <ChevronLeft className="h-4 w-4 mr-1" /> Previous
            </Button>
            <Button type="button" className="bg-[#0A0F1C] text-white" onClick={() => setStepIdx(4)}>
              Next: Add Team & Users <ChevronRight className="h-4 w-4 ml-1" />
            </Button>
          </div>
        </div>
      )}

      {/* STEP 5: TEAM & USERS (SINGLE + BULK) */}
      {stepIdx === 4 && (
        <div className="space-y-6">
          <Card className="border-slate-200/80 bg-white shadow-xs">
            <CardHeader className="border-b border-slate-100 pb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <CardTitle className="text-base font-bold flex items-center gap-2">
                  <Users className="h-4 w-4 text-blue-600" />
                  Onboard Team Members (Single or Bulk Excel/CSV)
                </CardTitle>
                <CardDescription className="text-xs">
                  Accounts are strictly scoped to your licensed modules: {(state?.tenant_apps || []).map((a) => a.toUpperCase()).join(', ')}.
                  {state?.trial_state?.subscription_status === 'trialing' && state?.trial_state?.trial_user_limit && (
                    <span className="ml-2 font-semibold text-amber-700">
                      Trial Seats: {state.trial_state.active_users_count} / {state.trial_state.trial_user_limit}
                    </span>
                  )}
                </CardDescription>
              </div>
              <div className="inline-flex rounded-xl bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setTeamTab('single')}
                  className={cn(
                    'px-3.5 py-1.5 rounded-lg text-xs font-bold transition',
                    teamTab === 'single' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  )}
                >
                  Single User
                </button>
                <button
                  type="button"
                  onClick={() => setTeamTab('bulk')}
                  className={cn(
                    'px-3.5 py-1.5 rounded-lg text-xs font-bold transition inline-flex items-center gap-1.5',
                    teamTab === 'bulk' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  )}
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" /> Bulk Import (Excel / CSV)
                </button>
              </div>
            </CardHeader>

            <CardContent className="pt-5">
              {teamTab === 'single' ? (
                <form onSubmit={handleCreateSingleUser} className="space-y-4">
                  {lastCreatedCreds && (
                    <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-emerald-900">
                      <div className="flex items-center gap-2">
                        <KeyRound className="h-4 w-4 text-emerald-600 shrink-0" />
                        <span>
                          Created <strong>{lastCreatedCreds.name}</strong> ({lastCreatedCreds.email}) · Temporary Password:{' '}
                          <code className="px-1.5 py-0.5 bg-white rounded border border-emerald-200 font-mono font-bold">
                            {lastCreatedCreds.password}
                          </code>
                        </span>
                      </div>
                      <button type="button" onClick={() => setLastCreatedCreds(null)} className="text-emerald-700 font-semibold">
                        Dismiss
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">First Name *</label>
                      <Input value={singleUser.first_name} onChange={(e) => setSingleUser((p) => ({ ...p, first_name: e.target.value }))} placeholder="Aarav" />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">Last Name *</label>
                      <Input value={singleUser.last_name} onChange={(e) => setSingleUser((p) => ({ ...p, last_name: e.target.value }))} placeholder="Sharma" />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">Email Address *</label>
                      <Input type="email" value={singleUser.email} onChange={(e) => setSingleUser((p) => ({ ...p, email: e.target.value }))} placeholder="aarav@company.com" />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">Phone / Contact</label>
                      <Input value={singleUser.phone} onChange={(e) => setSingleUser((p) => ({ ...p, phone: e.target.value }))} placeholder="+91 9876543210" />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">Role</label>
                      <Select value={singleUser.role} onChange={(e) => setSingleUser((p) => ({ ...p, role: e.target.value }))}>
                        {ERP_ROLE_OPTIONS.map((r) => (
                          <option key={r.value} value={r.value}>{r.label}</option>
                        ))}
                      </Select>
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">Department</label>
                      <Select value={singleUser.department_id} onChange={(e) => setSingleUser((p) => ({ ...p, department_id: e.target.value }))}>
                        <option value="">-- Select Department --</option>
                        {(state?.departments || []).map((d) => (
                          <option key={d.id} value={d.id}>{d.name}</option>
                        ))}
                      </Select>
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">Office Location</label>
                      <Select value={singleUser.office_id} onChange={(e) => setSingleUser((p) => ({ ...p, office_id: e.target.value }))}>
                        <option value="">-- Default / None --</option>
                        {(state?.offices || []).map((o) => (
                          <option key={o.id} value={o.id}>{o.name}</option>
                        ))}
                      </Select>
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">Password (optional)</label>
                      <Input
                        type="text"
                        value={singleUser.password}
                        onChange={(e) => setSingleUser((p) => ({ ...p, password: e.target.value }))}
                        placeholder="Leave blank to auto-generate"
                      />
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2 border-t border-slate-100">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-slate-700 mr-1">App Access:</span>
                      {licensedAppOptions.map((app) => {
                        const selected = singleUser.assigned_apps.includes(app.id);
                        return (
                          <button
                            key={app.id}
                            type="button"
                            onClick={() =>
                              setSingleUser((p) => {
                                const next = selected
                                  ? p.assigned_apps.filter((x) => x !== app.id)
                                  : [...p.assigned_apps, app.id];
                                return { ...p, assigned_apps: next.length ? next : p.assigned_apps };
                              })
                            }
                            className={cn(
                              'px-3 py-1 rounded-lg text-xs font-semibold border transition',
                              selected
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                            )}
                          >
                            {selected ? '✓ ' : ''}{app.label}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-4">
                      <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={singleUser.send_welcome_email}
                          onChange={(e) => setSingleUser((p) => ({ ...p, send_welcome_email: e.target.checked }))}
                        />
                        Send welcome credentials email
                      </label>
                      <Button type="submit" disabled={busy} className="bg-[#0A0F1C] text-white">
                        <Plus className="h-4 w-4 mr-1.5" /> Add Team Member
                      </Button>
                    </div>
                  </div>
                </form>
              ) : (
                <div className="space-y-5">
                  {/* Bulk Toolbar & Options */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end p-4 rounded-xl bg-slate-50 border border-slate-200/80">
                    <div className="lg:col-span-3">
                      <label className="text-xs font-semibold text-slate-700 block mb-1">Default Role (if blank)</label>
                      <Select
                        value={bulkDefaults.default_role}
                        onChange={(e) => setBulkDefaults((p) => ({ ...p, default_role: e.target.value }))}
                      >
                        {ERP_ROLE_OPTIONS.map((r) => (
                          <option key={r.value} value={r.value}>{r.label}</option>
                        ))}
                      </Select>
                    </div>
                    <div className="lg:col-span-3">
                      <label className="text-xs font-semibold text-slate-700 block mb-1">Default Office (if blank)</label>
                      <Select
                        value={bulkDefaults.default_office_id}
                        onChange={(e) => setBulkDefaults((p) => ({ ...p, default_office_id: e.target.value }))}
                      >
                        <option value="">-- Primary / None --</option>
                        {(state?.offices || []).map((o) => (
                          <option key={o.id} value={o.id}>{o.name}</option>
                        ))}
                      </Select>
                    </div>
                    <div className="lg:col-span-3 space-y-2">
                      <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={bulkDefaults.send_welcome_emails}
                          onChange={(e) => setBulkDefaults((p) => ({ ...p, send_welcome_emails: e.target.checked }))}
                        />
                        Email login credentials to imported users
                      </label>
                      <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={bulkDefaults.strict_atomic}
                          onChange={(e) => setBulkDefaults((p) => ({ ...p, strict_atomic: e.target.checked }))}
                        />
                        Strict atomic validation (all-or-nothing)
                      </label>
                    </div>
                    <div className="lg:col-span-3 flex justify-end">
                      <Button type="button" variant="outline" onClick={handleDownloadTemplate} className="w-full sm:w-auto bg-white">
                        <Download className="h-4 w-4 mr-1.5" /> Download .xlsx Template
                      </Button>
                    </div>
                  </div>

                  {/* Upload Box */}
                  <label className="block border-2 border-dashed border-slate-300 hover:border-blue-500 rounded-2xl p-8 text-center cursor-pointer bg-slate-50/40 transition">
                    <input
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleBulkFileChange(f);
                        e.target.value = '';
                      }}
                    />
                    <Upload className="h-8 w-8 text-blue-600 mx-auto mb-2" />
                    <div className="text-sm font-bold text-slate-900">
                      {bulkFile ? bulkFile.name : 'Click to upload Excel (.xlsx) or CSV team sheet'}
                    </div>
                    <div className="text-xs text-slate-500 mt-1">
                      Columns: first_name, last_name, email, phone, role, department, designation, office_name, apps, password
                    </div>
                  </label>

                  {/* Validation Preview */}
                  {bulkValidation && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                        <div className="flex items-center gap-4 text-xs font-semibold">
                          <span>Total Rows: {bulkValidation.total_rows}</span>
                          <span className="text-emerald-700 inline-flex items-center gap-1">
                            <CheckCircle2 className="h-4 w-4" /> Valid: {bulkValidation.valid_rows}
                          </span>
                          <span className="text-red-600 inline-flex items-center gap-1">
                            <XCircle className="h-4 w-4" /> Errors: {bulkValidation.error_rows}
                          </span>
                        </div>
                        <Button
                          type="button"
                          disabled={busy || bulkValidation.valid_rows === 0 || (bulkDefaults.strict_atomic && bulkValidation.error_rows > 0)}
                          onClick={handleCommitBulkUsers}
                          className="bg-[#0A0F1C] text-white"
                        >
                          Import {bulkValidation.valid_rows} Valid Member(s)
                        </Button>
                      </div>

                      <div className="max-h-64 overflow-auto border border-slate-200 rounded-xl">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
                            <tr>
                              <th className="py-2 px-3">#</th>
                              <th className="py-2 px-3">User Summary</th>
                              <th className="py-2 px-3">Status</th>
                              <th className="py-2 px-3">Validation Details</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {bulkValidation.rows.map((r) => (
                              <tr key={r.row_num} className={r.valid ? '' : 'bg-red-50/50'}>
                                <td className="py-2 px-3 font-mono text-slate-500">{r.row_num}</td>
                                <td className="py-2 px-3 font-medium text-slate-900">{r.summary}</td>
                                <td className="py-2 px-3">
                                  {r.valid ? (
                                    <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]">Ready</Badge>
                                  ) : (
                                    <Badge className="bg-red-50 text-red-700 border-red-200 text-[10px]">Error</Badge>
                                  )}
                                </td>
                                <td className="py-2 px-3 text-red-600">
                                  {r.valid ? 'OK' : (r.errors || []).join(' | ')}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Current Team Summary Table */}
          <Card className="border-slate-200/80 bg-white shadow-xs">
            <CardHeader className="border-b border-slate-100 pb-3 flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-sm font-bold">Active Workspace Team ({state?.users?.length || 0})</CardTitle>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={fetchSetupState}>
                <RefreshCw className="h-3.5 w-3.5 mr-1" /> Refresh
              </Button>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase tracking-wider text-[10px]">
                  <tr>
                    <th className="py-2.5 px-4">Member</th>
                    <th className="py-2.5 px-4">Role</th>
                    <th className="py-2.5 px-4">Licensed Apps</th>
                    <th className="py-2.5 px-4">Department</th>
                    <th className="py-2.5 px-4">Office</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(state?.users || []).map((u) => (
                    <tr key={u.id}>
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-slate-900">{u.first_name} {u.last_name}</div>
                        <div className="text-[11px] text-slate-500">{u.email}</div>
                      </td>
                      <td className="py-2.5 px-4">
                        <Badge variant="outline" className="text-[11px]">{u.role}</Badge>
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="flex flex-wrap gap-1">
                          {(u.assigned_apps || []).map((a) => (
                            <span key={a} className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold text-[10px] uppercase">
                              {a}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">{u.department_name || '—'}</td>
                      <td className="py-2.5 px-4 text-slate-600">{u.office_name || 'Unassigned'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>

          <div className="flex items-center justify-between pt-2">
            <Button type="button" variant="outline" onClick={() => setStepIdx(3)}>
              <ChevronLeft className="h-4 w-4 mr-1" /> Previous
            </Button>
            <Button type="button" className="bg-blue-600 hover:bg-blue-700 text-white" onClick={handleFinishWizard}>
              Finish & Enter Workspace <ArrowRight className="h-4 w-4 ml-1.5" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default OrgSetupWizard;
