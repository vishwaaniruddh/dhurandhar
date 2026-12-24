import { useState, useEffect, useCallback, useMemo } from 'react';
import { useHRMS } from '../context/HRMSContext';
import { apiBaseUrl, crmFetch } from '../../../utils/env.js';
import { ERP_ROLE_OPTIONS, APP_OPTIONS } from '../../../utils/roles.js';
import * as XLSX from 'xlsx';
import {
  Upload, FileSpreadsheet, Download, CheckCircle, AlertTriangle,
  XCircle, ChevronRight, RefreshCw, Info, ArrowLeft, Users,
  Clock, Wallet, CalendarRange, CalendarCheck, Laptop, Receipt,
  ClipboardCheck, ShieldCheck, Timer, FileWarning
} from 'lucide-react';
import { Card, CardContent } from '../../../components/ui/card';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { useI18n } from '../../../i18n/I18nContext';

const OP_META = {
  employees: { icon: Users, color: 'text-blue-600 bg-blue-50 border-blue-200 dark:bg-blue-950/40 dark:border-blue-900 dark:text-blue-300' },
  rosters: { icon: CalendarCheck, color: 'text-indigo-600 bg-indigo-50 border-indigo-200 dark:bg-indigo-950/40 dark:border-indigo-900 dark:text-indigo-300' },
  attendance: { icon: Clock, color: 'text-emerald-600 bg-emerald-50 border-emerald-200 dark:bg-emerald-950/40 dark:border-emerald-900 dark:text-emerald-300' },
  overtime: { icon: Timer, color: 'text-amber-600 bg-amber-50 border-amber-200 dark:bg-amber-950/40 dark:border-amber-900 dark:text-amber-300' },
  work_updates: { icon: ClipboardCheck, color: 'text-cyan-600 bg-cyan-50 border-cyan-200 dark:bg-cyan-950/40 dark:border-cyan-900 dark:text-cyan-300' },
  leaves: { icon: CalendarRange, color: 'text-teal-600 bg-teal-50 border-teal-200 dark:bg-teal-950/40 dark:border-teal-900 dark:text-teal-300' },
  salaries: { icon: Wallet, color: 'text-purple-600 bg-purple-50 border-purple-200 dark:bg-purple-950/40 dark:border-purple-900 dark:text-purple-300' },
  expenses: { icon: Receipt, color: 'text-rose-600 bg-rose-50 border-rose-200 dark:bg-rose-950/40 dark:border-rose-900 dark:text-rose-300' },
  holidays: { icon: CalendarRange, color: 'text-orange-600 bg-orange-50 border-orange-200 dark:bg-orange-950/40 dark:border-orange-900 dark:text-orange-300' },
  assets: { icon: Laptop, color: 'text-neutral-700 bg-neutral-100 border-neutral-300 dark:bg-neutral-800 dark:border-neutral-700 dark:text-neutral-200' },
};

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
    joining_date: 'date_of_joining',
    type: 'employment_type',
    bank: 'bank_name',
    account_no: 'account_number',
    ifsc: 'ifsc_code',
    pan: 'pan_number',
    employee: 'emp_code_or_email',
    employee_code: 'emp_code_or_email',
    emp_code: 'emp_code_or_email',
    emp: 'emp_code_or_email',
    shift: 'shift_code_or_name',
    shift_code: 'shift_code_or_name',
    shift_name: 'shift_code_or_name',
    assigned_to: 'assigned_to_emp_code_or_email',
    asset_tag: 'asset_code',
  };
  return aliases[k] || k;
};

