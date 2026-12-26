import React, { useState, useEffect, useCallback } from 'react';
import { apiBaseUrl } from '../../../utils/env.js';
import { useAuth } from '../../../context/AuthContext';
import { useToast } from '../../../components/NotificationContext';
import { 
  Users, Search, RefreshCw, Key, Edit3, Shield, Building2, 
  CheckCircle2, AlertTriangle, Eye, EyeOff, Sparkles, LogIn,
  Mail, Phone, Calendar, Check, X, Lock, Filter, UserPlus
} from 'lucide-react';
import { SparklineSvg } from '../components/ExecutiveCharts';
import { Card, CardContent } from '../../../components/ui/card';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Select } from '../../../components/ui/select';
import { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '../../../components/ui/dialog';
import { useI18n } from '../../../i18n/I18nContext';

const TenantUsers = () => {
  const { t: _t } = useI18n();
  const toast = useToast();
  const { user: currentUser } = useAuth();

  const [users, setUsers] = useState([]);
  const [tenants, setTenants] = useState([]);
  const [availableApps, setAvailableApps] = useState([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [search, setSearch] = useState('');
  const [tenantFilter, setTenantFilter] = useState('all');
  const [roleFilter, setRoleFilter] = useState('all');

  // Edit User Modal State
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [editForm, setEditForm] = useState({
    first_name: '',
    last_name: '',
    email: '',
    contact: '',
    gender: 'Other',
    address: '',
    password: '',
    role: 'Admin',
    tenant_id: '',
    assigned_apps: []
  });
  const [showCreatePassword, setShowCreatePassword] = useState(false);
  const [editSaving, setEditSaving] = useState(false);

  // Reset Password Modal State
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [passwordUser, setPasswordUser] = useState(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswordText, setShowPasswordText] = useState(false);
  const [passwordSaving, setPasswordSaving] = useState(false);

  // Fetch Users, Tenants and Apps
  const fetchData = useCallback(() => {
    setLoading(true);
    const token = localStorage.getItem('crm_token') || localStorage.getItem('token');
    const headers = token ? { 'Authorization': `Bearer ${token}` } : {};

    Promise.all([
      fetch(`${apiBaseUrl}/users`, { headers }).then(r => r.json()),
      fetch(`${apiBaseUrl}/tenants`, { headers }).then(r => r.json()),
      fetch(`${apiBaseUrl}/apps`, { headers }).then(r => r.json())
    ])
      .then(([usersRes, tenantsRes, appsRes]) => {
        if (usersRes.success) setUsers(usersRes.data || []);
        if (tenantsRes.success) setTenants(tenantsRes.data || []);
        if (appsRes.success) setAvailableApps(appsRes.data || []);
      })
      .catch(err => {
        console.error("Failed to load user directory:", err);
        toast.error(_t("Failed to load users directory."));
      })
      .finally(() => setLoading(false));
  }, [toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Normalize tenant.apps or user.assigned_apps (which can be strings or {app_id, plan_id} objects) into clean lowercase app_id strings
  const extractAppIds = (apps) => {
    if (!Array.isArray(apps)) return [];
    const seen = new Set();
    const out = [];
    for (const item of apps) {
      const id = typeof item === 'string' ? item.trim().toLowerCase() : String(item?.app_id || item?.id || '').trim().toLowerCase();
      if (id && id !== 'array' && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
    return out;
  };

  // Handle Create User
  const openCreateModal = () => {
    const defaultTenant = tenants[0];
    const defaultAppIds = extractAppIds(defaultTenant?.apps);
    setEditingUser(null);
    setShowCreatePassword(false);
    setEditForm({
      first_name: '',
      last_name: '',
      email: '',
      contact: '',
      gender: 'Other',
      address: '',
      password: '',
      role: 'Admin',
      tenant_id: defaultTenant ? String(defaultTenant.id) : '',
      assigned_apps: defaultAppIds
    });
    setShowEditModal(true);
  };

  // Handle Edit User
  const openEditModal = (user) => {
    const targetTenant = tenants.find(t => String(t.id) === String(user.tenant_id));
    const tenantAllowedIds = extractAppIds(targetTenant?.apps);
    const cleanedUserApps = extractAppIds(user.assigned_apps);
    const scopedApps = (user.role !== 'Superadmin' && targetTenant && tenantAllowedIds.length > 0)
      ? cleanedUserApps.filter(id => tenantAllowedIds.includes(id))
      : cleanedUserApps;

    setEditingUser(user);
    setEditForm({
      first_name: user.first_name || '',
      last_name: user.last_name || '',
      email: user.email || '',
      contact: user.contact || '',
      gender: user.gender || 'Other',
      address: user.address || '',
      password: '',
      role: user.role || 'Admin',
      tenant_id: user.tenant_id ? String(user.tenant_id) : '',
      assigned_apps: scopedApps
    });
    setShowEditModal(true);
  };

  const handleEditSubmit = (e) => {
    e.preventDefault();
    if (!editForm.first_name || !editForm.last_name || !editForm.email) {
      toast.error(_t("First name, last name, and email are required."));
      return;
    }

    const isCreate = !editingUser;
    if (isCreate && (!editForm.password || editForm.password.length < 6)) {
      toast.error(_t("Password must be at least 6 characters for new accounts."));
      return;
    }

    if (editForm.role !== 'Superadmin' && !editForm.tenant_id) {
      toast.error(_t("Please select an organization (Tenant) for non-Superadmin users."));
      return;
    }

    setEditSaving(true);
    const token = localStorage.getItem('crm_token') || localStorage.getItem('token');

    const payload = {
      ...(editingUser ? { id: editingUser.id } : { password: editForm.password }),
      first_name: editForm.first_name,
      last_name: editForm.last_name,
      email: editForm.email,
      contact: editForm.contact,
      gender: editForm.gender,
      address: editForm.address,
      role: editForm.role,
      tenant_id: editForm.tenant_id ? parseInt(editForm.tenant_id) : null,
      assigned_apps: editForm.assigned_apps
    };

    fetch(`${apiBaseUrl}/users`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify(payload)
    })
      .then(r => r.json())
      .then(data => {
        if (data.success) {
          toast.success(data.message || (isCreate ? "User created successfully." : "User details updated successfully."));
          setShowEditModal(false);
          fetchData();
        } else {
          toast.error(data.error || (isCreate ? "Failed to create user." : "Failed to update user."));
        }
      })
      .catch(err => {
        console.error("User save error:", err);
        toast.error(_t("Network error while saving user."));
      })
      .finally(() => setEditSaving(false));
  };

  // Handle Superadmin Direct Password Reset (No current password required)
  const openPasswordModal = (user) => {
    setPasswordUser(user);
    setNewPassword('');
    setConfirmPassword('');
    setShowPasswordText(false);
    setShowPasswordModal(true);
  };

  const generateRandomPassword = () => {
    const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*";
    let pass = "";
    for (let i = 0; i < 10; i++) {
      pass += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    setNewPassword(pass);
    setConfirmPassword(pass);
    setShowPasswordText(true);
    toast.success(_t("Generated strong password!"));
  };

  const handlePasswordSubmit = (e) => {
    e.preventDefault();
    if (!newPassword || newPassword.length < 6) {
      toast.error(_t("New password must be at least 6 characters."));
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error(_t("Passwords do not match."));
      return;
    }

    setPasswordSaving(true);
    const token = localStorage.getItem('crm_token') || localStorage.getItem('token');

    fetch(`${apiBaseUrl}/users`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({
        action: 'superadmin_reset_password',
        user_id: passwordUser.id,
        new_password: newPassword
      })
    })
      .then(r => r.json())
      .then(data => {
        if (data.success) {
          toast.success(`Password for ${passwordUser.first_name} ${passwordUser.last_name} has been reset.`);
          setShowPasswordModal(false);
        } else {
          toast.error(data.error || "Failed to reset password.");
        }
      })
      .catch(err => {
        console.error("Password reset error:", err);
        toast.error(_t("Network error while resetting password."));
      })
      .finally(() => setPasswordSaving(false));
  };

  // Toggle app assignment checkbox
  const toggleAppAssignment = (appId) => {
    setEditForm(prev => {
      const exists = prev.assigned_apps.includes(appId);
      return {
        ...prev,
        assigned_apps: exists
          ? prev.assigned_apps.filter(id => id !== appId)
          : [...prev.assigned_apps, appId]
      };
    });
  };

  // Filtered Users List
  const filteredUsers = users.filter(u => {
    const fullName = `${u.first_name} ${u.last_name}`.toLowerCase();
    const email = (u.email || '').toLowerCase();
    const contact = (u.contact || '').toLowerCase();
    const term = search.toLowerCase();

    const matchesSearch = !search || fullName.includes(term) || email.includes(term) || contact.includes(term);
    const matchesTenant = tenantFilter === 'all' || String(u.tenant_id) === String(tenantFilter);
    const matchesRole = roleFilter === 'all' || u.role === roleFilter;

    return matchesSearch && matchesTenant && matchesRole;
  });

  // Calculate Metrics
  const totalUsers = users.length;
  const adminUsers = users.filter(u => u.role === 'Admin').length;
  const managerUsers = users.filter(u => u.role === 'Manager').length;
  const salesUsers = users.filter(u => u.role === 'Sales Associate').length;
  const employeeUsers = users.filter(u => u.role === 'Employee').length;
  const staffUsers = users.filter(u => u.role !== 'Admin' && u.role !== 'Superadmin').length;
  const uniqueTenantsCount = new Set(users.map(u => u.tenant_id).filter(Boolean)).size;

  const pct = (count) => (totalUsers > 0 ? Math.max(4, Math.round((count / totalUsers) * 100)) : 25);

  return (
    <div className="space-y-6 pb-12 animate-in fade-in-50">
      
      {/* Executive Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-headline text-2xl font-extrabold tracking-tight text-slate-900">
              {_t("Identity & Access Directory")}
            </h1>
            <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 border border-indigo-200/80 text-indigo-700 text-[11px] font-bold tabular-nums">
              {users.length} {_t("Global Identities")}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            {_t("Manage cross-tenant accounts, inspect module entitlements, and enforce credential resets.")}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Button
            variant="outline"
            size="sm"
            onClick={fetchData}
            disabled={loading}
            className="h-9 gap-1.5 text-xs font-semibold rounded-xl border-slate-200 bg-white hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {_t("Refresh")}
          </Button>
          <Button
            size="sm"
            onClick={openCreateModal}
            className="h-9 px-4 gap-1.5 text-xs font-semibold rounded-xl bg-blue-600 hover:bg-blue-700 text-white shadow-sm"
          >
            <UserPlus className="h-3.5 w-3.5" />
            {_t("Invite User")}
          </Button>
        </div>
      </div>

      {/* KPI Strip + Role Distribution Stacked Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-xs flex items-center justify-between gap-3">
          <div>
            <span className="font-headline text-[11px] font-bold uppercase tracking-wider text-slate-500 block">{_t("Total Users")}</span>
            <span className="font-headline text-2xl font-extrabold text-slate-900 tabular-nums mt-1 block">{totalUsers}</span>
            <span className="text-[11px] text-emerald-600 font-medium">{uniqueTenantsCount} {_t("active orgs")}</span>
          </div>
          <SparklineSvg points={[18, 24, 29, 34, 42, 48, Math.max(totalUsers, 5)]} color="#2563EB" />
        </div>

        <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-xs flex items-center justify-between gap-3">
          <div>
            <span className="font-headline text-[11px] font-bold uppercase tracking-wider text-slate-500 block">{_t("Tenant Admins")}</span>
            <span className="font-headline text-2xl font-extrabold text-slate-900 tabular-nums mt-1 block">{adminUsers}</span>
            <span className="text-[11px] text-indigo-600 font-medium">{_t("Workspace owners")}</span>
          </div>
          <SparklineSvg points={[4, 6, 8, 9, 12, 14, Math.max(adminUsers, 3)]} color="#4F46E5" />
        </div>

        <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-xs flex items-center justify-between gap-3">
          <div>
            <span className="font-headline text-[11px] font-bold uppercase tracking-wider text-slate-500 block">{_t("Operational Staff")}</span>
            <span className="font-headline text-2xl font-extrabold text-slate-900 tabular-nums mt-1 block">{staffUsers}</span>
            <span className="text-[11px] text-slate-500 font-medium">{_t("Managers, Sales & HR")}</span>
          </div>
          <SparklineSvg points={[10, 14, 18, 22, 27, 31, Math.max(staffUsers, 4)]} color="#059669" />
        </div>

        {/* Stacked Role Distribution Card */}
        <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-xs flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between">
            <span className="font-headline text-[11px] font-bold uppercase tracking-wider text-slate-500">{_t("Role Distribution")}</span>
            <span className="text-[10.5px] font-semibold text-slate-500 tabular-nums">{totalUsers} seats</span>
          </div>
          <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden flex gap-0.5">
            <div className="bg-blue-600 h-full" style={{ width: `${pct(adminUsers)}%` }} title="Admins" />
            <div className="bg-indigo-500 h-full" style={{ width: `${pct(managerUsers)}%` }} title="Managers" />
            <div className="bg-emerald-500 h-full" style={{ width: `${pct(salesUsers)}%` }} title="Sales Associates" />
            <div className="bg-amber-500 h-full" style={{ width: `${pct(employeeUsers)}%` }} title="Employees" />
          </div>
          <div className="flex items-center justify-between text-[10px] font-semibold text-slate-500">
            <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-blue-600" />Admin ({adminUsers})</span>
            <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-indigo-500" />Mgr ({managerUsers})</span>
            <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-500" />Sales ({salesUsers})</span>
            <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-500" />Emp ({employeeUsers})</span>
          </div>
        </div>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-neutral-400 pointer-events-none" />
          <Input
            type="text"
            placeholder={_t("Search by name, email, or contact...")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 h-8 text-xs border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900"
          />
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Tenant Filter */}
          <Select
            value={tenantFilter}
            onChange={(e) => setTenantFilter(e.target.value)}
            className="w-full sm:w-48 h-8 text-xs border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900"
          >
            <option value="all">{_t("All Organizations (")}{tenants.length})</option>
            {tenants.map(t => (
              <option key={t.id} value={String(t.id)}>{t.name}</option>
            ))}
          </Select>

          {/* Role Filter */}
          <Select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="w-full sm:w-36 h-8 text-xs border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900"
          >
            <option value="all">{_t("All Roles")}</option>
            <option value="Admin">{_t("Admin")}</option>
            <option value="Manager">{_t("Manager")}</option>
            <option value="Sales Associate">{_t("Sales Associate")}</option>
            <option value="Employee">{_t("Employee")}</option>
            <option value="Superadmin">{_t("Superadmin")}</option>
          </Select>

          {(search || tenantFilter !== 'all' || roleFilter !== 'all') && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => { setSearch(''); setTenantFilter('all'); setRoleFilter('all'); }}
              className="text-xs text-neutral-500 hover:text-neutral-900 h-8 px-2"
            >
              {_t("Reset")}
            </Button>
          )}
        </div>
      </div>

      {/* Users Table */}
      <Card className="border border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-neutral-50/75 dark:bg-neutral-800/40 border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 font-semibold uppercase tracking-wider text-[11px]">
                <th className="py-2.5 px-3.5">{_t("User")}</th>
                <th className="py-2.5 px-3">{_t("Tenant / Org")}</th>
                <th className="py-2.5 px-3">{_t("Role")}</th>
                <th className="py-2.5 px-3">{_t("Contact")}</th>
                <th className="py-2.5 px-3">{_t("Assigned Apps")}</th>
                <th className="py-2.5 px-3">{_t("Created")}</th>
                <th className="py-2.5 px-3.5 text-right">{_t("Actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {loading ? (
                <tr>
                  <td colSpan={7} className="text-center py-12 text-neutral-400">
                    <RefreshCw className="h-5 w-5 animate-spin mx-auto mb-2 text-neutral-400" />
                    {_t("Loading tenant users directory...")}
                  </td>
                </tr>
              ) : filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center py-12 text-neutral-400">
                    <Users className="h-7 w-7 mx-auto mb-2 text-neutral-300" />
                    {_t("No users matching criteria.")}
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u) => {
                  const initials = ((u.first_name?.charAt(0) || '') + (u.last_name?.charAt(0) || '')).toUpperCase() || 'U';

                  return (
                    <tr key={u.id} className="hover:bg-neutral-50/50 dark:hover:bg-neutral-800/30 transition-colors">
                      <td className="py-2.5 px-3.5">
                        <div className="flex items-center gap-2.5">
                          <div className="h-7 w-7 rounded-lg bg-neutral-900 dark:bg-neutral-800 text-white font-bold text-xs flex items-center justify-center shrink-0 shadow-2xs">
                            {initials}
                          </div>
                          <div>
                            <span className="font-semibold text-neutral-900 dark:text-neutral-100 block">
                              {u.first_name} {u.last_name}
                            </span>
                            <span className="text-[11px] text-neutral-500 block">
                              {u.email}
                            </span>
                          </div>
                        </div>
                      </td>

                      <td className="py-2.5 px-3">
                        {u.tenant_name ? (
                          <div className="flex items-center gap-1.5">
                            <Building2 className="h-3 w-3 text-neutral-400 shrink-0" />
                            <span className="font-medium text-neutral-800 dark:text-neutral-200">{u.tenant_name}</span>
                          </div>
                        ) : u.role === 'Superadmin' ? (
                          <Badge variant="outline" className="text-[10px] bg-neutral-100 dark:bg-neutral-800">{_t("System Platform")}</Badge>
                        ) : (
                          <span className="text-neutral-400">—</span>
                        )}
                      </td>

                      <td className="py-2.5 px-3">
                        <Badge
                          variant={u.role === 'Superadmin' ? 'purple' : u.role === 'Admin' ? 'default' : 'outline'}
                          className="text-[10px] py-0 px-2 font-medium"
                        >
                          {u.role}
                        </Badge>
                      </td>

                      <td className="py-2.5 px-3 text-neutral-600 dark:text-neutral-400">
                        <div>{u.contact || '—'}</div>
                        <div className="text-[10px] text-neutral-400">{u.gender || ''}</div>
                      </td>

                      <td className="py-2.5 px-3">
                        {(() => {
                          const cleanAssigned = extractAppIds(u.assigned_apps);
                          return cleanAssigned.length > 0 ? (
                            <div className="flex items-center gap-1 flex-wrap">
                              {cleanAssigned.map((appId, idx) => (
                                <span
                                  key={idx}
                                  className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-700"
                                >
                                  {appId.toUpperCase()}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span className="text-[11px] text-neutral-400">{_t("All Modules")}</span>
                          );
                        })()}
                      </td>

                      <td className="py-2.5 px-3 text-neutral-500 text-[11px]">
                        {u.created_at ? new Date(u.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}
                      </td>

                      <td className="py-2.5 px-3.5 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openEditModal(u)}
                            className="h-7 px-2 text-xs gap-1 text-neutral-600 hover:text-neutral-900 dark:text-neutral-300 dark:hover:text-white"
                            title={_t("Edit User Details")}
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            <span>{_t("Edit")}</span>
                          </Button>

                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => openPasswordModal(u)}
                            className="h-7 px-2 text-xs gap-1 border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                            title={_t("Reset Password directly")}
                          >
                            <Key className="h-3 w-3 text-amber-600" />
                            <span>{_t("Password")}</span>
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* ========================================================= */}
      {/* 1. CREATE / EDIT USER DETAILS DIALOG                      */}
      {/* ========================================================= */}
      {showEditModal && (
        <Dialog open={showEditModal} onClose={() => setShowEditModal(false)} maxWidth="max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {editingUser ? (
                <>
                  <Edit3 className="h-4.5 w-4.5 text-neutral-800 dark:text-neutral-200" />
                  {_t("Edit User Profile:")} {editingUser.first_name} {editingUser.last_name}
                </>
              ) : (
                <>
                  <UserPlus className="h-4.5 w-4.5 text-neutral-800 dark:text-neutral-200" />
                  {_t("Create New User Account")}
                </>
              )}
            </DialogTitle>
            <DialogDescription>
              {editingUser
                ? _t("Update basic user account details, assign role, organization, and accessible apps.")
                : _t("Provision a new user account for any organization or create another Superadmin.")}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleEditSubmit} className="space-y-4 pt-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                  {_t("First Name *")}
                </label>
                <Input
                  value={editForm.first_name}
                  onChange={e => setEditForm({ ...editForm, first_name: e.target.value })}
                  required
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                  {_t("Last Name *")}
                </label>
                <Input
                  value={editForm.last_name}
                  onChange={e => setEditForm({ ...editForm, last_name: e.target.value })}
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                  {_t("Email Address *")}
                </label>
                <Input
                  type="email"
                  value={editForm.email}
                  onChange={e => setEditForm({ ...editForm, email: e.target.value })}
                  required
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                  {_t("Phone / Contact")}
                </label>
                <Input
                  value={editForm.contact}
                  onChange={e => setEditForm({ ...editForm, contact: e.target.value })}
                />
              </div>
            </div>

            {!editingUser && (
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                    {_t("Initial Password *")}
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*";
                      let pass = "";
                      for (let i = 0; i < 10; i++) pass += chars.charAt(Math.floor(Math.random() * chars.length));
                      setEditForm(prev => ({ ...prev, password: pass }));
                      setShowCreatePassword(true);
                    }}
                    className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1"
                  >
                    <Sparkles className="h-3 w-3" /> {_t("Generate Strong Password")}
                  </button>
                </div>
                <div className="relative">
                  <Input
                    type={showCreatePassword ? 'text' : 'password'}
                    value={editForm.password}
                    onChange={e => setEditForm({ ...editForm, password: e.target.value })}
                    placeholder={_t("Minimum 6 characters")}
                    required
                    className="pr-9 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCreatePassword(v => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600"
                  >
                    {showCreatePassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                  {_t("Account Role")}
                </label>
                <Select
                  value={editForm.role}
                  onChange={e => setEditForm({ ...editForm, role: e.target.value })}
                >
                  <option value="Admin">{_t("Admin (Full Workspace Control)")}</option>
                  <option value="Manager">{_t("Manager")}</option>
                  <option value="Sales Associate">{_t("Sales Associate")}</option>
                  <option value="Employee">{_t("Employee (ESS)")}</option>
                  {currentUser?.role === 'Superadmin' && (
                    <option value="Superadmin">{_t("Superadmin")}</option>
                  )}
                </Select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                  {_t("Assigned Organization (Tenant)")}
                </label>
                <Select
                  value={editForm.tenant_id}
                  onChange={e => {
                    const nextTid = e.target.value;
                    const nextTenant = tenants.find(t => String(t.id) === String(nextTid));
                    const nextAllowed = extractAppIds(nextTenant?.apps);
                    setEditForm(prev => {
                      const prevCleaned = extractAppIds(prev.assigned_apps);
                      const nextApps = !nextTid
                        ? prevCleaned
                        : editingUser
                        ? prevCleaned.filter(id => nextAllowed.includes(id))
                        : nextAllowed;
                      return { ...prev, tenant_id: nextTid, assigned_apps: nextApps };
                    });
                  }}
                >
                  <option value="">{_t("No Tenant (System User)")}</option>
                  {tenants.map(t => (
                    <option key={t.id} value={String(t.id)}>
                      {t.name} {_t("(ID: #")}{t.id})
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                  {_t("Gender")}
                </label>
                <Select
                  value={editForm.gender}
                  onChange={e => setEditForm({ ...editForm, gender: e.target.value })}
                >
                  <option value="Male">{_t("Male")}</option>
                  <option value="Female">{_t("Female")}</option>
                  <option value="Other">{_t("Other")}</option>
                </Select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                  {_t("Address")}
                </label>
                <Input
                  value={editForm.address}
                  onChange={e => setEditForm({ ...editForm, address: e.target.value })}
                  placeholder={_t("Optional physical address")}
                />
              </div>
            </div>

            {/* App Modules Access (Strictly Scoped to Tenant's Provisioned Modules) */}
            {(() => {
              const selectedTenant = tenants.find(t => String(t.id) === String(editForm.tenant_id));
              const tenantGrantedIds = extractAppIds(selectedTenant?.apps);
              const isTenantScoped = editForm.role !== 'Superadmin' && Boolean(selectedTenant);
              const visibleApps = isTenantScoped
                ? availableApps.filter(app => tenantGrantedIds.includes(String(app.id).toLowerCase()))
                : availableApps;

              return (
                <div className="space-y-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                      {_t("Accessible App Modules")}
                    </label>
                    {isTenantScoped && (
                      <span className="text-[11px] text-neutral-500">
                        {_t("Licensed to")} <strong>{selectedTenant.name}</strong> ({visibleApps.length})
                      </span>
                    )}
                  </div>

                  {visibleApps.length === 0 ? (
                    <div className="p-3 rounded-lg border border-dashed border-neutral-300 bg-neutral-50 text-xs text-neutral-500">
                      {isTenantScoped
                        ? _t("This tenant organization has no licensed app modules yet. Grant modules under Superadmin → Tenants first.")
                        : _t("No platform modules available.")}
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {visibleApps.map(app => {
                        const isChecked = editForm.assigned_apps.includes(app.id);
                        return (
                          <div
                            key={app.id}
                            onClick={() => toggleAppAssignment(app.id)}
                            className={`p-2.5 rounded-lg border text-xs cursor-pointer flex items-center justify-between transition-colors ${
                              isChecked
                                ? 'border-neutral-900 bg-neutral-100 dark:border-white dark:bg-neutral-800'
                                : 'border-neutral-200 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-800/50'
                            }`}
                          >
                            <span className="font-medium text-neutral-900 dark:text-neutral-100">
                              {app.name}
                            </span>
                            {isChecked ? (
                              <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                            ) : (
                              <span className="h-3.5 w-3.5 shrink-0" />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()}

            <DialogFooter className="pt-3">
              <Button type="button" variant="outline" onClick={() => setShowEditModal(false)}>
                {_t("Cancel")}
              </Button>
              <Button
                type="submit"
                disabled={editSaving}
                className="gap-1.5 bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-white dark:text-neutral-900"
              >
                {editSaving ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                {editingUser ? _t("Save Changes") : _t("Create User")}
              </Button>
            </DialogFooter>
          </form>
        </Dialog>
      )}

      {/* ========================================================= */}
      {/* 2. DIRECT PASSWORD RESET DIALOG (NO CURRENT PASSWORD)     */}
      {/* ========================================================= */}
      {showPasswordModal && passwordUser && (
        <Dialog open={showPasswordModal} onClose={() => setShowPasswordModal(false)} maxWidth="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Key className="h-4.5 w-4.5 text-amber-600" />
              {_t("Reset Password")}
            </DialogTitle>
            <DialogDescription>
              {_t("Direct password override for user")} <span className="font-semibold text-neutral-900 dark:text-white">{passwordUser.first_name} {passwordUser.last_name}</span> ({passwordUser.email}).
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handlePasswordSubmit} className="space-y-4 pt-2">
            <div className="p-3 bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/60 rounded-lg text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
              <Shield className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
              <div>
                <p className="font-semibold">{_t("Superadmin Authority Override")}</p>
                <p className="text-[11px] opacity-90 mt-0.5">
                  {_t("Current password verification is bypassed. The new password will take effect immediately.")}
                </p>
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                  {_t("New Password *")}
                </label>
                <button
                  type="button"
                  onClick={generateRandomPassword}
                  className="text-[11px] font-semibold text-neutral-700 dark:text-neutral-300 hover:underline flex items-center gap-1"
                >
                  <Sparkles className="h-3 w-3 text-amber-500" />
                  {_t("Generate Strong")}
                </button>
              </div>
              <div className="relative">
                <Input
                  type={showPasswordText ? "text" : "password"}
                  value={newPassword}
                  onChange={e => setNewPassword(e.target.value)}
                  placeholder={_t("Enter at least 6 characters")}
                  className="pr-9"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPasswordText(!showPasswordText)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700"
                >
                  {showPasswordText ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                {_t("Confirm New Password *")}
              </label>
              <Input
                type={showPasswordText ? "text" : "password"}
                value={confirmPassword}
                onChange={e => setConfirmPassword(e.target.value)}
                placeholder={_t("Re-enter new password")}
                required
              />
            </div>

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setShowPasswordModal(false)}>
                {_t("Cancel")}
              </Button>
              <Button
                type="submit"
                disabled={passwordSaving}
                className="gap-1.5 bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-white dark:text-neutral-900"
              >
                {passwordSaving ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Lock className="h-3.5 w-3.5" />}
                {_t("Set Password Now")}
              </Button>
            </DialogFooter>
          </form>
        </Dialog>
      )}

    </div>
  );
};

export default TenantUsers;

