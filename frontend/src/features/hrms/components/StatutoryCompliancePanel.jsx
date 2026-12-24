import { useState, useEffect, useCallback } from 'react';
import {
  ShieldCheck, Download, RefreshCw, Save, Edit3, Calculator, CheckCircle2, FileSpreadsheet
} from 'lucide-react';
import { apiBaseUrl } from '../../../utils/env.js';
import { Card, CardContent } from '../../../components/ui/card';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Select } from '../../../components/ui/select';
import { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '../../../components/ui/dialog';

const formatCurrency = (val) => {
  const num = parseFloat(val) || 0;
  return '₹' + num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

const StatutoryCompliancePanel = ({
  tenantId,
  isHRMSAdmin,
  selectedMonth,
  selectedYear,
  toast,
  _t,
}) => {
  const [subTab, setSubTab] = useState(isHRMSAdmin ? 'challans' : 'declarations');
  const [loading, setLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);

  const [settings, setSettings] = useState({
    pf_enabled: 1,
    pf_employee_rate: 12,
    pf_employer_rate: 12,
    pf_wage_ceiling: 15000,
    pf_cap_at_ceiling: 1,
    esi_enabled: 1,
    esi_employee_rate: 0.75,
    esi_employer_rate: 3.25,
    esi_wage_limit: 21000,
    pt_enabled: 1,
    pt_state: 'Maharashtra',
    pt_slabs: [],
    tds_enabled: 1,
    default_tax_regime: 'new',
    financial_year: '2026-27',
  });
  const [ptPresets, setPtPresets] = useState({});
  const [declarations, setDeclarations] = useState([]);
  const [challanReport, setChallanReport] = useState({ totals: {}, rows: [] });

  // Tax Calculator What-If Comparison
  const [calcInput, setCalcInput] = useState({
    annual_gross: '1200000',
    sec_80c: '150000',
    sec_80d: '25000',
    hra_exemption_annual: '0',
    other_exemptions_annual: '0',
    emp_pf_annual: '21600',
  });
  const [calcResult, setCalcResult] = useState(null);

  // Edit Declaration Modal
  const [declModal, setDeclModal] = useState(null);
  const [declForm, setDeclForm] = useState({
    employee_id: '',
    employee_name: '',
    tax_regime: 'new',
    pan_number: '',
    uan_number: '',
    esic_number: '',
    pf_applicable: 1,
    esi_applicable: 1,
    pt_applicable: 1,
    pf_restrict_to_ceiling: '',
    sec_80c: 0,
    sec_80d: 0,
    hra_exemption_annual: 0,
    other_exemptions_annual: 0,
    previous_employer_taxable: 0,
    previous_employer_tds: 0,
    tds_override_monthly: '',
  });
  const [savingDecl, setSavingDecl] = useState(false);

  const fetchAll = useCallback(() => {
    setLoading(true);
    const reqs = [
      fetch(`${apiBaseUrl}/hrms/statutory?tenant_id=${tenantId}${isHRMSAdmin ? '' : '&ess=1'}`).then(r => r.json()),
    ];
    if (isHRMSAdmin) {
      reqs.push(
        fetch(`${apiBaseUrl}/hrms/statutory?action=compliance_report&tenant_id=${tenantId}&month=${selectedMonth}&year=${selectedYear}`).then(r => r.json())
      );
    }

    Promise.all(reqs)
      .then(([declRes, repRes]) => {
        if (declRes?.success) {
          setDeclarations(declRes.data || []);
          if (declRes.settings) setSettings(declRes.settings);
          if (declRes.pt_presets) setPtPresets(declRes.pt_presets);
        }
        if (repRes?.success && repRes.data) {
          setChallanReport({ totals: repRes.data.totals || {}, rows: repRes.data.rows || [] });
        }
      })
      .catch(() => toast.error(_t("Unable to load statutory compliance data.")))
      .finally(() => setLoading(false));
  }, [tenantId, isHRMSAdmin, selectedMonth, selectedYear, toast, _t]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const runTaxComparator = useCallback(() => {
    const qs = new URLSearchParams({
      action: 'tax_calculator',
      tenant_id: String(tenantId || 1),
      ...calcInput,
    });
    fetch(`${apiBaseUrl}/hrms/statutory?${qs.toString()}`)
      .then(r => r.json())
      .then(res => {
        if (res.success) setCalcResult(res.data);
      })
      .catch(() => {});
  }, [tenantId, calcInput]);

  useEffect(() => {
    if (subTab === 'calculator') runTaxComparator();
  }, [subTab, runTaxComparator]);

  const handleSaveSettings = (e) => {
    e.preventDefault();
    setSavingSettings(true);
    fetch(`${apiBaseUrl}/hrms/statutory?action=settings&tenant_id=${tenantId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...settings, tenant_id: tenantId }),
    })
      .then(r => r.json())
      .then(res => {
        if (res.success) {
          if (res.data) setSettings(res.data);
          toast.success(_t("Statutory PF, ESIC, PT & TDS rules saved."));
          fetchAll();
        } else {
          toast.error(res.error || _t("Could not save statutory settings."));
        }
      })
      .catch(() => toast.error(_t("Network error saving statutory rules.")))
      .finally(() => setSavingSettings(false));
  };

  const openDeclModal = (row) => {
    setDeclForm({
      employee_id: row.employee_id,
      employee_name: row.employee_name,
      tax_regime: row.tax_regime || settings.default_tax_regime || 'new',
      pan_number: row.pan_number || '',
      uan_number: row.uan_number || '',
      esic_number: row.esic_number || '',
      pf_applicable: Number(row.pf_applicable ?? 1),
      esi_applicable: Number(row.esi_applicable ?? 1),
      pt_applicable: Number(row.pt_applicable ?? 1),
      pf_restrict_to_ceiling: row.pf_restrict_to_ceiling === null || row.pf_restrict_to_ceiling === undefined ? '' : String(row.pf_restrict_to_ceiling),
      sec_80c: Number(row.sec_80c ?? 0),
      sec_80d: Number(row.sec_80d ?? 0),
      hra_exemption_annual: Number(row.hra_exemption_annual ?? 0),
      other_exemptions_annual: Number(row.other_exemptions_annual ?? 0),
      previous_employer_taxable: Number(row.previous_employer_taxable ?? 0),
      previous_employer_tds: Number(row.previous_employer_tds ?? 0),
      tds_override_monthly: row.tds_override_monthly ?? '',
    });
    setDeclModal(row);
  };

  const handleSaveDeclaration = (e) => {
    e.preventDefault();
    setSavingDecl(true);
    fetch(`${apiBaseUrl}/hrms/statutory?tenant_id=${tenantId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...declForm,
        financial_year: settings.financial_year || '2026-27',
        pf_restrict_to_ceiling: declForm.pf_restrict_to_ceiling === '' ? null : Number(declForm.pf_restrict_to_ceiling),
        tds_override_monthly: declForm.tds_override_monthly === '' ? null : Number(declForm.tds_override_monthly),
        tenant_id: tenantId,
      }),
    })
      .then(r => r.json())
      .then(res => {
        if (res.success) {
          toast.success(res.message || _t("Tax declaration updated."));
          setDeclModal(null);
          fetchAll();
        } else {
          toast.error(res.error || _t("Could not save tax declaration."));
        }
      })
      .catch(() => toast.error(_t("Network error saving declaration.")))
      .finally(() => setSavingDecl(false));
  };

  const exportChallanCsv = (kind) => {
    const rows = challanReport.rows || [];
    if (rows.length === 0) {
      toast.error(_t("No processed payroll runs for this period. Run Payroll first."));
      return;
    }
    let headers = [];
    let body = [];
    if (kind === 'pf') {
      headers = ['Emp Code', 'Employee Name', 'UAN Number', 'Gross Salary', 'PF Employee (EE)', 'PF Employer (ER)', 'Total EPF'];
      body = rows.map(r => [r.emp_code || '', r.employee_name, r.uan_number || '', r.gross_salary, r.pf_employee, r.pf_employer, (Number(r.pf_employee || 0) + Number(r.pf_employer || 0)).toFixed(2)]);
    } else if (kind === 'esi') {
      headers = ['Emp Code', 'Employee Name', 'ESIC IP Number', 'Gross Salary', 'ESI Employee (0.75%)', 'ESI Employer (3.25%)', 'Total ESIC'];
      body = rows.map(r => [r.emp_code || '', r.employee_name, r.esic_number || '', r.gross_salary, r.esi_employee, r.esi_employer, (Number(r.esi_employee || 0) + Number(r.esi_employer || 0)).toFixed(2)]);
    } else {
      headers = ['Emp Code', 'Employee Name', 'PAN', 'Regime', 'Gross Salary', 'PT', 'TDS'];
      body = rows.map(r => [r.emp_code || '', r.employee_name, r.pan_number || '', (r.tax_regime_used || 'new').toUpperCase(), r.gross_salary, r.pt_tax, r.tds_tax]);
    }
    const csv = [headers.join(','), ...body.map(line => line.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `statutory_${kind}_${selectedYear}_${selectedMonth}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(_t("Compliance CSV exported."));
  };

  const totals = challanReport.totals || {};

  return (
    <div className="space-y-4">
      {/* Sub-navigation + Refresh */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center bg-neutral-100 dark:bg-neutral-800 p-1 rounded-lg border border-neutral-200 dark:border-neutral-700 flex-wrap">
          {isHRMSAdmin && (
            <button
              type="button"
              onClick={() => setSubTab('challans')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
                subTab === 'challans' ? 'bg-white dark:bg-neutral-900 font-semibold shadow-2xs text-neutral-900 dark:text-white' : 'text-neutral-500'
              }`}
            >
              {_t("Monthly Challans & Returns")}
            </button>
          )}
          <button
            type="button"
            onClick={() => setSubTab('declarations')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
              subTab === 'declarations' ? 'bg-white dark:bg-neutral-900 font-semibold shadow-2xs text-neutral-900 dark:text-white' : 'text-neutral-500'
            }`}
          >
            {isHRMSAdmin ? _t("IT Declarations & Statutory IDs") : _t("My Tax Regime & Declarations")}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('calculator')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
              subTab === 'calculator' ? 'bg-white dark:bg-neutral-900 font-semibold shadow-2xs text-neutral-900 dark:text-white' : 'text-neutral-500'
            }`}
          >
            {_t("New vs Old Regime Estimator")}
          </button>
          {isHRMSAdmin && (
            <button
              type="button"
              onClick={() => setSubTab('rules')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
                subTab === 'rules' ? 'bg-white dark:bg-neutral-900 font-semibold shadow-2xs text-neutral-900 dark:text-white' : 'text-neutral-500'
              }`}
            >
              {_t("PF / ESIC / PT / TDS Rules")}
            </button>
          )}
        </div>

        <Button type="button" variant="outline" size="sm" onClick={fetchAll} className="h-8 text-xs gap-1.5">
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          {_t("Refresh")}
        </Button>
      </div>

      {/* SUBTAB 1: MONTHLY CHALLANS (PF ECR / ESIC / PT / TDS) */}
      {subTab === 'challans' && isHRMSAdmin && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900">
              <CardContent className="p-4 space-y-1">
                <div className="flex items-center justify-between text-xs text-neutral-500">
                  <span>{_t("EPF Challan (EE + ER)")}</span>
                  <button type="button" onClick={() => exportChallanCsv('pf')} className="text-blue-600 hover:underline text-[11px] flex items-center gap-1">
                    <Download className="h-3 w-3" /> ECR CSV
                  </button>
                </div>
                <div className="text-xl font-bold font-mono text-neutral-900 dark:text-neutral-100">
                  {formatCurrency((totals.pf_employee_total || 0) + (totals.pf_employer_total || 0))}
                </div>
                <div className="text-[11px] text-neutral-500">
                  EE: {formatCurrency(totals.pf_employee_total)} • ER: {formatCurrency(totals.pf_employer_total)}
                </div>
              </CardContent>
            </Card>

            <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900">
              <CardContent className="p-4 space-y-1">
                <div className="flex items-center justify-between text-xs text-neutral-500">
                  <span>{_t("ESIC Return (0.75% + 3.25%)")}</span>
                  <button type="button" onClick={() => exportChallanCsv('esi')} className="text-blue-600 hover:underline text-[11px] flex items-center gap-1">
                    <Download className="h-3 w-3" /> CSV
                  </button>
                </div>
                <div className="text-xl font-bold font-mono text-neutral-900 dark:text-neutral-100">
                  {formatCurrency((totals.esi_employee_total || 0) + (totals.esi_employer_total || 0))}
                </div>
                <div className="text-[11px] text-neutral-500">
                  EE: {formatCurrency(totals.esi_employee_total)} • ER: {formatCurrency(totals.esi_employer_total)}
                </div>
              </CardContent>
            </Card>

            <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900">
              <CardContent className="p-4 space-y-1">
                <div className="flex items-center justify-between text-xs text-neutral-500">
                  <span>{_t("Professional Tax")} ({settings.pt_state})</span>
                  <button type="button" onClick={() => exportChallanCsv('tax')} className="text-blue-600 hover:underline text-[11px] flex items-center gap-1">
                    <Download className="h-3 w-3" /> CSV
                  </button>
                </div>
                <div className="text-xl font-bold font-mono text-neutral-900 dark:text-neutral-100">
                  {formatCurrency(totals.pt_total || 0)}
                </div>
                <div className="text-[11px] text-neutral-500">{totals.employees_count || 0} {_t("payroll slips")}</div>
              </CardContent>
            </Card>

            <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900">
              <CardContent className="p-4 space-y-1">
                <div className="flex items-center justify-between text-xs text-neutral-500">
                  <span>{_t("TDS (Sec 192 / Form 24Q)")}</span>
                  <Badge variant="outline" className="text-[10px] font-mono">FY {settings.financial_year}</Badge>
                </div>
                <div className="text-xl font-bold font-mono text-rose-600 dark:text-rose-400">
                  {formatCurrency(totals.tds_total || 0)}
                </div>
                <div className="text-[11px] text-neutral-500">{_t("Monthly Income Tax withheld")}</div>
              </CardContent>
            </Card>
          </div>

          <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden">
            {challanReport.rows.length === 0 ? (
              <div className="p-10 text-center text-xs text-neutral-500">
                {_t("No payroll records processed for")} {selectedMonth}/{selectedYear}. {_t("Run Monthly Payroll to compute statutory challans.")}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/60 text-[11px] uppercase tracking-wider text-neutral-500">
                      <th className="py-2.5 px-3">{_t("Employee")}</th>
                      <th className="py-2.5 px-3">{_t("PAN / UAN / ESIC")}</th>
                      <th className="py-2.5 px-3 text-right">{_t("Gross")}</th>
                      <th className="py-2.5 px-3 text-right">{_t("PF (EE / ER)")}</th>
                      <th className="py-2.5 px-3 text-right">{_t("ESIC (EE / ER)")}</th>
                      <th className="py-2.5 px-3 text-right">{_t("PT")}</th>
                      <th className="py-2.5 px-3 text-right">{_t("TDS")}</th>
                      <th className="py-2.5 px-3">{_t("Regime")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800/80">
                    {challanReport.rows.map(r => (
                      <tr key={r.id} className="hover:bg-neutral-50/60 dark:hover:bg-neutral-800/30">
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-neutral-900 dark:text-neutral-100">{r.employee_name}</div>
                          <div className="text-[11px] text-neutral-500 font-mono">{r.emp_code || '—'}</div>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[10px] text-neutral-500 space-y-0.5">
                          <div>PAN: {r.pan_number || '—'}</div>
                          <div>UAN: {r.uan_number || '—'} • IP: {r.esic_number || '—'}</div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono">{formatCurrency(r.gross_salary)}</td>
                        <td className="py-2.5 px-3 text-right font-mono">
                          <div>{formatCurrency(r.pf_employee)}</div>
                          <div className="text-[10px] text-neutral-400">ER: {formatCurrency(r.pf_employer)}</div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono">
                          <div>{formatCurrency(r.esi_employee)}</div>
                          <div className="text-[10px] text-neutral-400">ER: {formatCurrency(r.esi_employer)}</div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono">{formatCurrency(r.pt_tax)}</td>
                        <td className="py-2.5 px-3 text-right font-mono font-semibold text-rose-600 dark:text-rose-400">{formatCurrency(r.tds_tax)}</td>
                        <td className="py-2.5 px-3">
                          <Badge variant="outline" className="text-[10px] uppercase">
                            {r.tax_regime_used || settings.default_tax_regime || 'new'}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* SUBTAB 2: EMPLOYEE IT DECLARATIONS & STATUTORY APPLICABILITY */}
      {subTab === 'declarations' && (
        <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/60 text-[11px] uppercase tracking-wider text-neutral-500">
                  <th className="py-2.5 px-3">{_t("Employee")}</th>
                  <th className="py-2.5 px-3">{_t("Regime & PAN")}</th>
                  <th className="py-2.5 px-3">{_t("PF / ESI / PT Flags")}</th>
                  <th className="py-2.5 px-3 text-right">{_t("Old-Regime Exemptions")}</th>
                  <th className="py-2.5 px-3 text-right">{_t("Est. Monthly Statutory")}</th>
                  <th className="py-2.5 px-4 text-right">{_t("Actions")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800/80">
                {declarations.map(row => {
                  const p = row.preview || {};
                  return (
                    <tr key={row.employee_id} className="hover:bg-neutral-50/60 dark:hover:bg-neutral-800/30">
                      <td className="py-3 px-3">
                        <div className="font-semibold text-neutral-900 dark:text-neutral-100">{row.employee_name}</div>
                        <div className="text-[11px] text-neutral-500 font-mono">
                          {row.emp_code || `#${row.employee_id}`} • CTC: {formatCurrency(row.ctc_annual)}
                        </div>
                      </td>
                      <td className="py-3 px-3 space-y-1">
                        <Badge variant="outline" className={`text-[10px] uppercase ${row.tax_regime === 'old' ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-blue-50 text-blue-700 border-blue-200'}`}>
                          {(row.tax_regime || 'new').toUpperCase()} {_t("Regime")}
                        </Badge>
                        <div className="text-[11px] font-mono text-neutral-500">PAN: {row.pan_number || '—'}</div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-1 flex-wrap">
                          <Badge variant="outline" className={`text-[10px] ${Number(row.pf_applicable) === 1 ? 'text-emerald-700 border-emerald-200' : 'text-neutral-400'}`}>
                            PF {Number(row.pf_applicable) === 1 ? 'ON' : 'OFF'}
                          </Badge>
                          <Badge variant="outline" className={`text-[10px] ${Number(row.esi_applicable) === 1 ? 'text-emerald-700 border-emerald-200' : 'text-neutral-400'}`}>
                            ESI {Number(row.esi_applicable) === 1 ? 'ON' : 'OFF'}
                          </Badge>
                          <Badge variant="outline" className={`text-[10px] ${Number(row.pt_applicable) === 1 ? 'text-emerald-700 border-emerald-200' : 'text-neutral-400'}`}>
                            PT {Number(row.pt_applicable) === 1 ? 'ON' : 'OFF'}
                          </Badge>
                        </div>
                        {(row.uan_number || row.esic_number) && (
                          <div className="text-[10px] text-neutral-400 font-mono mt-1">
                            {row.uan_number ? `UAN: ${row.uan_number} ` : ''}{row.esic_number ? `IP: ${row.esic_number}` : ''}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-[11px] text-neutral-600 dark:text-neutral-300">
                        <div>80C: {formatCurrency(row.sec_80c)}</div>
                        <div className="text-[10px] text-neutral-400">
                          80D: {formatCurrency(row.sec_80d)} • HRA: {formatCurrency(row.hra_exemption_annual)}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-[11px]">
                        <div className="font-semibold text-neutral-900 dark:text-neutral-100">
                          {formatCurrency(p.total_employee_statutory || 0)}/mo
                        </div>
                        <div className="text-[10px] text-neutral-500">
                          PF {formatCurrency(p.pf_employee)} • PT {formatCurrency(p.pt_tax)} • TDS {formatCurrency(p.tds_tax)}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <Button type="button" size="sm" variant="outline" onClick={() => openDeclModal(row)} className="h-7 px-2.5 text-[11px] gap-1">
                          <Edit3 className="h-3 w-3" /> {_t("Edit Tax Profile")}
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* SUBTAB 3: NEW VS OLD TAX REGIME ESTIMATOR */}
      {subTab === 'calculator' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-3">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Calculator className="h-4 w-4 text-blue-600" />
              {_t("Annual Tax Comparison Inputs")}
            </h3>
            <div className="space-y-2 text-xs">
              <div>
                <label className="font-medium text-neutral-600 dark:text-neutral-400">{_t("Annual Gross Salary (₹)")}</label>
                <Input type="number" value={calcInput.annual_gross} onChange={e => setCalcInput({ ...calcInput, annual_gross: e.target.value })} />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-medium text-neutral-600 dark:text-neutral-400">{_t("80C Investments")}</label>
                  <Input type="number" value={calcInput.sec_80c} onChange={e => setCalcInput({ ...calcInput, sec_80c: e.target.value })} />
                </div>
                <div>
                  <label className="font-medium text-neutral-600 dark:text-neutral-400">{_t("80D Medical")}</label>
                  <Input type="number" value={calcInput.sec_80d} onChange={e => setCalcInput({ ...calcInput, sec_80d: e.target.value })} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-medium text-neutral-600 dark:text-neutral-400">{_t("Annual HRA Exempt")}</label>
                  <Input type="number" value={calcInput.hra_exemption_annual} onChange={e => setCalcInput({ ...calcInput, hra_exemption_annual: e.target.value })} />
                </div>
                <div>
                  <label className="font-medium text-neutral-600 dark:text-neutral-400">{_t("Employee PF (Yr)")}</label>
                  <Input type="number" value={calcInput.emp_pf_annual} onChange={e => setCalcInput({ ...calcInput, emp_pf_annual: e.target.value })} />
                </div>
              </div>
              <Button type="button" onClick={runTaxComparator} className="w-full h-8 text-xs">
                {_t("Compare New vs Old Regime")}
              </Button>
            </div>
          </Card>

          {calcResult && ['new_regime', 'old_regime'].map(key => {
            const d = calcResult[key];
            const isRec = (key === 'new_regime' && calcResult.recommended === 'new') || (key === 'old_regime' && calcResult.recommended === 'old');
            return (
              <Card key={key} className={`p-4 space-y-2.5 border ${isRec ? 'border-emerald-400 dark:border-emerald-700 bg-emerald-50/30 dark:bg-emerald-950/20' : 'border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900'}`}>
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-bold">{key === 'new_regime' ? _t("New Tax Regime (FY 26-27)") : _t("Old Tax Regime")}</h4>
                  {isRec && (
                    <Badge className="bg-emerald-600 text-white text-[10px]">
                      {_t("Best • Saves")} {formatCurrency(calcResult.annual_savings)}
                    </Badge>
                  )}
                </div>
                <div className="space-y-1.5 text-xs border-t border-neutral-200 dark:border-neutral-800 pt-2">
                  <div className="flex justify-between"><span className="text-neutral-500">{_t("Annual Gross:")}</span><span className="font-mono">{formatCurrency(d.annual_gross)}</span></div>
                  <div className="flex justify-between"><span className="text-neutral-500">{_t("Standard Deduction:")}</span><span className="font-mono">-{formatCurrency(d.standard_deduction)}</span></div>
                  <div className="flex justify-between"><span className="text-neutral-500">{_t("Chapter VI-A / HRA:")}</span><span className="font-mono">-{formatCurrency(d.chapter6a_exemptions)}</span></div>
                  <div className="flex justify-between font-semibold"><span>{_t("Taxable Income:")}</span><span className="font-mono">{formatCurrency(d.taxable_income)}</span></div>
                  <div className="flex justify-between"><span className="text-neutral-500">{_t("87A Rebate:")}</span><span className="font-mono text-emerald-600">-{formatCurrency(d.rebate_87a)}</span></div>
                  <div className="flex justify-between"><span className="text-neutral-500">{_t("Health & Ed Cess (4%):")}</span><span className="font-mono">{formatCurrency(d.health_education_cess)}</span></div>
                  <div className="flex justify-between text-sm font-bold border-t border-neutral-200 dark:border-neutral-800 pt-1.5 text-rose-600 dark:text-rose-400">
                    <span>{_t("Monthly TDS:")}</span>
                    <span className="font-mono">{formatCurrency(d.monthly_tds)}/mo</span>
                  </div>
                  <div className="text-[11px] text-neutral-500 text-right font-mono">{_t("Annual Tax:")} {formatCurrency(d.annual_tax)}</div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* SUBTAB 4: ORGANIZATION STATUTORY SETTINGS */}
      {subTab === 'rules' && isHRMSAdmin && (
        <form onSubmit={handleSaveSettings} className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* PF Card */}
          <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold">{_t("Provident Fund (EPF)")}</h4>
                <p className="text-[11px] text-neutral-500">{_t("Calculated on prorated Basic + DA wages.")}</p>
              </div>
              <input type="checkbox" checked={Number(settings.pf_enabled) === 1} onChange={e => setSettings({ ...settings, pf_enabled: e.target.checked ? 1 : 0 })} />
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div>
                <label className="font-medium">{_t("EE Rate (%)")}</label>
                <Input type="number" step="0.1" value={settings.pf_employee_rate} onChange={e => setSettings({ ...settings, pf_employee_rate: e.target.value })} />
              </div>
              <div>
                <label className="font-medium">{_t("ER Rate (%)")}</label>
                <Input type="number" step="0.1" value={settings.pf_employer_rate} onChange={e => setSettings({ ...settings, pf_employer_rate: e.target.value })} />
              </div>
              <div>
                <label className="font-medium">{_t("Wage Ceiling (₹)")}</label>
                <Input type="number" value={settings.pf_wage_ceiling} onChange={e => setSettings({ ...settings, pf_wage_ceiling: e.target.value })} />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs text-neutral-700 dark:text-neutral-300 cursor-pointer">
              <input type="checkbox" checked={Number(settings.pf_cap_at_ceiling) === 1} onChange={e => setSettings({ ...settings, pf_cap_at_ceiling: e.target.checked ? 1 : 0 })} />
              {_t("Cap EPF contribution at statutory ₹15,000 wage ceiling (₹1,800/mo max)")}
            </label>
          </Card>

          {/* ESIC Card */}
          <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold">{_t("ESIC Compliance")}</h4>
                <p className="text-[11px] text-neutral-500">{_t("Auto-applied for staff whose monthly gross is within the wage limit.")}</p>
              </div>
              <input type="checkbox" checked={Number(settings.esi_enabled) === 1} onChange={e => setSettings({ ...settings, esi_enabled: e.target.checked ? 1 : 0 })} />
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div>
                <label className="font-medium">{_t("EE Rate (%)")}</label>
                <Input type="number" step="0.05" value={settings.esi_employee_rate} onChange={e => setSettings({ ...settings, esi_employee_rate: e.target.value })} />
              </div>
              <div>
                <label className="font-medium">{_t("ER Rate (%)")}</label>
                <Input type="number" step="0.05" value={settings.esi_employer_rate} onChange={e => setSettings({ ...settings, esi_employer_rate: e.target.value })} />
              </div>
              <div>
                <label className="font-medium">{_t("Gross Limit (₹)")}</label>
                <Input type="number" value={settings.esi_wage_limit} onChange={e => setSettings({ ...settings, esi_wage_limit: e.target.value })} />
              </div>
            </div>
          </Card>

          {/* Professional Tax Card */}
          <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold">{_t("Professional Tax (PT)")}</h4>
                <p className="text-[11px] text-neutral-500">{_t("State-wise monthly slab deductions (incl. February ₹300 adjustment for MH).")}</p>
              </div>
              <input type="checkbox" checked={Number(settings.pt_enabled) === 1} onChange={e => setSettings({ ...settings, pt_enabled: e.target.checked ? 1 : 0 })} />
            </div>
            <div className="space-y-1 text-xs">
              <label className="font-medium">{_t("State PT Slab Preset")}</label>
              <Select
                value={settings.pt_state}
                onChange={e => {
                  const st = e.target.value;
                  setSettings({
                    ...settings,
                    pt_state: st,
                    pt_slabs: ptPresets[st] || settings.pt_slabs,
                  });
                }}
              >
                {Object.keys(ptPresets).length > 0
                  ? Object.keys(ptPresets).map(st => <option key={st} value={st}>{st}</option>)
                  : ['Maharashtra', 'Karnataka', 'Gujarat', 'Tamil Nadu', 'Telangana', 'West Bengal', 'Madhya Pradesh', 'Exempt'].map(st => <option key={st} value={st}>{st}</option>)}
              </Select>
            </div>
            {Array.isArray(settings.pt_slabs) && settings.pt_slabs.length > 0 && (
              <div className="text-[11px] text-neutral-500 space-y-0.5 bg-neutral-50 dark:bg-neutral-800/50 p-2 rounded">
                {settings.pt_slabs.map((s, idx) => (
                  <div key={idx} className="flex justify-between font-mono">
                    <span>₹{s.min_gross} – {s.max_gross >= 9999999 ? 'Above' : `₹${s.max_gross}`}</span>
                    <span>₹{s.tax_amount}{s.feb_tax_amount ? ` (Feb ₹${s.feb_tax_amount})` : ''}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* TDS Card */}
          <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold">{_t("Income Tax (TDS Sec 192)")}</h4>
                <p className="text-[11px] text-neutral-500">{_t("Automatically applies New or Old Tax Regime slabs, 87A rebate & 4% Cess.")}</p>
              </div>
              <input type="checkbox" checked={Number(settings.tds_enabled) === 1} onChange={e => setSettings({ ...settings, tds_enabled: e.target.checked ? 1 : 0 })} />
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="font-medium">{_t("Default Regime")}</label>
                <Select value={settings.default_tax_regime} onChange={e => setSettings({ ...settings, default_tax_regime: e.target.value })}>
                  <option value="new">{_t("New Regime (₹75k Std Ded, 87A ≤ ₹12L)")}</option>
                  <option value="old">{_t("Old Regime (80C / 80D / HRA)")}</option>
                </Select>
              </div>
              <div>
                <label className="font-medium">{_t("Financial Year")}</label>
                <Input value={settings.financial_year} onChange={e => setSettings({ ...settings, financial_year: e.target.value })} placeholder="2026-27" />
              </div>
            </div>
            <div className="pt-2">
              <Button type="submit" disabled={savingSettings} className="w-full gap-1.5 text-xs">
                <Save className="h-3.5 w-3.5" />
                {savingSettings ? _t("Saving Rules...") : _t("Save Statutory & Tax Rules")}
              </Button>
            </div>
          </Card>
        </form>
      )}

      {/* Edit Tax Declaration / Statutory IDs Modal */}
      {declModal && (
        <Dialog open={Boolean(declModal)} onClose={() => setDeclModal(null)} maxWidth="max-w-lg">
          <DialogHeader>
            <DialogTitle>{declForm.employee_name} — {_t("Tax & Statutory Profile")}</DialogTitle>
            <DialogDescription>{_t("Select income tax regime, Chapter VI-A deductions, and statutory IDs for FY")} {settings.financial_year}.</DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveDeclaration} className="space-y-3 pt-2 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-medium">{_t("Tax Regime")}</label>
                <Select value={declForm.tax_regime} onChange={e => setDeclForm({ ...declForm, tax_regime: e.target.value })}>
                  <option value="new">{_t("New Regime (Default)")}</option>
                  <option value="old">{_t("Old Regime (Exemptions)")}</option>
                </Select>
              </div>
              <div>
                <label className="font-medium">{_t("PAN Number")}</label>
                <Input value={declForm.pan_number} onChange={e => setDeclForm({ ...declForm, pan_number: e.target.value.toUpperCase() })} placeholder="ABCDE1234F" />
              </div>
            </div>

            {isHRMSAdmin && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-medium">{_t("PF UAN Number")}</label>
                  <Input value={declForm.uan_number} onChange={e => setDeclForm({ ...declForm, uan_number: e.target.value })} placeholder="100XXXXXXXXX" />
                </div>
                <div>
                  <label className="font-medium">{_t("ESIC IP Number")}</label>
                  <Input value={declForm.esic_number} onChange={e => setDeclForm({ ...declForm, esic_number: e.target.value })} />
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-medium">{_t("Sec 80C Investments (Max ₹1.5L)")}</label>
                <Input type="number" min="0" value={declForm.sec_80c} onChange={e => setDeclForm({ ...declForm, sec_80c: e.target.value })} />
              </div>
              <div>
                <label className="font-medium">{_t("Sec 80D Medical Insurance (₹)")}</label>
                <Input type="number" min="0" value={declForm.sec_80d} onChange={e => setDeclForm({ ...declForm, sec_80d: e.target.value })} />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-medium">{_t("Annual HRA Exemption (₹)")}</label>
                <Input type="number" min="0" value={declForm.hra_exemption_annual} onChange={e => setDeclForm({ ...declForm, hra_exemption_annual: e.target.value })} />
              </div>
              <div>
                <label className="font-medium">{_t("NPS / Home Loan Interest (₹)")}</label>
                <Input type="number" min="0" value={declForm.other_exemptions_annual} onChange={e => setDeclForm({ ...declForm, other_exemptions_annual: e.target.value })} />
              </div>
            </div>

            {isHRMSAdmin && (
              <>
                <div className="flex items-center gap-4 p-2.5 rounded bg-neutral-50 dark:bg-neutral-800/40 border border-neutral-200 dark:border-neutral-800">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={Number(declForm.pf_applicable) === 1} onChange={e => setDeclForm({ ...declForm, pf_applicable: e.target.checked ? 1 : 0 })} />
                    {_t("PF Applicable")}
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={Number(declForm.esi_applicable) === 1} onChange={e => setDeclForm({ ...declForm, esi_applicable: e.target.checked ? 1 : 0 })} />
                    {_t("ESIC Applicable")}
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={Number(declForm.pt_applicable) === 1} onChange={e => setDeclForm({ ...declForm, pt_applicable: e.target.checked ? 1 : 0 })} />
                    {_t("PT Applicable")}
                  </label>
                </div>

                <div>
                  <label className="font-medium">{_t("Manual Monthly TDS Override (leave blank for auto)")}</label>
                  <Input type="number" min="0" value={declForm.tds_override_monthly} onChange={e => setDeclForm({ ...declForm, tds_override_monthly: e.target.value })} placeholder="Auto-computed" />
                </div>
              </>
            )}

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setDeclModal(null)}>{_t("Cancel")}</Button>
              <Button type="submit" disabled={savingDecl}>{savingDecl ? _t("Saving...") : _t("Save Profile")}</Button>
            </DialogFooter>
          </form>
        </Dialog>
      )}
    </div>
  );
};

export default StatutoryCompliancePanel;
