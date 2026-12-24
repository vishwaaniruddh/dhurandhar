import { useState, useEffect, useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { apiBaseUrl, basePath } from '../../../utils/env.js';
import { useHRMS } from '../context/HRMSContext';
import { useAuth } from '../../../context/AuthContext';
import { useConfirm } from '../../../components/NotificationContext';
import {
  Plus, Play, Check, ChevronLeft, ChevronRight,
  Search, RefreshCw, DollarSign, Settings,
  CheckCircle2, AlertCircle, Wallet, ArrowUpRight,
  ArrowDownRight, Layers, FileSpreadsheet, Edit3,
  Printer, FileText, Eye, Building2, UserCheck, Calendar,
  ExternalLink, Sliders, Calculator, Percent, ShieldCheck,
  Tag, Trash2, HelpCircle, Sparkles, Copy, Users, CheckSquare, Square, Lock, Unlock, History, Download
} from 'lucide-react';
import { Card, CardContent } from '../../../components/ui/card';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Select } from '../../../components/ui/select';
import { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '../../../components/ui/dialog';
import { useI18n } from '../../../i18n/I18nContext';
import StatutoryCompliancePanel from '../components/StatutoryCompliancePanel';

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

const formatCurrency = (val) => {
  const num = parseFloat(val) || 0;
  return '₹' + num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

const formatDate = (dateStr) => {
  if (!dateStr || dateStr === '0000-00-00' || String(dateStr).startsWith('0000')) return '—';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

const numberToWordsINR = (num) => {
  const a = ['', 'One ', 'Two ', 'Three ', 'Four ', 'Five ', 'Six ', 'Seven ', 'Eight ', 'Nine ', 'Ten ', 'Eleven ', 'Twelve ', 'Thirteen ', 'Fourteen ', 'Fifteen ', 'Sixteen ', 'Seventeen ', 'Eighteen ', 'Nineteen '];
  const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const n = Math.floor(parseFloat(num) || 0);
  if (n === 0) return 'Zero Rupees Only';

  const inWords = (val) => {
    let str = '';
    if (val > 9999999) {
      str += inWords(Math.floor(val / 10000000)) + 'Crore ';
      val %= 10000000;
    }
    if (val > 99999) {
      str += inWords(Math.floor(val / 100000)) + 'Lakh ';
      val %= 100000;
    }
    if (val > 999) {
      str += inWords(Math.floor(val / 1000)) + 'Thousand ';
      val %= 1000;
    }
    if (val > 99) {
      str += inWords(Math.floor(val / 100)) + 'Hundred ';
      val %= 100;
    }
    if (val > 0) {
      if (val < 20) str += a[val];
      else str += b[Math.floor(val / 10)] + (val % 10 ? ' ' + a[val % 10] : ' ');
    }
    return str;
  };

  return inWords(n).trim() + ' Rupees Only';
};

const Payroll = () => {
  const { t: _t } = useI18n();
  const { toast, tenantId } = useHRMS();
  const { user } = useAuth();
  const confirm = useConfirm();
  const isHRMSAdmin = ['Admin', 'Manager', 'Superadmin'].includes(user?.role);

  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const subtabParam = searchParams.get('subtab');

  const [activeTab, setActiveTab] = useState(
    ['structures', 'statutory'].includes(tabParam) ? tabParam : 'payroll'
  );
  const [subStructureTab, setSubStructureTab] = useState(
    ['employees', 'templates', 'components'].includes(subtabParam) ? subtabParam : 'employees'
  );

  useEffect(() => {
    if (tabParam === 'structures') {
      setActiveTab('structures');
      if (subtabParam && ['employees', 'templates', 'components'].includes(subtabParam)) {
        setSubStructureTab(subtabParam);
      }
    } else if (tabParam === 'statutory') {
      setActiveTab('statutory');
    }
  }, [tabParam, subtabParam]);

  const [payrollData, setPayrollData] = useState([]);
  const [structures, setStructures] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [components, setComponents] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(true);

  // Filters & Month
  const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth() + 1);
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [filterStatus, setFilterStatus] = useState('All'); // 'All' | 'Processed' | 'Paid'
  const [searchTerm, setSearchTerm] = useState('');

  // Modals & Forms
  const [showStructureModal, setShowStructureModal] = useState(false);
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [showComponentModal, setShowComponentModal] = useState(false);
  const [showPayslipModal, setShowPayslipModal] = useState(false);
  const [selectedPayslip, setSelectedPayslip] = useState(null);
  const [showRunModal, setShowRunModal] = useState(false);
  const [strictAttendanceMode, setStrictAttendanceMode] = useState(false);

  // One-Click Clone / Assign Structure to Other Employees
  const [showCloneModal, setShowCloneModal] = useState(false);
  const [cloneSource, setCloneSource] = useState(null);
  const [cloneTargetIds, setCloneTargetIds] = useState([]);
  const [cloneSearch, setCloneSearch] = useState('');
  const [cloneOnlyUnassigned, setCloneOnlyUnassigned] = useState(false);
  const [cloningStructure, setCloningStructure] = useState(false);

  // Employee Structure Form
  const [structureForm, setStructureForm] = useState({
    employee_id: '',
    template_id: '',
    ctc_annual: '',
    ctc_monthly: '',
    breakdown: [],
    basic: '',
    hra: '',
    da: '',
    special_allowance: '',
    pf_deduction: '',
    esi_deduction: '',
    tax_deduction: '',
    other_deductions: '',
    net_salary: '',
    effective_date: new Date().toISOString().split('T')[0],
    revision_type: '',
    revision_reason: ''
  });

  const [lockStatus, setLockStatus] = useState(null);
  const [lockModalOpen, setLockModalOpen] = useState(false);
  const [lockReason, setLockReason] = useState('');
  const [togglingLock, setTogglingLock] = useState(false);

  const [revisionModal, setRevisionModal] = useState(null); // { employee_name, loading, rows }

  // Template Form
  const [templateForm, setTemplateForm] = useState({
    id: null,
    name: '',
    code: '',
    description: '',
    annual_ctc_default: 600000,
    items: []
  });

  // Component Form
  const [componentForm, setComponentForm] = useState({
    id: null,
    name: '',
    code: '',
    type: 'Earning',
    calculation_type: 'percentage_of_basic',
    default_value: 40,
    formula: '[BASIC] * 0.40',
    is_taxable: 1,
    is_statutory: 0,
    affects_gross: 1,
    display_order: 1
  });

  const [processing, setProcessing] = useState(false);
  const [submittingStructure, setSubmittingStructure] = useState(false);
  const [simulating, setSimulating] = useState(false);

  // Data Fetchers
  const fetchPayroll = useCallback(() => {
    setLoading(true);
    fetch(`${apiBaseUrl}/hrms/payroll?tenant_id=${tenantId}&month=${selectedMonth}&year=${selectedYear}`)
      .then(r => r.json())
      .then(data => {
        if (data.success) {
          setPayrollData(data.data || []);
          setLockStatus(data.lock_status || null);
        }
      })
      .catch(() => toast.error(_t("Failed to load payroll data.")))
      .finally(() => setLoading(false));
  }, [tenantId, selectedMonth, selectedYear, toast]);

  const fetchStructures = useCallback(() => {
    setLoading(true);
    fetch(`${apiBaseUrl}/hrms/payroll?action=structure&tenant_id=${tenantId}`)
      .then(r => r.json())
      .then(data => {
        if (data.success) setStructures(data.data || []);
      })
      .catch(() => toast.error(_t("Failed to load salary structures.")))
      .finally(() => setLoading(false));
  }, [tenantId, toast]);

  const fetchTemplates = useCallback(() => {
    fetch(`${apiBaseUrl}/hrms/salary-components?action=templates&tenant_id=${tenantId}`)
      .then(r => r.json())
      .then(data => {
        if (data.success) setTemplates(data.data || []);
      })
      .catch(() => {});
  }, [tenantId]);

  const fetchComponents = useCallback(() => {
    fetch(`${apiBaseUrl}/hrms/salary-components?tenant_id=${tenantId}`)
      .then(r => r.json())
      .then(data => {
        if (data.success) setComponents(data.data || []);
      })
      .catch(() => {});
  }, [tenantId]);

  useEffect(() => {
    fetch(`${apiBaseUrl}/hrms/employees?tenant_id=${tenantId}&status=Active`)
      .then(r => r.json())
      .then(data => { if (data.success) setEmployees(data.data || []); });
    fetchTemplates();
    fetchComponents();
  }, [tenantId, fetchTemplates, fetchComponents]);

  useEffect(() => {
    if (activeTab === 'payroll') {
      fetchPayroll();
    } else {
      fetchStructures();
      fetchTemplates();
      fetchComponents();
    }
  }, [activeTab, fetchPayroll, fetchStructures, fetchTemplates, fetchComponents]);

  // Run Payroll Action
  const executeRunPayroll = (strictFlag = false) => {
    setProcessing(true);
    fetch(`${apiBaseUrl}/hrms/payroll?action=run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        month: selectedMonth,
        year: selectedYear,
        tenant_id: tenantId,
        strict_attendance: Boolean(strictFlag),
      })
    })
      .then(r => r.json())
      .then(data => {
        if (data.success) {
          toast.success(data.message || 'Payroll generated successfully with attendance LOP & proration.');
          setShowRunModal(false);
          fetchPayroll();
        } else {
          toast.error(data.error || 'Failed to run payroll.');
        }
      })
      .catch(() => toast.error(_t("An unexpected error occurred.")))
      .finally(() => setProcessing(false));
  };

  const handleRunPayroll = () => {
    setShowRunModal(true);
  };

  const handleTogglePayrollLock = (e) => {
    e.preventDefault();
    const targetAction = lockStatus?.is_locked ? 'unlock' : 'lock';
    setTogglingLock(true);
    fetch(`${apiBaseUrl}/hrms/payroll?action=${targetAction}&tenant_id=${tenantId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        month: selectedMonth,
        year: selectedYear,
        reason: lockReason.trim(),
        tenant_id: tenantId,
      })
    })
      .then(r => r.json())
      .then(res => {
        if (res.success) {
          setLockStatus(res.lock_status || null);
          setLockModalOpen(false);
          setLockReason('');
          toast.success(res.message || (targetAction === 'lock' ? _t("Payroll period locked.") : _t("Payroll period unlocked.")));
        } else {
          toast.error(res.error || _t("Could not update payroll lock."));
        }
      })
      .catch(() => toast.error(_t("Network error updating payroll lock.")))
      .finally(() => setTogglingLock(false));
  };

  const openRevisionHistory = (empId, empName) => {
    setRevisionModal({ employee_name: empName, loading: true, rows: [] });
    const q = empId ? `&employee_id=${empId}` : '&ess=1';
    fetch(`${apiBaseUrl}/hrms/payroll?action=revisions&tenant_id=${tenantId}${q}`)
      .then(r => r.json())
      .then(res => {
        setRevisionModal({
          employee_name: empName,
          loading: false,
          rows: res.success ? (res.data || []) : []
        });
      })
      .catch(() => {
        setRevisionModal({ employee_name: empName, loading: false, rows: [] });
      });
  };

  const triggerCsvDownload = (filename, headers, rows) => {
    const escapeCell = (v) => {
      const s = String(v ?? '').replace(/"/g, '""');
      return /[",\n\r]/.test(s) ? `"${s}"` : s;
    };
    const csv = [headers.map(escapeCell).join(','), ...rows.map(r => r.map(escapeCell).join(','))].join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleExportPayrollRegister = () => {
    if (!payrollData.length) return toast.error(_t('No payroll records for this period.'));
    const headers = [
      'Emp Code', 'Employee Name', 'Department', 'Bank Name', 'Account No', 'IFSC Code', 'PAN',
      'Total Days', 'Paid Days', 'Present', 'Paid Leave', 'Holidays', 'LOP Days',
      'Base Gross', 'Overtime Pay', 'Reimbursements', 'EPF (EE)', 'ESIC (EE)', 'PT', 'TDS',
      'LOP Deduction', 'Loan EMI', 'Total Deductions', 'Net Payable', 'Status', 'Paid On'
    ];
    const rows = payrollData.map(r => [
      r.emp_code || '', r.employee_name || '', r.department_name || '',
      r.bank_name || '', r.account_number || '', r.ifsc_code || '', r.pan_number || '',
      r.total_days || 0, r.paid_days || 0, r.present_days || 0, r.paid_leave_days || 0, r.holiday_days || 0, r.lop_days || 0,
      r.base_gross_salary ?? r.gross_salary ?? 0, r.overtime_pay || 0, r.reimbursement_pay || 0,
      r.pf_employee || 0, r.esi_employee || 0, r.pt_tax || 0, r.tds_tax || 0,
      r.lop_deduction || 0, r.loan_deduction || 0, r.total_deductions || 0, r.net_salary || 0,
      r.status || '', r.paid_on || ''
    ]);
    triggerCsvDownload(`Payroll_Register_${selectedYear}_${String(selectedMonth).padStart(2, '0')}.csv`, headers, rows);
    toast.success(_t('Payroll Register exported.'));
  };

  const handleExportNeftAdvice = () => {
    const payable = payrollData.filter(r => parseFloat(r.net_salary) > 0);
    if (!payable.length) return toast.error(_t('No payable salary records to export.'));
    const headers = [
      'Payment Mode', 'Beneficiary Name', 'Account Number', 'IFSC Code', 'Bank Name',
      'Amount', 'Currency', 'Emp Code', 'Email', 'Narration', 'Bank Details Status'
    ];
    let missingBank = 0;
    const periodLabel = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;
    const rows = payable.map(r => {
      const ok = Boolean((r.account_number || '').trim() && (r.ifsc_code || '').trim());
      if (!ok) missingBank++;
      return [
        'NEFT',
        r.employee_name || '',
        r.account_number || '',
        r.ifsc_code || '',
        r.bank_name || '',
        Number(parseFloat(r.net_salary || 0).toFixed(2)),
        'INR',
        r.emp_code || '',
        r.email || '',
        `SALARY ${periodLabel} ${r.emp_code || ''}`.trim(),
        ok ? 'READY' : 'MISSING ACCOUNT/IFSC',
      ];
    });
    triggerCsvDownload(`NEFT_Bank_Advice_${selectedYear}_${String(selectedMonth).padStart(2, '0')}.csv`, headers, rows);
    if (missingBank > 0) {
      toast.error(`${missingBank} employee(s) are missing Bank Account or IFSC in the exported file.`);
    } else {
      toast.success(_t('NEFT Bank Advice exported.'));
    }
  };

  const handleMarkPaid = (id) => {
    fetch(`${apiBaseUrl}/hrms/payroll`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id,
        status: 'Paid',
        paid_on: new Date().toISOString().split('T')[0],
        tenant_id: tenantId
      })
    })
      .then(r => r.json())
      .then(data => {
        if (data.success) {
          toast.success(_t("Salary marked as Paid."));
          fetchPayroll();
        } else {
          toast.error(data.error || 'Failed to update status.');
        }
      })
      .catch(() => toast.error(_t("An error occurred.")));
  };

  // Simulate formula live calculation
  const runSimulation = useCallback((annualVal, monthlyVal, tplId, overrides = {}) => {
    setSimulating(true);
    fetch(`${apiBaseUrl}/hrms/salary-components?action=simulate&tenant_id=${tenantId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ctc_annual: parseFloat(annualVal) || 0,
        ctc_monthly: parseFloat(monthlyVal) || 0,
        template_id: tplId || null,
        overrides
      })
    })
      .then(r => r.json())
      .then(res => {
        if (res.success && res.data) {
          const d = res.data;
          setStructureForm(prev => {
            const basic = d.earnings.find(e => e.code === 'BASIC')?.amount || 0;
            const hra = d.earnings.find(e => e.code === 'HRA')?.amount || 0;
            const da = d.earnings.find(e => e.code === 'DA')?.amount || 0;
            const special = d.earnings.find(e => e.code === 'SPECIAL')?.amount || 0;
            const pf = d.deductions.find(e => e.code === 'PF')?.amount || 0;
            const esi = d.deductions.find(e => e.code === 'ESI')?.amount || 0;
            const tds = d.deductions.find(e => e.code === 'TDS')?.amount || 0;
            const other = d.deductions.filter(e => !['PF', 'ESI', 'TDS'].includes(e.code)).reduce((acc, c) => acc + c.amount, 0);

            return {
              ...prev,
              ctc_annual: d.ctc_annual,
              ctc_monthly: d.ctc_monthly,
              breakdown: d.breakdown_all,
              basic,
              hra,
              da,
              special_allowance: special,
              pf_deduction: pf,
              esi_deduction: esi,
              tax_deduction: tds,
              other_deductions: other,
              net_salary: d.net_salary
            };
          });
        }
      })
      .catch(() => {})
      .finally(() => setSimulating(false));
  }, [tenantId]);

  // Handle Structure Modal
  const openAddStructure = () => {
    const defaultTpl = templates[0];
    const defaultAnnual = defaultTpl?.annual_ctc_default || 600000;
    setStructureForm({
      employee_id: '',
      template_id: defaultTpl ? String(defaultTpl.id) : '',
      ctc_annual: defaultAnnual,
      ctc_monthly: Math.round(defaultAnnual / 12),
      breakdown: [],
      basic: '',
      hra: '',
      da: '',
      special_allowance: '',
      pf_deduction: '',
      esi_deduction: '',
      tax_deduction: '',
      other_deductions: '',
      net_salary: '',
      effective_date: new Date().toISOString().split('T')[0],
      revision_type: 'Initial Setup',
      revision_reason: ''
    });
    setShowStructureModal(true);
    runSimulation(defaultAnnual, Math.round(defaultAnnual / 12), defaultTpl?.id);
  };

  // Sync breakdown array into summary columns
  const syncBreakdownToForm = (prev, nextBreakdown) => {
    let basic = 0, hra = 0, da = 0, special = 0;
    let pf = 0, esi = 0, tds = 0, other = 0;
    let gross = 0, ded = 0;

    nextBreakdown.forEach(item => {
      const amt = parseFloat(item.amount) || 0;
      const code = (item.code || '').toUpperCase();
      if (item.type === 'Deduction') {
        ded += amt;
        if (code === 'PF' || code === 'EPF') pf += amt;
        else if (code === 'ESI') esi += amt;
        else if (code === 'TDS' || code === 'TAX') tds += amt;
        else other += amt;
      } else {
        gross += amt;
        if (code === 'BASIC') basic += amt;
        else if (code === 'HRA') hra += amt;
        else if (code === 'DA') da += amt;
        else special += amt;
      }
    });

    return {
      ...prev,
      breakdown: nextBreakdown,
      basic: Math.round(basic * 100) / 100,
      hra: Math.round(hra * 100) / 100,
      da: Math.round(da * 100) / 100,
      special_allowance: Math.round(special * 100) / 100,
      pf_deduction: Math.round(pf * 100) / 100,
      esi_deduction: Math.round(esi * 100) / 100,
      tax_deduction: Math.round(tds * 100) / 100,
      other_deductions: Math.round(other * 100) / 100,
      net_salary: Math.max(0, Math.round((gross - ded) * 100) / 100)
    };
  };

  const handleBreakdownAmountChange = (idx, val) => {
    setStructureForm(prev => {
      const next = prev.breakdown.map((b, i) => i === idx ? { ...b, amount: val === '' ? '' : parseFloat(val) || 0 } : b);
      return syncBreakdownToForm(prev, next);
    });
  };

  const handleBreakdownNameChange = (idx, name) => {
    setStructureForm(prev => {
      const next = prev.breakdown.map((b, i) => i === idx ? { ...b, name } : b);
      return { ...prev, breakdown: next };
    });
  };

  const handleAddBreakdownHead = (type, componentId = '') => {
    setStructureForm(prev => {
      let newItem;
      if (componentId) {
        const comp = components.find(c => String(c.id) === String(componentId));
        if (!comp) return prev;
        newItem = {
          component_id: comp.id,
          code: comp.code,
          name: comp.name,
          type: comp.type,
          amount: comp.calculation_type === 'fixed' ? (parseFloat(comp.default_value) || 0) : 0
        };
      } else {
        const idx = prev.breakdown.length + 1;
        newItem = {
          component_id: null,
          code: `${type === 'Deduction' ? 'DED' : 'EARN'}_${idx}`,
          name: type === 'Deduction' ? 'Custom Deduction' : 'Custom Allowance',
          type,
          amount: 0,
          isCustom: true
        };
      }
      return syncBreakdownToForm(prev, [...prev.breakdown, newItem]);
    });
  };

  const handleRemoveBreakdownHead = (idx) => {
    setStructureForm(prev => {
      const next = prev.breakdown.filter((_, i) => i !== idx);
      return syncBreakdownToForm(prev, next);
    });
  };

  const openEditStructure = (s) => {
    let breakdown = [];
    if (s.breakdown_json) {
      try {
        breakdown = JSON.parse(s.breakdown_json);
      } catch (_) {}
    }

    if (!Array.isArray(breakdown) || breakdown.length === 0) {
      const legacy = [];
      if (parseFloat(s.basic) > 0) legacy.push({ component_id: null, code: 'BASIC', name: 'Basic Salary', type: 'Earning', amount: parseFloat(s.basic) });
      if (parseFloat(s.hra) > 0) legacy.push({ component_id: null, code: 'HRA', name: 'House Rent Allowance (HRA)', type: 'Earning', amount: parseFloat(s.hra) });
      if (parseFloat(s.da) > 0) legacy.push({ component_id: null, code: 'DA', name: 'Dearness Allowance (DA)', type: 'Earning', amount: parseFloat(s.da) });
      if (parseFloat(s.special_allowance) > 0) legacy.push({ component_id: null, code: 'SPECIAL', name: 'Special Allowance', type: 'Earning', amount: parseFloat(s.special_allowance) });
      if (parseFloat(s.pf_deduction) > 0) legacy.push({ component_id: null, code: 'PF', name: 'Provident Fund (PF)', type: 'Deduction', amount: parseFloat(s.pf_deduction) });
      if (parseFloat(s.esi_deduction) > 0) legacy.push({ component_id: null, code: 'ESI', name: 'ESI Contribution', type: 'Deduction', amount: parseFloat(s.esi_deduction) });
      if (parseFloat(s.tax_deduction) > 0) legacy.push({ component_id: null, code: 'TDS', name: 'Income Tax (TDS)', type: 'Deduction', amount: parseFloat(s.tax_deduction) });
      if (parseFloat(s.other_deductions) > 0) legacy.push({ component_id: null, code: 'OTHER', name: 'Other Deductions', type: 'Deduction', amount: parseFloat(s.other_deductions) });
      breakdown = legacy;
    }

    const ctcA = parseFloat(s.ctc_annual) || (parseFloat(s.net_salary || 0) * 12);
    const ctcM = parseFloat(s.ctc_monthly) || Math.round(ctcA / 12);

    setStructureForm({
      employee_id: s.employee_id,
      template_id: s.template_id ? String(s.template_id) : '',
      ctc_annual: ctcA,
      ctc_monthly: ctcM,
      breakdown: breakdown.length > 0 ? breakdown : [],
      basic: s.basic || '',
      hra: s.hra || '',
      da: s.da || '',
      special_allowance: s.special_allowance || '',
      pf_deduction: s.pf_deduction || '',
      esi_deduction: s.esi_deduction || '',
      tax_deduction: s.tax_deduction || '',
      other_deductions: s.other_deductions || '',
      net_salary: s.net_salary || '',
      effective_date: new Date().toISOString().split('T')[0],
      revision_type: 'Appraisal',
      revision_reason: ''
    });
    setShowStructureModal(true);

    if (breakdown.length === 0) {
      runSimulation(ctcA, ctcM, s.template_id);
    }
  };

  // One-Click Clone / Assign Structure Handlers
  const openCloneModal = (s) => {
    setCloneSource(s);
    setCloneTargetIds([]);
    setCloneSearch('');
    setCloneOnlyUnassigned(false);
    setShowCloneModal(true);
  };

  const handleCloneSubmit = (e) => {
    e.preventDefault();
    if (!cloneSource || cloneTargetIds.length === 0) {
      toast.error(_t("Please select at least one target employee."));
      return;
    }
    setCloningStructure(true);
    fetch(`${apiBaseUrl}/hrms/payroll?action=clone_structure&tenant_id=${tenantId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source_employee_id: cloneSource.employee_id,
        target_employee_ids: cloneTargetIds,
        tenant_id: tenantId
      })
    })
      .then(r => r.json())
      .then(data => {
        if (data.success) {
          toast.success(data.message || `Assigned structure to ${cloneTargetIds.length} employee(s).`);
          setShowCloneModal(false);
          fetchStructures();
        } else {
          toast.error(data.error || 'Failed to assign structure.');
        }
      })
      .catch(() => toast.error(_t("Network error assigning structure.")))
      .finally(() => setCloningStructure(false));
  };

  const handleStructureSubmit = (e) => {
    e.preventDefault();
    if (!structureForm.employee_id) {
      toast.error(_t("Please select an employee."));
      return;
    }
    setSubmittingStructure(true);

    fetch(`${apiBaseUrl}/hrms/payroll?action=structure`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...structureForm,
        tenant_id: tenantId
      })
    })
      .then(r => r.json())
      .then(data => {
        if (data.success) {
          toast.success(data.message || 'Salary structure saved.');
          setShowStructureModal(false);
          fetchStructures();
        } else {
          toast.error(data.error || 'Failed to save salary structure.');
        }
      })
      .catch(() => toast.error(_t("An error occurred.")))
      .finally(() => setSubmittingStructure(false));
  };

  // Template Form Submit
  const handleTemplateSubmit = (e) => {
    e.preventDefault();
    const isEdit = !!templateForm.id;
    const url = `${apiBaseUrl}/hrms/salary-components?action=template&tenant_id=${tenantId}`;

    fetch(url, {
      method: isEdit ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...templateForm, tenant_id: tenantId })
    })
      .then(r => r.json())
      .then(data => {
        if (data.success) {
          toast.success(data.message || 'Template saved successfully.');
          setShowTemplateModal(false);
          fetchTemplates();
        } else {
          toast.error(data.error || 'Failed to save template.');
        }
      })
      .catch(() => toast.error(_t("An error occurred.")));
  };

  // Component Form Submit
  const handleComponentSubmit = (e) => {
    e.preventDefault();
    const isEdit = !!componentForm.id;
    const url = `${apiBaseUrl}/hrms/salary-components?tenant_id=${tenantId}`;

    fetch(url, {
      method: isEdit ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...componentForm, tenant_id: tenantId })
    })
      .then(r => r.json())
      .then(data => {
        if (data.success) {
          toast.success(data.message || 'Salary head saved successfully.');
          setShowComponentModal(false);
          fetchComponents();
        } else {
          toast.error(data.error || 'Failed to save component.');
        }
      })
      .catch(() => toast.error(_t("An error occurred.")));
  };

  // Payslip Open Action
  const openPayslip = (pr) => {
    fetch(`${apiBaseUrl}/hrms/payroll?id=${pr.id}&tenant_id=${tenantId}`)
      .then(r => r.json())
      .then(res => {
        if (res.success && res.data) {
          setSelectedPayslip(res.data);
          setShowPayslipModal(true);
        } else {
          setSelectedPayslip(pr);
          setShowPayslipModal(true);
        }
      })
      .catch(() => {
        setSelectedPayslip(pr);
        setShowPayslipModal(true);
      });
  };

  const openDedicatedPayslip = (payslip) => {
    try {
      localStorage.setItem('hrms_active_payslip', JSON.stringify(payslip));
    } catch (_) {}
    window.open(`${basePath}/print/payslip?id=${payslip.id}&month=${payslip.month}&year=${payslip.year}&tenant_id=${tenantId}`, '_blank');
  };

  const prevMonth = () => {
    if (selectedMonth === 1) {
      setSelectedMonth(12);
      setSelectedYear(selectedYear - 1);
    } else {
      setSelectedMonth(selectedMonth - 1);
    }
  };

  const nextMonth = () => {
    if (selectedMonth === 12) {
      setSelectedMonth(1);
      setSelectedYear(selectedYear + 1);
    } else {
      setSelectedMonth(selectedMonth + 1);
    }
  };

  const monthName = new Date(selectedYear, selectedMonth - 1).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric'
  });

  // KPI Calculations
  const filteredPayroll = useMemo(() => {
    return payrollData.filter(pr => {
      const matchesSearch = !searchTerm ||
        (pr.employee_name && pr.employee_name.toLowerCase().includes(searchTerm.toLowerCase())) ||
        (pr.emp_code && pr.emp_code.toLowerCase().includes(searchTerm.toLowerCase())) ||
        (pr.department_name && pr.department_name.toLowerCase().includes(searchTerm.toLowerCase()));
      const matchesStatus = filterStatus === 'All' || pr.status === filterStatus;
      return matchesSearch && matchesStatus;
    });
  }, [payrollData, searchTerm, filterStatus]);

  const totalGross = useMemo(() => filteredPayroll.reduce((acc, curr) => acc + parseFloat(curr.gross_salary || 0), 0), [filteredPayroll]);
  const totalOvertime = useMemo(() => filteredPayroll.reduce((acc, curr) => acc + parseFloat(curr.overtime_pay || 0), 0), [filteredPayroll]);
  const totalDeductions = useMemo(() => filteredPayroll.reduce((acc, curr) => acc + parseFloat(curr.total_deductions || 0), 0), [filteredPayroll]);
  const totalLopDeductions = useMemo(() => filteredPayroll.reduce((acc, curr) => acc + parseFloat(curr.lop_deduction || 0), 0), [filteredPayroll]);
  const totalNet = useMemo(() => filteredPayroll.reduce((acc, curr) => acc + parseFloat(curr.net_salary || 0), 0), [filteredPayroll]);
  const paidCount = useMemo(() => filteredPayroll.filter(pr => pr.status === 'Paid').length, [filteredPayroll]);

  // Breakdown helper for payslip modal
  const payslipBreakdown = useMemo(() => {
    if (!selectedPayslip) return null;

    if (Array.isArray(selectedPayslip.items) && selectedPayslip.items.length > 0) {
      const earnings = selectedPayslip.items.filter(
        i => i.type === 'Earning' && (i.component_code || i.code) !== 'OVERTIME'
      );
      const deductions = selectedPayslip.items.filter(i => i.type === 'Deduction');
      const baseGross = earnings.reduce((acc, c) => acc + parseFloat(c.amount || 0), 0);
      const totalDed = deductions.reduce((acc, c) => acc + parseFloat(c.amount || 0), 0);
      const overtimePay = parseFloat(selectedPayslip.overtime_pay || 0);
      const overtimeHours = parseFloat(selectedPayslip.overtime_hours || 0);

      return {
        hasCustomItems: true,
        earnings,
        deductions,
        overtimePay,
        overtimeHours,
        gross: (baseGross > 0 ? baseGross : parseFloat(selectedPayslip.gross_salary || 0)) + overtimePay,
        totalDed: totalDed > 0 ? totalDed : parseFloat(selectedPayslip.total_deductions || 0),
        net: parseFloat(selectedPayslip.net_salary || 0)
      };
    }

    // Fallback standard breakdown
    const gross = parseFloat(selectedPayslip.gross_salary || 0);
    const totalDed = parseFloat(selectedPayslip.total_deductions || 0);
    const overtimePay = parseFloat(selectedPayslip.overtime_pay || 0);
    const overtimeHours = parseFloat(selectedPayslip.overtime_hours || 0);

    const basic = selectedPayslip.basic !== undefined && selectedPayslip.basic !== null && selectedPayslip.basic !== ''
      ? parseFloat(selectedPayslip.basic) : Math.round(gross * 0.5);
    const hra = selectedPayslip.hra !== undefined && selectedPayslip.hra !== null && selectedPayslip.hra !== ''
      ? parseFloat(selectedPayslip.hra) : Math.round(gross * 0.3);
    const da = selectedPayslip.da !== undefined && selectedPayslip.da !== null && selectedPayslip.da !== ''
      ? parseFloat(selectedPayslip.da) : 0;
    const special = selectedPayslip.special_allowance !== undefined && selectedPayslip.special_allowance !== null && selectedPayslip.special_allowance !== ''
      ? parseFloat(selectedPayslip.special_allowance) : Math.max(0, gross - (basic + hra + da));

    const pf = selectedPayslip.pf_deduction !== undefined && selectedPayslip.pf_deduction !== null && selectedPayslip.pf_deduction !== ''
      ? parseFloat(selectedPayslip.pf_deduction) : Math.round(totalDed * 0.6);
    const esi = selectedPayslip.esi_deduction !== undefined && selectedPayslip.esi_deduction !== null && selectedPayslip.esi_deduction !== ''
      ? parseFloat(selectedPayslip.esi_deduction) : 0;
    const tax = selectedPayslip.tax_deduction !== undefined && selectedPayslip.tax_deduction !== null && selectedPayslip.tax_deduction !== ''
      ? parseFloat(selectedPayslip.tax_deduction) : Math.round(totalDed * 0.4);
    const other = selectedPayslip.other_deductions !== undefined && selectedPayslip.other_deductions !== null && selectedPayslip.other_deductions !== ''
      ? parseFloat(selectedPayslip.other_deductions) : Math.max(0, totalDed - (pf + esi + tax));

    return {
      hasCustomItems: false,
      basic, hra, da, special, pf, esi, tax, other,
      overtimePay, overtimeHours, gross, totalDed,
      net: parseFloat(selectedPayslip.net_salary || 0)
    };
  }, [selectedPayslip]);

  return (
    <div className="space-y-6 pb-12">
      {/* Header & Command Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
              {_t("Payroll & Compensation Engine")}
            </h1>
            <Badge variant="outline" className="font-mono text-xs text-neutral-600 dark:text-neutral-300">
              {activeTab === 'payroll' ? `${payrollData.length} records` : `${structures.length} structures`}
            </Badge>
          </div>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
            {_t("Custom salary structures, formula engine, overtime payouts, and monthly payroll statements.")}
          </p>
        </div>

        {/* Right Actions */}
        <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
          <Button
            variant="outline"
            size="sm"
            onClick={activeTab === 'payroll' ? fetchPayroll : fetchStructures}
            className="gap-1.5 border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-300 text-xs h-9"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> {_t("Refresh")}
          </Button>

          {activeTab === 'payroll' ? (
            isHRMSAdmin ? (
              <div className="flex items-center gap-2 flex-wrap">
                {payrollData.length > 0 && (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleExportPayrollRegister}
                      className="gap-1.5 text-xs h-9"
                      title={_t("Export Payroll Register CSV")}
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
                      {_t("Register")}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleExportNeftAdvice}
                      className="gap-1.5 text-xs h-9"
                      title={_t("Export NEFT Bank Payout Advice CSV")}
                    >
                      <Download className="h-3.5 w-3.5 text-blue-600" />
                      {_t("NEFT Advice")}
                    </Button>
                  </>
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => { setLockReason(''); setLockModalOpen(true); }}
                  className={`gap-1.5 text-xs h-9 ${
                    lockStatus?.is_locked
                      ? 'border-amber-300 text-amber-700 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-300'
                      : ''
                  }`}
                >
                  {lockStatus?.is_locked ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                  {lockStatus?.is_locked ? _t("Unlock Period") : _t("Lock Period")}
                </Button>
                <Button
                  onClick={handleRunPayroll}
                  disabled={processing || Boolean(lockStatus?.is_locked)}
                  title={lockStatus?.is_locked ? _t("Unlock this payroll period before running payroll") : undefined}
                  className="gap-1.5 bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-neutral-100 dark:hover:bg-white dark:text-neutral-900 text-xs h-9 font-medium shadow-xs disabled:opacity-50"
                >
                  <Play className={`h-3.5 w-3.5 fill-current ${processing ? 'animate-spin' : ''}`} />
                  {lockStatus?.is_locked ? _t("Period Locked") : processing ? 'Processing...' : 'Run Payroll'}
                </Button>
              </div>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => openRevisionHistory(null, user?.first_name ? `${user.first_name} ${user.last_name || ''}`.trim() : _t("My Compensation"))}
                className="gap-1.5 text-xs h-9"
              >
                <History className="h-3.5 w-3.5 text-blue-600" /> {_t("Salary History")}
              </Button>
            )
          ) : (
            isHRMSAdmin && (
              <div className="flex items-center gap-2">
                {subStructureTab === 'templates' && (
                  <Button
                    onClick={() => {
                      setTemplateForm({
                        id: null,
                        name: '',
                        code: '',
                        description: '',
                        annual_ctc_default: 600000,
                        items: components.map(c => ({
                          component_id: c.id,
                          calculation_type: c.calculation_type,
                          value: c.default_value,
                          formula: c.formula
                        }))
                      });
                      setShowTemplateModal(true);
                    }}
                    className="gap-1.5 bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 text-xs h-9 font-medium"
                  >
                    <Plus className="h-3.5 w-3.5" /> {_t("New Template")}
                  </Button>
                )}
                {subStructureTab === 'components' && (
                  <Button
                    onClick={() => {
                      setComponentForm({
                        id: null,
                        name: '',
                        code: '',
                        type: 'Earning',
                        calculation_type: 'percentage_of_basic',
                        default_value: 40,
                        formula: '[BASIC] * 0.40',
                        is_taxable: 1,
                        is_statutory: 0,
                        affects_gross: 1,
                        display_order: components.length + 1
                      });
                      setShowComponentModal(true);
                    }}
                    className="gap-1.5 bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 text-xs h-9 font-medium"
                  >
                    <Plus className="h-3.5 w-3.5" /> {_t("Add Salary Head")}
                  </Button>
                )}
                {subStructureTab === 'employees' && (
                  <Button
                    onClick={openAddStructure}
                    className="gap-1.5 bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-neutral-100 dark:hover:bg-white dark:text-neutral-900 text-xs h-9 font-medium shadow-xs"
                  >
                    <Plus className="h-3.5 w-3.5" /> {_t("Configure Structure")}
                  </Button>
                )}
              </div>
            )
          )}
        </div>
      </div>

      {/* Main Tab Switcher */}
      <div className="flex items-center justify-between border-b border-neutral-200 dark:border-neutral-800 pb-3">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setActiveTab('payroll')}
            className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              activeTab === 'payroll'
                ? 'bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 shadow-2xs'
                : 'text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800'
            }`}
          >
            <Wallet className="h-3.5 w-3.5" />
            {_t("Monthly Payroll")}
          </button>
          <button
            onClick={() => setActiveTab('structures')}
            className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              activeTab === 'structures'
                ? 'bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 shadow-2xs'
                : 'text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800'
            }`}
          >
            <Sliders className="h-3.5 w-3.5" />
            {_t("Custom Structures & Formula Engine")}
          </button>
          <button
            onClick={() => setActiveTab('statutory')}
            className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              activeTab === 'statutory'
                ? 'bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 shadow-2xs'
                : 'text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
            {_t("Statutory & Tax (PF / ESIC / PT / TDS)")}
          </button>
        </div>

        {/* Month Selector for Payroll & Statutory tabs */}
        {(activeTab === 'payroll' || activeTab === 'statutory') && (
          <div className="flex items-center gap-1.5 bg-neutral-100 dark:bg-neutral-800 p-1 rounded-lg border border-neutral-200/80 dark:border-neutral-700">
            <Button variant="ghost" size="icon" onClick={prevMonth} className="h-7 w-7 text-neutral-600 dark:text-neutral-300">
              <ChevronLeft className="h-3.5 w-3.5" />
            </Button>
            <span className="text-xs font-bold px-2 text-neutral-800 dark:text-neutral-200 select-none min-w-[110px] text-center font-mono">
              {monthName}
            </span>
            <Button variant="ghost" size="icon" onClick={nextMonth} className="h-7 w-7 text-neutral-600 dark:text-neutral-300">
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        )}
      </div>

      {/* Payroll Period Lock Banner */}
      {activeTab === 'payroll' && lockStatus?.is_locked && (
        <div className="px-4 py-3 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/30 flex items-center justify-between gap-3 flex-wrap text-xs text-amber-900 dark:text-amber-200">
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-amber-600 shrink-0" />
            <span>
              <strong>{_t("Payroll Period Locked")}</strong> ({monthName})
              {lockStatus.locked_by_name ? ` • ${_t("Locked by")} ${lockStatus.locked_by_name}` : ''}
              {lockStatus.lock_reason ? ` — "${lockStatus.lock_reason}"` : ''}
            </span>
          </div>
          {isHRMSAdmin && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => { setLockReason(''); setLockModalOpen(true); }}
              className="h-7 text-[11px] border-amber-400"
            >
              <Unlock className="h-3 w-3 mr-1" /> {_t("Unlock")}
            </Button>
          )}
        </div>
      )}

      {/* KPI Stats Strip for Monthly Payroll */}
      {activeTab === 'payroll' && isHRMSAdmin && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-2xs">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-neutral-500 dark:text-neutral-400">{_t("Total Gross")}</span>
                <div className="h-8 w-8 rounded-lg bg-sky-50 dark:bg-sky-950/60 flex items-center justify-center text-sky-600 dark:text-sky-400 border border-sky-100 dark:border-sky-900/50">
                  <ArrowUpRight className="h-4 w-4" />
                </div>
              </div>
              <div className="text-xl font-bold text-neutral-900 dark:text-neutral-100 font-mono mt-2">
                {formatCurrency(totalGross)}
              </div>
              <div className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-1">{_t("Earnings & Fixed Allowances")}</div>
            </CardContent>
          </Card>

          <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-2xs">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-neutral-500 dark:text-neutral-400">{_t("Overtime Payout")}</span>
                <div className="h-8 w-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 flex items-center justify-center text-emerald-600 dark:text-emerald-400 border border-emerald-100 dark:border-emerald-900/50">
                  <ArrowUpRight className="h-4 w-4" />
                </div>
              </div>
              <div className="text-xl font-bold text-emerald-600 dark:text-emerald-400 font-mono mt-2">
                {formatCurrency(totalOvertime)}
              </div>
              <div className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-1">{_t("Approved Extra Shift Wages")}</div>
            </CardContent>
          </Card>

          <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-2xs">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-neutral-500 dark:text-neutral-400">{_t("Total Deductions")}</span>
                <div className="h-8 w-8 rounded-lg bg-rose-50 dark:bg-rose-950/60 flex items-center justify-center text-rose-600 dark:text-rose-400 border border-rose-100 dark:border-rose-900/50">
                  <ArrowDownRight className="h-4 w-4" />
                </div>
              </div>
              <div className="text-xl font-bold text-rose-600 dark:text-rose-400 font-mono mt-2">
                {formatCurrency(totalDeductions)}
              </div>
              <div className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-1">
                {totalLopDeductions > 0
                  ? `${_t("Includes")} ${formatCurrency(totalLopDeductions)} ${_t("LOP/Proration")}`
                  : _t("PF + ESI + PT + LOP + Tax")}
              </div>
            </CardContent>
          </Card>

          <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-2xs">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-neutral-500 dark:text-neutral-400">{_t("Net Take-Home Pay")}</span>
                <div className="h-8 w-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 flex items-center justify-center text-emerald-600 dark:text-emerald-400 border border-emerald-100 dark:border-emerald-900/50">
                  <Wallet className="h-4 w-4" />
                </div>
              </div>
              <div className="text-xl font-bold text-emerald-600 dark:text-emerald-400 font-mono mt-2">
                {formatCurrency(totalNet)}
              </div>
              <div className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-1">
                {paidCount} / {filteredPayroll.length} {_t("Disbursed")}
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* MONTHLY PAYROLL VIEW */}
      {activeTab === 'payroll' && (
        <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden shadow-2xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-neutral-200/80 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-800/50 text-[11px] font-semibold text-neutral-600 dark:text-neutral-400 uppercase tracking-wider select-none">
                  <th className="py-3 px-3.5 w-12 text-center font-mono">#</th>
                  <th className="py-3 px-3.5">{_t("Employee")}</th>
                  <th className="py-3 px-3.5">{_t("Department")}</th>
                  <th className="py-3 px-3.5 text-center">{_t("Paid Days / LOP")}</th>
                  <th className="py-3 px-3.5 text-right">{_t("Gross Salary")}</th>
                  <th className="py-3 px-3.5 text-right">{_t("Overtime")}</th>
                  <th className="py-3 px-3.5 text-right">{_t("Deductions")}</th>
                  <th className="py-3 px-3.5 text-right">{_t("Net Payable")}</th>
                  <th className="py-3 px-3.5 text-center">{_t("Status")}</th>
                  <th className="py-3 px-3.5 text-center w-36">{_t("Actions")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200/60 dark:divide-neutral-800/60 text-xs">
                {loading ? (
                  <tr>
                    <td colSpan={10} className="py-12 text-center text-neutral-500">
                      <div className="flex flex-col items-center justify-center gap-2">
                        <RefreshCw className="h-5 w-5 animate-spin text-neutral-400" />
                        <span>{_t("Loading payroll records...")}</span>
                      </div>
                    </td>
                  </tr>
                ) : filteredPayroll.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-12 text-center text-neutral-500">
                      <div className="flex flex-col items-center justify-center gap-2">
                        <FileSpreadsheet className="h-6 w-6 text-neutral-400" />
                        <span className="font-medium text-neutral-700 dark:text-neutral-300">{_t("No payroll records for")} {monthName}</span>
                        <span className="text-[11px] text-neutral-500">
                          {_t("Configure salary structures and click \"Run Payroll\" to calculate monthly statements.")}
                        </span>
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredPayroll.map((pr, index) => {
                    const initials = (pr.employee_name || 'E')
                      .split(' ')
                      .filter(Boolean)
                      .map(p => p[0])
                      .slice(0, 2)
                      .join('')
                      .toUpperCase();
                    const colorClass = getAvatarColor(pr.employee_name);

                    return (
                      <tr key={pr.id} className="hover:bg-neutral-50/70 dark:hover:bg-neutral-800/40 transition-colors">
                        <td className="py-3 px-3.5 text-center font-mono text-[11px] text-neutral-500">
                          {index + 1}
                        </td>
                        <td className="py-3 px-3.5">
                          <div className="flex items-center gap-2.5">
                            <div className={`h-7 w-7 rounded-full flex items-center justify-center text-[10px] font-bold border shrink-0 ${colorClass}`}>
                              {initials}
                            </div>
                            <div className="flex flex-col">
                              <span className="font-medium text-neutral-900 dark:text-neutral-100">{pr.employee_name}</span>
                              <span className="text-[10px] font-mono text-neutral-500">{pr.emp_code || '—'}</span>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3.5 text-neutral-600 dark:text-neutral-400">
                          {pr.department_name || '—'}
                        </td>
                        <td className="py-3 px-3.5 text-center font-mono text-[11px]">
                          {Number(pr.total_days || 0) > 0 ? (
                            <div className="flex flex-col items-center gap-0.5">
                              <span className="font-semibold text-neutral-800 dark:text-neutral-200">
                                {Number(pr.paid_days || 0)} / {Number(pr.total_days || 0)} {_t("d")}
                              </span>
                              {Number(pr.lop_days || 0) > 0 ? (
                                <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/60">
                                  -{Number(pr.lop_days)}d {_t("LOP")} ({formatCurrency(pr.lop_deduction)})
                                </span>
                              ) : (
                                <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-sans">
                                  {Number(pr.paid_leave_days || 0) > 0 ? `${Number(pr.paid_leave_days)}d Paid Leave` : _t("Full Cycle")}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-neutral-400">—</span>
                          )}
                        </td>
                        <td className="py-3 px-3.5 text-right font-mono font-medium text-neutral-800 dark:text-neutral-200">
                          {formatCurrency(pr.gross_salary)}
                        </td>
                        <td className="py-3 px-3.5 text-right font-mono text-xs">
                          {(Number(pr.overtime_pay || 0) > 0 || Number(pr.reimbursement_pay || 0) > 0) ? (
                            <div className="flex flex-col items-end gap-0.5">
                              {Number(pr.overtime_pay || 0) > 0 && (
                                <>
                                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">+{formatCurrency(pr.overtime_pay)}</span>
                                  <span className="text-[10px] text-neutral-400 font-sans">{Number(pr.overtime_hours || 0).toFixed(1)}{_t("h OT")}</span>
                                </>
                              )}
                              {Number(pr.reimbursement_pay || 0) > 0 && (
                                <>
                                  <span className="font-semibold text-blue-600 dark:text-blue-400">+{formatCurrency(pr.reimbursement_pay)}</span>
                                  <span className="text-[10px] text-neutral-400 font-sans">{_t("Reimb.")}</span>
                                </>
                              )}
                            </div>
                          ) : (
                            <span className="text-neutral-400">—</span>
                          )}
                        </td>
                        <td className="py-3 px-3.5 text-right font-mono text-rose-600 dark:text-rose-400 font-medium">
                          {formatCurrency(pr.total_deductions)}
                        </td>
                        <td className="py-3 px-3.5 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                          {formatCurrency(pr.net_salary)}
                        </td>
                        <td className="py-3 px-3.5 text-center">
                          <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${
                            pr.status === 'Paid'
                              ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60'
                              : pr.status === 'Processed'
                              ? 'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800/60'
                              : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/60'
                          }`}>
                            <span className={`h-1.5 w-1.5 rounded-full ${
                              pr.status === 'Paid' ? 'bg-emerald-500' : pr.status === 'Processed' ? 'bg-sky-500' : 'bg-amber-500'
                            }`} />
                            {pr.status}
                          </span>
                        </td>
                        <td className="py-3 px-3.5 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => openPayslip(pr)}
                              className="h-7 px-2 text-[11px] text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 gap-1"
                            >
                              <Eye className="h-3 w-3" /> {_t("Slip")}
                            </Button>
                            {isHRMSAdmin && pr.status !== 'Paid' && (
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={Boolean(lockStatus?.is_locked)}
                                onClick={() => handleMarkPaid(pr.id)}
                                className="h-7 px-2 text-[11px] border-emerald-300 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 gap-1 disabled:opacity-40"
                              >
                                <Check className="h-3 w-3" /> {_t("Mark Paid")}
                              </Button>
                            )}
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
      )}

      {/* STATUTORY COMPLIANCE & TAX ENGINE VIEW */}
      {activeTab === 'statutory' && (
        <StatutoryCompliancePanel
          tenantId={tenantId}
          isHRMSAdmin={isHRMSAdmin}
          selectedMonth={selectedMonth}
          selectedYear={selectedYear}
          toast={toast}
          _t={_t}
        />
      )}

      {/* CUSTOM SALARY STRUCTURE & FORMULA ENGINE VIEW */}
      {activeTab === 'structures' && (
        <div className="space-y-4">
          {/* Sub Navigation Pills */}
          <div className="flex items-center gap-2 border-b border-neutral-200 dark:border-neutral-800 pb-2.5">
            <button
              onClick={() => setSubStructureTab('employees')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
                subStructureTab === 'employees'
                  ? 'bg-neutral-100 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 font-semibold'
                  : 'text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200'
              }`}
            >
              {_t("Employee CTC Packages (")}{structures.length})
            </button>
            <button
              onClick={() => setSubStructureTab('templates')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
                subStructureTab === 'templates'
                  ? 'bg-neutral-100 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 font-semibold'
                  : 'text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200'
              }`}
            >
              {_t("Structure Templates (")}{templates.length})
            </button>
            <button
              onClick={() => setSubStructureTab('components')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
                subStructureTab === 'components'
                  ? 'bg-neutral-100 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 font-semibold'
                  : 'text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200'
              }`}
            >
              {_t("Salary Heads & Formulas (")}{components.length})
            </button>
          </div>

          {/* Sub-view 1: Employee CTC Packages */}
          {subStructureTab === 'employees' && (
            <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden shadow-2xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-neutral-200/80 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-800/50 text-[11px] font-semibold text-neutral-600 dark:text-neutral-400 uppercase tracking-wider select-none">
                      <th className="py-3 px-3.5 w-12 text-center font-mono">#</th>
                      <th className="py-3 px-3.5">{_t("Employee")}</th>
                      <th className="py-3 px-3.5">{_t("Designation")}</th>
                      <th className="py-3 px-3.5 text-right">{_t("Annual CTC")}</th>
                      <th className="py-3 px-3.5 text-right">{_t("Basic")}</th>
                      <th className="py-3 px-3.5 text-right">{_t("HRA")}</th>
                      <th className="py-3 px-3.5 text-right">{_t("PF")}</th>
                      <th className="py-3 px-3.5 text-right font-bold">{_t("Monthly Take-Home")}</th>
                      <th className="py-3 px-3.5 text-center w-44">{_t("Action")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-200/60 dark:divide-neutral-800/60 text-xs">
                    {loading ? (
                      <tr>
                        <td colSpan={9} className="py-12 text-center text-neutral-500">
                          <RefreshCw className="h-5 w-5 animate-spin mx-auto mb-2 text-neutral-400" />
                          <span>{_t("Loading employee structures...")}</span>
                        </td>
                      </tr>
                    ) : structures.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="py-12 text-center text-neutral-500">
                          {_t("No salary structures configured yet. Click \"Configure Structure\" above.")}
                        </td>
                      </tr>
                    ) : (
                      structures.map((s, index) => (
                        <tr key={s.id} className="hover:bg-neutral-50/70 dark:hover:bg-neutral-800/40 transition-colors">
                          <td className="py-3 px-3.5 text-center font-mono text-[11px] text-neutral-500">{index + 1}</td>
                          <td className="py-3 px-3.5 font-medium text-neutral-900 dark:text-neutral-100">
                            <div className="flex items-center gap-1.5">
                              <span>{s.employee_name}</span>
                              {!s.template_id ? (
                                <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-700 dark:text-amber-300 text-[9px] font-semibold uppercase tracking-wide">
                                  {_t("Dedicated")}
                                </span>
                              ) : (
                                <span className="px-1.5 py-0.5 rounded bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/60 text-sky-700 dark:text-sky-300 text-[9px] font-semibold">
                                  {templates.find(t => String(t.id) === String(s.template_id))?.name || 'Template'}
                                </span>
                              )}
                            </div>
                            <span className="text-[10px] text-neutral-400 font-mono">{s.emp_code}</span>
                          </td>
                          <td className="py-3 px-3.5 text-neutral-600 dark:text-neutral-400">{s.designation_name || '—'}</td>
                          <td className="py-3 px-3.5 text-right font-mono text-sky-600 dark:text-sky-400 font-semibold">
                            {formatCurrency(s.ctc_annual || (parseFloat(s.net_salary || 0) * 12))}
                          </td>
                          <td className="py-3 px-3.5 text-right font-mono text-neutral-700 dark:text-neutral-300">{formatCurrency(s.basic)}</td>
                          <td className="py-3 px-3.5 text-right font-mono text-neutral-700 dark:text-neutral-300">{formatCurrency(s.hra)}</td>
                          <td className="py-3 px-3.5 text-right font-mono text-rose-600 dark:text-rose-400">{formatCurrency(s.pf_deduction)}</td>
                          <td className="py-3 px-3.5 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">{formatCurrency(s.net_salary)}</td>
                          <td className="py-3 px-3.5 text-center">
                            <div className="flex items-center justify-center gap-1">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => openEditStructure(s)}
                                className="h-7 px-2 text-[11px] text-neutral-600 hover:text-neutral-900 dark:text-neutral-300 dark:hover:text-white"
                                title={_t("Edit dedicated salary structure")}
                              >
                                <Edit3 className="h-3 w-3 mr-1" /> {_t("Edit")}
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => openCloneModal(s)}
                                className="h-7 px-2 text-[11px] border-sky-200 dark:border-sky-800/60 text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/40"
                                title={_t("Assign this exact salary structure to other employees in 1 click")}
                              >
                                <Copy className="h-3 w-3 mr-1" /> {_t("Assign")}
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => openRevisionHistory(s.employee_id, s.employee_name)}
                                className="h-7 px-2 text-[11px] text-purple-700 dark:text-purple-300 hover:bg-purple-50 dark:hover:bg-purple-950/40"
                                title={_t("View Salary Revision & Appraisal History")}
                              >
                                <History className="h-3 w-3 mr-1" /> {_t("History")}
                              </Button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {/* Sub-view 2: Structure Templates */}
          {subStructureTab === 'templates' && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {templates.map(tpl => (
                <Card key={tpl.id} className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-2xs">
                  <CardContent className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-sm text-neutral-900 dark:text-neutral-100">{tpl.name}</div>
                        <div className="text-[10px] text-neutral-400 font-mono">{tpl.code}</div>
                      </div>
                      <Badge variant="outline" className="text-[10px] text-neutral-500 font-mono">
                        {tpl.items?.length || 0} {_t("heads")}
                      </Badge>
                    </div>

                    <p className="text-xs text-neutral-500 line-clamp-2">{tpl.description || 'Standard corporate structure template.'}</p>

                    <div className="p-2 rounded bg-neutral-50 dark:bg-neutral-800/50 border border-neutral-200/60 dark:border-neutral-700/60 flex justify-between items-center text-xs">
                      <span className="text-neutral-500">{_t("Benchmark CTC:")}</span>
                      <span className="font-mono font-bold text-neutral-900 dark:text-neutral-100">{formatCurrency(tpl.annual_ctc_default)}/yr</span>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-neutral-100 dark:border-neutral-800 text-[11px]">
                      <span className="text-neutral-400">{_t("Status:")} <strong className="text-emerald-600 font-normal">{tpl.status}</strong></span>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setTemplateForm({
                            id: tpl.id,
                            name: tpl.name,
                            code: tpl.code,
                            description: tpl.description || '',
                            annual_ctc_default: tpl.annual_ctc_default || 600000,
                            items: tpl.items || []
                          });
                          setShowTemplateModal(true);
                        }}
                        className="h-6 text-[11px] px-2 text-neutral-600 dark:text-neutral-300"
                      >
                        <Edit3 className="h-3 w-3 mr-1" /> {_t("Configure")}
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}

          {/* Sub-view 3: Salary Components Master */}
          {subStructureTab === 'components' && (
            <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden shadow-2xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-neutral-200/80 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-800/50 text-[11px] font-semibold text-neutral-600 dark:text-neutral-400 uppercase tracking-wider select-none">
                      <th className="py-3 px-3.5">{_t("Salary Head")}</th>
                      <th className="py-3 px-3.5 font-mono">{_t("Code")}</th>
                      <th className="py-3 px-3.5">{_t("Type")}</th>
                      <th className="py-3 px-3.5">{_t("Calculation Rule")}</th>
                      <th className="py-3 px-3.5">{_t("Formula / Value")}</th>
                      <th className="py-3 px-3.5 text-center">{_t("Statutory")}</th>
                      <th className="py-3 px-3.5 text-center">{_t("Status")}</th>
                      <th className="py-3 px-3.5 text-center w-20">{_t("Edit")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-200/60 dark:divide-neutral-800/60 text-xs">
                    {components.map(c => (
                      <tr key={c.id} className="hover:bg-neutral-50/70 dark:hover:bg-neutral-800/40">
                        <td className="py-3 px-3.5 font-medium text-neutral-900 dark:text-neutral-100">{c.name}</td>
                        <td className="py-3 px-3.5 font-mono text-[11px] text-sky-600 dark:text-sky-400">{c.code}</td>
                        <td className="py-3 px-3.5">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            c.type === 'Earning'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300'
                              : 'bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-300'
                          }`}>
                            {c.type}
                          </span>
                        </td>
                        <td className="py-3 px-3.5 text-neutral-600 dark:text-neutral-300 capitalize text-[11px]">
                          {c.calculation_type.replace(/_/g, ' ')}
                        </td>
                        <td className="py-3 px-3.5 font-mono text-[11px] text-neutral-700 dark:text-neutral-300">
                          {c.formula ? <code>{c.formula}</code> : `${c.default_value}`}
                        </td>
                        <td className="py-3 px-3.5 text-center">
                          {c.is_statutory ? (
                            <Badge variant="outline" className="text-[10px] bg-amber-50 text-amber-700 border-amber-200">{_t("Statutory")}</Badge>
                          ) : (
                            <span className="text-neutral-400">—</span>
                          )}
                        </td>
                        <td className="py-3 px-3.5 text-center">
                          <span className="text-[10px] font-medium text-emerald-600">{c.status}</span>
                        </td>
                        <td className="py-3 px-3.5 text-center">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setComponentForm(c);
                              setShowComponentModal(true);
                            }}
                            className="h-6 w-6 p-0 text-neutral-500 hover:text-neutral-900 dark:hover:text-white"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}

      {/* CONFIGURE SALARY STRUCTURE DIALOG */}
      <Dialog open={showStructureModal} onClose={() => setShowStructureModal(false)} maxWidth="2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-sky-500" /> {_t("Configure Employee Compensation Structure")}
          </DialogTitle>
          <DialogDescription>
            {_t("Assign salary package, apply template formulas, and customize earning and deduction heads.")}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleStructureSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1.5 block">
                {_t("Employee")} <span className="text-rose-500">*</span>
              </label>
              <Select
                value={structureForm.employee_id}
                onChange={(e) => setStructureForm({ ...structureForm, employee_id: e.target.value })}
                required
              >
                <option value="">{_t("Select Employee")}</option>
                {employees.map(emp => (
                  <option key={emp.id} value={emp.id}>
                    {emp.first_name} {emp.last_name} ({emp.emp_code})
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1.5 block">
                {_t("Structure Mode / Template")}
              </label>
              <Select
                value={structureForm.template_id}
                onChange={(e) => {
                  const tId = e.target.value;
                  setStructureForm(prev => ({ ...prev, template_id: tId }));
                  if (tId) {
                    runSimulation(structureForm.ctc_annual, structureForm.ctc_monthly, tId);
                  }
                }}
              >
                <option value="">{_t("Dedicated Custom Structure")}</option>
                {templates.map(tpl => (
                  <option key={tpl.id} value={tpl.id}>{tpl.name}</option>
                ))}
              </Select>
            </div>
          </div>

          {/* CTC Inputs Bar */}
          <div className="grid grid-cols-2 gap-3 p-3 rounded-lg bg-sky-50/60 dark:bg-sky-950/20 border border-sky-100 dark:border-sky-900/40">
            <div>
              <label className="text-[11px] font-bold text-sky-900 dark:text-sky-300 uppercase tracking-wider block mb-1">
                {_t("Annual CTC (₹)")}
              </label>
              <Input
                type="number"
                step="0.01"
                placeholder="600000"
                value={structureForm.ctc_annual}
                onChange={(e) => {
                  const val = e.target.value;
                  const monthly = val ? Math.round(parseFloat(val) / 12) : '';
                  setStructureForm(prev => ({ ...prev, ctc_annual: val, ctc_monthly: monthly }));
                  if (structureForm.template_id) {
                    runSimulation(val, monthly, structureForm.template_id);
                  }
                }}
                className="font-mono text-xs h-8 bg-white dark:bg-neutral-900"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold text-sky-900 dark:text-sky-300 uppercase tracking-wider block mb-1">
                {_t("Monthly Target Gross (₹)")}
              </label>
              <Input
                type="number"
                step="0.01"
                placeholder="50000"
                value={structureForm.ctc_monthly}
                onChange={(e) => {
                  const monthly = e.target.value;
                  const annual = monthly ? Math.round(parseFloat(monthly) * 12) : '';
                  setStructureForm(prev => ({ ...prev, ctc_monthly: monthly, ctc_annual: annual }));
                  if (structureForm.template_id) {
                    runSimulation(annual, monthly, structureForm.template_id);
                  }
                }}
                className="font-mono text-xs h-8 bg-white dark:bg-neutral-900"
              />
            </div>
          </div>

          {/* Dynamic Component Breakdown Grid */}
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              <span className="flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                {structureForm.template_id
                  ? `Template Component Breakdown (${simulating ? 'Calculating...' : 'Editable'})`
                  : _t("Dedicated Employee Salary Heads")}
              </span>
              {structureForm.template_id && (
                <button
                  type="button"
                  onClick={() => runSimulation(structureForm.ctc_annual, structureForm.ctc_monthly, structureForm.template_id)}
                  className="text-[11px] text-sky-600 dark:text-sky-400 hover:underline flex items-center gap-1"
                >
                  <RefreshCw className={`h-3 w-3 ${simulating ? 'animate-spin' : ''}`} /> {_t("Recalculate from Template")}
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-64 overflow-y-auto pr-1">
              {/* Earnings */}
              <div className="space-y-2 border border-neutral-200/80 dark:border-neutral-800 rounded-lg p-2.5 bg-neutral-50/50 dark:bg-neutral-900/40">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 uppercase tracking-wider">
                    {_t("Earnings Heads")}
                  </span>
                  <div className="flex items-center gap-1">
                    <Select
                      value=""
                      onChange={(e) => {
                        if (e.target.value === '__custom__') handleAddBreakdownHead('Earning', '');
                        else if (e.target.value) handleAddBreakdownHead('Earning', e.target.value);
                      }}
                      className="h-6 text-[10px] py-0 px-1.5 w-32 bg-white dark:bg-neutral-900"
                    >
                      <option value="">{_t("+ Add Earning...")}</option>
                      <option value="__custom__">{_t("+ Custom Head")}</option>
                      {components.filter(c => c.type === 'Earning').map(c => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </Select>
                  </div>
                </div>
                <div className="space-y-1.5">
                  {structureForm.breakdown.map((item, idx) => item.type !== 'Deduction' && (
                    <div key={`${item.code}-${idx}`} className="flex items-center justify-between gap-1.5 text-xs">
                      <Input
                        value={item.name}
                        onChange={(e) => handleBreakdownNameChange(idx, e.target.value)}
                        className="h-7 text-xs flex-1 bg-white dark:bg-neutral-900"
                        placeholder={_t("Head name")}
                      />
                      <Input
                        type="number"
                        step="0.01"
                        value={item.amount}
                        onChange={(e) => handleBreakdownAmountChange(idx, e.target.value)}
                        className="w-24 h-7 text-xs font-mono text-right bg-white dark:bg-neutral-900"
                      />
                      <button
                        type="button"
                        onClick={() => handleRemoveBreakdownHead(idx)}
                        className="text-neutral-400 hover:text-rose-500 p-1"
                        title={_t("Remove head")}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                  {structureForm.breakdown.filter(b => b.type !== 'Deduction').length === 0 && (
                    <div className="text-[11px] text-neutral-400 py-2 text-center">
                      {_t("No earning heads added. Use \"+ Add Earning\" above.")}
                    </div>
                  )}
                </div>
              </div>

              {/* Deductions */}
              <div className="space-y-2 border border-neutral-200/80 dark:border-neutral-800 rounded-lg p-2.5 bg-neutral-50/50 dark:bg-neutral-900/40">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-rose-700 dark:text-rose-400 uppercase tracking-wider">
                    {_t("Deductions Heads")}
                  </span>
                  <div className="flex items-center gap-1">
                    <Select
                      value=""
                      onChange={(e) => {
                        if (e.target.value === '__custom__') handleAddBreakdownHead('Deduction', '');
                        else if (e.target.value) handleAddBreakdownHead('Deduction', e.target.value);
                      }}
                      className="h-6 text-[10px] py-0 px-1.5 w-32 bg-white dark:bg-neutral-900"
                    >
                      <option value="">{_t("+ Add Deduction...")}</option>
                      <option value="__custom__">{_t("+ Custom Head")}</option>
                      {components.filter(c => c.type === 'Deduction').map(c => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </Select>
                  </div>
                </div>
                <div className="space-y-1.5">
                  {structureForm.breakdown.map((item, idx) => item.type === 'Deduction' && (
                    <div key={`${item.code}-${idx}`} className="flex items-center justify-between gap-1.5 text-xs">
                      <Input
                        value={item.name}
                        onChange={(e) => handleBreakdownNameChange(idx, e.target.value)}
                        className="h-7 text-xs flex-1 bg-white dark:bg-neutral-900"
                        placeholder={_t("Head name")}
                      />
                      <Input
                        type="number"
                        step="0.01"
                        value={item.amount}
                        onChange={(e) => handleBreakdownAmountChange(idx, e.target.value)}
                        className="w-24 h-7 text-xs font-mono text-right text-rose-600 bg-white dark:bg-neutral-900"
                      />
                      <button
                        type="button"
                        onClick={() => handleRemoveBreakdownHead(idx)}
                        className="text-neutral-400 hover:text-rose-500 p-1"
                        title={_t("Remove head")}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                  {structureForm.breakdown.filter(b => b.type === 'Deduction').length === 0 && (
                    <div className="text-[11px] text-neutral-400 py-2 text-center">
                      {_t("No deduction heads added. Use \"+ Add Deduction\" above.")}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Live Totals Summary Bar */}
            {(() => {
              const totalEarn = structureForm.breakdown
                .filter(b => b.type !== 'Deduction')
                .reduce((acc, b) => acc + (parseFloat(b.amount) || 0), 0);
              const totalDed = structureForm.breakdown
                .filter(b => b.type === 'Deduction')
                .reduce((acc, b) => acc + (parseFloat(b.amount) || 0), 0);
              const netPay = Math.max(0, totalEarn - totalDed);
              return (
                <div className="grid grid-cols-3 gap-2 p-2.5 rounded-lg bg-neutral-100/80 dark:bg-neutral-800/60 border border-neutral-200/80 dark:border-neutral-700/60 text-xs">
                  <div>
                    <span className="text-[10px] uppercase tracking-wider text-neutral-500 block">{_t("Monthly Gross")}</span>
                    <span className="font-mono font-bold text-neutral-900 dark:text-neutral-100">{formatCurrency(totalEarn)}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase tracking-wider text-neutral-500 block">{_t("Total Deductions")}</span>
                    <span className="font-mono font-bold text-rose-600 dark:text-rose-400">{formatCurrency(totalDed)}</span>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] uppercase tracking-wider text-neutral-500 block">{_t("Net Take-Home")}</span>
                    <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">{formatCurrency(netPay)}</span>
                  </div>
                </div>
              );
            })()}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1 text-xs">
              <div>
                <label className="text-[11px] font-medium text-neutral-600 dark:text-neutral-400">{_t("Effective Date")}</label>
                <Input
                  type="date"
                  value={structureForm.effective_date || ''}
                  onChange={e => setStructureForm({ ...structureForm, effective_date: e.target.value })}
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-medium text-neutral-600 dark:text-neutral-400">{_t("Revision Type")}</label>
                <Select
                  value={structureForm.revision_type || ''}
                  onChange={e => setStructureForm({ ...structureForm, revision_type: e.target.value })}
                  className="h-8 text-xs"
                >
                  <option value="Appraisal">{_t("Appraisal / Increment")}</option>
                  <option value="Promotion">{_t("Promotion")}</option>
                  <option value="Initial Setup">{_t("Initial Setup")}</option>
                  <option value="Correction">{_t("Correction / Adjustment")}</option>
                </Select>
              </div>
              <div>
                <label className="text-[11px] font-medium text-neutral-600 dark:text-neutral-400">{_t("Revision Note / Reason")}</label>
                <Input
                  value={structureForm.revision_reason || ''}
                  onChange={e => setStructureForm({ ...structureForm, revision_reason: e.target.value })}
                  placeholder={_t("e.g., Annual FY26 hike")}
                  className="h-8 text-xs"
                />
              </div>
            </div>
          </div>

          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowStructureModal(false)}
              className="text-xs h-8"
            >
              {_t("Cancel")}
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={submittingStructure}
              className="text-xs h-8 bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 font-medium"
            >
              {submittingStructure ? _t("Saving...") : _t("Save Structure")}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* CREATE / EDIT TEMPLATE MODAL */}
      <Dialog open={showTemplateModal} onClose={() => setShowTemplateModal(false)} maxWidth="lg">
        <DialogHeader>
          <DialogTitle>{templateForm.id ? _t("Edit Salary Template") : _t("Create Salary Structure Template")}</DialogTitle>
          <DialogDescription>{_t("Define corporate compensation grade bands and component percentages.")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleTemplateSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">{_t("Template Name *")}</label>
              <Input
                value={templateForm.name}
                onChange={e => setTemplateForm({ ...templateForm, name: e.target.value })}
                placeholder={_t("e.g. Executive Tech Package")}
                required
                className="text-xs h-8"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">{_t("Code")}</label>
              <Input
                value={templateForm.code}
                onChange={e => setTemplateForm({ ...templateForm, code: e.target.value.toUpperCase() })}
                placeholder="EXEC_TECH"
                className="text-xs h-8 font-mono"
              />
            </div>
          </div>
          <div>
            <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">{_t("Description")}</label>
            <Input
              value={templateForm.description}
              onChange={e => setTemplateForm({ ...templateForm, description: e.target.value })}
              placeholder={_t("e.g. 50% Basic, 40% HRA with standard statutory deductions.")}
              className="text-xs h-8"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">{_t("Benchmark Annual CTC (₹)")}</label>
            <Input
              type="number"
              value={templateForm.annual_ctc_default}
              onChange={e => setTemplateForm({ ...templateForm, annual_ctc_default: e.target.value })}
              className="text-xs h-8 font-mono"
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                {_t("Included Salary Heads (")}{templateForm.items.length} {_t("selected)")}
              </label>
              <button
                type="button"
                onClick={() => {
                  if (templateForm.items.length === components.length) {
                    setTemplateForm(prev => ({ ...prev, items: [] }));
                  } else {
                    setTemplateForm(prev => ({
                      ...prev,
                      items: components.map(c => ({
                        component_id: c.id,
                        calculation_type: c.calculation_type,
                        value: c.default_value,
                        formula: c.formula
                      }))
                    }));
                  }
                }}
                className="text-[11px] text-sky-600 dark:text-sky-400 hover:underline"
              >
                {templateForm.items.length === components.length ? _t("Clear All") : _t("Select All")}
              </button>
            </div>
            <div className="max-h-48 overflow-y-auto border border-neutral-200/80 dark:border-neutral-800 rounded-lg divide-y divide-neutral-200/60 dark:divide-neutral-800/60">
              {components.map(c => {
                const isSelected = templateForm.items.some(it => String(it.component_id) === String(c.id));
                return (
                  <label
                    key={c.id}
                    className="flex items-center justify-between px-3 py-1.5 hover:bg-neutral-50 dark:hover:bg-neutral-800/40 cursor-pointer text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setTemplateForm(prev => ({
                              ...prev,
                              items: [
                                ...prev.items,
                                {
                                  component_id: c.id,
                                  calculation_type: c.calculation_type,
                                  value: c.default_value,
                                  formula: c.formula
                                }
                              ]
                            }));
                          } else {
                            setTemplateForm(prev => ({
                              ...prev,
                              items: prev.items.filter(it => String(it.component_id) !== String(c.id))
                            }));
                          }
                        }}
                        className="rounded border-neutral-300 dark:border-neutral-700"
                      />
                      <span className="font-medium text-neutral-800 dark:text-neutral-200 truncate">{c.name}</span>
                      <span className="text-[10px] font-mono text-neutral-400">({c.code})</span>
                    </div>
                    <Badge
                      variant={c.type === 'Earning' ? 'success' : 'destructive'}
                      className="text-[9px] px-1.5 py-0 shrink-0"
                    >
                      {c.type}
                    </Badge>
                  </label>
                );
              })}
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={() => setShowTemplateModal(false)} className="text-xs h-8">{_t("Cancel")}</Button>
            <Button type="submit" size="sm" className="text-xs h-8 bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 font-medium">{_t("Save Template")}</Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* CREATE / EDIT SALARY COMPONENT MODAL */}
      <Dialog open={showComponentModal} onClose={() => setShowComponentModal(false)} maxWidth="lg">
        <DialogHeader>
          <DialogTitle>{componentForm.id ? _t("Edit Salary Head") : _t("Add New Salary Component")}</DialogTitle>
          <DialogDescription>{_t("Configure calculation formulas, taxable treatment, and statutory flags.")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleComponentSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">{_t("Head Name *")}</label>
              <Input
                value={componentForm.name}
                onChange={e => setComponentForm({ ...componentForm, name: e.target.value })}
                placeholder={_t("e.g. Performance Incentive")}
                required
                className="text-xs h-8"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">{_t("Code *")}</label>
              <Input
                value={componentForm.code}
                onChange={e => setComponentForm({ ...componentForm, code: e.target.value.toUpperCase() })}
                placeholder={_t("BONUS")}
                required
                className="text-xs h-8 font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">{_t("Component Type")}</label>
              <Select
                value={componentForm.type}
                onChange={e => setComponentForm({ ...componentForm, type: e.target.value })}
              >
                <option value="Earning">{_t("Earning (Credit)")}</option>
                <option value="Deduction">{_t("Deduction (Debit)")}</option>
              </Select>
            </div>
            <div>
              <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">{_t("Calculation Rule")}</label>
              <Select
                value={componentForm.calculation_type}
                onChange={e => setComponentForm({ ...componentForm, calculation_type: e.target.value })}
              >
                <option value="fixed">{_t("Fixed Monthly Amount")}</option>
                <option value="percentage_of_basic">{_t("% of Basic Salary")}</option>
                <option value="percentage_of_ctc">{_t("% of Monthly CTC")}</option>
                <option value="percentage_of_gross">{_t("% of Gross Salary")}</option>
                <option value="formula">{_t("Custom Mathematical Formula")}</option>
              </Select>
            </div>
          </div>

          {componentForm.calculation_type === 'formula' ? (
            <div>
              <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">
                {_t("Mathematical Expression")}
              </label>
              <Input
                value={componentForm.formula}
                onChange={e => setComponentForm({ ...componentForm, formula: e.target.value })}
                placeholder={_t("e.g. min([BASIC] * 0.12, 1800)")}
                className="text-xs h-8 font-mono"
              />
              <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                <span className="text-[10px] text-neutral-400">{_t("Tokens:")}</span>
                {['[BASIC]', '[CTC_MONTHLY]', '[GROSS]', 'min()', 'max()'].map(token => (
                  <button
                    key={token}
                    type="button"
                    onClick={() => setComponentForm(prev => ({ ...prev, formula: (prev.formula || '') + ' ' + token }))}
                    className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200"
                  >
                    {token}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div>
              <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">
                {_t("Default Value (")}{componentForm.calculation_type.includes('percentage') ? '%' : '₹'})
              </label>
              <Input
                type="number"
                step="0.01"
                value={componentForm.default_value}
                onChange={e => setComponentForm({ ...componentForm, default_value: e.target.value })}
                className="text-xs h-8 font-mono"
              />
            </div>
          )}

          <div className="flex items-center gap-4 text-xs pt-1">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={!!componentForm.is_statutory}
                onChange={e => setComponentForm({ ...componentForm, is_statutory: e.target.checked ? 1 : 0 })}
                className="rounded border-neutral-300 text-neutral-900"
              />
              <span>{_t("Statutory Compliance Head (PF/ESI/PT)")}</span>
            </label>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={() => setShowComponentModal(false)} className="text-xs h-8">{_t("Cancel")}</Button>
            <Button type="submit" size="sm" className="text-xs h-8 bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 font-medium">{_t("Save Head")}</Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* DYNAMIC PAYSLIP STATEMENT MODAL */}
      {selectedPayslip && payslipBreakdown && (
        <Dialog open={showPayslipModal} onClose={() => setShowPayslipModal(false)} maxWidth="2xl">
          <DialogHeader className="border-b border-neutral-200/80 dark:border-neutral-800 pb-3">
            <div className="flex items-center justify-between gap-4">
              <div>
                <DialogTitle className="text-base sm:text-lg flex items-center gap-2">
                  <FileText className="h-4 w-4 text-sky-500" />
                  {_t("Salary Payslip Statement")}
                </DialogTitle>
                <DialogDescription className="text-xs text-neutral-500 dark:text-neutral-400">
                  {new Date(selectedPayslip.year, selectedPayslip.month - 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })} • {selectedPayslip.employee_name}
                </DialogDescription>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => openDedicatedPayslip(selectedPayslip)}
                  className="h-8 text-xs border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 gap-1.5 shadow-2xs font-medium"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> {_t("Dedicated PDF Page")}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => openDedicatedPayslip(selectedPayslip)}
                  className="h-8 text-xs border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 gap-1.5 shadow-2xs"
                >
                  <Printer className="h-3.5 w-3.5 text-neutral-500" /> {_t("Print A4 PDF")}
                </Button>
              </div>
            </div>
          </DialogHeader>

          {/* Printable Payslip Card Body */}
          <div id="printable-payslip" className="p-4 sm:p-5 rounded-xl border border-neutral-200/80 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-950/60 flex flex-col gap-4 text-neutral-800 dark:text-neutral-200 text-xs">
            {/* Payslip Header & Stamp */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-neutral-200/80 dark:border-neutral-800/80">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
                  <Building2 className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-sm font-bold tracking-tight text-neutral-900 dark:text-white uppercase">
                    {_t("SAR Multitenant HRMS")}
                  </div>
                  <div className="text-[11px] text-neutral-500 dark:text-neutral-400 font-mono">
                    {_t("SALARY SLIP FOR")} {new Date(selectedPayslip.year, selectedPayslip.month - 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }).toUpperCase()}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 sm:self-center">
                {selectedPayslip.status === 'Paid' ? (
                  <div className="flex items-center gap-1.5 px-3 py-1 rounded-md bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-400 font-bold uppercase tracking-wider text-[11px]">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {_t("PAID •")} {formatDate(selectedPayslip.paid_on)}
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 px-3 py-1 rounded-md bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800/60 text-sky-700 dark:text-sky-400 font-bold uppercase tracking-wider text-[11px]">
                    {_t("PROCESSED")}
                  </div>
                )}
              </div>
            </div>

            {/* Employee Metadata Info Card */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-3 rounded-lg bg-white dark:bg-neutral-900/60 border border-neutral-200/80 dark:border-neutral-800/80">
              <div>
                <span className="text-[10px] text-neutral-500 block uppercase font-semibold">{_t("Employee Name")}</span>
                <span className="font-semibold text-neutral-900 dark:text-neutral-200">{selectedPayslip.employee_name}</span>
              </div>
              <div>
                <span className="text-[10px] text-neutral-500 block uppercase font-semibold">{_t("Employee ID / Code")}</span>
                <span className="font-mono font-medium text-sky-600 dark:text-sky-400">{selectedPayslip.emp_code || '—'}</span>
              </div>
              <div>
                <span className="text-[10px] text-neutral-500 block uppercase font-semibold">{_t("Department")}</span>
                <span className="text-neutral-700 dark:text-neutral-300">{selectedPayslip.department_name || 'General'}</span>
              </div>
              <div>
                <span className="text-[10px] text-neutral-500 block uppercase font-semibold">{_t("Designation")}</span>
                <span className="text-neutral-700 dark:text-neutral-300">{selectedPayslip.designation_name || 'Staff Member'}</span>
              </div>
              <div>
                <span className="text-[10px] text-neutral-500 block uppercase font-semibold">{_t("Date of Joining")}</span>
                <span className="text-neutral-700 dark:text-neutral-300">{formatDate(selectedPayslip.date_of_joining)}</span>
              </div>
              <div>
                <span className="text-[10px] text-neutral-500 block uppercase font-semibold">{_t("Email")}</span>
                <span className="text-neutral-700 dark:text-neutral-300 truncate block">{selectedPayslip.email || '—'}</span>
              </div>
              <div>
                <span className="text-[10px] text-neutral-500 block uppercase font-semibold">{_t("Pay Method")}</span>
                <span className="text-neutral-700 dark:text-neutral-300">{_t("Bank Direct Transfer")}</span>
              </div>
              <div>
                <span className="text-[10px] text-neutral-500 block uppercase font-semibold">{_t("Pay Slip Ref")}</span>
                <span className="font-mono text-neutral-500 text-[11px]">
                  {_t("PAY-")}{selectedPayslip.year}{String(selectedPayslip.month).padStart(2, '0')}-{selectedPayslip.emp_code || selectedPayslip.id}
                </span>
              </div>
            </div>

            {/* Dynamic Earnings & Deductions Tables */}
            {Number(selectedPayslip.total_days || 0) > 0 && (
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 p-2.5 rounded-lg bg-white dark:bg-neutral-900/60 border border-neutral-200/80 dark:border-neutral-800/80 text-center">
                <div>
                  <span className="text-[10px] text-neutral-500 uppercase block">{_t("Month Days")}</span>
                  <span className="font-mono font-bold text-neutral-800 dark:text-neutral-200">{Number(selectedPayslip.total_days)}</span>
                </div>
                <div>
                  <span className="text-[10px] text-neutral-500 uppercase block">{_t("Paid Days")}</span>
                  <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">{Number(selectedPayslip.paid_days || 0)}</span>
                </div>
                <div>
                  <span className="text-[10px] text-neutral-500 uppercase block">{_t("Present")}</span>
                  <span className="font-mono font-semibold text-neutral-800 dark:text-neutral-200">{Number(selectedPayslip.present_days || 0)}</span>
                </div>
                <div>
                  <span className="text-[10px] text-neutral-500 uppercase block">{_t("Paid Leave")}</span>
                  <span className="font-mono font-semibold text-sky-600 dark:text-sky-400">{Number(selectedPayslip.paid_leave_days || 0)}</span>
                </div>
                <div>
                  <span className="text-[10px] text-neutral-500 uppercase block">{_t("Holidays/Off")}</span>
                  <span className="font-mono font-semibold text-neutral-700 dark:text-neutral-300">{Number(selectedPayslip.holiday_days || 0)}</span>
                </div>
                <div>
                  <span className="text-[10px] text-neutral-500 uppercase block">{_t("LOP Days")}</span>
                  <span className={`font-mono font-bold ${Number(selectedPayslip.lop_days || 0) > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-neutral-500'}`}>
                    {Number(selectedPayslip.lop_days || 0)}
                  </span>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Earnings Side */}
              <div className="rounded-lg border border-neutral-200/80 dark:border-neutral-800 overflow-hidden bg-white dark:bg-neutral-900/30">
                <div className="bg-emerald-50 dark:bg-emerald-950/40 px-3 py-1.5 border-b border-neutral-200/80 dark:border-neutral-800 text-[11px] font-bold text-emerald-700 dark:text-emerald-400 uppercase tracking-wider flex justify-between">
                  <span>{_t("Earnings Breakdown")}</span>
                  <span>{_t("Amount (₹)")}</span>
                </div>
                <div className="divide-y divide-neutral-200/60 dark:divide-neutral-800/60 font-mono text-[11px]">
                  {payslipBreakdown.hasCustomItems ? (
                    payslipBreakdown.earnings.map((item, idx) => (
                      <div key={item.id || item.component_code || item.code || idx} className="flex justify-between px-3 py-1.5">
                        <span className="font-sans text-neutral-600 dark:text-neutral-400">{item.component_name || item.name || item.component_code || 'Earning'}</span>
                        <span>{formatCurrency(item.amount)}</span>
                      </div>
                    ))
                  ) : (
                    <>
                      <div className="flex justify-between px-3 py-1.5">
                        <span className="font-sans text-neutral-600 dark:text-neutral-400">{_t("Basic Salary")}</span>
                        <span>{formatCurrency(payslipBreakdown.basic)}</span>
                      </div>
                      <div className="flex justify-between px-3 py-1.5">
                        <span className="font-sans text-neutral-600 dark:text-neutral-400">{_t("House Rent Allowance (HRA)")}</span>
                        <span>{formatCurrency(payslipBreakdown.hra)}</span>
                      </div>
                      <div className="flex justify-between px-3 py-1.5">
                        <span className="font-sans text-neutral-600 dark:text-neutral-400">{_t("Dearness Allowance (DA)")}</span>
                        <span>{formatCurrency(payslipBreakdown.da)}</span>
                      </div>
                      <div className="flex justify-between px-3 py-1.5">
                        <span className="font-sans text-neutral-600 dark:text-neutral-400">{_t("Special Allowances")}</span>
                        <span>{formatCurrency(payslipBreakdown.special)}</span>
                      </div>
                    </>
                  )}
                  {payslipBreakdown.overtimePay > 0 && (
                    <div className="flex justify-between px-3 py-1.5 bg-emerald-50/60 dark:bg-emerald-950/30">
                      <span className="font-sans text-emerald-700 dark:text-emerald-400 font-medium">
                        {_t("Overtime Pay (")}{payslipBreakdown.overtimeHours.toFixed(1)} {_t("hrs)")}
                      </span>
                      <span className="text-emerald-600 dark:text-emerald-400 font-bold">+{formatCurrency(payslipBreakdown.overtimePay)}</span>
                    </div>
                  )}
                  <div className="flex justify-between px-3 py-2 bg-neutral-50 dark:bg-neutral-800/80 font-bold text-neutral-900 dark:text-neutral-100 text-xs">
                    <span className="font-sans uppercase">{_t("Total Gross Earnings")}</span>
                    <span className="text-sky-600 dark:text-sky-400">{formatCurrency(payslipBreakdown.gross)}</span>
                  </div>
                </div>
              </div>

              {/* Deductions Side */}
              <div className="rounded-lg border border-neutral-200/80 dark:border-neutral-800 overflow-hidden bg-white dark:bg-neutral-900/30">
                <div className="bg-rose-50 dark:bg-rose-950/40 px-3 py-1.5 border-b border-neutral-200/80 dark:border-neutral-800 text-[11px] font-bold text-rose-700 dark:text-rose-400 uppercase tracking-wider flex justify-between">
                  <span>{_t("Deductions Breakdown")}</span>
                  <span>{_t("Amount (₹)")}</span>
                </div>
                <div className="divide-y divide-neutral-200/60 dark:divide-neutral-800/60 font-mono text-[11px]">
                  {payslipBreakdown.hasCustomItems ? (
                    payslipBreakdown.deductions.map((item, idx) => (
                      <div key={item.id || item.component_code || item.code || idx} className="flex justify-between px-3 py-1.5">
                        <span className="font-sans text-neutral-600 dark:text-neutral-400">{item.component_name || item.name || item.component_code || 'Deduction'}</span>
                        <span className="text-rose-600 dark:text-rose-400">{formatCurrency(item.amount)}</span>
                      </div>
                    ))
                  ) : (
                    <>
                      <div className="flex justify-between px-3 py-1.5">
                        <span className="font-sans text-neutral-600 dark:text-neutral-400">{_t("Provident Fund (PF)")}</span>
                        <span className="text-rose-600 dark:text-rose-400">{formatCurrency(payslipBreakdown.pf)}</span>
                      </div>
                      <div className="flex justify-between px-3 py-1.5">
                        <span className="font-sans text-neutral-600 dark:text-neutral-400">{_t("ESI Contribution")}</span>
                        <span className="text-rose-600 dark:text-rose-400">{formatCurrency(payslipBreakdown.esi)}</span>
                      </div>
                      <div className="flex justify-between px-3 py-1.5">
                        <span className="font-sans text-neutral-600 dark:text-neutral-400">{_t("Income Tax (TDS)")}</span>
                        <span className="text-rose-600 dark:text-rose-400">{formatCurrency(payslipBreakdown.tax)}</span>
                      </div>
                      <div className="flex justify-between px-3 py-1.5">
                        <span className="font-sans text-neutral-600 dark:text-neutral-400">{_t("Other Deductions")}</span>
                        <span className="text-rose-600 dark:text-rose-400">{formatCurrency(payslipBreakdown.other)}</span>
                      </div>
                    </>
                  )}
                  <div className="flex justify-between px-3 py-2 bg-neutral-50 dark:bg-neutral-800/80 font-bold text-neutral-900 dark:text-neutral-100 text-xs">
                    <span className="font-sans uppercase">{_t("Total Deductions")}</span>
                    <span className="text-rose-600 dark:text-rose-400">{formatCurrency(payslipBreakdown.totalDed)}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Net Salary Highlight Banner */}
            <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <span className="text-[10px] uppercase font-bold text-emerald-700 dark:text-emerald-400 tracking-wider block">{_t("Net Take Home Pay")}</span>
                <span className="text-xs text-neutral-600 dark:text-neutral-300 italic">
                  {_t("Amount in words:")} <strong className="text-neutral-900 dark:text-neutral-100 not-italic">{numberToWordsINR(selectedPayslip.net_salary)}</strong>
                </span>
              </div>
              <div className="text-right font-mono text-xl sm:text-2xl font-bold text-emerald-600 dark:text-emerald-400">
                {formatCurrency(selectedPayslip.net_salary)}
              </div>
            </div>

            {/* Verification Footer */}
            <div className="pt-2 border-t border-neutral-200/80 dark:border-neutral-800/80 flex flex-col sm:flex-row items-center justify-between gap-2 text-[10px] text-neutral-500">
              <span>{_t("This is an official computer-generated statement and requires no physical signature.")}</span>
              <span className="font-mono">{_t("Generated:")} {new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</span>
            </div>
          </div>

          <DialogFooter className="mt-2 flex items-center justify-between sm:justify-between w-full">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowPayslipModal(false)}
              className="text-xs h-8 border-neutral-200 dark:border-neutral-800"
            >
              {_t("Close")}
            </Button>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                onClick={() => openDedicatedPayslip(selectedPayslip)}
                className="text-xs h-8 bg-emerald-600 hover:bg-emerald-700 text-white font-medium gap-1.5 shadow-2xs"
              >
                <ExternalLink className="h-3.5 w-3.5" /> {_t("Dedicated PDF / Print Page")}
              </Button>
            </div>
          </DialogFooter>
        </Dialog>
      )}

      {/* ONE-CLICK ASSIGN / CLONE STRUCTURE TO OTHER EMPLOYEES MODAL */}
      {showCloneModal && cloneSource && (
        <Dialog open={showCloneModal} onClose={() => setShowCloneModal(false)} maxWidth="xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Copy className="h-4 w-4 text-sky-500" />
              {_t("Assign Salary Structure to Other Employees")}
            </DialogTitle>
            <DialogDescription>
              {_t("Copy")} <strong>{cloneSource.employee_name}</strong>{_t("'s exact salary structure (")}{formatCurrency(cloneSource.ctc_annual || (parseFloat(cloneSource.net_salary || 0) * 12))}/yr) to selected employees in one click.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCloneSubmit} className="space-y-4">
            {/* Source Package Summary */}
            <div className="p-3 rounded-lg bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200/80 dark:border-sky-800/60 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div>
                <div className="font-semibold text-neutral-900 dark:text-neutral-100">
                  {_t("Source:")} {cloneSource.employee_name} ({cloneSource.emp_code})
                </div>
                <div className="text-[11px] text-neutral-500 mt-0.5">
                  {_t("Monthly Take-Home:")} <strong className="font-mono text-emerald-600 dark:text-emerald-400">{formatCurrency(cloneSource.net_salary)}</strong>
                </div>
              </div>
              <Badge variant="outline" className="font-mono text-[11px] bg-white dark:bg-neutral-900">
                {Array.isArray(cloneSource.breakdown) ? `${cloneSource.breakdown.length} Custom Heads` : _t("Standard Package")}
              </Badge>
            </div>

            {/* Search & Quick Selection Controls */}
            {(() => {
              const assignedIds = new Set(structures.map(st => String(st.employee_id)));
              const candidateEmployees = employees.filter(emp => {
                if (String(emp.id) === String(cloneSource.employee_id)) return false;
                if (cloneOnlyUnassigned && assignedIds.has(String(emp.id))) return false;
                if (cloneSearch.trim()) {
                  const q = cloneSearch.toLowerCase();
                  const name = `${emp.first_name || ''} ${emp.last_name || ''}`.toLowerCase();
                  const code = (emp.emp_code || '').toLowerCase();
                  if (!name.includes(q) && !code.includes(q)) return false;
                }
                return true;
              });

              const allVisibleSelected = candidateEmployees.length > 0 && candidateEmployees.every(e => cloneTargetIds.includes(e.id));

              return (
                <div className="space-y-2.5">
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
                    <div className="relative flex-1">
                      <Search className="h-3.5 w-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <Input
                        placeholder={_t("Search employees by name or code...")}
                        value={cloneSearch}
                        onChange={(e) => setCloneSearch(e.target.value)}
                        className="pl-8 h-8 text-xs"
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant={cloneOnlyUnassigned ? 'default' : 'outline'}
                        size="sm"
                        onClick={() => setCloneOnlyUnassigned(v => !v)}
                        className="h-8 text-[11px] px-2.5"
                      >
                        {_t("Unassigned Only")}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          if (allVisibleSelected) {
                            const visSet = new Set(candidateEmployees.map(e => e.id));
                            setCloneTargetIds(prev => prev.filter(id => !visSet.has(id)));
                          } else {
                            const merged = new Set([...cloneTargetIds, ...candidateEmployees.map(e => e.id)]);
                            setCloneTargetIds(Array.from(merged));
                          }
                        }}
                        className="h-8 text-[11px] px-2.5"
                      >
                        {allVisibleSelected ? _t("Deselect All") : _t("Select All")}
                      </Button>
                    </div>
                  </div>

                  {/* Employee Checklist */}
                  <div className="max-h-64 overflow-y-auto border border-neutral-200/80 dark:border-neutral-800 rounded-lg divide-y divide-neutral-200/60 dark:divide-neutral-800/60">
                    {candidateEmployees.length === 0 ? (
                      <div className="py-8 text-center text-xs text-neutral-400">
                        {_t("No matching employees found.")}
                      </div>
                    ) : (
                      candidateEmployees.map(emp => {
                        const checked = cloneTargetIds.includes(emp.id);
                        const hasExisting = assignedIds.has(String(emp.id));
                        return (
                          <label
                            key={emp.id}
                            className="flex items-center justify-between px-3 py-2 hover:bg-neutral-50 dark:hover:bg-neutral-800/40 cursor-pointer text-xs"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setCloneTargetIds(prev => [...prev, emp.id]);
                                  } else {
                                    setCloneTargetIds(prev => prev.filter(id => id !== emp.id));
                                  }
                                }}
                                className="rounded border-neutral-300 dark:border-neutral-700"
                              />
                              <div className="min-w-0">
                                <div className="font-medium text-neutral-900 dark:text-neutral-100 truncate">
                                  {emp.first_name} {emp.last_name}
                                </div>
                                <div className="text-[10px] text-neutral-400 font-mono">
                                  {emp.emp_code} {emp.designation_name ? `· ${emp.designation_name}` : ''}
                                </div>
                              </div>
                            </div>
                            <span
                              className={`text-[10px] font-medium px-2 py-0.5 rounded-full border shrink-0 ${
                                hasExisting
                                  ? 'border-neutral-200 dark:border-neutral-700 text-neutral-500 bg-neutral-50 dark:bg-neutral-800'
                                  : 'border-amber-200 dark:border-amber-800/60 text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30'
                              }`}
                            >
                              {hasExisting ? 'Will Replace Existing' : 'Unassigned'}
                            </span>
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })()}

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowCloneModal(false)}
                className="text-xs h-8"
              >
                {_t("Cancel")}
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={cloningStructure || cloneTargetIds.length === 0}
                className="text-xs h-8 bg-sky-600 hover:bg-sky-700 text-white font-medium gap-1.5"
              >
                {cloningStructure ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Copy className="h-3.5 w-3.5" />}
                {_t("Assign to")} {cloneTargetIds.length} {_t("Employee")}{cloneTargetIds.length === 1 ? '' : 's'}
              </Button>
            </DialogFooter>
          </form>
        </Dialog>
      )}

      {/* RUN PAYROLL OPTIONS MODAL (WITH LOP & ATTENDANCE RULES) */}
      <Dialog open={showRunModal} onClose={() => setShowRunModal(false)} maxWidth="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Play className="h-4 w-4 text-emerald-500" />
            {_t("Run Payroll for")} {monthName}
          </DialogTitle>
          <DialogDescription>
            {_t("Calculates monthly salaries using structured CTC packages, approved overtime, company holidays, approved leaves, joining/exit proration, and Loss of Pay (LOP).")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-xs">
          {payrollData.length > 0 && (
            <div className="p-3 rounded-lg border border-sky-200 dark:border-sky-800/60 bg-sky-50/70 dark:bg-sky-950/30 text-sky-900 dark:text-sky-200">
              {payrollData.filter(r => r.status === 'Paid').length > 0 ? (
                <>
                  <strong>{payrollData.filter(r => r.status === 'Paid').length}</strong> {_t("already-Paid slip(s) will be preserved unchanged.")}{' '}
                  <strong>{payrollData.filter(r => r.status !== 'Paid').length}</strong> {_t("unpaid/pending record(s) and newly configured staff will be calculated.")}
                </>
              ) : (
                <>
                  <strong>{payrollData.length}</strong> {_t("existing unpaid record(s) and any newly configured staff will be recalculated.")}
                </>
              )}
            </div>
          )}

          <label className="flex items-start gap-2.5 p-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50/60 dark:bg-neutral-900/40 cursor-pointer">
            <input
              type="checkbox"
              checked={strictAttendanceMode}
              onChange={e => setStrictAttendanceMode(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-neutral-300"
            />
            <div>
              <div className="font-semibold text-neutral-900 dark:text-neutral-100">
                {_t("Strict Attendance Mode (Treat unmarked working days as LOP)")}
              </div>
              <div className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                {_t("When unchecked, only marked Absent, Half-Day, Approved Unpaid Leave, and mid-month joining/exit days deduct salary. When checked, any past working day without a Present/Late punch or Holiday/Approved Paid Leave counts as Absent.")}
              </div>
            </div>
          </label>
        </div>

        <DialogFooter className="pt-3 border-t border-neutral-200 dark:border-neutral-800">
          <Button type="button" variant="outline" size="sm" onClick={() => setShowRunModal(false)}>
            {_t("Cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={processing}
            onClick={() => executeRunPayroll(strictAttendanceMode)}
            className="gap-1.5 bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-white dark:text-neutral-900 font-semibold"
          >
            <Play className={`h-3.5 w-3.5 fill-current ${processing ? 'animate-spin' : ''}`} />
            {processing ? _t("Processing...") : _t("Process Payroll")}
          </Button>
        </DialogFooter>
      </Dialog>

      {/* LOCK / UNLOCK PAYROLL PERIOD MODAL */}
      {lockModalOpen && (
        <Dialog open={lockModalOpen} onClose={() => setLockModalOpen(false)} maxWidth="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {lockStatus?.is_locked ? <Unlock className="h-4 w-4 text-amber-600" /> : <Lock className="h-4 w-4 text-blue-600" />}
              {lockStatus?.is_locked ? _t("Unlock Payroll Period") : _t("Lock Payroll Period")} ({monthName})
            </DialogTitle>
            <DialogDescription>
              {lockStatus?.is_locked
                ? _t("Unlocking allows re-running payroll or modifying payment status for this month.")
                : _t("Locking freezes all payslips and prevents accidental recalculation or payment changes until unlocked.")}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleTogglePayrollLock} className="space-y-3 pt-2 text-xs">
            <div>
              <label className="font-medium text-neutral-700 dark:text-neutral-300">
                {lockStatus?.is_locked ? _t("Unlock Reason (audit trail)") : _t("Freeze Note (optional)")}
              </label>
              <Input
                value={lockReason}
                onChange={e => setLockReason(e.target.value)}
                placeholder={lockStatus?.is_locked ? _t("e.g., Arrear adjustment required") : _t("e.g., Finalized & submitted to bank")}
              />
            </div>
            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setLockModalOpen(false)}>{_t("Cancel")}</Button>
              <Button type="submit" size="sm" disabled={togglingLock} className={lockStatus?.is_locked ? 'bg-amber-600 text-white' : 'bg-blue-600 text-white'}>
                {togglingLock ? _t("Updating...") : lockStatus?.is_locked ? _t("Confirm Unlock") : _t("Confirm Lock")}
              </Button>
            </DialogFooter>
          </form>
        </Dialog>
      )}

      {/* SALARY REVISION HISTORY MODAL */}
      {revisionModal && (
        <Dialog open={Boolean(revisionModal)} onClose={() => setRevisionModal(null)} maxWidth="max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <History className="h-4 w-4 text-purple-600" />
              {revisionModal.employee_name} — {_t("Salary Revision History")}
            </DialogTitle>
            <DialogDescription>
              {_t("Chronological timeline of appraisals, promotions, CTC changes, and structure assignments.")}
            </DialogDescription>
          </DialogHeader>
          <div className="pt-2 max-h-[60vh] overflow-y-auto space-y-2.5 text-xs">
            {revisionModal.loading ? (
              <div className="py-10 text-center text-neutral-500">{_t("Loading revision timeline...")}</div>
            ) : revisionModal.rows.length === 0 ? (
              <div className="py-10 text-center text-neutral-500">
                {_t("No salary revisions logged yet. Future CTC edits will be tracked automatically here.")}
              </div>
            ) : (
              revisionModal.rows.map(rev => {
                const pct = parseFloat(rev.increment_percent || 0);
                const diff = parseFloat(rev.increment_amount || 0);
                return (
                  <div key={rev.id} className="p-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/60 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="text-[10px] font-semibold">{rev.revision_type}</Badge>
                        <span className="font-mono text-[11px] text-neutral-500">{rev.effective_date}</span>
                      </div>
                      {Number(rev.previous_ctc_annual) > 0 && (
                        <Badge
                          variant="outline"
                          className={`text-[10px] font-mono ${diff >= 0 ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-rose-50 text-rose-700 border-rose-200'}`}
                        >
                          {diff >= 0 ? '+' : ''}{pct.toFixed(1)}% ({diff >= 0 ? '+' : ''}{formatCurrency(diff)}/yr)
                        </Badge>
                      )}
                    </div>
                    <div className="flex items-center justify-between font-mono text-xs">
                      <span className="text-neutral-500">
                        {Number(rev.previous_ctc_annual) > 0 ? `${_t("Prev CTC:")} ${formatCurrency(rev.previous_ctc_annual)}` : _t("Initial Package")}
                      </span>
                      <span className="font-bold text-neutral-900 dark:text-neutral-100">
                        {_t("New CTC:")} {formatCurrency(rev.new_ctc_annual)} ({formatCurrency(rev.new_monthly_net)}/mo net)
                      </span>
                    </div>
                    {rev.reason && (
                      <div className="text-[11px] text-neutral-600 dark:text-neutral-400">
                        {rev.reason} {rev.revised_by_name ? `• by ${rev.revised_by_name}` : ''}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setRevisionModal(null)}>{_t("Close")}</Button>
          </DialogFooter>
        </Dialog>
      )}
    </div>
  );
};

export default Payroll;
