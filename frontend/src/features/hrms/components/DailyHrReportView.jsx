import React, { useState, useEffect, useCallback, useMemo } from 'react';
import * as XLSX from 'xlsx';
import {
  MessageSquare,
  FileSpreadsheet,
  Copy,
  Check,
  RefreshCw,
  SlidersHorizontal,
  ChevronLeft,
  ChevronRight,
  Save,
  ExternalLink,
  Clock,
  Calendar,
  AlertTriangle,
  Users,
  Search,
} from 'lucide-react';
import { apiBaseUrl, crmFetch } from '../../../utils/env.js';
import { Card, CardHeader, CardTitle, CardContent } from '../../../components/ui/card';
import { Button } from '../../../components/ui/button';
import { Badge } from '../../../components/ui/badge';
import { Input } from '../../../components/ui/input';
import { Select } from '../../../components/ui/select';
import { useI18n } from '../../../i18n/I18nContext';
import {
  getAttendanceSourceMeta,
  formatAuditTimestamp,
  isUnpunchedAttendance,
} from '../utils/attendanceAudit';

function shiftDateStr(dateStr, deltaDays) {
  const parts = String(dateStr || '').split('-').map((n) => parseInt(n, 10));
  const d = parts.length === 3 && !parts.some(Number.isNaN)
    ? new Date(parts[0], parts[1] - 1, parts[2])
    : new Date();
  d.setDate(d.getDate() + deltaDays);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function formatTimeClient(timeStr, mode = '12h') {
  if (!timeStr || timeStr === '00:00:00') return null;
  const parts = String(timeStr).split(':');
  const hh = parseInt(parts[0], 10);
  const mm = parseInt(parts[1] || '0', 10);
  if (Number.isNaN(hh) || Number.isNaN(mm)) return timeStr;
  const pad = (n) => String(n).padStart(2, '0');
  if (mode === '24h') return `${pad(hh)}:${pad(mm)}`;
  const suffix = hh >= 12 ? 'pm' : 'am';
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${pad(h12)}:${pad(mm)} ${suffix}`;
}

function buildWhatsAppMessageClient(reportDate, dayName, holidayName, rows, cfg) {
  if (!reportDate) return '';
  const [y, m, d] = reportDate.split('-');
  const shortYear = y ? y.slice(-2) : '';
  const headerDate = d && m ? `${d}.${m}.${shortYear}` : reportDate;

  const lines = [];
  lines.push(`*${headerDate} - ${dayName || ''}*`);
  const req = Math.max(0, Number(cfg.required_work_updates ?? 4));
  const note = String(cfg.header_note || '').trim() || `(Total Work updates required - ${req} (including logout))`;
  lines.push(` ${note}`);
  if (holidayName) {
    lines.push(`_Holiday: ${holidayName}_`);
  }
  lines.push('');

  rows.forEach((row) => {
    if (!cfg.include_absent && ['Absent', 'Not Marked'].includes(row.status)) {
      return;
    }
    const name = cfg.short_names && row.first_name ? row.first_name : row.full_name;
    lines.push(`${name} -`);

    const loginFmt = formatTimeClient(row.clock_in, cfg.time_format);
    const logoutFmt = formatTimeClient(row.clock_out, cfg.time_format);

    if (row.status === 'On Leave' || row.status === 'Leave') {
      lines.push('LEAVE');
    } else if (row.status === 'Absent') {
      lines.push('ABSENT');
    } else if (row.status === 'Not Marked') {
      lines.push('NOT MARKED');
    } else if (!loginFmt && !logoutFmt) {
      lines.push(String(row.status || 'PRESENT').toUpperCase());
    } else {
      lines.push(`Login - ${loginFmt || 'Pending'}`);
      lines.push(`Logout - ${logoutFmt || 'Pending'}`);
      if (row.total_time_label) {
        lines.push(`Total Time - ${row.total_time_label}`);
      }
      if (cfg.show_work_updates && req > 0) {
        lines.push(`Work Updates - ${row.work_updates_count}/${req}`);
      }
    }

    const flags = [];
    if (row.status === 'Late') flags.push('Late Login');
    if (row.status === 'Half-Day' || row.status === 'Half Day') {
      flags.push('Half Day');
    } else if (
      cfg.half_day_on_single_update &&
      Number(row.work_updates_count) === 1 &&
      (loginFmt || ['Present', 'Late'].includes(row.status))
    ) {
      flags.push('Half Day for one update in a day');
    }
    if (row.work_mode === 'wfh') flags.push('WFH');

    flags.forEach((fl) => lines.push(`(${fl})`));
    lines.push('');
  });

  return lines.join('\n').trimEnd();
}

export default function DailyHrReportView({
  tenantId,
  selectedDate,
  onDateChange,
  departments = [],
  toast,
}) {
  const { t: _t } = useI18n();

  const [loading, setLoading] = useState(true);
  const [report, setReport] = useState(null);
  const [deptFilter, setDeptFilter] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [configOpen, setConfigOpen] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [copied, setCopied] = useState(false);

  const [cfg, setCfg] = useState({
    required_work_updates: 4,
    header_note: '(Total Work updates required - 4 (including logout))',
    show_work_updates: true,
    half_day_on_single_update: true,
    include_absent: true,
    short_names: true,
    time_format: '12h',
  });
  const [customWhatsappText, setCustomWhatsappText] = useState(null);

  const fetchDailyReport = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        action: 'daily_report',
        tenant_id: String(tenantId || 1),
        date: selectedDate,
      });
      if (deptFilter) params.set('department', deptFilter);
      const res = await crmFetch(`${apiBaseUrl}/hrms/attendance?${params.toString()}`);
      const data = await res.json();
      if (data.success && data.data) {
        setReport(data.data);
        if (data.data.config) {
          setCfg(data.data.config);
        }
        setCustomWhatsappText(null);
      } else {
        toast?.error?.(data.error || _t('Failed to load daily HR report.'));
      }
    } catch {
      toast?.error?.(_t('Network error loading daily HR report.'));
    } finally {
      setLoading(false);
    }
  }, [tenantId, selectedDate, deptFilter, toast, _t]);

  useEffect(() => {
    fetchDailyReport();
  }, [fetchDailyReport]);

  const filteredRows = useMemo(() => {
    const list = report?.rows || [];
    const q = searchTerm.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (r) =>
        r.full_name.toLowerCase().includes(q) ||
        (r.emp_code || '').toLowerCase().includes(q) ||
        (r.department_name || '').toLowerCase().includes(q)
    );
  }, [report?.rows, searchTerm]);

  const liveWhatsappText = useMemo(() => {
    if (customWhatsappText !== null) return customWhatsappText;
    if (!report) return '';
    return buildWhatsAppMessageClient(
      report.date,
      report.day_name,
      report.holiday_name,
      filteredRows,
      cfg
    );
  }, [customWhatsappText, report, filteredRows, cfg]);

  const handleSaveConfig = async (e) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const res = await crmFetch(`${apiBaseUrl}/hrms/attendance?action=daily_report_config`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenant_id: tenantId,
          ...cfg,
        }),
      });
      const data = await res.json();
      if (data.success) {
        toast?.success?.(data.message || _t('Daily HR report rules saved.'));
        setConfigOpen(false);
        fetchDailyReport();
      } else {
        toast?.error?.(data.error || _t('Failed to save settings.'));
      }
    } catch {
      toast?.error?.(_t('Network error saving report rules.'));
    } finally {
      setSavingConfig(false);
    }
  };

  const handleCopyWhatsApp = async () => {
    if (!liveWhatsappText) return;
    try {
      await navigator.clipboard.writeText(liveWhatsappText);
      setCopied(true);
      toast?.success?.(_t('WhatsApp HR report copied to clipboard!'));
      setTimeout(() => setCopied(false), 2500);
    } catch {
      toast?.error?.(_t('Could not copy automatically. Select and copy from the preview box.'));
    }
  };

  const handleOpenWhatsApp = () => {
    if (!liveWhatsappText) return;
    window.open(`https://wa.me/?text=${encodeURIComponent(liveWhatsappText)}`, '_blank', 'noopener,noreferrer');
  };

  const handleExportExcel = () => {
    if (!report) return;
    try {
      const sheetRows = filteredRows.map((r) => {
        const flags = [...(r.flags || [])];
        const srcMeta = getAttendanceSourceMeta(r);
        return {
          'Emp Code': r.emp_code || '',
          Employee: r.full_name,
          Department: r.department_name || '',
          Status: r.status,
          'Work Mode': r.work_mode === 'wfh' ? 'WFH' : r.work_mode === 'office' ? 'Office' : '',
          Office: r.office_name || '',
          Login: formatTimeClient(r.clock_in, cfg.time_format) || '',
          Logout: formatTimeClient(r.clock_out, cfg.time_format) || '',
          'Total Time': r.total_time_label || '',
          'Total Hours': r.total_hours ?? '',
          'Work Updates': r.work_updates_count,
          'Required Updates': cfg.required_work_updates,
          Source: srcMeta?.label || '',
          'Marked By': r.marked_by_name || '',
          'Marked At': formatAuditTimestamp(r.marked_at) || '',
          Device: r.punch_device || '',
          'Flags / Tags': flags.join(', '),
          Remarks: r.remarks || '',
        };
      });

      const sum = report.summary || {};
      const summaryRows = [
        { Metric: 'Report Date', Value: `${report.date} (${report.day_name || ''})` },
        { Metric: 'Required Work Updates', Value: cfg.required_work_updates },
        { Metric: 'Total Staff', Value: sum.total || 0 },
        { Metric: 'Present (incl. Late)', Value: sum.present || 0 },
        { Metric: 'Late Login', Value: sum.late || 0 },
        { Metric: 'WFH', Value: sum.wfh || 0 },
        { Metric: 'Half-Day', Value: sum.half_day || 0 },
        { Metric: 'On Leave', Value: sum.on_leave || 0 },
        { Metric: 'Absent', Value: sum.absent || 0 },
        { Metric: 'Not Marked', Value: sum.not_marked || 0 },
        { Metric: 'Updates Target Met', Value: sum.updates_met || 0 },
      ];

      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.json_to_sheet(sheetRows);
      const wsSum = XLSX.utils.json_to_sheet(summaryRows);
      XLSX.utils.book_append_sheet(wb, ws, 'Daily HR Report');
      XLSX.utils.book_append_sheet(wb, wsSum, 'Summary');
      XLSX.writeFile(wb, `Daily_HR_Report_${report.date}.xlsx`);
      toast?.success?.(_t('Daily HR Report downloaded as Excel!'));
    } catch {
      toast?.error?.(_t('Failed to export Excel file.'));
    }
  };

  const sum = report?.summary || {};

  return (
    <div className="space-y-4 animate-in fade-in-50">
      {/* Control Toolbar */}
      <Card className="border border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 shadow-2xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center border border-neutral-200 dark:border-neutral-800 rounded-lg overflow-hidden bg-neutral-50 dark:bg-neutral-950">
              <button
                type="button"
                onClick={() => onDateChange(shiftDateStr(selectedDate, -1))}
                className="p-2 hover:bg-neutral-200/60 dark:hover:bg-neutral-800 text-neutral-600 cursor-pointer"
                title={_t('Previous Day')}
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <div className="flex items-center gap-1.5 px-2">
                <Calendar className="h-3.5 w-3.5 text-neutral-400" />
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => e.target.value && onDateChange(e.target.value)}
                  className="bg-transparent text-xs font-semibold text-neutral-900 dark:text-neutral-100 focus:outline-none py-1"
                />
              </div>
              <button
                type="button"
                onClick={() => onDateChange(shiftDateStr(selectedDate, 1))}
                className="p-2 hover:bg-neutral-200/60 dark:hover:bg-neutral-800 text-neutral-600 cursor-pointer"
                title={_t('Next Day')}
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onDateChange(shiftDateStr(new Date().toISOString().slice(0, 10), -1))}
              className="h-8 text-xs"
            >
              {_t('Yesterday')}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onDateChange(new Date().toISOString().slice(0, 10))}
              className="h-8 text-xs"
            >
              {_t('Today')}
            </Button>

            {departments.length > 0 && (
              <Select
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="h-8 text-xs w-40 bg-white dark:bg-neutral-900"
              >
                <option value="">{_t('All Departments')}</option>
                {departments.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </Select>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setConfigOpen((v) => !v)}
              className="h-8 text-xs gap-1.5"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              {_t('Configure Rules')}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={fetchDailyReport}
              disabled={loading}
              className="h-8 text-xs gap-1.5"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              {_t('Refresh')}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleExportExcel}
              disabled={!report || filteredRows.length === 0}
              className="h-8 text-xs gap-1.5 border-emerald-200 text-emerald-700 hover:bg-emerald-50"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              {_t('Export Excel')}
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleCopyWhatsApp}
              disabled={!liveWhatsappText}
              className="h-8 text-xs gap-1.5 bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-white dark:text-neutral-900"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? _t('Copied!') : _t('Copy WhatsApp Report')}
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleOpenWhatsApp}
              disabled={!liveWhatsappText}
              className="h-8 text-xs gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              <MessageSquare className="h-3.5 w-3.5" />
              {_t('Share WhatsApp')}
              <ExternalLink className="h-3 w-3" />
            </Button>
          </div>
        </div>

        {/* Configurable Daily Report Settings Panel */}
        {configOpen && (
          <form onSubmit={handleSaveConfig} className="p-4 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-950/50 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-neutral-700 dark:text-neutral-300">
                {_t('Daily Report Formatting & Compliance Rules')}
              </span>
              <span className="text-[11px] text-neutral-500">
                {_t('Saved per organization across web & mobile')}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-neutral-600 block">
                  {_t('Required Work Updates / Day')}
                </label>
                <Input
                  type="number"
                  min={0}
                  max={24}
                  value={cfg.required_work_updates}
                  onChange={(e) => {
                    const val = Math.max(0, parseInt(e.target.value || '0', 10));
                    setCfg((p) => ({
                      ...p,
                      required_work_updates: val,
                      header_note: `(Total Work updates required - ${val} (including logout))`,
                    }));
                    setCustomWhatsappText(null);
                  }}
                  className="h-8 text-xs bg-white dark:bg-neutral-900"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-neutral-600 block">
                  {_t('Header Subtitle Note')}
                </label>
                <Input
                  type="text"
                  value={cfg.header_note}
                  onChange={(e) => {
                    setCfg((p) => ({ ...p, header_note: e.target.value }));
                    setCustomWhatsappText(null);
                  }}
                  className="h-8 text-xs bg-white dark:bg-neutral-900"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-neutral-600 block">
                  {_t('Clock Time Format')}
                </label>
                <Select
                  value={cfg.time_format}
                  onChange={(e) => {
                    setCfg((p) => ({ ...p, time_format: e.target.value }));
                    setCustomWhatsappText(null);
                  }}
                  className="h-8 text-xs bg-white dark:bg-neutral-900"
                >
                  <option value="12h">12-Hour (09:49 am / 06:43 pm)</option>
                  <option value="24h">24-Hour (09:49 / 18:43)</option>
                </Select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-1">
              <label className="flex items-center gap-2 text-xs font-medium text-neutral-700 dark:text-neutral-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(cfg.show_work_updates)}
                  onChange={(e) => {
                    setCfg((p) => ({ ...p, show_work_updates: e.target.checked }));
                    setCustomWhatsappText(null);
                  }}
                />
                {_t('Include "Work Updates - X/Y" line')}
              </label>

              <label className="flex items-center gap-2 text-xs font-medium text-neutral-700 dark:text-neutral-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(cfg.half_day_on_single_update)}
                  onChange={(e) => {
                    setCfg((p) => ({ ...p, half_day_on_single_update: e.target.checked }));
                    setCustomWhatsappText(null);
                  }}
                />
                {_t('Auto-flag "(Half Day for one update in a day)" when updates = 1')}
              </label>

              <label className="flex items-center gap-2 text-xs font-medium text-neutral-700 dark:text-neutral-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(cfg.short_names)}
                  onChange={(e) => {
                    setCfg((p) => ({ ...p, short_names: e.target.checked }));
                    setCustomWhatsappText(null);
                  }}
                />
                {_t('Use First Name only in WhatsApp (e.g. Prabir, Bimmi)')}
              </label>

              <label className="flex items-center gap-2 text-xs font-medium text-neutral-700 dark:text-neutral-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(cfg.include_absent)}
                  onChange={(e) => {
                    setCfg((p) => ({ ...p, include_absent: e.target.checked }));
                    setCustomWhatsappText(null);
                  }}
                />
                {_t('Include Absent / Not Marked staff')}
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-neutral-200/80 dark:border-neutral-800">
              <Button type="button" variant="outline" size="sm" onClick={() => setConfigOpen(false)} className="h-8 text-xs">
                {_t('Close')}
              </Button>
              <Button type="submit" size="sm" disabled={savingConfig} className="h-8 text-xs gap-1.5 bg-neutral-900 hover:bg-neutral-800 text-white">
                <Save className="h-3.5 w-3.5" />
                {savingConfig ? _t('Saving...') : _t('Save Rules')}
              </Button>
            </div>
          </form>
        )}

        {/* Summary KPI Strip */}
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="text-xs px-2.5 py-1 bg-neutral-50">
            {_t('Staff')}: <span className="font-mono font-bold ml-1">{sum.total || 0}</span>
          </Badge>
          <Badge variant="outline" className="text-xs px-2.5 py-1 bg-emerald-50 text-emerald-700 border-emerald-200">
            {_t('Present')}: <span className="font-mono font-bold ml-1">{sum.present || 0}</span>
          </Badge>
          <Badge variant="outline" className="text-xs px-2.5 py-1 bg-amber-50 text-amber-700 border-amber-200">
            {_t('Late Login')}: <span className="font-mono font-bold ml-1">{sum.late || 0}</span>
          </Badge>
          <Badge variant="outline" className="text-xs px-2.5 py-1 bg-purple-50 text-purple-700 border-purple-200">
            {_t('WFH')}: <span className="font-mono font-bold ml-1">{sum.wfh || 0}</span>
          </Badge>
          <Badge variant="outline" className="text-xs px-2.5 py-1 bg-sky-50 text-sky-700 border-sky-200">
            {_t('On Leave')}: <span className="font-mono font-bold ml-1">{sum.on_leave || 0}</span>
          </Badge>
          <Badge variant="outline" className="text-xs px-2.5 py-1 bg-rose-50 text-rose-700 border-rose-200">
            {_t('Absent / Unmarked')}: <span className="font-mono font-bold ml-1">{(sum.absent || 0) + (sum.not_marked || 0)}</span>
          </Badge>
          <Badge variant="outline" className="text-xs px-2.5 py-1 bg-blue-50 text-blue-700 border-blue-200">
            {_t('Work Updates Met')}: <span className="font-mono font-bold ml-1">{sum.updates_met || 0}/{sum.total || 0}</span>
          </Badge>
        </div>
      </Card>

      {/* Two-Column Split: Structured Roster Breakdown + Live WhatsApp Preview */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* LEFT (7 cols): Structured HR Table */}
        <Card className="xl:col-span-7 border border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden shadow-2xs flex flex-col">
          <CardHeader className="p-4 pb-3 border-b border-neutral-100 dark:border-neutral-800 flex flex-row items-center justify-between gap-2">
            <CardTitle className="text-xs font-bold uppercase tracking-wider text-neutral-700 dark:text-neutral-300 flex items-center gap-1.5">
              <Users className="h-3.5 w-3.5 text-blue-600" />
              {_t('Structured Daily Breakdown')} ({filteredRows.length})
            </CardTitle>
            <div className="relative w-52">
              <Search className="h-3.5 w-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                type="text"
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setCustomWhatsappText(null);
                }}
                placeholder={_t('Filter staff...')}
                className="pl-8 h-7.5 text-xs"
              />
            </div>
          </CardHeader>

          <div className="overflow-x-auto flex-1">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-neutral-50/80 dark:bg-neutral-800/40 border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 text-[10.5px] uppercase font-semibold">
                  <th className="py-2.5 px-3">{_t('Employee')}</th>
                  <th className="py-2.5 px-3">{_t('Status')}</th>
                  <th className="py-2.5 px-3">{_t('Login / Logout')}</th>
                  <th className="py-2.5 px-3">{_t('Total Time')}</th>
                  <th className="py-2.5 px-3">{_t('Updates')}</th>
                  <th className="py-2.5 px-3">{_t('Source / Flags')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200/70 dark:divide-neutral-800">
                {loading ? (
                  <tr>
                    <td colSpan="6" className="py-10 text-center text-neutral-400">
                      <RefreshCw className="h-5 w-5 animate-spin mx-auto mb-2" />
                      {_t('Compiling daily HR report...')}
                    </td>
                  </tr>
                ) : filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan="6" className="py-10 text-center text-neutral-400">
                      {_t('No staff records found for this date.')}
                    </td>
                  </tr>
                ) : (
                  filteredRows.map((row) => {
                    const loginFmt = formatTimeClient(row.clock_in, cfg.time_format);
                    const logoutFmt = formatTimeClient(row.clock_out, cfg.time_format);
                    const singleUpdateWarn =
                      cfg.half_day_on_single_update &&
                      Number(row.work_updates_count) === 1 &&
                      (loginFmt || ['Present', 'Late'].includes(row.status));

                    const dynFlags = [];
                    if (row.status === 'Late') dynFlags.push('Late Login');
                    if (row.status === 'Half-Day' || row.status === 'Half Day') dynFlags.push('Half Day');
                    else if (singleUpdateWarn) dynFlags.push('Half Day (1 Update)');
                    if (row.work_mode === 'wfh') dynFlags.push('WFH');
                    const srcMeta = getAttendanceSourceMeta(row);
                    const missingPunch = isUnpunchedAttendance(row);
                    const markedAtText = formatAuditTimestamp(row.marked_at);

                    return (
                      <tr key={row.employee_id} className="hover:bg-neutral-50/60 dark:hover:bg-neutral-800/30">
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-neutral-900 dark:text-neutral-100">{row.full_name}</div>
                          <div className="text-[10.5px] text-neutral-400 font-mono">
                            {row.emp_code || `#${row.employee_id}`}
                            {row.department_name ? ` · ${row.department_name}` : ''}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <Badge
                            variant="outline"
                            className={`text-[10px] font-semibold ${
                              row.status === 'Present'
                                ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                                : row.status === 'Late'
                                  ? 'text-amber-700 bg-amber-50 border-amber-200'
                                  : row.status === 'On Leave'
                                    ? 'text-sky-700 bg-sky-50 border-sky-200'
                                    : row.status === 'Half-Day'
                                      ? 'text-orange-700 bg-orange-50 border-orange-200'
                                      : 'text-rose-700 bg-rose-50 border-rose-200'
                            }`}
                          >
                            {row.status}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-neutral-700 dark:text-neutral-300">
                          {loginFmt || logoutFmt ? (
                            <div className="space-y-0.5">
                              <div>In: {loginFmt || '—'}</div>
                              <div>Out: {logoutFmt || '—'}</div>
                            </div>
                          ) : (
                            <span className="text-neutral-400">—</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] font-semibold text-neutral-800 dark:text-neutral-200">
                          {row.total_time_label || '—'}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px]">
                          {cfg.required_work_updates > 0 ? (
                            <span
                              className={`font-bold ${
                                row.work_updates_count >= cfg.required_work_updates
                                  ? 'text-emerald-600'
                                  : row.work_updates_count === 1
                                    ? 'text-rose-600'
                                    : 'text-amber-600'
                              }`}
                            >
                              {row.work_updates_count}/{cfg.required_work_updates}
                            </span>
                          ) : (
                            row.work_updates_count
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="space-y-1">
                            <div className="flex flex-wrap gap-1">
                              {srcMeta && (
                                <span className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-semibold ${srcMeta.badgeClass}`}>
                                  {srcMeta.label}
                                </span>
                              )}
                              {missingPunch && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-semibold bg-rose-50 text-rose-700 border-rose-200">
                                  {_t('No Clock-In')}
                                </span>
                              )}
                              {dynFlags.map((fl) => (
                                <Badge
                                  key={fl}
                                  variant="outline"
                                  className={`text-[10px] ${
                                    fl.includes('WFH')
                                      ? 'bg-purple-50 text-purple-700 border-purple-200'
                                      : fl.includes('Half Day')
                                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                                        : 'bg-amber-50 text-amber-700 border-amber-200'
                                  }`}
                                >
                                  {fl}
                                </Badge>
                              ))}
                            </div>
                            {(row.marked_by_name || markedAtText) && (
                              <div className="text-[10px] text-neutral-400">
                                {row.marked_by_name || ''}{row.marked_by_name && markedAtText ? ' · ' : ''}{markedAtText}
                              </div>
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

        {/* RIGHT (5 cols): Editable WhatsApp Preview */}
        <Card className="xl:col-span-5 border border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-2xs flex flex-col">
          <CardHeader className="p-4 pb-3 border-b border-neutral-100 dark:border-neutral-800 flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle className="text-xs font-bold uppercase tracking-wider text-neutral-700 dark:text-neutral-300 flex items-center gap-1.5">
                <MessageSquare className="h-3.5 w-3.5 text-emerald-600" />
                {_t('WhatsApp Group Preview')}
              </CardTitle>
            </div>
            {customWhatsappText !== null && (
              <button
                type="button"
                onClick={() => setCustomWhatsappText(null)}
                className="text-[11px] font-semibold text-blue-600 hover:underline cursor-pointer"
              >
                {_t('Reset Auto-Text')}
              </button>
            )}
          </CardHeader>

          <CardContent className="p-4 flex-1 flex flex-col gap-3">
            <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-900/50 bg-[#efeae2] dark:bg-neutral-950 p-3 flex-1 flex flex-col">
              <textarea
                value={liveWhatsappText}
                onChange={(e) => setCustomWhatsappText(e.target.value)}
                rows={22}
                className="w-full flex-1 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200/80 dark:border-neutral-800 p-3.5 text-xs font-mono leading-relaxed text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-1 focus:ring-emerald-500 resize-y"
                placeholder={_t('Generating WhatsApp daily summary...')}
              />
            </div>

            <div className="flex items-center justify-between gap-2 text-[11px] text-neutral-500">
              <span>{_t('You can edit any line above before copying or sharing to WhatsApp.')}</span>
              <span className="font-mono shrink-0">{liveWhatsappText.length} chars</span>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
