import React, { useState, useEffect } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { 
  User, 
  Key, 
  Building2, 
  Mail, 
  Save, 
  Activity, 
  Send, 
  CheckCircle2, 
  AlertCircle, 
  X, 
  Monitor,
  Shield,
  CreditCard,
  ChevronRight,
  Sparkles,
  Server,
  Lock,
  Bot,
  Globe
} from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import { useSettings } from '../components/SettingsContext';
import LanguageSwitcher from '../components/LanguageSwitcher';
import { useToast } from '../components/NotificationContext';
import { apiBaseUrl } from '../utils/env.js';
import SiteBrandingSettings from './SiteBrandingSettings';
import TenantBillingSettings from './TenantBillingSettings';
import RazorpayGatewayPanel from '../features/superadmin/components/RazorpayGatewayPanel';
import LoginActivityTab from '../features/settings/components/LoginActivityTab';
import SecurityPoliciesTab from '../features/settings/components/SecurityPoliciesTab';
import AutoDelegationTab from '../features/settings/components/AutoDelegationTab';
import { cn } from '../utils/cn';
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
  Button,
  Input,
  Select,
  Badge,
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from '../components/ui';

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

const SettingsPage = () => {
  const toast = useToast();
  const { user: currentUser } = useAuth();
  const { saasVisibility } = useSettings();
  const { t } = useI18n();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const isSuperadmin = currentUser?.role === 'Superadmin';
  const isAdminOrManager = currentUser?.role === 'Admin' || currentUser?.role === 'Manager';
  const showTenantBilling = Boolean(saasVisibility?.public_pricing_visible);

  // Read initial tab from URL param (e.g. /settings?tab=SMTP)
  const initialTab = searchParams.get('tab') || 'Profile';
  const [activeTab, setActiveTab] = useState(initialTab);

  useEffect(() => {
    if (saasVisibility?.loaded && !showTenantBilling && activeTab === 'Billing' && !isSuperadmin) {
      setActiveTab('Profile');
      setSearchParams({ tab: 'Profile' }, { replace: true });
    }
  }, [saasVisibility?.loaded, showTenantBilling, activeTab, isSuperadmin, setSearchParams]);

  // Sync tab with URL search parameter
  const handleTabChange = (tab) => {
    setActiveTab(tab);
    setSearchParams({ tab });
  };

  // Profile Form State
  const [profileForm, setProfileForm] = useState({
    first_name: currentUser?.first_name || '',
    last_name: currentUser?.last_name || '',
    email: currentUser?.email || '',
    contact: currentUser?.contact || '',
    gender: currentUser?.gender || 'Other',
    address: currentUser?.address || ''
  });
  const [profileSaving, setProfileSaving] = useState(false);

  // Security Form State
  const [passwordForm, setPasswordForm] = useState({
    current_password: '',
    new_password: '',
    confirm_password: ''
  });
  const [passwordSaving, setPasswordSaving] = useState(false);

  // Company Settings Form State
  const [companyForm, setCompanyForm] = useState({
    name: currentUser?.tenant_name || '',
    currency_name: currentUser?.currency_name || 'Indian Rupee',
    currency_symbol: currentUser?.currency_symbol || '₹'
  });
  const [companySaving, setCompanySaving] = useState(false);

  // SMTP Settings State
  const [smtpConfig, setSmtpConfig] = useState({
    host: '',
    port: 465,
    encryption: 'ssl',
    username: '',
    password: '',
    from_name: '',
    from_email: ''
  });
  const [smtpLoading, setSmtpLoading] = useState(false);
  const [smtpSaving, setSmtpSaving] = useState(false);
  const [smtpTesting, setSmtpTesting] = useState(false);
  const [smtpSendingTest, setSmtpSendingTest] = useState(false);
  const [testEmail, setTestEmail] = useState('');
  const [showTestModal, setShowTestModal] = useState(false);

  // Fetch initial profile & tenant configurations
  useEffect(() => {
    if (currentUser && currentUser.id) {
      fetch(`${apiBaseUrl}/users?id=${currentUser.id}`)
        .then(res => res.json())
        .then(data => {
          if (data.success && data.data) {
            const dbUser = data.data;
            setProfileForm({
              first_name: dbUser.first_name || '',
              last_name: dbUser.last_name || '',
              email: dbUser.email || '',
              contact: dbUser.contact || '',
              gender: dbUser.gender || 'Other',
              address: dbUser.address || ''
            });

            if (dbUser.tenant_name) {
              setCompanyForm({
                name: dbUser.tenant_name || '',
                currency_name: dbUser.currency_name || 'Indian Rupee',
                currency_symbol: dbUser.currency_symbol || '₹'
              });
            }
          }
        })
        .catch(err => {
          console.error('Failed to load profile details:', err);
        });
    }
  }, [currentUser]);

  // Fetch SMTP configurations when tab becomes active
  useEffect(() => {
    if (activeTab === 'SMTP' && isAdminOrManager) {
      setSmtpLoading(true);
      fetch(`${apiBaseUrl}/smtp-config`, {
        headers: {
          'X-Tenant-ID': currentUser?.tenant_id || '1'
        }
      })
        .then(res => res.json())
        .then(data => {
          if (data.success && data.data) {
            setSmtpConfig(data.data);
          }
        })
        .catch(err => {
          console.error('Failed to load SMTP configurations:', err);
          toast.error(t("Failed to load SMTP configurations."));
        })
        .finally(() => setSmtpLoading(false));
    }
  }, [activeTab]);

  // Profile Save
  const handleProfileSave = (e) => {
    e.preventDefault();
    setProfileSaving(true);

    if (!profileForm.first_name.trim() || !profileForm.last_name.trim() || !profileForm.email.trim()) {
      toast.warning(t("First name, last name, and email address are required."));
      setProfileSaving(false);
      return;
    }

    const payload = {
      id: currentUser.id,
      first_name: profileForm.first_name,
      last_name: profileForm.last_name,
      email: profileForm.email,
      contact: profileForm.contact,
      gender: profileForm.gender,
      address: profileForm.address
    };

    fetch(`${apiBaseUrl}/users`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          toast.success(t("Profile details updated successfully."));
        } else {
          toast.error(data.error || 'Failed to update profile.');
        }
      })
      .catch(err => {
        console.error(err);
        toast.error(t("Network error saving profile details."));
      })
      .finally(() => setProfileSaving(false));
  };

  // Password Save
  const handlePasswordSave = (e) => {
    e.preventDefault();
    setPasswordSaving(true);

    if (passwordForm.new_password !== passwordForm.confirm_password) {
      toast.error(t("New password and confirm password do not match."));
      setPasswordSaving(false);
      return;
    }

    if (passwordForm.new_password.length < 6) {
      toast.warning(t("Password must be at least 6 characters long."));
      setPasswordSaving(false);
      return;
    }

    const payload = {
      user_id: currentUser.id,
      current_password: passwordForm.current_password,
      new_password: passwordForm.new_password
    };

    fetch(`${apiBaseUrl}/change-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          toast.success(t("Password changed successfully."));
          setPasswordForm({
            current_password: '',
            new_password: '',
            confirm_password: ''
          });
        } else {
          toast.error(data.error || 'Failed to update password.');
        }
      })
      .catch(err => {
        console.error(err);
        toast.error(t("Network error updating password."));
      })
      .finally(() => setPasswordSaving(false));
  };

  // Company Save
  const handleCompanySave = (e) => {
    e.preventDefault();
    setCompanySaving(true);

    const payload = {
      tenant_id: currentUser.tenant_id,
      name: companyForm.name,
      currency_name: companyForm.currency_name,
      currency_symbol: companyForm.currency_symbol
    };

    fetch(`${apiBaseUrl}/tenants`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          toast.success(t("Company settings updated successfully."));
        } else {
          toast.error(data.error || 'Failed to update company settings.');
        }
      })
      .catch(err => {
        console.error(err);
        toast.error(t("Network error updating company settings."));
      })
      .finally(() => setCompanySaving(false));
  };

  const handleCurrencyChange = (e) => {
    const selectedName = e.target.value;
    if (selectedName === 'Custom') {
      setCompanyForm(prev => ({
        ...prev,
        currency_name: 'Custom',
        currency_symbol: ''
      }));
    } else {
      const match = currenciesList.find(c => c.name === selectedName);
      if (match) {
        setCompanyForm(prev => ({
          ...prev,
          currency_name: match.name,
          currency_symbol: match.symbol
        }));
      }
    }
  };

  // SMTP Settings Changes
  const handleSmtpChange = (e) => {
    const { name, value } = e.target;
    setSmtpConfig(prev => ({ ...prev, [name]: value }));
  };

  const handleSmtpSave = (e) => {
    e.preventDefault();
    setSmtpSaving(true);

    fetch(`${apiBaseUrl}/smtp-config`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Tenant-ID': currentUser?.tenant_id || '1'
      },
      body: JSON.stringify({ action: 'save', ...smtpConfig })
    })
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          toast.success(t("SMTP configurations saved successfully."));
        } else {
          toast.error(data.error || 'Failed to save settings.');
        }
      })
      .catch(err => {
        console.error(err);
        toast.error(t("Network error saving SMTP configurations."));
      })
      .finally(() => setSmtpSaving(false));
  };

  const handleSmtpTestConnection = () => {
    setSmtpTesting(true);
    fetch(`${apiBaseUrl}/smtp-config`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Tenant-ID': currentUser?.tenant_id || '1'
      },
      body: JSON.stringify({ action: 'test_connection', ...smtpConfig })
    })
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          toast.success(t("Connection to SMTP server verified successfully!"));
        } else {
          toast.error(data.error || 'Connection failed.');
        }
      })
      .catch(err => {
        console.error(err);
        toast.error(t("Connection test failed."));
      })
      .finally(() => setSmtpTesting(false));
  };

  const handleSmtpSendTestEmail = () => {
    if (!testEmail) {
      toast.warning(t("Please enter a test recipient email address."));
      return;
    }

    setSmtpSendingTest(true);
    fetch(`${apiBaseUrl}/smtp-config`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Tenant-ID': currentUser?.tenant_id || '1'
      },
      body: JSON.stringify({ action: 'send_test', to_email: testEmail })
    })
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          toast.success(`Test email sent successfully to ${testEmail}!`);
          setShowTestModal(false);
          setTestEmail('');
        } else {
          toast.error(data.error || 'Failed to send test email.');
        }
      })
      .catch(err => {
        console.error(err);
        toast.error(t("Failed to send test email."));
      })
      .finally(() => setSmtpSendingTest(false));
  };

  const getProfileInitials = () => {
    const first = profileForm.first_name ? profileForm.first_name.charAt(0) : '';
    const last = profileForm.last_name ? profileForm.last_name.charAt(0) : '';
    return (first + last).toUpperCase() || 'AV';
  };

  // Define tabs dynamically
  const tabs = [
    { id: 'Profile', icon: User, label: 'Profile Information', desc: 'Personal details and contact' },
    { id: 'Security', icon: Key, label: 'Security & Password', desc: 'Manage access credentials' },
    { id: 'Activity', icon: Activity, label: 'Login Activity & Devices', desc: 'Active sessions, IP & device audit' }
  ];

  if (isAdminOrManager) {
    tabs.push({ id: 'Security Policies', icon: Shield, label: 'Login Security & 2FA', desc: 'Email OTP, single session & policies' });
    tabs.push({ id: 'Auto-Delegation', icon: Bot, label: 'Auto-Delegation Rules', desc: 'Round robin, load balance, algorithm & routing' });
    tabs.push({ id: 'Company', icon: Building2, label: 'Company Identity', desc: 'Organization profile & currency' });
    tabs.push({ id: 'Site Branding', icon: Monitor, label: 'Site Branding', desc: 'App logos & visual theme' });
    tabs.push({ id: 'SMTP', icon: Server, label: 'Email Server (SMTP)', desc: 'Outgoing mail server configuration' });
    if (showTenantBilling) {
      tabs.push({ id: 'Billing', icon: CreditCard, label: 'Billing & Subscriptions', desc: 'Plan status and billing records' });
    }
  } else if (isSuperadmin) {
    tabs.push({ id: 'Site Branding', icon: Monitor, label: 'Site Branding', desc: 'Global branding and logo' });
    tabs.push({ id: 'Payment Gateway', icon: CreditCard, label: 'Razorpay Payments', desc: 'Keys, webhooks & payment ledger' });
  }

  return (
    <div className="space-y-6 pb-16">
      
      {/* Executive Page Header */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <h1 className="font-headline text-2xl font-extrabold tracking-tight text-slate-900">
              {t('Account & System Settings')}
            </h1>
            <Badge variant="outline" className="text-xs px-2.5 py-0.5 border-blue-200 bg-blue-50 text-blue-700 font-semibold">
              {currentUser?.role || 'User'}
            </Badge>
          </div>
          <p className="text-xs sm:text-sm text-slate-500">
            {t('Manage your personal profile, security credentials, organization identity, white-label branding, and mailer integrations.')}
          </p>
        </div>

        {/* User Context Pill & Setup Wizard CTA */}
        <div className="flex items-center gap-3 shrink-0 flex-wrap">
          {isAdminOrManager && (
            <Button
              type="button"
              onClick={() => navigate('/setup-wizard')}
              className="bg-[#0A0F1C] hover:bg-slate-800 text-white text-xs h-10 px-4 rounded-xl"
            >
              <Sparkles className="h-3.5 w-3.5 mr-1.5 text-blue-400" />
              {t('Setup Wizard')}
            </Button>
          )}
          <div className="flex items-center gap-3 bg-slate-50 px-4 py-2.5 rounded-xl border border-slate-200/80 shrink-0">
          <div className="h-9 w-9 rounded-full bg-slate-900 text-white font-headline font-bold text-xs flex items-center justify-center shadow-xs">
            {getProfileInitials()}
          </div>
          <div className="text-xs">
            <span className="font-semibold text-slate-900 block">
              {profileForm.first_name} {profileForm.last_name}
            </span>
            <span className="text-[11px] text-slate-500">
              {companyForm.name || 'Workspace'}
            </span>
          </div>
          </div>
        </div>
      </div>

      {/* Main 2-Column Responsive Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        
        {/* Left Column: Navigation Sidebar (col-span-3) */}
        <div className="lg:col-span-3 space-y-1">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 px-3 mb-2">
            {t('Settings Menu')}
          </div>

          <div className="flex lg:flex-col gap-2 overflow-x-auto pb-2 lg:pb-0 lg:space-y-1 no-scrollbar">
            {tabs.map((tab) => {
              const isActive = activeTab === tab.id;
              const Icon = tab.icon;

              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleTabChange(tab.id)}
                  className={cn(
                    "shrink-0 lg:w-full min-w-[190px] lg:min-w-0 flex items-center justify-between p-3 rounded-xl text-left transition-all group",
                    isActive
                      ? "bg-neutral-900 text-white font-semibold shadow-xs"
                      : "text-neutral-600 hover:text-neutral-900 hover:bg-neutral-100 font-medium bg-neutral-50 lg:bg-transparent"
                  )}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Icon className={cn("h-4 w-4 shrink-0", isActive ? "text-white" : "text-neutral-400 group-hover:text-neutral-700")} />
                    <div className="truncate">
                      <div className="text-xs leading-none">{t(tab.label)}</div>
                      <div className={cn("text-[10px] mt-1 truncate", isActive ? "text-neutral-300" : "text-neutral-400")}>
                        {t(tab.desc)}
                      </div>
                    </div>
                  </div>
                  <ChevronRight className={cn("h-3.5 w-3.5 shrink-0 ml-2 transition-transform", isActive ? "opacity-100 translate-x-0.5" : "opacity-0 group-hover:opacity-60")} />
                </button>
              );
            })}
          </div>

          {/* Quick Info Box */}
          <div className="hidden lg:block p-3.5 mt-6 rounded-xl border border-neutral-200/80 bg-neutral-50/70 text-neutral-500 text-xs space-y-1">
            <span className="font-semibold text-neutral-800 block text-[11px] uppercase tracking-wider">
              {t("Tenant Account")}
            </span>
            <p className="text-[11px] leading-relaxed">
              {t("Organization ID:")} <span className="font-mono font-medium text-neutral-800">#{currentUser?.tenant_id || 1}</span>
            </p>
          </div>
        </div>

        {/* Right Column: Settings Content Canvas (col-span-9) */}
        <div className="lg:col-span-9 min-w-0">
          
          {/* TAB 1: PROFILE INFORMATION */}
          {activeTab === 'Profile' && (
            <div className="space-y-6">
            <Card className="border-neutral-200/80 shadow-xs bg-white">
              <CardHeader className="p-5 border-b border-neutral-100 bg-white">
                <CardTitle className="text-base font-semibold text-neutral-900">
                  <Globe className="h-4 w-4 text-neutral-700" />
                  <span>{t('Language & Region')}</span>
                </CardTitle>
                <CardDescription className="text-xs text-neutral-500">
                  {t('Select your preferred interface language across web and mobile apps.')}
                </CardDescription>
              </CardHeader>
              <CardContent className="p-5">
                <LanguageSwitcher variant="card" />
              </CardContent>
            </Card>
            <Card className="border-neutral-200/80 shadow-xs bg-white">
              <CardHeader className="p-5 border-b border-neutral-100 bg-white">
                <CardTitle className="text-base font-semibold text-neutral-900">
                  {t("Profile Information")}
                </CardTitle>
                <CardDescription className="text-xs text-neutral-500">
                  {t("Update your personal profile, contact information, and account details.")}
                </CardDescription>
              </CardHeader>

              <CardContent className="p-6 space-y-6">
                
                {/* Profile Identity Card */}
                <div className="flex items-center gap-4 p-4 rounded-xl border border-neutral-200/80 bg-neutral-50/50">
                  <div className="h-14 w-14 rounded-2xl bg-neutral-900 text-white font-bold text-lg flex items-center justify-center shadow-xs">
                    {getProfileInitials()}
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-neutral-900">
                      {profileForm.first_name} {profileForm.last_name}
                    </h3>
                    <p className="text-xs text-neutral-500 mt-0.5">
                      {isSuperadmin ? t("System Superadmin") : `${companyForm.name} (${currentUser?.role || 'Staff'})`}
                    </p>
                  </div>
                </div>

                {/* Form Fields */}
                <form onSubmit={handleProfileSave} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-neutral-700 block">
                        {t("First Name")} <span className="text-rose-500">*</span>
                      </label>
                      <Input
                        type="text"
                        required
                        value={profileForm.first_name}
                        onChange={(e) => setProfileForm({ ...profileForm, first_name: e.target.value })}
                        className="h-9 text-xs"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-neutral-700 block">
                        {t("Last Name")} <span className="text-rose-500">*</span>
                      </label>
                      <Input
                        type="text"
                        required
                        value={profileForm.last_name}
                        onChange={(e) => setProfileForm({ ...profileForm, last_name: e.target.value })}
                        className="h-9 text-xs"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-neutral-700 block">
                        {t("Email Address")} <span className="text-rose-500">*</span>
                      </label>
                      <Input
                        type="email"
                        required
                        value={profileForm.email}
                        onChange={(e) => setProfileForm({ ...profileForm, email: e.target.value })}
                        className="h-9 text-xs"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-neutral-700 block">
                        {t("Phone / Contact Number")}
                      </label>
                      <Input
                        type="text"
                        value={profileForm.contact}
                        onChange={(e) => setProfileForm({ ...profileForm, contact: e.target.value })}
                        className="h-9 text-xs"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-neutral-700 block">
                        {t("Gender")}
                      </label>
                      <Select
                        value={profileForm.gender}
                        onChange={(e) => setProfileForm({ ...profileForm, gender: e.target.value })}
                        className="h-9 text-xs"
                      >
                        <option value="Male">{t("Male")}</option>
                        <option value="Female">{t("Female")}</option>
                        <option value="Other">{t("Other")}</option>
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-neutral-700 block">
                        {t("Address / Location")}
                      </label>
                      <Input
                        type="text"
                        value={profileForm.address}
                        onChange={(e) => setProfileForm({ ...profileForm, address: e.target.value })}
                        className="h-9 text-xs"
                      />
                    </div>
                  </div>

                  <div className="pt-3">
                    <Button
                      type="submit"
                      disabled={profileSaving}
                      className="h-9 px-4 gap-2 text-xs font-medium bg-neutral-900 hover:bg-neutral-800 text-white shadow-xs"
                    >
                      <Save className="h-3.5 w-3.5" />
                      <span>{profileSaving ? t("Saving...") : t("Save Profile Changes")}</span>
                    </Button>
                  </div>
                </form>

              </CardContent>
            </Card>
            </div>
          )}

          {/* TAB 2: SECURITY & PASSWORD */}
          {activeTab === 'Security' && (
            <Card className="border-neutral-200/80 shadow-xs bg-white">
              <CardHeader className="p-5 border-b border-neutral-100 bg-white">
                <CardTitle className="text-base font-semibold text-neutral-900">
                  {t("Change Password & Security")}
                </CardTitle>
                <CardDescription className="text-xs text-neutral-500">
                  {t("Ensure your account is using a strong password to protect sensitive business data.")}
                </CardDescription>
              </CardHeader>

              <CardContent className="p-6">
                <form onSubmit={handlePasswordSave} className="space-y-4 max-w-md">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-neutral-700 block">
                      {t("Current Password")} <span className="text-rose-500">*</span>
                    </label>
                    <Input
                      type="password"
                      required
                      value={passwordForm.current_password}
                      onChange={(e) => setPasswordForm({ ...passwordForm, current_password: e.target.value })}
                      className="h-9 text-xs"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-neutral-700 block">
                      {t("New Password")} <span className="text-rose-500">*</span>
                    </label>
                    <Input
                      type="password"
                      required
                      value={passwordForm.new_password}
                      onChange={(e) => setPasswordForm({ ...passwordForm, new_password: e.target.value })}
                      className="h-9 text-xs"
                    />
                    <p className="text-[11px] text-neutral-400">{t("Must be at least 6 characters long.")}</p>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-neutral-700 block">
                      {t("Confirm New Password")} <span className="text-rose-500">*</span>
                    </label>
                    <Input
                      type="password"
                      required
                      value={passwordForm.confirm_password}
                      onChange={(e) => setPasswordForm({ ...passwordForm, confirm_password: e.target.value })}
                      className="h-9 text-xs"
                    />
                  </div>

                  <div className="pt-2">
                    <Button
                      type="submit"
                      disabled={passwordSaving}
                      className="h-9 px-4 gap-2 text-xs font-medium bg-neutral-900 hover:bg-neutral-800 text-white shadow-xs"
                    >
                      <Lock className="h-3.5 w-3.5" />
                      <span>{passwordSaving ? t("Updating...") : t("Update Password")}</span>
                    </Button>
                  </div>
                </form>

                {/* Device Sessions Quick Link Banner */}
                <div className="mt-8 pt-6 border-t border-neutral-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl bg-neutral-50/80 border border-neutral-200/80">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <Activity className="h-4 w-4 text-neutral-700" />
                      <span className="font-semibold text-xs text-neutral-900">{t("Device Sessions & Login Audit")}</span>
                    </div>
                    <p className="text-[11px] text-neutral-500">
                      {t("Track active browser logins, IP addresses, timestamps, and log out from remote devices.")}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleTabChange('Activity')}
                    className="h-8 px-3 text-xs gap-1.5 shrink-0 bg-white"
                  >
                    <span>{t("View Login Activity")}</span>
                    <ChevronRight className="h-3.5 w-3.5 text-neutral-400" />
                  </Button>
                </div>

              </CardContent>
            </Card>
          )}

          {/* TAB: LOGIN ACTIVITY & DEVICE SESSIONS */}
          {activeTab === 'Activity' && (
            <LoginActivityTab />
          )}

          {/* TAB: LOGIN SECURITY & 2FA POLICIES (ADMIN / MANAGER) */}
          {activeTab === 'Security Policies' && isAdminOrManager && (
            <SecurityPoliciesTab />
          )}

          {/* TAB: AUTO-DELEGATION RULES (ADMIN / MANAGER) */}
          {activeTab === 'Auto-Delegation' && isAdminOrManager && (
            <AutoDelegationTab />
          )}

          {/* TAB 3: COMPANY SETTINGS */}
          {activeTab === 'Company' && isAdminOrManager && (
            <Card className="border-neutral-200/80 shadow-xs bg-white">
              <CardHeader className="p-5 border-b border-neutral-100 bg-white">
                <CardTitle className="text-base font-semibold text-neutral-900">
                  {t("Company Identity & Localization")}
                </CardTitle>
                <CardDescription className="text-xs text-neutral-500">
                  {t("Configure organization title and baseline operational currency for all sales pipelines and reports.")}
                </CardDescription>
              </CardHeader>

              <CardContent className="p-6">
                <form onSubmit={handleCompanySave} className="space-y-4 max-w-lg">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-neutral-700 block">
                      {t("Company / Organization Name")} <span className="text-rose-500">*</span>
                    </label>
                    <Input
                      type="text"
                      required
                      value={companyForm.name}
                      onChange={(e) => setCompanyForm({ ...companyForm, name: e.target.value })}
                      className="h-9 text-xs"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-neutral-700 block">
                      {t("Baseline Currency Setting")}
                    </label>
                    <Select
                      value={companyForm.currency_name}
                      onChange={handleCurrencyChange}
                      className="h-9 text-xs"
                    >
                      {currenciesList.map((c, idx) => (
                        <option key={idx} value={c.name}>{c.name} ({c.symbol})</option>
                      ))}
                      <option value="Custom">{t("Custom Currency")}</option>
                    </Select>
                  </div>

                  {companyForm.currency_name === 'Custom' && (
                    <div className="grid grid-cols-2 gap-3 pt-1">
                      <div className="space-y-1.5">
                        <label className="text-xs font-semibold text-neutral-700 block">
                          {t("Custom Currency Name")}
                        </label>
                        <Input
                          type="text"
                          required
                          value={companyForm.currency_name}
                          onChange={(e) => setCompanyForm({ ...companyForm, currency_name: e.target.value })}
                          className="h-9 text-xs"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-xs font-semibold text-neutral-700 block">
                          {t("Custom Symbol")}
                        </label>
                        <Input
                          type="text"
                          required
                          maxLength={5}
                          value={companyForm.currency_symbol}
                          onChange={(e) => setCompanyForm({ ...companyForm, currency_symbol: e.target.value })}
                          className="h-9 text-xs"
                        />
                      </div>
                    </div>
                  )}

                  <div className="pt-2">
                    <Button
                      type="submit"
                      disabled={companySaving}
                      className="h-9 px-4 gap-2 text-xs font-medium bg-neutral-900 hover:bg-neutral-800 text-white shadow-xs"
                    >
                      <Building2 className="h-3.5 w-3.5" />
                      <span>{companySaving ? t("Saving...") : t("Save Company Settings")}</span>
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          )}

          {/* TAB 4: SITE BRANDING */}
          {activeTab === 'Site Branding' && (isAdminOrManager || isSuperadmin) && (
            <Card className="border-neutral-200/80 shadow-xs bg-white">
              <CardContent className="p-6">
                <SiteBrandingSettings tenantId={currentUser?.tenant_id} isSuperadmin={isSuperadmin} />
              </CardContent>
            </Card>
          )}

          {/* TAB 5: BILLING & SUBSCRIPTIONS */}
          {activeTab === 'Billing' && isAdminOrManager && showTenantBilling && (
            <Card className="border-neutral-200/80 shadow-xs bg-white">
              <CardContent className="p-6">
                <TenantBillingSettings />
              </CardContent>
            </Card>
          )}

          {/* TAB: SUPERADMIN RAZORPAY PAYMENT GATEWAY */}
          {activeTab === 'Payment Gateway' && isSuperadmin && (
            <RazorpayGatewayPanel />
          )}

          {/* TAB 6: SMTP EMAIL SERVER CONFIGURATION */}
          {activeTab === 'SMTP' && isAdminOrManager && (
            <Card className="border-neutral-200/80 shadow-xs bg-white">
              <CardHeader className="p-5 border-b border-neutral-100 bg-white flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Server className="h-4 w-4 text-blue-600" />
                    <CardTitle className="text-base font-semibold text-neutral-900">
                      {t("Email Server Settings (SMTP)")}
                    </CardTitle>
                  </div>
                  <CardDescription className="text-xs text-neutral-500 mt-0.5">
                    {t("Configure your outgoing mail server for customer notifications, password resets, and transaction receipts.")}
                  </CardDescription>
                </div>
                <Badge variant="outline" className="text-xs border-emerald-300 text-emerald-700 bg-emerald-50 self-start sm:self-auto">
                  {t("SAR Master Fallback Ready")}
                </Badge>
              </CardHeader>

              <CardContent className="p-6">
                {smtpLoading ? (
                  <div className="py-8 text-center text-xs text-neutral-500">
                    {t("Loading SMTP configurations...")}
                  </div>
                ) : (
                  <form onSubmit={handleSmtpSave} className="space-y-6">
                    
                    {/* Server Connection Group */}
                    <div className="space-y-4">
                      <div className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 uppercase tracking-wider">
                        {t("SMTP Connection Parameters")}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
                        <div className="sm:col-span-6 space-y-1.5">
                          <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block">
                            {t("SMTP Host")} <span className="text-rose-500">*</span>
                          </label>
                          <Input
                            type="text"
                            name="host"
                            value={smtpConfig.host}
                            onChange={handleSmtpChange}
                            placeholder={t("e.g. smtp.hostinger.com")}
                            className="h-9 text-xs"
                            required
                          />
                        </div>

                        <div className="sm:col-span-3 space-y-1.5">
                          <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block">
                            {t("Port")} <span className="text-rose-500">*</span>
                          </label>
                          <Input
                            type="number"
                            name="port"
                            value={smtpConfig.port}
                            onChange={handleSmtpChange}
                            placeholder="465"
                            className="h-9 text-xs"
                            required
                          />
                        </div>

                        <div className="sm:col-span-3 space-y-1.5">
                          <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block">
                            {t("Encryption")}
                          </label>
                          <Select
                            name="encryption"
                            value={smtpConfig.encryption}
                            onChange={handleSmtpChange}
                            className="h-9 text-xs"
                          >
                            <option value="ssl">{t("SSL (Port 465)")}</option>
                            <option value="tls">{t("TLS (Port 587)")}</option>
                            <option value="none">{t("None")}</option>
                          </Select>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block">
                            {t("SMTP Username / Account")} <span className="text-rose-500">*</span>
                          </label>
                          <Input
                            type="text"
                            name="username"
                            value={smtpConfig.username}
                            onChange={handleSmtpChange}
                            placeholder={t("user@example.com")}
                            className="h-9 text-xs"
                            required
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block">
                            {t("SMTP Password")} <span className="text-rose-500">*</span>
                          </label>
                          <Input
                            type="password"
                            name="password"
                            value={smtpConfig.password}
                            onChange={handleSmtpChange}
                            placeholder="••••••••"
                            className="h-9 text-xs"
                            required
                          />
                        </div>
                      </div>
                    </div>

                    {/* Sender Identity Details */}
                    <div className="space-y-4 pt-4 border-t border-neutral-200/80 dark:border-neutral-800">
                      <div className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 uppercase tracking-wider">
                        {t("Sender Identity")}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block">
                            {t("Sender Name (From Name)")} <span className="text-rose-500">*</span>
                          </label>
                          <Input
                            type="text"
                            name="from_name"
                            value={smtpConfig.from_name}
                            onChange={handleSmtpChange}
                            placeholder={t("e.g. SAR Workforce")}
                            className="h-9 text-xs"
                            required
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block">
                            {t("Sender Email (From Email)")} <span className="text-rose-500">*</span>
                          </label>
                          <Input
                            type="email"
                            name="from_email"
                            value={smtpConfig.from_email}
                            onChange={handleSmtpChange}
                            placeholder={t("noreply@example.com")}
                            className="h-9 text-xs"
                            required
                          />
                        </div>
                      </div>
                    </div>

                    {/* Footer Actions */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-neutral-200/80 dark:border-neutral-800">
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={handleSmtpTestConnection}
                          disabled={smtpTesting}
                          className="h-9 text-xs font-medium border-neutral-200 dark:border-neutral-800"
                        >
                          <Activity className={cn("h-3.5 w-3.5 mr-1.5", smtpTesting && "animate-spin")} />
                          <span>{smtpTesting ? 'Testing Connection...' : 'Test Connection'}</span>
                        </Button>

                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setShowTestModal(true)}
                          className="h-9 text-xs font-medium border-neutral-200 dark:border-neutral-800"
                        >
                          <Send className="h-3.5 w-3.5 mr-1.5 text-blue-600" />
                          <span>{t("Send Test Email")}</span>
                        </Button>
                      </div>

                      <Button
                        type="submit"
                        disabled={smtpSaving}
                        className="h-9 px-4 gap-2 text-xs font-medium bg-neutral-900 hover:bg-neutral-800 text-white shadow-xs"
                      >
                        <Save className="h-3.5 w-3.5" />
                        <span>{smtpSaving ? 'Saving...' : 'Save SMTP Settings'}</span>
                      </Button>
                    </div>

                  </form>
                )}
              </CardContent>
            </Card>
          )}

        </div>
      </div>

      {/* Test Email Modal (Shadcn Dialog) */}
      {showTestModal && (
        <Dialog open={showTestModal} onOpenChange={setShowTestModal}>
          <div className="space-y-4">
            <DialogHeader>
              <div className="flex items-center gap-2">
                <Send className="h-4.5 w-4.5 text-blue-600" />
                <DialogTitle className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                  {t("Send Test Email")}
                </DialogTitle>
              </div>
              <DialogDescription className="text-xs text-neutral-500">
                {t("Send a live test message to verify that your configured SMTP mail server is sending out emails correctly.")}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block">
                {t("Recipient Email *")}
              </label>
              <Input
                type="email"
                required
                value={testEmail}
                onChange={(e) => setTestEmail(e.target.value)}
                placeholder={t("recipient@example.com")}
                className="h-9 text-xs"
              />
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowTestModal(false)}
                className="h-8.5 px-3 text-xs"
              >
                {t("Cancel")}
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleSmtpSendTestEmail}
                disabled={smtpSendingTest}
                className="h-8.5 px-4 gap-1.5 text-xs bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-white dark:text-neutral-900"
              >
                <Send className="h-3 w-3" />
                <span>{smtpSendingTest ? t("Sending...") : t("Send Test")}</span>
              </Button>
            </DialogFooter>
          </div>
        </Dialog>
      )}

    </div>
  );
};

export default SettingsPage;
