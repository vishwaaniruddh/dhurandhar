import React, { useState, useEffect, useMemo } from 'react';
import { 
  Users, 
  Building2, 
  Building,
  Mail, 
  Phone, 
  MapPin, 
  Search, 
  Filter, 
  Download, 
  RotateCw, 
  Copy, 
  Check, 
  ExternalLink, 
  MoreVertical, 
  X, 
  Eye,
  Briefcase,
  UserCheck,
  Globe,
  Sparkles,
  Plus,
  Trash2,
  Edit2,
  Star,
  DollarSign,
  Layers,
  ArrowUpRight,
  Tag,
  ChevronRight,
  TrendingUp,
  AlertCircle
} from 'lucide-react';
import { apiBaseUrl, crmFetch } from '../utils/env.js';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/NotificationContext';
import { cn } from '../utils/cn';
import { SparklineSvg } from '../features/superadmin/components/ExecutiveCharts';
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
  DialogFooter
} from '../components/ui';
import { useI18n } from '../i18n/I18nContext';

// Deterministic pastel avatar background generator
const avatarColors = [
  'bg-blue-600 text-white',
  'bg-emerald-600 text-white',
  'bg-violet-600 text-white',
  'bg-amber-600 text-white',
  'bg-rose-600 text-white',
  'bg-indigo-600 text-white',
  'bg-cyan-600 text-white',
  'bg-teal-600 text-white',
];

const getAvatarColor = (name = '') => {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  const index = Math.abs(hash) % avatarColors.length;
  return avatarColors[index];
};

