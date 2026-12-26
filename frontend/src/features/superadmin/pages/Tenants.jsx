import React, { useState, useEffect } from 'react';
import { 
  Plus, 
  X, 
  Search, 
  Building, 
  ShieldAlert, 
  ShieldCheck, 
  Mail, 
  Phone, 
  Calendar, 
  User, 
  UserCheck, 
  Settings, 
  Save, 
  Send, 
  Ban, 
  MoreVertical, 
  Trash2, 
  Loader2,
  CheckCircle2,
  Globe,
  DollarSign,
  Layers,
  Check,
  AlertCircle,
  Clock,
  Sliders
} from 'lucide-react';
import { basePath, apiBaseUrl, crmFetch } from '../../../utils/env.js';
import { GlobalTrialControlsModal, TenantTrialEditorModal } from './TrialControlModal';
import { useToast, useConfirm } from '../../../components/NotificationContext';
import { cn } from '../../../utils/cn';
import { SparklineSvg, RadialRing } from '../components/ExecutiveCharts';
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  Button,
  Input,
  Select,
  Badge,
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  Alert,
  AlertDescription
} from '../../../components/ui';
import { useI18n } from '../../../i18n/I18nContext';

const currenciesList = [
  { name: 'Indian Rupee', symbol: '₹' },
  { name: 'US Dollar', symbol: '$' },
  { name: 'Euro', symbol: '€' },
  { name: 'British Pound', symbol: '£' },
  { name: 'Australian Dollar', symbol: 'A$' },
  { name: 'Canadian Dollar', symbol: 'C$' },
  { name: 'Japanese Yen', symbol: '¥' },
  { name: 'Singapore Dollar', symbol: 'S$' }
];

const availableAppsList = [
  { id: 'crm', name: 'Lead & Sales Intelligence (CRM)', desc: 'Pipeline management, activity tracking, and deal conversion.' },
  { id: 'hrms', name: 'Human Resource Management (HRMS)', desc: 'Employee records, attendance, leaves, and payroll management.' },
  { id: 'accounting', name: 'Double-Entry Financial Ledger', desc: 'Invoicing, bookkeeping accounts, and tax reporting.' },
  { id: 'inventory', name: 'Smart Inventory & Warehouse', desc: 'Stock levels, barcode cataloging, and purchase orders.' },
  { id: 'servicedesk', name: 'Service Desk & Ticketing', desc: 'Internal ticketing, SLA tracking, and resolution analytics.' }
];

const validateEmail = (email) => {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email.trim());
};

const validatePhone = (phone) => {
  if (!phone) return true;
  const trimmed = phone.trim();
  const phoneRegex = /^\+?[0-9\s\-()]{7,15}$/;
  if (phoneRegex.test(trimmed)) {
    const digitCount = trimmed.replace(/\D/g, '').length;
    return digitCount >= 7 && digitCount <= 15;
  }
  return false;
};

