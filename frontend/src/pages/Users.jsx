import { useAuth } from '../context/AuthContext';
import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Plus, Mail, Phone, MapPin, User, Lock, Upload, Edit2, Trash2, Shield, LayoutGrid } from 'lucide-react';
import { useToast, useConfirm } from '../components/NotificationContext';
import { apiBaseUrl, crmFetch } from '../utils/env.js';
import { isManagementRole } from '../utils/roles.js';
import { cn } from '../utils/cn';
import {
  Card,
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
  DialogFooter
} from '../components/ui';
import { useI18n } from '../i18n/I18nContext';

const appNames = {
  crm: 'Lead & Sales Intelligence (CRM)',
  hrms: 'Human Resource Management (HRMS)',
  accounting: 'Double-Entry Financial Ledger',
  inventory: 'Smart Inventory & Warehouse Control',
  servicedesk: 'Service Desk & Ticketing'
};

const defaultUsers = [
  {
    id: 1,
    first_name: 'Emily',
    last_name: 'Davis',
    email: 'emily.davis@crm.com',
    contact: '+1 (555) 019-2834',
    gender: 'Female',
    address: '123 Sales St, San Francisco, CA',
    profile_photo: null,
    role: 'Manager',
    assigned_apps: ['crm', 'hrms']
  },
  {
    id: 2,
    first_name: 'Alex',
    last_name: 'Lee',
    email: 'alex.lee@crm.com',
    contact: '+1 (555) 019-5847',
    gender: 'Male',
    address: '456 Tech Ave, San Jose, CA',
    profile_photo: null,
    role: 'Sales Associate',
    assigned_apps: ['crm']
  },
  {
    id: 3,
    first_name: 'Admin',
    last_name: 'User',
    email: 'admin@crm.com',
    contact: '+1 (555) 019-0000',
    gender: 'Other',
    address: '789 Main Rd, Seattle, WA',
    profile_photo: null,
    role: 'Admin',
    assigned_apps: ['crm', 'hrms', 'accounting', 'inventory']
  }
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

const Users = () => {
  const { t: _t } = useI18n();
  const [users, setUsers] = useState(defaultUsers);
  const [offices, setOffices] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingUserId, setEditingUserId] = useState(null);
  const [modalTab, setModalTab] = useState('Profile');
  
  // User creation/edit form state
  const [form, setForm] = useState({
    first_name: '',
    last_name: '',
    email: '',
    contact: '',
    gender: 'Male',
    address: '',
    password: '',
    role: 'Sales Associate',
    assigned_apps: [],
    is_active: true,
    sync_to_hrms: false,
    office_id: '',
    employee_id: null,
    emp_code: null
  });
  
  const [photoFile, setPhotoFile] = useState(null);
  const [photoPreview, setPhotoPreview] = useState(null);
  const [formErrors, setFormErrors] = useState({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const toast = useToast();
  const confirm = useConfirm();
  const [existingPhotoPath, setExistingPhotoPath] = useState(null);

  const { user: currentUser } = useAuth();
  const activeRole = localStorage.getItem('crm_active_role') || (currentUser ? currentUser.role : '');
  const availableApps = currentUser ? (currentUser.apps || []) : [];

  const appDetails = {
    'crm': { name: 'Lead & Sales Intelligence (CRM)', desc: 'Pipeline management, activity logging, and revenue analytics.' },
    'hrms': { name: 'Human Resource Management (HRMS)', desc: 'Employee directory, attendance trackers, leaves, and payroll.' },
    'accounting': { name: 'Double-Entry Financial Ledger', desc: 'Invoicing, bookkeeping accounts, and tax reporting.' },
    'inventory': { name: 'Smart Inventory & Warehouse Control', desc: 'Stock levels, barcode cataloging, and purchase orders.' },
  };

  const handleImpersonateClick = async (userToImpersonate) => {
    const confirmed = await confirm(`Are you sure you want to impersonate ${userToImpersonate.first_name} ${userToImpersonate.last_name}?`, 'Impersonate User');
    if (!confirmed) return;
    
    const currentToken = localStorage.getItem('crm_token');
    
    crmFetch(`${apiBaseUrl}/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'impersonate', user_id: userToImpersonate.id })
    })
      .then(res => res.json())
      .then(data => {
        if (data.success && data.token) {
          localStorage.setItem('crm_tenant_admin_token', currentToken);
          localStorage.setItem('crm_token', data.token);
          toast.success(`Impersonating ${userToImpersonate.first_name}`);
          setTimeout(() => {
            window.location.href = '/select-app';
          }, 500);
        } else {
          toast.error(data.error || 'Failed to impersonate.');
        }
      })
      .catch(() => toast.error(_t("Network error.")));
  };

  // Fetch users from backend
  const fetchUsers = () => {
    crmFetch(`${apiBaseUrl}/users`)
      .then(res => res.json())
      .then(data => {
        if (data.success && data.data) {
          setUsers(data.data);
        }
      })
      .catch(err => {
        console.warn('API error fetching users, using mock data:', err);
      });
  };

  useEffect(() => {
    fetchUsers();
    crmFetch(`${apiBaseUrl}/hrms/offices`)
      .then(res => res.json())
      .then(data => {
        if (data.success && Array.isArray(data.data)) setOffices(data.data);
      })
      .catch(() => {});
  }, []);

  // Handle file select
  const handleFileChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      setPhotoFile(file);
      setPhotoPreview(URL.createObjectURL(file));
    }
  };

  const handleOpenAddModal = () => {
    const defaultOffice = offices.find(o => Number(o.is_default) === 1) || offices[0];
    setForm({
      first_name: '',
      last_name: '',
      email: '',
      contact: '',
      gender: 'Male',
      address: '',
      password: '',
      role: 'Sales Associate',
      assigned_apps: [],
      is_active: true,
      sync_to_hrms: Boolean(defaultOffice),
      office_id: defaultOffice ? String(defaultOffice.id) : '',
      employee_id: null,
      emp_code: null
    });
    setFormErrors({});
    setEditingUserId(null);
    setPhotoPreview(null);
    setPhotoFile(null);
    setModalTab('Profile');
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (user) => {
    setForm({
      first_name: user.first_name || '',
      last_name: user.last_name || '',
      email: user.email || '',
      contact: user.contact || '',
      gender: user.gender || 'Male',
      address: user.address || '',
      password: '',
      role: user.role || 'Sales Associate',
      assigned_apps: user.assigned_apps || [],
      is_active: Number(user.is_active ?? 1) !== 0,
      sync_to_hrms: Boolean(user.employee_id),
      office_id: user.office_id ? String(user.office_id) : '',
      employee_id: user.employee_id || null,
      emp_code: user.emp_code || null
    });
    setFormErrors({});
    setEditingUserId(user.id);
    setPhotoPreview(user.profile_photo ? getAvatarUrl(user.profile_photo) : null);
    setExistingPhotoPath(user.profile_photo);
    setModalTab('Profile');
    setIsModalOpen(true);
  };

  const handleDeleteClick = async (userId, userName) => {
    const confirmed = await confirm(`Are you sure you want to delete the user "${userName}"?`, 'Delete User');
    if (!confirmed) {
      return;
    }

    crmFetch(`${apiBaseUrl}/users?id=${userId}`, {
      method: 'DELETE'
    })
    .then(res => res.json())
    .then(data => {
      if (data.success) {
        toast.success(_t("User deleted successfully."));
        fetchUsers();
      } else {
        toast.error('Error deleting user: ' + data.error);
      }
    })
    .catch(() => {
      setUsers(users.filter(u => u.id !== userId));
      toast.success(_t("User deleted (local fallback)."));
    });
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const errors = {};

    if (!form.first_name || !form.first_name.trim()) {
      errors.first_name = 'First name is required.';
    }
    if (!form.last_name || !form.last_name.trim()) {
      errors.last_name = 'Last name is required.';
    }
    if (!form.email || !form.email.trim()) {
      errors.email = 'Email address is required.';
    } else if (!validateEmail(form.email)) {
      errors.email = 'Please enter a valid email address.';
    }
    if (form.contact && !validatePhone(form.contact)) {
      errors.contact = 'Please enter a valid contact number (7-15 digits).';
    }
    if (editingUserId === null && (!form.password || !form.password.trim())) {
      errors.password = 'Password is required for new accounts.';
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      setModalTab('Profile');
      return;
    }
    setFormErrors({});

    const formData = new FormData();
    if (editingUserId !== null) {
      formData.append('id', editingUserId);
    }
    formData.append('first_name', form.first_name);
    formData.append('last_name', form.last_name);
    formData.append('email', form.email);
    formData.append('contact', form.contact);
    formData.append('gender', form.gender);
    formData.append('address', form.address);
    formData.append('role', form.role);
    formData.append('assigned_apps', JSON.stringify(form.assigned_apps));
    formData.append('is_active', form.is_active ? '1' : '0');
    formData.append('sync_to_hrms', form.sync_to_hrms ? '1' : '0');
    if (form.office_id) {
      formData.append('office_id', form.office_id);
    }
    
    if (form.password) {
      formData.append('password', form.password);
    } else if (editingUserId === null) {
      toast.warning(_t("Password is required for new accounts."));
      return;
    }

    if (photoFile) {
      formData.append('profile_photo', photoFile);
    }

    setIsSubmitting(true);
    crmFetch(`${apiBaseUrl}/users`, {
      method: 'POST',
      body: formData
    })
    .then(res => res.json())
    .then(data => {
      if (data.success) {
        fetchUsers();
        setIsModalOpen(false);
        resetForm();
        
        if (editingUserId === null) {
          if (data.email_sent) {
            toast.success(_t("User created and Welcome Email sent!"));
          } else if (data.email_error) {
            toast.warning(`User created, but email failed: ${data.email_error}`);
          } else {
            toast.success(_t("User created successfully!"));
          }
        } else {
          toast.success(_t("User updated successfully!"));
        }
      } else {
        toast.error('Error: ' + data.error);
      }
    })
    .catch((err) => {
      toast.error(_t("API error. Check connection."));
      console.warn('Failed to post to API, falling back to local update:', err);
      if (editingUserId !== null) {
        setUsers(users.map(u => 
          u.id === editingUserId 
            ? {
                ...u,
                first_name: form.first_name,
                last_name: form.last_name,
                email: form.email,
                contact: form.contact,
                gender: form.gender,
                address: form.address,
                profile_photo: photoPreview || existingPhotoPath,
                role: form.role,
                assigned_apps: form.assigned_apps
              }
            : u
        ));
      } else {
        const localNewUser = {
          id: Date.now(),
          first_name: form.first_name,
          last_name: form.last_name,
          email: form.email,
          contact: form.contact,
          gender: form.gender,
          address: form.address,
          profile_photo: photoPreview,
          role: form.role,
          assigned_apps: form.assigned_apps
        };
        setUsers([localNewUser, ...users]);
      }
      setIsModalOpen(false);
      resetForm();
    })
    .finally(() => {
      setIsSubmitting(false);
    });
  };

  const resetForm = () => {
    setForm({
      first_name: '',
      last_name: '',
      email: '',
      contact: '',
      gender: 'Male',
      address: '',
      password: '',
      role: 'Sales Associate',
      assigned_apps: [],
      is_active: true,
      sync_to_hrms: false,
      office_id: '',
      employee_id: null,
      emp_code: null
    });
    setPhotoFile(null);
    setPhotoPreview(null);
    setExistingPhotoPath(null);
    setEditingUserId(null);
    setFormErrors({});
    setModalTab('Profile');
  };

  const getAvatarUrl = (photoPath) => {
    if (!photoPath) return null;
    if (photoPath.startsWith('data:') || photoPath.startsWith('blob:') || photoPath.startsWith('http')) {
      return photoPath;
    }
    return `${apiBaseUrl}/${photoPath}`;
  };

  const getInitials = (user) => {
    const first = user.first_name ? user.first_name.charAt(0) : '';
    const last = user.last_name ? user.last_name.charAt(0) : '';
    return (first + last).toUpperCase() || 'U';
  };

  const renderRoleBadge = (role) => {
    switch (role) {
      case 'Admin':
        return <Badge variant="default" className="bg-neutral-900 text-white font-medium text-xs px-2.5 py-0.5 rounded-full shadow-2xs whitespace-nowrap">{_t("Admin")}</Badge>;
      case 'Manager':
        return <Badge variant="secondary" className="bg-blue-50 text-blue-700 border border-blue-200/80 font-medium text-xs px-2.5 py-0.5 rounded-full whitespace-nowrap">{_t("Manager")}</Badge>;
      case 'Employee':
        return <Badge variant="secondary" className="bg-emerald-50 text-emerald-700 border border-emerald-200/80 font-medium text-xs px-2.5 py-0.5 rounded-full whitespace-nowrap">{_t("Employee")}</Badge>;
      case 'Sales Associate':
      default:
        return <Badge variant="outline" className="text-neutral-700 border-neutral-200 bg-neutral-50/50 font-medium text-xs px-2.5 py-0.5 rounded-full whitespace-nowrap">{role || 'Sales Associate'}</Badge>;
    }
  };

  const renderAppBadges = (assignedApps) => {
    if (!assignedApps || assignedApps.length === 0) {
      return <span className="text-xs text-neutral-400 italic whitespace-nowrap">{_t("None")}</span>;
    }
    return (
      <div className="flex items-center gap-1.5 whitespace-nowrap">
        {assignedApps.map(app => (
          <span 
            key={app} 
            className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-neutral-100 text-neutral-800 border border-neutral-200/80 whitespace-nowrap shadow-2xs"
          >
            {app.toUpperCase()}
          </span>
        ))}
      </div>
    );
  };

  const filteredUsers = users.filter(u => {
    const fullName = `${u.first_name} ${u.last_name}`.toLowerCase();
    const email = (u.email || '').toLowerCase();
    const role = (u.role || '').toLowerCase();
    const term = searchTerm.toLowerCase();

    return fullName.includes(term) || email.includes(term) || role.includes(term);
  });

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-neutral-900">{_t("User Management")}</h1>
            <span className="px-2.5 py-0.5 text-xs font-semibold rounded-full bg-neutral-100 text-neutral-700 border border-neutral-200">
              {filteredUsers.length}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-neutral-500 mt-1">{_t("Manage team members, roles, permissions, and module access")}</p>
        </div>
        
        <div className="flex items-center gap-3">
          <div className="relative w-64 sm:w-72">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-neutral-400" />
            <Input
              type="text"
              placeholder={_t("Search by name, email, or role...")}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-9 pr-8 h-9 bg-white"
            />
            {searchTerm && (
              <button 
                onClick={() => setSearchTerm('')} 
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <Button onClick={handleOpenAddModal} className="gap-2 h-9 shadow-xs whitespace-nowrap">
            <Plus className="h-4 w-4" />
            <span>{_t("Add User")}</span>
          </Button>
        </div>
      </div>

      {/* Main Tabular View Card */}
      <Card className="overflow-hidden border border-neutral-200/80 shadow-xs bg-white rounded-xl">
        <Table className="whitespace-nowrap">
          <TableHeader>
            <TableRow className="whitespace-nowrap">
              <TableHead className="whitespace-nowrap w-12 text-center">#</TableHead>
              <TableHead className="whitespace-nowrap w-[240px]">{_t("User")}</TableHead>
              <TableHead className="whitespace-nowrap w-[130px]">{_t("Role")}</TableHead>
              <TableHead className="whitespace-nowrap">{_t("Email")}</TableHead>
              <TableHead className="whitespace-nowrap">{_t("Contact")}</TableHead>
              <TableHead className="whitespace-nowrap">{_t("Assigned Modules")}</TableHead>
              <TableHead className="whitespace-nowrap">{_t("Address")}</TableHead>
              <TableHead className="whitespace-nowrap text-right w-[120px]">{_t("Actions")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredUsers.length > 0 ? (
              filteredUsers.map((user, idx) => (
                <TableRow key={user.id} className="whitespace-nowrap">
                  {/* Serial Number # */}
                  <TableCell className="whitespace-nowrap font-mono text-xs text-neutral-400 text-center w-12">
                    {idx + 1}
                  </TableCell>

                  {/* User Avatar + Full Name */}
                  <TableCell className="whitespace-nowrap">
                    <div className="flex items-center gap-3 whitespace-nowrap">
                      <div className="h-9 w-9 rounded-full bg-neutral-100 border border-neutral-200 flex items-center justify-center overflow-hidden flex-shrink-0 text-xs font-semibold text-neutral-700 shadow-2xs">
                        {user.profile_photo ? (
                          <img
                            src={getAvatarUrl(user.profile_photo)}
                            alt={user.first_name}
                            className="w-full h-full object-cover"
                            onError={(e) => {
                              e.target.style.display = 'none';
                            }}
                          />
                        ) : (
                          getInitials(user)
                        )}
                      </div>
                      <div className="flex flex-col min-w-0 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-neutral-900 text-sm whitespace-nowrap">
                            {user.first_name} {user.last_name}
                          </span>
                          {user.emp_code && (
                            <span className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                              {user.emp_code}
                            </span>
                          )}
                          {user.office_name ? (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                              {user.office_name}
                            </span>
                          ) : offices.length > 0 ? (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">
                              {_t("No Office")}
                            </span>
                          ) : null}
                          {Number(user.is_active ?? 1) === 0 && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200">
                              {_t("Disabled")}
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-neutral-500 whitespace-nowrap">
                          {user.gender || 'Not specified'}
                        </span>
                      </div>
                    </div>
                  </TableCell>

                  {/* Role Badge */}
                  <TableCell className="whitespace-nowrap">
                    {renderRoleBadge(user.role)}
                  </TableCell>

                  {/* Email */}
                  <TableCell className="whitespace-nowrap">
                    <div className="flex items-center gap-1.5 text-xs sm:text-sm text-neutral-600 whitespace-nowrap">
                      <Mail className="h-3.5 w-3.5 text-neutral-400 flex-shrink-0" />
                      <span title={user.email}>{user.email}</span>
                    </div>
                  </TableCell>

                  {/* Contact */}
                  <TableCell className="whitespace-nowrap">
                    <div className="flex items-center gap-1.5 text-xs sm:text-sm text-neutral-600 whitespace-nowrap">
                      <Phone className="h-3.5 w-3.5 text-neutral-400 flex-shrink-0" />
                      <span>{user.contact || '—'}</span>
                    </div>
                  </TableCell>

                  {/* Assigned Modules */}
                  <TableCell className="whitespace-nowrap">
                    {renderAppBadges(user.assigned_apps)}
                  </TableCell>

                  {/* Address */}
                  <TableCell className="whitespace-nowrap">
                    <div className="flex items-center gap-1.5 text-xs sm:text-sm text-neutral-600 whitespace-nowrap" title={user.address}>
                      <MapPin className="h-3.5 w-3.5 text-neutral-400 flex-shrink-0" />
                      <span>{user.address || '—'}</span>
                    </div>
                  </TableCell>

                  {/* Actions */}
                  <TableCell className="text-right whitespace-nowrap">
                    <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                      {currentUser && currentUser.id !== user.id && (
                        <Button 
                          variant="ghost" 
                          size="icon"
                          onClick={() => handleImpersonateClick(user)}
                          title={`Impersonate ${user.first_name}`}
                          className="h-8 w-8 text-neutral-500 hover:text-blue-600 hover:bg-blue-50 cursor-pointer"
                        >
                          <User className="h-3.5 w-3.5" />
                        </Button>
                      )}
                      <Button 
                        variant="ghost" 
                        size="icon"
                        onClick={() => handleOpenEditModal(user)}
                        title={_t("Edit User")}
                        className="h-8 w-8 text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 cursor-pointer"
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                      </Button>
                      <Button 
                        variant="ghost" 
                        size="icon"
                        onClick={() => handleDeleteClick(user.id, `${user.first_name} ${user.last_name}`)}
                        title={_t("Delete User")}
                        className="h-8 w-8 text-neutral-500 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={8} className="h-36 text-center text-neutral-500 text-sm whitespace-nowrap">
                  <div className="flex flex-col items-center justify-center gap-1.5 py-6">
                    <User className="h-7 w-7 text-neutral-300 mb-1" />
                    <span className="font-medium text-neutral-700">{_t("No users found")}</span>
                    <span className="text-xs text-neutral-400">{_t("Try adjusting your search criteria")}</span>
                  </div>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Card>

      {/* USER FORM MODAL (CREATE OR EDIT) */}
      <Dialog open={isModalOpen} onClose={() => setIsModalOpen(false)} maxWidth="lg">
        <DialogHeader>
          <DialogTitle>
            {editingUserId !== null ? _t("Edit User Account") : _t("Create User Account")}
          </DialogTitle>
        </DialogHeader>

        {/* Tab Navigation */}
        <div className="flex border-b border-neutral-200 -mx-6 px-6 bg-neutral-50/70 -mt-2 mb-5">
          <button 
            onClick={() => setModalTab('Profile')}
            type="button"
            className={cn(
              "px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer",
              modalTab === 'Profile' 
                ? "border-neutral-900 text-neutral-900" 
                : "border-transparent text-neutral-500 hover:text-neutral-900"
            )}
          >
            {_t("User Profile")}
          </button>
          <button 
            onClick={() => setModalTab('Apps')}
            type="button"
            className={cn(
              "px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer",
              modalTab === 'Apps' 
                ? "border-neutral-900 text-neutral-900" 
                : "border-transparent text-neutral-500 hover:text-neutral-900"
            )}
          >
            {_t("Application Access")}
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {modalTab === 'Profile' ? (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-neutral-600">{_t("Role")}</label>
                <Select
                  value={form.role}
                  onChange={(e) => setForm({ ...form, role: e.target.value })}
                  disabled={editingUserId !== null && activeRole !== 'Superadmin' && form.role === 'Admin'}
                  className="bg-white"
                >
                  <option value="Admin">{_t("Admin")}</option>
                  <option value="Manager">{_t("Manager")}</option>
                  <option value="Sales Associate">{_t("Sales Associate")}</option>
                  <option value="Employee">{_t("Employee")}</option>
                </Select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-lg border border-neutral-200 bg-neutral-50/75">
                <label className="flex items-center justify-between gap-2 text-xs font-medium text-neutral-700 cursor-pointer">
                  <span>{_t("Link to HRMS Employee Directory")} {form.emp_code ? `(${form.emp_code})` : ''}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(form.sync_to_hrms || form.assigned_apps.includes('hrms'))}
                    onChange={(e) => setForm({ ...form, sync_to_hrms: e.target.checked })}
                    className="h-4 w-4 rounded border-neutral-300"
                  />
                </label>
                {editingUserId !== null && (!currentUser || Number(currentUser.id) !== Number(editingUserId)) && (
                  <label className="flex items-center justify-between gap-2 text-xs font-medium text-neutral-700 cursor-pointer">
                    <span>{_t("Account Active (Can Sign In)")}</span>
                    <input
                      type="checkbox"
                      checked={Boolean(form.is_active)}
                      onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                      className="h-4 w-4 rounded border-neutral-300"
                    />
                  </label>
                )}
              </div>

              {offices.length > 0 && (
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wider text-neutral-600">
                    {_t("Assigned Office (HRMS & Attendance)")}
                  </label>
                  <Select
                    value={form.office_id}
                    onChange={(e) => setForm({ ...form, office_id: e.target.value, sync_to_hrms: Boolean(e.target.value) || form.sync_to_hrms })}
                    className="bg-white"
                  >
                    <option value="">{_t("Select Office...")}</option>
                    {offices.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}{o.city ? ` (${o.city})` : ''}{Number(o.is_default) === 1 ? ' — Default' : ''}
                      </option>
                    ))}
                  </Select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wider text-neutral-600">{_t("First Name *")}</label>
                  <Input
                    type="text"
                    required
                    placeholder={_t("e.g. Jane")}
                    value={form.first_name}
                    onChange={(e) => {
                      setForm({ ...form, first_name: e.target.value });
                      if (formErrors.first_name) setFormErrors({ ...formErrors, first_name: null });
                    }}
                    className={cn("bg-white", formErrors.first_name && "border-red-500")}
                  />
                  {formErrors.first_name && <span className="text-[11px] text-red-600 font-medium">{formErrors.first_name}</span>}
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wider text-neutral-600">{_t("Last Name *")}</label>
                  <Input
                    type="text"
                    required
                    placeholder={_t("e.g. Doe")}
                    value={form.last_name}
                    onChange={(e) => {
                      setForm({ ...form, last_name: e.target.value });
                      if (formErrors.last_name) setFormErrors({ ...formErrors, last_name: null });
                    }}
                    className={cn("bg-white", formErrors.last_name && "border-red-500")}
                  />
                  {formErrors.last_name && <span className="text-[11px] text-red-600 font-medium">{formErrors.last_name}</span>}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wider text-neutral-600">{_t("Email Address *")}</label>
                  <Input
                    type="email"
                    required
                    placeholder={_t("jane.doe@company.com")}
                    value={form.email}
                    onChange={(e) => {
                      setForm({ ...form, email: e.target.value });
                      if (formErrors.email) setFormErrors({ ...formErrors, email: null });
                    }}
                    className={cn("bg-white", formErrors.email && "border-red-500")}
                  />
                  {formErrors.email && <span className="text-[11px] text-red-600 font-medium">{formErrors.email}</span>}
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wider text-neutral-600">{_t("Contact Number")}</label>
                  <Input
                    type="text"
                    placeholder="e.g. +1 (555) 012-3456"
                    value={form.contact}
                    onChange={(e) => {
                      setForm({ ...form, contact: e.target.value });
                      if (formErrors.contact) setFormErrors({ ...formErrors, contact: null });
                    }}
                    className={cn("bg-white", formErrors.contact && "border-red-500")}
                  />
                  {formErrors.contact && <span className="text-[11px] text-red-600 font-medium">{formErrors.contact}</span>}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wider text-neutral-600">{_t("Gender")}</label>
                  <Select
                    value={form.gender}
                    onChange={(e) => setForm({ ...form, gender: e.target.value })}
                    className="bg-white"
                  >
                    <option>{_t("Male")}</option>
                    <option>{_t("Female")}</option>
                    <option>{_t("Other")}</option>
                    <option>{_t("Prefer not to say")}</option>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wider text-neutral-600">
                    {_t("Password")} {editingUserId !== null ? '(leave blank to keep unchanged)' : '*'}
                  </label>
                  <Input
                    type="password"
                    required={editingUserId === null}
                    placeholder="••••••••"
                    value={form.password}
                    onChange={(e) => {
                      setForm({ ...form, password: e.target.value });
                      if (formErrors.password) setFormErrors({ ...formErrors, password: null });
                    }}
                    className={cn("bg-white", formErrors.password && "border-red-500")}
                  />
                  {formErrors.password && <span className="text-[11px] text-red-600 font-medium">{formErrors.password}</span>}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-neutral-600">{_t("Address")}</label>
                <textarea
                  rows="2"
                  placeholder={_t("Enter street, city, state, zip code...")}
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  className="flex w-full rounded-lg border border-neutral-200 bg-white px-3.5 py-2 text-sm text-neutral-900 shadow-sm transition-colors placeholder:text-neutral-400 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-neutral-900 focus-visible:border-neutral-900 resize-y"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-neutral-600">{_t("Profile Photo")}</label>
                <div className="flex items-center gap-4 p-3 bg-neutral-50/75 border border-neutral-200 rounded-lg">
                  <div className="h-14 w-14 rounded-full bg-neutral-200 border border-neutral-300 flex items-center justify-center overflow-hidden flex-shrink-0 text-neutral-500">
                    {photoPreview ? (
                      <img src={photoPreview} alt="Preview" className="w-full h-full object-cover" />
                    ) : (
                      <Upload className="h-5 w-5" />
                    )}
                  </div>
                  <div>
                    <label htmlFor="user-photo-upload" className="inline-flex items-center justify-center h-8 px-3 rounded-md text-xs font-medium border border-neutral-200 bg-white hover:bg-neutral-100 text-neutral-800 shadow-2xs cursor-pointer transition-colors">
                      {_t("Choose Photo")}
                    </label>
                    <input
                      id="user-photo-upload"
                      type="file"
                      accept="image/*"
                      style={{ display: 'none' }}
                      onChange={handleFileChange}
                    />
                    <p className="text-[11px] text-neutral-500 mt-1">{_t("Supports JPG, PNG, WEBP, or GIF. Max 2MB.")}</p>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4 pt-1">
              <label className="text-xs font-semibold uppercase tracking-wider text-neutral-600">{_t("Provision Applications")}</label>
              {availableApps.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 bg-neutral-50/75 rounded-lg border border-neutral-200">
                  {availableApps.map(appId => {
                    const app = appDetails[appId] || { name: appNames[appId] || appId, desc: 'Application module access' };
                    const isChecked = form.assigned_apps.includes(appId);
                    return (
                      <label 
                        key={appId} 
                        className={cn(
                          "flex items-start gap-3 p-3.5 border rounded-lg cursor-pointer transition-colors",
                          isChecked 
                            ? "bg-white border-neutral-900 shadow-2xs" 
                            : "bg-white/60 border-neutral-200 hover:bg-white"
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setForm({ ...form, assigned_apps: [...form.assigned_apps, appId] });
                            } else {
                              setForm({ ...form, assigned_apps: form.assigned_apps.filter(a => a !== appId) });
                            }
                          }}
                          className="mt-1 accent-neutral-900"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-neutral-900">{app.name}</div>
                          <div className="text-[11px] text-neutral-500 mt-0.5 leading-snug">{app.desc}</div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              ) : (
                <p className="text-sm text-neutral-500 italic">{_t("No applications available for this tenant.")}</p>
              )}
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsModalOpen(false)}
              disabled={isSubmitting}
            >
              {_t("Cancel")}
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting}
            >
              {isSubmitting ? _t("Saving...") : (editingUserId !== null ? 'Update User' : 'Add User')}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>
    </div>
  );
};

export default Users;
