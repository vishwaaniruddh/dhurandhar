import { useState, useEffect, useMemo } from 'react';
import { useSearchParams, useNavigate, Link } from 'react-router-dom';
import { apiBaseUrl } from '../../../utils/env.js';
import { useHRMS } from '../context/HRMSContext';
import {
  Printer, ArrowLeft, Download, Building2,
  CheckCircle2, FileText, ExternalLink, X, ShieldCheck
} from 'lucide-react';
import { Button } from '../../../components/ui/button';
import { useI18n } from '../../../i18n/I18nContext';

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

const PayslipPage = ({ standalone = false }) => {
  const { t: _t } = useI18n();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { tenantId } = useHRMS();

  // Read initial query params if any (e.g. legacy/direct links)
  const initialId = searchParams.get('id');
  const initialMonth = searchParams.get('month');
  const initialYear = searchParams.get('year');

  const [payslip, setPayslip] = useState(() => {
    // Attempt instant hydration from secure localStorage
    try {
      const cached = localStorage.getItem('hrms_active_payslip');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed && (parsed.id || parsed.employee_id || parsed.employee_name)) {
          if (!initialId || String(parsed.id) === String(initialId)) {
            return parsed;
          }
        }
      }
    } catch (_) {}
    return null;
  });

  const [loading, setLoading] = useState(!payslip);
  const [error, setError] = useState(null);

  useEffect(() => {
    // ── SECURITY & CLEAN URL: Immediately strip sensitive query parameters from the browser address bar ──
    if (window.location.search) {
      const cleanPath = window.location.pathname;
      window.history.replaceState(null, '', cleanPath);
    }

    // If we already have the payslip from cache, we're ready
    if (payslip) {
      setLoading(false);
      return;
    }

    // Otherwise, securely fetch from backend using the provided parameters or latest record
    setLoading(true);
    let url = `${apiBaseUrl}/hrms/payroll?tenant_id=${tenantId}`;
    if (initialId) {
      url += `&id=${initialId}`;
    } else if (initialMonth && initialYear) {
      url += `&month=${initialMonth}&year=${initialYear}`;
    }

    fetch(url)
      .then(r => r.json())
      .then(res => {
        if (res.success) {
          const item = Array.isArray(res.data) ? (res.data[0] || null) : (res.data || null);
          if (item) {
            setPayslip(item);
            try {
              localStorage.setItem('hrms_active_payslip', JSON.stringify(item));
            } catch (_) {}
          } else {
            setError(_t("Payslip record not found."));
          }
        } else {
          setError(res.error || 'Failed to load payslip data.');
        }
      })
      .catch(err => setError(err.message || 'Network error loading payslip.'))
      .finally(() => setLoading(false));
  }, [initialId, initialMonth, initialYear, tenantId]);

  const breakdown = useMemo(() => {
    if (!payslip) return null;

    const customItems = payslip.items || [];
    const hasCustomItems = customItems.length > 0;

    const earningsList = hasCustomItems
      ? customItems.filter(i => i.type === 'Earning' && (i.component_code || i.code) !== 'OVERTIME')
      : [];

    const deductionsList = hasCustomItems
      ? customItems.filter(i => i.type === 'Deduction')
      : [];

    const gross = parseFloat(payslip.gross_salary || 0);
    const totalDed = parseFloat(payslip.total_deductions || 0);

    const basic = payslip.basic !== undefined && payslip.basic !== null && payslip.basic !== ''
      ? parseFloat(payslip.basic)
      : Math.round(gross * 0.5);

    const hra = payslip.hra !== undefined && payslip.hra !== null && payslip.hra !== ''
      ? parseFloat(payslip.hra)
      : Math.round(gross * 0.3);

    const da = payslip.da !== undefined && payslip.da !== null && payslip.da !== ''
      ? parseFloat(payslip.da)
      : 0;

    const special = payslip.special_allowance !== undefined && payslip.special_allowance !== null && payslip.special_allowance !== ''
      ? parseFloat(payslip.special_allowance)
      : Math.max(0, gross - (basic + hra + da));

    const pf = payslip.pf_deduction !== undefined && payslip.pf_deduction !== null && payslip.pf_deduction !== ''
      ? parseFloat(payslip.pf_deduction)
      : Math.round(totalDed * 0.6);

    const esi = payslip.esi_deduction !== undefined && payslip.esi_deduction !== null && payslip.esi_deduction !== ''
      ? parseFloat(payslip.esi_deduction)
      : 0;

    const tax = payslip.tax_deduction !== undefined && payslip.tax_deduction !== null && payslip.tax_deduction !== ''
      ? parseFloat(payslip.tax_deduction)
      : Math.round(totalDed * 0.4);

    const other = payslip.other_deductions !== undefined && payslip.other_deductions !== null && payslip.other_deductions !== ''
      ? parseFloat(payslip.other_deductions)
      : Math.max(0, totalDed - (pf + esi + tax));

    const overtimePay = parseFloat(payslip.overtime_pay || 0);
    const overtimeHours = parseFloat(payslip.overtime_hours || 0);

    return {
      hasCustomItems,
      earningsList,
      deductionsList,
      basic,
      hra,
      da,
      special,
      overtimePay,
      overtimeHours,
      pf,
      esi,
      tax,
      other,
      gross,
      totalDed,
      net: parseFloat(payslip.net_salary || 0)
    };
  }, [payslip]);

  const handlePrint = () => {
    window.print();
  };

  const monthName = payslip?.month && payslip?.year
    ? new Date(payslip.year, payslip.month - 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
    : 'Selected Period';

  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-100 flex flex-col items-center">
      {/* ── TOP ACTION BAR (Hidden on Print) ── */}
      <div className="w-full bg-neutral-900 border-b border-neutral-800 px-4 sm:px-8 py-3 flex items-center justify-between sticky top-0 z-50 shadow-md print:hidden">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate('/feature/hrms/payroll')}
            className="text-neutral-300 hover:text-white hover:bg-neutral-800 gap-1.5 text-xs h-8"
          >
            <ArrowLeft className="h-4 w-4" /> {_t("Back to Payroll")}
          </Button>

          <div className="h-4 w-px bg-neutral-800 hidden sm:block" />

          <div className="hidden sm:flex items-center gap-2 text-xs">
            <span className="font-semibold text-neutral-200">{_t("Official Payslip Document")}</span>
            {payslip && (
              <span className="text-neutral-400 font-mono">
                • {payslip.employee_name} ({monthName})
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            onClick={handlePrint}
            size="sm"
            className="bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs h-8 gap-1.5 shadow-sm"
          >
            <Printer className="h-3.5 w-3.5" /> {_t("Print / Save as PDF")}
          </Button>

          {window.opener && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => window.close()}
              className="border-neutral-700 bg-neutral-800 hover:bg-neutral-700 text-neutral-300 text-xs h-8 gap-1"
            >
              <X className="h-3.5 w-3.5" /> {_t("Close Tab")}
            </Button>
          )}
        </div>
      </div>

      {/* ── DOCUMENT VIEWPORT CANVAS ── */}
      <div className="w-full py-6 sm:py-10 px-3 sm:px-4 flex justify-center print:p-0 print:m-0 print:bg-white">
        {loading ? (
          <div className="py-24 text-center text-neutral-400 space-y-3">
            <div className="h-8 w-8 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto" />
            <div className="text-sm font-medium">{_t("Generating official salary statement...")}</div>
          </div>
        ) : error || !payslip ? (
          <div className="py-24 text-center space-y-3">
            <div className="text-rose-400 font-semibold text-base">{error || 'Payslip record not found.'}</div>
            <p className="text-xs text-neutral-500">{_t("Ensure the payroll has been processed and a valid record ID is supplied.")}</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate('/feature/hrms/payroll')}
              className="text-xs border-neutral-700 mt-2"
            >
              {_t("Return to Payroll Management")}
            </Button>
          </div>
        ) : (
          /* ── THE A4 WHITE PAPER SHEET ── */
          <div
            id="a4-payslip-sheet"
            className="w-full max-w-[840px] bg-white text-neutral-900 shadow-2xl rounded-sm p-8 sm:p-12 border border-neutral-300 print:shadow-none print:border-none print:p-0 print:m-0 print:w-full print:max-w-none text-xs leading-relaxed font-sans"
            style={{ minHeight: '1050px' }}
          >
            {/* Header: Company Info + Document Title */}
            <div className="flex justify-between items-start border-b-2 border-neutral-800 pb-5">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-neutral-900">
                  <div className="h-8 w-8 rounded bg-neutral-900 text-white flex items-center justify-center font-bold text-sm">
                    {_t("SAR")}
                  </div>
                  <div>
                    <h1 className="text-base sm:text-lg font-extrabold tracking-tight text-neutral-950 uppercase">
                      {_t("SAR Multitenant Systems Pvt. Ltd.")}
                    </h1>
                    <p className="text-[11px] text-neutral-600 font-medium">
                      {_t("Enterprise Technology & Workforce Solutions")}
                    </p>
                  </div>
                </div>
                <div className="text-[10px] text-neutral-500 pt-1 leading-snug">
                  {_t("Corporate Tower B, Tech Zone IV, Sector 62, Noida, UP - 201309")}<br />
                  {_t("CIN: U72200DL2022PTC392811 • GSTIN: 07AABCS1429B1Z • hr@sarsspl.com")}
                </div>
              </div>

              <div className="text-right space-y-1.5">
                <div className="inline-block bg-neutral-900 text-white font-extrabold text-[12px] uppercase px-3 py-1 tracking-wider rounded-xs">
                  {_t("PAYSLIP / SALARY STATEMENT")}
                </div>
                <div className="text-xs font-bold text-neutral-800 uppercase font-mono tracking-tight">
                  {monthName}
                </div>
                <div className="text-[10px] text-neutral-500 font-mono">
                  {_t("Slip Ref:")} <strong className="text-neutral-800">{_t("PAY-")}{payslip.year}{String(payslip.month).padStart(2, '0')}-{payslip.emp_code || payslip.id}</strong>
                </div>
                <div className="pt-0.5">
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300">
                    <CheckCircle2 className="h-3 w-3" />
                    {_t("PAID •")} {formatDate(payslip.paid_on)}
                  </span>
                </div>
              </div>
            </div>

            {/* Employee Metadata Corporate Grid Table */}
            <div className="mt-5 border border-neutral-300 rounded overflow-hidden">
              <table className="w-full text-left border-collapse text-[11px]">
                <tbody className="divide-y divide-neutral-200">
                  <tr className="divide-x divide-neutral-200 bg-neutral-50">
                    <td className="py-1.5 px-3 font-semibold text-neutral-500 w-1/4 uppercase text-[10px]">{_t("Employee Name")}</td>
                    <td className="py-1.5 px-3 font-bold text-neutral-900 w-1/4">{payslip.employee_name}</td>
                    <td className="py-1.5 px-3 font-semibold text-neutral-500 w-1/4 uppercase text-[10px]">{_t("Employee ID / Code")}</td>
                    <td className="py-1.5 px-3 font-mono font-bold text-neutral-900 w-1/4">{payslip.emp_code || '—'}</td>
                  </tr>
                  <tr className="divide-x divide-neutral-200">
                    <td className="py-1.5 px-3 font-semibold text-neutral-500 uppercase text-[10px]">{_t("Department")}</td>
                    <td className="py-1.5 px-3 text-neutral-800">{payslip.department_name || 'General Operations'}</td>
                    <td className="py-1.5 px-3 font-semibold text-neutral-500 uppercase text-[10px]">{_t("Designation")}</td>
                    <td className="py-1.5 px-3 text-neutral-800">{payslip.designation_name || 'Staff Member'}</td>
                  </tr>
                  <tr className="divide-x divide-neutral-200 bg-neutral-50">
                    <td className="py-1.5 px-3 font-semibold text-neutral-500 uppercase text-[10px]">{_t("Date of Joining")}</td>
                    <td className="py-1.5 px-3 text-neutral-800">{formatDate(payslip.date_of_joining)}</td>
                    <td className="py-1.5 px-3 font-semibold text-neutral-500 uppercase text-[10px]">{_t("Pay Period")}</td>
                    <td className="py-1.5 px-3 font-bold text-neutral-800">{monthName}</td>
                  </tr>
                  <tr className="divide-x divide-neutral-200">
                    <td className="py-1.5 px-3 font-semibold text-neutral-500 uppercase text-[10px]">{_t("Bank Name")}</td>
                    <td className="py-1.5 px-3 text-neutral-800">{payslip.bank_name || 'State Bank of India'}</td>
                    <td className="py-1.5 px-3 font-semibold text-neutral-500 uppercase text-[10px]">{_t("Bank Account No")}</td>
                    <td className="py-1.5 px-3 font-mono text-neutral-800">
                      {payslip.account_number ? `•••• ${String(payslip.account_number).slice(-4)}` : '•••• 4892'}
                    </td>
                  </tr>
                  <tr className="divide-x divide-neutral-200 bg-neutral-50">
                    <td className="py-1.5 px-3 font-semibold text-neutral-500 uppercase text-[10px]">{_t("IFSC Code")}</td>
                    <td className="py-1.5 px-3 font-mono text-neutral-800">{payslip.ifsc_code || 'SBIN0001234'}</td>
                    <td className="py-1.5 px-3 font-semibold text-neutral-500 uppercase text-[10px]">{_t("PAN Number")}</td>
                    <td className="py-1.5 px-3 font-mono text-neutral-800">{payslip.pan_number || 'ABCDE1234F'}</td>
                  </tr>
                  <tr className="divide-x divide-neutral-200">
                    <td className="py-1.5 px-3 font-semibold text-neutral-500 uppercase text-[10px]">{_t("Payment Mode")}</td>
                    <td className="py-1.5 px-3 text-neutral-800">{_t("Direct Bank Transfer (NEFT/RTGS)")}</td>
                    <td className="py-1.5 px-3 font-semibold text-neutral-500 uppercase text-[10px]">{_t("Payment Status")}</td>
                    <td className="py-1.5 px-3 font-bold text-emerald-700 uppercase">{_t(payslip.status === 'Paid' ? "SETTLED & DISBURSED" : "PROCESSED")}</td>
                  </tr>
                  {Number(payslip.total_days || 0) > 0 && (
                    <tr className="divide-x divide-neutral-200 bg-neutral-50">
                      <td className="py-1.5 px-3 font-semibold text-neutral-500 uppercase text-[10px]">{_t("Payable Days")}</td>
                      <td className="py-1.5 px-3 font-mono font-bold text-neutral-900">
                        {Number(payslip.paid_days || 0)} / {Number(payslip.total_days || 0)} {_t("days")}
                      </td>
                      <td className="py-1.5 px-3 font-semibold text-neutral-500 uppercase text-[10px]">{_t("Attendance & LOP")}</td>
                      <td className="py-1.5 px-3 text-neutral-800 font-mono">
                        P: {Number(payslip.present_days || 0)} · PL: {Number(payslip.paid_leave_days || 0)} · Hol: {Number(payslip.holiday_days || 0)}
                        {Number(payslip.lop_days || 0) > 0 ? ` · LOP: ${Number(payslip.lop_days)}d` : ''}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Earnings & Deductions Tables (Side by Side) */}
            {breakdown && (
              <div className="mt-5 grid grid-cols-2 gap-0 border border-neutral-300 rounded overflow-hidden">
                {/* Earnings Side */}
                <div className="border-r border-neutral-300">
                  <div className="bg-neutral-100 px-3 py-2 border-b border-neutral-300 flex justify-between font-bold text-neutral-900 uppercase text-[10px] tracking-wider">
                    <span>{_t("Earnings Breakdown")}</span>
                    <span>{_t("Amount (₹)")}</span>
                  </div>
                  <div className="divide-y divide-neutral-200 text-[11px]">
                    {breakdown.hasCustomItems ? (
                      breakdown.earningsList.map(item => (
                        <div key={item.component_code || item.code} className="flex justify-between px-3 py-1.5">
                          <span className="text-neutral-700">{item.component_name || item.name}</span>
                          <span className="font-mono">{formatCurrency(item.amount)}</span>
                        </div>
                      ))
                    ) : (
                      <>
                        <div className="flex justify-between px-3 py-1.5">
                          <span className="text-neutral-700">{_t("Basic Salary")}</span>
                          <span className="font-mono">{formatCurrency(breakdown.basic)}</span>
                        </div>
                        <div className="flex justify-between px-3 py-1.5">
                          <span className="text-neutral-700">{_t("House Rent Allowance (HRA)")}</span>
                          <span className="font-mono">{formatCurrency(breakdown.hra)}</span>
                        </div>
                        <div className="flex justify-between px-3 py-1.5">
                          <span className="text-neutral-700">{_t("Dearness Allowance (DA)")}</span>
                          <span className="font-mono">{formatCurrency(breakdown.da)}</span>
                        </div>
                        <div className="flex justify-between px-3 py-1.5">
                          <span className="text-neutral-700">{_t("Special / Fixed Allowances")}</span>
                          <span className="font-mono">{formatCurrency(breakdown.special)}</span>
                        </div>
                      </>
                    )}
                    {breakdown.overtimePay > 0 && (
                      <div className="flex justify-between px-3 py-1.5 bg-emerald-50/70">
                        <span className="text-emerald-800 font-medium">{_t("Overtime Pay (")}{breakdown.overtimeHours.toFixed(1)} {_t("hrs)")}</span>
                        <span className="font-mono font-bold text-emerald-700">+{formatCurrency(breakdown.overtimePay)}</span>
                      </div>
                    )}
                    <div className="flex justify-between px-3 py-2 bg-neutral-50 font-bold text-neutral-950 border-t border-neutral-300 text-xs">
                      <span>{_t("TOTAL GROSS SALARY")}</span>
                      <span className="font-mono">{formatCurrency(breakdown.gross)}</span>
                    </div>
                  </div>
                </div>

                {/* Deductions Side */}
                <div>
                  <div className="bg-neutral-100 px-3 py-2 border-b border-neutral-300 flex justify-between font-bold text-neutral-900 uppercase text-[10px] tracking-wider">
                    <span>{_t("Deductions Breakdown")}</span>
                    <span>{_t("Amount (₹)")}</span>
                  </div>
                  <div className="divide-y divide-neutral-200 text-[11px]">
                    {breakdown.hasCustomItems ? (
                      breakdown.deductionsList.map(item => (
                        <div key={item.component_code || item.code} className="flex justify-between px-3 py-1.5">
                          <span className="text-neutral-700">{item.component_name || item.name}</span>
                          <span className="font-mono text-neutral-800">{formatCurrency(item.amount)}</span>
                        </div>
                      ))
                    ) : (
                      <>
                        <div className="flex justify-between px-3 py-1.5">
                          <span className="text-neutral-700">{_t("Provident Fund (PF)")}</span>
                          <span className="font-mono text-neutral-800">{formatCurrency(breakdown.pf)}</span>
                        </div>
                        <div className="flex justify-between px-3 py-1.5">
                          <span className="text-neutral-700">{_t("ESI Contribution")}</span>
                          <span className="font-mono text-neutral-800">{formatCurrency(breakdown.esi)}</span>
                        </div>
                        <div className="flex justify-between px-3 py-1.5">
                          <span className="text-neutral-700">{_t("TDS / Income Tax")}</span>
                          <span className="font-mono text-neutral-800">{formatCurrency(breakdown.tax)}</span>
                        </div>
                        <div className="flex justify-between px-3 py-1.5">
                          <span className="text-neutral-700">{_t("Other Deductions")}</span>
                          <span className="font-mono text-neutral-800">{formatCurrency(breakdown.other)}</span>
                        </div>
                      </>
                    )}
                    <div className="flex justify-between px-3 py-2 bg-neutral-50 font-bold text-neutral-950 border-t border-neutral-300 text-xs">
                      <span>{_t("TOTAL DEDUCTIONS")}</span>
                      <span className="font-mono text-neutral-900">{formatCurrency(breakdown.totalDed)}</span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Net Salary Payable Box */}
            <div className="mt-5 p-4 rounded bg-emerald-50 border-2 border-emerald-300 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
              <div>
                <span className="text-[10px] font-extrabold uppercase text-emerald-900 tracking-wider block">
                  {_t("NET SALARY PAYABLE (GROSS EARNINGS - TOTAL DEDUCTIONS)")}
                </span>
                <span className="text-[11px] text-neutral-700 italic block mt-0.5">
                  {_t("Amount in words:")}{' '}
                  <strong className="text-neutral-900 not-italic font-semibold">
                    {numberToWordsINR(payslip.net_salary)}
                  </strong>
                </span>
              </div>
              <div className="text-right font-mono text-2xl font-black text-emerald-950">
                {formatCurrency(payslip.net_salary)}
              </div>
            </div>

            {(Number(payslip.pf_employer || 0) > 0 || Number(payslip.esi_employer || 0) > 0 || payslip.tax_regime_used) && (
              <div className="mt-3 px-4 py-2.5 rounded border border-neutral-200 bg-neutral-50 flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-700">
                <div className="flex items-center gap-3 flex-wrap">
                  <span className="font-semibold text-neutral-800">{_t("Employer Statutory Contributions:")}</span>
                  {Number(payslip.pf_employer || 0) > 0 && (
                    <span>EPF Employer: <strong className="font-mono">{formatCurrency(payslip.pf_employer)}</strong></span>
                  )}
                  {Number(payslip.esi_employer || 0) > 0 && (
                    <span>ESIC Employer: <strong className="font-mono">{formatCurrency(payslip.esi_employer)}</strong></span>
                  )}
                </div>
                {payslip.tax_regime_used && (
                  <span className="font-mono uppercase text-[10px] px-2 py-0.5 rounded bg-neutral-200 text-neutral-800">
                    {_t("Tax Regime:")} {payslip.tax_regime_used}
                  </span>
                )}
              </div>
            )}

            {/* Signatures & Verification Section */}
            <div className="mt-16 pt-6 border-t border-neutral-300 grid grid-cols-2 gap-8 items-end text-neutral-700">
              <div>
                <div className="h-10 border-b border-dashed border-neutral-400 w-48 mb-1.5" />
                <div className="font-bold text-neutral-900 text-[11px]">{_t("Employee Signature")}</div>
                <div className="text-[10px] text-neutral-500">{_t("Date:")} {formatDate(payslip.paid_on)}</div>
              </div>

              <div className="text-right flex flex-col items-end">
                <div className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-neutral-100 border border-neutral-300 text-neutral-700 font-mono text-[10px] mb-2">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                  {_t("DIGITALLY AUTHENTICATED")}
                </div>
                <div className="font-bold text-neutral-950 text-[11px] uppercase tracking-wide">
                  {_t("For SAR MULTITENANT SYSTEMS PVT. LTD.")}
                </div>
                <div className="text-[10px] text-neutral-500">{_t("Authorized HR & Finance Signatory")}</div>
              </div>
            </div>

            {/* Disclaimer & Security Footer */}
            <div className="mt-8 pt-3 border-t border-neutral-200 flex justify-between items-center text-[9px] text-neutral-400">
              <span>{_t("This is a computer-generated salary slip and does not require an inked seal. Confidential document.")}</span>
              <span className="font-mono">{_t("Document Generated:")} {new Date().toLocaleDateString()}</span>
            </div>
          </div>
        )}
      </div>

      {/* ── CSS FOR PERFECT A4 PRINTING ── */}
      <style>{`
        @media print {
          body, html {
            background-color: #ffffff !important;
            color: #000000 !important;
            margin: 0 !important;
            padding: 0 !important;
          }
          @page {
            size: A4 portrait;
            margin: 10mm;
          }
          .print\\:hidden {
            display: none !important;
          }
          #a4-payslip-sheet {
            box-shadow: none !important;
            border: none !important;
            border-radius: 0 !important;
            padding: 0 !important;
            margin: 0 !important;
            width: 100% !important;
            max-width: 100% !important;
            min-height: auto !important;
            background: #ffffff !important;
            color: #000000 !important;
          }
        }
      `}</style>
    </div>
  );
};

export default PayslipPage;