const getInitials = (name) => {
  if (!name) return 'CT';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

const Contacts = () => {
  const { t: _t } = useI18n();
  const { user } = useAuth();
  const toast = useToast();
  const isSuperadmin = user?.role === 'Superadmin';
  const currencySymbol = '₹';

  // Navigation tab: 'contacts' | 'accounts'
  const [activeTab, setActiveTab] = useState('contacts');

  // Core Data States
  const [contacts, setContacts] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Filters & Sorting
  const [searchTerm, setSearchTerm] = useState('');
  const [contactStatusFilter, setContactStatusFilter] = useState('ALL');
  const [accountStatusFilter, setAccountStatusFilter] = useState('ALL');
  const [companyFilter, setCompanyFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState('name-asc');
  
  // Modals & Details
  const [selectedContact, setSelectedContact] = useState(null);
  const [selectedAccount, setSelectedAccount] = useState(null);
  const [isContactModalOpen, setIsContactModalOpen] = useState(false);
  const [editingContact, setEditingContact] = useState(null);
  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState(null);
  const [copiedId, setCopiedId] = useState(null);

  // Form states for Contact modal
  const [contactForm, setContactForm] = useState({
    first_name: '',
    last_name: '',
    email: '',
    phone: '',
    job_title: '',
    department: '',
    account_id: '',
    is_primary_contact: false,
    lead_source: 'Manual',
    status: 'Active',
    notes: ''
  });

  // Form states for Account modal
  const [accountForm, setAccountForm] = useState({
    name: '',
    industry: 'Technology',
    website: '',
    phone: '',
    email: '',
    address: '',
    city: '',
    state: '',
    country: 'India',
    annual_revenue: '',
    employee_count: '11-50',
    status: 'Prospect'
  });

  // Fetch both Contacts and Accounts
  const fetchData = async (isManualRefresh = false) => {
    if (isManualRefresh) setRefreshing(true);
    else setLoading(true);

    try {
      const [conRes, accRes] = await Promise.all([
        crmFetch(`${apiBaseUrl}/contacts`).then(r => r.json()).catch(() => ({ success: false })),
        crmFetch(`${apiBaseUrl}/accounts`).then(r => r.json()).catch(() => ({ success: false }))
      ]);

      if (conRes.success && Array.isArray(conRes.data)) {
        setContacts(conRes.data);
      } else {
        // Fallback demo contacts if clean install without seed
        setContacts([]);
      }

      if (accRes.success && Array.isArray(accRes.data)) {
        setAccounts(accRes.data);
      } else {
        setAccounts([]);
      }

      if (isManualRefresh) {
        toast.success(_t("Contacts & Accounts updated"));
      }
    } catch (err) {
      console.error('Error fetching directory data:', err);
      toast.error(_t("Failed to load directory"));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  // Compute key metric KPIs across Contacts & Accounts
  const stats = useMemo(() => {
    const totalContacts = contacts.length;
    const totalAccounts = accounts.length;
    const withEmail = contacts.filter(c => c.email && c.email.includes('@')).length;
    const withPhone = contacts.filter(c => c.phone && c.phone.length >= 7).length;
    const totalPipelineValue = accounts.reduce((acc, a) => acc + (parseFloat(a.total_deal_value) || 0), 0);
    const primaryContactsCount = contacts.filter(c => c.is_primary_contact).length;

    return {
      totalContacts,
      totalAccounts,
      withEmail,
      withPhone,
      totalPipelineValue,
      primaryContactsCount
    };
  }, [contacts, accounts]);

  // Unique companies list for contacts filter
  const companiesList = useMemo(() => {
    const set = new Set();
    contacts.forEach(c => {
      if (c.company_name) set.add(c.company_name);
    });
    return Array.from(set).sort();
  }, [contacts]);

  // Filtered & sorted contacts
  const filteredContacts = useMemo(() => {
    let result = contacts.filter(c => {
      const query = searchTerm.toLowerCase().trim();
      const matchesSearch = 
        !query ||
        (c.full_name || '').toLowerCase().includes(query) ||
        (c.first_name || '').toLowerCase().includes(query) ||
        (c.last_name || '').toLowerCase().includes(query) ||
        (c.email || '').toLowerCase().includes(query) ||
        (c.phone || '').toLowerCase().includes(query) ||
        (c.company_name || '').toLowerCase().includes(query) ||
        (c.job_title || '').toLowerCase().includes(query);

      const matchesStatus = 
        contactStatusFilter === 'ALL' || c.status === contactStatusFilter;

      const matchesCompany = 
        companyFilter === 'ALL' || c.company_name === companyFilter;

      return matchesSearch && matchesStatus && matchesCompany;
    });

    result.sort((a, b) => {
      if (sortBy === 'name-asc') return (a.full_name || a.first_name || '').localeCompare(b.full_name || b.first_name || '');
      if (sortBy === 'name-desc') return (b.full_name || b.first_name || '').localeCompare(a.full_name || a.first_name || '');
      if (sortBy === 'company-asc') return (a.company_name || '').localeCompare(b.company_name || '');
      return 0;
    });

    return result;
  }, [contacts, searchTerm, contactStatusFilter, companyFilter, sortBy]);

  // Filtered & sorted accounts
  const filteredAccounts = useMemo(() => {
    let result = accounts.filter(a => {
      const query = searchTerm.toLowerCase().trim();
      const matchesSearch = 
        !query ||
        (a.name || '').toLowerCase().includes(query) ||
        (a.industry || '').toLowerCase().includes(query) ||
        (a.city || '').toLowerCase().includes(query) ||
        (a.email || '').toLowerCase().includes(query) ||
        (a.phone || '').toLowerCase().includes(query);

      const matchesStatus = 
        accountStatusFilter === 'ALL' || a.status === accountStatusFilter;

      return matchesSearch && matchesStatus;
    });

    result.sort((a, b) => {
      if (sortBy === 'name-asc') return (a.name || '').localeCompare(b.name || '');
      if (sortBy === 'name-desc') return (b.name || '').localeCompare(a.name || '');
      if (sortBy === 'value-desc') return (parseFloat(b.total_deal_value) || 0) - (parseFloat(a.total_deal_value) || 0);
      return 0;
    });

    return result;
  }, [accounts, searchTerm, accountStatusFilter, sortBy]);

  // Copy helper
  const handleCopy = (text, id, label = 'Copied') => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    toast.success(`${label} copied to clipboard`);
    setTimeout(() => setCopiedId(null), 2000);
  };

  // Export CSV based on active tab
  const handleExportCSV = () => {
    if (activeTab === 'contacts') {
      if (filteredContacts.length === 0) {
        toast.warning(_t("No contacts available to export"));
        return;
      }
      const headers = ['#', 'Name', 'Job Title', 'Email', 'Phone', 'Company', 'Primary Contact', 'Status', 'Lead Source'];
      const rows = filteredContacts.map((c, i) => [
        i + 1,
        `"${(c.full_name || `${c.first_name} ${c.last_name || ''}`).replace(/"/g, '""')}"`,
        `"${(c.job_title || '').replace(/"/g, '""')}"`,
        `"${(c.email || '').replace(/"/g, '""')}"`,
        `"${(c.phone || '').replace(/"/g, '""')}"`,
        `"${(c.company_name || '').replace(/"/g, '""')}"`,
        c.is_primary_contact ? 'Yes' : 'No',
        c.status || 'Active',
        `"${(c.lead_source || '').replace(/"/g, '""')}"`
      ]);

      const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
      const encodedUri = encodeURI(csvContent);
      const link = document.createElement('a');
      link.setAttribute('href', encodedUri);
      link.setAttribute('download', `contacts-export-${new Date().toISOString().slice(0, 10)}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      toast.success(_t("Contacts exported to CSV"));
    } else {
      if (filteredAccounts.length === 0) {
        toast.warning(_t("No accounts available to export"));
        return;
      }
      const headers = ['#', 'Company Name', 'Industry', 'Website', 'Phone', 'Email', 'City', 'Contacts Count', 'Deals Count', 'Total Deal Value', 'Status'];
      const rows = filteredAccounts.map((a, i) => [
        i + 1,
        `"${(a.name || '').replace(/"/g, '""')}"`,
        `"${(a.industry || '').replace(/"/g, '""')}"`,
        `"${(a.website || '').replace(/"/g, '""')}"`,
        `"${(a.phone || '').replace(/"/g, '""')}"`,
        `"${(a.email || '').replace(/"/g, '""')}"`,
        `"${(a.city || '').replace(/"/g, '""')}"`,
        a.contacts_count || 0,
        a.deals_count || 0,
        a.total_deal_value || 0,
        a.status || 'Prospect'
      ]);

      const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
      const encodedUri = encodeURI(csvContent);
      const link = document.createElement('a');
      link.setAttribute('href', encodedUri);
      link.setAttribute('download', `accounts-export-${new Date().toISOString().slice(0, 10)}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      toast.success(_t("Accounts exported to CSV"));
    }
  };

  // Open Contact modal for Create or Edit
  const handleOpenContactModal = (contact = null) => {
    if (contact) {
      setEditingContact(contact);
      setContactForm({
        first_name: contact.first_name || '',
        last_name: contact.last_name || '',
        email: contact.email || '',
        phone: contact.phone || '',
        job_title: contact.job_title || '',
        department: contact.department || '',
        account_id: contact.account_id ? String(contact.account_id) : '',
        is_primary_contact: !!contact.is_primary_contact,
        lead_source: contact.lead_source || 'Manual',
        status: contact.status || 'Active',
        notes: contact.notes || ''
      });
    } else {
      setEditingContact(null);
      setContactForm({
        first_name: '',
        last_name: '',
        email: '',
        phone: '',
        job_title: '',
        department: '',
        account_id: accounts.length > 0 ? String(accounts[0].id) : '',
        is_primary_contact: false,
        lead_source: 'Manual',
        status: 'Active',
        notes: ''
      });
    }
    setIsContactModalOpen(true);
  };

  // Save Contact (Create or Edit)
  const handleSaveContact = async (e) => {
    e.preventDefault();
    if (!contactForm.first_name.trim()) {
      toast.warning(_t("First name is required"));
      return;
    }

    const payload = {
      ...contactForm,
      account_id: contactForm.account_id ? parseInt(contactForm.account_id) : null
    };

    try {
      const url = editingContact 
        ? `${apiBaseUrl}/contacts?id=${editingContact.id}` 
        : `${apiBaseUrl}/contacts`;
      const method = editingContact ? 'PUT' : 'POST';

      const res = await crmFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();

      if (data.success) {
        toast.success(editingContact ? 'Contact updated' : 'Contact created');
        setIsContactModalOpen(false);
        fetchData();
      } else {
        toast.error(data.error || 'Failed to save contact');
      }
    } catch (err) {
      console.error('Error saving contact:', err);
      toast.error(_t("Network error saving contact"));
    }
  };

  // Delete Contact
  const handleDeleteContact = async (id, name) => {
    if (!confirm(`Are you sure you want to remove contact "${name}"?`)) return;
    try {
      const res = await crmFetch(`${apiBaseUrl}/contacts?id=${id}`, {
        method: 'DELETE'
      });
      const data = await res.json();
      if (data.success) {
        toast.success(_t("Contact deleted"));
        fetchData();
        if (selectedContact?.id === id) setSelectedContact(null);
      } else {
        toast.error(data.error || 'Failed to delete contact');
      }
    } catch (err) {
      console.error('Error deleting contact:', err);
      toast.error(_t("Network error deleting contact"));
    }
  };

  // Open Account modal for Create or Edit
  const handleOpenAccountModal = (account = null) => {
    if (account) {
      setEditingAccount(account);
      setAccountForm({
        name: account.name || '',
        industry: account.industry || 'Technology',
        website: account.website || '',
        phone: account.phone || '',
        email: account.email || '',
        address: account.address || '',
        city: account.city || '',
        state: account.state || '',
        country: account.country || 'India',
        annual_revenue: account.annual_revenue ? String(account.annual_revenue) : '',
        employee_count: account.employee_count || '11-50',
        status: account.status || 'Prospect'
      });
    } else {
      setEditingAccount(null);
      setAccountForm({
        name: '',
        industry: 'Technology',
        website: '',
        phone: '',
        email: '',
        address: '',
        city: '',
        state: '',
        country: 'India',
        annual_revenue: '',
        employee_count: '11-50',
        status: 'Prospect'
      });
    }
    setIsAccountModalOpen(true);
  };

  // Save Account (Create or Edit)
  const handleSaveAccount = async (e) => {
    e.preventDefault();
    if (!accountForm.name.trim()) {
      toast.warning(_t("Account / Company name is required"));
      return;
    }

    const payload = {
      ...accountForm,
      annual_revenue: accountForm.annual_revenue ? parseFloat(accountForm.annual_revenue) : 0
    };

    try {
      const url = editingAccount 
        ? `${apiBaseUrl}/accounts?id=${editingAccount.id}` 
        : `${apiBaseUrl}/accounts`;
      const method = editingAccount ? 'PUT' : 'POST';

      const res = await crmFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();

      if (data.success) {
        toast.success(editingAccount ? 'Account updated' : 'Account created');
        setIsAccountModalOpen(false);
        fetchData();
      } else {
        toast.error(data.error || 'Failed to save account');
      }
    } catch (err) {
      console.error('Error saving account:', err);
      toast.error(_t("Network error saving account"));
    }
  };

  // Delete Account
  const handleDeleteAccount = async (id, name) => {
    if (!confirm(`Are you sure you want to remove account "${name}"? Linked contacts and deals will be unlinked.`)) return;
    try {
      const res = await crmFetch(`${apiBaseUrl}/accounts?id=${id}`, {
        method: 'DELETE'
      });
      const data = await res.json();
      if (data.success) {
        toast.success(_t("Account removed"));
        fetchData();
        if (selectedAccount?.id === id) setSelectedAccount(null);
      } else {
        toast.error(data.error || 'Failed to delete account');
      }
    } catch (err) {
      console.error('Error deleting account:', err);
      toast.error(_t("Network error deleting account"));
    }
  };

  const getStatusBadgeClass = (status) => {
    switch (status) {
      case 'Active':
      case 'Customer':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800';
      case 'Prospect':
        return 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800';
      case 'Partner':
        return 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800';
      case 'Inactive':
        return 'bg-neutral-100 text-neutral-600 border-neutral-200 dark:bg-neutral-800 dark:text-neutral-400 dark:border-neutral-700';
      default:
        return 'bg-neutral-100 text-neutral-700 border-neutral-200 dark:bg-neutral-800 dark:text-neutral-300 dark:border-neutral-700';
    }
  };

  return (
    <div className="space-y-6 pb-12">
      
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
              {_t("Accounts & Contacts Directory")}
            </h1>
            <Badge variant="outline" className="font-mono text-xs px-2 py-0.5 border-neutral-200 dark:border-neutral-800">
              {activeTab === 'contacts' ? `${stats.totalContacts} Contacts` : `${stats.totalAccounts} Companies`}
            </Badge>
          </div>
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            {_t("Relational CRM hub managing B2B corporate accounts, executive stakeholders, and converted deal associations.")}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Button
            variant="outline"
            size="sm"
            onClick={() => fetchData(true)}
            disabled={refreshing || loading}
            className="h-9 px-3 gap-1.5 text-xs font-medium border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
          >
            <RotateCw className={cn("h-3.5 w-3.5", (refreshing || loading) && "animate-spin")} />
            <span>{_t("Refresh")}</span>
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handleExportCSV}
            className="h-9 px-3 gap-1.5 text-xs font-medium border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{_t("Export CSV")}</span>
          </Button>

          {activeTab === 'contacts' ? (
            <Button
              size="sm"
              onClick={() => handleOpenContactModal()}
              className="h-9 px-3 gap-1.5 text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white cursor-pointer shadow-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{_t("Add Contact")}</span>
            </Button>
          ) : (
            <Button
              size="sm"
              onClick={() => handleOpenAccountModal()}
              className="h-9 px-3 gap-1.5 text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white cursor-pointer shadow-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{_t("Add Company")}</span>
            </Button>
          )}
        </div>
      </div>

      {/* Top 4 KPI Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-xs flex items-center justify-between gap-3">
          <div className="space-y-1">
            <span className="font-headline text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
              {_t("Total Contacts")}
            </span>
            <div className="font-headline text-2xl font-extrabold tracking-tight text-slate-900 tabular-nums">
              {stats.totalContacts}
            </div>
            <p className="text-[11px] text-slate-500">{stats.primaryContactsCount} {_t("Decision Makers")}</p>
          </div>
          <SparklineSvg points={[20, 26, 28, 35, 38, 42, Math.max(stats.totalContacts, 5)]} color="#2563EB" />
        </div>

        <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-xs flex items-center justify-between gap-3">
          <div className="space-y-1">
            <span className="font-headline text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
              {_t("Corporate Accounts")}
            </span>
            <div className="font-headline text-2xl font-extrabold tracking-tight text-slate-900 tabular-nums">
              {stats.totalAccounts}
            </div>
            <p className="text-[11px] text-slate-500">{_t("Business entities")}</p>
          </div>
          <SparklineSvg points={[8, 10, 14, 15, 19, 21, Math.max(stats.totalAccounts, 4)]} color="#7C3AED" />
        </div>

        <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-xs flex items-center justify-between gap-3">
          <div className="space-y-1">
            <span className="font-headline text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
              {_t("Account Pipeline")}
            </span>
            <div className="font-headline text-2xl font-extrabold tracking-tight text-emerald-600 tabular-nums">
              {currencySymbol}{stats.totalPipelineValue.toLocaleString()}
            </div>
            <p className="text-[11px] text-slate-500">{_t("Deal volume linked")}</p>
          </div>
          <SparklineSvg points={[12, 19, 24, 21, 31, 39, 44]} color="#059669" />
        </div>

        <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-xs flex items-center justify-between gap-3">
          <div className="space-y-1">
            <span className="font-headline text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
              {_t("Reachability")}
            </span>
            <div className="font-headline text-2xl font-extrabold tracking-tight text-amber-600 tabular-nums">
              {stats.withEmail} / {stats.withPhone}
            </div>
            <p className="text-[11px] text-slate-500">{_t("Verified Email / Phone")}</p>
          </div>
          <SparklineSvg points={[14, 17, 19, 22, 24, 28, Math.max(stats.withEmail, 4)]} color="#D97706" />
        </div>
      </div>

      {/* Main Tab Switcher & Navigation */}
      <div className="flex items-center gap-2 border-b border-neutral-200 dark:border-neutral-800 pb-2">
        <button
          type="button"
          onClick={() => { setActiveTab('contacts'); setSearchTerm(''); }}
          className={cn(
            "flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all cursor-pointer",
            activeTab === 'contacts'
              ? "bg-blue-600 text-white shadow-xs"
              : "text-neutral-600 hover:text-neutral-900 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:text-neutral-100 dark:hover:bg-neutral-800"
          )}
        >
          <Users className="h-4 w-4" />
          <span>{_t("Contacts & Stakeholders")}</span>
          <span className={cn(
            "text-xs px-2 py-0.5 rounded-full font-mono",
            activeTab === 'contacts' ? "bg-blue-700/60 text-white" : "bg-neutral-200 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300"
          )}>
            {contacts.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => { setActiveTab('accounts'); setSearchTerm(''); }}
          className={cn(
            "flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all cursor-pointer",
            activeTab === 'accounts'
              ? "bg-blue-600 text-white shadow-xs"
              : "text-neutral-600 hover:text-neutral-900 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:text-neutral-100 dark:hover:bg-neutral-800"
          )}
        >
          <Building2 className="h-4 w-4" />
          <span>{_t("Companies & Accounts")}</span>
          <span className={cn(
            "text-xs px-2 py-0.5 rounded-full font-mono",
            activeTab === 'accounts' ? "bg-blue-700/60 text-white" : "bg-neutral-200 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300"
          )}>
            {accounts.length}
          </span>
        </button>
      </div>

      {/* TAB 1: CONTACTS DIRECTORY */}
      {activeTab === 'contacts' && (
        <Card className="border-neutral-200/80 dark:border-neutral-800 shadow-xs overflow-hidden">
          
          {/* Contacts Filter Toolbar */}
          <div className="p-4 border-b border-neutral-200/80 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-900/30">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              
              {/* Search */}
              <div className="relative flex-1 max-w-md">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-neutral-400" />
                <Input
                  type="text"
                  placeholder={_t("Search contact by name, email, phone, title, company...")}
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="pl-9 pr-8 h-9 text-xs bg-white dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800 rounded-lg"
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {/* Filters */}
              <div className="flex items-center gap-2.5 flex-wrap">
                {/* Company Filter */}
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-neutral-500 font-medium">{_t("Company:")}</span>
                  <select
                    value={companyFilter}
                    onChange={(e) => setCompanyFilter(e.target.value)}
                    className="h-9 px-2.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 text-xs text-neutral-800 dark:text-neutral-200 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                  >
                    <option value="ALL">{_t("All Companies")}</option>
                    {companiesList.map(comp => (
                      <option key={comp} value={comp}>{comp}</option>
                    ))}
                  </select>
                </div>

                {/* Status Filter */}
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-neutral-500 font-medium">{_t("Status:")}</span>
                  <select
                    value={contactStatusFilter}
                    onChange={(e) => setContactStatusFilter(e.target.value)}
                    className="h-9 px-2.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 text-xs text-neutral-800 dark:text-neutral-200 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                  >
                    <option value="ALL">{_t("All Status")}</option>
                    <option value="Active">{_t("Active")}</option>
                    <option value="Inactive">{_t("Inactive")}</option>
                  </select>
                </div>

                {/* Sort */}
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-neutral-500 font-medium">{_t("Sort:")}</span>
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value)}
                    className="h-9 px-2.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 text-xs text-neutral-800 dark:text-neutral-200 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                  >
                    <option value="name-asc">{_t("Name (A-Z)")}</option>
                    <option value="name-desc">{_t("Name (Z-A)")}</option>
                    <option value="company-asc">{_t("Company")}</option>
                  </select>
                </div>
              </div>

            </div>
          </div>

          {/* Contacts Table */}
          <div className="relative overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-neutral-50/75 dark:bg-neutral-900/50 hover:bg-neutral-50/75">
                  <TableHead className="w-12 text-center font-mono">#</TableHead>
                  <TableHead>{_t("Contact Profile")}</TableHead>
                  <TableHead>{_t("Associated Company")}</TableHead>
                  <TableHead>{_t("Email Address")}</TableHead>
                  <TableHead>{_t("Direct Phone")}</TableHead>
                  <TableHead>{_t("Lead Source")}</TableHead>
                  <TableHead>{_t("Status")}</TableHead>
                  <TableHead className="text-right w-28">{_t("Actions")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={8} className="h-44 text-center">
                      <div className="flex flex-col items-center justify-center gap-2">
                        <RotateCw className="h-6 w-6 animate-spin text-neutral-400" />
                        <span className="text-xs text-neutral-500">{_t("Loading contacts directory...")}</span>
                      </div>
                    </TableCell>
                  </TableRow>
                ) : filteredContacts.length > 0 ? (
                  filteredContacts.map((c, i) => (
                    <TableRow 
                      key={c.id || i}
                      className="hover:bg-neutral-50/80 dark:hover:bg-neutral-900/40 transition-colors group cursor-pointer"
                      onClick={() => setSelectedContact(c)}
                    >
                      {/* Index */}
                      <TableCell className="text-center font-mono text-xs text-neutral-400" onClick={(e) => e.stopPropagation()}>
                        {i + 1}
                      </TableCell>

                      {/* Profile */}
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <div className={cn(
                            "h-9 w-9 rounded-full flex items-center justify-center font-semibold text-xs shrink-0 shadow-xs ring-1 ring-black/5 dark:ring-white/10",
                            getAvatarColor(c.full_name || c.first_name)
                          )}>
                            {getInitials(c.full_name || c.first_name)}
                          </div>
                          <div>
                            <div className="font-semibold text-xs text-neutral-900 dark:text-neutral-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors flex items-center gap-1.5">
                              <span>{c.full_name || `${c.first_name} ${c.last_name || ''}`}</span>
                              {c.is_primary_contact && (
                                <span title={_t("Primary Decision Maker")} className="inline-flex items-center text-amber-500">
                                  <Star className="h-3 w-3 fill-amber-400" />
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-neutral-500">
                              {c.job_title || 'Stakeholder'} {c.department ? `• ${c.department}` : ''}
                            </div>
                          </div>
                        </div>
                      </TableCell>

                      {/* Associated Company */}
                      <TableCell>
                        {c.company_name ? (
                          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-800 dark:text-neutral-200 bg-neutral-100 dark:bg-neutral-800 px-2.5 py-1 rounded-md border border-neutral-200/60 dark:border-neutral-700/60">
                            <Building2 className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                            <span>{c.company_name}</span>
                          </div>
                        ) : (
                          <span className="text-neutral-400 text-xs italic">{_t("Unassigned")}</span>
                        )}
                      </TableCell>

                      {/* Email */}
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        {c.email ? (
                          <div className="flex items-center gap-2">
                            <a 
                              href={`mailto:${c.email}`}
                              className="text-xs text-neutral-700 dark:text-neutral-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors flex items-center gap-1.5"
                            >
                              <Mail className="h-3.5 w-3.5 text-neutral-400 shrink-0" />
                              <span className="truncate max-w-[170px]">{c.email}</span>
                            </a>
                            <button
                              type="button"
                              onClick={() => handleCopy(c.email, `ct-email-${c.id}`, 'Email')}
                              title={_t("Copy email")}
                              className="opacity-0 group-hover:opacity-100 h-6 w-6 rounded flex items-center justify-center text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-all cursor-pointer"
                            >
                              {copiedId === `ct-email-${c.id}` ? (
                                <Check className="h-3 w-3 text-emerald-600" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                            </button>
                          </div>
                        ) : (
                          <span className="text-neutral-400 text-xs">—</span>
                        )}
                      </TableCell>

                      {/* Phone */}
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        {c.phone ? (
                          <div className="flex items-center gap-2">
                            <a 
                              href={`tel:${c.phone}`}
                              className="text-xs text-neutral-700 dark:text-neutral-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors inline-flex items-center gap-1.5"
                            >
                              <Phone className="h-3.5 w-3.5 text-neutral-400 shrink-0" />
                              <span>{c.phone}</span>
                            </a>
                            <button
                              type="button"
                              onClick={() => handleCopy(c.phone, `ct-phone-${c.id}`, 'Phone')}
                              title={_t("Copy phone")}
                              className="opacity-0 group-hover:opacity-100 h-6 w-6 rounded flex items-center justify-center text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-all cursor-pointer"
                            >
                              {copiedId === `ct-phone-${c.id}` ? (
                                <Check className="h-3 w-3 text-emerald-600" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                            </button>
                          </div>
                        ) : (
                          <span className="text-neutral-400 text-xs">—</span>
                        )}
                      </TableCell>

                      {/* Lead Source */}
                      <TableCell>
                        <span className="text-xs text-neutral-600 dark:text-neutral-400">
                          {c.lead_source || 'Direct'}
                        </span>
                      </TableCell>

                      {/* Status */}
                      <TableCell>
                        <span className={cn(
                          "inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border",
                          getStatusBadgeClass(c.status || 'Active')
                        )}>
                          {c.status || 'Active'}
                        </span>
                      </TableCell>

                      {/* Actions */}
                      <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => setSelectedContact(c)}
                            title={_t("View Contact Details")}
                            className="h-8 w-8 text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg cursor-pointer"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => handleOpenContactModal(c)}
                            title={_t("Edit Contact")}
                            className="h-8 w-8 text-neutral-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-neutral-800 rounded-lg cursor-pointer"
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => handleDeleteContact(c.id, c.full_name || c.first_name)}
                            title={_t("Delete Contact")}
                            className="h-8 w-8 text-neutral-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-neutral-800 rounded-lg cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                ) : (
                  <TableRow>
                    <TableCell colSpan={8} className="h-44 text-center">
                      <div className="flex flex-col items-center justify-center gap-2">
                        <Users className="h-8 w-8 text-neutral-300 dark:text-neutral-700" />
                        <p className="text-sm font-medium text-neutral-700 dark:text-neutral-300">
                          {_t("No contacts found")}
                        </p>
                        <p className="text-xs text-neutral-500 max-w-sm">
                          {searchTerm 
                            ? `No results match "${searchTerm}". Try resetting search or company filter.`
                            : 'No contacts are currently recorded in the database.'}
                        </p>
                        <div className="flex items-center gap-2 mt-2">
                          {searchTerm && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setSearchTerm('');
                                setContactStatusFilter('ALL');
                                setCompanyFilter('ALL');
                              }}
                              className="h-8 text-xs border-neutral-200 dark:border-neutral-800 cursor-pointer"
                            >
                              {_t("Clear Filters")}
                            </Button>
                          )}
                          <Button
                            size="sm"
                            onClick={() => handleOpenContactModal()}
                            className="h-8 text-xs bg-blue-600 text-white cursor-pointer"
                          >
                            <Plus className="h-3 w-3 mr-1" />
                            {_t("Create First Contact")}
                          </Button>
                        </div>
                      </div>
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>

          {/* Table Footer */}
          <div className="p-4 border-t border-neutral-200/80 dark:border-neutral-800 bg-neutral-50/30 dark:bg-neutral-900/20 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-neutral-500">
            <div>
              {_t("Showing")} <span className="font-semibold text-neutral-700 dark:text-neutral-300">{filteredContacts.length}</span> {_t("of")} <span className="font-semibold text-neutral-700 dark:text-neutral-300">{contacts.length}</span> {_t("contacts")}
            </div>
            <div className="flex items-center gap-2 text-[11px] text-neutral-400">
              <Star className="h-3 w-3 fill-amber-400 text-amber-500 inline" /> {_t("indicates Primary Decision Maker")}
            </div>
          </div>

        </Card>
      )}

      {/* TAB 2: COMPANIES & ACCOUNTS DIRECTORY */}
      {activeTab === 'accounts' && (
        <Card className="border-neutral-200/80 dark:border-neutral-800 shadow-xs overflow-hidden">
          
          {/* Accounts Filter Toolbar */}
          <div className="p-4 border-b border-neutral-200/80 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-900/30">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              
              {/* Search */}
              <div className="relative flex-1 max-w-md">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-neutral-400" />
                <Input
                  type="text"
                  placeholder={_t("Search company by name, industry, city, email...")}
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="pl-9 pr-8 h-9 text-xs bg-white dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800 rounded-lg"
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {/* Filters */}
              <div className="flex items-center gap-2.5 flex-wrap">
                {/* Status Filter */}
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-neutral-500 font-medium">{_t("Status:")}</span>
                  <select
                    value={accountStatusFilter}
                    onChange={(e) => setAccountStatusFilter(e.target.value)}
                    className="h-9 px-2.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 text-xs text-neutral-800 dark:text-neutral-200 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                  >
                    <option value="ALL">{_t("All Status")}</option>
                    <option value="Prospect">{_t("Prospect")}</option>
                    <option value="Customer">{_t("Customer")}</option>
                    <option value="Partner">{_t("Partner")}</option>
                    <option value="Inactive">{_t("Inactive")}</option>
                  </select>
                </div>

                {/* Sort */}
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-neutral-500 font-medium">{_t("Sort:")}</span>
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value)}
                    className="h-9 px-2.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 text-xs text-neutral-800 dark:text-neutral-200 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                  >
                    <option value="name-asc">{_t("Company (A-Z)")}</option>
                    <option value="name-desc">{_t("Company (Z-A)")}</option>
                    <option value="value-desc">{_t("Highest Deal Value")}</option>
                  </select>
                </div>
              </div>

            </div>
          </div>

          {/* Accounts Table */}
          <div className="relative overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-neutral-50/75 dark:bg-neutral-900/50 hover:bg-neutral-50/75">
                  <TableHead className="w-12 text-center font-mono">#</TableHead>
                  <TableHead>{_t("Company / Account")}</TableHead>
                  <TableHead>{_t("Industry & Sector")}</TableHead>
                  <TableHead>{_t("Location")}</TableHead>
                  <TableHead className="text-center">{_t("Associated Contacts")}</TableHead>
                  <TableHead className="text-center">{_t("Deals Count")}</TableHead>
                  <TableHead className="text-right">{_t("Total Deal Value")}</TableHead>
                  <TableHead>{_t("Status")}</TableHead>
                  <TableHead className="text-right w-28">{_t("Actions")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={9} className="h-44 text-center">
                      <div className="flex flex-col items-center justify-center gap-2">
                        <RotateCw className="h-6 w-6 animate-spin text-neutral-400" />
                        <span className="text-xs text-neutral-500">{_t("Loading accounts directory...")}</span>
                      </div>
                    </TableCell>
                  </TableRow>
                ) : filteredAccounts.length > 0 ? (
                  filteredAccounts.map((a, i) => (
                    <TableRow 
                      key={a.id || i}
                      className="hover:bg-neutral-50/80 dark:hover:bg-neutral-900/40 transition-colors group cursor-pointer"
                      onClick={() => setSelectedAccount(a)}
                    >
                      {/* Index */}
                      <TableCell className="text-center font-mono text-xs text-neutral-400" onClick={(e) => e.stopPropagation()}>
                        {i + 1}
                      </TableCell>

                      {/* Account Name */}
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <div className={cn(
                            "h-9 w-9 rounded-xl flex items-center justify-center font-bold text-xs shrink-0 shadow-xs ring-1 ring-black/5 dark:ring-white/10",
                            getAvatarColor(a.name)
                          )}>
                            <Building2 className="h-4 w-4" />
                          </div>
                          <div>
                            <div className="font-semibold text-xs text-neutral-900 dark:text-neutral-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors flex items-center gap-1.5">
                              <span>{a.name}</span>
                              {a.website && (
                                <a 
                                  href={a.website.startsWith('http') ? a.website : `https://${a.website}`}
                                  target="_blank" 
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="text-neutral-400 hover:text-blue-600 inline-flex items-center"
                                  title={a.website}
                                >
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              )}
                            </div>
                            <div className="text-[11px] text-neutral-500">
                              {a.email || (a.phone ? `Tel: ${a.phone}` : 'Corporate Account')}
                            </div>
                          </div>
                        </div>
                      </TableCell>

                      {/* Industry */}
                      <TableCell>
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-neutral-100 text-neutral-800 dark:bg-neutral-800 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-700">
                          <Briefcase className="h-3 w-3 opacity-70" />
                          <span>{a.industry || 'General'}</span>
                        </span>
                      </TableCell>

                      {/* Location */}
                      <TableCell>
                        <div className="inline-flex items-center gap-1 text-xs text-neutral-600 dark:text-neutral-400">
                          <MapPin className="h-3.5 w-3.5 text-neutral-400 shrink-0" />
                          <span>{[a.city, a.state, a.country].filter(Boolean).join(', ') || 'Global'}</span>
                        </div>
                      </TableCell>

                      {/* Contacts Count */}
                      <TableCell className="text-center">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                          <Users className="h-3 w-3" />
                          <span>{a.contacts_count || 0}</span>
                        </span>
                      </TableCell>

                      {/* Deals Count */}
                      <TableCell className="text-center font-mono text-xs text-neutral-700 dark:text-neutral-300">
                        {a.deals_count || 0} {_t("deals")}
                      </TableCell>

                      {/* Total Value */}
                      <TableCell className="text-right font-semibold text-xs text-neutral-900 dark:text-neutral-100">
                        {currencySymbol}{parseFloat(a.total_deal_value || 0).toLocaleString()}
                      </TableCell>

                      {/* Status */}
                      <TableCell>
                        <span className={cn(
                          "inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border",
                          getStatusBadgeClass(a.status || 'Prospect')
                        )}>
                          {a.status || 'Prospect'}
                        </span>
                      </TableCell>

                      {/* Actions */}
                      <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => setSelectedAccount(a)}
                            title={_t("View Account Details")}
                            className="h-8 w-8 text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg cursor-pointer"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => handleOpenAccountModal(a)}
                            title={_t("Edit Account")}
                            className="h-8 w-8 text-neutral-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-neutral-800 rounded-lg cursor-pointer"
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => handleDeleteAccount(a.id, a.name)}
                            title={_t("Delete Account")}
                            className="h-8 w-8 text-neutral-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-neutral-800 rounded-lg cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                ) : (
                  <TableRow>
                    <TableCell colSpan={9} className="h-44 text-center">
                      <div className="flex flex-col items-center justify-center gap-2">
                        <Building2 className="h-8 w-8 text-neutral-300 dark:text-neutral-700" />
                        <p className="text-sm font-medium text-neutral-700 dark:text-neutral-300">
                          {_t("No company accounts found")}
                        </p>
                        <p className="text-xs text-neutral-500 max-w-sm">
                          {searchTerm 
                            ? `No results match "${searchTerm}". Try resetting search or status filters.`
                            : 'No corporate accounts recorded yet.'}
                        </p>
                        <div className="flex items-center gap-2 mt-2">
                          {searchTerm && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setSearchTerm('');
                                setAccountStatusFilter('ALL');
                              }}
                              className="h-8 text-xs border-neutral-200 dark:border-neutral-800 cursor-pointer"
                            >
                              {_t("Clear Filters")}
                            </Button>
                          )}
                          <Button
                            size="sm"
                            onClick={() => handleOpenAccountModal()}
                            className="h-8 text-xs bg-blue-600 text-white cursor-pointer"
                          >
                            <Plus className="h-3 w-3 mr-1" />
                            {_t("Create First Account")}
                          </Button>
                        </div>
                      </div>
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>

          {/* Table Footer */}
          <div className="p-4 border-t border-neutral-200/80 dark:border-neutral-800 bg-neutral-50/30 dark:bg-neutral-900/20 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-neutral-500">
            <div>
              {_t("Showing")} <span className="font-semibold text-neutral-700 dark:text-neutral-300">{filteredAccounts.length}</span> {_t("of")} <span className="font-semibold text-neutral-700 dark:text-neutral-300">{accounts.length}</span> {_t("companies")}
            </div>
            <div className="flex items-center gap-2 text-[11px] text-neutral-400">
              <span>{_t("Corporate accounts group all contacts and converted pipeline deals")}</span>
            </div>
          </div>

        </Card>
      )}

      {/* MODAL: ADD / EDIT CONTACT */}
      <Dialog open={isContactModalOpen} onOpenChange={setIsContactModalOpen}>
        <div className="space-y-4">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
              <UserCheck className="h-5 w-5 text-blue-600" />
              <span>{editingContact ? _t("Edit Contact Profile") : _t("Create New Contact")}</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-neutral-500">
              {_t("Enter stakeholder information and associate them with a corporate account.")}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveContact} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">
                  {_t("First Name")} <span className="text-rose-500">*</span>
                </label>
                <Input
                  required
                  placeholder={_t("e.g. Aniruddh")}
                  value={contactForm.first_name}
                  onChange={(e) => setContactForm({ ...contactForm, first_name: e.target.value })}
                  className="h-9 text-xs"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">
                  {_t("Last Name")}
                </label>
                <Input
                  placeholder={_t("e.g. Vishwakarma")}
                  value={contactForm.last_name}
                  onChange={(e) => setContactForm({ ...contactForm, last_name: e.target.value })}
                  className="h-9 text-xs"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">
                  {_t("Email Address")}
                </label>
                <Input
                  type="email"
                  placeholder={_t("contact@company.com")}
                  value={contactForm.email}
                  onChange={(e) => setContactForm({ ...contactForm, email: e.target.value })}
                  className="h-9 text-xs"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">
                  {_t("Phone / Mobile")}
                </label>
                <Input
                  placeholder="+91 9876543210"
                  value={contactForm.phone}
                  onChange={(e) => setContactForm({ ...contactForm, phone: e.target.value })}
                  className="h-9 text-xs"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">
                  {_t("Job Title")}
                </label>
                <Input
                  placeholder={_t("e.g. Chief Technology Officer")}
                  value={contactForm.job_title}
                  onChange={(e) => setContactForm({ ...contactForm, job_title: e.target.value })}
                  className="h-9 text-xs"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">
                  {_t("Department")}
                </label>
                <Input
                  placeholder={_t("e.g. Engineering / Procurement")}
                  value={contactForm.department}
                  onChange={(e) => setContactForm({ ...contactForm, department: e.target.value })}
                  className="h-9 text-xs"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">
                  {_t("Associated Company / Account")}
                </label>
                <select
                  value={contactForm.account_id}
                  onChange={(e) => setContactForm({ ...contactForm, account_id: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 text-xs text-neutral-800 dark:text-neutral-200 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                >
                  <option value="">{_t("-- No Company Association --")}</option>
                  {accounts.map(acc => (
                    <option key={acc.id} value={acc.id}>{acc.name} ({acc.industry || 'General'})</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">
                  {_t("Lead Source")}
                </label>
                <select
                  value={contactForm.lead_source}
                  onChange={(e) => setContactForm({ ...contactForm, lead_source: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 text-xs text-neutral-800 dark:text-neutral-200 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                >
                  <option value="Manual">{_t("Manual Entry")}</option>
                  <option value="Website">{_t("Website")}</option>
                  <option value="Referral">{_t("Referral")}</option>
                  <option value="LinkedIn">{_t("LinkedIn")}</option>
                  <option value="Cold Call">{_t("Cold Outreach")}</option>
                  <option value="Event">{_t("Conference / Event")}</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">
                  {_t("Contact Status")}
                </label>
                <select
                  value={contactForm.status}
                  onChange={(e) => setContactForm({ ...contactForm, status: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 text-xs text-neutral-800 dark:text-neutral-200 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                >
                  <option value="Active">{_t("Active")}</option>
                  <option value="Inactive">{_t("Inactive")}</option>
                </select>
              </div>

              <div className="sm:col-span-2 flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="primaryContactCheck"
                  checked={contactForm.is_primary_contact}
                  onChange={(e) => setContactForm({ ...contactForm, is_primary_contact: e.target.checked })}
                  className="h-4 w-4 rounded border-neutral-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                />
                <label htmlFor="primaryContactCheck" className="text-xs font-medium text-neutral-800 dark:text-neutral-200 cursor-pointer">
                  {_t("Mark as Primary Decision Maker for this Company")}
                </label>
              </div>

              <div className="sm:col-span-2">
                <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">
                  {_t("Notes & Context")}
                </label>
                <textarea
                  rows={2}
                  placeholder={_t("Key background, conversation notes, or requirements...")}
                  value={contactForm.notes}
                  onChange={(e) => setContactForm({ ...contactForm, notes: e.target.value })}
                  className="w-full p-2.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 text-xs text-neutral-800 dark:text-neutral-200 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                />
              </div>
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsContactModalOpen(false)}
                className="h-8.5 px-4 text-xs font-medium border-neutral-200 dark:border-neutral-800 cursor-pointer"
              >
                {_t("Cancel")}
              </Button>
              <Button
                type="submit"
                size="sm"
                className="h-8.5 px-4 text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
              >
                {editingContact ? _t("Save Changes") : _t("Create Contact")}
              </Button>
            </DialogFooter>
          </form>
        </div>
      </Dialog>

      {/* MODAL: ADD / EDIT ACCOUNT */}
      <Dialog open={isAccountModalOpen} onOpenChange={setIsAccountModalOpen}>
        <div className="space-y-4">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
              <Building2 className="h-5 w-5 text-blue-600" />
              <span>{editingAccount ? _t("Edit Company Account") : _t("Register New Company Account")}</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-neutral-500">
              {_t("Create an organization to track multi-stakeholder relationships and deal histories.")}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveAccount} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">
                  {_t("Company / Organization Name")} <span className="text-rose-500">*</span>
                </label>
                <Input
                  required
                  placeholder={_t("e.g. Acme Corp or Wayne Industries")}
                  value={accountForm.name}
                  onChange={(e) => setAccountForm({ ...accountForm, name: e.target.value })}
                  className="h-9 text-xs"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">
                  {_t("Industry / Sector")}
                </label>
                <select
                  value={accountForm.industry}
                  onChange={(e) => setAccountForm({ ...accountForm, industry: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 text-xs text-neutral-800 dark:text-neutral-200 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                >
                  <option value="Technology">{_t("Technology & SaaS")}</option>
                  <option value="Finance">{_t("Finance & Banking")}</option>
                  <option value="Healthcare">{_t("Healthcare & Pharma")}</option>
                  <option value="Real Estate">{_t("Real Estate & Construction")}</option>
                  <option value="Retail">{_t("Retail & E-commerce")}</option>
                  <option value="Manufacturing">{_t("Manufacturing & Industrial")}</option>
                  <option value="Logistics">{_t("Logistics & Supply Chain")}</option>
                  <option value="Education">{_t("Education & EdTech")}</option>
                  <option value="Other">{_t("Other")}</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">
                  {_t("Website URL")}
                </label>
                <Input
                  placeholder="https://acme.com"
                  value={accountForm.website}
                  onChange={(e) => setAccountForm({ ...accountForm, website: e.target.value })}
                  className="h-9 text-xs"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">
                  {_t("Corporate Phone")}
                </label>
                <Input
                  placeholder="+91 22 1234 5678"
                  value={accountForm.phone}
                  onChange={(e) => setAccountForm({ ...accountForm, phone: e.target.value })}
                  className="h-9 text-xs"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">
                  {_t("Corporate Email")}
                </label>
                <Input
                  type="email"
                  placeholder={_t("info@acme.com")}
                  value={accountForm.email}
                  onChange={(e) => setAccountForm({ ...accountForm, email: e.target.value })}
                  className="h-9 text-xs"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">
                  {_t("City")}
                </label>
                <Input
                  placeholder={_t("Mumbai")}
                  value={accountForm.city}
                  onChange={(e) => setAccountForm({ ...accountForm, city: e.target.value })}
                  className="h-9 text-xs"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">
                  {_t("State / Region")}
                </label>
                <Input
                  placeholder={_t("Maharashtra")}
                  value={accountForm.state}
                  onChange={(e) => setAccountForm({ ...accountForm, state: e.target.value })}
                  className="h-9 text-xs"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">
                  {_t("Estimated Annual Revenue (")}{currencySymbol})
                </label>
                <Input
                  type="number"
                  placeholder="e.g. 5000000"
                  value={accountForm.annual_revenue}
                  onChange={(e) => setAccountForm({ ...accountForm, annual_revenue: e.target.value })}
                  className="h-9 text-xs"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">
                  {_t("Account Status")}
                </label>
                <select
                  value={accountForm.status}
                  onChange={(e) => setAccountForm({ ...accountForm, status: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 text-xs text-neutral-800 dark:text-neutral-200 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                >
                  <option value="Prospect">{_t("Prospect")}</option>
                  <option value="Customer">{_t("Customer")}</option>
                  <option value="Partner">{_t("Partner")}</option>
                  <option value="Inactive">{_t("Inactive")}</option>
                </select>
              </div>
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsAccountModalOpen(false)}
                className="h-8.5 px-4 text-xs font-medium border-neutral-200 dark:border-neutral-800 cursor-pointer"
              >
                {_t("Cancel")}
              </Button>
              <Button
                type="submit"
                size="sm"
                className="h-8.5 px-4 text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
              >
                {editingAccount ? _t("Save Changes") : _t("Register Account")}
              </Button>
            </DialogFooter>
          </form>
        </div>
      </Dialog>

      {/* QUICK VIEW MODAL: CONTACT DETAILS */}
      {selectedContact && (
        <Dialog open={!!selectedContact} onOpenChange={() => setSelectedContact(null)}>
          <div className="space-y-5">
            <DialogHeader>
              <div className="flex items-center gap-3">
                <div className={cn(
                  "h-12 w-12 rounded-2xl flex items-center justify-center font-bold text-base shadow-sm ring-1 ring-black/5 dark:ring-white/10",
                  getAvatarColor(selectedContact.full_name || selectedContact.first_name)
                )}>
                  {getInitials(selectedContact.full_name || selectedContact.first_name)}
                </div>
                <div>
                  <DialogTitle className="text-lg font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
                    <span>{selectedContact.full_name || `${selectedContact.first_name} ${selectedContact.last_name || ''}`}</span>
                    {selectedContact.is_primary_contact && (
                      <span className="text-xs bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full font-medium flex items-center gap-1">
                        <Star className="h-3 w-3 fill-amber-500 text-amber-600" />
                        {_t("Primary Contact")}
                      </span>
                    )}
                  </DialogTitle>
                  <DialogDescription className="text-xs text-neutral-500 flex items-center gap-2 mt-0.5">
                    <span>{selectedContact.job_title || 'Executive'}</span>
                    <span>•</span>
                    <span className="font-medium text-neutral-700 dark:text-neutral-300">{selectedContact.company_name || 'Independent'}</span>
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>

            {/* Direct Actions */}
            <div className="grid grid-cols-2 gap-2.5">
              {selectedContact.email && (
                <Button
                  variant="outline"
                  size="sm"
                  asChild
                  className="h-9 gap-2 text-xs border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                >
                  <a href={`mailto:${selectedContact.email}`}>
                    <Mail className="h-3.5 w-3.5 text-blue-600" />
                    <span>{_t("Send Email")}</span>
                  </a>
                </Button>
              )}
              {selectedContact.phone && (
                <Button
                  variant="outline"
                  size="sm"
                  asChild
                  className="h-9 gap-2 text-xs border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                >
                  <a href={`tel:${selectedContact.phone}`}>
                    <Phone className="h-3.5 w-3.5 text-emerald-600" />
                    <span>{_t("Call Phone")}</span>
                  </a>
                </Button>
              )}
            </div>

            {/* Info Grid */}
            <div className="rounded-xl border border-neutral-200/80 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-900/30 p-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="bg-white dark:bg-neutral-900 p-3 rounded-lg border border-neutral-200/70 dark:border-neutral-800 shadow-xs">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 block mb-1">
                    {_t("Email Address")}
                  </span>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-neutral-800 dark:text-neutral-200 truncate pr-2">
                      {selectedContact.email || 'None provided'}
                    </span>
                    {selectedContact.email && (
                      <button
                        type="button"
                        onClick={() => handleCopy(selectedContact.email, 'modal-email', 'Email')}
                        className="text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 cursor-pointer"
                      >
                        {copiedId === 'modal-email' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                      </button>
                    )}
                  </div>
                </div>

                <div className="bg-white dark:bg-neutral-900 p-3 rounded-lg border border-neutral-200/70 dark:border-neutral-800 shadow-xs">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 block mb-1">
                    {_t("Phone Number")}
                  </span>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-neutral-800 dark:text-neutral-200 truncate pr-2">
                      {selectedContact.phone || 'None provided'}
                    </span>
                    {selectedContact.phone && (
                      <button
                        type="button"
                        onClick={() => handleCopy(selectedContact.phone, 'modal-phone', 'Phone')}
                        className="text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 cursor-pointer"
                      >
                        {copiedId === 'modal-phone' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                      </button>
                    )}
                  </div>
                </div>

                <div className="bg-white dark:bg-neutral-900 p-3 rounded-lg border border-neutral-200/70 dark:border-neutral-800 shadow-xs">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 block mb-1">
                    {_t("Associated Organization")}
                  </span>
                  <div className="text-xs font-medium text-neutral-800 dark:text-neutral-200 flex items-center gap-1.5">
                    <Building2 className="h-3.5 w-3.5 text-blue-600" />
                    <span>{selectedContact.company_name || 'Independent Client'}</span>
                  </div>
                </div>

                <div className="bg-white dark:bg-neutral-900 p-3 rounded-lg border border-neutral-200/70 dark:border-neutral-800 shadow-xs">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 block mb-1">
                    {_t("Lead Source & Status")}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-neutral-800 dark:text-neutral-200">
                      {selectedContact.lead_source || 'Direct'}
                    </span>
                    <span>•</span>
                    <span className={cn(
                      "inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border",
                      getStatusBadgeClass(selectedContact.status || 'Active')
                    )}>
                      {selectedContact.status || 'Active'}
                    </span>
                  </div>
                </div>
              </div>

              {selectedContact.notes && (
                <div className="bg-white dark:bg-neutral-900 p-3 rounded-lg border border-neutral-200/70 dark:border-neutral-800 shadow-xs">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 block mb-1">
                    {_t("Notes")}
                  </span>
                  <p className="text-xs text-neutral-700 dark:text-neutral-300 whitespace-pre-wrap">
                    {selectedContact.notes}
                  </p>
                </div>
              )}
            </div>

            <DialogFooter className="pt-2 flex justify-between">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const ct = selectedContact;
                  setSelectedContact(null);
                  handleOpenContactModal(ct);
                }}
                className="h-8.5 px-3 text-xs font-medium text-blue-600 border-blue-200 hover:bg-blue-50 cursor-pointer"
              >
                <Edit2 className="h-3 w-3 mr-1" />
                {_t("Edit Contact")}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setSelectedContact(null)}
                className="h-8.5 px-4 text-xs font-medium border-neutral-200 dark:border-neutral-800 cursor-pointer"
              >
                {_t("Close")}
              </Button>
            </DialogFooter>
          </div>
        </Dialog>
      )}

      {/* QUICK VIEW MODAL: ACCOUNT DETAILS */}
      {selectedAccount && (
        <Dialog open={!!selectedAccount} onOpenChange={() => setSelectedAccount(null)}>
          <div className="space-y-5">
            <DialogHeader>
              <div className="flex items-center gap-3">
                <div className={cn(
                  "h-12 w-12 rounded-2xl flex items-center justify-center font-bold text-base shadow-sm ring-1 ring-black/5 dark:ring-white/10",
                  getAvatarColor(selectedAccount.name)
                )}>
                  <Building2 className="h-6 w-6" />
                </div>
                <div>
                  <DialogTitle className="text-lg font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
                    <span>{selectedAccount.name}</span>
                    <span className={cn(
                      "inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border",
                      getStatusBadgeClass(selectedAccount.status || 'Prospect')
                    )}>
                      {selectedAccount.status || 'Prospect'}
                    </span>
                  </DialogTitle>
                  <DialogDescription className="text-xs text-neutral-500 flex items-center gap-2 mt-0.5">
                    <span>{selectedAccount.industry || 'Industry'}</span>
                    <span>•</span>
                    <span>{[selectedAccount.city, selectedAccount.state, selectedAccount.country].filter(Boolean).join(', ') || 'Global'}</span>
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>

            {/* Metrics Breakdown */}
            <div className="grid grid-cols-3 gap-2.5">
              <div className="bg-blue-50/60 dark:bg-blue-950/40 p-3 rounded-xl border border-blue-200/60 dark:border-blue-900/60 text-center">
                <span className="text-[10px] uppercase font-semibold text-blue-600 dark:text-blue-400 block">
                  {_t("Stakeholders")}
                </span>
                <span className="text-lg font-bold text-blue-900 dark:text-blue-100">
                  {selectedAccount.contacts_count || 0}
                </span>
              </div>

              <div className="bg-emerald-50/60 dark:bg-emerald-950/40 p-3 rounded-xl border border-emerald-200/60 dark:border-emerald-900/60 text-center">
                <span className="text-[10px] uppercase font-semibold text-emerald-600 dark:text-emerald-400 block">
                  {_t("Pipeline Value")}
                </span>
                <span className="text-lg font-bold text-emerald-900 dark:text-emerald-100">
                  {currencySymbol}{parseFloat(selectedAccount.total_deal_value || 0).toLocaleString()}
                </span>
              </div>

              <div className="bg-violet-50/60 dark:bg-violet-950/40 p-3 rounded-xl border border-violet-200/60 dark:border-violet-900/60 text-center">
                <span className="text-[10px] uppercase font-semibold text-violet-600 dark:text-violet-400 block">
                  {_t("Deals Closed / Active")}
                </span>
                <span className="text-lg font-bold text-violet-900 dark:text-violet-100">
                  {selectedAccount.deals_count || 0}
                </span>
              </div>
            </div>

            {/* Associated Contacts in this Account */}
            <div className="rounded-xl border border-neutral-200/80 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-900/30 p-4 space-y-3">
              <span className="text-xs font-semibold text-neutral-800 dark:text-neutral-200 block uppercase tracking-wider">
                {_t("Key Decision Makers at")} {selectedAccount.name}
              </span>
              
              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {contacts.filter(c => c.account_id === selectedAccount.id).length > 0 ? (
                  contacts.filter(c => c.account_id === selectedAccount.id).map(ct => (
                    <div key={ct.id} className="bg-white dark:bg-neutral-900 p-2.5 rounded-lg border border-neutral-200/70 dark:border-neutral-800 flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <div className={cn(
                          "h-7 w-7 rounded-full flex items-center justify-center font-bold text-[10px]",
                          getAvatarColor(ct.full_name || ct.first_name)
                        )}>
                          {getInitials(ct.full_name || ct.first_name)}
                        </div>
                        <div>
                          <div className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 flex items-center gap-1.5">
                            <span>{ct.full_name || `${ct.first_name} ${ct.last_name || ''}`}</span>
                            {ct.is_primary_contact && (
                              <Star className="h-3 w-3 fill-amber-400 text-amber-500" />
                            )}
                          </div>
                          <span className="text-[10px] text-neutral-500">{ct.job_title || 'Executive'}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {ct.email && (
                          <a href={`mailto:${ct.email}`} className="text-neutral-400 hover:text-blue-600" title={ct.email}>
                            <Mail className="h-3.5 w-3.5" />
                          </a>
                        )}
                        {ct.phone && (
                          <a href={`tel:${ct.phone}`} className="text-neutral-400 hover:text-emerald-600" title={ct.phone}>
                            <Phone className="h-3.5 w-3.5" />
                          </a>
                        )}
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-neutral-400 italic">{_t("No contacts directly linked to this company yet.")}</p>
                )}
              </div>
            </div>

            <DialogFooter className="pt-2 flex justify-between">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const acc = selectedAccount;
                  setSelectedAccount(null);
                  handleOpenAccountModal(acc);
                }}
                className="h-8.5 px-3 text-xs font-medium text-blue-600 border-blue-200 hover:bg-blue-50 cursor-pointer"
              >
                <Edit2 className="h-3 w-3 mr-1" />
                {_t("Edit Account")}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setSelectedAccount(null)}
                className="h-8.5 px-4 text-xs font-medium border-neutral-200 dark:border-neutral-800 cursor-pointer"
              >
                {_t("Close")}
              </Button>
            </DialogFooter>
          </div>
        </Dialog>
      )}

    </div>
  );
};

export default Contacts;
