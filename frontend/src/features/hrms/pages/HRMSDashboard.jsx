import { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { apiBaseUrl } from '../../../utils/env.js';
import { useHRMS } from '../context/HRMSContext';
import {
  Users, Calendar, Clock, Briefcase, UserPlus, Gift,
  AlertCircle, CheckCircle2, XCircle, ChevronRight, Building,
  CalendarDays, UserCheck, Cake, ArrowUpRight, ArrowDownRight,
  Sparkles, TrendingUp, Download, RefreshCw, Wallet, Timer,
  Layers, BarChart3, PieChart, ShieldCheck, DollarSign, Activity, ClipboardCheck,
  MapPin, Laptop, Receipt
} from 'lucide-react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../../../components/ui/card';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { useI18n } from '../../../i18n/I18nContext';

const formatCurrency = (val) => {
  const num = parseFloat(val) || 0;
  return '₹' + num.toLocaleString('en-IN', { maximumFractionDigits: 0 });
};

const formatDate = (dateStr) => {
  if (!dateStr || dateStr === '0000-00-00') return '—';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

/* ══════════════════════════════════════════════════════════════════════════
   INTERACTIVE WORKFORCE TIMELINE & VELOCITY SVG CHART
══════════════════════════════════════════════════════════════════════════ */
const InteractiveWorkforceChart = ({ attendanceTrend = [], overtimeVelocity = [], departmentBudget = [] }) => {
  const { t: _t } = useI18n();
  const [metricMode, setMetricMode] = useState('attendance'); // 'attendance' | 'overtime' | 'payroll'
  const [hoveredIdx, setHoveredIdx] = useState(null);

  const w = 680, h = 220, px = 45, py = 25;
  const chartW = w - px * 2, chartH = h - py * 2;

  // Process data points based on mode
  const chartData = useMemo(() => {
    if (metricMode === 'attendance') {
      if (!attendanceTrend || attendanceTrend.length === 0) {
        // Fallback placeholder trend if empty
        const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
        return days.map((d, i) => ({ label: d, primary: 14 + (i % 3), secondary: (i % 2), rate: 90 }));
      }
      return attendanceTrend.map(d => ({
        label: formatDate(d.date),
        primary: d.present || 0,
        secondary: (d.late || 0) + (d.absent || 0) + (d.on_leave || 0),
        rate: d.total > 0 ? Math.round(((d.present || 0) / d.total) * 100) : 0,
        raw: d
      }));
    }

    if (metricMode === 'overtime') {
      if (!overtimeVelocity || overtimeVelocity.length === 0) {
        const months = ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        return months.map(m => ({ label: m, primary: 15, secondary: 3500 }));
      }
      return overtimeVelocity.map(d => ({
        label: d.month_name || d.ym,
        primary: parseFloat(d.total_hours || 0),
        secondary: parseFloat(d.total_payout || 0)
      }));
    }

    // Payroll by Department
    if (!departmentBudget || departmentBudget.length === 0) {
      return [{ label: 'IT', primary: 250000, secondary: 12 }];
    }
    return departmentBudget.slice(0, 7).map(d => ({
      label: (d.department_name || 'General').split(' ')[0],
      primary: parseFloat(d.total_payroll || 0),
      secondary: parseInt(d.headcount || 1)
    }));
  }, [metricMode, attendanceTrend, overtimeVelocity, departmentBudget]);

  const primaryValues = chartData.map(d => d.primary);
  const maxVal = Math.max(...primaryValues, metricMode === 'payroll' ? 50000 : 15);

  const toX = (i) => px + (i / Math.max(1, chartData.length - 1)) * chartW;
  const toY = (v) => py + chartH - (v / (maxVal || 1)) * chartH;

  const primaryPath = chartData.map((d, i) => `${i === 0 ? 'M' : 'L'}${toX(i)},${toY(d.primary)}`).join(' ');
  const primaryArea = `${primaryPath} L${toX(chartData.length - 1)},${h - py} L${px},${h - py} Z`;

  return (
    <div className="flex flex-col gap-3">
      {/* Mode Toggle Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 dark:border-neutral-800/80 pb-2">
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => { setMetricMode('attendance'); setHoveredIdx(null); }}
            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all ${
              metricMode === 'attendance'
                ? 'bg-emerald-500 text-white shadow-2xs'
                : 'text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-200'
            }`}
          >
            {_t("Daily Attendance Velocity")}
          </button>
          <button
            onClick={() => { setMetricMode('overtime'); setHoveredIdx(null); }}
            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all ${
              metricMode === 'overtime'
                ? 'bg-sky-500 text-white shadow-2xs'
                : 'text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-200'
            }`}
          >
            {_t("Overtime Payout Pacing")}
          </button>
          <button
            onClick={() => { setMetricMode('payroll'); setHoveredIdx(null); }}
            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all ${
              metricMode === 'payroll'
                ? 'bg-purple-500 text-white shadow-2xs'
                : 'text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-200'
            }`}
          >
            {_t("Department Payroll Share")}
          </button>
        </div>

        <div className="flex items-center gap-3 text-[10px] text-neutral-400">
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-emerald-500" /> {_t("Primary Metric")}
          </span>
          <span className="flex items-center gap-1">
            <span className="h-1.5 w-3 border-t border-dashed border-neutral-400" /> {_t("Benchmark Line")}
          </span>
        </div>
      </div>

      {/* SVG Canvas */}
      <div className="relative w-full overflow-hidden select-none">
        <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-44 sm:h-52 overflow-visible">
          <defs>
            <linearGradient id="hrChartGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={metricMode === 'attendance' ? '#10b981' : metricMode === 'overtime' ? '#0ea5e9' : '#8b5cf6'} stopOpacity="0.25" />
              <stop offset="100%" stopColor={metricMode === 'attendance' ? '#10b981' : metricMode === 'overtime' ? '#0ea5e9' : '#8b5cf6'} stopOpacity="0.0" />
            </linearGradient>
          </defs>

          {/* Grid lines */}
          {[0, 0.25, 0.5, 0.75, 1].map((pct, idx) => {
            const y = py + chartH * pct;
            const gridVal = Math.round(maxVal * (1 - pct));
            return (
              <g key={idx}>
                <line x1={px} y1={y} x2={w - px} y2={y} stroke="currentColor" className="text-neutral-100 dark:text-neutral-800/80" strokeDasharray="3 3" />
                <text x={px - 8} y={y + 3} textAnchor="end" className="text-[9px] fill-neutral-400 font-mono">
                  {metricMode === 'payroll' ? `₹${(gridVal / 1000).toFixed(0)}k` : gridVal}
                </text>
              </g>
            );
          })}

          {/* Shaded Area */}
          <path d={primaryArea} fill="url(#hrChartGrad)" />

          {/* Line Path */}
          <path
            d={primaryPath}
            fill="none"
            stroke={metricMode === 'attendance' ? '#10b981' : metricMode === 'overtime' ? '#0ea5e9' : '#8b5cf6'}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Data Points & X-Labels */}
          {chartData.map((d, i) => {
            const cx = toX(i);
            const cy = toY(d.primary);
            const isHovered = hoveredIdx === i;

            return (
              <g key={i} className="cursor-pointer" onMouseEnter={() => setHoveredIdx(i)} onMouseLeave={() => setHoveredIdx(null)}>
                {/* Vertical hover line */}
                {isHovered && (
                  <line x1={cx} y1={py} x2={cx} y2={h - py} stroke="currentColor" className="text-neutral-400 dark:text-neutral-500" strokeDasharray="2 2" />
                )}

                {/* Point circle */}
                <circle
                  cx={cx}
                  cy={cy}
                  r={isHovered ? 5.5 : 3.5}
                  fill={metricMode === 'attendance' ? '#10b981' : metricMode === 'overtime' ? '#0ea5e9' : '#8b5cf6'}
                  stroke="#ffffff"
                  strokeWidth="2"
                  className="transition-all duration-150"
                />

                {/* X Axis Label */}
                <text x={cx} y={h - py + 14} textAnchor="middle" className="text-[10px] fill-neutral-500 dark:fill-neutral-400 font-medium">
                  {d.label}
                </text>
              </g>
            );
          })}
        </svg>

        {/* Live Hover Tooltip */}
        {hoveredIdx !== null && chartData[hoveredIdx] && (
          <div
            className="absolute top-2 pointer-events-none z-10 px-3 py-2 rounded-lg bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 shadow-xl text-xs space-y-1 transition-all duration-75"
            style={{
              left: `${Math.min(75, Math.max(10, (hoveredIdx / Math.max(1, chartData.length - 1)) * 100))}%`,
              transform: 'translateX(-50%)'
            }}
          >
            <div className="font-bold flex items-center justify-between gap-3 text-[11px] border-b border-neutral-700 dark:border-neutral-200 pb-1">
              <span>{chartData[hoveredIdx].label}</span>
              <span className="font-mono text-emerald-400 dark:text-emerald-600">
                {metricMode === 'attendance' ? `${chartData[hoveredIdx].primary} Present` :
                 metricMode === 'overtime' ? `${chartData[hoveredIdx].primary} hrs OT` :
                 formatCurrency(chartData[hoveredIdx].primary)}
              </span>
            </div>
            {metricMode === 'attendance' && (
              <div className="text-[10px] text-neutral-300 dark:text-neutral-600 flex justify-between gap-2">
                <span>{_t("Adherence Rate:")}</span>
                <span className="font-bold">{chartData[hoveredIdx].rate}%</span>
              </div>
            )}
            {metricMode === 'overtime' && (
              <div className="text-[10px] text-neutral-300 dark:text-neutral-600 flex justify-between gap-2">
                <span>{_t("Total Payout:")}</span>
                <span className="font-bold font-mono">{formatCurrency(chartData[hoveredIdx].secondary)}</span>
              </div>
            )}
            {metricMode === 'payroll' && (
              <div className="text-[10px] text-neutral-300 dark:text-neutral-600 flex justify-between gap-2">
                <span>{_t("Headcount:")}</span>
                <span className="font-bold">{chartData[hoveredIdx].secondary} {_t("staff")}</span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

/* ══════════════════════════════════════════════════════════════════════════
   MAIN HR INTELLIGENCE DASHBOARD COMPONENT
══════════════════════════════════════════════════════════════════════════ */
const HRMSDashboard = () => {
  const { t: _t } = useI18n();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const { tenantId, toast } = useHRMS();
  const navigate = useNavigate();

  const getLocalDateString = () => {
    const d = new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const fetchDashboardData = useCallback(() => {
    setRefreshing(true);
    const localDate = getLocalDateString();
    fetch(`${apiBaseUrl}/hrms/dashboard?tenant_id=${tenantId}&date=${localDate}`)
      .then(res => res.json())
      .then(result => {
        if (result.success) setData(result.data);
      })
      .catch(err => console.error('Dashboard fetch error:', err))
      .finally(() => {
        setLoading(false);
        setRefreshing(false);
      });
  }, [tenantId]);

  useEffect(() => {
    fetchDashboardData();
  }, [fetchDashboardData]);

  // Export to Excel handler
  const handleExportSummary = () => {
    if (!data) return;
    try {
      const summaryRows = [
        { Metric: 'Total Active Staff', Value: data.total_employees || 0 },
        { Metric: 'Present Today', Value: data.attendance?.present_count || 0 },
        { Metric: 'Late Today', Value: data.attendance?.late_count || 0 },
        { Metric: 'On Leave Today', Value: data.attendance?.on_leave_count || 0 },
        { Metric: 'Absent Today', Value: data.attendance?.absent_count || 0 },
        { Metric: 'Pending Leave Approvals', Value: data.pending_leave_count || 0 },
        { Metric: 'Active ATS Job Openings', Value: data.recruitment?.active_jobs_count || 0 },
        { Metric: 'Candidates in Pipeline', Value: data.recruitment?.candidates_count || 0 }
      ];

      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.json_to_sheet(summaryRows);
      XLSX.utils.book_append_sheet(wb, ws, 'Workforce KPI Summary');

      if (data.department_budget?.length > 0) {
        const wsDept = XLSX.utils.json_to_sheet(data.department_budget);
        XLSX.utils.book_append_sheet(wb, wsDept, 'Department Payroll');
      }

      XLSX.writeFile(wb, `HRMS_Intelligence_Summary_${getLocalDateString()}.xlsx`);
      toast.success(_t("Workforce intelligence summary exported to Excel."));
    } catch (e) {
      toast.error(_t("Failed to export summary."));
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[350px]">
        <div className="text-xs text-neutral-500 flex items-center gap-2">
          <RefreshCw className="h-4 w-4 animate-spin text-neutral-500" />
          {_t("Loading Executive HR Intelligence...")}
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[300px] text-neutral-500 gap-2">
        <AlertCircle className="h-6 w-6 text-neutral-400" />
        <span className="text-xs">{_t("Failed to load workforce intelligence data.")}</span>
      </div>
    );
  }

  const att = data.attendance || {};
  const attToday = data.attendance_today || {};
  const totalEmployees = data.total_employees || 0;

  const presentCount = att.present_count ?? (attToday['Present'] || 0);
  const lateCount = att.late_count ?? (attToday['Late'] || 0);
  const onLeaveCount = att.on_leave_count ?? ((attToday['On Leave'] || 0) + (attToday['Leave'] || 0));
  const halfDayCount = att.half_day_count ?? ((attToday['Half-Day'] || 0) + (attToday['Half Day'] || 0));
  const absentCount = att.absent_count ?? (attToday['Absent'] || 0);
  const markedSum = presentCount + lateCount + onLeaveCount + halfDayCount + absentCount;
  const notMarked = (att.not_marked_count !== undefined && (markedSum > 0 || att.not_marked_count > 0))
    ? att.not_marked_count
    : (attToday['Not Marked'] !== undefined && (markedSum > 0 || attToday['Not Marked'] > 0)
        ? attToday['Not Marked']
        : Math.max(0, totalEmployees - markedSum));

  const attendanceRate = totalEmployees > 0 ? Math.round((presentCount / totalEmployees) * 100) : 0;
  const punctualityRate = (presentCount + lateCount) > 0 ? Math.round((presentCount / (presentCount + lateCount)) * 100) : 100;

  // Total monthly payroll sum
  const totalMonthlyPayroll = (data.department_budget || []).reduce((acc, curr) => acc + parseFloat(curr.total_payroll || 0), 0);
  const avgSalaryPerHead = totalEmployees > 0 ? Math.round(totalMonthlyPayroll / totalEmployees) : 0;

  // Total recent overtime payout
  const totalOtPayout = (data.overtime_velocity || []).reduce((acc, curr) => acc + parseFloat(curr.total_payout || 0), 0);
  const totalOtHours = (data.overtime_velocity || []).reduce((acc, curr) => acc + parseFloat(curr.total_hours || 0), 0);

  // ESS (Employee Self-Service) view
  if (data.is_ess) {
    const profile = data.my_profile || {};
    const fullName = [profile.first_name, profile.last_name].filter(Boolean).join(' ').trim();
    const myAtt = data.my_attendance || null;
    const monthAtt = data.my_month_attendance || {};
    const recentAtt = Array.isArray(data.my_recent_attendance) ? data.my_recent_attendance : [];
    const myShift = data.my_shift || null;
    const myOffice = data.my_office || null;
    const leavesList = Array.isArray(data.my_leaves) ? data.my_leaves : [];
    const leaveRequests = Array.isArray(data.my_leave_requests) ? data.my_leave_requests : [];
    const workUpdate = data.my_work_update || null;
    const myExpenses = Array.isArray(data.my_expenses) ? data.my_expenses : [];
    const expSum = data.my_expense_summary || {};
    const myPayslips = Array.isArray(data.my_payslips) ? data.my_payslips : [];
    const holidays = Array.isArray(data.upcoming_holidays) ? data.upcoming_holidays : [];
    const myAssets = Array.isArray(data.my_assets) ? data.my_assets : [];

    const totalRemainingLeaves = leavesList.reduce((acc, lb) => {
      const isPaid = lb.is_paid !== 0 && !String(lb.leave_type_name || '').toLowerCase().includes('unpaid');
      if (!isPaid) return acc;
      const val = Number(lb.remaining ?? lb.remaining_days ?? 0);
      return acc + (Number.isFinite(val) ? val : 0);
    }, 0);
    const pendingLeaveReqCount = leaveRequests.filter(r => r.status === 'Pending').length;
    const presentDaysThisMonth = (monthAtt.present || 0) + (monthAtt.late || 0);
    const monthNames = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    const shiftRange = myShift?.shift_start && myShift?.shift_end
      ? `${String(myShift.shift_start).slice(0, 5)} – ${String(myShift.shift_end).slice(0, 5)}`
      : null;

    const getDaysUntil = (dateStr) => {
      if (!dateStr) return null;
      const target = new Date(dateStr + 'T00:00:00');
      const now = new Date();
      now.setHours(0, 0, 0, 0);
      const diff = Math.round((target - now) / 86400000);
      if (diff === 0) return _t('Today');
      if (diff === 1) return _t('Tomorrow');
      if (diff > 1) return `${_t('In')} ${diff}d`;
      return null;
    };

    const getStatusPillClass = (status) => {
      if (status === 'Present' || status === 'Approved' || status === 'Paid') return 'text-emerald-700 border-emerald-200 bg-emerald-50 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800';
      if (status === 'Late' || status === 'Pending' || status === 'Half-Day') return 'text-amber-700 border-amber-200 bg-amber-50 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800';
      if (status === 'Absent' || status === 'Rejected') return 'text-rose-700 border-rose-200 bg-rose-50 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800';
      return 'text-neutral-700 border-neutral-200 bg-neutral-50 dark:bg-neutral-800 dark:text-neutral-300 dark:border-neutral-700';
    };

    return (
      <div className="space-y-5 pb-12">
        {/* ESS Header Bar */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-neutral-200/80 dark:border-neutral-800 pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
                {fullName ? `${_t("Welcome back")}, ${fullName}` : _t("My HR Workspace")}
              </h1>
              {profile.emp_code && (
                <Badge variant="outline" className="font-mono text-[11px] bg-neutral-50 dark:bg-neutral-900">
                  {profile.emp_code}
                </Badge>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-500 dark:text-neutral-400 mt-1.5">
              {(profile.designation_name || profile.department_name) && (
                <span className="inline-flex items-center gap-1">
                  <Briefcase className="h-3.5 w-3.5 text-neutral-400" />
                  {[profile.designation_name, profile.department_name].filter(Boolean).join(' · ')}
                </span>
              )}
              {myOffice?.name && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-neutral-400" />
                  {myOffice.name}
                  {myOffice.radius_meters ? ` (${myOffice.radius_meters}m)` : ''}
                </span>
              )}
              {shiftRange && (
                <span className="inline-flex items-center gap-1">
                  <Timer className="h-3.5 w-3.5 text-neutral-400" />
                  {myShift?.shift_name || _t("Shift")}: {shiftRange}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs gap-1.5 px-2.5 border-neutral-200/80 dark:border-neutral-800"
              onClick={fetchDashboardData}
              disabled={refreshing}
            >
              <RefreshCw className={`h-3.5 w-3.5 text-neutral-500 ${refreshing ? 'animate-spin' : ''}`} /> {_t("Refresh")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs gap-1.5 px-3 border-neutral-200/80 dark:border-neutral-800"
              onClick={() => navigate('/feature/hrms/attendance')}
            >
              <Clock className="h-3.5 w-3.5 text-neutral-500" /> {_t("Clock In / Out")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs gap-1.5 px-3 border-neutral-200/80 dark:border-neutral-800"
              onClick={() => navigate('/feature/hrms/work-updates')}
            >
              <ClipboardCheck className="h-3.5 w-3.5 text-blue-600" /> {_t("Work Updates")}
            </Button>
            <Button
              size="sm"
              className="h-8 text-xs gap-1.5 px-3 bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 font-semibold shadow-xs"
              onClick={() => navigate('/feature/hrms/leaves')}
            >
              <CalendarDays className="h-3.5 w-3.5" /> {_t("Apply Leave")}
            </Button>
          </div>
        </div>

        {/* ESS Quick KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
          {/* KPI 1: Today's Punch */}
          <Card
            onClick={() => navigate('/feature/hrms/attendance')}
            className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-2xs hover:border-neutral-300 dark:hover:border-neutral-700 transition-colors cursor-pointer"
          >
            <CardContent className="p-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">{_t("Today's Punch")}</span>
                <Clock className="h-4 w-4 text-emerald-600" />
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-lg font-bold text-neutral-900 dark:text-neutral-100">
                  {myAtt?.status || _t("Not Clocked In")}
                </span>
                {myAtt?.work_mode && (
                  <Badge variant="outline" className="text-[10px]">
                    {myAtt.work_mode === 'wfh' ? 'WFH' : 'Office'}
                  </Badge>
                )}
              </div>
              <p className="text-[11px] text-neutral-500 mt-1.5 font-mono">
                {myAtt?.clock_in
                  ? `${_t("In:")} ${String(myAtt.clock_in).slice(0, 5)}${myAtt.clock_out ? ` · ${_t("Out:")} ${String(myAtt.clock_out).slice(0, 5)}` : ` · ${_t("Active")}`}`
                  : (shiftRange ? `${_t("Shift starts")} ${shiftRange.split(' – ')[0]}` : _t("Tap to mark attendance"))}
              </p>
            </CardContent>
          </Card>

          {/* KPI 2: This Month Attendance */}
          <Card
            onClick={() => navigate('/feature/hrms/attendance?view=calendar')}
            className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-2xs hover:border-neutral-300 dark:hover:border-neutral-700 transition-colors cursor-pointer"
          >
            <CardContent className="p-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">{_t("This Month")}</span>
                <UserCheck className="h-4 w-4 text-sky-600" />
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-lg font-bold font-mono text-neutral-900 dark:text-neutral-100">{presentDaysThisMonth}</span>
                <span className="text-xs text-neutral-500">{_t("days present")}</span>
              </div>
              <p className="text-[11px] text-neutral-500 mt-1.5">
                {`${monthAtt.late || 0} ${_t("Late")} · ${monthAtt.wfh_days || 0} WFH · ${monthAtt.total_hours || 0}h ${_t("logged")}`}
              </p>
            </CardContent>
          </Card>

          {/* KPI 3: Work Updates */}
          <Card
            onClick={() => navigate('/feature/hrms/work-updates')}
            className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-2xs hover:border-neutral-300 dark:hover:border-neutral-700 transition-colors cursor-pointer"
          >
            <CardContent className="p-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">{_t("Work Updates")}</span>
                <ClipboardCheck className="h-4 w-4 text-blue-600" />
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-baseline gap-1.5">
                  <span className="text-lg font-bold font-mono text-neutral-900 dark:text-neutral-100">
                    {workUpdate?.today_count ?? 0}
                  </span>
                  <span className="text-xs text-neutral-500">{_t("posted today")}</span>
                </div>
                {workUpdate?.status_code && (
                  <Badge
                    variant="outline"
                    className={`text-[10px] ${
                      workUpdate.status_code === 'overdue'
                        ? 'text-rose-700 border-rose-200 bg-rose-50'
                        : workUpdate.status_code === 'up_to_date'
                          ? 'text-emerald-700 border-emerald-200 bg-emerald-50'
                          : 'text-neutral-600 border-neutral-200 bg-neutral-50'
                    }`}
                  >
                    {workUpdate.status_code === 'overdue'
                      ? `${workUpdate.minutes_overdue}m overdue`
                      : workUpdate.status_code === 'up_to_date'
                        ? _t('On Track')
                        : workUpdate.status_code === 'upcoming' && workUpdate.minutes_remaining != null
                          ? `Due in ${workUpdate.minutes_remaining}m`
                          : _t('Open Log')}
                  </Badge>
                )}
              </div>
              <p className="text-[11px] text-neutral-500 mt-1.5 truncate">
                {workUpdate?.interval_label ? `${workUpdate.interval_label}` : _t("Post hourly/shift work progress")}
              </p>
            </CardContent>
          </Card>

          {/* KPI 4: Leave Balance & Claims */}
          <Card
            onClick={() => navigate('/feature/hrms/leaves')}
            className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-2xs hover:border-neutral-300 dark:hover:border-neutral-700 transition-colors cursor-pointer"
          >
            <CardContent className="p-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">{_t("Paid Leave Balance")}</span>
                <CalendarDays className="h-4 w-4 text-violet-600" />
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-lg font-bold font-mono text-neutral-900 dark:text-neutral-100">{totalRemainingLeaves}</span>
                <span className="text-xs text-neutral-500">{_t("days available")}</span>
              </div>
              <p className="text-[11px] text-neutral-500 mt-1.5">
                {pendingLeaveReqCount > 0
                  ? `${pendingLeaveReqCount} ${_t("pending approval")}`
                  : (expSum.pending_count > 0
                      ? `${expSum.pending_count} ${_t("pending expense claim(s)")}`
                      : _t("No pending leave approvals"))}
              </p>
            </CardContent>
          </Card>
        </div>

        {/* Main Two-Column Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* LEFT COLUMN (7 cols): Attendance Details, Recent Logs, Payslips, Assets */}
          <div className="lg:col-span-7 space-y-4">
            {/* Today's Attendance & Office/Shift Details */}
            <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-xs">
              <CardHeader className="p-4 pb-2.5 border-b border-neutral-100 dark:border-neutral-800/80 flex flex-row items-center justify-between">
                <CardTitle className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-neutral-500" /> {_t("Today's Attendance & Shift")}
                </CardTitle>
                <button
                  onClick={() => navigate('/feature/hrms/attendance')}
                  className="text-[11px] font-semibold text-blue-600 hover:underline flex items-center gap-0.5 cursor-pointer"
                >
                  {_t("Attendance & Punch")} <ChevronRight className="h-3 w-3" />
                </button>
              </CardHeader>
              <CardContent className="p-4 space-y-3">
                {myAtt ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-2.5 rounded-lg bg-neutral-50 dark:bg-neutral-950/40 border border-neutral-200/70 dark:border-neutral-800">
                      <span className="text-[10px] text-neutral-500 block">{_t("Status")}</span>
                      <Badge variant="outline" className={`mt-1 font-semibold ${getStatusPillClass(myAtt.status)}`}>
                        {myAtt.status}
                      </Badge>
                    </div>
                    <div className="p-2.5 rounded-lg bg-neutral-50 dark:bg-neutral-950/40 border border-neutral-200/70 dark:border-neutral-800">
                      <span className="text-[10px] text-neutral-500 block">{_t("Work Mode")}</span>
                      <span className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 mt-1 block">
                        {myAtt.work_mode === 'wfh'
                          ? _t('Work From Home')
                          : `${myAtt.office_name || myOffice?.name || _t('Office')}${myAtt.clock_in_distance_m != null ? ` (${myAtt.clock_in_distance_m}m)` : ''}`}
                      </span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-neutral-50 dark:bg-neutral-950/40 border border-neutral-200/70 dark:border-neutral-800">
                      <span className="text-[10px] text-neutral-500 block">{_t("Clock In")}</span>
                      <span className="text-sm font-bold font-mono text-neutral-900 dark:text-neutral-100 mt-1 block">
                        {myAtt.clock_in || '—'}
                      </span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-neutral-50 dark:bg-neutral-950/40 border border-neutral-200/70 dark:border-neutral-800">
                      <span className="text-[10px] text-neutral-500 block">{_t("Clock Out")}</span>
                      <span className="text-sm font-bold font-mono text-neutral-900 dark:text-neutral-100 mt-1 block">
                        {myAtt.clock_out || '—'}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-lg border border-dashed border-neutral-200 dark:border-neutral-800 bg-neutral-50/60 dark:bg-neutral-950/30">
                    <div>
                      <p className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">{_t("No punch recorded yet today")}</p>
                      <p className="text-[11px] text-neutral-500 mt-0.5">
                        {myOffice?.name ? `${_t("Assigned Office:")} ${myOffice.name}` : _t("Ready for Office or WFH clock-in")}
                        {shiftRange ? ` · ${_t("Shift:")} ${shiftRange}` : ''}
                      </p>
                    </div>
                    <Button size="sm" className="h-8 text-xs shrink-0" onClick={() => navigate('/feature/hrms/attendance')}>
                      {_t("Clock In Now")}
                    </Button>
                  </div>
                )}

                {/* Recent 7-Day Attendance Strip */}
                <div className="pt-1">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">{_t("Recent Attendance Log")}</span>
                    <button
                      onClick={() => navigate('/feature/hrms/attendance?view=calendar')}
                      className="text-[11px] text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-200 cursor-pointer"
                    >
                      {_t("Monthly Calendar")} →
                    </button>
                  </div>
                  {recentAtt.length === 0 ? (
                    <p className="text-xs text-neutral-400 py-2">{_t("No recent attendance records found.")}</p>
                  ) : (
                    <div className="divide-y divide-neutral-100 dark:divide-neutral-800/80 border border-neutral-200/70 dark:border-neutral-800 rounded-lg overflow-hidden">
                      {recentAtt.map((row, idx) => (
                        <div key={idx} className="px-3 py-2 flex items-center justify-between gap-2 text-xs bg-white dark:bg-neutral-900/50">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="font-mono text-[11px] text-neutral-700 dark:text-neutral-300 font-medium w-22 shrink-0">
                              {row.date}
                            </span>
                            <Badge variant="outline" className={`text-[10px] ${getStatusPillClass(row.status)}`}>
                              {row.status}
                            </Badge>
                            {row.work_mode && (
                              <span className="text-[10px] uppercase text-neutral-400 font-medium">
                                {row.work_mode === 'wfh' ? 'WFH' : 'Office'}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-3 font-mono text-[11px] text-neutral-600 dark:text-neutral-400 shrink-0">
                            <span>{row.clock_in ? String(row.clock_in).slice(0, 5) : '—'} → {row.clock_out ? String(row.clock_out).slice(0, 5) : '—'}</span>
                            {row.working_hours != null && Number(row.working_hours) > 0 && (
                              <span className="text-neutral-400">{Number(row.working_hours).toFixed(1)}h</span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Recent Payslips & Assigned Assets */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-xs">
                <CardHeader className="p-4 pb-2.5 border-b border-neutral-100 dark:border-neutral-800/80 flex flex-row items-center justify-between">
                  <CardTitle className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 flex items-center gap-1.5">
                    <Wallet className="h-3.5 w-3.5 text-neutral-500" /> {_t("My Recent Payslips")}
                  </CardTitle>
                  <button
                    onClick={() => navigate('/feature/hrms/payroll')}
                    className="text-[11px] font-semibold text-blue-600 hover:underline cursor-pointer"
                  >
                    {_t("View All")}
                  </button>
                </CardHeader>
                <CardContent className="p-3.5">
                  {myPayslips.length === 0 ? (
                    <div className="text-center py-6 text-xs text-neutral-400">{_t("No payslips generated yet.")}</div>
                  ) : (
                    <div className="space-y-2">
                      {myPayslips.map((ps, idx) => (
                        <div
                          key={ps.id || idx}
                          onClick={() => navigate('/feature/hrms/payroll')}
                          className="p-2.5 rounded-lg border border-neutral-200/70 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-950/40 flex items-center justify-between gap-2 cursor-pointer hover:border-neutral-300"
                        >
                          <div>
                            <span className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 block">
                              {monthNames[Number(ps.month)] || ps.month} {ps.year}
                            </span>
                            <Badge variant="outline" className={`mt-1 text-[10px] ${getStatusPillClass(ps.status)}`}>
                              {ps.status || 'Generated'}
                            </Badge>
                          </div>
                          <span className="text-sm font-bold font-mono text-neutral-900 dark:text-neutral-100">
                            {formatCurrency(ps.net_salary)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-xs">
                <CardHeader className="p-4 pb-2.5 border-b border-neutral-100 dark:border-neutral-800/80 flex flex-row items-center justify-between">
                  <CardTitle className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 flex items-center gap-1.5">
                    <Laptop className="h-3.5 w-3.5 text-neutral-500" /> {_t("Assigned IT Assets")}
                  </CardTitle>
                  <button
                    onClick={() => navigate('/feature/hrms/assets')}
                    className="text-[11px] font-semibold text-blue-600 hover:underline cursor-pointer"
                  >
                    {_t("View All")}
                  </button>
                </CardHeader>
                <CardContent className="p-3.5">
                  {myAssets.length === 0 ? (
                    <div className="text-center py-6 text-xs text-neutral-400">{_t("No IT assets currently assigned.")}</div>
                  ) : (
                    <div className="space-y-2">
                      {myAssets.map((as, idx) => (
                        <div key={as.id || idx} className="p-2.5 rounded-lg border border-neutral-200/70 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-950/40 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <span className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 block truncate">
                              {as.brand_model || as.category}
                            </span>
                            <span className="text-[10px] font-mono text-neutral-500">
                              {as.asset_code} · {as.category}
                            </span>
                          </div>
                          <Badge variant="outline" className="text-[10px] shrink-0">
                            {as.ack_status || 'Assigned'}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>

          {/* RIGHT COLUMN (5 cols): Leave Balances, Leave/Expense Activity, Upcoming Holidays */}
          <div className="lg:col-span-5 space-y-4">
            {/* Available Leave Balances (fixed + deduplicated + progress bar) */}
            <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-xs">
              <CardHeader className="p-4 pb-2.5 border-b border-neutral-100 dark:border-neutral-800/80 flex flex-row items-center justify-between">
                <CardTitle className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 flex items-center gap-1.5">
                  <CalendarDays className="h-3.5 w-3.5 text-neutral-500" /> {_t("Available Leave Balances")}
                </CardTitle>
                <button
                  onClick={() => navigate('/feature/hrms/leaves')}
                  className="text-[11px] font-semibold text-blue-600 hover:underline cursor-pointer"
                >
                  {_t("Apply Leave")}
                </button>
              </CardHeader>
              <CardContent className="p-4 pt-3">
                {leavesList.length === 0 ? (
                  <div className="text-center py-6 text-xs text-neutral-400">{_t("No leave balances allocated for this year.")}</div>
                ) : (
                  <div className="grid grid-cols-2 gap-2.5">
                    {leavesList.map((lb, idx) => {
                      const rem = Number(lb.remaining ?? lb.remaining_days ?? 0);
                      const alloc = Number(lb.allocated ?? 0);
                      const used = Number(lb.used ?? 0);
                      const isUnpaid = lb.is_paid === 0 || String(lb.leave_type_name || '').toLowerCase().includes('unpaid');
                      const pct = alloc > 0 ? Math.min(100, Math.max(0, Math.round((rem / alloc) * 100))) : 0;

                      return (
                        <div key={lb.leave_type_id || lb.id || idx} className="p-3 rounded-lg border border-neutral-200/80 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-950/40">
                          <span className="text-[11px] font-medium text-neutral-600 dark:text-neutral-400 block truncate">
                            {lb.leave_type_name}
                          </span>
                          {isUnpaid && alloc === 0 ? (
                            <div className="mt-1">
                              <span className="text-sm font-bold text-neutral-800 dark:text-neutral-200">{_t("As Needed")}</span>
                              <span className="text-[10px] text-neutral-400 block mt-0.5">{used} {_t("days used")}</span>
                            </div>
                          ) : (
                            <>
                              <div className="mt-1 flex items-baseline gap-1">
                                <span className="text-xl font-bold font-mono text-neutral-900 dark:text-neutral-100">
                                  {Number.isInteger(rem) ? rem : rem.toFixed(1)}
                                </span>
                                <span className="text-[10px] text-neutral-400 font-normal">
                                  / {Number.isInteger(alloc) ? alloc : alloc.toFixed(1)} {_t("left")}
                                </span>
                              </div>
                              <div className="w-full h-1.5 bg-neutral-200 dark:bg-neutral-800 rounded-full overflow-hidden mt-2">
                                <div className="h-full bg-emerald-500 rounded-full transition-all" style={{ width: `${pct}%` }} />
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Recent Leave Requests & Expense Claims */}
            <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-xs">
              <CardHeader className="p-4 pb-2.5 border-b border-neutral-100 dark:border-neutral-800/80 flex flex-row items-center justify-between">
                <CardTitle className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 flex items-center gap-1.5">
                  <Receipt className="h-3.5 w-3.5 text-neutral-500" /> {_t("My Requests & Claims")}
                </CardTitle>
                <button
                  onClick={() => navigate('/feature/hrms/expenses')}
                  className="text-[11px] font-semibold text-blue-600 hover:underline cursor-pointer"
                >
                  {_t("Expenses")}
                </button>
              </CardHeader>
              <CardContent className="p-4 space-y-3">
                {leaveRequests.length === 0 && myExpenses.length === 0 ? (
                  <div className="text-center py-5 text-xs text-neutral-400">{_t("No recent leave or expense requests.")}</div>
                ) : (
                  <div className="space-y-2">
                    {leaveRequests.slice(0, 3).map((lr) => (
                      <div key={`lr-${lr.id}`} className="p-2.5 rounded-lg border border-neutral-200/70 dark:border-neutral-800 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <span className="font-semibold text-neutral-900 dark:text-neutral-100 block truncate">
                            {lr.leave_type_name} ({lr.days}d)
                          </span>
                          <span className="text-[10px] font-mono text-neutral-500">
                            {lr.from_date} → {lr.to_date}
                          </span>
                        </div>
                        <Badge variant="outline" className={`text-[10px] shrink-0 ${getStatusPillClass(lr.status)}`}>
                          {lr.status}
                        </Badge>
                      </div>
                    ))}
                    {myExpenses.slice(0, 3).map((ex) => (
                      <div key={`ex-${ex.id}`} className="p-2.5 rounded-lg border border-neutral-200/70 dark:border-neutral-800 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <span className="font-semibold text-neutral-900 dark:text-neutral-100 block truncate">
                            {ex.title}
                          </span>
                          <span className="text-[10px] font-mono text-neutral-500">
                            {ex.expense_date} · {formatCurrency(ex.amount)}
                          </span>
                        </div>
                        <Badge variant="outline" className={`text-[10px] shrink-0 ${getStatusPillClass(ex.status)}`}>
                          {ex.status}
                        </Badge>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Upcoming Company Holidays */}
            <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-xs">
              <CardHeader className="p-4 pb-2.5 border-b border-neutral-100 dark:border-neutral-800/80 flex flex-row items-center justify-between">
                <CardTitle className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-neutral-500" /> {_t("Upcoming Holidays")}
                </CardTitle>
                <button
                  onClick={() => navigate('/feature/hrms/holidays')}
                  className="text-[11px] font-semibold text-blue-600 hover:underline cursor-pointer"
                >
                  {_t("Calendar")}
                </button>
              </CardHeader>
              <CardContent className="p-4 pt-3">
                {holidays.length === 0 ? (
                  <div className="text-center py-5 text-xs text-neutral-400">{_t("No upcoming holidays scheduled.")}</div>
                ) : (
                  <div className="space-y-2">
                    {holidays.map((hol, idx) => {
                      const countdown = getDaysUntil(hol.from_date);
                      return (
                        <div key={idx} className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-neutral-200/70 dark:border-neutral-800 bg-neutral-50/60 dark:bg-neutral-950/30">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="px-2 py-1 rounded bg-neutral-900 dark:bg-neutral-800 text-white text-[10px] font-mono font-bold shrink-0">
                              {formatDate(hol.from_date)}
                            </div>
                            <span className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                              {hol.title}
                            </span>
                          </div>
                          {countdown && (
                            <Badge variant="outline" className="text-[10px] shrink-0">
                              {countdown}
                            </Badge>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    );
  }

  // ══════════════════════════════════════════════════════════════════════════
  // EXECUTIVE HR INTELLIGENCE VIEW (ADMIN & MANAGERS)
  // ══════════════════════════════════════════════════════════════════════════
  return (
    <div className="space-y-6 pb-12">
      {/* Executive Command Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-neutral-200/80 dark:border-neutral-800">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
              {_t("Executive HR Intelligence Dashboard")}
            </h1>
            <Badge variant="outline" className="text-xs px-2.5 py-0.5 border-neutral-200 dark:border-neutral-800 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 gap-1">
              <Sparkles className="h-3 w-3" /> {_t("Live Analytics")}
            </Badge>
          </div>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
            {_t("Real-time workforce velocity, overtime expenditure pacing, tenure waterfall, and talent retention.")}
          </p>
        </div>

        {/* Action Toolbar */}
        <div className="flex items-center gap-2 flex-wrap">
          <Button
            variant="outline"
            size="sm"
            onClick={fetchDashboardData}
            disabled={refreshing}
            className="h-8 text-xs gap-1.5 border-neutral-200 dark:border-neutral-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-neutral-500 ${refreshing ? 'animate-spin' : ''}`} />
            {_t("Refresh")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleExportSummary}
            className="h-8 text-xs gap-1.5 border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-800"
          >
            <Download className="h-3.5 w-3.5 text-neutral-500" />
            {_t("Export Excel")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate('/feature/hrms/work-updates')}
            className="h-8 text-xs gap-1.5 border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-800"
          >
            <ClipboardCheck className="h-3.5 w-3.5 text-blue-600" />
            {_t("Work Updates")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate('/feature/hrms/contractors')}
            className="h-8 text-xs gap-1.5 border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-800"
          >
            <Briefcase className="h-3.5 w-3.5 text-sky-500" />
            {_t("Contractors (")}{data.contractors_summary?.active_contractors ?? 4})
          </Button>
          <Button
            size="sm"
            className="h-8 text-xs gap-1.5 bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 font-semibold shadow-xs"
            onClick={() => navigate('/feature/hrms/employees')}
          >
            <Users className="h-3.5 w-3.5" /> {_t("Staff Directory")}
          </Button>
        </div>
      </div>

      {/* 6 Executive Metric KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        {/* Card 1: Total Active Staff */}
        <Card
          className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-2xs hover:shadow-xs transition-all cursor-pointer"
          onClick={() => navigate('/feature/hrms/employees')}
        >
          <CardContent className="p-3.5">
            <div className="flex items-center justify-between text-neutral-500 mb-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider">{_t("Active Staff")}</span>
              <Users className="h-3.5 w-3.5 text-sky-500" />
            </div>
            <div className="text-xl sm:text-2xl font-bold font-mono text-neutral-900 dark:text-neutral-100">
              {totalEmployees}
            </div>
            <div className="text-[10px] text-neutral-400 mt-1 flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              {_t("100% operational")}
            </div>
          </CardContent>
        </Card>

        {/* Card 2: Present Today */}
        <Card
          className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-2xs hover:shadow-xs transition-all cursor-pointer"
          onClick={() => navigate('/feature/hrms/attendance')}
        >
          <CardContent className="p-3.5">
            <div className="flex items-center justify-between text-neutral-500 mb-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider">{_t("Present Today")}</span>
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
            </div>
            <div className="text-xl sm:text-2xl font-bold font-mono text-emerald-600 dark:text-emerald-400">
              {presentCount}
            </div>
            <div className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium mt-1">
              {attendanceRate}{_t("% punch adherence")}
            </div>
          </CardContent>
        </Card>

        {/* Card 3: Punctuality */}
        <Card
          className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-2xs hover:shadow-xs transition-all cursor-pointer"
          onClick={() => navigate('/feature/hrms/attendance')}
        >
          <CardContent className="p-3.5">
            <div className="flex items-center justify-between text-neutral-500 mb-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider">{_t("On-Time Punch")}</span>
              <Activity className="h-3.5 w-3.5 text-amber-500" />
            </div>
            <div className="text-xl sm:text-2xl font-bold font-mono text-neutral-900 dark:text-neutral-100">
              {punctualityRate}%
            </div>
            <div className="text-[10px] text-amber-600 dark:text-amber-400 font-medium mt-1">
              {lateCount} {_t("marked late")}
            </div>
          </CardContent>
        </Card>

        {/* Card 4: Overtime Expenditure */}
        <Card
          className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-2xs hover:shadow-xs transition-all cursor-pointer"
          onClick={() => navigate('/feature/hrms/overtime')}
        >
          <CardContent className="p-3.5">
            <div className="flex items-center justify-between text-neutral-500 mb-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider">{_t("Overtime Pay")}</span>
              <Timer className="h-3.5 w-3.5 text-sky-500" />
            </div>
            <div className="text-xl sm:text-2xl font-bold font-mono text-sky-600 dark:text-sky-400">
              {formatCurrency(totalOtPayout)}
            </div>
            <div className="text-[10px] text-neutral-400 mt-1">
              {totalOtHours.toFixed(1)} {_t("hrs billed")}
            </div>
          </CardContent>
        </Card>

        {/* Card 5: Monthly Payroll Commitment */}
        <Card
          className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-2xs hover:shadow-xs transition-all cursor-pointer"
          onClick={() => navigate('/feature/hrms/payroll')}
        >
          <CardContent className="p-3.5">
            <div className="flex items-center justify-between text-neutral-500 mb-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider">{_t("Monthly Payroll")}</span>
              <Wallet className="h-3.5 w-3.5 text-purple-500" />
            </div>
            <div className="text-xl sm:text-2xl font-bold font-mono text-neutral-900 dark:text-neutral-100">
              {formatCurrency(totalMonthlyPayroll)}
            </div>
            <div className="text-[10px] text-neutral-400 mt-1 font-mono">
              {_t("Avg:")} {formatCurrency(avgSalaryPerHead)}/mo
            </div>
          </CardContent>
        </Card>

        {/* Card 6: Pending Approvals */}
        <Card
          className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-2xs hover:shadow-xs transition-all cursor-pointer"
          onClick={() => navigate('/feature/hrms/leaves')}
        >
          <CardContent className="p-3.5">
            <div className="flex items-center justify-between text-neutral-500 mb-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider">{_t("Pending Leaves")}</span>
              <AlertCircle className="h-3.5 w-3.5 text-rose-500" />
            </div>
            <div className="text-xl sm:text-2xl font-bold font-mono text-rose-600 dark:text-rose-400">
              {data.pending_leave_count || 0}
            </div>
            <div className="text-[10px] text-rose-600 dark:text-rose-400 font-medium mt-1">
              {_t("Requires manager review")}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Main Analytics Row: Interactive Chart & Today's Timekeeping Waterfall */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Left 2 Cols: Interactive Multi-Series Chart */}
        <Card className="lg:col-span-2 border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-xs flex flex-col justify-between">
          <CardHeader className="p-4 pb-2 border-b border-neutral-100 dark:border-neutral-800/80 flex flex-row items-center justify-between">
            <div>
              <CardTitle className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 flex items-center gap-1.5">
                <BarChart3 className="h-3.5 w-3.5 text-neutral-500" />
                {_t("Workforce Intelligence & Velocity Curves")}
              </CardTitle>
              <CardDescription className="text-[11px] text-neutral-500 mt-0.5">
                {_t("Interactive historical trajectory across attendance adherence, overtime payout pacing, and payroll")}
              </CardDescription>
            </div>
            <Badge variant="outline" className="text-[10px] font-mono">
              {_t("Live BI Stream")}
            </Badge>
          </CardHeader>
          <CardContent className="p-4 pt-3">
            <InteractiveWorkforceChart
              attendanceTrend={data.attendance_trend || []}
              overtimeVelocity={data.overtime_velocity || []}
              departmentBudget={data.department_budget || []}
            />
          </CardContent>
        </Card>

        {/* Right Col: Today's Timekeeping Roster Status */}
        <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-xs flex flex-col justify-between">
          <CardHeader className="flex flex-row items-center justify-between p-4 pb-2 border-b border-neutral-100 dark:border-neutral-800/80">
            <div>
              <CardTitle className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-neutral-500" />
                {_t("Today's Timekeeping Status")}
              </CardTitle>
              <CardDescription className="text-[11px] text-neutral-500 mt-0.5">{_t("Punch compliance across roster")}</CardDescription>
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 text-xs text-neutral-500 hover:text-neutral-900 dark:hover:text-white px-2"
              onClick={() => navigate('/feature/hrms/attendance')}
            >
              {_t("Roster")} <ChevronRight className="h-3.5 w-3.5 ml-0.5" />
            </Button>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 p-4 pt-3">
            {/* Segmented Visual Bar */}
            <div className="flex flex-col gap-1.5">
              <div className="flex justify-between text-xs text-neutral-500">
                <span className="font-medium">{_t("Summary Breakdown")}</span>
                <span className="font-semibold text-neutral-800 dark:text-neutral-200">{presentCount} / {totalEmployees} {_t("active")}</span>
              </div>
              <div className="h-2.5 w-full bg-neutral-100 dark:bg-neutral-800 rounded-full overflow-hidden flex shadow-2xs">
                {presentCount > 0 && (
                  <div
                    style={{ width: `${(presentCount / (totalEmployees || 1)) * 100}%` }}
                    className="bg-emerald-500 h-full"
                    title={`Present: ${presentCount}`}
                  />
                )}
                {lateCount > 0 && (
                  <div
                    style={{ width: `${(lateCount / (totalEmployees || 1)) * 100}%` }}
                    className="bg-amber-500 h-full"
                    title={`Late: ${lateCount}`}
                  />
                )}
                {onLeaveCount > 0 && (
                  <div
                    style={{ width: `${(onLeaveCount / (totalEmployees || 1)) * 100}%` }}
                    className="bg-purple-500 h-full"
                    title={`On Leave: ${onLeaveCount}`}
                  />
                )}
                {absentCount > 0 && (
                  <div
                    style={{ width: `${(absentCount / (totalEmployees || 1)) * 100}%` }}
                    className="bg-rose-500 h-full"
                    title={`Absent: ${absentCount}`}
                  />
                )}
              </div>
            </div>

            {/* 6 Grid Metrics */}
            <div className="grid grid-cols-3 gap-2 pt-1">
              {[
                { label: 'Present', count: presentCount, dot: 'bg-emerald-500' },
                { label: 'Late', count: lateCount, dot: 'bg-amber-500' },
                { label: 'On Leave', count: onLeaveCount, dot: 'bg-purple-500' },
                { label: 'Half Day', count: halfDayCount, dot: 'bg-orange-500' },
                { label: 'Absent', count: absentCount, dot: 'bg-rose-500' },
                { label: 'Not Marked', count: notMarked, dot: 'bg-neutral-400' },
              ].map(item => (
                <div
                  key={item.label}
                  className="bg-neutral-50 dark:bg-neutral-950/50 border border-neutral-200/80 dark:border-neutral-800 rounded-lg p-2 text-center hover:bg-neutral-100/70 transition-colors"
                >
                  <div className="flex items-center justify-center gap-1.5 mb-1">
                    <span className={`h-1.5 w-1.5 rounded-full ${item.dot}`} />
                    <span className="text-[10px] text-neutral-500 font-medium">{item.label}</span>
                  </div>
                  <div className="text-base font-bold font-mono text-neutral-900 dark:text-neutral-100">{item.count}</div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Middle Row: Department Headcount & Tenure Waterfall */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Department Distribution & Payroll Share */}
        <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-xs flex flex-col justify-between">
          <CardHeader className="flex flex-row items-center justify-between p-4 pb-2 border-b border-neutral-100 dark:border-neutral-800/80">
            <div>
              <CardTitle className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 flex items-center gap-1.5">
                <Building className="h-3.5 w-3.5 text-neutral-500" />
                <span>{_t("Department Headcount & Budget Share")}</span>
              </CardTitle>
              <CardDescription className="text-[11px] text-neutral-500 mt-0.5">{_t("Salary commitment across operational business units")}</CardDescription>
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 text-xs text-neutral-500 hover:text-neutral-900 dark:hover:text-white px-2"
              onClick={() => navigate('/feature/hrms/departments')}
            >
              {_t("Manage")} <ChevronRight className="h-3.5 w-3.5 ml-0.5" />
            </Button>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 p-4 pt-3">
            {data.department_budget?.length > 0 ? (
              data.department_budget.map((dept) => {
                const maxPay = Math.max(...data.department_budget.map(d => parseFloat(d.total_payroll) || 1), 1);
                const pct = Math.min(100, Math.max(5, Math.round(((parseFloat(dept.total_payroll) || 0) / maxPay) * 100)));
                const sharePct = totalMonthlyPayroll > 0 ? Math.round(((parseFloat(dept.total_payroll) || 0) / totalMonthlyPayroll) * 100) : 0;

                return (
                  <div key={dept.department_name} className="flex flex-col gap-1.5">
                    <div className="flex justify-between items-center text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-neutral-800 dark:text-neutral-200">{dept.department_name}</span>
                        <span className="text-[10px] text-neutral-400 font-mono">({dept.headcount} {_t("staff)")}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-neutral-400">{sharePct}{_t("% budget")}</span>
                        <span className="font-mono text-[11px] font-bold text-neutral-800 dark:text-neutral-200 bg-neutral-100 dark:bg-neutral-800 px-2 py-0.5 rounded border border-neutral-200/80 dark:border-neutral-700">
                          {formatCurrency(dept.total_payroll)}
                        </span>
                      </div>
                    </div>
                    <div className="h-2 w-full bg-neutral-100 dark:bg-neutral-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-neutral-900 dark:bg-neutral-100 rounded-full transition-all duration-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="text-center py-8 text-neutral-400 text-xs">{_t("No department data configured yet.")}</div>
            )}
          </CardContent>
        </Card>

        {/* Talent Retention & Tenure Brackets */}
        <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-xs flex flex-col justify-between">
          <CardHeader className="flex flex-row items-center justify-between p-4 pb-2 border-b border-neutral-100 dark:border-neutral-800/80">
            <div>
              <CardTitle className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-neutral-500" />
                <span>{_t("Tenure Waterfall & Diversity Structure")}</span>
              </CardTitle>
              <CardDescription className="text-[11px] text-neutral-500 mt-0.5">{_t("Staff longevity and demographic distribution")}</CardDescription>
            </div>
            <Badge variant="outline" className="text-[10px] text-emerald-600 bg-emerald-50 border-emerald-200">
              {_t("High Retention")}
            </Badge>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 p-4 pt-3">
            {/* Tenure Waterfall Brackets */}
            <div className="space-y-2">
              <span className="text-[11px] font-bold text-neutral-500 uppercase tracking-wider block">
                {_t("Workforce Tenure Brackets")}
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  { label: '< 6 Months', count: data.tenure_distribution?.under_6m || 0, sub: 'New Onboarding' },
                  { label: '6 - 12 Months', count: data.tenure_distribution?.m6_to_1y || 0, sub: 'Probation' },
                  { label: '1 - 2 Years', count: data.tenure_distribution?.y1_to_2y || 0, sub: 'Core Talent' },
                  { label: '2+ Years', count: data.tenure_distribution?.over_2y || 0, sub: 'Veterans' },
                ].map(bracket => (
                  <div key={bracket.label} className="p-2.5 rounded-lg border border-neutral-200/80 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950/40 text-center">
                    <span className="text-[10px] text-neutral-400 block">{bracket.label}</span>
                    <span className="text-base font-bold font-mono text-neutral-900 dark:text-neutral-100">{bracket.count}</span>
                    <span className="text-[9px] text-neutral-500 block truncate">{bracket.sub}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Gender Diversity Ratio Bar */}
            <div className="space-y-1.5 pt-2 border-t border-neutral-100 dark:border-neutral-800">
              <div className="flex justify-between items-center text-xs">
                <span className="text-neutral-600 dark:text-neutral-400 font-medium">{_t("Gender Diversity Breakdown")}</span>
                <span className="text-[11px] text-neutral-400 font-mono">
                  {(data.gender_distribution || []).map(g => `${g.gender}: ${g.count}`).join(' · ')}
                </span>
              </div>
              <div className="h-2 w-full bg-neutral-100 dark:bg-neutral-800 rounded-full overflow-hidden flex">
                {(data.gender_distribution || []).map((g, idx) => {
                  const pct = totalEmployees > 0 ? (g.count / totalEmployees) * 100 : 0;
                  const bg = idx === 0 ? 'bg-sky-500' : idx === 1 ? 'bg-pink-500' : 'bg-amber-500';
                  return (
                    <div key={g.gender} style={{ width: `${pct}%` }} className={`${bg} h-full`} title={`${g.gender}: ${g.count}`} />
                  );
                })}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Bottom Grid: Recruitment Pipeline & Employee Milestones */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Recruitment ATS Insights (2 Cols) */}
        <Card className="lg:col-span-2 border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-xs">
          <CardHeader className="flex flex-row items-center justify-between p-4 pb-2 border-b border-neutral-100 dark:border-neutral-800/80">
            <div>
              <CardTitle className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 flex items-center gap-1.5">
                <UserPlus className="h-3.5 w-3.5 text-neutral-500" />
                <span>{_t("Recruitment & Candidate Pipeline (ATS)")}</span>
              </CardTitle>
              <CardDescription className="text-[11px] text-neutral-500 mt-0.5">{_t("Vacancies, evaluation rounds, and applicant flow")}</CardDescription>
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 text-xs text-neutral-500 hover:text-neutral-900 dark:hover:text-white px-2"
              onClick={() => navigate('/feature/hrms/recruitment')}
            >
              {_t("Open ATS")} <ChevronRight className="h-3.5 w-3.5 ml-0.5" />
            </Button>
          </CardHeader>
          <CardContent className="p-4 pt-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
              {[
                { label: 'Active Openings', value: data.recruitment?.active_jobs_count || 0, icon: Briefcase },
                { label: 'In-Process Candidates', value: data.recruitment?.candidates_count || 0, icon: Users },
                { label: 'Scheduled Interviews', value: data.recruitment?.interviews_count || 0, icon: Calendar },
              ].map(stat => (
                <div
                  key={stat.label}
                  className="p-3 bg-neutral-50 dark:bg-neutral-950/50 border border-neutral-200/80 dark:border-neutral-800 rounded-lg flex items-center justify-between"
                >
                  <div>
                    <span className="text-[10px] text-neutral-400 block">{stat.label}</span>
                    <span className="text-lg font-bold font-mono text-neutral-900 dark:text-neutral-100">{stat.value}</span>
                  </div>
                  <stat.icon className="h-4 w-4 text-neutral-400" />
                </div>
              ))}
            </div>

            {/* Candidate Stream */}
            <div className="space-y-2">
              <span className="text-[11px] font-bold text-neutral-500 uppercase tracking-wider block">
                {_t("Recent Applicant Pipeline")}
              </span>
              <div className="divide-y divide-neutral-100 dark:divide-neutral-800 border border-neutral-200/80 dark:border-neutral-800 rounded-lg overflow-hidden">
                {!data.recruitment?.recent_candidates || data.recruitment.recent_candidates.length === 0 ? (
                  <div className="text-center py-6 text-neutral-400 text-xs">{_t("No active applications.")}</div>
                ) : (
                  data.recruitment.recent_candidates.slice(0, 4).map(cand => (
                    <div key={cand.id} className="p-2.5 flex items-center justify-between bg-white dark:bg-neutral-900/60 hover:bg-neutral-50/70">
                      <div>
                        <span className="font-semibold text-xs text-neutral-900 dark:text-neutral-100">{cand.first_name} {cand.last_name}</span>
                        <span className="text-[11px] text-neutral-400 block">{cand.job_title} · {cand.experience_years} {_t("yrs exp")}</span>
                      </div>
                      <Badge variant="outline" className="text-[10px] font-medium font-mono">
                        {cand.stage}
                      </Badge>
                    </div>
                  ))
                )}
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Culture & Upcoming Milestones (1 Col) */}
        <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-xs flex flex-col justify-between">
          <CardHeader className="flex flex-row items-center justify-between p-4 pb-2 border-b border-neutral-100 dark:border-neutral-800/80">
            <div>
              <CardTitle className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 flex items-center gap-1.5">
                <Cake className="h-3.5 w-3.5 text-neutral-500" />
                <span>{_t("Culture & Milestones")}</span>
              </CardTitle>
              <CardDescription className="text-[11px] text-neutral-500 mt-0.5">{_t("Birthdays & recent joiners")}</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="p-4 pt-3 space-y-4">
            {/* Upcoming Birthdays */}
            <div className="space-y-2">
              <span className="text-[10px] font-bold text-neutral-500 uppercase tracking-wider block">
                {_t("Birthdays This Week")}
              </span>
              {data.upcoming_birthdays?.length > 0 ? (
                <div className="space-y-1.5">
                  {data.upcoming_birthdays.map((b, i) => (
                    <div key={i} className="flex items-center justify-between p-2 rounded-md bg-amber-50/60 dark:bg-amber-950/20 border border-amber-100 dark:border-amber-900/40 text-xs">
                      <div className="flex items-center gap-2">
                        <Cake className="h-3.5 w-3.5 text-amber-500" />
                        <span className="font-medium text-neutral-800 dark:text-neutral-200">{b.first_name} {b.last_name}</span>
                      </div>
                      <span className="font-mono text-[10px] text-neutral-500">{formatDate(b.dob)}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-neutral-400 text-[11px] py-2">{_t("No birthdays in the next 7 days.")}</div>
              )}
            </div>

            {/* Recent Hires */}
            <div className="space-y-2 pt-2 border-t border-neutral-100 dark:border-neutral-800">
              <span className="text-[10px] font-bold text-neutral-500 uppercase tracking-wider block">
                {_t("New Team Members (Last 30 Days)")}
              </span>
              {data.recent_hires?.length > 0 ? (
                <div className="space-y-1.5">
                  {data.recent_hires.map((h, i) => (
                    <div key={i} className="flex items-center justify-between p-2 rounded-md bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-100 dark:border-emerald-900/40 text-xs">
                      <div>
                        <span className="font-medium text-neutral-800 dark:text-neutral-200">{h.first_name} {h.last_name}</span>
                        <span className="text-[10px] text-neutral-400 block">{h.department_name || 'General'}</span>
                      </div>
                      <span className="font-mono text-[10px] text-neutral-500">{formatDate(h.date_of_joining)}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-neutral-400 text-[11px] py-2">{_t("No new team joiners in the last 30 days.")}</div>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Third-Party & Contractor Workforce Executive Overview */}
      <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-xs">
        <CardHeader className="flex flex-row items-center justify-between p-4 pb-3 border-b border-neutral-100 dark:border-neutral-800/80">
          <div>
            <CardTitle className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 flex items-center gap-1.5">
              <Briefcase className="h-3.5 w-3.5 text-sky-500" />
              <span>{_t("Third-Party & Contractual Workforce Management")}</span>
            </CardTitle>
            <CardDescription className="text-[11px] text-neutral-500 mt-0.5">
              {_t("Staffing vendor agencies, active deployments, rate cards, and billing reconciliation")}
            </CardDescription>
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 text-xs text-neutral-500 hover:text-neutral-900 dark:hover:text-white px-2"
            onClick={() => navigate('/feature/hrms/contractors')}
          >
            {_t("Manage Contractors")} <ChevronRight className="h-3.5 w-3.5 ml-0.5" />
          </Button>
        </CardHeader>
        <CardContent className="p-4 pt-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 bg-neutral-50 dark:bg-neutral-950/50 border border-neutral-200/80 dark:border-neutral-800 rounded-lg">
              <span className="text-[10px] text-neutral-400 block font-medium uppercase">{_t("Active Contractors")}</span>
              <span className="text-xl font-bold font-mono text-neutral-900 dark:text-neutral-100 mt-0.5 block">
                {data.contractors_summary?.active_contractors ?? 4}
              </span>
              <span className="text-[10px] text-emerald-600 font-medium mt-0.5 block">{_t("Active work-orders")}</span>
            </div>
            <div className="p-3 bg-neutral-50 dark:bg-neutral-950/50 border border-neutral-200/80 dark:border-neutral-800 rounded-lg">
              <span className="text-[10px] text-neutral-400 block font-medium uppercase">{_t("Staffing Agencies")}</span>
              <span className="text-xl font-bold font-mono text-neutral-900 dark:text-neutral-100 mt-0.5 block">
                {data.contractors_summary?.active_vendors ?? 3}
              </span>
              <span className="text-[10px] text-neutral-500 mt-0.5 block">{_t("Active partner agencies")}</span>
            </div>
            <div className="p-3 bg-neutral-50 dark:bg-neutral-950/50 border border-neutral-200/80 dark:border-neutral-800 rounded-lg">
              <span className="text-[10px] text-neutral-400 block font-medium uppercase">{_t("Pending Invoices")}</span>
              <span className="text-xl font-bold font-mono text-neutral-900 dark:text-neutral-100 mt-0.5 block">
                {data.contractors_summary?.pending_invoices_count ?? 0}
              </span>
              <span className="text-[10px] text-amber-600 font-medium mt-0.5 block">{_t("Awaiting approval")}</span>
            </div>
            <div className="p-3 bg-neutral-50 dark:bg-neutral-950/50 border border-neutral-200/80 dark:border-neutral-800 rounded-lg">
              <span className="text-[10px] text-neutral-400 block font-medium uppercase">{_t("Quick Actions")}</span>
              <div className="flex items-center gap-1.5 mt-1.5">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-[11px] px-2 border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                  onClick={() => navigate('/feature/hrms/contractors')}
                >
                  {_t("Deploy Staff")}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-[11px] px-2 border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                  onClick={() => navigate('/feature/hrms/contractors')}
                >
                  {_t("Invoices")}
                </Button>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};

export default HRMSDashboard;
