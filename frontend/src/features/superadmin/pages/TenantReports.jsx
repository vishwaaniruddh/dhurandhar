import { useAuth } from '../../../context/AuthContext';
import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Search, Building, Users, TrendingUp, IndianRupee, Activity, UserCheck, Calendar, ArrowUpDown, Settings, Save, Send, X } from 'lucide-react';
import { GrowthAreaChart, DonutSegments } from '../components/ExecutiveCharts';
import { basePath, apiBaseUrl } from '../../../utils/env.js';
import { useToast } from '../../../components/NotificationContext';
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


const TenantReports = () => {
  const { t: _t } = useI18n();
  const [analytics, setAnalytics] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(true);
  const [sortBy, setSortBy] = useState('name'); // 'name', 'id', 'users', 'leads', 'revenue'
  const [sortOrder, setSortOrder] = useState('asc'); // 'asc', 'desc'

  const toast = useToast();
  // Config modal state
  const [selectedTenant, setSelectedTenant] = useState(null);
  const [configTab, setConfigTab] = useState('Organization'); // 'Organization' or 'SMTP'
  const [isConfigModalOpen, setIsConfigModalOpen] = useState(false);
  const [tenantForm, setTenantForm] = useState({
    name: '',
    currency_name: 'Indian Rupee',
    currency_symbol: '₹'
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

  const fetchAnalytics = () => {
    setLoading(true);
    fetch(`${apiBaseUrl}/superadmin/analytics`)
      .then(res => res.json())
      .then(data => {
        if (data.success && data.data) {
          setAnalytics(data.data);
        }
      })
      .catch(err => {
        console.warn('API error fetching tenant analytics:', err);
      })
      .finally(() => {
        setLoading(false);
      });
  };

  useEffect(() => {
    fetchAnalytics();
  }, []);

  const handleImpersonate = (tenant) => {
    if (!tenant.admin) return;

    // Save current Superadmin token
    const currentToken = localStorage.getItem('crm_token');
    if (!currentToken) return;

    fetch(`${apiBaseUrl}/tenants`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${currentToken}`
      },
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

          // Redirect to dashboard (root path) and reload
          const targetUrl = window.location.origin + basePath + '/';
          window.location.href = targetUrl;
        } else {
          toast.error(data.error || 'Failed to impersonate tenant.');
        }
      })
      .catch(err => {
        console.error('Impersonation error:', err);
        toast.error(_t("Network error during impersonation."));
      });
  };

  const handleOpenConfig = (tenant) => {
    setSelectedTenant(tenant);
    setTenantForm({
      name: tenant.name || '',
      currency_name: tenant.currency_name || 'Indian Rupee',
      currency_symbol: tenant.currency_symbol || '₹'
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
    setConfigTab('Organization');

    fetch(`${apiBaseUrl}/smtp-config?tenant_id=${tenant.id}`)
      .then(res => res.json())
      .then(data => {
        if (data.success && data.data) {
          setTenantSmtp(data.data);
        }
      })
      .catch(err => console.warn('Error fetching SMTP settings:', err));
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
        currency_symbol: tenantForm.currency_symbol
      })
    })
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          toast.success(_t("Organization settings updated successfully."));
          fetchAnalytics();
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

  // Handle Sort changes
  const requestSort = (key) => {
    let direction = 'asc';
    if (sortBy === key && sortOrder === 'asc') {
      direction = 'desc';
    }
    setSortBy(key);
    setSortOrder(direction);
  };

  // Global aggregates calculation
  const totalTenants = analytics.length;
  const totalUsers = analytics.reduce((sum, t) => sum + t.users.total, 0);
  const totalLeads = analytics.reduce((sum, t) => sum + t.leads.total, 0);
  const totalRevenue = analytics.reduce((sum, t) => sum + t.leads.revenue, 0);

  // Search & Sort implementation
  const filteredAndSorted = analytics
    .filter(t => t.name.toLowerCase().includes(searchTerm.toLowerCase()))
    .sort((a, b) => {
      let valA, valB;

      switch (sortBy) {
        case 'id':
          valA = a.id;
          valB = b.id;
          break;
        case 'users':
          valA = a.users.total;
          valB = b.users.total;
          break;
        case 'leads':
          valA = a.leads.total;
          valB = b.leads.total;
          break;
        case 'revenue':
          valA = a.leads.revenue;
          valB = b.leads.revenue;
          break;
        case 'name':
        default:
          valA = a.name.toLowerCase();
          valB = b.name.toLowerCase();
          break;
      }

      if (valA < valB) return sortOrder === 'asc' ? -1 : 1;
      if (valA > valB) return sortOrder === 'asc' ? 1 : -1;
      return 0;
    });

  if (loading) {
    return (
      <div className="flex items-center justify-center h-72 text-sm text-slate-500">
        {_t("Loading tenant analytical intelligence...")}
      </div>
    );
  }

  const moduleCount = (appId) => analytics.filter(t => Array.isArray(t.apps) && t.apps.includes(appId)).length;
  const donutSegs = [
    { label: 'CRM', value: moduleCount('crm') || 1, color: '#2563EB' },
    { label: 'HRMS', value: moduleCount('hrms') || 1, color: '#4F46E5' },
    { label: 'Inventory', value: moduleCount('inventory') || 0, color: '#F59E0B' },
    { label: 'Accounting', value: moduleCount('accounting') || 0, color: '#10B981' },
    { label: 'Service Desk', value: moduleCount('servicedesk') || 0, color: '#8B5CF6' },
  ];

  const maxRev = Math.max(...analytics.map(t => Number(t.leads?.revenue || 0)), 1);

  return (
    <div className="space-y-6 pb-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-headline text-2xl sm:text-[26px] font-extrabold tracking-tight text-slate-900">
            {_t("Platform Intelligence & Tenant Analytics")}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            {_t("Cross-tenant pipeline volume, closed deal revenue, seat utilization, and module adoption telemetry.")}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {['name', 'users', 'leads', 'revenue'].map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => requestSort(key)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer inline-flex items-center gap-1 ${
                sortBy === key
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <ArrowUpDown className="h-3 w-3" />
              <span className="capitalize">{key}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Executive Split Hero: Midnight Obsidian Growth Chart + Module Donut */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-8 obsidian-hero-glow rounded-2xl p-6 text-white border border-slate-800/80 shadow-md flex flex-col justify-between gap-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="text-[11px] font-headline font-bold uppercase tracking-wider text-blue-300">
                {_t("Total Closed Platform Revenue")}
              </div>
              <div className="flex items-baseline gap-3 mt-1">
                <span className="font-headline text-3xl sm:text-4xl font-extrabold tracking-tight tabular-nums">
                  ₹{totalRevenue.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-xs font-semibold">
                  {totalLeads} {_t("Leads")} · {totalUsers} {_t("Users")}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-3 text-xs text-slate-300">
              <div className="px-3 py-1.5 rounded-xl bg-white/5 border border-white/10">
                <span className="text-slate-400 mr-1.5">Orgs:</span>
                <span className="font-bold text-white tabular-nums">{totalTenants}</span>
              </div>
            </div>
          </div>

          <GrowthAreaChart
            series={analytics.slice(0, 8).map((t, i) => Math.max(10, Number(t.leads?.total || 0) + (i + 1) * 6))}
            labels={analytics.slice(0, 6).map(t => t.name.split(' ')[0])}
          />
        </div>

        {/* Module Adoption Donut Card */}
        <div className="xl:col-span-4 bg-white border border-slate-200/80 rounded-2xl p-6 shadow-xs flex flex-col justify-between gap-4">
          <div>
            <h2 className="font-headline text-sm font-bold text-slate-900">{_t("Module Adoption Mix")}</h2>
            <p className="text-xs text-slate-500 mt-0.5">{_t("Provisioned apps across registered organizations")}</p>
          </div>

          <div className="flex items-center gap-6 my-auto">
            <DonutSegments segments={donutSegs} totalLabel={`${totalTenants}`} />
            <div className="flex-1 space-y-2 text-xs">
              {donutSegs.map((s) => (
                <div key={s.label} className="flex items-center justify-between">
                  <span className="flex items-center gap-2 font-medium text-slate-700">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: s.color }} />
                    {s.label}
                  </span>
                  <span className="font-bold text-slate-900 tabular-nums">{s.value}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Search Bar */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search className="h-4 w-4 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder={_t("Filter tenant leaderboard by company name...")}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-8 pr-3 py-1.5 bg-transparent border-0 border-b border-slate-300 text-sm text-slate-900 focus:outline-none focus:border-blue-600"
          />
        </div>
        <span className="text-xs font-medium text-slate-500 tabular-nums">
          {_t("Showing")} {filteredAndSorted.length} {_t("of")} {totalTenants} {_t("organizations")}
        </span>
      </div>

      {/* Elevated Analytical Tenant Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 pb-6">
        {filteredAndSorted.length > 0 ? (
          filteredAndSorted.map((tenant) => {
            const revPct = Math.max(6, Math.round((Number(tenant.leads?.revenue || 0) / maxRev) * 100));
            return (
              <div
                key={tenant.id}
                className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-xs hover:shadow-md transition-all flex flex-col gap-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-headline text-base font-bold text-slate-900 truncate" title={tenant.name}>
                      {tenant.name}
                    </div>
                    <div className="text-[11px] font-mono text-slate-400">#{tenant.id}</div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleOpenConfig(tenant)}
                      className="h-8 w-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 flex items-center justify-center cursor-pointer"
                      title={_t("Config")}
                    >
                      <Settings size={14} />
                    </button>
                    {tenant.admin && (
                      <button
                        type="button"
                        onClick={() => handleImpersonate(tenant)}
                        className="h-8 px-2.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                        title={_t("Impersonate")}
                      >
                        <UserCheck size={14} />
                      </button>
                    )}
                  </div>
                </div>

                {/* Admin Block */}
                <div className="px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200/70">
                  <div className="text-[10px] font-headline font-bold uppercase tracking-wider text-slate-400 mb-0.5">
                    {_t("Primary Admin")}
                  </div>
                  {tenant.admin ? (
                    <div>
                      <div className="font-semibold text-slate-900 text-xs">
                        {tenant.admin.first_name} {tenant.admin.last_name}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">{tenant.admin.email}</div>
                    </div>
                  ) : (
                    <div className="text-rose-600 text-xs font-medium">{_t("No Administrator")}</div>
                  )}
                </div>

                {/* Metrics Grid */}
                <div className="grid grid-cols-2 gap-3 tabular-nums">
                  <div>
                    <div className="text-[11px] text-slate-500 flex items-center gap-1"><Users size={12} /> {_t("Users")}</div>
                    <div className="font-headline text-lg font-extrabold text-slate-900">{tenant.users.total}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500 flex items-center gap-1"><TrendingUp size={12} /> {_t("Leads")}</div>
                    <div className="font-headline text-lg font-extrabold text-slate-900">{tenant.leads.total}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500 flex items-center gap-1"><IndianRupee size={12} /> {_t("Revenue")}</div>
                    <div className={`font-headline text-lg font-extrabold ${tenant.leads.revenue > 0 ? 'text-emerald-600' : 'text-slate-900'}`}>
                      {tenant.currency_symbol || '₹'}{tenant.leads.revenue.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500 flex items-center gap-1"><Activity size={12} /> {_t("Activity")}</div>
                    <div className="font-headline text-lg font-extrabold text-slate-900">{tenant.activities_count}</div>
                  </div>
                </div>

                <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                  <div className="h-full rounded-full bg-gradient-to-r from-blue-600 to-emerald-500" style={{ width: `${revPct}%` }} />
                </div>

                {/* Apps + Date */}
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <div className="flex flex-wrap gap-1">
                    {tenant.apps && tenant.apps.slice(0, 4).map(appId => (
                      <span key={appId} className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold uppercase">
                        {String(appId)}
                      </span>
                    ))}
                  </div>
                  <span className="text-[11px] text-slate-400 shrink-0">
                    {new Date(tenant.created_at).toLocaleDateString()}
                  </span>
                </div>
              </div>
            );
          })
        ) : (
          <div className="col-span-full text-center py-12 bg-white border border-slate-200 rounded-2xl text-sm text-slate-500">
            {_t("No tenant organizations match the filter criteria.")}
          </div>
        )}
      </div>

      {/* CONFIG TENANT MODAL */}
      {isConfigModalOpen && selectedTenant && createPortal(
        <div className="modal-overlay" onClick={() => setIsConfigModalOpen(false)}>
          <div className="modal-container large" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>{_t("Configure")} {selectedTenant.name}</h3>
              <button className="modal-close-btn" onClick={() => setIsConfigModalOpen(false)}>
                <X size={18} />
              </button>
            </div>
            
            {/* Tab Navigation */}
            <div style={{ display: 'flex', borderBottom: '1px solid var(--border)', background: 'var(--bg-card-hover)' }}>
              <button 
                onClick={() => setConfigTab('Organization')}
                style={{
                  padding: '12px 24px',
                  fontWeight: 600,
                  fontSize: '13px',
                  border: 'none',
                  background: 'none',
                  color: configTab === 'Organization' ? 'var(--accent-cyan)' : 'var(--text-secondary)',
                  borderBottom: configTab === 'Organization' ? '2px solid var(--accent-cyan)' : 'none',
                  cursor: 'pointer'
                }}
              >
                {_t("Organization Settings")}
              </button>
              <button 
                onClick={() => setConfigTab('SMTP')}
                style={{
                  padding: '12px 24px',
                  fontWeight: 600,
                  fontSize: '13px',
                  border: 'none',
                  background: 'none',
                  color: configTab === 'SMTP' ? 'var(--accent-cyan)' : 'var(--text-secondary)',
                  borderBottom: configTab === 'SMTP' ? '2px solid var(--accent-cyan)' : 'none',
                  cursor: 'pointer'
                }}
              >
                {_t("SMTP Settings")}
              </button>
            </div>

            <div className="modal-body">
              {configTab === 'Organization' ? (
                <form onSubmit={handleSaveOrganization}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    <div className="form-group">
                      <label className="form-label">{_t("Organization Name *")}</label>
                      <input
                        type="text"
                        required
                        className="form-control"
                        value={tenantForm.name}
                        onChange={(e) => setTenantForm({ ...tenantForm, name: e.target.value })}
                      />
                    </div>
                    
                    <div className="form-row">
                      <div className="form-group">
                        <label className="form-label">{_t("Currency Name")}</label>
                        <select 
                          className="form-control"
                          value={tenantForm.currency_name}
                          onChange={handleCurrencyChange}
                        >
                          {currenciesList.map((c, i) => (
                            <option key={i} value={c.name}>{c.name}</option>
                          ))}
                        </select>
                      </div>
                      <div className="form-group">
                        <label className="form-label">{_t("Currency Symbol")}</label>
                        <input
                          type="text"
                          className="form-control"
                          readOnly
                          style={{ background: 'var(--bg-card-hover)' }}
                          value={tenantForm.currency_symbol}
                        />
                      </div>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '16px' }}>
                      <button type="button" className="modal-btn secondary" onClick={() => setIsConfigModalOpen(false)}>
                        {_t("Cancel")}
                      </button>
                      <button type="submit" className="modal-btn primary">
                        <Save size={14} style={{ marginRight: 6 }} /> {_t("Save Organization")}
                      </button>
                    </div>
                  </div>
                </form>
              ) : (
                <form onSubmit={handleSaveSmtp}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    <div className="form-row">
                      <div className="form-group">
                        <label className="form-label">{_t("SMTP Host *")}</label>
                        <input
                          type="text"
                          required
                          name="host"
                          placeholder={_t("smtp.hostinger.com")}
                          className="form-control"
                          value={tenantSmtp.host}
                          onChange={handleSmtpChange}
                        />
                      </div>
                      <div className="form-group">
                        <label className="form-label">{_t("SMTP Port *")}</label>
                        <input
                          type="number"
                          required
                          name="port"
                          placeholder="465"
                          className="form-control"
                          value={tenantSmtp.port}
                          onChange={handleSmtpChange}
                        />
                      </div>
                    </div>

                    <div className="form-row">
                      <div className="form-group">
                        <label className="form-label">{_t("Encryption Protocol")}</label>
                        <select
                          name="encryption"
                          className="form-control"
                          value={tenantSmtp.encryption}
                          onChange={handleSmtpChange}
                        >
                          <option value="ssl">{_t("SSL (Recommended)")}</option>
                          <option value="tls">{_t("STARTTLS")}</option>
                          <option value="none">{_t("None")}</option>
                        </select>
                      </div>
                      <div className="form-group">
                        <label className="form-label">{_t("Sender Email *")}</label>
                        <input
                          type="email"
                          required
                          name="from_email"
                          placeholder={_t("noreply@example.com")}
                          className="form-control"
                          value={tenantSmtp.from_email}
                          onChange={handleSmtpChange}
                        />
                      </div>
                    </div>

                    <div className="form-row">
                      <div className="form-group">
                        <label className="form-label">{_t("Sender Name *")}</label>
                        <input
                          type="text"
                          required
                          name="from_name"
                          placeholder={_t("SAR Workforce Admin")}
                          className="form-control"
                          value={tenantSmtp.from_name}
                          onChange={handleSmtpChange}
                        />
                      </div>
                      <div className="form-group">
                        <label className="form-label">{_t("SMTP Username *")}</label>
                        <input
                          type="text"
                          required
                          name="username"
                          placeholder={_t("SMTP login email")}
                          className="form-control"
                          value={tenantSmtp.username}
                          onChange={handleSmtpChange}
                        />
                      </div>
                    </div>

                    <div className="form-group">
                      <label className="form-label">{_t("SMTP Password *")}</label>
                      <input
                        type="password"
                        required
                        name="password"
                        placeholder={_t("SMTP login password")}
                        className="form-control"
                        value={tenantSmtp.password}
                        onChange={handleSmtpChange}
                      />
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '16px' }}>
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <button
                          type="button"
                          className="modal-btn secondary"
                          disabled={smtpTesting}
                          onClick={handleTestConnection}
                        >
                          {smtpTesting ? 'Testing...' : 'Test Connection'}
                        </button>
                        <button
                          type="button"
                          className="modal-btn secondary"
                          onClick={() => setShowTestModal(true)}
                        >
                          {_t("Send Test Email")}
                        </button>
                      </div>
                      <div style={{ display: 'flex', gap: '12px' }}>
                        <button type="button" className="modal-btn secondary" onClick={() => setIsConfigModalOpen(false)}>
                          {_t("Cancel")}
                        </button>
                        <button type="submit" className="modal-btn primary" disabled={smtpSaving}>
                          {smtpSaving ? 'Saving...' : <><Save size={14} style={{ marginRight: 6 }} /> {_t("Save SMTP")}</>}
                        </button>
                      </div>
                    </div>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      , document.body)}

      {/* TEST EMAIL MODAL */}
      {showTestModal && createPortal(
        <div className="modal-overlay" style={{ zIndex: 1100 }} onClick={() => setShowTestModal(false)}>
          <div className="modal-container" style={{ maxWidth: '400px' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>{_t("Send SMTP Test Email")}</h3>
              <button className="modal-close-btn" onClick={() => setShowTestModal(false)}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSendTestEmail}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label">{_t("Recipient Email Address *")}</label>
                  <input
                    type="email"
                    required
                    placeholder={_t("Enter email to receive test")}
                    className="form-control"
                    value={testEmail}
                    onChange={(e) => setTestEmail(e.target.value)}
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="modal-btn secondary" onClick={() => setShowTestModal(false)}>
                  {_t("Cancel")}
                </button>
                <button type="submit" className="modal-btn primary" disabled={smtpSendingTest}>
                  {smtpSendingTest ? _t("Sending...") : <><Send size={14} style={{ marginRight: 6 }} /> {_t("Send Test")}</>}
                </button>
              </div>
            </form>
          </div>
        </div>
      , document.body)}

    </div>
  );
};

export default TenantReports;
