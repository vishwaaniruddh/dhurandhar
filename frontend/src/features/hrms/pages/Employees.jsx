import { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { createPortal } from 'react-dom';
import { apiBaseUrl, basePath, crmFetch } from '../../../utils/env.js';
import { useHRMS } from '../context/HRMSContext';
import { useConfirm } from '../../../components/NotificationContext';
import { isManagementRole, ERP_ROLE_OPTIONS, APP_OPTIONS } from '../../../utils/roles.js';
import {
  Search, Plus, Edit3, X, User, Mail, Phone, MapPin,
  Calendar, Briefcase, Building, Eye, FileText, Upload,
  Download, Trash2, CheckSquare, Square, ArrowRightLeft,
  UserMinus, Printer, CheckCircle2, AlertCircle, RefreshCw,
  ExternalLink, ShieldCheck, Users, UserCheck, Clock, Check,
  IndianRupee, Calculator, GitMerge, SlidersHorizontal
} from 'lucide-react';
import { Card, CardContent } from '../../../components/ui/card';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Select } from '../../../components/ui/select';
import { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '../../../components/ui/dialog';
import { useI18n } from '../../../i18n/I18nContext';

const statusBadges = {
  'Active': 'success',
  'On Probation': 'warning',
  'Resigned': 'purple',
  'Terminated': 'destructive',
};

const docCategories = [
  'Aadhaar Card',
  'PAN Card',
  'Passport / ID Proof',
  'Educational Certificate',
  'Experience / Relieving Letter',
  'Offer / Appointment Letter',
  'Resume',
  'Other'
];

const Employees = () => {
  const { t: _t } = useI18n();
  const { toast, tenantId, activeRole, user: currentUser } = useHRMS();
  const confirm = useConfirm();
  const navigate = useNavigate();

  const [employees, setEmployees] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [designations, setDesignations] = useState([]);
  const [offices, setOffices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterDept, setFilterDept] = useState('');
  const [filterOffice, setFilterOffice] = useState('');
  const [filterType, setFilterType] = useState('');
  const [filterStatus, setFilterStatus] = useState('All');
  const [selectedEmpIds, setSelectedEmpIds] = useState([]);
  const [bulkOfficeId, setBulkOfficeId] = useState('');
  const [assigningOffice, setAssigningOffice] = useState(false);
  const [updatingOfficeEmpId, setUpdatingOfficeEmpId] = useState(null);
  const [submittingEmployee, setSubmittingEmployee] = useState(false);
  const tenantGrantedAppIds = useMemo(() => {
    const validIds = new Set(APP_OPTIONS.map(a => a.id));
    if (activeRole === 'Superadmin') {
      const tApps = Array.isArray(currentUser?.tenant_apps) ? currentUser.tenant_apps : [];
      const cleaned = tApps.map(a => String(a || '').trim().toLowerCase()).filter(id => validIds.has(id));
      return cleaned.length > 0 ? cleaned : APP_OPTIONS.map(a => a.id);
    }
    const raw = Array.isArray(currentUser?.tenant_apps) && currentUser.tenant_apps.length > 0
      ? currentUser.tenant_apps
      : (Array.isArray(currentUser?.apps) ? currentUser.apps : []);
    const cleaned = Array.from(new Set(
      raw.map(a => String(a || '').trim().toLowerCase()).filter(id => validIds.has(id))
    ));
    return cleaned.length > 0 ? cleaned : ['crm'];
  }, [activeRole, currentUser]);

  const visibleAppOptions = useMemo(
    () => APP_OPTIONS.filter(a => tenantGrantedAppIds.includes(a.id)),
    [tenantGrantedAppIds]
  );

  const [showModal, setShowModal] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState(null);

  // Drawer & Tabs
  const [showDrawer, setShowDrawer] = useState(false);
  const [selectedEmployee, setSelectedEmployee] = useState(null);
  const [activeTab, setActiveTab] = useState('personal');

  // Documents State
  const [documents, setDocuments] = useState([]);
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [showDocModal, setShowDocModal] = useState(false);
  const [docCategory, setDocCategory] = useState('Aadhaar Card');
  const [selectedFile, setSelectedFile] = useState(null);
  const [filePreview, setFilePreview] = useState(null);
  const [previewDocModal, setPreviewDocModal] = useState(false);
  const [docToPreview, setDocToPreview] = useState(null);
  const [uploadingDoc, setUploadingDoc] = useState(false);

  // Onboarding State
  const [onboardingData, setOnboardingData] = useState({ tasks: [], total: 0, completed: 0, progress: 0 });
  const [loadingOnboard, setLoadingOnboard] = useState(false);
  const [customTaskName, setCustomTaskName] = useState('');
  const [customTaskCategory, setCustomTaskCategory] = useState('General');

  // Transfers State
  const [transfers, setTransfers] = useState([]);
  const [loadingTransfers, setLoadingTransfers] = useState(false);
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [transferForm, setTransferForm] = useState({
    to_department_id: '',
    to_designation_id: '',
    to_manager_id: '',
    transfer_date: new Date().toISOString().split('T')[0],
    reason: ''
  });
  const [submittingTransfer, setSubmittingTransfer] = useState(false);

  // Offboarding State
  const [resignation, setResignation] = useState(null);
  const [loadingResignation, setLoadingResignation] = useState(false);
  const [showResignModal, setShowResignModal] = useState(false);
  const [resignForm, setResignForm] = useState({
    resignation_date: new Date().toISOString().split('T')[0],
    requested_last_date: '',
    notice_period_days: 30,
    reason: ''
  });
  const [submittingResign, setSubmittingResign] = useState(false);
  const [showRelievingModal, setShowRelievingModal] = useState(false);

  // Employee Assets State
  const [empAssets, setEmpAssets] = useState([]);
  const [loadingEmpAssets, setLoadingEmpAssets] = useState(false);

  // Employee Salary Structure State
  const [empSalary, setEmpSalary] = useState(null);
  const [loadingSalary, setLoadingSalary] = useState(false);

  // Merge Duplicates Modal State
  const [showMergeModal, setShowMergeModal] = useState(false);
  const [mergeTargetId, setMergeTargetId] = useState('');
  const [mergeSourceId, setMergeSourceId] = useState('');
  const [merging, setMerging] = useState(false);
  const [syncingUsers, setSyncingUsers] = useState(false);

  // Main Form State
  const [form, setForm] = useState({
    first_name: '', last_name: '', email: '', phone: '', gender: '', dob: '',
    blood_group: '', address: '', department_id: '', office_id: '', designation_id: '',
    reporting_manager_id: '',
    date_of_joining: '', employment_type: 'Full-time', status: 'Active',
    bank_name: '', account_number: '', ifsc_code: '', pan_number: '',
    create_login: true, user_role: 'Employee', user_password: '',
    assigned_apps: ['hrms'], user_is_active: true, has_linked_login: false
  });

  const fetchEmployees = useCallback(() => {
    setLoading(true);
    fetch(`${apiBaseUrl}/hrms/employees?tenant_id=${tenantId}`)
      .then(res => res.json())
      .then(data => { if (data.success) setEmployees(data.data || []); })
      .finally(() => setLoading(false));
  }, [tenantId]);

  useEffect(() => { fetchEmployees(); }, [fetchEmployees]);

  useEffect(() => {
    fetch(`${apiBaseUrl}/hrms/departments?tenant_id=${tenantId}`)
      .then(res => res.json())
      .then(data => { if (data.success) setDepartments(data.data || []); });
    fetch(`${apiBaseUrl}/hrms/designations?tenant_id=${tenantId}`)
      .then(res => res.json())
      .then(data => { if (data.success) setDesignations(data.data || []); });
    fetch(`${apiBaseUrl}/hrms/offices?tenant_id=${tenantId}`)
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          const list = data.data || [];
          setOffices(list);
          const def = list.find(o => Number(o.is_default) === 1) || list[0];
          if (def) setBulkOfficeId(prev => prev || String(def.id));
        }
      });
  }, [tenantId]);

  // Tab data fetching
  const fetchDocuments = useCallback((empId) => {
    if (!empId) return;
    setLoadingDocs(true);
    fetch(`${apiBaseUrl}/hrms/documents?employee_id=${empId}&tenant_id=${tenantId}`)
      .then(r => r.json())
      .then(res => { if (res.success) setDocuments(res.data || []); })
      .finally(() => setLoadingDocs(false));
  }, [tenantId]);

  const fetchOnboarding = useCallback((empId) => {
    if (!empId) return;
    setLoadingOnboard(true);
    fetch(`${apiBaseUrl}/hrms/onboarding?employee_id=${empId}&tenant_id=${tenantId}`)
      .then(r => r.json())
      .then(res => { if (res.success) setOnboardingData(res.data || { tasks: [], total: 0, completed: 0, progress: 0 }); })
      .finally(() => setLoadingOnboard(false));
  }, [tenantId]);

  const fetchTransfers = useCallback((empId) => {
    if (!empId) return;
    setLoadingTransfers(true);
    fetch(`${apiBaseUrl}/hrms/transfers?employee_id=${empId}&tenant_id=${tenantId}`)
      .then(r => r.json())
      .then(res => { if (res.success) setTransfers(res.data || []); })
      .finally(() => setLoadingTransfers(false));
  }, [tenantId]);

  const fetchResignation = useCallback((empId) => {
    if (!empId) return;
    setLoadingResignation(true);
    fetch(`${apiBaseUrl}/hrms/resignations?employee_id=${empId}&tenant_id=${tenantId}`)
      .then(r => r.json())
      .then(res => { if (res.success) setResignation(res.data || null); })
      .finally(() => setLoadingResignation(false));
  }, [tenantId]);

  const fetchEmpAssets = useCallback((empId) => {
    if (!empId) return;
    setLoadingEmpAssets(true);
    fetch(`${apiBaseUrl}/hrms/assets?employee_id=${empId}`, { headers: { 'X-Tenant-ID': tenantId } })
      .then(r => r.json())
      .then(res => { if (res.success) setEmpAssets(res.data || []); })
      .finally(() => setLoadingEmpAssets(false));
  }, [tenantId]);

  const fetchSalaryStructure = useCallback((empId) => {
    if (!empId) return;
    setLoadingSalary(true);
    fetch(`${apiBaseUrl}/hrms/payroll?action=structure&employee_id=${empId}&tenant_id=${tenantId}`)
      .then(r => r.json())
      .then(res => {
        if (res.success && res.data) {
          const s = Array.isArray(res.data) ? res.data[0] : res.data;
          setEmpSalary(s || null);
        }
      })
      .catch(() => {})
      .finally(() => setLoadingSalary(false));
  }, [tenantId]);

  const handleAcknowledgeAsset = (assignmentId) => {
    fetch(`${apiBaseUrl}/hrms/assets?action=acknowledge`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-Tenant-ID': tenantId },
      body: JSON.stringify({ assignment_id: assignmentId })
    })
      .then(r => r.json())
      .then(res => {
        if (res.success) {
          toast.success(_t("Asset receipt acknowledged!"));
          if (selectedEmployee) fetchEmpAssets(selectedEmployee.id);
        } else {
          toast.error(res.error || 'Acknowledgment failed.');
        }
      });
  };

  useEffect(() => {
    if (!selectedEmployee) return;
    if (activeTab === 'personal') { /* already loaded */ }
    if (activeTab === 'salary') fetchSalaryStructure(selectedEmployee.id);
    if (activeTab === 'documents') fetchDocuments(selectedEmployee.id);
    if (activeTab === 'onboarding') fetchOnboarding(selectedEmployee.id);
    if (activeTab === 'transfers') fetchTransfers(selectedEmployee.id);
    if (activeTab === 'offboarding') fetchResignation(selectedEmployee.id);
    if (activeTab === 'assets') fetchEmpAssets(selectedEmployee.id);
  }, [activeTab, selectedEmployee, fetchDocuments, fetchOnboarding, fetchTransfers, fetchResignation, fetchEmpAssets, fetchSalaryStructure]);

  const resetForm = () => {
    setForm({
      first_name: '', last_name: '', email: '', phone: '', gender: '', dob: '',
      blood_group: '', address: '', department_id: '', office_id: '', designation_id: '',
      reporting_manager_id: '',
      date_of_joining: '', employment_type: 'Full-time', status: 'Active',
      bank_name: '', account_number: '', ifsc_code: '', pan_number: '',
      create_login: true, user_role: 'Employee', user_password: '',
      assigned_apps: ['hrms'], user_is_active: true, has_linked_login: false
    });
    setEditingEmployee(null);
  };

  const openAddModal = () => {
    const defaultOffice = offices.find(o => Number(o.is_default) === 1) || offices[0];
    const defaultApps = tenantGrantedAppIds.length > 0 ? [...tenantGrantedAppIds] : ['crm'];
    setForm({
      first_name: '', last_name: '', email: '', phone: '', gender: '', dob: '',
      blood_group: '', address: '', department_id: '',
      office_id: defaultOffice ? String(defaultOffice.id) : '',
      designation_id: '',
      reporting_manager_id: '',
      date_of_joining: '', employment_type: 'Full-time', status: 'Active',
      bank_name: '', account_number: '', ifsc_code: '', pan_number: '',
      create_login: true, user_role: 'Employee', user_password: '',
      assigned_apps: defaultApps, user_is_active: true, has_linked_login: false
    });
    setEditingEmployee(null);
    setShowModal(true);
  };

  const openEditModal = (emp) => {
    crmFetch(`${apiBaseUrl}/hrms/employees?id=${emp.id}&tenant_id=${tenantId}`)
      .then(res => res.json())
      .then(data => {
        if (data.success && data.data) {
          const e = data.data;
          const hasLogin = Boolean(e.user_id);
          const rawEmpApps = Array.isArray(e.user_apps) ? e.user_apps.map(a => String(a || '').trim().toLowerCase()) : [];
          const scopedEmpApps = rawEmpApps.filter(a => tenantGrantedAppIds.includes(a));
          setForm({
            first_name: e.first_name || '', last_name: e.last_name || '',
            email: e.email || '', phone: e.phone || '', gender: e.gender || '',
            dob: e.dob || '', blood_group: e.blood_group || '', address: e.address || '',
            department_id: e.department_id || '', office_id: e.office_id || '', designation_id: e.designation_id || '',
            reporting_manager_id: e.reporting_manager_id || '',
            date_of_joining: e.date_of_joining || '', employment_type: e.employment_type || 'Full-time',
            status: e.status || 'Active',
            bank_name: e.bank_details?.bank_name || '', account_number: e.bank_details?.account_number || '',
            ifsc_code: e.bank_details?.ifsc_code || '', pan_number: e.bank_details?.pan_number || '',
            create_login: hasLogin,
            user_role: e.user_role || 'Employee',
            user_password: '',
            assigned_apps: scopedEmpApps.length > 0 ? scopedEmpApps : [...tenantGrantedAppIds],
            user_is_active: Number(e.user_is_active ?? 1) !== 0,
            has_linked_login: hasLogin
          });
          setEditingEmployee(e);
          setShowModal(true);
        }
      });
  };

  const toggleAssignedApp = (appId) => {
    setForm(prev => {
      const exists = prev.assigned_apps.includes(appId);
      const next = exists ? prev.assigned_apps.filter(a => a !== appId) : [...prev.assigned_apps, appId];
      return { ...prev, assigned_apps: next };
    });
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (submittingEmployee) return;
    if (!form.first_name || !form.last_name) {
      toast.error(_t("First name and last name are required."));
      return;
    }
    const cleanEmail = (form.email || '').trim();
    if (form.create_login && !cleanEmail) {
      toast.error(_t("Work Email is required when granting system login access."));
      return;
    }
    if (cleanEmail) {
      const dupEmp = employees.find(emp => (
        (!editingEmployee || Number(emp.id) !== Number(editingEmployee.id))
        && (emp.email || '').trim().toLowerCase() === cleanEmail.toLowerCase()
      ));
      if (dupEmp) {
        toast.error(`Duplicate email: ${cleanEmail} is already used by ${dupEmp.first_name} ${dupEmp.last_name} (${dupEmp.emp_code}).`);
        return;
      }
    }
    if (form.user_password && form.user_password.length < 6) {
      toast.error(_t("Login password must be at least 6 characters long."));
      return;
    }

    const cleanAssignedApps = form.assigned_apps.filter(a => tenantGrantedAppIds.includes(a));
    const payload = {
      ...form,
      email: cleanEmail,
      assigned_apps: cleanAssignedApps.length > 0 ? cleanAssignedApps : [...tenantGrantedAppIds],
      tenant_id: tenantId,
    };
    const isEdit = !!editingEmployee;
    if (isEdit) payload.id = editingEmployee.id;

    setSubmittingEmployee(true);
    crmFetch(`${apiBaseUrl}/hrms/employees`, {
      method: isEdit ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          const ua = data.user_account;
          if (!isEdit) {
            if (ua?.created) {
              const pwdHint = ua.generated_password ? ` | Temp Password: ${ua.generated_password}` : '';
              toast.success(`Employee created (${data.emp_code}) & Login active (${ua.role})${pwdHint}`);
            } else if (ua?.linked) {
              toast.success(`Employee created (${data.emp_code}) & linked to existing User (${ua.role}).`);
            } else {
              toast.success(`Employee created (${data.emp_code}) — HR record only (no system login).`);
            }
          } else {
            if (ua?.created) {
              const pwdHint = ua.generated_password ? ` | Temp Password: ${ua.generated_password}` : '';
              toast.success(`Employee updated & Login created (${ua.role})${pwdHint}`);
            } else {
              toast.success(_t("Employee updated successfully!"));
            }
          }
          setShowModal(false);
          resetForm();
          fetchEmployees();
        } else {
          toast.error(data.error || 'Operation failed.');
        }
      })
      .catch(() => toast.error(_t("Network error saving employee.")))
      .finally(() => setSubmittingEmployee(false));
  };

  const openDrawer = (emp) => {
    fetch(`${apiBaseUrl}/hrms/employees?id=${emp.id}&tenant_id=${tenantId}`)
      .then(res => res.json())
      .then(data => {
        if (data.success && data.data) {
          setSelectedEmployee(data.data);
          setShowDrawer(true);
          setActiveTab('personal');
        }
      });
  };

  // Document Handlers
  const handleFileSelect = (e) => {
    const file = e.target.files?.[0] || null;
    setSelectedFile(file);
    if (file && file.type.startsWith('image/')) {
      const url = URL.createObjectURL(file);
      setFilePreview({ url, type: 'image', name: file.name, size: (file.size / 1024).toFixed(1) + ' KB' });
    } else if (file && file.type === 'application/pdf') {
      const url = URL.createObjectURL(file);
      setFilePreview({ url, type: 'pdf', name: file.name, size: (file.size / 1024).toFixed(1) + ' KB' });
    } else if (file) {
      setFilePreview({ url: null, type: 'file', name: file.name, size: (file.size / 1024).toFixed(1) + ' KB' });
    } else {
      setFilePreview(null);
    }
  };

  const handleUploadDoc = (e) => {
    e.preventDefault();
    if (!selectedFile) {
      toast.error(_t("Please select a file to upload."));
      return;
    }
    if (!selectedEmployee?.id) {
      toast.error(_t("No employee selected."));
      return;
    }
    setUploadingDoc(true);
    const fd = new FormData();
    fd.append('employee_id', selectedEmployee.id);
    fd.append('category', docCategory);
    fd.append('file', selectedFile);
    fd.append('tenant_id', tenantId);

    fetch(`${apiBaseUrl}/hrms/documents`, {
      method: 'POST',
      body: fd
    })
      .then(r => r.json())
      .then(res => {
        if (res.success) {
          toast.success(res.message || 'Document uploaded successfully!');
          setShowDocModal(false);
          setSelectedFile(null);
          setFilePreview(null);
          fetchDocuments(selectedEmployee.id);
        } else {
          toast.error(res.error || 'Upload failed.');
        }
      })
      .catch(err => {
        toast.error(err.message || 'Upload failed due to network error.');
      })
      .finally(() => setUploadingDoc(false));
  };

  const handleDeleteDoc = (id) => {
    if (!confirm('Are you sure you want to delete this document?')) return;
    fetch(`${apiBaseUrl}/hrms/documents?id=${id}&tenant_id=${tenantId}`, {
      method: 'DELETE'
    })
      .then(r => r.json())
      .then(res => {
        if (res.success) {
          toast.success(_t("Document deleted."));
          fetchDocuments(selectedEmployee.id);
        } else {
          toast.error(res.error || 'Failed to delete document.');
        }
      });
  };

  // Onboarding Handlers
  const handleToggleTask = (task) => {
    const nextState = !task.is_completed;
    fetch(`${apiBaseUrl}/hrms/onboarding`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: task.id, is_completed: nextState, tenant_id: tenantId })
    })
      .then(r => r.json())
      .then(res => {
        if (res.success) {
          fetchOnboarding(selectedEmployee.id);
        } else {
          toast.error(res.error || 'Failed to update task.');
        }
      });
  };

  const handleAddCustomTask = (e) => {
    e.preventDefault();
    if (!customTaskName.trim()) return;
    fetch(`${apiBaseUrl}/hrms/onboarding`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        employee_id: selectedEmployee.id,
        task_name: customTaskName.trim(),
        category: customTaskCategory,
        tenant_id: tenantId
      })
    })
      .then(r => r.json())
      .then(res => {
        if (res.success) {
          toast.success(_t("Custom task added."));
          setCustomTaskName('');
          fetchOnboarding(selectedEmployee.id);
        } else {
          toast.error(res.error || 'Failed to add task.');
        }
      });
  };

  // Transfer Handlers
  const openTransferModal = () => {
    setTransferForm({
      to_department_id: selectedEmployee.department_id || '',
      to_designation_id: selectedEmployee.designation_id || '',
      to_manager_id: selectedEmployee.reporting_manager_id || '',
      transfer_date: new Date().toISOString().split('T')[0],
      reason: ''
    });
    setShowTransferModal(true);
  };

  const handleTransferSubmit = (e) => {
    e.preventDefault();
    setSubmittingTransfer(true);
    fetch(`${apiBaseUrl}/hrms/transfers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...transferForm,
        employee_id: selectedEmployee.id,
        tenant_id: tenantId
      })
    })
      .then(r => r.json())
      .then(res => {
        if (res.success) {
          toast.success(_t("Employee transferred successfully!"));
          setShowTransferModal(false);
          openDrawer(selectedEmployee);
          fetchEmployees();
          fetchTransfers(selectedEmployee.id);
        } else {
          toast.error(res.error || 'Transfer failed.');
        }
      })
      .finally(() => setSubmittingTransfer(false));
  };

  // Offboarding Handlers
  const openResignModal = () => {
    const today = new Date();
    const lastDay = new Date(today.getTime() + 30 * 86400000);
    setResignForm({
      resignation_date: today.toISOString().split('T')[0],
      notice_period_days: 30,
      requested_last_date: lastDay.toISOString().split('T')[0],
      reason: ''
    });
    setShowResignModal(true);
  };

  const handleResignSubmit = (e) => {
    e.preventDefault();
    setSubmittingResign(true);
    fetch(`${apiBaseUrl}/hrms/resignations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...resignForm,
        employee_id: selectedEmployee.id,
        tenant_id: tenantId
      })
    })
      .then(r => r.json())
      .then(res => {
        if (res.success) {
          toast.success(_t("Resignation initiated successfully."));
          setShowResignModal(false);
          fetchResignation(selectedEmployee.id);
          fetchEmployees();
        } else {
          toast.error(res.error || 'Failed to submit resignation.');
        }
      })
      .finally(() => setSubmittingResign(false));
  };

  const handleClearanceUpdate = (field, val) => {
    if (!resignation) return;
    fetch(`${apiBaseUrl}/hrms/resignations`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: resignation.id,
        [field]: val,
        tenant_id: tenantId
      })
    })
      .then(r => r.json())
      .then(res => {
        if (res.success) {
          fetchResignation(selectedEmployee.id);
          fetchEmployees();
        } else {
          toast.error(res.error || 'Update failed.');
        }
      });
  };

  const filteredDesignations = form.department_id
    ? designations.filter(d => String(d.department_id) === String(form.department_id))
    : designations;

  const transferFilteredDesignations = transferForm.to_department_id
    ? designations.filter(d => String(d.department_id) === String(transferForm.to_department_id))
    : designations;

  const formatDate = (dateStr) => {
    if (!dateStr || dateStr === '0000-00-00' || String(dateStr).startsWith('0000')) return '—';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
  };

  const avatarGradients = [
    'bg-sky-500/15 text-sky-300 border-sky-500/30',
    'bg-purple-500/15 text-purple-300 border-purple-500/30',
    'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    'bg-amber-500/15 text-amber-300 border-amber-500/30',
    'bg-rose-500/15 text-rose-300 border-rose-500/30',
    'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
  ];

  const getAvatarColor = (name) => {
    let hash = 0;
    for (let i = 0; i < (name || '').length; i++) {
      hash = name.charCodeAt(i) + ((hash << 5) - hash);
    }
    return avatarGradients[Math.abs(hash) % avatarGradients.length];
  };

  const handleSyncUsersAndRefresh = async () => {
    if (!isManagementRole(activeRole)) {
      fetchEmployees();
      return;
    }
    setSyncingUsers(true);
    try {
      const res = await crmFetch(`${apiBaseUrl}/hrms/employees`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'sync_users', tenant_id: tenantId })
      });
      const data = await res.json();
      if (data.success && Number(data.synced || 0) > 0) {
        toast.success(data.message);
      }
    } catch {
      // Fallback to regular refresh
    } finally {
      setSyncingUsers(false);
      fetchEmployees();
    }
  };

  const handleImpersonate = async (emp) => {
    if (!emp?.user_id) {
      toast.warning(_t("This employee does not have a login account yet."));
      return;
    }
    const fullName = `${emp.first_name || ''} ${emp.last_name || ''}`.trim();
    const ok = await confirm(
      `Sign in as ${fullName} (${emp.user_role || 'Employee'})?`,
      _t("Impersonate Employee")
    );
    if (!ok) return;

    const currentToken = localStorage.getItem('crm_token');
    try {
      const res = await crmFetch(`${apiBaseUrl}/users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'impersonate', user_id: emp.user_id })
      });
      const data = await res.json();
      if (data.success && data.token) {
        if (currentToken) {
          localStorage.setItem('crm_tenant_admin_token', currentToken);
        }
        localStorage.setItem('crm_token', data.token);
        toast.success(`Impersonating ${fullName}`);
        setTimeout(() => {
          window.location.href = (basePath || '') + '/select-app';
        }, 400);
      } else {
        toast.error(data.error || 'Failed to impersonate.');
      }
    } catch {
      toast.error(_t("Network error during impersonation."));
    }
  };

  const duplicateEmailSet = useMemo(() => {
    const countsByEmail = new Map();
    for (const emp of employees) {
      const em = (emp.email || '').trim().toLowerCase();
      if (!em) continue;
      countsByEmail.set(em, (countsByEmail.get(em) || 0) + 1);
    }
    const dups = new Set();
    for (const [em, cnt] of countsByEmail.entries()) {
      if (cnt > 1) dups.add(em);
    }
    return dups;
  }, [employees]);

  const duplicateGroups = useMemo(() => {
    const groupsMap = new Map();
    const sortGroup = (list) => [...list].sort((a, b) => {
      const aScore = (a.user_id ? 2 : 0) + (a.status === 'Active' ? 1 : 0);
      const bScore = (b.user_id ? 2 : 0) + (b.status === 'Active' ? 1 : 0);
      if (bScore !== aScore) return bScore - aScore;
      return Number(a.id) - Number(b.id);
    });

    for (const emp of employees) {
      const em = (emp.email || '').trim().toLowerCase();
      if (em && duplicateEmailSet.has(em)) {
        const key = `email:${em}`;
        if (!groupsMap.has(key)) groupsMap.set(key, { list: [], isEmailDup: true, labelEmail: em });
        groupsMap.get(key).list.push(emp);
      }
      const normName = `${emp.first_name || ''} ${emp.last_name || ''}`
        .trim()
        .replace(/\s+/g, ' ')
        .toLowerCase();
      if (!normName) continue;
      const nameKey = `name:${normName}`;
      if (!groupsMap.has(nameKey)) groupsMap.set(nameKey, { list: [], isEmailDup: false });
      groupsMap.get(nameKey).list.push(emp);
    }

    const groups = [];
    const seenPairs = new Set();
    for (const [key, entry] of groupsMap.entries()) {
      if (entry.list.length > 1) {
        const sorted = sortGroup(entry.list);
        const sig = sorted.map(i => i.id).join(',');
        if (seenPairs.has(sig)) continue;
        seenPairs.add(sig);
        groups.push({
          key,
          isEmailDup: entry.isEmailDup,
          label: `${sorted[0].first_name || ''} ${sorted[0].last_name || ''}`.trim() + (entry.isEmailDup ? ' · Duplicate Email' : ''),
          items: sorted,
        });
      }
    }
    groups.sort((a, b) => Number(b.isEmailDup) - Number(a.isEmailDup));
    return groups;
  }, [employees, duplicateEmailSet]);

  const openMergeModal = (group = null) => {
    if (group && group.items?.length >= 2) {
      setMergeTargetId(String(group.items[0].id));
      setMergeSourceId(String(group.items[1].id));
    } else if (duplicateGroups.length > 0) {
      const firstGroup = duplicateGroups[0].items;
      setMergeTargetId(String(firstGroup[0].id));
      setMergeSourceId(String(firstGroup[1].id));
    } else {
      setMergeTargetId(employees[0] ? String(employees[0].id) : '');
      setMergeSourceId(employees[1] ? String(employees[1].id) : '');
    }
    setShowMergeModal(true);
  };

  const handleMergeSubmit = async (e) => {
    e.preventDefault();
    if (!mergeTargetId || !mergeSourceId || mergeTargetId === mergeSourceId) {
      toast.error(_t("Select two different employees to merge."));
      return;
    }
    const targetEmp = employees.find(x => String(x.id) === String(mergeTargetId));
    const sourceEmp = employees.find(x => String(x.id) === String(mergeSourceId));
    if (!targetEmp || !sourceEmp) return;

    const ok = await confirm(
      `Merge ${sourceEmp.first_name} ${sourceEmp.last_name} (${sourceEmp.emp_code}) into ${targetEmp.first_name} ${targetEmp.last_name} (${targetEmp.emp_code})? All attendance, leaves, payroll, GPS logs, and app access will be moved to ${targetEmp.emp_code}, and ${sourceEmp.emp_code} will be removed.`,
      _t("Confirm Employee Merge")
    );
    if (!ok) return;

    setMerging(true);
    try {
      const res = await crmFetch(`${apiBaseUrl}/hrms/employees`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'merge',
          target_employee_id: Number(mergeTargetId),
          source_employee_id: Number(mergeSourceId),
          tenant_id: tenantId,
        })
      });
      const data = await res.json();
      if (data.success) {
        toast.success(data.message || _t("Employees merged successfully."));
        setShowMergeModal(false);
        fetchEmployees();
      } else {
        toast.error(data.error || _t("Failed to merge records."));
      }
    } catch {
      toast.error(_t("Network error merging employees."));
    } finally {
      setMerging(false);
    }
  };

  const handleInlineOfficeChange = async (emp, nextOfficeId) => {
    const officeVal = nextOfficeId ? Number(nextOfficeId) : null;
    setUpdatingOfficeEmpId(emp.id);
    try {
      const res = await crmFetch(`${apiBaseUrl}/hrms/employees`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: emp.id,
          office_id: officeVal,
          tenant_id: tenantId,
        })
      });
      const data = await res.json();
      if (data.success) {
        const chosen = offices.find(o => Number(o.id) === officeVal);
        setEmployees(prev => prev.map(row => (
          row.id === emp.id
            ? { ...row, office_id: officeVal, office_name: chosen ? chosen.name : null }
            : row
        )));
        toast.success(chosen
          ? `Assigned ${emp.first_name} ${emp.last_name} to ${chosen.name}`
          : `Removed office assignment for ${emp.first_name} ${emp.last_name}`);
      } else {
        toast.error(data.error || _t("Failed to update office assignment."));
      }
    } catch {
      toast.error(_t("Network error updating office assignment."));
    } finally {
      setUpdatingOfficeEmpId(null);
    }
  };

  const handleBulkAssignOffice = async (mode = 'selected') => {
    const officeIdNum = Number(bulkOfficeId);
    if (!officeIdNum) {
      toast.error(_t("Please select an office first."));
      return;
    }
    setAssigningOffice(true);
    try {
      const url = mode === 'unassigned'
        ? `${apiBaseUrl}/hrms/offices?action=assign_unassigned&tenant_id=${tenantId}`
        : `${apiBaseUrl}/hrms/offices?action=assign_members&tenant_id=${tenantId}`;
      const body = mode === 'unassigned'
        ? { office_id: officeIdNum }
        : { office_id: officeIdNum, employee_ids: selectedEmpIds };

      const res = await crmFetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const data = await res.json();
      if (data.success) {
        toast.success(data.message || _t("Offices assigned successfully."));
        if (mode === 'selected') setSelectedEmpIds([]);
        fetchEmployees();
      } else {
        toast.error(data.error || _t("Failed to assign offices."));
      }
    } catch {
      toast.error(_t("Network error assigning offices."));
    } finally {
      setAssigningOffice(false);
    }
  };

  const toggleRowSelection = (empId) => {
    setSelectedEmpIds(prev => (
      prev.includes(empId) ? prev.filter(id => id !== empId) : [...prev, empId]
    ));
  };

  // Real-time KPI counts
  const totalCount = employees.length;
  const activeCount = employees.filter(e => e.status === 'Active').length;
  const probationCount = employees.filter(e => e.status === 'On Probation').length;
  const offboardedCount = employees.filter(e => e.status === 'Resigned' || e.status === 'Terminated').length;
  const unassignedOfficeCount = employees.filter(e => !e.office_id && e.status !== 'Terminated').length;

  // Instant client-side filtered employees
  const filteredEmployees = employees.filter(emp => {
    if (filterStatus === 'Active' && emp.status !== 'Active') return false;
    if (filterStatus === 'On Probation' && emp.status !== 'On Probation') return false;
    if (filterStatus === 'Offboarded' && emp.status !== 'Resigned' && emp.status !== 'Terminated') return false;

    if (filterDept && String(emp.department_id) !== String(filterDept)) return false;
    if (filterOffice === 'unassigned' && emp.office_id) return false;
    if (filterOffice && filterOffice !== 'unassigned' && String(emp.office_id) !== String(filterOffice)) return false;
    if (filterType && emp.employment_type !== filterType) return false;

    if (searchTerm) {
      const q = searchTerm.toLowerCase();
      const name = `${emp.first_name || ''} ${emp.last_name || ''}`.toLowerCase();
      const code = (emp.emp_code || '').toLowerCase();
      const email = (emp.email || '').toLowerCase();
      const dept = (emp.department_name || '').toLowerCase();
      const desig = (emp.designation_name || '').toLowerCase();
      const office = (emp.office_name || '').toLowerCase();
      const role = (emp.user_role || '').toLowerCase();
      if (!name.includes(q) && !code.includes(q) && !email.includes(q) && !dept.includes(q) && !desig.includes(q) && !office.includes(q) && !role.includes(q)) {
        return false;
      }
    }
    return true;
  });

  const allFilteredSelected = filteredEmployees.length > 0 && filteredEmployees.every(e => selectedEmpIds.includes(e.id));
  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      const visibleSet = new Set(filteredEmployees.map(e => e.id));
      setSelectedEmpIds(prev => prev.filter(id => !visibleSet.has(id)));
    } else {
      const merged = new Set([...selectedEmpIds, ...filteredEmployees.map(e => e.id)]);
      setSelectedEmpIds(Array.from(merged));
    }
  };

  const roleBadgeClass = (emp) => {
    if (!emp.user_id) {
      return 'bg-neutral-100 text-neutral-600 border-neutral-200 dark:bg-neutral-800 dark:text-neutral-400 dark:border-neutral-700';
    }
    if (Number(emp.user_is_active ?? 1) === 0) {
      return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/30 dark:text-rose-400 dark:border-rose-800/60';
    }
    switch (emp.user_role) {
      case 'Superadmin':
        return 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/30 dark:text-purple-300 dark:border-purple-800/60';
      case 'Admin':
        return 'bg-neutral-900 text-white border-neutral-900 dark:bg-neutral-100 dark:text-neutral-900 dark:border-neutral-100';
      case 'Manager':
        return 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/30 dark:text-indigo-300 dark:border-indigo-800/60';
      case 'Sales Associate':
        return 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/30 dark:text-sky-300 dark:border-sky-800/60';
      default:
        return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-800/60';
    }
  };

  const shortAppLabel = (app) => {
    const map = {
      crm: 'CRM',
      hrms: 'HRMS',
      accounting: 'ACC',
      inventory: 'INV',
      servicedesk: 'SUPPORT',
      messaging: 'MSG',
    };
    return map[String(app || '').toLowerCase()] || String(app || '').toUpperCase();
  };

  return (
    <div className="space-y-4 pb-12">
      {/* Top Command Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-3 border-b border-neutral-200/80 dark:border-neutral-800">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
              {_t("Employees Directory")}
            </h1>
            <Badge variant="outline" className="text-xs px-2.5 py-0.5 border-neutral-200 dark:border-neutral-800">
              {totalCount} {_t("Total Staff")}
            </Badge>
          </div>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
            {_t("Unified people, roles, app permissions, and office assignments across all workspaces.")}
          </p>
        </div>

        {/* Right Actions */}
        <div className="flex items-center gap-2 flex-wrap">
          {isManagementRole(activeRole) && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate('/offices')}
              className="gap-1.5 border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 text-xs h-8 shadow-xs"
            >
              <MapPin className="h-3.5 w-3.5 text-blue-600" />
              <span>{_t("Offices")}</span>
              <span className="text-[10px] px-1.5 rounded-full bg-neutral-100 dark:bg-neutral-800 font-mono">
                {offices.length}
              </span>
            </Button>
          )}

          {isManagementRole(activeRole) && employees.length >= 2 && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => openMergeModal()}
              className={`gap-1.5 text-xs h-8 shadow-xs ${
                duplicateGroups.length > 0
                  ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-700/60 dark:bg-amber-950/30 dark:text-amber-300'
                  : 'border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300'
              }`}
            >
              <GitMerge className="h-3.5 w-3.5" />
              <span>{_t("Merge Duplicates")}</span>
              {duplicateGroups.length > 0 && (
                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-amber-200/80 text-amber-900 dark:bg-amber-800 dark:text-amber-100">
                  {duplicateGroups.length}
                </span>
              )}
            </Button>
          )}

          <Button
            variant="outline"
            size="sm"
            onClick={handleSyncUsersAndRefresh}
            className="gap-1.5 border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 text-xs h-8 shadow-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${(loading || syncingUsers) ? 'animate-spin' : ''}`} /> {_t("Sync")}
          </Button>

          {isManagementRole(activeRole) && (
            <Button
              size="sm"
              onClick={openAddModal}
              className="gap-1.5 bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-white dark:text-neutral-900 font-semibold text-xs h-8 shadow-xs whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" /> {_t("Add Employee")}
            </Button>
          )}
        </div>
      </div>

      {/* Filter Bar with Status Tabs & Search */}
      <div className="flex flex-col xl:flex-row items-stretch xl:items-center justify-between gap-3">
        {/* Interactive Status Tabs with Live Counts */}
        <div className="flex items-center gap-1 p-1 rounded-xl bg-neutral-100 dark:bg-neutral-800/80 border border-neutral-200/80 dark:border-neutral-700 flex-wrap">
          {[
            { id: 'All', label: 'All', count: totalCount, dot: null },
            { id: 'Active', label: 'Active', count: activeCount, dot: 'bg-emerald-500' },
            { id: 'On Probation', label: 'Probation', count: probationCount, dot: 'bg-amber-500' },
            { id: 'Offboarded', label: 'Offboarded', count: offboardedCount, dot: 'bg-neutral-400' },
          ].map(tab => {
            const isActive = filterStatus === tab.id && filterOffice !== 'unassigned';
            return (
              <button
                key={tab.id}
                onClick={() => {
                  setFilterStatus(tab.id);
                  if (filterOffice === 'unassigned') setFilterOffice('');
                }}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  isActive
                    ? 'bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 shadow-2xs border border-neutral-200/80 dark:border-neutral-700'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 hover:bg-neutral-200/50'
                }`}
              >
                {tab.dot && <span className={`h-1.5 w-1.5 rounded-full ${tab.dot}`} />}
                <span>{tab.label}</span>
                <span className={`text-[10px] px-1.5 rounded-full font-mono ${
                  isActive ? 'bg-neutral-100 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 font-bold' : 'bg-neutral-200/60 dark:bg-neutral-700 text-neutral-600 dark:text-neutral-400'
                }`}>
                  {tab.count}
                </span>
              </button>
            );
          })}
          {unassignedOfficeCount > 0 && (
            <button
              onClick={() => setFilterOffice(prev => prev === 'unassigned' ? '' : 'unassigned')}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                filterOffice === 'unassigned'
                  ? 'bg-amber-500 text-white shadow-2xs'
                  : 'text-amber-700 dark:text-amber-300 hover:bg-amber-100/70 dark:hover:bg-amber-950/40'
              }`}
            >
              <MapPin className="h-3 w-3" />
              <span>{_t("No Office")}</span>
              <span className={`text-[10px] px-1.5 rounded-full font-mono ${
                filterOffice === 'unassigned'
                  ? 'bg-white/25 text-white font-bold'
                  : 'bg-amber-200/70 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200'
              }`}>
                {unassignedOfficeCount}
              </span>
            </button>
          )}
        </div>

        {/* Search + Dept / Office / Type Filters */}
        <div className="flex items-center gap-2 flex-wrap flex-1 xl:justify-end">
          <div className="relative flex-1 min-w-[180px] max-w-xs">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-neutral-400 pointer-events-none" />
            <Input
              type="text"
              placeholder={_t("Search name, ID, email, role...")}
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              className="pl-9 pr-8 h-8 text-xs border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900"
            />
            {searchTerm && (
              <button
                onClick={() => setSearchTerm('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          <Select
            value={filterOffice}
            onChange={e => setFilterOffice(e.target.value)}
            className="w-full sm:w-40 h-8 text-xs border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900"
          >
            <option value="">{_t("All Offices")}</option>
            <option value="unassigned">{_t("Unassigned")} ({unassignedOfficeCount})</option>
            {offices.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
          </Select>

          <Select
            value={filterDept}
            onChange={e => setFilterDept(e.target.value)}
            className="w-full sm:w-36 h-8 text-xs border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900"
          >
            <option value="">{_t("All Departments")}</option>
            {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>

          <Select
            value={filterType}
            onChange={e => setFilterType(e.target.value)}
            className="w-full sm:w-28 h-8 text-xs border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900"
          >
            <option value="">{_t("All Types")}</option>
            <option value="Full-time">{_t("Full-time")}</option>
            <option value="Part-time">{_t("Part-time")}</option>
            <option value="Contract">{_t("Contract")}</option>
            <option value="Intern">{_t("Intern")}</option>
          </Select>

          {(searchTerm || filterDept || filterOffice || filterType || filterStatus !== 'All') && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setSearchTerm('');
                setFilterDept('');
                setFilterOffice('');
                setFilterType('');
                setFilterStatus('All');
              }}
              className="text-xs text-neutral-500 hover:text-neutral-900 h-8 px-2"
            >
              {_t("Reset")}
            </Button>
          )}
        </div>
      </div>

      {/* Duplicate Email Alert Banner */}
      {isManagementRole(activeRole) && duplicateEmailSet.size > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl border border-rose-200 bg-rose-50/80 text-rose-900 dark:border-rose-800/60 dark:bg-rose-950/30 dark:text-rose-200 text-xs">
          <div className="flex items-center gap-2 font-medium">
            <AlertCircle className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0" />
            <span>
              <strong>{duplicateEmailSet.size}</strong> {_t("duplicate email address(es) found in existing records:")}{' '}
              <span className="font-mono font-semibold">{Array.from(duplicateEmailSet).join(', ')}</span>
            </span>
          </div>
          <Button
            size="sm"
            onClick={() => openMergeModal(duplicateGroups.find(g => g.isEmailDup) || duplicateGroups[0])}
            className="h-8 text-xs bg-rose-600 hover:bg-rose-700 text-white font-semibold gap-1.5 shrink-0"
          >
            <GitMerge className="h-3.5 w-3.5" /> {_t("Merge Duplicate Email")}
          </Button>
        </div>
      )}

      {/* Quick / Bulk Office Assignment Bar */}
      {isManagementRole(activeRole) && (selectedEmpIds.length > 0 || unassignedOfficeCount > 0) && (
        <div className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl border text-xs ${
          selectedEmpIds.length > 0
            ? 'border-blue-200 bg-blue-50/80 text-blue-900 dark:border-blue-800/60 dark:bg-blue-950/30 dark:text-blue-200'
            : 'border-amber-200/80 bg-amber-50/70 text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/20 dark:text-amber-200'
        }`}>
          <div className="flex items-center gap-2 font-medium">
            <MapPin className="h-4 w-4 shrink-0" />
            {selectedEmpIds.length > 0 ? (
              <span>
                <strong>{selectedEmpIds.length}</strong> {_t("employee(s) selected for office assignment")}
              </span>
            ) : (
              <span>
                <strong>{unassignedOfficeCount}</strong> {_t("active employee(s) do not have an assigned office yet.")}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {offices.length > 0 ? (
              <>
                <Select
                  value={bulkOfficeId}
                  onChange={e => setBulkOfficeId(e.target.value)}
                  className="h-8 w-44 text-xs bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-700"
                >
                  <option value="">{_t("Select Office...")}</option>
                  {offices.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
                </Select>
                <Button
                  size="sm"
                  disabled={assigningOffice || !bulkOfficeId}
                  onClick={() => handleBulkAssignOffice(selectedEmpIds.length > 0 ? 'selected' : 'unassigned')}
                  className="h-8 text-xs bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-white dark:text-neutral-900 font-semibold whitespace-nowrap"
                >
                  {assigningOffice
                    ? _t("Assigning...")
                    : selectedEmpIds.length > 0
                      ? _t("Assign Selected")
                      : _t("Assign All Unassigned")}
                </Button>
                {selectedEmpIds.length > 0 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setSelectedEmpIds([])}
                    className="h-8 text-xs px-2"
                  >
                    {_t("Clear")}
                  </Button>
                )}
              </>
            ) : (
              <Button
                size="sm"
                onClick={() => navigate('/offices')}
                className="h-8 text-xs bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-white dark:text-neutral-900 font-semibold gap-1.5"
              >
                <Plus className="h-3.5 w-3.5" /> {_t("Create First Office")}
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Revamped Employees Table Card */}
      <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-neutral-50/80 dark:bg-neutral-900/50 border-b border-neutral-200/80 dark:border-neutral-800 text-neutral-500 font-semibold uppercase tracking-wider text-[11px]">
                {isManagementRole(activeRole) && (
                  <th className="py-2.5 pl-3.5 pr-1 w-8">
                    <input
                      type="checkbox"
                      checked={allFilteredSelected}
                      onChange={toggleSelectAllFiltered}
                      aria-label={_t("Select all")}
                      className="h-3.5 w-3.5 rounded border-neutral-300 cursor-pointer accent-neutral-900"
                    />
                  </th>
                )}
                <th className="py-2.5 px-2.5 w-10 text-neutral-400 font-mono text-center">#</th>
                <th className="py-2.5 px-3.5 min-w-[230px]">{_t("Employee")}</th>
                <th className="py-2.5 px-3 min-w-[175px]">{_t("Role & Apps")}</th>
                <th className="py-2.5 px-3 min-w-[175px]">{_t("Department & Role")}</th>
                <th className="py-2.5 px-3 min-w-[170px]">{_t("Office")}</th>
                <th className="py-2.5 px-3 w-32">{_t("Status")}</th>
                <th className="py-2.5 px-3.5 w-28 text-right pr-4">{_t("Actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800/60">
              {loading ? (
                <tr>
                  <td colSpan={isManagementRole(activeRole) ? 8 : 7} className="text-center py-12 text-neutral-400">
                    <RefreshCw className="h-5 w-5 animate-spin mx-auto mb-2 text-neutral-400" />
                    {_t("Loading employee records...")}
                  </td>
                </tr>
              ) : filteredEmployees.length === 0 ? (
                <tr>
                  <td colSpan={isManagementRole(activeRole) ? 8 : 7} className="text-center py-12 text-neutral-400">
                    <Users className="h-7 w-7 mx-auto mb-2 text-neutral-300 dark:text-neutral-600" />
                    {_t("No employees matching your criteria.")}
                  </td>
                </tr>
              ) : filteredEmployees.map((emp, index) => {
                const fullName = `${emp.first_name || ''} ${emp.last_name || ''}`.trim();
                const initials = (emp.first_name?.charAt(0) || '') + (emp.last_name?.charAt(0) || '');
                const avatarStyle = getAvatarColor(fullName);
                const apps = Array.isArray(emp.user_apps) ? emp.user_apps : [];
                const visibleApps = apps.slice(0, 3);
                const extraAppsCount = Math.max(0, apps.length - 3);
                const isSelected = selectedEmpIds.includes(emp.id);

                return (
                  <tr
                    key={emp.id}
                    onClick={() => openDrawer(emp)}
                    className={`hover:bg-neutral-50/80 dark:hover:bg-neutral-900/50 cursor-pointer transition-colors group ${
                      isSelected ? 'bg-blue-50/40 dark:bg-blue-950/15' : ''
                    }`}
                  >
                    {isManagementRole(activeRole) && (
                      <td className="py-2.5 pl-3.5 pr-1 align-middle" onClick={e => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleRowSelection(emp.id)}
                          aria-label={`Select ${fullName}`}
                          className="h-3.5 w-3.5 rounded border-neutral-300 cursor-pointer accent-neutral-900"
                        />
                      </td>
                    )}
                    <td className="py-2.5 px-2.5 text-neutral-400 font-mono text-[11px] text-center align-middle">
                      {index + 1}
                    </td>

                    {/* 1. Identity: Avatar + Name + Emp Code + Email */}
                    <td className="py-2.5 px-3.5 align-middle">
                      <div className="flex items-center gap-2.5">
                        <div className={`h-8 w-8 rounded-lg border font-bold text-xs flex items-center justify-center flex-shrink-0 shadow-2xs ${avatarStyle}`}>
                          {initials || <User className="h-3.5 w-3.5" />}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-semibold text-neutral-900 dark:text-neutral-100 group-hover:text-blue-600 transition-colors truncate">
                              {fullName}
                            </span>
                            <span className="shrink-0 font-mono text-[10px] font-bold text-neutral-600 dark:text-neutral-300 bg-neutral-100 dark:bg-neutral-800 px-1.5 py-0.2 rounded border border-neutral-200/80 dark:border-neutral-700">
                              {emp.emp_code}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <span className="text-[11px] text-neutral-500 truncate">{emp.email || '—'}</span>
                            {emp.email && duplicateEmailSet.has(emp.email.trim().toLowerCase()) && (
                              <span className="shrink-0 text-[9.5px] font-bold px-1.5 py-0.2 rounded bg-rose-100 text-rose-700 border border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800">
                                {_t("Duplicate Email")}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* 2. Role & Apps */}
                    <td className="py-2.5 px-3 align-middle">
                      <div className="flex flex-col gap-1">
                        <div>
                          <span className={`inline-flex items-center text-[10px] font-semibold px-2 py-0.5 rounded-md border ${roleBadgeClass(emp)}`}>
                            {!emp.user_id
                              ? _t("HR Only")
                              : Number(emp.user_is_active ?? 1) === 0
                                ? _t("Login Disabled")
                                : (emp.user_role || 'Employee')}
                          </span>
                        </div>
                        {apps.length > 0 ? (
                          <div className="flex items-center gap-1 flex-nowrap" title={apps.map(a => a.toUpperCase()).join(', ')}>
                            {visibleApps.map(app => (
                              <span
                                key={app}
                                className="text-[9.5px] font-semibold px-1.5 py-0.2 rounded bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 border border-neutral-200/80 dark:border-neutral-700 whitespace-nowrap"
                              >
                                {shortAppLabel(app)}
                              </span>
                            ))}
                            {extraAppsCount > 0 && (
                              <span className="text-[9.5px] font-bold px-1.5 py-0.2 rounded bg-neutral-200/70 dark:bg-neutral-700 text-neutral-700 dark:text-neutral-200 whitespace-nowrap">
                                +{extraAppsCount}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-[10.5px] text-neutral-400">
                            {emp.user_id ? _t("No apps") : _t("No login")}
                          </span>
                        )}
                      </div>
                    </td>

                    {/* 3. Department & Designation */}
                    <td className="py-2.5 px-3 align-middle">
                      <div className="font-medium text-neutral-800 dark:text-neutral-200 truncate">
                        {emp.department_name || '—'}
                      </div>
                      <div className="text-[11px] text-neutral-500 truncate mt-0.5">
                        {emp.designation_name || _t("Staff")} · {emp.employment_type || 'Full-time'}
                      </div>
                    </td>

                    {/* 4. Office Show & Inline Assignment */}
                    <td className="py-2.5 px-3 align-middle" onClick={e => e.stopPropagation()}>
                      {isManagementRole(activeRole) ? (
                        offices.length > 0 ? (
                          <select
                            value={emp.office_id ? String(emp.office_id) : ''}
                            disabled={updatingOfficeEmpId === emp.id}
                            onChange={e => handleInlineOfficeChange(emp, e.target.value)}
                            className={`w-full max-w-[165px] h-7 px-2 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer outline-none ${
                              emp.office_id
                                ? 'bg-neutral-50 dark:bg-neutral-800/80 border-neutral-200 dark:border-neutral-700 text-neutral-800 dark:text-neutral-200 hover:border-neutral-300'
                                : 'bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-700/70 text-amber-800 dark:text-amber-300 hover:border-amber-400'
                            }`}
                          >
                            <option value="">{_t("Assign office...")}</option>
                            {offices.map(o => (
                              <option key={o.id} value={String(o.id)}>
                                {o.name}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <button
                            type="button"
                            onClick={() => navigate('/offices')}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 cursor-pointer"
                          >
                            <Plus className="h-3 w-3" /> {_t("Add Office")}
                          </button>
                        )
                      ) : (
                        <div className="inline-flex items-center gap-1 text-[11px] font-medium text-neutral-700 dark:text-neutral-300">
                          <MapPin className={`h-3 w-3 shrink-0 ${emp.office_name ? 'text-blue-500' : 'text-amber-500'}`} />
                          <span className="truncate">{emp.office_name || _t("Unassigned")}</span>
                        </div>
                      )}
                    </td>

                    {/* 5. Status & Joining Date */}
                    <td className="py-2.5 px-3 align-middle">
                      <div className="flex flex-col items-start gap-1">
                        <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                          emp.status === 'Active' ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-400' :
                          emp.status === 'On Probation' ? 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-400' :
                          emp.status === 'Resigned' ? 'border-purple-200 bg-purple-50 text-purple-700 dark:border-purple-800/60 dark:bg-purple-950/40 dark:text-purple-400' :
                          'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800/60 dark:bg-rose-950/40 dark:text-rose-400'
                        }`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${
                            emp.status === 'Active' ? 'bg-emerald-500' :
                            emp.status === 'On Probation' ? 'bg-amber-500' :
                            emp.status === 'Resigned' ? 'bg-purple-500' :
                            'bg-rose-500'
                          }`} />
                          {emp.status}
                        </span>
                        {emp.date_of_joining && !String(emp.date_of_joining).startsWith('0000') && (
                          <span className="text-[10px] text-neutral-400 font-mono pl-0.5">
                            {formatDate(emp.date_of_joining)}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-3.5 text-right pr-4" onClick={e => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-1">
                        {isManagementRole(activeRole) && emp.user_id && Number(emp.user_id) !== Number(currentUser?.id) && Number(emp.user_is_active ?? 1) !== 0 && (
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => handleImpersonate(emp)}
                            className="h-7 w-7 text-neutral-500 hover:text-blue-600 hover:bg-blue-50 dark:text-neutral-400 dark:hover:text-blue-400 dark:hover:bg-blue-950/40"
                            title={_t("Impersonate")}
                          >
                            <UserCheck className="h-3.5 w-3.5" />
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => openDrawer(emp)}
                          className="h-7 w-7 text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:text-neutral-100 dark:hover:bg-neutral-800"
                          title={_t("View Details")}
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </Button>
                        {isManagementRole(activeRole) && (
                          <>
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => openEditModal(emp)}
                              className="h-7 w-7 text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:text-neutral-100 dark:hover:bg-neutral-800"
                              title={_t("Quick Edit Profile")}
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => navigate(`/feature/hrms/employees/${emp.id}`)}
                              className="h-7 w-7 text-neutral-500 hover:text-indigo-600 hover:bg-indigo-50 dark:text-neutral-400 dark:hover:text-indigo-400 dark:hover:bg-indigo-950/40"
                              title={_t("Employee Settings & Controls")}
                            >
                              <SlidersHorizontal className="h-3.5 w-3.5" />
                            </Button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Add / Edit Employee Dialog */}
      <Dialog open={showModal} onClose={() => setShowModal(false)} maxWidth="max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            <User className="h-5 w-5 text-neutral-400" />
            {editingEmployee ? _t("Edit Employee Details") : _t("Register New Employee")}
          </DialogTitle>
          <DialogDescription>
            {editingEmployee ? _t("Update employee personal records, designations, or bank credentials.") : _t("Add a new team member to your organization directory.")}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 text-xs sm:text-sm mt-1 max-h-[70vh] overflow-y-auto pr-1">
          {/* Section 1: Personal */}
          <div>
            <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider mb-2 pb-1 border-b border-neutral-200 dark:border-neutral-800">
              {_t("Personal Information")}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("First Name *")}</label>
                <Input value={form.first_name} onChange={e => setForm({ ...form, first_name: e.target.value })} required />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("Last Name *")}</label>
                <Input value={form.last_name} onChange={e => setForm({ ...form, last_name: e.target.value })} required />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("Work Email")}</label>
                <Input type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("Phone Number")}</label>
                <Input value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("Gender")}</label>
                <Select value={form.gender} onChange={e => setForm({ ...form, gender: e.target.value })}>
                  <option value="">{_t("Select Gender")}</option>
                  <option value="Male">{_t("Male")}</option>
                  <option value="Female">{_t("Female")}</option>
                  <option value="Other">{_t("Other")}</option>
                </Select>
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("Date of Birth")}</label>
                <Input type="date" value={form.dob} onChange={e => setForm({ ...form, dob: e.target.value })} />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("Blood Group")}</label>
                <Input placeholder="e.g. O+, A+, B-" value={form.blood_group} onChange={e => setForm({ ...form, blood_group: e.target.value })} />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("Residential Address")}</label>
                <textarea
                  className="flex min-h-[60px] w-full rounded-lg border border-neutral-300 dark:border-neutral-700/80 bg-white dark:bg-neutral-900 px-3 py-2 text-xs sm:text-sm text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-neutral-400 resize-y"
                  value={form.address}
                  onChange={e => setForm({ ...form, address: e.target.value })}
                />
              </div>
            </div>
          </div>

          {/* Section 2: Job Info */}
          <div>
            <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider mb-2 pb-1 border-b border-neutral-200 dark:border-neutral-800">
              {_t("Employment & Designation")}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("Department")}</label>
                <Select value={form.department_id} onChange={e => setForm({ ...form, department_id: e.target.value, designation_id: '' })}>
                  <option value="">{_t("Select Department")}</option>
                  {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                </Select>
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("Designation")}</label>
                <Select value={form.designation_id} onChange={e => setForm({ ...form, designation_id: e.target.value })}>
                  <option value="">{_t("Select Designation")}</option>
                  {filteredDesignations.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                </Select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("Assigned Office")}</label>
                <Select value={form.office_id} onChange={e => setForm({ ...form, office_id: e.target.value })}>
                  <option value="">{_t("Default / Unassigned")}</option>
                  {offices.map(o => (
                    <option key={o.id} value={o.id}>
                      {o.name}{o.city ? ` (${o.city})` : ''}{Number(o.is_default) === 1 ? ' — Default' : ''}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("Reporting Manager (Team Lead)")}</label>
                <Select value={form.reporting_manager_id} onChange={e => setForm({ ...form, reporting_manager_id: e.target.value })}>
                  <option value="">{_t("None / Top Level")}</option>
                  {employees
                    .filter(emp => !editingEmployee || Number(emp.id) !== Number(editingEmployee.id))
                    .map(emp => (
                      <option key={emp.id} value={emp.id}>
                        {emp.first_name} {emp.last_name}{emp.user_role ? ` (${emp.user_role})` : ''}
                      </option>
                    ))}
                </Select>
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("Date of Joining")}</label>
                <Input type="date" value={form.date_of_joining} onChange={e => setForm({ ...form, date_of_joining: e.target.value })} />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("Employment Type")}</label>
                <Select value={form.employment_type} onChange={e => setForm({ ...form, employment_type: e.target.value })}>
                  <option value="Full-time">{_t("Full-time")}</option>
                  <option value="Part-time">{_t("Part-time")}</option>
                  <option value="Contract">{_t("Contract")}</option>
                  <option value="Intern">{_t("Intern")}</option>
                </Select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("Status")}</label>
                <Select value={form.status} onChange={e => setForm({ ...form, status: e.target.value })}>
                  <option value="Active">{_t("Active")}</option>
                  <option value="On Probation">{_t("On Probation")}</option>
                  <option value="Resigned">{_t("Resigned")}</option>
                  <option value="Terminated">{_t("Terminated")}</option>
                </Select>
              </div>
            </div>
          </div>

          {/* Section 3: Bank Details */}
          <div>
            <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider mb-2 pb-1 border-b border-neutral-200 dark:border-neutral-800">
              {_t("Bank & Statutory Credentials")}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("Bank Name")}</label>
                <Input value={form.bank_name} onChange={e => setForm({ ...form, bank_name: e.target.value })} />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("Account Number")}</label>
                <Input value={form.account_number} onChange={e => setForm({ ...form, account_number: e.target.value })} />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("IFSC Code")}</label>
                <Input value={form.ifsc_code} onChange={e => setForm({ ...form, ifsc_code: e.target.value })} />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("PAN Number")}</label>
                <Input value={form.pan_number} onChange={e => setForm({ ...form, pan_number: e.target.value })} />
              </div>
            </div>
          </div>

          {/* Section 4: System Login & User Account */}
          <div className="p-3.5 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/75 dark:bg-neutral-900/50 space-y-3">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-neutral-200 dark:border-neutral-800">
              <div>
                <div className="text-[11px] font-semibold text-neutral-700 dark:text-neutral-300 uppercase tracking-wider">
                  {_t("System Login Access (User Account)")}
                </div>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                  {form.has_linked_login
                    ? _t("Linked to a system user account. Changes update their login role, modules, and status.")
                    : _t("Enable to also create a login account in Users with explicit role & password.")}
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-neutral-800 dark:text-neutral-200 cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={Boolean(form.create_login)}
                  disabled={form.has_linked_login}
                  onChange={e => setForm({ ...form, create_login: e.target.checked })}
                  className="h-4 w-4 rounded border-neutral-300"
                />
                <span>{form.has_linked_login ? _t("Linked") : _t("Grant Login")}</span>
              </label>
            </div>

            {form.create_login && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("Login Role")}</label>
                    <Select value={form.user_role} onChange={e => setForm({ ...form, user_role: e.target.value })}>
                      {ERP_ROLE_OPTIONS.map(opt => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                      {form.has_linked_login ? _t("Reset Password (Optional)") : _t("Initial Password (Optional)")}
                    </label>
                    <Input
                      type="password"
                      value={form.user_password}
                      onChange={e => setForm({ ...form, user_password: e.target.value })}
                      placeholder={form.has_linked_login ? _t("Leave blank to keep unchanged") : _t("Blank = auto-generate & email")}
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">{_t("Application Access")}</label>
                    <span className="text-[11px] text-neutral-500">
                      {_t("Licensed to workspace")}: {visibleAppOptions.map(a => a.label).join(', ')}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {visibleAppOptions.map(app => {
                      const active = form.assigned_apps.includes(app.id);
                      return (
                        <button
                          key={app.id}
                          type="button"
                          onClick={() => toggleAssignedApp(app.id)}
                          className={`px-2.5 py-1 rounded-md text-xs font-semibold border transition-colors cursor-pointer ${
                            active
                              ? 'bg-neutral-900 text-white border-neutral-900 dark:bg-white dark:text-neutral-900 dark:border-white'
                              : 'bg-white dark:bg-neutral-900 text-neutral-600 dark:text-neutral-300 border-neutral-300 dark:border-neutral-700'
                          }`}
                        >
                          {app.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {form.has_linked_login && (
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-neutral-700 dark:text-neutral-300 cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={Boolean(form.user_is_active)}
                      onChange={e => setForm({ ...form, user_is_active: e.target.checked })}
                      className="h-4 w-4 rounded border-neutral-300"
                    />
                    <span>{_t("System Login Active (Allow Sign In)")}</span>
                  </label>
                )}
              </div>
            )}
          </div>

          <DialogFooter className="pt-3 border-t border-neutral-200 dark:border-neutral-800">
            <Button type="button" variant="outline" size="sm" onClick={() => setShowModal(false)}>
              {_t("Cancel")}
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={submittingEmployee}
              className="bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-neutral-100 dark:hover:bg-white dark:text-neutral-900 font-semibold shadow-xs"
            >
              {submittingEmployee
                ? _t("Saving...")
                : editingEmployee
                  ? _t("Save Changes")
                  : _t("Create Employee")}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Complete Employee Detail Slide-over Drawer */}
      {showDrawer && selectedEmployee && createPortal(
        <div className="fixed inset-0 z-50 overflow-hidden animate-in fade-in duration-200">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-sm transition-opacity"
            onClick={() => setShowDrawer(false)}
          />
          <div className="fixed inset-y-0 right-0 max-w-full flex pl-6">
            <div className="w-screen max-w-2xl bg-white dark:bg-neutral-900 border-l border-neutral-200/80 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 shadow-2xl flex flex-col animate-in slide-in-from-right duration-250">
              {/* Drawer Header */}
              <div className="p-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between bg-white dark:bg-neutral-900">
                <div className="flex items-center gap-3">
                  <div className="h-11 w-11 rounded-xl bg-neutral-900 dark:bg-neutral-800 text-white dark:text-neutral-100 font-bold text-sm flex items-center justify-center shadow-xs">
                    {(selectedEmployee.first_name?.charAt(0) || '') + (selectedEmployee.last_name?.charAt(0) || '')}
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
                      {selectedEmployee.first_name} {selectedEmployee.last_name}
                      <Badge variant={statusBadges[selectedEmployee.status] || 'default'} className="text-[10px] px-2 py-0.5 font-semibold">
                        {selectedEmployee.status}
                      </Badge>
                    </h3>
                    <div className="flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                      <span className="font-mono text-neutral-800 dark:text-neutral-200 font-semibold">{selectedEmployee.emp_code}</span>
                      <span>•</span>
                      <span>{selectedEmployee.designation_name || 'Staff'}</span>
                      {selectedEmployee.department_name && (
                        <>
                          <span>•</span>
                          <span>{selectedEmployee.department_name}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  {isManagementRole(activeRole) && selectedEmployee.user_id && Number(selectedEmployee.user_id) !== Number(currentUser?.id) && Number(selectedEmployee.user_is_active ?? 1) !== 0 && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleImpersonate(selectedEmployee)}
                      className="h-8 gap-1.5 text-xs border-blue-200 text-blue-700 bg-blue-50 hover:bg-blue-100 dark:border-blue-800/60 dark:bg-blue-950/30 dark:text-blue-300"
                    >
                      <UserCheck className="h-3.5 w-3.5" /> {_t("Impersonate")}
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => setShowDrawer(false)}
                    className="h-8 w-8 text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              </div>

              {/* Navigation Tabs */}
              <div className="flex border-b border-neutral-200 dark:border-neutral-800 px-3 overflow-x-auto gap-1 bg-neutral-50/80 dark:bg-neutral-950/40">
                {[
                  { id: 'personal', label: 'Personal' },
                  { id: 'job', label: 'Job' },
                  { id: 'salary', label: 'Compensation & CTC' },
                  { id: 'bank', label: 'Bank' },
                  { id: 'documents', label: 'Documents' },
                  { id: 'onboarding', label: 'Onboarding' },
                  { id: 'transfers', label: 'Transfers' },
                  { id: 'offboarding', label: 'Offboarding' },
                  { id: 'assets', label: 'Assigned Assets' },
                ].map(t => (
                  <button
                    key={t.id}
                    onClick={() => setActiveTab(t.id)}
                    className={`px-3 py-2.5 text-xs font-semibold whitespace-nowrap transition-colors border-b-2 cursor-pointer ${
                      activeTab === t.id
                        ? 'border-neutral-900 text-neutral-900 dark:border-white dark:text-white'
                        : 'border-transparent text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-300'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* Tab Content Panels */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {/* TAB 1: PERSONAL */}
                {activeTab === 'personal' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {[
                      { icon: Mail, label: 'Email Address', value: selectedEmployee.email },
                      { icon: Phone, label: 'Contact Phone', value: selectedEmployee.phone },
                      { icon: User, label: 'Gender', value: selectedEmployee.gender },
                      { icon: Calendar, label: 'Date of Birth', value: selectedEmployee.dob ? new Date(selectedEmployee.dob).toLocaleDateString() : null },
                      { icon: User, label: 'Blood Group', value: selectedEmployee.blood_group },
                      {
                        icon: ShieldCheck,
                        label: 'System Login Access',
                        value: selectedEmployee.user_id
                          ? `${Number(selectedEmployee.user_is_active ?? 1) === 0 ? 'Disabled' : 'Active'} · ${selectedEmployee.user_role || 'Employee'}`
                          : 'HR Record Only (No Login)',
                      },
                      { icon: MapPin, label: 'Residential Address', value: selectedEmployee.address, fullWidth: true },
                    ].map((item, i) => (
                      <div
                        key={i}
                        className={`flex items-start gap-3 p-3.5 rounded-xl border border-neutral-200/90 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/40 shadow-2xs ${item.fullWidth ? 'sm:col-span-2' : ''}`}
                      >
                        <div className="h-8 w-8 rounded-lg bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 flex items-center justify-center flex-shrink-0">
                          <item.icon className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400 uppercase tracking-wider">{item.label}</div>
                          <div className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 mt-0.5 break-all">{item.value || '—'}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* TAB 2: JOB */}
                {activeTab === 'job' && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {[
                        { icon: Building, label: 'Department', value: selectedEmployee.department_name },
                        { icon: MapPin, label: 'Assigned Office', value: selectedEmployee.office_name },
                        { icon: Briefcase, label: 'Designation', value: selectedEmployee.designation_name },
                        { icon: Calendar, label: 'Date of Joining', value: selectedEmployee.date_of_joining ? new Date(selectedEmployee.date_of_joining).toLocaleDateString() : null },
                        { icon: Briefcase, label: 'Employment Type', value: selectedEmployee.employment_type },
                        { icon: User, label: 'Reporting Manager', value: selectedEmployee.manager_name },
                        { icon: UserCheck, label: 'Status', value: selectedEmployee.status },
                      ].map((item, i) => (
                        <div key={i} className="flex items-start gap-3 p-3.5 rounded-xl border border-neutral-200/90 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/40 shadow-2xs">
                          <div className="h-8 w-8 rounded-lg bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 flex items-center justify-center flex-shrink-0">
                            <item.icon className="h-4 w-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400 uppercase tracking-wider">{item.label}</div>
                            <div className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 mt-0.5">{item.value || '—'}</div>
                          </div>
                        </div>
                      ))}
                    </div>

                    {isManagementRole(activeRole) && (
                      <div className="flex gap-2 pt-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={openTransferModal}
                          className="flex-1 gap-1.5 text-xs border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-700 text-neutral-800 dark:text-neutral-200 font-medium"
                        >
                          <ArrowRightLeft className="h-3.5 w-3.5" /> {_t("Transfer / Promotion")}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={openResignModal}
                          className="flex-1 gap-1.5 text-xs border-red-200 dark:border-red-500/30 bg-red-50 dark:bg-red-500/10 hover:bg-red-100 dark:hover:bg-red-500/20 text-red-600 dark:text-red-400 font-medium"
                        >
                          <UserMinus className="h-3.5 w-3.5" /> {_t("Initiate Offboarding")}
                        </Button>
                      </div>
                    )}
                  </div>
                )}

                {/* TAB: COMPENSATION & CTC */}
                {activeTab === 'salary' && (
                  <div className="space-y-4">
                    {loadingSalary ? (
                      <div className="flex items-center justify-center p-8 text-neutral-500 text-xs gap-2">
                        <RefreshCw className="h-4 w-4 animate-spin text-neutral-400" />
                        <span>{_t("Loading compensation structure...")}</span>
                      </div>
                    ) : !empSalary ? (
                      <div className="text-center py-10 px-4 border border-dashed border-neutral-200 dark:border-neutral-800 rounded-xl bg-neutral-50/50 dark:bg-neutral-900/30">
                        <Calculator className="h-9 w-9 text-neutral-400 mx-auto mb-2 opacity-60" />
                        <h4 className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">{_t("No Salary Package Configured")}</h4>
                        <p className="text-[11px] text-neutral-500 max-w-xs mx-auto mt-1 mb-4">
                          {_t("This employee does not have an active compensation package or grade structure assigned yet.")}
                        </p>
                        <Button
                          size="sm"
                          onClick={() => {
                            setShowDrawer(false);
                            navigate('/feature/hrms/payroll?tab=structures&subtab=packages');
                          }}
                          className="h-8 gap-1.5 text-xs bg-neutral-900 text-white hover:bg-neutral-800 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-200"
                        >
                          <Plus className="h-3.5 w-3.5" /> {_t("Configure Salary Package")}
                        </Button>
                      </div>
                    ) : (() => {
                      let parsedBreakdown = null;
                      if (empSalary.breakdown_json) {
                        try {
                          parsedBreakdown = typeof empSalary.breakdown_json === 'string'
                            ? JSON.parse(empSalary.breakdown_json)
                            : empSalary.breakdown_json;
                        } catch (e) {}
                      }

                      const annualCTC = Number(empSalary.ctc_annual || (empSalary.ctc_monthly ? empSalary.ctc_monthly * 12 : (empSalary.gross_salary ? empSalary.gross_salary * 12 : 0)));
                      const monthlyGross = Number(parsedBreakdown?.gross || empSalary.gross_salary || 0);
                      const monthlyNet = Number(parsedBreakdown?.net || empSalary.net_salary || (monthlyGross - (Number(empSalary.pf_deduction || 0) + Number(empSalary.esi_deduction || 0) + Number(empSalary.tax_deduction || 0) + Number(empSalary.other_deductions || 0))));
                      const totalDeductions = Number(parsedBreakdown?.total_deductions || (monthlyGross - monthlyNet));

                      const earningsList = parsedBreakdown?.earnings?.length ? parsedBreakdown.earnings : [
                        { name: 'Basic Salary', code: 'BASIC', monthly_amount: Number(empSalary.basic || 0) },
                        { name: 'House Rent Allowance', code: 'HRA', monthly_amount: Number(empSalary.hra || 0) },
                        { name: 'Dearness Allowance', code: 'DA', monthly_amount: Number(empSalary.da || 0) },
                        { name: 'Special Allowance', code: 'SPECIAL', monthly_amount: Number(empSalary.special_allowance || 0) }
                      ].filter(e => e.monthly_amount > 0);

                      const deductionsList = parsedBreakdown?.deductions?.length ? parsedBreakdown.deductions : [
                        { name: 'Provident Fund (PF)', code: 'PF', monthly_amount: Number(empSalary.pf_deduction || 0) },
                        { name: 'Employee State Insurance', code: 'ESI', monthly_amount: Number(empSalary.esi_deduction || 0) },
                        { name: 'Professional Tax / TDS', code: 'TDS', monthly_amount: Number(empSalary.tax_deduction || 0) },
                        { name: 'Other Deductions', code: 'OTHER', monthly_amount: Number(empSalary.other_deductions || 0) }
                      ].filter(d => d.monthly_amount > 0);

                      return (
                        <div className="space-y-4">
                          {/* Grade Band Badge & Title */}
                          <div className="flex items-center justify-between p-3 rounded-xl border border-neutral-200/90 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/40">
                            <div>
                              <div className="text-[10px] font-medium text-neutral-500 uppercase tracking-wider">{_t("Salary Grade / Template")}</div>
                              <div className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 mt-0.5">
                                {empSalary.template_name || 'Standard Structure'}
                              </div>
                            </div>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setShowDrawer(false);
                                navigate('/feature/hrms/payroll?tab=structures&subtab=packages');
                              }}
                              className="h-7 text-[11px] gap-1 border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-700"
                            >
                              <ExternalLink className="h-3 w-3" /> {_t("Formula Engine")}
                            </Button>
                          </div>

                          {/* 3 Metric Cards */}
                          <div className="grid grid-cols-3 gap-2.5">
                            <div className="p-3 rounded-xl border border-neutral-200/90 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/40">
                              <div className="text-[10px] font-medium text-neutral-500 uppercase tracking-wider">{_t("Annual CTC")}</div>
                              <div className="text-xs font-bold text-neutral-900 dark:text-neutral-100 mt-1">
                                ₹{Math.round(annualCTC).toLocaleString('en-IN')}
                              </div>
                              <div className="text-[9px] text-neutral-400 mt-0.5">{_t("Per annum")}</div>
                            </div>
                            <div className="p-3 rounded-xl border border-neutral-200/90 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/40">
                              <div className="text-[10px] font-medium text-neutral-500 uppercase tracking-wider">{_t("Monthly Gross")}</div>
                              <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400 mt-1">
                                ₹{Math.round(monthlyGross).toLocaleString('en-IN')}
                              </div>
                              <div className="text-[9px] text-neutral-400 mt-0.5">{_t("Pre-deductions")}</div>
                            </div>
                            <div className="p-3 rounded-xl border border-neutral-200/90 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/40">
                              <div className="text-[10px] font-medium text-neutral-500 uppercase tracking-wider">{_t("Net Take-Home")}</div>
                              <div className="text-xs font-bold text-blue-600 dark:text-blue-400 mt-1">
                                ₹{Math.round(monthlyNet).toLocaleString('en-IN')}
                              </div>
                              <div className="text-[9px] text-neutral-400 mt-0.5">{_t("Est. monthly")}</div>
                            </div>
                          </div>

                          {/* Earnings Breakdown */}
                          <div className="rounded-xl border border-neutral-200/90 dark:border-neutral-800 overflow-hidden">
                            <div className="bg-neutral-100/70 dark:bg-neutral-800/60 px-3 py-2 flex items-center justify-between border-b border-neutral-200/90 dark:border-neutral-800">
                              <span className="text-[11px] font-semibold text-neutral-800 dark:text-neutral-200">{_t("Earnings Components")}</span>
                              <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">₹{Math.round(monthlyGross).toLocaleString('en-IN')}</span>
                            </div>
                            <div className="divide-y divide-neutral-100 dark:divide-neutral-800/60 bg-white dark:bg-neutral-900/30">
                              {earningsList.map((c, i) => (
                                <div key={i} className="flex items-center justify-between px-3 py-2 text-xs">
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-medium text-neutral-700 dark:text-neutral-300">{c.name || c.code}</span>
                                    {c.code && <span className="text-[10px] text-neutral-400">({c.code})</span>}
                                  </div>
                                  <span className="font-medium text-neutral-900 dark:text-neutral-100">
                                    ₹{Math.round(Number(c.monthly_amount || 0)).toLocaleString('en-IN')}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>

                          {/* Deductions Breakdown */}
                          <div className="rounded-xl border border-neutral-200/90 dark:border-neutral-800 overflow-hidden">
                            <div className="bg-neutral-100/70 dark:bg-neutral-800/60 px-3 py-2 flex items-center justify-between border-b border-neutral-200/90 dark:border-neutral-800">
                              <span className="text-[11px] font-semibold text-neutral-800 dark:text-neutral-200">{_t("Statutory & Other Deductions")}</span>
                              <span className="text-[11px] font-semibold text-red-600 dark:text-red-400">-₹{Math.round(totalDeductions).toLocaleString('en-IN')}</span>
                            </div>
                            <div className="divide-y divide-neutral-100 dark:divide-neutral-800/60 bg-white dark:bg-neutral-900/30">
                              {deductionsList.length === 0 ? (
                                <div className="px-3 py-2.5 text-[11px] text-neutral-400 text-center">{_t("No statutory deductions recorded")}</div>
                              ) : (
                                deductionsList.map((d, i) => (
                                  <div key={i} className="flex items-center justify-between px-3 py-2 text-xs">
                                    <div className="flex items-center gap-1.5">
                                      <span className="font-medium text-neutral-700 dark:text-neutral-300">{d.name || d.code}</span>
                                      {d.code && <span className="text-[10px] text-neutral-400">({d.code})</span>}
                                    </div>
                                    <span className="font-medium text-red-600 dark:text-red-400">
                                      -₹{Math.round(Number(d.monthly_amount || 0)).toLocaleString('en-IN')}
                                    </span>
                                  </div>
                                ))
                              )}
                            </div>
                          </div>

                          {/* Footer Note */}
                          <p className="text-[10px] text-neutral-400 leading-relaxed px-1">
                            {_t("Pay slips dynamically apply these heads along with monthly overtime, attendance pro-rata days, and approved unpaid leaves.")}
                          </p>
                        </div>
                      );
                    })()}
                  </div>
                )}

                {/* TAB 3: BANK */}
                {activeTab === 'bank' && (
                  <div className="space-y-2.5">
                    {selectedEmployee.bank_details ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {[
                          { label: 'Bank Name', value: selectedEmployee.bank_details.bank_name },
                          { label: 'Account Number', value: selectedEmployee.bank_details.account_number },
                          { label: 'IFSC Code', value: selectedEmployee.bank_details.ifsc_code },
                          { label: 'PAN Number', value: selectedEmployee.bank_details.pan_number },
                        ].map((item, i) => (
                          <div key={i} className="flex items-start gap-3 p-3.5 rounded-xl border border-neutral-200/90 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/40 shadow-2xs">
                            <div className="h-8 w-8 rounded-lg bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 flex items-center justify-center flex-shrink-0">
                              <Briefcase className="h-4 w-4" />
                            </div>
                            <div className="min-w-0">
                              <div className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400 uppercase tracking-wider">{item.label}</div>
                              <div className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 mt-0.5">{item.value || '—'}</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-center py-8 text-neutral-500 text-xs">
                        {_t("No bank credentials recorded for this employee.")}
                      </div>
                    )}
                  </div>
                )}

                {/* TAB 4: DOCUMENTS */}
                {activeTab === 'documents' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <h4 className="text-xs font-bold text-neutral-900 dark:text-neutral-100">{_t("Verified Documents")}</h4>
                        <p className="text-[11px] text-neutral-500 dark:text-neutral-400">{_t("Identity, educational, and employment credentials")}</p>
                      </div>
                      {isManagementRole(activeRole) && (
                        <Button
                          size="sm"
                          onClick={() => setShowDocModal(true)}
                          className="h-7 text-xs gap-1.5 bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-neutral-100 dark:hover:bg-white dark:text-neutral-900 font-medium"
                        >
                          <Upload className="h-3.5 w-3.5" /> {_t("Upload File")}
                        </Button>
                      )}
                    </div>

                    {loadingDocs ? (
                      <div className="text-center py-8 text-neutral-500 text-xs">{_t("Loading documents...")}</div>
                    ) : documents.length === 0 ? (
                      <div className="text-center py-8 bg-neutral-50 dark:bg-neutral-900/40 border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-500 text-xs">
                        <FileText className="h-7 w-7 mx-auto mb-2 text-neutral-400" />
                        {_t("No documents uploaded yet.")}
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {documents.map(doc => {
                          const isImage = /\.(jpg|jpeg|png|webp|gif|svg)$/i.test(doc.file_name || doc.file_path);
                          const isPdf = /\.pdf$/i.test(doc.file_name || doc.file_path);

                          return (
                            <div
                              key={doc.id}
                              className="flex items-center justify-between p-3 rounded-xl border border-neutral-200/90 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/40 hover:border-neutral-300 dark:hover:border-neutral-700 transition-colors"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                {isImage ? (
                                  <div
                                    onClick={() => { setDocToPreview(doc); setPreviewDocModal(true); }}
                                    className="h-9 w-9 rounded-lg border border-neutral-200 dark:border-neutral-700 overflow-hidden bg-neutral-100 flex-shrink-0 cursor-pointer hover:opacity-80 transition-opacity"
                                    title={_t("Click to preview image")}
                                  >
                                    <img
                                      src={`${apiBaseUrl}/${doc.file_path}`}
                                      alt={doc.file_name}
                                      className="h-full w-full object-cover"
                                    />
                                  </div>
                                ) : (
                                  <div
                                    onClick={() => { setDocToPreview(doc); setPreviewDocModal(true); }}
                                    className={`h-9 w-9 rounded-lg flex items-center justify-center flex-shrink-0 cursor-pointer ${
                                      isPdf ? 'bg-red-50 text-red-500 border border-red-200' : 'bg-neutral-100 text-neutral-600'
                                    }`}
                                    title={_t("Click to preview document")}
                                  >
                                    <FileText className="h-4 w-4" />
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <div
                                    onClick={() => { setDocToPreview(doc); setPreviewDocModal(true); }}
                                    className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 truncate cursor-pointer hover:text-blue-600 transition-colors"
                                  >
                                    {doc.file_name}
                                  </div>
                                  <div className="flex items-center gap-2 mt-0.5">
                                    <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                                      {doc.category}
                                    </Badge>
                                    <span className="text-[10px] text-neutral-500 font-mono">
                                      {new Date(doc.created_at).toLocaleDateString()}
                                    </span>
                                  </div>
                                </div>
                              </div>
                              <div className="flex items-center gap-1">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => { setDocToPreview(doc); setPreviewDocModal(true); }}
                                  className="h-7 w-7 p-0 text-neutral-500 hover:text-neutral-900 hover:bg-neutral-200/60 dark:hover:bg-neutral-800"
                                  title={_t("Preview Document")}
                                >
                                  <Eye className="h-3.5 w-3.5 text-blue-600" />
                                </Button>
                                <a
                                  href={`${apiBaseUrl}/${doc.file_path}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  download
                                  className="h-7 w-7 inline-flex items-center justify-center text-neutral-500 hover:text-neutral-900 rounded hover:bg-neutral-200/60 dark:hover:bg-neutral-800 transition-colors"
                                  title={_t("Download / Open")}
                                >
                                  <Download className="h-3.5 w-3.5" />
                                </a>
                                {isManagementRole(activeRole) && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteDoc(doc.id)}
                                    className="h-7 w-7 inline-flex items-center justify-center text-neutral-400 hover:text-red-600 rounded hover:bg-neutral-200/60 dark:hover:bg-neutral-800 transition-colors"
                                    title={_t("Delete Document")}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* TAB 5: ONBOARDING */}
                {activeTab === 'onboarding' && (
                  <div className="space-y-3">
                    {/* Progress Card */}
                    <div className="p-3.5 rounded-xl border border-neutral-200/90 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/40 space-y-2">
                      <div className="flex justify-between items-center text-xs">
                        <span className="font-semibold text-neutral-800 dark:text-neutral-200">{_t("Onboarding Completion")}</span>
                        <span className="font-bold text-neutral-900 dark:text-neutral-100">{onboardingData.progress}%</span>
                      </div>
                      <div className="w-full h-2 bg-neutral-200 dark:bg-neutral-800 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-emerald-500 transition-all duration-300"
                          style={{ width: `${onboardingData.progress}%` }}
                        />
                      </div>
                      <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                        {onboardingData.completed} {_t("of")} {onboardingData.total} {_t("milestones completed")}
                      </div>
                    </div>

                    {/* Task List */}
                    {loadingOnboard ? (
                      <div className="text-center py-6 text-neutral-500 text-xs">{_t("Loading onboarding tasks...")}</div>
                    ) : (
                      <div className="space-y-1.5">
                        {onboardingData.tasks.map(task => (
                          <div
                            key={task.id}
                            onClick={() => isManagementRole(activeRole) && handleToggleTask(task)}
                            className={`flex items-center justify-between p-3 rounded-xl border border-neutral-200/90 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/40 transition-colors ${
                              isManagementRole(activeRole) ? 'cursor-pointer hover:border-neutral-300 dark:hover:border-neutral-700' : ''
                            }`}
                          >
                            <div className="flex items-center gap-2.5">
                              {task.is_completed ? (
                                <CheckSquare className="h-4 w-4 text-emerald-600 flex-shrink-0" />
                              ) : (
                                <Square className="h-4 w-4 text-neutral-400 flex-shrink-0" />
                              )}
                              <div>
                                <div className={`text-xs font-medium ${task.is_completed ? 'line-through text-neutral-400' : 'text-neutral-900 dark:text-neutral-100'}`}>
                                  {task.task_name}
                                </div>
                                <span className="text-[10px] text-neutral-600 dark:text-neutral-400 bg-neutral-200/70 dark:bg-neutral-800/60 px-1.5 py-0.2 rounded border border-neutral-300/40 dark:border-neutral-700/40">
                                  {task.category}
                                </span>
                              </div>
                            </div>
                            {task.is_completed && task.completed_at && (
                              <span className="text-[10px] text-emerald-600 font-medium">
                                {_t("Done")} {new Date(task.completed_at).toLocaleDateString()}
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Add Custom Task */}
                    {isManagementRole(activeRole) && (
                      <form onSubmit={handleAddCustomTask} className="flex gap-2 pt-1">
                        <Input
                          placeholder={_t("Add custom task...")}
                          value={customTaskName}
                          onChange={e => setCustomTaskName(e.target.value)}
                          className="h-8 text-xs border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100"
                        />
                        <Select
                          value={customTaskCategory}
                          onChange={e => setCustomTaskCategory(e.target.value)}
                          className="w-28 h-8 text-xs border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100"
                        >
                          <option value="General">{_t("General")}</option>
                          <option value="Finance">{_t("Finance")}</option>
                          <option value="Documents">{_t("Documents")}</option>
                          <option value="HR">{_t("HR")}</option>
                          <option value="IT">{_t("IT")}</option>
                          <option value="Orientation">{_t("Orientation")}</option>
                        </Select>
                        <Button type="submit" size="sm" className="h-8 px-3 text-xs bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-neutral-100 dark:hover:bg-white dark:text-neutral-900">
                          <Plus className="h-3.5 w-3.5" />
                        </Button>
                      </form>
                    )}
                  </div>
                )}

                {/* TAB 6: TRANSFERS */}
                {activeTab === 'transfers' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <h4 className="text-xs font-bold text-neutral-900 dark:text-neutral-100">{_t("Transfer & Promotion History")}</h4>
                        <p className="text-[11px] text-neutral-500 dark:text-neutral-400">{_t("Historical record of department transitions")}</p>
                      </div>
                      {isManagementRole(activeRole) && (
                        <Button
                          size="sm"
                          onClick={openTransferModal}
                          className="h-7 text-xs gap-1.5 bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-neutral-100 dark:hover:bg-white dark:text-neutral-900 font-medium"
                        >
                          <ArrowRightLeft className="h-3.5 w-3.5" /> {_t("Transfer")}
                        </Button>
                      )}
                    </div>

                    {loadingTransfers ? (
                      <div className="text-center py-6 text-neutral-500 text-xs">{_t("Loading transfer records...")}</div>
                    ) : transfers.length === 0 ? (
                      <div className="text-center py-8 bg-neutral-50 dark:bg-neutral-900/40 border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-500 text-xs">
                        {_t("No internal transfers logged. Serving in initial designated role.")}
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {transfers.map(tr => (
                          <div
                            key={tr.id}
                            className="p-3.5 rounded-xl border border-neutral-200/90 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/40 space-y-2"
                          >
                            <div className="flex justify-between items-center">
                              <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                                {_t("Effective:")} {new Date(tr.transfer_date).toLocaleDateString()}
                              </span>
                              <Badge variant="success" className="text-[10px]">
                                {tr.status}
                              </Badge>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                              <div className="p-2.5 rounded-lg bg-white dark:bg-neutral-800/80 border border-neutral-200 dark:border-neutral-700">
                                <div className="text-[10px] text-neutral-500 uppercase font-semibold">{_t("From")}</div>
                                <div className="font-bold text-neutral-900 dark:text-neutral-100">{tr.from_department_name || '—'}</div>
                                <div className="text-[11px] text-neutral-600 dark:text-neutral-400">{tr.from_designation_name || 'Staff'}</div>
                              </div>
                              <div className="p-2.5 rounded-lg bg-white dark:bg-neutral-800/80 border border-neutral-200 dark:border-neutral-700">
                                <div className="text-[10px] text-neutral-500 uppercase font-semibold">{_t("To")}</div>
                                <div className="font-bold text-neutral-900 dark:text-neutral-100">{tr.to_department_name || '—'}</div>
                                <div className="text-[11px] text-neutral-600 dark:text-neutral-400">{tr.to_designation_name || 'Staff'}</div>
                              </div>
                            </div>
                            {tr.reason && (
                              <div className="text-[11px] text-neutral-500 italic">"{tr.reason}"</div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* TAB 7: OFFBOARDING */}
                {activeTab === 'offboarding' && (
                  <div className="space-y-3">
                    <div>
                      <h4 className="text-xs font-bold text-neutral-900 dark:text-neutral-100">{_t("Resignation & Exit Formalities")}</h4>
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400">{_t("Department clearances and relieving certificate")}</p>
                    </div>

                    {loadingResignation ? (
                      <div className="text-center py-6 text-neutral-500 text-xs">{_t("Loading offboarding records...")}</div>
                    ) : !resignation ? (
                      <div className="text-center py-8 p-4 bg-neutral-50 dark:bg-neutral-900/40 border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-2">
                        <ShieldCheck className="h-8 w-8 text-emerald-500 mx-auto" />
                        <div className="text-sm font-bold text-neutral-900 dark:text-neutral-100">{_t("Active & In Good Standing")}</div>
                        <p className="text-xs text-neutral-500 max-w-sm mx-auto">
                          {_t("No pending resignation or offboarding initiated for this employee.")}
                        </p>
                        {isManagementRole(activeRole) && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={openResignModal}
                            className="mt-2 text-xs border-red-200 dark:border-red-500/30 bg-red-50 dark:bg-red-500/10 hover:bg-red-100 dark:hover:bg-red-500/20 text-red-600 dark:text-red-400 gap-1.5"
                          >
                            <UserMinus className="h-3.5 w-3.5" /> {_t("Initiate Resignation")}
                          </Button>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {/* Pending Assets Warning */}
                        {resignation.pending_assets_count > 0 && (
                          <div className="p-3 rounded-xl border border-red-200 bg-red-50 text-red-800 text-xs space-y-1">
                            <div className="font-semibold flex items-center gap-1.5 text-red-600">
                              <AlertCircle className="h-4 w-4" />
                              {_t("Guard:")} {resignation.pending_assets_count} {_t("Pending Asset Return(s)")}
                            </div>
                            <p className="text-[11px] text-red-700">
                              {_t("Hardware (")}{resignation.pending_assets?.map(a => `${a.asset_code} - ${a.brand_model}`).join(', ')}) must be returned prior to NOC sign-off.
                            </p>
                          </div>
                        )}

                        {/* Status Card */}
                        <div className="p-3.5 rounded-xl border border-neutral-200/90 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/40 space-y-2">
                          <div className="flex justify-between items-center">
                            <div>
                              <span className="text-[10px] text-neutral-500 font-semibold uppercase">{_t("Status")}</span>
                              <div className="text-sm font-bold text-neutral-900 dark:text-neutral-100">{resignation.status}</div>
                            </div>
                            {isManagementRole(activeRole) && (
                              <Select
                                value={resignation.status}
                                onChange={e => handleClearanceUpdate('status', e.target.value)}
                                className="w-36 h-7 text-xs border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100"
                              >
                                <option value="Pending">{_t("Pending")}</option>
                                <option value="Approved">{_t("Approved")}</option>
                                <option value="Completed">{_t("Completed & Relieved")}</option>
                              </Select>
                            )}
                          </div>

                          <div className="grid grid-cols-2 gap-2 text-xs pt-1 border-t border-neutral-200 dark:border-neutral-800">
                            <div>
                              <span className="text-neutral-500 text-[11px]">{_t("Resignation Date:")}</span>
                              <div className="font-semibold text-neutral-900 dark:text-neutral-100">{new Date(resignation.resignation_date).toLocaleDateString()}</div>
                            </div>
                            <div>
                              <span className="text-neutral-500 text-[11px]">{_t("Notice Period:")}</span>
                              <div className="font-semibold text-neutral-900 dark:text-neutral-100">{resignation.notice_period_days} {_t("Days")}</div>
                            </div>
                            <div>
                              <span className="text-neutral-500 text-[11px]">{_t("Requested Last Day:")}</span>
                              <div className="font-semibold text-neutral-900 dark:text-neutral-100">{resignation.requested_last_date ? new Date(resignation.requested_last_date).toLocaleDateString() : '—'}</div>
                            </div>
                            <div>
                              <span className="text-neutral-500 text-[11px]">{_t("Approved Last Day:")}</span>
                              <div className="font-semibold text-neutral-900 dark:text-neutral-100">{resignation.approved_last_date ? new Date(resignation.approved_last_date).toLocaleDateString() : 'Pending'}</div>
                            </div>
                          </div>
                        </div>

                        {/* Clearances Checklist */}
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider">
                            {_t("Department Clearances")}
                          </div>
                          {[
                            { key: 'it_clearance', label: 'IT Equipment & System Access Handover', status: resignation.it_clearance },
                            { key: 'finance_clearance', label: 'Finance & Salary Advances Settlement', status: resignation.finance_clearance },
                            { key: 'hr_clearance', label: 'HR Exit Formalities & Knowledge Transfer', status: resignation.hr_clearance },
                          ].map(c => (
                            <div
                              key={c.key}
                              onClick={() => isManagementRole(activeRole) && handleClearanceUpdate(c.key, !c.status)}
                              className={`flex items-center gap-2.5 p-2.5 rounded-xl border border-neutral-200/90 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/40 text-xs transition-colors ${
                                isManagementRole(activeRole) ? 'cursor-pointer hover:border-neutral-300 dark:hover:border-neutral-700' : ''
                              }`}
                            >
                              {c.status ? (
                                <CheckCircle2 className="h-4 w-4 text-emerald-600 flex-shrink-0" />
                              ) : (
                                <Square className="h-4 w-4 text-neutral-400 flex-shrink-0" />
                              )}
                              <span className={c.status ? 'text-neutral-900 dark:text-neutral-100 font-semibold' : 'text-neutral-500 dark:text-neutral-400'}>
                                {c.label}
                              </span>
                            </div>
                          ))}
                        </div>

                        {/* Relieving Letter Action */}
                        <div className="pt-2 flex justify-end">
                          <Button
                            size="sm"
                            onClick={() => setShowRelievingModal(true)}
                            className="text-xs bg-emerald-600 hover:bg-emerald-500 text-white font-medium gap-1.5"
                          >
                            <Printer className="h-3.5 w-3.5" /> {_t("Generate Relieving Certificate")}
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* TAB 8: ASSIGNED ASSETS */}
                {activeTab === 'assets' && (
                  <div className="space-y-3">
                    <div>
                      <h4 className="text-xs font-bold text-neutral-900 dark:text-neutral-100">{_t("Allocated IT Hardware")}</h4>
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400">{_t("Assigned laptops, peripherals, and acknowledgment logs")}</p>
                    </div>

                    {loadingEmpAssets ? (
                      <div className="text-center py-6 text-neutral-500 text-xs">{_t("Loading hardware assets...")}</div>
                    ) : empAssets.length === 0 ? (
                      <div className="text-center py-8 bg-neutral-50 dark:bg-neutral-900/40 border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-500 text-xs">
                        {_t("No IT hardware currently assigned to this profile.")}
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {empAssets.map(ast => (
                          <div
                            key={ast.id}
                            className="p-3.5 rounded-xl border border-neutral-200/90 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/40 flex items-center justify-between text-xs"
                          >
                            <div className="space-y-1">
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-neutral-900 dark:text-neutral-100">{ast.asset_code}</span>
                                <Badge variant="outline" className="text-[10px]">
                                  {ast.category}
                                </Badge>
                                {ast.actual_return_date ? (
                                  <Badge variant="success" className="text-[10px]">{_t("Returned")}</Badge>
                                ) : (
                                  <Badge variant="warning" className="text-[10px]">{_t("Active")}</Badge>
                                )}
                              </div>
                              <div className="font-semibold text-neutral-800 dark:text-neutral-200">{ast.brand_model}</div>
                              <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                                {_t("SN:")} <span className="font-mono text-neutral-700 dark:text-neutral-300 font-medium">{ast.serial_number || 'N/A'}</span> {_t("• Allocated:")} {ast.assigned_date}
                              </div>
                            </div>

                            <div>
                              {!ast.actual_return_date && ast.ack_status === 'Pending' && (
                                <Button
                                  size="sm"
                                  onClick={() => handleAcknowledgeAsset(ast.id)}
                                  className="h-7 text-xs bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-neutral-100 dark:hover:bg-white dark:text-neutral-900 font-medium"
                                >
                                  {_t("Acknowledge")}
                                </Button>
                              )}
                              {!ast.actual_return_date && ast.ack_status === 'Acknowledged' && (
                                <span className="text-[11px] text-emerald-600 font-medium flex items-center gap-1">
                                  <Check className="h-3 w-3" /> {_t("Acknowledged")}
                                </span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Drawer Footer Actions */}
              {isManagementRole(activeRole) && (
                <div className="p-3.5 border-t border-neutral-200 dark:border-neutral-800 bg-neutral-50/90 dark:bg-neutral-900 flex justify-between gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => { setShowDrawer(false); navigate(`/feature/hrms/employees/${selectedEmployee.id}`); }}
                    className="gap-1.5 text-xs font-semibold"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" /> {_t("Employee Settings")}
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => { setShowDrawer(false); openEditModal(selectedEmployee); }}
                    className="gap-1.5 text-xs bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-neutral-100 dark:hover:bg-white dark:text-neutral-900 font-semibold shadow-xs"
                  >
                    <Edit3 className="h-3.5 w-3.5" /> {_t("Edit Profile")}
                  </Button>
                </div>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* DOCUMENT UPLOAD DIALOG */}
      <Dialog
        open={showDocModal}
        onClose={() => {
          setShowDocModal(false);
          setSelectedFile(null);
          setFilePreview(null);
        }}
        maxWidth="max-w-md"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Upload className="h-4 w-4 text-sky-400" />
            {_t("Upload Employee Document")}
          </DialogTitle>
          <DialogDescription>
            {_t("Attach official identity documents or credentials to")} {selectedEmployee ? `${selectedEmployee.first_name}'s` : _t("this")} {_t("profile.")}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleUploadDoc} className="space-y-3 mt-1 text-xs sm:text-sm">
          <div>
            <label className="block text-xs font-medium text-neutral-300 mb-1">{_t("Document Category *")}</label>
            <Select value={docCategory} onChange={e => setDocCategory(e.target.value)}>
              {docCategories.map(c => <option key={c} value={c}>{c}</option>)}
            </Select>
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("Select File (PDF, DOCX, JPG, PNG) *")}</label>
            <Input
              type="file"
              onChange={handleFileSelect}
              accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,.webp"
              required
              className="file:mr-2 file:py-1 file:px-2 file:rounded file:border-0 file:text-xs file:bg-neutral-100 file:text-neutral-800 dark:file:bg-neutral-800 dark:file:text-neutral-200"
            />
          </div>

          {/* LIVE DOCUMENT PREVIEW IN MODAL */}
          {filePreview && (
            <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950/60 p-3 space-y-2 animate-in">
              <div className="flex items-center justify-between text-[11px] text-neutral-500 dark:text-neutral-400">
                <span className="font-semibold text-neutral-700 dark:text-neutral-300 uppercase">{_t("Document Preview")}</span>
                <span className="font-mono text-[10px] text-neutral-500">{filePreview.size}</span>
              </div>

              {filePreview.type === 'image' && filePreview.url ? (
                <div className="relative rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-100 dark:bg-black/50 overflow-hidden flex items-center justify-center max-h-48 p-1.5">
                  <img
                    src={filePreview.url}
                    alt={filePreview.name}
                    className="max-h-40 max-w-full object-contain rounded"
                  />
                </div>
              ) : filePreview.type === 'pdf' ? (
                <div className="flex items-center gap-2.5 p-2 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-xs">
                  <FileText className="h-5 w-5 text-rose-500 flex-shrink-0" />
                  <div className="min-w-0 flex-1 truncate">
                    <span className="font-semibold text-neutral-900 dark:text-neutral-200 block truncate">{filePreview.name}</span>
                    <span className="text-[10px] text-neutral-500 dark:text-neutral-400">{_t("PDF Document ready for upload")}</span>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-2.5 p-2 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-xs">
                  <FileText className="h-5 w-5 text-blue-500 flex-shrink-0" />
                  <div className="min-w-0 flex-1 truncate">
                    <span className="font-semibold text-neutral-900 dark:text-neutral-200 block truncate">{filePreview.name}</span>
                    <span className="text-[10px] text-neutral-500 dark:text-neutral-400">{_t("File attached and ready for upload")}</span>
                  </div>
                </div>
              )}
            </div>
          )}

          <DialogFooter className="pt-2 border-t border-neutral-200 dark:border-neutral-800">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setShowDocModal(false);
                setSelectedFile(null);
                setFilePreview(null);
              }}
            >
              {_t("Cancel")}
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={uploadingDoc || !selectedFile}
              className="bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-neutral-100 dark:hover:bg-white dark:text-neutral-900 font-semibold gap-1.5"
            >
              {uploadingDoc ? (
                <>
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  {_t("Uploading...")}
                </>
              ) : (
                <>
                  <Upload className="h-3.5 w-3.5" />
                  {_t("Upload Document")}
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* FULL DOCUMENT PREVIEW DIALOG */}
      {docToPreview && (
        <Dialog open={previewDocModal} onClose={() => setPreviewDocModal(false)} maxWidth="max-w-3xl">
          <DialogHeader className="border-b border-neutral-200 dark:border-neutral-800 pb-2.5">
            <div className="flex items-center justify-between gap-4">
              <div>
                <DialogTitle className="text-sm font-semibold flex items-center gap-2 text-neutral-900 dark:text-neutral-100">
                  <FileText className="h-4 w-4 text-sky-500 dark:text-sky-400" />
                  {docToPreview.file_name}
                </DialogTitle>
                <DialogDescription className="text-[11px] text-neutral-500 dark:text-neutral-400 flex items-center gap-2 mt-0.5">
                  <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                    {docToPreview.category}
                  </Badge>
                  <span className="font-mono">
                    {_t("Uploaded:")} {new Date(docToPreview.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                  </span>
                </DialogDescription>
              </div>
              <a
                href={`${apiBaseUrl}/${docToPreview.file_path}`}
                target="_blank"
                rel="noreferrer"
                download
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-neutral-100 hover:bg-neutral-200 text-neutral-800 dark:bg-neutral-800 dark:hover:bg-neutral-700 dark:text-neutral-200 border border-neutral-300 dark:border-neutral-700 transition-colors shadow-2xs"
              >
                <Download className="h-3.5 w-3.5" /> {_t("Download")}
              </a>
            </div>
          </DialogHeader>

          <div className="py-2 flex items-center justify-center min-h-[320px] max-h-[70vh] overflow-auto bg-neutral-100 dark:bg-neutral-950/80 rounded-xl border border-neutral-200 dark:border-neutral-800/80 p-2 my-2">
            {/\.(jpg|jpeg|png|webp|gif|svg)$/i.test(docToPreview.file_name || docToPreview.file_path) ? (
              <img
                src={`${apiBaseUrl}/${docToPreview.file_path}`}
                alt={docToPreview.file_name}
                className="max-h-[65vh] max-w-full object-contain rounded-lg shadow-lg"
              />
            ) : /\.pdf$/i.test(docToPreview.file_name || docToPreview.file_path) ? (
              <iframe
                src={`${apiBaseUrl}/${docToPreview.file_path}`}
                title={docToPreview.file_name}
                className="w-full h-[65vh] rounded-lg border-0 bg-white"
              />
            ) : (
              <div className="text-center py-12 space-y-3">
                <div className="h-16 w-16 rounded-2xl bg-neutral-200 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 flex items-center justify-center mx-auto text-neutral-600 dark:text-neutral-400">
                  <FileText className="h-8 w-8" />
                </div>
                <div className="text-sm font-semibold text-neutral-900 dark:text-neutral-200">{docToPreview.file_name}</div>
                <p className="text-xs text-neutral-600 dark:text-neutral-400 max-w-xs mx-auto">
                  {_t("Interactive preview is not supported for this file format. You can download or view it directly in your browser.")}
                </p>
                <a
                  href={`${apiBaseUrl}/${docToPreview.file_path}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold bg-neutral-900 text-white hover:bg-neutral-800 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-white transition-colors"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> {_t("Open / Download File")}
                </a>
              </div>
            )}
          </div>

          <DialogFooter className="border-t border-neutral-200 dark:border-neutral-800 pt-2 flex justify-between sm:justify-between items-center">
            <span className="text-[11px] text-neutral-500 font-mono">
              {_t("Employee ID:")} {selectedEmployee?.emp_code || docToPreview.employee_id}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPreviewDocModal(false)}
              className="text-xs h-8 border-neutral-300 dark:border-neutral-800"
            >
              {_t("Close")}
            </Button>
          </DialogFooter>
        </Dialog>
      )}

      {/* EMPLOYEE TRANSFER DIALOG */}
      <Dialog open={showTransferModal} onClose={() => setShowTransferModal(false)} maxWidth="max-w-md">
        <DialogHeader>
          <DialogTitle>
            <ArrowRightLeft className="h-5 w-5 text-neutral-500 dark:text-neutral-400" />
            {_t("Transfer / Promote Employee")}
          </DialogTitle>
          <DialogDescription>
            {_t("Reassign department, designation, or reporting hierarchy.")}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleTransferSubmit} className="space-y-3 mt-1 text-xs sm:text-sm">
          <div>
            <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("Target Department *")}</label>
            <Select
              value={transferForm.to_department_id}
              onChange={e => setTransferForm({ ...transferForm, to_department_id: e.target.value, to_designation_id: '' })}
              required
            >
              <option value="">{_t("Select Department")}</option>
              {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("Target Designation *")}</label>
            <Select
              value={transferForm.to_designation_id}
              onChange={e => setTransferForm({ ...transferForm, to_designation_id: e.target.value })}
              required
            >
              <option value="">{_t("Select Designation")}</option>
              {transferFilteredDesignations.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("New Reporting Manager")}</label>
            <Select
              value={transferForm.to_manager_id}
              onChange={e => setTransferForm({ ...transferForm, to_manager_id: e.target.value })}
            >
              <option value="">{_t("Select Manager")}</option>
              {employees.filter(emp => !selectedEmployee || emp.id !== selectedEmployee.id).map(emp => (
                <option key={emp.id} value={emp.id}>{emp.first_name} {emp.last_name} ({emp.designation_name || 'Staff'})</option>
              ))}
            </Select>
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("Effective Transfer Date *")}</label>
            <Input
              type="date"
              value={transferForm.transfer_date}
              onChange={e => setTransferForm({ ...transferForm, transfer_date: e.target.value })}
              required
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("Reason / Promotion Notes")}</label>
            <textarea
              className="flex min-h-[60px] w-full rounded-lg border border-neutral-300 dark:border-neutral-700/80 bg-white dark:bg-neutral-900 px-3 py-2 text-xs text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 dark:placeholder:text-neutral-500 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-neutral-400 resize-y"
              placeholder={_t("e.g. Promoted to Senior Lead, relocation...")}
              value={transferForm.reason}
              onChange={e => setTransferForm({ ...transferForm, reason: e.target.value })}
            />
          </div>

          <DialogFooter className="pt-2 border-t border-neutral-200 dark:border-neutral-800">
            <Button type="button" variant="outline" size="sm" onClick={() => setShowTransferModal(false)}>
              {_t("Cancel")}
            </Button>
            <Button type="submit" size="sm" disabled={submittingTransfer} className="bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-neutral-100 dark:hover:bg-white dark:text-neutral-900 font-medium">
              {submittingTransfer ? _t("Processing...") : _t("Confirm Transfer")}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* INITIATE RESIGNATION DIALOG */}
      <Dialog open={showResignModal} onClose={() => setShowResignModal(false)} maxWidth="max-w-md">
        <DialogHeader>
          <DialogTitle>
            <UserMinus className="h-5 w-5 text-red-500 dark:text-red-400" />
            {_t("Initiate Employee Offboarding")}
          </DialogTitle>
          <DialogDescription>
            {_t("Begin the exit process, notice calculation, and department handovers.")}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleResignSubmit} className="space-y-3 mt-1 text-xs sm:text-sm">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("Resignation Date *")}</label>
              <Input
                type="date"
                value={resignForm.resignation_date}
                onChange={e => setResignForm({ ...resignForm, resignation_date: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("Notice (Days)")}</label>
              <Input
                type="number"
                value={resignForm.notice_period_days}
                onChange={e => setResignForm({ ...resignForm, notice_period_days: e.target.value })}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("Requested Last Working Day")}</label>
            <Input
              type="date"
              value={resignForm.requested_last_date}
              onChange={e => setResignForm({ ...resignForm, requested_last_date: e.target.value })}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">{_t("Reason for Separation")}</label>
            <textarea
              className="flex min-h-[60px] w-full rounded-lg border border-neutral-300 dark:border-neutral-700/80 bg-white dark:bg-neutral-900 px-3 py-2 text-xs text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 dark:placeholder:text-neutral-500 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-neutral-400 resize-y"
              placeholder={_t("e.g. Relocation, higher education, personal...")}
              value={resignForm.reason}
              onChange={e => setResignForm({ ...resignForm, reason: e.target.value })}
            />
          </div>

          <DialogFooter className="pt-2 border-t border-neutral-200 dark:border-neutral-800">
            <Button type="button" variant="outline" size="sm" onClick={() => setShowResignModal(false)}>
              {_t("Cancel")}
            </Button>
            <Button type="submit" size="sm" disabled={submittingResign} className="bg-red-600 hover:bg-red-500 text-white font-medium">
              {submittingResign ? _t("Submitting...") : _t("Submit Resignation")}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* MERGE DUPLICATE EMPLOYEES DIALOG */}
      <Dialog open={showMergeModal} onClose={() => setShowMergeModal(false)} maxWidth="max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            <GitMerge className="h-5 w-5 text-amber-500" />
            {_t("Map & Merge Duplicate Employees")}
          </DialogTitle>
          <DialogDescription>
            {_t("Consolidate duplicate employee or login records into one primary profile. All attendance, leaves, payroll, GPS logs, devices, and app permissions will move safely to the Primary employee.")}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleMergeSubmit} className="space-y-4 text-xs mt-1 max-h-[72vh] overflow-y-auto pr-1">
          {duplicateGroups.length > 0 && (
            <div className="p-3 rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/20 space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                {_t("Detected Possible Duplicates")} ({duplicateGroups.length})
              </div>
              <div className="flex flex-wrap gap-1.5">
                {duplicateGroups.map(g => (
                  <button
                    key={g.key}
                    type="button"
                    onClick={() => {
                      setMergeTargetId(String(g.items[0].id));
                      setMergeSourceId(String(g.items[1].id));
                    }}
                    className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-white dark:bg-neutral-900 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 hover:bg-amber-100/70 transition-colors cursor-pointer"
                  >
                    {g.label} ({g.items.map(i => i.emp_code).join(' vs ')})
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3 rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/50 dark:bg-emerald-950/20 space-y-2">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                {_t("Keep Primary Employee")}
              </label>
              <Select value={mergeTargetId} onChange={e => setMergeTargetId(e.target.value)}>
                <option value="">{_t("Select primary record...")}</option>
                {employees.map(emp => (
                  <option key={emp.id} value={emp.id}>
                    {emp.first_name} {emp.last_name} ({emp.emp_code}) {emp.email ? `· ${emp.email}` : ''}
                  </option>
                ))}
              </Select>
              {(() => {
                const tEmp = employees.find(x => String(x.id) === String(mergeTargetId));
                if (!tEmp) return null;
                return (
                  <div className="text-[11px] text-neutral-600 dark:text-neutral-300 space-y-0.5 pt-1">
                    <div><strong>{_t("Code:")}</strong> {tEmp.emp_code} · <strong>{_t("Status:")}</strong> {tEmp.status}</div>
                    <div><strong>{_t("Email:")}</strong> {tEmp.email || '—'}</div>
                    <div><strong>{_t("Login:")}</strong> {tEmp.user_id ? (tEmp.user_role || 'Active') : _t('HR Only')} · <strong>{_t("Office:")}</strong> {tEmp.office_name || '—'}</div>
                  </div>
                );
              })()}
            </div>

            <div className="p-3 rounded-xl border border-rose-200 dark:border-rose-800/60 bg-rose-50/50 dark:bg-rose-950/20 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-rose-700 dark:text-rose-300">
                  {_t("Duplicate to Merge & Remove")}
                </label>
                <button
                  type="button"
                  onClick={() => {
                    const prevTarget = mergeTargetId;
                    setMergeTargetId(mergeSourceId);
                    setMergeSourceId(prevTarget);
                  }}
                  className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  {_t("Swap")}
                </button>
              </div>
              <Select value={mergeSourceId} onChange={e => setMergeSourceId(e.target.value)}>
                <option value="">{_t("Select duplicate record...")}</option>
                {employees.map(emp => (
                  <option key={emp.id} value={emp.id}>
                    {emp.first_name} {emp.last_name} ({emp.emp_code}) {emp.email ? `· ${emp.email}` : ''}
                  </option>
                ))}
              </Select>
              {(() => {
                const sEmp = employees.find(x => String(x.id) === String(mergeSourceId));
                if (!sEmp) return null;
                return (
                  <div className="text-[11px] text-neutral-600 dark:text-neutral-300 space-y-0.5 pt-1">
                    <div><strong>{_t("Code:")}</strong> {sEmp.emp_code} · <strong>{_t("Status:")}</strong> {sEmp.status}</div>
                    <div><strong>{_t("Email:")}</strong> {sEmp.email || '—'}</div>
                    <div><strong>{_t("Login:")}</strong> {sEmp.user_id ? (sEmp.user_role || 'Active') : _t('HR Only')} · <strong>{_t("Office:")}</strong> {sEmp.office_name || '—'}</div>
                  </div>
                );
              })()}
            </div>
          </div>

          <DialogFooter className="pt-3 border-t border-neutral-200 dark:border-neutral-800">
            <Button type="button" variant="outline" size="sm" onClick={() => setShowMergeModal(false)}>
              {_t("Cancel")}
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={merging || !mergeTargetId || !mergeSourceId || mergeTargetId === mergeSourceId}
              className="bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-white dark:text-neutral-900 font-semibold gap-1.5"
            >
              <GitMerge className="h-3.5 w-3.5" />
              {merging ? _t("Merging...") : _t("Merge into Primary")}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* PRINTABLE RELIEVING CERTIFICATE DIALOG */}
      <Dialog open={showRelievingModal} onClose={() => setShowRelievingModal(false)} maxWidth="max-w-2xl">
        <DialogHeader>
          <div className="flex items-center justify-between w-full">
            <DialogTitle>
              <Printer className="h-5 w-5 text-neutral-400" />
              {_t("Relieving & Experience Certificate")}
            </DialogTitle>
            <Button
              size="sm"
              onClick={() => window.print()}
              className="h-8 text-xs bg-emerald-600 hover:bg-emerald-500 text-white font-medium gap-1.5 mr-6"
            >
              <Printer className="h-3.5 w-3.5" /> {_t("Print / Save PDF")}
            </Button>
          </div>
        </DialogHeader>

        {selectedEmployee && (
          <div className="max-h-[75vh] overflow-y-auto p-2">
            <div
              id="printable-relieving-letter"
              className="bg-white text-neutral-900 p-8 sm:p-10 rounded-lg shadow-lg font-sans text-xs sm:text-sm leading-relaxed"
            >
              {/* Header */}
              <div className="border-b-2 border-sky-600 pb-4 mb-5 flex justify-between items-start">
                <div>
                  <h1 className="text-xl font-black text-slate-900 tracking-tight">{_t("SAR SOFTWARE SOLUTIONS")}</h1>
                  <div className="text-[11px] text-slate-500 mt-0.5">{_t("Human Resources Operations & Records")}</div>
                </div>
                <div className="text-right text-[11px] text-slate-600">
                  <div><strong>{_t("Ref:")}</strong> {_t("SAR/REL/")}{new Date().getFullYear()}/{selectedEmployee.emp_code}</div>
                  <div><strong>{_t("Date:")}</strong> {new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}</div>
                </div>
              </div>

              <div className="text-center my-4 text-sm font-extrabold text-slate-900 tracking-wide uppercase underline">
                {_t("RELIEVING & EXPERIENCE CERTIFICATE")}
              </div>

              <div className="text-xs text-slate-800 mb-3 font-semibold">
                {_t("TO WHOMSOEVER IT MAY CONCERN")}
              </div>

              <p className="text-xs text-slate-700 text-justify mb-3">
                {_t("This is to certify that")} <strong>{selectedEmployee.first_name} {selectedEmployee.last_name}</strong> {_t("(Employee Code:")} <strong>{selectedEmployee.emp_code}</strong>) was employed with <strong>{_t("SAR Software Solutions")}</strong> {_t("from")} <strong>{selectedEmployee.date_of_joining ? new Date(selectedEmployee.date_of_joining).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }) : _t("Joining Date")}</strong> {_t("to")} <strong>{resignation?.approved_last_date ? new Date(resignation.approved_last_date).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }) : new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}</strong>.
              </p>

              <p className="text-xs text-slate-700 text-justify mb-3">
                {_t("At the time of leaving,")} {selectedEmployee.gender === 'Female' ? _t("her") : _t("his")} {_t("designation was")} <strong>{selectedEmployee.designation_name || 'Staff Member'}</strong> {_t("in the")} <strong>{selectedEmployee.department_name || 'Operations'}</strong> {_t("Department.")}
              </p>

              <p className="text-xs text-slate-700 text-justify mb-3">
                {_t("We confirm that")} {selectedEmployee.gender === 'Female' ? _t("she has") : _t("he has")} completed all exit formalities, surrendered company assets, and has been relieved of all official responsibilities and dues effective from the close of business hours on the aforementioned relieving date.
              </p>

              <p className="text-xs text-slate-700 text-justify mb-8">
                {_t("During")} {selectedEmployee.gender === 'Female' ? _t("her") : _t("his")} {_t("tenure with us,")} {selectedEmployee.gender === 'Female' ? _t("she was") : _t("he was")} {_t("found to be sincere, hardworking, and result-oriented. We appreciate")} {selectedEmployee.gender === 'Female' ? _t("her") : _t("his")} {_t("contributions and wish")} {selectedEmployee.gender === 'Female' ? _t("her") : _t("him")} {_t("success in future endeavors.")}
              </p>

              {/* Signatures */}
              <div className="flex justify-between pt-6 border-t border-slate-200">
                <div>
                  <div className="font-bold text-xs text-slate-900">{_t("For SAR Software Solutions")}</div>
                  <div className="mt-8 border-t border-dashed border-slate-400 w-40 pt-1 text-[11px] text-slate-500">
                    {_t("Authorized HR Signatory")}
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-bold text-xs text-slate-900">{_t("Company Seal")}</div>
                  <div className="mt-8 border-t border-dashed border-slate-400 w-40 pt-1 text-[11px] text-slate-500">
                    {_t("Corporate Seal / Verification")}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
};

export default Employees;