const BulkOperations = () => {
  const { t: _t } = useI18n();
  const { toast, tenantId } = useHRMS();

  const [catalog, setCatalog] = useState({ operations: [], references: {} });
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [activeOpKey, setActiveOpKey] = useState(null); // null = directory menu

  // Upload / validation / commit states
  const [dragging, setDragging] = useState(false);
  const [file, setFile] = useState(null);
  const [rawRows, setRawRows] = useState([]);
  const [validationResult, setValidationResult] = useState(null);
  const [commitSummary, setCommitSummary] = useState(null);
  const [validating, setValidating] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [strictAtomic, setStrictAtomic] = useState(true);
  const [filterStatus, setFilterStatus] = useState('all'); // 'all' | 'errors' | 'valid'

  // Employee-only batch login options
  const [createLoginForBatch, setCreateLoginForBatch] = useState(true);
  const [batchUserRole, setBatchUserRole] = useState('Employee');
  const [batchAssignedApps, setBatchAssignedApps] = useState(['hrms']);
  const [sendBatchEmails, setSendBatchEmails] = useState(false);

  const loadCatalog = useCallback(() => {
    setLoadingCatalog(true);
    crmFetch(`${apiBaseUrl}/hrms/bulk?action=catalog&tenant_id=${tenantId}`)
      .then((r) => r.json())
      .then((res) => {
        if (res?.success && res.data) {
          setCatalog(res.data);
        }
      })
      .catch(() => toast.error(_t('Failed to load HRMS Bulk Operations catalog.')))
      .finally(() => setLoadingCatalog(false));
  }, [tenantId, toast, _t]);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  const activeOp = useMemo(
    () => (catalog.operations || []).find((o) => o.key === activeOpKey) || null,
    [catalog.operations, activeOpKey]
  );

  const toggleBatchApp = (appId) => {
    setBatchAssignedApps((prev) =>
      prev.includes(appId) ? prev.filter((a) => a !== appId) : [...prev, appId]
    );
  };

  const resetUploadState = () => {
    setFile(null);
    setRawRows([]);
    setValidationResult(null);
    setCommitSummary(null);
    setFilterStatus('all');
  };

  const downloadExcelTemplate = () => {
    if (!activeOp) return;
    const wb = XLSX.utils.book_new();
    const sheetData = [activeOp.columns, activeOp.sample_row];
    const ws = XLSX.utils.aoa_to_sheet(sheetData);
    ws['!cols'] = activeOp.columns.map((c) => ({ wch: Math.max(18, c.length + 4) }));
    XLSX.utils.book_append_sheet(wb, ws, 'Template');

    // Reference & Rules helper sheet
    const refs = catalog.references || {};
    const refRows = [
      ['STRICT VALIDATION RULES', activeOp.title],
      ...(activeOp.strict_rules || []).map((rule, idx) => [`Rule ${idx + 1}`, rule]),
      [],
      ['ACTIVE SHIFTS (Code | Name | Window | Weekly Offs)'],
      ...(refs.shifts || []).map((s) => [s.code || s.name, s.name, `${String(s.start_time || '').slice(0, 5)}-${String(s.end_time || '').slice(0, 5)}`, s.weekly_offs || 'Sun']),
      [],
      ['ACTIVE OFFICES (Name | Code)'],
      ...(refs.offices || []).map((o) => [o.name, o.code || '']),
      [],
      ['LEAVE TYPES (Name | Default Days | Paid?)'],
      ...(refs.leave_types || []).map((lt) => [lt.name, lt.default_days, Number(lt.is_paid) ? 'Paid' : 'Unpaid']),
      [],
      ['VALID ATTENDANCE STATUSES', (refs.attendance_statuses || []).join(', ')],
      ['VALID EMPLOYMENT TYPES', (refs.employment_types || []).join(', ')],
      ['VALID WEEKDAYS', (refs.weekdays || []).join(', ')],
    ];
    const refWs = XLSX.utils.aoa_to_sheet(refRows);
    refWs['!cols'] = [{ wch: 34 }, { wch: 48 }, { wch: 24 }, { wch: 20 }];
    XLSX.utils.book_append_sheet(wb, refWs, 'Reference_And_Rules');

    XLSX.writeFile(wb, `hrms_${activeOp.key}_template.xlsx`);
    toast.success(_t('Excel template (.xlsx) downloaded with Reference sheet!'));
  };

  const downloadCsvTemplate = () => {
    if (!activeOp) return;
    const esc = (v) => {
      const s = String(v ?? '');
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csv = [
      activeOp.columns.map(esc).join(','),
      activeOp.sample_row.map(esc).join(','),
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `hrms_${activeOp.key}_template.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast.success(_t('CSV template downloaded!'));
  };

  const runServerValidation = useCallback(
    async (rowsToValidate, opKey) => {
      if (!rowsToValidate || rowsToValidate.length === 0) return;
      setValidating(true);
      try {
        const res = await crmFetch(`${apiBaseUrl}/hrms/bulk?action=validate&operation=${opKey}&tenant_id=${tenantId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            operation: opKey,
            rows: rowsToValidate,
            strict_atomic: strictAtomic,
          }),
        });
        const data = await res.json();
        if (data?.success) {
          setValidationResult(data);
          if (data.error_count > 0) {
            toast.error(`Strict validation found ${data.error_count} row error(s). Review before committing.`);
          } else {
            toast.success(`All ${data.valid_count} row(s) passed strict validation!`);
          }
        } else {
          toast.error(data?.error || _t('Server validation failed.'));
        }
      } catch {
        toast.error(_t('Network error validating file.'));
      } finally {
        setValidating(false);
      }
    },
    [tenantId, strictAtomic, toast, _t]
  );

  const processFile = (fileObject) => {
    if (!activeOp) return;
    setFile(fileObject);
    setCommitSummary(null);
    setValidationResult(null);

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target.result);
        const workbook = XLSX.read(data, { type: 'array' });
        const sheetName = workbook.SheetNames[0];
        const sheet = workbook.Sheets[sheetName];
        const jsonRows = XLSX.utils.sheet_to_json(sheet, { defval: '', raw: false });

        if (jsonRows.length === 0) {
          toast.error(_t('The uploaded file contains no data rows.'));
          return;
        }

        const normalizedRows = jsonRows.map((row, idx) => {
          const out = { _rowNum: idx + 2 };
          Object.keys(row).forEach((k) => {
            const normKey = normalizeHeaderKey(k);
            if (normKey) out[normKey] = String(row[k] ?? '').trim();
          });
          return out;
        });

        setRawRows(normalizedRows);
        void runServerValidation(normalizedRows, activeOp.key);
      } catch {
        toast.error(_t('Failed to read Excel/CSV file. Please verify the file format.'));
      }
    };
    reader.readAsArrayBuffer(fileObject);
  };

  const handleDrag = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') setDragging(true);
    else if (e.type === 'dragleave') setDragging(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const f = e.dataTransfer.files[0];
      const ext = f.name.split('.').pop().toLowerCase();
      if (['csv', 'xlsx', 'xls'].includes(ext)) processFile(f);
      else toast.error(_t('Unsupported file type. Upload .xlsx, .xls, or .csv.'));
    }
  };

  const handleFileInput = (e) => {
    if (e.target.files && e.target.files[0]) {
      processFile(e.target.files[0]);
    }
  };

  const handleCommit = async () => {
    if (!activeOp || rawRows.length === 0) return;
    setCommitting(true);
    try {
      const res = await crmFetch(`${apiBaseUrl}/hrms/bulk?action=commit&operation=${activeOp.key}&tenant_id=${tenantId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: activeOp.key,
          rows: rawRows,
          strict_atomic: strictAtomic,
          create_login: createLoginForBatch,
          user_role: batchUserRole,
          assigned_apps: batchAssignedApps.length > 0 ? batchAssignedApps : ['hrms'],
          send_welcome_emails: sendBatchEmails,
        }),
      });
      const data = await res.json();
      if (data?.success) {
        toast.success(data.message || _t('Bulk operation committed successfully!'));
        setCommitSummary(data);
        setValidationResult(data);
        setFile(null);
        setRawRows([]);
      } else {
        toast.error(data?.error || _t('Bulk commit blocked due to validation errors.'));
        if (data?.rows) setValidationResult(data);
      }
    } catch {
      toast.error(_t('Network or server error during commit.'));
    } finally {
      setCommitting(false);
    }
  };

  const exportValidationReport = () => {
    if (!validationResult?.rows?.length || !activeOp) return;
    const wb = XLSX.utils.book_new();
    const reportRows = validationResult.rows.map((r, i) => ({
      Row: r.row_num,
      Status: r.valid ? 'VALID' : 'ERROR',
      Summary: r.summary,
      Errors: (r.errors || []).join(' | '),
      Warnings: (r.warnings || []).join(' | '),
      ...(rawRows[i] || {}),
    }));
    const ws = XLSX.utils.json_to_sheet(reportRows);
    XLSX.utils.book_append_sheet(wb, ws, 'Validation_Report');
    XLSX.writeFile(wb, `hrms_${activeOp.key}_validation_report.xlsx`);
    toast.success(_t('Validation report exported to Excel!'));
  };

  const displayedRows = useMemo(() => {
    const list = validationResult?.rows || [];
    if (filterStatus === 'errors') return list.filter((r) => !r.valid);
    if (filterStatus === 'valid') return list.filter((r) => r.valid);
    return list;
  }, [validationResult, filterStatus]);

  // Directory Hub View
  if (!activeOp) {
    return (
      <div className="space-y-6 pb-12 animate-in fade-in-50">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
              <FileSpreadsheet className="h-5 w-5 text-blue-600" />
              {_t('HRMS Bulk Operations & Excel Hub')}
            </h2>
            <p className="text-xs text-neutral-500 mt-1">
              {_t('Download strict Excel templates with live organization references, run pre-commit dry-run checks, and apply atomic updates across every HRMS module.')}
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={loadCatalog} disabled={loadingCatalog} className="h-8 text-xs">
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loadingCatalog ? 'animate-spin' : ''}`} />
            {_t('Refresh Catalog')}
          </Button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {(catalog.operations || []).map((op) => {
            const meta = OP_META[op.key] || OP_META.employees;
            const Icon = meta.icon;
            return (
              <Card
                key={op.key}
                onClick={() => {
                  resetUploadState();
                  setActiveOpKey(op.key);
                }}
                className="border border-neutral-200/80 dark:border-neutral-800 shadow-2xs hover:shadow-md hover:border-neutral-400 dark:hover:border-neutral-600 transition-all cursor-pointer group"
              >
                <CardContent className="p-5 flex flex-col justify-between h-full space-y-4">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <div className={`w-10 h-10 rounded-lg border flex items-center justify-center ${meta.color}`}>
                        <Icon size={20} />
                      </div>
                      <Badge variant="outline" className="text-[10px] font-semibold">
                        {op.module}
                      </Badge>
                    </div>
                    <div>
                      <h4 className="text-sm font-semibold text-neutral-900 dark:text-white">
                        {_t(op.title)}
                      </h4>
                      <p className="text-xs text-neutral-500 mt-1.5 leading-relaxed">
                        {_t(op.description)}
                      </p>
                    </div>
                  </div>
                  <div className="pt-3 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-between text-xs font-semibold text-neutral-900 dark:text-white group-hover:translate-x-0.5 transition-transform">
                    <span>{_t('Open Excel Importer')}</span>
                    <ChevronRight size={14} />
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>
    );
  }

  const validCount = Number(validationResult?.valid_count || 0);
  const errorCount = Number(validationResult?.error_count || 0);
  const totalCount = Number(validationResult?.total_rows || 0);

  return (
    <div className="space-y-5 pb-12 animate-in fade-in-50">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setActiveOpKey(null);
                resetUploadState();
              }}
              className="h-8 gap-1.5 text-xs"
            >
              <ArrowLeft size={13} />
              {_t('All Operations')}
            </Button>
            <h2 className="text-xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
              {_t(activeOp.title)}
            </h2>
            <Badge variant="outline" className="text-[11px]">{activeOp.module}</Badge>
          </div>
          <p className="text-xs text-neutral-500 mt-1">{_t(activeOp.description)}</p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button variant="outline" size="sm" onClick={downloadCsvTemplate} className="gap-1.5 text-xs">
            <Download size={13} />
            {_t('CSV Template')}
          </Button>
          <Button size="sm" onClick={downloadExcelTemplate} className="gap-1.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white">
            <FileSpreadsheet size={13} />
            {_t('Download Excel (.xlsx) Template')}
          </Button>
        </div>
      </div>

      {/* Strict Policy & Columns Card */}
      <Card className="border border-blue-200/80 dark:border-blue-900/50 bg-blue-50/40 dark:bg-blue-950/20">
        <CardContent className="p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-bold text-blue-900 dark:text-blue-200">
            <ShieldCheck size={15} className="text-blue-600" />
            {_t('Strict Server-Side Validation Rules')}
          </div>
          <ul className="grid grid-cols-1 md:grid-cols-2 gap-1.5 text-xs text-blue-900/80 dark:text-blue-200/80">
            {(activeOp.strict_rules || []).map((rule, i) => (
              <li key={i} className="flex items-start gap-1.5">
                <span className="font-bold">•</span>
                <span>{rule}</span>
              </li>
            ))}
          </ul>
          <div className="text-[11px] text-neutral-600 dark:text-neutral-300 pt-1 border-t border-blue-200/60 dark:border-blue-900/40">
            <span className="font-semibold">{_t('Expected Columns')}: </span>
            <span className="font-mono">{(activeOp.columns || []).join(', ')}</span>
          </div>
        </CardContent>
      </Card>

      {/* Upload Dropzone Card */}
      <Card className="border border-neutral-200/80 dark:border-neutral-800">
        <CardContent className="p-6 space-y-4">
          {!file ? (
            <div
              onDragEnter={handleDrag}
              onDragOver={handleDrag}
              onDragLeave={handleDrag}
              onDrop={handleDrop}
              className={`relative border-2 border-dashed rounded-xl p-10 flex flex-col items-center justify-center text-center transition-all ${
                dragging
                  ? 'border-blue-500 bg-blue-50/40 dark:bg-blue-950/20'
                  : 'border-neutral-300 dark:border-neutral-700 hover:border-neutral-400'
              }`}
            >
              <div className="w-12 h-12 rounded-xl bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center text-neutral-700 dark:text-neutral-300 mb-3 border border-neutral-200 dark:border-neutral-700">
                <Upload size={22} />
              </div>
              <h4 className="text-sm font-semibold text-neutral-900 dark:text-white">
                {_t('Upload Excel (.xlsx, .xls) or CSV File')}
              </h4>
              <p className="text-xs text-neutral-500 mt-1 max-w-md">
                {_t('Drag & drop or browse. Uploaded rows are immediately run through strict server-side dry-run validation before anything is saved.')}
              </p>
              <div className="mt-4">
                <label className="cursor-pointer inline-flex items-center gap-2 px-4 py-2 bg-neutral-900 hover:bg-neutral-800 dark:bg-white dark:text-neutral-900 text-white text-xs font-semibold rounded-lg shadow-xs">
                  <FileSpreadsheet size={14} />
                  <span>{_t('Choose Excel / CSV File')}</span>
                  <input type="file" accept=".csv,.xlsx,.xls" className="hidden" onChange={handleFileInput} />
                </label>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
                  <FileSpreadsheet size={20} />
                </div>
                <div>
                  <p className="text-sm font-semibold text-neutral-900 dark:text-white">{file.name}</p>
                  <p className="text-[11px] text-neutral-500">
                    {(file.size / 1024).toFixed(1)} KB · {rawRows.length} {_t('row(s) parsed')}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void runServerValidation(rawRows, activeOp.key)}
                  disabled={validating}
                  className="text-xs h-8"
                >
                  <RefreshCw size={13} className={`mr-1.5 ${validating ? 'animate-spin' : ''}`} />
                  {validating ? _t('Validating...') : _t('Re-Validate')}
                </Button>
                <Button size="sm" variant="outline" onClick={resetUploadState} className="text-xs h-8">
                  {_t('Change File')}
                </Button>
              </div>
            </div>
          )}

          {/* Employee Login Options */}
          {activeOp.key === 'employees' && rawRows.length > 0 && (
            <div className="p-4 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/50 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={createLoginForBatch}
                    onChange={(e) => setCreateLoginForBatch(e.target.checked)}
                    className="h-4 w-4 accent-blue-600"
                  />
                  {_t('Automatically provision ERP login accounts for imported employees')}
                </label>
                {createLoginForBatch && (
                  <label className="flex items-center gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={sendBatchEmails}
                      onChange={(e) => setSendBatchEmails(e.target.checked)}
                      className="h-4 w-4 accent-blue-600"
                    />
                    {_t('Send welcome credential emails')}
                  </label>
                )}
              </div>
              {createLoginForBatch && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block font-medium mb-1">{_t('Default Role')}</label>
                    <select
                      value={batchUserRole}
                      onChange={(e) => setBatchUserRole(e.target.value)}
                      className="w-full h-8 px-2 rounded-md border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-950"
                    >
                      {(ERP_ROLE_OPTIONS || ['Employee', 'Sales Associate', 'Manager', 'Admin']).map((r) => {
                        const val = typeof r === 'string' ? r : r.value;
                        const lbl = typeof r === 'string' ? r : r.label;
                        return <option key={val} value={val}>{lbl}</option>;
                      })}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium mb-1">{_t('Default Assigned Apps')}</label>
                    <div className="flex flex-wrap gap-1.5">
                      {(APP_OPTIONS || []).map((a) => {
                        const id = typeof a === 'string' ? a : a.id;
                        const lbl = typeof a === 'string' ? a : a.label;
                        const active = batchAssignedApps.includes(id);
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => toggleBatchApp(id)}
                            className={`px-2.5 py-1 rounded text-[11px] font-semibold border cursor-pointer ${
                              active ? 'bg-neutral-900 text-white border-neutral-900 dark:bg-white dark:text-neutral-900' : 'bg-white text-neutral-600 border-neutral-200 dark:bg-neutral-950 dark:text-neutral-400'
                            }`}
                          >
                            {lbl}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Validation Summary & Strict Atomic Bar */}
          {validationResult && (
            <div className="space-y-4 pt-2 border-t border-neutral-200 dark:border-neutral-800">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Card className="bg-neutral-50 dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800">
                  <CardContent className="p-3.5 flex items-center justify-between">
                    <span className="text-xs font-medium text-neutral-500">{_t('Total Rows')}</span>
                    <span className="text-lg font-bold">{totalCount}</span>
                  </CardContent>
                </Card>
                <Card className="bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900">
                  <CardContent className="p-3.5 flex items-center justify-between">
                    <span className="text-xs font-medium text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                      <CheckCircle size={14} /> {_t('Passed Strict Check')}
                    </span>
                    <span className="text-lg font-bold text-emerald-700 dark:text-emerald-300">{validCount}</span>
                  </CardContent>
                </Card>
                <Card className={`${errorCount > 0 ? 'bg-rose-50/80 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900' : 'bg-neutral-50 dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800'}`}>
                  <CardContent className="p-3.5 flex items-center justify-between">
                    <span className={`text-xs font-medium flex items-center gap-1.5 ${errorCount > 0 ? 'text-rose-700 dark:text-rose-300' : 'text-neutral-500'}`}>
                      <XCircle size={14} /> {_t('Blocked / Errors')}
                    </span>
                    <span className={`text-lg font-bold ${errorCount > 0 ? 'text-rose-700 dark:text-rose-300' : ''}`}>{errorCount}</span>
                  </CardContent>
                </Card>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 flex-wrap">
                  {[
                    { k: 'all', l: `All (${totalCount})` },
                    { k: 'errors', l: `Errors (${errorCount})` },
                    { k: 'valid', l: `Valid (${validCount})` },
                  ].map((tab) => (
                    <Button
                      key={tab.k}
                      size="sm"
                      variant={filterStatus === tab.k ? 'default' : 'outline'}
                      className="h-7 text-xs"
                      onClick={() => setFilterStatus(tab.k)}
                    >
                      {tab.l}
                    </Button>
                  ))}
                  {rawRows.length > 0 && (
                    <Button size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={exportValidationReport}>
                      <FileWarning size={12} /> {_t('Export Report (.xlsx)')}
                    </Button>
                  )}
                </div>

                {rawRows.length > 0 && (
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-1.5 text-xs font-medium cursor-pointer" title={_t('Block entire import if even 1 row fails validation')}>
                      <input
                        type="checkbox"
                        checked={strictAtomic}
                        onChange={(e) => setStrictAtomic(e.target.checked)}
                        className="h-4 w-4 accent-blue-600"
                      />
                      <span>{_t('Strict All-or-Nothing')}</span>
                    </label>
                    <Button
                      size="sm"
                      onClick={handleCommit}
                      disabled={committing || validating || validCount === 0 || (strictAtomic && errorCount > 0)}
                      className="bg-neutral-900 hover:bg-neutral-800 dark:bg-white dark:text-neutral-900 text-white text-xs font-semibold h-8"
                    >
                      {committing ? _t('Committing...') : strictAtomic && errorCount > 0 ? _t('Fix Errors to Commit') : `Commit ${validCount} Valid Row(s)`}
                    </Button>
                  </div>
                )}
              </div>

              {/* Row Validation Table */}
              <div className="overflow-x-auto border border-neutral-200 dark:border-neutral-800 rounded-xl max-h-[420px]">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-neutral-50 dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 sticky top-0">
                    <tr>
                      <th className="py-2.5 px-3 font-semibold">{_t('Row')}</th>
                      <th className="py-2.5 px-3 font-semibold">{_t('Status')}</th>
                      <th className="py-2.5 px-3 font-semibold">{_t('Record Summary')}</th>
                      <th className="py-2.5 px-3 font-semibold">{_t('Validation Diagnostics')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                    {displayedRows.map((row) => (
                      <tr key={row.row_num} className={row.valid ? '' : 'bg-rose-50/40 dark:bg-rose-950/10'}>
                        <td className="py-2 px-3 font-mono text-neutral-500">#{row.row_num}</td>
                        <td className="py-2 px-3">
                          {row.valid ? (
                            <Badge className="bg-emerald-100 text-emerald-700 border-emerald-200 text-[10px]">VALID</Badge>
                          ) : (
                            <Badge className="bg-rose-100 text-rose-700 border-rose-200 text-[10px]">ERROR</Badge>
                          )}
                        </td>
                        <td className="py-2 px-3 font-medium text-neutral-800 dark:text-neutral-200">{row.summary || '—'}</td>
                        <td className="py-2 px-3">
                          {row.errors?.length > 0 ? (
                            <div className="text-rose-600 dark:text-rose-400 space-y-0.5">
                              {row.errors.map((err, i) => <div key={i}>• {err}</div>)}
                            </div>
                          ) : row.warnings?.length > 0 ? (
                            <div className="text-amber-600 dark:text-amber-400 space-y-0.5">
                              {row.warnings.map((w, i) => <div key={i}>⚠ {w}</div>)}
                            </div>
                          ) : (
                            <span className="text-emerald-600 dark:text-emerald-400">{_t('Ready to import')}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Commit Result Banner */}
          {commitSummary && (
            <div className="p-4 rounded-xl border border-emerald-300 bg-emerald-50/80 dark:border-emerald-800 dark:bg-emerald-950/30 space-y-1 text-xs text-emerald-900 dark:text-emerald-200">
              <div className="font-bold flex items-center gap-2 text-sm">
                <CheckCircle size={16} className="text-emerald-600" />
                {commitSummary.message}
              </div>
              <div>
                Inserted: <strong>{commitSummary.inserted}</strong> · Updated: <strong>{commitSummary.updated}</strong>
                {activeOp.key === 'employees' ? ` · Logins Created: ${commitSummary.users_created || 0}` : ''}
              </div>
              {commitSummary.warnings?.length > 0 && (
                <div className="text-amber-700 pt-1">
                  {commitSummary.warnings.map((w, idx) => <div key={idx}>• {w}</div>)}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

export default BulkOperations;