const Tenants = () => {
  const { t: _t } = useI18n();
  const toast = useToast();
  const confirm = useConfirm();
  const [tenants, setTenants] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [appPlans, setAppPlans] = useState([]);

  // Config modal state
  const [selectedTenant, setSelectedTenant] = useState(null);
  const [configTab, setConfigTab] = useState('Organization'); // 'Organization' | 'SMTP' | 'Apps'
  const [isConfigModalOpen, setIsConfigModalOpen] = useState(false);
  const [tenantForm, setTenantForm] = useState({
    name: '',
    currency_name: 'Indian Rupee',
    currency_symbol: '₹',
    apps: []
  });
  const [tenantSmtp, setTenantSmtp] = useState({
    host: '',
    port: 465,
    encryption: 'ssl',
    username: '',
    password: '',
    from_name: '',
    from_email: ''
  });
  const [smtpSaving, setSmtpSaving] = useState(false);
  const [smtpTesting, setSmtpTesting] = useState(false);
  const [smtpSendingTest, setSmtpSendingTest] = useState(false);
  const [testEmail, setTestEmail] = useState('');
  const [showTestModal, setShowTestModal] = useState(false);

  // Per-Tenant Security & 2FA Policy State
  const [tenantSecurity, setTenantSecurity] = useState({
    enforce_2fa: false,
    single_session_only: true,
    new_device_alert: true,
    strict_device_lock: true,
    max_failed_attempts: 5,
    lockout_duration_mins: 15
  });
  const [securityLoading, setSecurityLoading] = useState(false);
  const [securitySaving, setSecuritySaving] = useState(false);

  // Tenant + Admin Creation Form (2-step separated workflow: Step 1 Create Tenant -> Step 2 Assign Apps)
  const [createStep, setCreateStep] = useState(1);
  const [createdTenant, setCreatedTenant] = useState(null);
  const [creatingTenant, setCreatingTenant] = useState(false);
  const [assigningApps, setAssigningApps] = useState(false);
  const [form, setForm] = useState({
    tenant_name: '',
    first_name: '',
    last_name: '',
    email: '',
    password: '',
    contact: '',
    gender: 'Male',
    address: '',
    apps: []
  });

  const [formErrors, setFormErrors] = useState({});
  const [openActionMenu, setOpenActionMenu] = useState(null);
  const [trialFilter, setTrialFilter] = useState('all');
  const [showGlobalTrialModal, setShowGlobalTrialModal] = useState(false);
  const [trialEditTenant, setTrialEditTenant] = useState(null);

  // Close action menus when clicking outside
  useEffect(() => {
    const handleClickOutside = () => setOpenActionMenu(null);
    window.addEventListener('click', handleClickOutside);
    return () => window.removeEventListener('click', handleClickOutside);
  }, []);

  const fetchTenants = () => {
    setLoading(true);
    fetch(`${apiBaseUrl}/tenants`)
      .then(res => res.json())
      .then(data => {
        if (data.success && data.data) {
          setTenants(data.data);
        }
      })
      .catch(err => {
        console.warn('API error fetching tenants:', err);
      })
      .finally(() => {
        setLoading(false);
      });

    fetch(`${apiBaseUrl}/subscriptions/plans`)
      .then(res => res.json())
      .then(data => {
        if (data.success && data.data) {
          setAppPlans(data.data);
        }
      })
      .catch(err => console.warn('API error fetching plans:', err));
  };

  const handleToggleSuspend = async (tenant) => {
    const isSuspended = tenant.is_deleted === 1 || tenant.is_deleted === '1';
    const nextDeleted = isSuspended ? 0 : 1;
    const actionText = nextDeleted === 1 ? 'suspend' : 'activate';
    
    const isConfirmed = await confirm(
      `Are you sure you want to ${actionText} organization '${tenant.name}' and all associated user accounts?`,
      `Confirm ${nextDeleted === 1 ? 'Suspension' : 'Activation'}`
    );
    if (!isConfirmed) return;
    
    fetch(`${apiBaseUrl}/tenants`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-Tenant-ID': tenant.id.toString()
      },
      body: JSON.stringify({
        name: tenant.name,
        currency_name: tenant.currency_name,
        currency_symbol: tenant.currency_symbol,
        apps: tenant.apps,
        is_deleted: nextDeleted
      })
    })
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          toast.success(`Organization ${nextDeleted === 1 ? 'suspended' : 'activated'} successfully.`);
          fetchTenants();
        } else {
          toast.error(data.error || 'Failed to update tenant status.');
        }
      })
      .catch((err) => {
        console.error("Error toggling tenant status:", err);
        toast.error(_t("Network error while toggling organization status."));
      });
  };

  const handleDelete = async (tenant) => {
    const isConfirmed = await confirm(
      `CRITICAL WARNING: Are you sure you want to PERMANENTLY delete organization '${tenant.name}' and ALL associated data? This action cannot be undone.`,
      'Permanent Deletion'
    );
    if (!isConfirmed) return;
    
    fetch(`${apiBaseUrl}/tenants?id=${tenant.id}`, {
      method: 'DELETE',
    })
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          toast.success(_t("Organization deleted permanently."));
          fetchTenants();
        } else {
          toast.error(data.error || 'Failed to delete organization.');
        }
      })
      .catch((err) => {
        console.error("Error deleting tenant:", err);
        toast.error(_t("Network error while deleting organization."));
      });
  };

  const handleImpersonate = (tenant) => {
    if (!tenant.admin) return;

    const currentToken = localStorage.getItem('crm_token');
    if (!currentToken) return;

    fetch(`${apiBaseUrl}/tenants`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'impersonate',
        tenant_id: tenant.id
      })
    })
      .then(res => res.json())
      .then(data => {
        if (data.success && data.token) {
          localStorage.setItem('crm_superadmin_token', currentToken);
          localStorage.setItem('crm_token', data.token);
          window.location.href = basePath + '/';
        } else {
          toast.error(data.error || 'Failed to impersonate.');
        }
      })
      .catch(() => {
        toast.error(_t("Network error while impersonating."));
      });
  };

  const handleOpenConfig = (tenant, initialTab = 'Organization') => {
    setSelectedTenant(tenant);
    setTenantForm({
      name: tenant.name || '',
      currency_name: tenant.currency_name || 'Indian Rupee',
      currency_symbol: tenant.currency_symbol || '₹',
      apps: tenant.apps || []
    });
    setTenantSmtp({
      host: '',
      port: 465,
      encryption: 'ssl',
      username: '',
      password: '',
      from_name: '',
      from_email: ''
    });
    setIsConfigModalOpen(true);
    setConfigTab(initialTab);

    fetch(`${apiBaseUrl}/smtp-config?tenant_id=${tenant.id}`)
      .then(res => res.json())
      .then(data => {
        if (data.success && data.data) {
          setTenantSmtp(data.data);
        }
      })
      .catch(err => console.warn('Error fetching SMTP settings:', err));

    setSecurityLoading(true);
    const token = localStorage.getItem('token');
    fetch(`${apiBaseUrl}/security-policies?tenant_id=${tenant.id}`, {
      headers: token ? { 'Authorization': `Bearer ${token}` } : {}
    })
      .then(res => res.json())
      .then(data => {
        if (data.success && data.data) {
          setTenantSecurity(data.data);
        }
      })
      .catch(err => console.warn('Error fetching tenant security policy:', err))
      .finally(() => setSecurityLoading(false));
  };

  const handleSaveTenantSecurity = async (e) => {
    e.preventDefault();
    if (!selectedTenant) return;
    setSecuritySaving(true);
    const token = localStorage.getItem('token');
    try {
      const res = await fetch(`${apiBaseUrl}/security-policies?tenant_id=${selectedTenant.id}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ ...tenantSecurity, tenant_id: selectedTenant.id })
      });
      const data = await res.json();
      if (data.success) {
        toast.success(`Security & 2FA settings saved for ${selectedTenant.name}.`);
        if (data.data) setTenantSecurity(data.data);
      } else {
        toast.error(data.error || 'Failed to save tenant security policy.');
      }
    } catch (err) {
      toast.error(_t("Network error saving tenant security policy."));
    } finally {
      setSecuritySaving(false);
    }
  };

  const handleCurrencyChange = (e) => {
    const selectedName = e.target.value;
    const found = currenciesList.find(c => c.name === selectedName);
    setTenantForm(prev => ({
      ...prev,
      currency_name: selectedName,
      currency_symbol: found ? found.symbol : '₹'
    }));
  };

  const handleSaveOrganization = (e) => {
    e.preventDefault();
    if (!tenantForm.name.trim()) {
      toast.warning(_t("Organization name is required."));
      return;
    }

    fetch(`${apiBaseUrl}/tenants`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-Tenant-ID': selectedTenant.id.toString()
      },
      body: JSON.stringify({
        name: tenantForm.name.trim(),
        currency_name: tenantForm.currency_name,
        currency_symbol: tenantForm.currency_symbol,
        apps: tenantForm.apps
      })
    })
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          toast.success(_t("Organization settings updated successfully."));
          fetchTenants();
          setIsConfigModalOpen(false);
        } else {
          toast.error(data.error || 'Failed to update organization settings.');
        }
      })
      .catch(() => toast.error(_t("Network error.")));
  };

  const handleSmtpChange = (e) => {
    const { name, value } = e.target;
    setTenantSmtp(prev => ({ ...prev, [name]: value }));
  };

  const handleSaveSmtp = (e) => {
    e.preventDefault();
    if (!tenantSmtp.host || !tenantSmtp.username || !tenantSmtp.password || !tenantSmtp.from_name || !tenantSmtp.from_email) {
      toast.warning(_t("Please fill in all SMTP fields."));
      return;
    }

    setSmtpSaving(true);
    fetch(`${apiBaseUrl}/smtp-config`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Tenant-ID': selectedTenant.id.toString()
      },
      body: JSON.stringify({
        action: 'save',
        ...tenantSmtp
      })
    })
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          toast.success(_t("SMTP configurations saved successfully."));
          setIsConfigModalOpen(false);
        } else {
          toast.error(data.error || 'Failed to save SMTP settings.');
        }
      })
      .catch(() => toast.error(_t("Network error.")))
      .finally(() => setSmtpSaving(false));
  };

  const handleTestConnection = () => {
    if (!tenantSmtp.host || !tenantSmtp.username || !tenantSmtp.password) {
      toast.warning(_t("Please fill host, username, and password first."));
      return;
    }
    setSmtpTesting(true);
    fetch(`${apiBaseUrl}/smtp-config`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Tenant-ID': selectedTenant.id.toString()
      },
      body: JSON.stringify({
        action: 'test_connection',
        ...tenantSmtp
      })
    })
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          toast.success(data.message || 'SMTP Connection successful!');
        } else {
          toast.error(data.error || 'SMTP Connection failed.');
        }
      })
      .catch(() => toast.error(_t("Network error.")))
      .finally(() => setSmtpTesting(false));
  };

  const handleSendTestEmail = (e) => {
    e.preventDefault();
    if (!testEmail.trim()) {
      toast.warning(_t("Recipient email is required."));
      return;
    }
    setSmtpSendingTest(true);
    fetch(`${apiBaseUrl}/smtp-config`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Tenant-ID': selectedTenant.id.toString()
      },
      body: JSON.stringify({
        action: 'send_test',
        to_email: testEmail.trim()
      })
    })
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          toast.success(data.message || 'Test email sent successfully!');
          setShowTestModal(false);
          setTestEmail('');
        } else {
          toast.error(data.error || 'Failed to send test email.');
        }
      })
      .catch(() => toast.error(_t("Network error.")))
      .finally(() => setSmtpSendingTest(false));
  };

  useEffect(() => {
    fetchTenants();
  }, []);

  const handleOpenModal = () => {
    setCreateStep(1);
    setCreatedTenant(null);
    setForm({
      tenant_name: '',
      first_name: '',
      last_name: '',
      email: '',
      password: '',
      contact: '',
      gender: 'Male',
      address: '',
      apps: []
    });
    setFormErrors({});
    setIsModalOpen(true);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const errors = {};

    if (!form.tenant_name || !form.tenant_name.trim()) {
      errors.tenant_name = 'Tenant Organization Name is required.';
    }
    if (!form.first_name || !form.first_name.trim()) {
      errors.first_name = 'Admin first name is required.';
    }
    if (!form.last_name || !form.last_name.trim()) {
      errors.last_name = 'Admin last name is required.';
    }
    if (!form.email || !form.email.trim()) {
      errors.email = 'Admin email is required.';
    } else if (!validateEmail(form.email)) {
      errors.email = 'Please enter a valid email address.';
    }
    if (!form.password || !form.password.trim()) {
      errors.password = 'Initial password is required.';
    } else if (form.password.length < 6) {
      errors.password = 'Password must be at least 6 characters.';
    }
    if (form.contact && !validatePhone(form.contact)) {
      errors.contact = 'Please enter a valid contact number (7-15 digits).';
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      return;
    }
    setFormErrors({});
    setCreatingTenant(true);

    const createPayload = {
      tenant_name: form.tenant_name.trim(),
      first_name: form.first_name.trim(),
      last_name: form.last_name.trim(),
      email: form.email.trim(),
      password: form.password,
      contact: form.contact,
      gender: form.gender,
      address: form.address,
      apps: []
    };

    fetch(`${apiBaseUrl}/tenants`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(createPayload)
    })
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          toast.success(_t("Tenant created! Now assign licensed applications in Step 2."));
          setCreatedTenant({
            id: data.tenant_id,
            name: form.tenant_name.trim(),
          });
          setForm(prev => ({ ...prev, apps: [] }));
          setCreateStep(2);
          fetchTenants();
        } else {
          toast.error('Error: ' + data.error);
          if (data.error && data.error.toLowerCase().includes('email')) {
            setFormErrors({ email: data.error });
          }
        }
      })
      .catch((err) => {
        console.warn('API error creating tenant:', err);
        toast.error(_t("Failed to connect to the backend server to create tenant."));
      })
      .finally(() => setCreatingTenant(false));
  };

  const handleAssignAppsAfterCreate = (e) => {
    e.preventDefault();
    if (!createdTenant?.id) return;
    setAssigningApps(true);

    fetch(`${apiBaseUrl}/tenants`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-Tenant-ID': String(createdTenant.id)
      },
      body: JSON.stringify({
        name: createdTenant.name,
        currency_name: 'Indian Rupee',
        currency_symbol: '₹',
        apps: form.apps
      })
    })
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          toast.success(_t("Apps assigned to organization and primary admin!"));
          fetchTenants();
          setIsModalOpen(false);
        } else {
          toast.error(data.error || _t("Failed to assign apps to tenant."));
        }
      })
      .catch(() => {
        toast.error(_t("Network error while assigning apps."));
      })
      .finally(() => setAssigningApps(false));
  };

  const filteredTenants = tenants.filter(t => {
    const sub = String(t.subscription_status || 'active').toLowerCase();
    const isOnboard = Number(t.trial_onboard) === 1;
    if (trialFilter === 'trialing' && sub !== 'trialing') return false;
    if (trialFilter === 'onboarded' && !isOnboard) return false;
    if (trialFilter === 'expired' && sub !== 'expired') return false;
    if (trialFilter === 'active' && sub !== 'active') return false;
    if (trialFilter === 'self_serve' && t.signup_source !== 'self_serve') return false;

    const term = searchTerm.toLowerCase();
    const nameMatch = (t.name || '').toLowerCase().includes(term);
    const idMatch = (t.id || '').toString() === term;
    
    let adminMatch = false;
    if (t.admin) {
      const fullName = `${t.admin.first_name || ''} ${t.admin.last_name || ''}`.toLowerCase();
      const email = (t.admin.email || '').toLowerCase();
      adminMatch = fullName.includes(term) || email.includes(term);
    }

    return nameMatch || idMatch || adminMatch;
  });

  const getInitials = (admin) => {
    if (!admin) return '??';
    const first = admin.first_name ? admin.first_name.charAt(0) : '';
    const last = admin.last_name ? admin.last_name.charAt(0) : '';
    return (first + last).toUpperCase() || 'AD';
  };

  if (loading && tenants.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-neutral-400 gap-2">
        <Loader2 className="h-6 w-6 animate-spin text-neutral-500" />
        <span className="text-xs font-medium">{_t("Loading organization directory...")}</span>
      </div>
    );
  }

  const activeTenantsCount = tenants.filter(t => !(t.is_deleted === 1 || t.is_deleted === '1')).length;
  const suspendedTenantsCount = tenants.filter(t => t.is_deleted === 1 || t.is_deleted === '1').length;
  const trialingTenantsCount = tenants.filter(t => String(t.subscription_status || '').toLowerCase() === 'trialing').length;
  const onboardedTenantsCount = tenants.filter(t => Number(t.trial_onboard) === 1).length;
  const paidActiveCount = tenants.filter(t => String(t.subscription_status || 'active').toLowerCase() === 'active' && !(t.is_deleted === 1 || t.is_deleted === '1')).length;
  const onboardPct = tenants.length > 0 ? Math.round((onboardedTenantsCount / tenants.length) * 100) : 0;

  return (
    <div className="space-y-6 pb-10">
      {/* Executive Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="font-headline text-2xl sm:text-[26px] font-extrabold tracking-tight text-slate-900">
              {_t("Tenants & Trial Command")}
            </h1>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-blue-50 border border-blue-200/80 text-blue-700 text-[11px] font-bold tabular-nums">
              <span className="w-1.5 h-1.5 rounded-full bg-blue-600" />
              {tenants.length} {_t("Organizations")}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            {_t("Manage SaaS tenant lifecycles, 14-day free trial timelines, onboarding milestones, SMTP mailers, and 2FA policies.")}
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <Button
            variant="outline"
            onClick={() => setShowGlobalTrialModal(true)}
            className="h-9 px-3.5 text-xs font-semibold rounded-xl border-slate-200 bg-white hover:bg-slate-50 text-slate-800 shadow-xs flex items-center gap-1.5 cursor-pointer"
          >
            <Sliders className="h-3.5 w-3.5 text-blue-600" />
            <span>{_t("Global Trial & Bundle Rules")}</span>
          </Button>
          <Button
            onClick={handleOpenModal}
            className="h-9 px-4 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-xl shadow-sm flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>{_t("Provision Tenant")}</span>
          </Button>
        </div>
      </div>

      {/* Executive KPI Strip with Sparklines & Radial Gauge */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200/80 shadow-xs rounded-2xl p-5 flex items-center justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <div className="h-8 w-8 rounded-xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center">
                <Building className="h-4 w-4" />
              </div>
              <span className="font-headline text-[11px] font-bold uppercase tracking-wider text-slate-500">
                {_t("Total Tenants")}
              </span>
            </div>
            <div className="font-headline text-3xl font-extrabold text-slate-900 tabular-nums leading-none pt-1">
              {tenants.length}
            </div>
            <div className="text-[11px] font-medium text-emerald-600">
              {activeTenantsCount} {_t("active")} · {suspendedTenantsCount} {_t("paused")}
            </div>
          </div>
          <SparklineSvg points={[8, 12, 11, 15, 19, 22, Math.max(tenants.length, 4)]} color="#2563EB" />
        </div>

        <div className="bg-white border border-slate-200/80 shadow-xs rounded-2xl p-5 flex items-center justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <div className="h-8 w-8 rounded-xl bg-amber-50 text-amber-600 border border-amber-100 flex items-center justify-center">
                <Clock className="h-4 w-4" />
              </div>
              <span className="font-headline text-[11px] font-bold uppercase tracking-wider text-slate-500">
                {_t("Active 14d Trials")}
              </span>
            </div>
            <div className="font-headline text-3xl font-extrabold text-slate-900 tabular-nums leading-none pt-1">
              {trialingTenantsCount}
            </div>
            <div className="text-[11px] font-medium text-amber-600">
              {_t("Self-serve SaaS sandbox")}
            </div>
          </div>
          <RadialRing
            percent={tenants.length > 0 ? Math.round((trialingTenantsCount / Math.max(tenants.length, 1)) * 100) : 0}
            color="#D97706"
          />
        </div>

        <div className="bg-white border border-slate-200/80 shadow-xs rounded-2xl p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="h-8 w-8 rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-100 flex items-center justify-center">
                <CheckCircle2 className="h-4 w-4" />
              </div>
              <span className="font-headline text-[11px] font-bold uppercase tracking-wider text-slate-500">
                {_t("Onboarded")}
              </span>
            </div>
            <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[10.5px] font-bold tabular-nums">
              {onboardPct}%
            </span>
          </div>
          <div>
            <div className="flex items-baseline justify-between mb-1.5">
              <span className="font-headline text-2xl font-extrabold text-slate-900 tabular-nums">
                {onboardedTenantsCount} / {tenants.length}
              </span>
              <span className="text-[11px] text-slate-500 font-mono">trial_onboard</span>
            </div>
            <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
              <div className="h-full rounded-full bg-indigo-600 transition-all" style={{ width: `${onboardPct}%` }} />
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200/80 shadow-xs rounded-2xl p-5 flex items-center justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <div className="h-8 w-8 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-100 flex items-center justify-center">
                <ShieldCheck className="h-4 w-4" />
              </div>
              <span className="font-headline text-[11px] font-bold uppercase tracking-wider text-slate-500">
                {_t("Paid Active")}
              </span>
            </div>
            <div className="font-headline text-3xl font-extrabold text-slate-900 tabular-nums leading-none pt-1">
              {paidActiveCount}
            </div>
            <div className="text-[11px] font-medium text-emerald-600">
              {_t("Verified production orgs")}
            </div>
          </div>
          <SparklineSvg points={[4, 7, 9, 10, 14, 17, Math.max(paidActiveCount, 3)]} color="#059669" />
        </div>
      </div>

      {/* Directory Table Card */}
      <Card className="bg-white border border-slate-200/80 shadow-xs rounded-2xl overflow-hidden">
        {/* Table Top Toolbar */}
        <div className="p-4 sm:px-5 border-b border-slate-200/80 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 bg-slate-50/70">
          <div>
            <h2 className="font-headline text-sm font-bold text-slate-900">{_t("Tenant & Trial Lifecycle Roster")}</h2>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {_t("Showing")} {filteredTenants.length} {_t("of")} {tenants.length} {_t("registered organizations")}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex flex-wrap p-1 rounded-xl bg-slate-100 border border-slate-200/80 gap-0.5">
              {[
                { id: 'all', label: 'All' },
                { id: 'trialing', label: 'Trialing' },
                { id: 'onboarded', label: 'Onboarded' },
                { id: 'expired', label: 'Expired' },
                { id: 'active', label: 'Paid Active' },
                { id: 'self_serve', label: 'Self-Serve' },
              ].map(f => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setTrialFilter(f.id)}
                  className={cn(
                    "px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer",
                    trialFilter === f.id
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  {_t(f.label)}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-neutral-400" />
              <Input
                type="text"
                placeholder={_t("Search tenant name, admin, or email...")}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-9 h-9 bg-white text-xs border-neutral-200"
              />
            </div>
          </div>
        </div>

        {/* Shadcn Table */}
        <Table className="whitespace-nowrap">
          <TableHeader>
            <TableRow className="whitespace-nowrap bg-neutral-50/70 hover:bg-neutral-50/70">
              <TableHead className="w-12 text-center whitespace-nowrap">#</TableHead>
              <TableHead className="w-16 whitespace-nowrap">{_t("ID")}</TableHead>
              <TableHead className="whitespace-nowrap min-w-[200px]">{_t("Organization")}</TableHead>
              <TableHead className="whitespace-nowrap min-w-[180px]">{_t("Primary Administrator")}</TableHead>
              <TableHead className="whitespace-nowrap">{_t("Email Address")}</TableHead>
              <TableHead className="whitespace-nowrap">{_t("Phone Number")}</TableHead>
              <TableHead className="whitespace-nowrap">{_t("Allocated Apps")}</TableHead>
              <TableHead className="whitespace-nowrap">{_t("Trial Dates")}</TableHead>
              <TableHead className="whitespace-nowrap text-center">{_t("Onboarded")}</TableHead>
              <TableHead className="whitespace-nowrap">{_t("Currency")}</TableHead>
              <TableHead className="whitespace-nowrap">{_t("Registered")}</TableHead>
              <TableHead className="whitespace-nowrap text-center">{_t("Status")}</TableHead>
              <TableHead className="whitespace-nowrap text-right pr-6">{_t("Actions")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredTenants.length > 0 ? (
              filteredTenants.map((tenant, idx) => {
                const isSuspended = tenant.is_deleted === 1 || tenant.is_deleted === '1';
                const tenantInitials = tenant.name
                  ? tenant.name.split(' ').filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase()
                  : 'OR';
                const isMenuOpen = openActionMenu === tenant.id;

                return (
                  <TableRow 
                    key={tenant.id}
                    className={cn(
                      "whitespace-nowrap hover:bg-neutral-50/80 transition-colors",
                      isSuspended && "opacity-60 bg-neutral-50/40"
                    )}
                  >
                    {/* # Serial Number */}
                    <TableCell className="font-mono text-xs text-neutral-400 text-center whitespace-nowrap w-12">
                      {idx + 1}
                    </TableCell>

                    {/* ID */}
                    <TableCell className="whitespace-nowrap font-mono text-xs text-neutral-500">
                      #{tenant.id}
                    </TableCell>

                    {/* Organization Name & Avatar */}
                    <TableCell className="whitespace-nowrap">
                      <div className="flex items-center gap-2.5">
                        <div className={cn(
                          "h-8 w-8 rounded-lg flex items-center justify-center font-bold text-xs border flex-shrink-0 shadow-2xs",
                          isSuspended 
                            ? "bg-rose-50 text-rose-700 border-rose-200" 
                            : "bg-neutral-100 text-neutral-800 border-neutral-200"
                        )}>
                          {tenantInitials}
                        </div>
                        <span className="font-semibold text-neutral-900 text-sm">
                          {tenant.name}
                        </span>
                      </div>
                    </TableCell>

                    {/* Primary Administrator */}
                    <TableCell className="whitespace-nowrap">
                      {tenant.admin ? (
                        <div className="flex items-center gap-2">
                          <div className="h-6 w-6 rounded-full bg-neutral-900 text-neutral-50 text-[10px] font-bold flex items-center justify-center flex-shrink-0">
                            {getInitials(tenant.admin)}
                          </div>
                          <span className="text-xs font-medium text-neutral-800">
                            {tenant.admin.first_name} {tenant.admin.last_name}
                          </span>
                        </div>
                      ) : (
                        <span className="text-xs text-rose-600 font-medium flex items-center gap-1">
                          <ShieldAlert className="h-3.5 w-3.5" /> {_t("No Admin")}
                        </span>
                      )}
                    </TableCell>

                    {/* Email */}
                    <TableCell className="whitespace-nowrap text-xs text-neutral-600">
                      {tenant.admin?.email ? (
                        <div className="flex items-center gap-1.5">
                          <Mail className="h-3.5 w-3.5 text-neutral-400 flex-shrink-0" />
                          <span>{tenant.admin.email}</span>
                        </div>
                      ) : (
                        <span className="text-neutral-400 italic">—</span>
                      )}
                    </TableCell>

                    {/* Phone */}
                    <TableCell className="whitespace-nowrap text-xs text-neutral-600">
                      {tenant.admin?.contact ? (
                        <div className="flex items-center gap-1.5">
                          <Phone className="h-3.5 w-3.5 text-neutral-400 flex-shrink-0" />
                          <span>{tenant.admin.contact}</span>
                        </div>
                      ) : (
                        <span className="text-neutral-400 italic">—</span>
                      )}
                    </TableCell>

                    {/* Allocated Applications */}
                    <TableCell className="whitespace-nowrap">
                      <div className="flex items-center gap-1 flex-nowrap whitespace-nowrap">
                        {tenant.apps && tenant.apps.length > 0 ? (
                          tenant.apps.map(appObj => {
                            const appId = typeof appObj === 'string' ? appObj : appObj.app_id;
                            let label = appId ? String(appId).toUpperCase() : 'UNKNOWN';
                            let variantClass = "bg-neutral-100 text-neutral-700 border-neutral-200";
                            if (appId === 'crm') variantClass = "bg-cyan-50 text-cyan-700 border-cyan-200";
                            if (appId === 'hrms') variantClass = "bg-blue-50 text-blue-700 border-blue-200";
                            if (appId === 'accounting') variantClass = "bg-purple-50 text-purple-700 border-purple-200";
                            if (appId === 'inventory') variantClass = "bg-amber-50 text-amber-700 border-amber-200";
                            if (appId === 'servicedesk') variantClass = "bg-indigo-50 text-indigo-700 border-indigo-200";

                            return (
                              <span 
                                key={appId}
                                className={cn("text-[10px] font-bold px-1.5 py-0.5 rounded border tracking-wide uppercase", variantClass)}
                              >
                                {label}
                              </span>
                            );
                          })
                        ) : (
                          <span className="text-xs text-neutral-400 italic">{_t("None")}</span>
                        )}
                      </div>
                    </TableCell>

                    {/* Trial Start & End Dates */}
                    <TableCell className="whitespace-nowrap text-xs">
                      {tenant.trial_start_date || tenant.trial_end_date ? (
                        <div className="space-y-0.5">
                          <div className="text-[11px] text-neutral-700 font-mono">
                            {tenant.trial_start_date ? String(tenant.trial_start_date).slice(0, 10) : '—'} → {tenant.trial_end_date ? String(tenant.trial_end_date).slice(0, 10) : '—'}
                          </div>
                          <div className="flex items-center gap-1">
                            <Badge
                              variant={tenant.subscription_status === 'expired' ? 'destructive' : tenant.subscription_status === 'trialing' ? 'warning' : 'success'}
                              className="text-[9.5px] px-1.5 py-0"
                            >
                              {(tenant.subscription_status || 'active').toUpperCase()}
                            </Badge>
                            {tenant.signup_source === 'self_serve' && (
                              <span className="text-[9.5px] px-1.5 py-0 rounded bg-blue-50 text-blue-700 border border-blue-200 font-semibold">
                                Self-Serve
                              </span>
                            )}
                          </div>
                        </div>
                      ) : (
                        <Badge variant="outline" className="text-[10px]">
                          {String(tenant.plan_tier || 'Paid / Custom').toUpperCase()}
                        </Badge>
                      )}
                    </TableCell>

                    {/* trial_onboard Status */}
                    <TableCell className="whitespace-nowrap text-center">
                      {Number(tenant.trial_onboard) === 1 ? (
                        <Badge variant="success" className="text-[10px] px-2 py-0.5">Onboarded</Badge>
                      ) : (
                        <Badge variant="outline" className="text-[10px] px-2 py-0.5 text-neutral-500">Pending</Badge>
                      )}
                    </TableCell>

                    {/* Currency */}
                    <TableCell className="whitespace-nowrap text-xs text-neutral-600">
                      <span className="font-medium text-neutral-800 mr-1">{tenant.currency_symbol || '₹'}</span>
                      <span className="text-neutral-500">{tenant.currency_name || 'INR'}</span>
                    </TableCell>

                    {/* Registered Date */}
                    <TableCell className="whitespace-nowrap text-xs text-neutral-500">
                      <div className="flex items-center gap-1.5">
                        <Calendar className="h-3.5 w-3.5 text-neutral-400" />
                        <span>{tenant.created_at ? new Date(tenant.created_at).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}</span>
                      </div>
                    </TableCell>

                    {/* Status */}
                    <TableCell className="whitespace-nowrap text-center">
                      {isSuspended ? (
                        <Badge variant="destructive" className="text-[10.5px] font-semibold py-0.5 px-2">
                          {_t("Suspended")}
                        </Badge>
                      ) : (
                        <Badge variant="success" className="text-[10.5px] font-semibold py-0.5 px-2">
                          {_t("Active")}
                        </Badge>
                      )}
                    </TableCell>

                    {/* Actions Menu */}
                    <TableCell className="whitespace-nowrap text-right pr-6 relative">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={(e) => {
                            e.stopPropagation();
                            setTrialEditTenant(tenant);
                          }}
                          className="h-8 w-8 text-neutral-500 hover:text-amber-700 hover:bg-amber-50 cursor-pointer"
                          title={_t("Manage Trial Dates & Onboarding")}
                        >
                          <Clock className="h-4 w-4" />
                        </Button>

                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenConfig(tenant, 'Apps');
                          }}
                          className="h-8 w-8 text-neutral-500 hover:text-blue-700 hover:bg-blue-50 cursor-pointer"
                          title={_t("Assign Apps to Tenant")}
                        >
                          <Layers className="h-4 w-4" />
                        </Button>

                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenConfig(tenant, 'Organization');
                          }}
                          className="h-8 w-8 text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 cursor-pointer"
                          title={_t("Configure Organization & SMTP")}
                        >
                          <Settings className="h-4 w-4" />
                        </Button>

                        {tenant.admin && !isSuspended && (
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleImpersonate(tenant);
                            }}
                            className="h-8 w-8 text-neutral-500 hover:text-cyan-700 hover:bg-cyan-50 cursor-pointer"
                            title={_t("Impersonate Tenant Admin")}
                          >
                            <UserCheck className="h-4 w-4" />
                          </Button>
                        )}

                        <div className="relative">
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenActionMenu(isMenuOpen ? null : tenant.id);
                            }}
                            className={cn(
                              "h-8 w-8 text-neutral-500 hover:text-neutral-900 cursor-pointer",
                              isMenuOpen && "bg-neutral-100 text-neutral-900"
                            )}
                          >
                            <MoreVertical className="h-4 w-4" />
                          </Button>

                          {/* Dropdown Menu */}
                          {isMenuOpen && (
                            <div 
                              onClick={(e) => e.stopPropagation()}
                              className="absolute right-0 top-9 w-44 bg-white border border-neutral-200/90 rounded-xl shadow-lg p-1.5 z-40 animate-in fade-in zoom-in-95"
                            >
                              <button
                                onClick={() => {
                                  handleOpenConfig(tenant, 'Apps');
                                  setOpenActionMenu(null);
                                }}
                                className="w-full flex items-center gap-2 px-2.5 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer text-left"
                              >
                                <Layers className="h-3.5 w-3.5 text-blue-600" />
                                <span>{_t("Assign Apps")}</span>
                              </button>

                              <button
                                onClick={() => {
                                  handleOpenConfig(tenant, 'Organization');
                                  setOpenActionMenu(null);
                                }}
                                className="w-full flex items-center gap-2 px-2.5 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-100 rounded-lg transition-colors cursor-pointer text-left"
                              >
                                <Settings className="h-3.5 w-3.5 text-neutral-500" />
                                <span>{_t("Settings & SMTP")}</span>
                              </button>

                              <button
                                onClick={() => {
                                  handleToggleSuspend(tenant);
                                  setOpenActionMenu(null);
                                }}
                                className={cn(
                                  "w-full flex items-center gap-2 px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer text-left",
                                  isSuspended ? "text-emerald-700 hover:bg-emerald-50" : "text-rose-700 hover:bg-rose-50"
                                )}
                              >
                                {isSuspended ? <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" /> : <Ban className="h-3.5 w-3.5 text-rose-600" />}
                                <span>{isSuspended ? 'Activate Tenant' : 'Suspend Tenant'}</span>
                              </button>

                              {tenant.admin && !isSuspended && (
                                <button
                                  onClick={() => {
                                    handleImpersonate(tenant);
                                    setOpenActionMenu(null);
                                  }}
                                  className="w-full flex items-center gap-2 px-2.5 py-1.5 text-xs font-medium text-neutral-900 hover:bg-neutral-100 rounded-lg transition-colors cursor-pointer text-left"
                                >
                                  <UserCheck className="h-3.5 w-3.5 text-cyan-600" />
                                  <span>{_t("Impersonate Admin")}</span>
                                </button>
                              )}

                              {isSuspended && (
                                <button
                                  onClick={() => {
                                    handleDelete(tenant);
                                    setOpenActionMenu(null);
                                  }}
                                  className="w-full flex items-center gap-2 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer text-left mt-1 border-t border-neutral-100"
                                >
                                  <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                                  <span>{_t("Delete Permanently")}</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })
            ) : (
              <TableRow>
                <TableCell colSpan={11} className="h-28 text-center text-xs text-neutral-400 italic">
                  {_t("No organizations found matching search criteria.")}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Card>

      {/* CREATE TENANT & ASSIGN APPS (SEPARATED 2-STEP FLOW) */}
      <Dialog 
        open={isModalOpen} 
        onClose={() => setIsModalOpen(false)} 
        maxWidth="2xl"
      >
        <DialogHeader>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-lg bg-neutral-100 text-neutral-800">
                {createStep === 1 ? <Building className="h-5 w-5" /> : <Layers className="h-5 w-5 text-blue-600" />}
              </div>
              <div>
                <DialogTitle className="text-base font-bold text-neutral-900">
                  {createStep === 1 ? _t("Create Tenant Organization") : `${_t("Assign Apps to")} ${createdTenant?.name || ''}`}
                </DialogTitle>
                <DialogDescription className="text-xs text-neutral-500">
                  {createStep === 1
                    ? _t("Step 1 of 2: Register the organization and primary administrator account.")
                    : _t("Step 2 of 2: Grant application licenses for this workspace. Users will default to these granted apps.")}
                </DialogDescription>
              </div>
            </div>
            <div className="flex items-center gap-1.5 text-[11px] font-bold">
              <span className={cn("px-2.5 py-1 rounded-full border", createStep === 1 ? "bg-neutral-900 text-white border-neutral-900" : "bg-emerald-50 text-emerald-700 border-emerald-200")}>
                1. Create Tenant
              </span>
              <span className="text-neutral-400">→</span>
              <span className={cn("px-2.5 py-1 rounded-full border", createStep === 2 ? "bg-blue-600 text-white border-blue-600" : "bg-neutral-100 text-neutral-500 border-neutral-200")}>
                2. Assign Apps
              </span>
            </div>
          </div>
        </DialogHeader>

        {createStep === 1 ? (
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Section 1: Organization Details */}
          <div className="space-y-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-neutral-700 flex items-center gap-1.5">
              <span>{_t("Organization Profile")}</span>
            </h4>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-neutral-700">{_t("Organization Name *")}</label>
              <Input
                type="text"
                required
                placeholder={_t("e.g. Stark Industries")}
                value={form.tenant_name}
                onChange={(e) => {
                  setForm({ ...form, tenant_name: e.target.value });
                  if (formErrors.tenant_name) setFormErrors({ ...formErrors, tenant_name: null });
                }}
                className={cn("bg-white text-xs", formErrors.tenant_name && "border-rose-400")}
              />
              {formErrors.tenant_name && (
                <span className="text-[11px] text-rose-600 font-medium">{formErrors.tenant_name}</span>
              )}
            </div>
          </div>

          {/* Section 2: Primary Administrator Credentials */}
          <div className="space-y-2 pt-2 border-t border-neutral-100">
            <h4 className="text-xs font-bold uppercase tracking-wider text-neutral-700 flex items-center gap-1.5">
              <span>{_t("Primary Administrator Credentials")}</span>
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-neutral-700">{_t("Admin First Name *")}</label>
                <Input
                  type="text"
                  required
                  placeholder={_t("Tony")}
                  value={form.first_name}
                  onChange={(e) => {
                    setForm({ ...form, first_name: e.target.value });
                    if (formErrors.first_name) setFormErrors({ ...formErrors, first_name: null });
                  }}
                  className={cn("bg-white text-xs", formErrors.first_name && "border-rose-400")}
                />
                {formErrors.first_name && (
                  <span className="text-[11px] text-rose-600 font-medium">{formErrors.first_name}</span>
                )}
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-neutral-700">{_t("Admin Last Name *")}</label>
                <Input
                  type="text"
                  required
                  placeholder={_t("Stark")}
                  value={form.last_name}
                  onChange={(e) => {
                    setForm({ ...form, last_name: e.target.value });
                    if (formErrors.last_name) setFormErrors({ ...formErrors, last_name: null });
                  }}
                  className={cn("bg-white text-xs", formErrors.last_name && "border-rose-400")}
                />
                {formErrors.last_name && (
                  <span className="text-[11px] text-rose-600 font-medium">{formErrors.last_name}</span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-neutral-700">{_t("Admin Email Address *")}</label>
                <Input
                  type="email"
                  required
                  placeholder={_t("tony@stark.com")}
                  value={form.email}
                  onChange={(e) => {
                    setForm({ ...form, email: e.target.value });
                    if (formErrors.email) setFormErrors({ ...formErrors, email: null });
                  }}
                  className={cn("bg-white text-xs", formErrors.email && "border-rose-400")}
                />
                {formErrors.email && (
                  <span className="text-[11px] text-rose-600 font-medium">{formErrors.email}</span>
                )}
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-neutral-700">{_t("Login Password *")}</label>
                <Input
                  type="password"
                  required
                  placeholder={_t("Minimum 6 characters")}
                  value={form.password}
                  onChange={(e) => {
                    setForm({ ...form, password: e.target.value });
                    if (formErrors.password) setFormErrors({ ...formErrors, password: null });
                  }}
                  className={cn("bg-white text-xs font-mono", formErrors.password && "border-rose-400")}
                />
                {formErrors.password && (
                  <span className="text-[11px] text-rose-600 font-medium">{formErrors.password}</span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-neutral-700">{_t("Contact Number")}</label>
                <Input
                  type="text"
                  placeholder="+1 (555) 012-3456"
                  value={form.contact}
                  onChange={(e) => {
                    setForm({ ...form, contact: e.target.value });
                    if (formErrors.contact) setFormErrors({ ...formErrors, contact: null });
                  }}
                  className={cn("bg-white text-xs", formErrors.contact && "border-rose-400")}
                />
                {formErrors.contact && (
                  <span className="text-[11px] text-rose-600 font-medium">{formErrors.contact}</span>
                )}
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-neutral-700">{_t("Gender")}</label>
                <Select
                  value={form.gender}
                  onChange={(e) => setForm({ ...form, gender: e.target.value })}
                  className="bg-white text-xs h-9 cursor-pointer"
                >
                  <option>{_t("Male")}</option>
                  <option>{_t("Female")}</option>
                  <option>{_t("Other")}</option>
                  <option>{_t("Prefer not to say")}</option>
                </Select>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-neutral-700">{_t("Office / Street Address")}</label>
              <textarea
                rows={2}
                placeholder={_t("Enter street, city, state, zip code...")}
                className="w-full text-xs p-2.5 bg-white rounded-lg border border-neutral-200 focus:outline-none focus:ring-1 focus:ring-neutral-900 placeholder:text-neutral-400 resize-y shadow-2xs"
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsModalOpen(false)}
              className="text-xs cursor-pointer"
            >
              {_t("Cancel")}
            </Button>
            <Button
              type="submit"
              disabled={creatingTenant}
              className="text-xs bg-neutral-900 hover:bg-neutral-800 text-white font-semibold cursor-pointer shadow-sm"
            >
              {creatingTenant ? _t("Creating Tenant...") : _t("Create Tenant & Next: Assign Apps →")}
            </Button>
          </DialogFooter>
        </form>
        ) : (
        <form onSubmit={handleAssignAppsAfterCreate} className="space-y-4">
          <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-between gap-2">
            <div>
              <strong>{createdTenant?.name}</strong> (Tenant #{createdTenant?.id}) created cleanly. Now choose which application modules are licensed to this workspace.
            </div>
          </div>

          <div className="space-y-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-neutral-700">
              {_t("Assign Applications to Tenant")}
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {availableAppsList.map(app => {
                const isSelected = form.apps.some(a => a.app_id === app.id);
                const selectedApp = form.apps.find(a => a.app_id === app.id) || {};
                const availablePlans = appPlans.filter(p => p.app_id === app.id);

                return (
                  <div
                    key={app.id}
                    className={cn(
                      "p-3 rounded-xl border text-xs transition-all space-y-1.5",
                      isSelected ? "bg-neutral-50/80 border-neutral-900/40 shadow-xs" : "bg-white border-neutral-200/80"
                    )}
                  >
                    <label className="flex items-center gap-2 cursor-pointer font-semibold text-neutral-900 select-none">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={(e) => {
                          let newApps;
                          if (e.target.checked) {
                            newApps = [...form.apps, { app_id: app.id, plan_id: availablePlans.length > 0 ? availablePlans[0].id : null }];
                          } else {
                            newApps = form.apps.filter(x => x.app_id !== app.id);
                          }
                          setForm({ ...form, apps: newApps });
                        }}
                        className="rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900 h-4 w-4"
                      />
                      <span>{app.name}</span>
                    </label>
                    <p className="pl-6 text-[11px] text-neutral-500">{app.desc}</p>

                    {isSelected && availablePlans.length > 0 && (
                      <div className="pl-6 pt-1">
                        <select
                          value={selectedApp.plan_id || ''}
                          onChange={(e) => {
                            const newApps = form.apps.map(a => a.app_id === app.id ? { ...a, plan_id: parseInt(e.target.value) || null } : a);
                            setForm({ ...form, apps: newApps });
                          }}
                          className="h-7 w-full text-[11px] font-medium rounded-md border border-neutral-200 bg-white px-2 cursor-pointer"
                        >
                          <option value="">{_t("No Plan (Complimentary)")}</option>
                          {availablePlans.map(p => (
                            <option key={p.id} value={p.id}>{p.plan_name} (${p.base_fee}/{p.billing_cycle === 'Monthly' ? _t("mo") : _t("yr")})</option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsModalOpen(false)}
              className="text-xs cursor-pointer"
            >
              {_t("Skip for Now")}
            </Button>
            <Button
              type="submit"
              disabled={assigningApps}
              className="text-xs bg-blue-600 hover:bg-blue-700 text-white font-semibold cursor-pointer shadow-sm"
            >
              {assigningApps ? _t("Saving Apps...") : _t("Save Assigned Apps & Finish")}
            </Button>
          </DialogFooter>
        </form>
        )}
      </Dialog>

      {/* CONFIGURE TENANT MODAL (SETTINGS, SMTP & APPS) */}
      <Dialog 
        open={isConfigModalOpen && !!selectedTenant} 
        onClose={() => setIsConfigModalOpen(false)} 
        maxWidth="2xl"
      >
        {selectedTenant && (
          <div className="space-y-4">
            <DialogHeader>
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-neutral-100 text-neutral-800">
                  <Settings className="h-5 w-5" />
                </div>
                <div>
                  <DialogTitle className="text-base font-bold text-neutral-900">
                    {_t("Configure")} {selectedTenant.name}
                  </DialogTitle>
                  <DialogDescription className="text-xs text-neutral-500">
                    {_t("Tenant ID #")}{selectedTenant.id} {_t("• Manage organization settings, custom SMTP mailer, and application access.")}
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>

            {/* Segmented Tab Bar */}
            <div className="flex items-center p-1 bg-neutral-100 rounded-xl border border-neutral-200/80 gap-1">
              <button
                type="button"
                onClick={() => setConfigTab('Organization')}
                className={cn(
                  "flex-1 py-1.5 px-3 text-xs font-semibold rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5",
                  configTab === 'Organization' 
                    ? "bg-white text-neutral-900 shadow-xs" 
                    : "text-neutral-500 hover:text-neutral-900"
                )}
              >
                <Building className="h-3.5 w-3.5" />
                <span>{_t("General Settings")}</span>
              </button>

              <button
                type="button"
                onClick={() => setConfigTab('SMTP')}
                className={cn(
                  "flex-1 py-1.5 px-3 text-xs font-semibold rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5",
                  configTab === 'SMTP' 
                    ? "bg-white text-neutral-900 shadow-xs" 
                    : "text-neutral-500 hover:text-neutral-900"
                )}
              >
                <Mail className="h-3.5 w-3.5" />
                <span>{_t("SMTP Mailer")}</span>
              </button>

              <button
                type="button"
                onClick={() => setConfigTab('Apps')}
                className={cn(
                  "flex-1 py-1.5 px-3 text-xs font-semibold rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5",
                  configTab === 'Apps' 
                    ? "bg-white text-neutral-900 shadow-xs" 
                    : "text-neutral-500 hover:text-neutral-900"
                )}
              >
                <Layers className="h-3.5 w-3.5" />
                <span>{_t("App Access")}</span>
              </button>

              <button
                type="button"
                onClick={() => setConfigTab('Security')}
                className={cn(
                  "flex-1 py-1.5 px-3 text-xs font-semibold rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5",
                  configTab === 'Security' 
                    ? "bg-white text-neutral-900 shadow-xs" 
                    : "text-neutral-500 hover:text-neutral-900"
                )}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>{_t("Security & 2FA")}</span>
              </button>
            </div>

            {/* TAB 1: ORGANIZATION SETTINGS */}
            {configTab === 'Organization' && (
              <form onSubmit={handleSaveOrganization} className="space-y-4 pt-1">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-neutral-700">{_t("Organization Name *")}</label>
                  <Input
                    type="text"
                    required
                    value={tenantForm.name}
                    onChange={(e) => setTenantForm({ ...tenantForm, name: e.target.value })}
                    className="bg-white text-xs"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-neutral-700">{_t("Base Currency")}</label>
                    <Select
                      value={tenantForm.currency_name}
                      onChange={handleCurrencyChange}
                      className="bg-white text-xs cursor-pointer"
                    >
                      {currenciesList.map((c, i) => (
                        <option key={i} value={c.name}>{c.name} ({c.symbol})</option>
                      ))}
                    </Select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-neutral-700">{_t("Currency Symbol")}</label>
                    <Input
                      type="text"
                      readOnly
                      value={tenantForm.currency_symbol}
                      className="bg-neutral-50 text-xs font-bold text-neutral-900 cursor-not-allowed"
                    />
                  </div>
                </div>

                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setIsConfigModalOpen(false)}
                    className="text-xs cursor-pointer"
                  >
                    {_t("Cancel")}
                  </Button>
                  <Button
                    type="submit"
                    className="text-xs bg-neutral-900 hover:bg-neutral-800 text-white font-semibold cursor-pointer shadow-sm flex items-center gap-1.5"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>{_t("Save Organization")}</span>
                  </Button>
                </DialogFooter>
              </form>
            )}

            {/* TAB 2: SMTP MAILER SETTINGS */}
            {configTab === 'SMTP' && (
              <form onSubmit={handleSaveSmtp} className="space-y-3.5 pt-1">
                {/* Fallback Notice Banner */}
                <div className="p-3 bg-neutral-50 rounded-xl border border-neutral-200/80 text-xs text-neutral-600 space-y-1">
                  <div className="font-semibold text-neutral-900 flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4 text-emerald-600" />
                    <span>{_t("Automatic System Fallback Active")}</span>
                  </div>
                  <p className="text-[11px] text-neutral-500 leading-relaxed">
                    {_t("If unconfigured, this tenant automatically routes transactional emails via SAR's master mailer (")}<code className="font-mono text-neutral-700">smtp.hostinger.com:465</code>). Fill below to connect a custom domain mailer.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-neutral-700">{_t("SMTP Host *")}</label>
                    <Input
                      type="text"
                      required
                      name="host"
                      placeholder={_t("e.g. smtp.gmail.com")}
                      value={tenantSmtp.host}
                      onChange={handleSmtpChange}
                      className="bg-white text-xs"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-neutral-700">{_t("SMTP Port *")}</label>
                    <Input
                      type="number"
                      required
                      name="port"
                      placeholder={_t("465 or 587")}
                      value={tenantSmtp.port}
                      onChange={handleSmtpChange}
                      className="bg-white text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-neutral-700">{_t("Encryption Protocol")}</label>
                    <Select
                      name="encryption"
                      value={tenantSmtp.encryption}
                      onChange={handleSmtpChange}
                      className="bg-white text-xs cursor-pointer"
                    >
                      <option value="ssl">{_t("SSL (Recommended for Port 465)")}</option>
                      <option value="tls">{_t("STARTTLS (Port 587)")}</option>
                      <option value="none">{_t("None (Insecure)")}</option>
                    </Select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-neutral-700">{_t("From / Sender Email *")}</label>
                    <Input
                      type="email"
                      required
                      name="from_email"
                      placeholder={_t("noreply@domain.com")}
                      value={tenantSmtp.from_email}
                      onChange={handleSmtpChange}
                      className="bg-white text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-neutral-700">{_t("Sender Display Name *")}</label>
                    <Input
                      type="text"
                      required
                      name="from_name"
                      placeholder={_t("Organization Notification Service")}
                      value={tenantSmtp.from_name}
                      onChange={handleSmtpChange}
                      className="bg-white text-xs"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-neutral-700">{_t("SMTP Username *")}</label>
                    <Input
                      type="text"
                      required
                      name="username"
                      placeholder={_t("Username / Email")}
                      value={tenantSmtp.username}
                      onChange={handleSmtpChange}
                      className="bg-white text-xs"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-neutral-700">{_t("SMTP Password *")}</label>
                  <Input
                    type="password"
                    required
                    name="password"
                    placeholder={_t("SMTP App Password")}
                    value={tenantSmtp.password}
                    onChange={handleSmtpChange}
                    className="bg-white text-xs font-mono"
                  />
                </div>

                <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
                  <div className="flex items-center gap-2 w-full sm:w-auto">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={smtpTesting}
                      onClick={handleTestConnection}
                      className="text-xs cursor-pointer h-8"
                    >
                      {smtpTesting ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
                          <span>{_t("Testing...")}</span>
                        </>
                      ) : (
                        <span>{_t("Test Connection")}</span>
                      )}
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setShowTestModal(true)}
                      className="text-xs cursor-pointer h-8"
                    >
                      {_t("Send Test Email")}
                    </Button>
                  </div>

                  <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setIsConfigModalOpen(false)}
                      className="text-xs cursor-pointer h-8"
                    >
                      {_t("Cancel")}
                    </Button>
                    <Button
                      type="submit"
                      size="sm"
                      disabled={smtpSaving}
                      className="text-xs bg-neutral-900 hover:bg-neutral-800 text-white font-semibold cursor-pointer shadow-sm h-8 flex items-center gap-1.5"
                    >
                      {smtpSaving ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          <span>{_t("Saving...")}</span>
                        </>
                      ) : (
                        <>
                          <Save className="h-3.5 w-3.5" />
                          <span>{_t("Save SMTP")}</span>
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              </form>
            )}

            {/* TAB 3: APPLICATION ACCESS & LICENSES */}
            {configTab === 'Apps' && (
              <form onSubmit={handleSaveOrganization} className="space-y-4 pt-1">
                <p className="text-xs text-neutral-500">
                  {_t("Select which modular applications this organization has active licenses for. Users within this tenant will only access checked systems.")}
                </p>

                <div className="space-y-2.5">
                  {availableAppsList.map(app => {
                    const isSelected = tenantForm.apps.some(a => a.app_id === app.id);
                    const selectedApp = tenantForm.apps.find(a => a.app_id === app.id) || {};
                    const availablePlans = appPlans.filter(p => p.app_id === app.id);

                    return (
                      <div
                        key={app.id}
                        className={cn(
                          "p-3 rounded-xl border transition-all space-y-2",
                          isSelected ? "bg-neutral-50/70 border-neutral-900/30 shadow-xs" : "bg-white border-neutral-200/80"
                        )}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <label className="flex items-start gap-2.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={(e) => {
                                let newApps;
                                if (e.target.checked) {
                                  newApps = [...tenantForm.apps, { app_id: app.id, plan_id: availablePlans.length > 0 ? availablePlans[0].id : null }];
                                } else {
                                  newApps = tenantForm.apps.filter(x => x.app_id !== app.id);
                                }
                                setTenantForm({ ...tenantForm, apps: newApps });
                              }}
                              className="mt-0.5 rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900 h-4 w-4"
                            />
                            <div>
                              <div className="text-xs font-bold text-neutral-900">{app.name}</div>
                              <div className="text-[11px] text-neutral-500 mt-0.5">{app.desc}</div>
                            </div>
                          </label>

                          {isSelected && (
                            <Badge variant="outline" className="text-[10px] font-bold uppercase bg-white">
                              {_t("Enabled")}
                            </Badge>
                          )}
                        </div>

                        {isSelected && availablePlans.length > 0 && (
                          <div className="pl-7 pt-1 flex items-center gap-2">
                            <span className="text-[11px] font-semibold text-neutral-500">{_t("Pricing Plan:")}</span>
                            <select
                              value={selectedApp.plan_id || ''}
                              onChange={(e) => {
                                const newApps = tenantForm.apps.map(a => a.app_id === app.id ? { ...a, plan_id: parseInt(e.target.value) || null } : a);
                                setTenantForm({ ...tenantForm, apps: newApps });
                              }}
                              className="h-7 text-xs font-medium rounded-md border border-neutral-200 bg-white px-2 cursor-pointer"
                            >
                              <option value="">{_t("No Plan Selected")}</option>
                              {availablePlans.map(p => (
                                <option key={p.id} value={p.id}>{p.plan_name} (${p.base_fee}/{p.billing_cycle === 'Monthly' ? _t("mo") : _t("yr")})</option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setIsConfigModalOpen(false)}
                    className="text-xs cursor-pointer"
                  >
                    {_t("Cancel")}
                  </Button>
                  <Button
                    type="submit"
                    className="text-xs bg-neutral-900 hover:bg-neutral-800 text-white font-semibold cursor-pointer shadow-sm flex items-center gap-1.5"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>{_t("Save Application Access")}</span>
                  </Button>
                </DialogFooter>
              </form>
            )}

            {/* TAB 4: TENANT SECURITY & 2FA CONTROLS */}
            {configTab === 'Security' && (
              <form onSubmit={handleSaveTenantSecurity} className="space-y-4 pt-1">
                <div className="p-3 bg-indigo-50/70 rounded-xl border border-indigo-200/80 text-xs text-indigo-900 space-y-1">
                  <div className="font-semibold flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4 text-indigo-600" />
                    <span>{_t("Tenant-Isolated Authentication Policy")}</span>
                  </div>
                  <p className="text-[11px] text-indigo-700 leading-relaxed">
                    {_t("These controls apply")} <strong>{_t("only")}</strong> {_t("to users belonging to")} <strong>{selectedTenant.name}</strong>. Superadmin and other organizations are not affected.
                  </p>
                </div>

                {securityLoading ? (
                  <div className="py-8 text-center text-xs text-neutral-500 flex items-center justify-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {_t("Loading tenant security settings...")}
                  </div>
                ) : (
                  <div className="space-y-3">
                    <label className="flex items-start justify-between gap-3 p-3.5 rounded-xl border border-neutral-200/80 bg-neutral-50/50 hover:bg-neutral-50 cursor-pointer transition-colors">
                      <div>
                        <div className="text-xs font-bold text-neutral-900">
                          {_t("Require Email OTP Verification (2-Factor Authentication)")}
                        </div>
                        <p className="text-[11px] text-neutral-500 mt-0.5 leading-relaxed">
                          {_t("Enable or disable 2-step email OTP verification for all users of this tenant when signing in.")}
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={!!tenantSecurity.enforce_2fa}
                        onChange={e => setTenantSecurity(prev => ({ ...prev, enforce_2fa: e.target.checked }))}
                        className="mt-1 h-4 w-4 rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900 cursor-pointer"
                      />
                    </label>

                    <label className="flex items-start justify-between gap-3 p-3.5 rounded-xl border border-neutral-200/80 bg-neutral-50/50 hover:bg-neutral-50 cursor-pointer transition-colors">
                      <div>
                        <div className="text-xs font-bold text-neutral-900">
                          {_t("Sign-in & New Device Email Alerts")}
                        </div>
                        <p className="text-[11px] text-neutral-500 mt-0.5 leading-relaxed">
                          {_t("Send automated sign-in security alert emails to this tenant's users when logging in from a new browser or device.")}
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={!!tenantSecurity.new_device_alert}
                        onChange={e => setTenantSecurity(prev => ({ ...prev, new_device_alert: e.target.checked }))}
                        className="mt-1 h-4 w-4 rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900 cursor-pointer"
                      />
                    </label>

                    <label className="flex items-start justify-between gap-3 p-3.5 rounded-xl border border-neutral-200/80 bg-neutral-50/50 hover:bg-neutral-50 cursor-pointer transition-colors">
                      <div>
                        <div className="text-xs font-bold text-neutral-900">
                          {_t("Enforce Single Active Session")}
                        </div>
                        <p className="text-[11px] text-neutral-500 mt-0.5 leading-relaxed">
                          {_t("Automatically revoke older active sessions when a user logs in from a new device.")}
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={!!tenantSecurity.single_session_only}
                        onChange={e => setTenantSecurity(prev => ({ ...prev, single_session_only: e.target.checked }))}
                        className="mt-1 h-4 w-4 rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900 cursor-pointer"
                      />
                    </label>

                    <label className="flex items-start justify-between gap-3 p-3.5 rounded-xl border border-indigo-200/80 bg-indigo-50/40 hover:bg-indigo-50/60 cursor-pointer transition-colors">
                      <div>
                        <div className="text-xs font-bold text-neutral-900">
                          {_t("Strict Mobile Device Lock (Block New Phones Until Reset)")}
                        </div>
                        <p className="text-[11px] text-neutral-600 mt-0.5 leading-relaxed">
                          {_t("Bind each user's mobile account to their first smartphone. Any login attempt from another phone is strictly blocked until an Admin resets the device binding.")}
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={tenantSecurity.strict_device_lock !== false}
                        onChange={e => setTenantSecurity(prev => ({ ...prev, strict_device_lock: e.target.checked }))}
                        className="mt-1 h-4 w-4 rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900 cursor-pointer"
                      />
                    </label>
                  </div>
                )}

                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setIsConfigModalOpen(false)}
                    className="text-xs cursor-pointer"
                  >
                    {_t("Cancel")}
                  </Button>
                  <Button
                    type="submit"
                    disabled={securitySaving || securityLoading}
                    className="text-xs bg-neutral-900 hover:bg-neutral-800 text-white font-semibold cursor-pointer shadow-sm flex items-center gap-1.5"
                  >
                    {securitySaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                    <span>{_t("Save Security Settings")}</span>
                  </Button>
                </DialogFooter>
              </form>
            )}
          </div>
        )}
      </Dialog>

      {/* SEND TEST EMAIL MODAL */}
      <Dialog 
        open={showTestModal} 
        onClose={() => setShowTestModal(false)} 
        maxWidth="md"
      >
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-neutral-100 text-neutral-800">
              <Send className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle className="text-base font-bold text-neutral-900">
                {_t("Send SMTP Test Email")}
              </DialogTitle>
              <DialogDescription className="text-xs text-neutral-500">
                {_t("Verify deliverability by dispatching a test message to a specified mailbox.")}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSendTestEmail} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-neutral-700">{_t("Recipient Email Address *")}</label>
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-neutral-400" />
              <Input
                type="email"
                required
                placeholder={_t("test@domain.com")}
                value={testEmail}
                onChange={(e) => setTestEmail(e.target.value)}
                className="pl-9 bg-white text-xs"
                autoFocus
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setShowTestModal(false)}
              className="text-xs cursor-pointer"
            >
              {_t("Cancel")}
            </Button>
            <Button
              type="submit"
              disabled={smtpSendingTest}
              className="text-xs bg-neutral-900 hover:bg-neutral-800 text-white font-semibold cursor-pointer shadow-sm flex items-center gap-1.5"
            >
              {smtpSendingTest ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>{_t("Sending...")}</span>
                </>
              ) : (
                <>
                  <Send className="h-3.5 w-3.5" />
                  <span>{_t("Dispatch Test Email")}</span>
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      <GlobalTrialControlsModal
        isOpen={showGlobalTrialModal}
        onClose={() => setShowGlobalTrialModal(false)}
        onSaved={fetchTenants}
      />

      <TenantTrialEditorModal
        isOpen={Boolean(trialEditTenant)}
        onClose={() => setTrialEditTenant(null)}
        tenant={trialEditTenant}
        onSaved={fetchTenants}
      />
    </div>
  );
};

export default Tenants;
