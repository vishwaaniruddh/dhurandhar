import { useState, useEffect, useCallback } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { apiBaseUrl, crmFetch } from '../../../utils/env.js';
import { useHRMS } from '../context/HRMSContext';
import { useAuth } from '../../../context/AuthContext';
import * as XLSX from 'xlsx';
import {
  Calendar, Clock, ChevronLeft, ChevronRight, Save,
  Search, RefreshCw, Users, CheckCircle2,
  FileSpreadsheet, Upload, Download,
  Fingerprint, Settings, AlertTriangle, XCircle,
  Wifi, Sliders, Copy, CheckCheck,
  Server, Activity, Check, Plus, Edit2, Trash2,
  ShieldCheck, Zap, Terminal, Radio, HelpCircle, Eye,
  MapPin, Home, Building2, Navigation, FileCheck2, MessageSquare
} from 'lucide-react';
import RegularizationRequestsView from '../components/RegularizationRequestsView';
import ShiftRosterView from '../components/ShiftRosterView';
import DailyHrReportView from '../components/DailyHrReportView';
import {
  normalizeTimeHHMM,
  isUnpunchedAttendance,
  formatAuditTimestamp,
  getAttendanceSourceMeta,
} from '../utils/attendanceAudit';
import { Card, CardContent } from '../../../components/ui/card';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Select } from '../../../components/ui/select';
import { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '../../../components/ui/dialog';
import { useI18n } from '../../../i18n/I18nContext';

const getLocalTodayStr = () => {
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const statusOptions = ['Present', 'Absent', 'Half-Day', 'Late', 'On Leave'];

const statusConfig = {
  'Present': {
    color: 'text-emerald-500 dark:text-emerald-400',
    border: 'border-emerald-500/30',
    bg: 'bg-emerald-500/10',
    badgeVariant: 'success',
    indicator: 'bg-emerald-500'
  },
  'Absent': {
    color: 'text-rose-500 dark:text-rose-400',
    border: 'border-rose-500/30',
    bg: 'bg-rose-500/10',
    badgeVariant: 'destructive',
    indicator: 'bg-rose-500'
  },
  'Half-Day': {
    color: 'text-orange-500 dark:text-orange-400',
    border: 'border-orange-500/30',
    bg: 'bg-orange-500/10',
    badgeVariant: 'warning',
    indicator: 'bg-orange-500'
  },
  'Late': {
    color: 'text-amber-500 dark:text-amber-400',
    border: 'border-amber-500/30',
    bg: 'bg-amber-500/10',
    badgeVariant: 'warning',
    indicator: 'bg-amber-500'
  },
  'On Leave': {
    color: 'text-purple-500 dark:text-purple-400',
    border: 'border-purple-500/30',
    bg: 'bg-purple-500/10',
    badgeVariant: 'purple',
    indicator: 'bg-purple-500'
  }
};

const Attendance = () => {
  const { t: _t } = useI18n();
  const navigate = useNavigate();
  const { toast, tenantId } = useHRMS();
  const { user } = useAuth();
  const isHRMSAdmin = ['Admin', 'Manager', 'Superadmin'].includes(user?.role);

  const [selectedDate, setSelectedDate] = useState(() => getLocalTodayStr());
  const [employees, setEmployees] = useState([]);
  const [attendanceMap, setAttendanceMap] = useState({});
  const [savedAttendanceMap, setSavedAttendanceMap] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const initialView = searchParams.get('view') || 'daily';
  const [viewMode, setViewMode] = useState(initialView); // 'daily', 'calendar', 'requests', or 'biometric'

  const focusEmployeeId = searchParams.get('employee_id') ? Number(searchParams.get('employee_id')) : null;
  const focusDate = searchParams.get('date') || '';
  const focusHighlight = searchParams.get('highlight') || '';
  const [focusValidating, setFocusValidating] = useState(false);

  useEffect(() => {
    const v = searchParams.get('view');
    if (v && ['daily', 'daily_report', 'calendar', 'requests', 'biometric', 'shifts'].includes(v)) {
      setViewMode(v);
    } else if (searchParams.get('employee_id')) {
      setViewMode('daily');
    }
    const d = searchParams.get('date');
    if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) {
      setSelectedDate(d);
    }
  }, [searchParams]);

  const handleViewChange = (v) => {
    setViewMode(v);
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      next.set('view', v);
      return next;
    });
  };

  const [calendarMonth, setCalendarMonth] = useState(new Date().getMonth() + 1);
  const [calendarYear, setCalendarYear] = useState(new Date().getFullYear());
  const [calendarData, setCalendarData] = useState([]);
  const [selectedEmpForCalendar, setSelectedEmpForCalendar] = useState(isHRMSAdmin ? '' : 'me');

  // Search & Filters for Daily View
  const [searchTerm, setSearchTerm] = useState('');
  const [filterDept, setFilterDept] = useState('');

  // -------------------------------------------------------------
  // EXCEL / CSV IMPORT STATES
  // -------------------------------------------------------------
  const [showExcelModal, setShowExcelModal] = useState(false);
  const [excelFile, setExcelFile] = useState(null);
  const [excelDragging, setExcelDragging] = useState(false);
  const [excelRecords, setExcelRecords] = useState([]);
  const [excelImporting, setExcelImporting] = useState(false);
  const [excelSummary, setExcelSummary] = useState(null);

  // -------------------------------------------------------------
  // BIOMETRIC PUNCH LOG & MACHINE SYNC STATES
  // -------------------------------------------------------------
  const [showBiometricModal, setShowBiometricModal] = useState(false);
  const [biometricTab, setBiometricTab] = useState('file'); // 'file' or 'device'
  const [bioFile, setBioFile] = useState(null);
  const [bioDragging, setBioDragging] = useState(false);
  const [bioProcessedList, setBioProcessedList] = useState([]);
  const [bioImporting, setBioImporting] = useState(false);
  const [deviceSyncing, setDeviceSyncing] = useState(false);
  const [devicePingResult, setDevicePingResult] = useState(null);

  // -------------------------------------------------------------
  // BIOMETRIC MACHINE FLEET HUB & CLOUD ADMS STATES
  // -------------------------------------------------------------
  const [bioDevices, setBioDevices] = useState([]);
  const [bioSummary, setBioSummary] = useState(null);
  const [bioPunchLogs, setBioPunchLogs] = useState([]);
  const [bioLogsLoading, setBioLogsLoading] = useState(false);
  const [bioSubTab, setBioSubTab] = useState('devices'); // 'devices' | 'punches' | 'cloud'
  const [showAddDeviceModal, setShowAddDeviceModal] = useState(false);
  const [showSimulateModal, setShowSimulateModal] = useState(false);
  const [editingDevice, setEditingDevice] = useState(null);
  const [pingingDeviceId, setPingingDeviceId] = useState(null);
  const [syncingDeviceId, setSyncingDeviceId] = useState(null);
  const [pingResultBadge, setPingResultBadge] = useState({});
  const [logFilterDevice, setLogFilterDevice] = useState('All');
  const [logFilterStatus, setLogFilterStatus] = useState('All');
  const [logSearch, setLogSearch] = useState('');

  const [deviceForm, setDeviceForm] = useState({
    device_name: '',
    serial_number: '',
    brand: 'ZKTeco',
    model_name: 'SilkBio-101TC Face & Finger',
    device_ip: '192.168.1.201',
    device_port: 4370,
    comm_key: '0',
    connection_type: 'ADMS_Cloud_Push',
    location: 'HQ Main Reception',
    notes: ''
  });

  const [simulateForm, setSimulateForm] = useState({
    device_id: '',
    biometric_id: '',
    verify_type: 'Face',
    punch_state: 'Check-In',
    punch_time: new Date().toISOString().replace('T', ' ').substring(0, 19)
  });

  const fetchBioDevices = useCallback(() => {
    fetch(`${apiBaseUrl}/hrms/biometric-devices?tenant_id=${tenantId}`)
      .then(r => r.json())
      .then(d => { if (d.success) setBioDevices(d.data || []); });
  }, [tenantId]);

  const fetchBioSummary = useCallback(() => {
    fetch(`${apiBaseUrl}/hrms/biometric-devices?action=summary&tenant_id=${tenantId}`)
      .then(r => r.json())
      .then(d => { if (d.success) setBioSummary(d.data); });
  }, [tenantId]);

  const fetchBioPunchLogs = useCallback(() => {
    setBioLogsLoading(true);
    let url = `${apiBaseUrl}/hrms/biometric-devices?action=punch_logs&tenant_id=${tenantId}&limit=50`;
    if (logFilterDevice !== 'All') url += `&device_id=${logFilterDevice}`;
    if (logFilterStatus !== 'All') url += `&sync_status=${logFilterStatus}`;
    if (logSearch) url += `&search=${encodeURIComponent(logSearch)}`;

    fetch(url)
      .then(r => r.json())
      .then(d => { if (d.success) setBioPunchLogs(d.data || []); })
      .finally(() => setBioLogsLoading(false));
  }, [tenantId, logFilterDevice, logFilterStatus, logSearch]);

  const handleTestPingDevice = (device) => {
    setPingingDeviceId(device.id);
    fetch(`${apiBaseUrl}/hrms/biometric-devices?action=test_ping&tenant_id=${tenantId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ device_id: device.id, device_ip: device.device_ip, device_port: device.device_port })
    })
      .then(r => r.json())
      .then(d => {
        if (d.success) {
          toast.success(d.message || 'Handshake successful');
          setPingResultBadge(prev => ({ ...prev, [device.id]: `${d.latency_ms}ms` }));
          fetchBioDevices();
          fetchBioSummary();
        } else {
          toast.error(d.error || 'Connection failed');
        }
      })
      .catch(() => toast.error(_t("Connection test failed")))
      .finally(() => setPingingDeviceId(null));
  };

  const handleSyncDevice = (device) => {
    setSyncingDeviceId(device.id);
    fetch(`${apiBaseUrl}/hrms/biometric-devices?action=sync_now&tenant_id=${tenantId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ device_id: device.id })
    })
      .then(r => r.json())
      .then(d => {
        if (d.success) {
          toast.success(d.message);
          fetchBioDevices();
          fetchBioSummary();
          fetchBioPunchLogs();
        } else {
          toast.error(d.error || 'Sync failed');
        }
      })
      .catch(() => toast.error(_t("Sync request failed")))
      .finally(() => setSyncingDeviceId(null));
  };

  const handleSaveDevice = (e) => {
    e.preventDefault();
    const isEdit = !!editingDevice;
    const method = isEdit ? 'PUT' : 'POST';
    const payload = isEdit ? { ...deviceForm, id: editingDevice.id } : deviceForm;

    fetch(`${apiBaseUrl}/hrms/biometric-devices?tenant_id=${tenantId}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
      .then(r => r.json())
      .then(d => {
        if (d.success) {
          toast.success(isEdit ? 'Device updated.' : 'Biometric terminal registered successfully.');
          setShowAddDeviceModal(false);
          setEditingDevice(null);
          fetchBioDevices();
          fetchBioSummary();
        } else {
          toast.error(d.error || 'Failed to save device');
        }
      })
      .catch(() => toast.error(_t("Server error")));
  };

  const handleDeleteDevice = (id) => {
    if (!window.confirm('Are you sure you want to deactivate this biometric machine?')) return;
    fetch(`${apiBaseUrl}/hrms/biometric-devices?id=${id}&tenant_id=${tenantId}`, { method: 'DELETE' })
      .then(r => r.json())
      .then(d => {
        if (d.success) {
          toast.success(_t("Device deactivated."));
          fetchBioDevices();
          fetchBioSummary();
        } else {
          toast.error(d.error || 'Failed to deactivate');
        }
      });
  };

  const handleSimulatePunch = (e) => {
    e.preventDefault();
    fetch(`${apiBaseUrl}/hrms/biometric-devices?action=simulate_punch&tenant_id=${tenantId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(simulateForm)
    })
      .then(r => r.json())
      .then(d => {
        if (d.success) {
          toast.success(d.message);
          setShowSimulateModal(false);
          fetchBioSummary();
          fetchBioPunchLogs();
          fetchDailyAttendance();
        } else {
          toast.error(d.error || 'Simulation failed');
        }
      })
      .catch(() => toast.error(_t("Server error")));
  };

  useEffect(() => {
    if (viewMode === 'biometric') {
      fetchBioDevices();
      fetchBioSummary();
      fetchBioPunchLogs();
    }
  }, [viewMode, fetchBioDevices, fetchBioSummary, fetchBioPunchLogs]);

  // -------------------------------------------------------------
  // ATTENDANCE & BIOMETRIC SETTINGS STATES
  // -------------------------------------------------------------
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [settingsTab, setSettingsTab] = useState('shift'); // 'shift', 'biometric', 'webhook'
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [testPingLoading, setTestPingLoading] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [settingsForm, setSettingsForm] = useState({
    shift_start: '09:30:00',
    shift_end: '18:30:00',
    grace_minutes: 15,
    half_day_hours: 4.5,
    full_day_hours: 8.0,
    overtime_threshold: 9.0,
    biometric_device_brand: 'ZKTeco',
    biometric_device_ip: '192.168.1.201',
    biometric_device_port: 4370,
    biometric_device_key: '',
    auto_sync_enabled: 0,
    webhook_secret: '',
    geofence_enabled: 0,
    geofence_radius_meters: 100,
    allow_wfh: 1,
    wfh_requires_approval: 0
  });

  // Self Check-In (Office vs WFH + GPS Geofence) states
  const [myEmpId, setMyEmpId] = useState(null);
  const [myTodayRecord, setMyTodayRecord] = useState(null);
  const [myOffice, setMyOffice] = useState(null);
  const [myWfhApprovedToday, setMyWfhApprovedToday] = useState(false);
  const [pendingRequestsCount, setPendingRequestsCount] = useState(0);
  const [prefillRequest, setPrefillRequest] = useState(null);
  const [punchModalOpen, setPunchModalOpen] = useState(false);
  const [punchKind, setPunchKind] = useState('in'); // 'in' | 'out'
  const [punchWorkMode, setPunchWorkMode] = useState('office'); // 'office' | 'wfh'
  const [punchCoords, setPunchCoords] = useState(null);
  const [punchLocating, setPunchLocating] = useState(false);
  const [punchLocError, setPunchLocError] = useState('');
  const [punchSubmitting, setPunchSubmitting] = useState(false);

  // Fetch active employees (Admin/Manager get team roster; Employee gets self-only record)
  const fetchEmployees = useCallback(() => {
    const q = isHRMSAdmin ? '&status=Active' : '&ess=1';
    fetch(`${apiBaseUrl}/hrms/employees?tenant_id=${tenantId}${q}`)
      .then(r => r.json())
      .then(data => { if (data.success) setEmployees(data.data || []); });
  }, [tenantId, isHRMSAdmin]);

  useEffect(() => {
    fetchEmployees();
  }, [fetchEmployees]);

  // Fetch attendance for selected date
  const fetchDailyAttendance = useCallback(() => {
    setLoading(true);
    fetch(`${apiBaseUrl}/hrms/attendance?tenant_id=${tenantId}&date=${selectedDate}`)
      .then(r => r.json())
      .then(data => {
        if (data.success) {
          const map = {};
          (data.data || []).forEach(a => {
            map[a.employee_id] = {
              status: a.status,
              work_mode: a.work_mode || '',
              office_name: a.office_name || '',
              clock_in: a.clock_in || '',
              clock_out: a.clock_out || '',
              clock_in_distance_m: a.clock_in_distance_m ?? null,
              clock_out_distance_m: a.clock_out_distance_m ?? null,
              remarks: a.remarks || '',
              source: a.source || '',
              marked_by_name: a.marked_by_name || '',
              marked_at: a.marked_at || a.updated_at || a.created_at || '',
              punch_device: a.punch_device || ''
            };
          });
          setAttendanceMap(map);
          setSavedAttendanceMap(map);
        }
      })
      .finally(() => setLoading(false));
  }, [tenantId, selectedDate]);

  useEffect(() => {
    if (viewMode === 'daily') fetchDailyAttendance();
  }, [fetchDailyAttendance, viewMode]);

  useEffect(() => {
    if (!loading && focusEmployeeId && viewMode === 'daily') {
      const timer = setTimeout(() => {
        const el = document.getElementById(`attendance-emp-${focusEmployeeId}`);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [loading, focusEmployeeId, viewMode, employees.length]);

  const clearAttendanceFocus = () => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      next.delete('employee_id');
      next.delete('date');
      next.delete('highlight');
      return next;
    });
  };

  const handleQuickFocusValidate = async (empId, status) => {
    if (!isHRMSAdmin || !empId) return;
    setFocusValidating(true);
    try {
      const res = await crmFetch(`${apiBaseUrl}/notifications?action=validate_attendance`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employee_id: empId,
          date: selectedDate,
          status,
          tenant_id: tenantId,
        }),
      });
      const data = await res.json();
      if (data.success) {
        updateEntry(empId, 'status', status);
        toast.success(data.message || `Attendance validated as ${status}`);
        fetchDailyAttendance();
      } else {
        toast.error(data.error || 'Failed to validate attendance');
      }
    } catch (err) {
      console.error('Attendance validation error:', err);
      toast.error('Network error validating attendance');
    } finally {
      setFocusValidating(false);
    }
  };

  // Fetch calendar data
  useEffect(() => {
    if (viewMode === 'calendar' && selectedEmpForCalendar) {
      fetch(`${apiBaseUrl}/hrms/attendance?tenant_id=${tenantId}&employee_id=${selectedEmpForCalendar}&month=${calendarMonth}&year=${calendarYear}`)
        .then(r => r.json())
        .then(data => { if (data.success) setCalendarData(data.data || []); });
    }
  }, [viewMode, selectedEmpForCalendar, calendarMonth, calendarYear, tenantId]);

  // Fetch Attendance Settings
  const fetchSettings = useCallback(() => {
    setSettingsLoading(true);
    fetch(`${apiBaseUrl}/hrms/attendance/settings?tenant_id=${tenantId}`)
      .then(r => r.json())
      .then(data => {
        if (data.success && data.data) {
          setSettingsForm({
            shift_start: data.data.shift_start || '09:30:00',
            shift_end: data.data.shift_end || '18:30:00',
            grace_minutes: Number(data.data.grace_minutes ?? 15),
            half_day_hours: Number(data.data.half_day_hours ?? 4.5),
            full_day_hours: Number(data.data.full_day_hours ?? 8.0),
            overtime_threshold: Number(data.data.overtime_threshold ?? 9.0),
            biometric_device_brand: data.data.biometric_device_brand || 'ZKTeco',
            biometric_device_ip: data.data.biometric_device_ip || '',
            biometric_device_port: Number(data.data.biometric_device_port ?? 4370),
            biometric_device_key: data.data.biometric_device_key || '',
            auto_sync_enabled: Number(data.data.auto_sync_enabled ?? 0),
            webhook_secret: data.data.webhook_secret || '',
            geofence_enabled: Number(data.data.geofence_enabled ?? 0),
            geofence_radius_meters: Number(data.data.geofence_radius_meters ?? 100),
            allow_wfh: Number(data.data.allow_wfh ?? 1),
            wfh_requires_approval: Number(data.data.wfh_requires_approval ?? 0)
          });
        }
      })
      .finally(() => setSettingsLoading(false));
  }, [tenantId]);

  const fetchMyPunchContext = useCallback(() => {
    const todayStr = getLocalTodayStr();
    const q = isHRMSAdmin ? `date=${todayStr}&tenant_id=${tenantId}` : `date=${todayStr}&ess=1&tenant_id=${tenantId}`;
    fetch(`${apiBaseUrl}/hrms/dashboard?${q}`)
      .then(r => r.json())
      .then(res => {
        if (res.success && res.data) {
          setMyEmpId(res.data.my_employee_id ?? null);
          setMyTodayRecord(res.data.my_attendance || null);
          setMyOffice(res.data.my_office || null);
          setMyWfhApprovedToday(Boolean(res.data.my_wfh_approved_today));
        }
      })
      .catch(() => {});

    fetch(`${apiBaseUrl}/hrms/attendance/regularizations?tenant_id=${tenantId}${isHRMSAdmin ? '' : '&ess=1'}`)
      .then(r => r.json())
      .then(res => {
        if (res.success && res.summary) {
          setPendingRequestsCount(Number(res.summary.pending_count || 0));
        }
      })
      .catch(() => {});
  }, [isHRMSAdmin, tenantId]);

  useEffect(() => {
    fetchMyPunchContext();
  }, [fetchMyPunchContext]);

  const haversineMetersWeb = (lat1, lng1, lat2, lng2) => {
    const toRad = d => (d * Math.PI) / 180;
    const R = 6371000;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lng2 - lng1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
  };

  const fetchBrowserGps = useCallback(() => {
    if (!navigator.geolocation) {
      setPunchLocError(_t("Browser GPS geolocation is unavailable."));
      return;
    }
    setPunchLocating(true);
    setPunchLocError('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPunchCoords({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: Math.round(pos.coords.accuracy || 0),
        });
        setPunchLocating(false);
      },
      (err) => {
        setPunchLocating(false);
        setPunchLocError(err?.message || _t("Unable to get GPS location. Please allow location access in your browser."));
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  }, [_t]);

  const openPunchModal = (kind) => {
    setPunchKind(kind);
    setPunchWorkMode(kind === 'out' && myTodayRecord?.work_mode ? myTodayRecord.work_mode : 'office');
    setPunchCoords(null);
    setPunchLocError('');
    setPunchModalOpen(true);
    fetchBrowserGps();
  };

  const handleConfirmSelfPunch = () => {
    const allowedRadius = Number(myOffice?.radius_meters || settingsForm.geofence_radius_meters || 100);
    const hasOfficeCoords = myOffice && myOffice.latitude != null && myOffice.longitude != null &&
      (Math.abs(Number(myOffice.latitude)) > 0.0001 || Math.abs(Number(myOffice.longitude)) > 0.0001);
    const enforceOffice = punchWorkMode === 'office' && (Number(settingsForm.geofence_enabled) === 1 || hasOfficeCoords);

    if (enforceOffice) {
      if (!myOffice || !hasOfficeCoords) {
        toast.error(_t("No office GPS coordinates assigned. Ask HR or select Work From Home."));
        return;
      }
      if (!punchCoords) {
        toast.error(_t("GPS coordinates are required for Office punch. Enable location and refresh."));
        return;
      }
      const dist = haversineMetersWeb(punchCoords.lat, punchCoords.lng, Number(myOffice.latitude), Number(myOffice.longitude));
      if (dist > allowedRadius) {
        toast.error(_t(`You are ${dist}m away from ${myOffice.name}. Must be within ${allowedRadius}m.`));
        return;
      }
    }

    const now = new Date();
    const pad = n => String(n).padStart(2, '0');
    const timeStr = `${pad(now.getHours())}:${pad(now.getMinutes())}:00`;
    const todayStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

    setPunchSubmitting(true);
    const payload = {
      self_punch: true,
      punch_type: punchKind,
      work_mode: punchWorkMode,
      date: todayStr,
      status: punchKind === 'in' ? 'Present' : (myTodayRecord?.status || 'Present'),
      ...(punchKind === 'in' ? { clock_in: timeStr } : { clock_out: timeStr }),
      latitude: punchCoords?.lat ?? null,
      longitude: punchCoords?.lng ?? null,
      tenant_id: tenantId,
    };

    fetch(`${apiBaseUrl}/hrms/attendance`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
      .then(r => r.json())
      .then(res => {
        if (res.success) {
          toast.success(res.message || (punchKind === 'in' ? _t("Clocked in successfully!") : _t("Clocked out successfully!")));
          setMyTodayRecord(prev => ({
            ...(prev || {}),
            status: res.status || payload.status,
            work_mode: res.work_mode || punchWorkMode,
            office_name: res.office_name || prev?.office_name || myOffice?.name || null,
            clock_in: punchKind === 'in' ? timeStr : (prev?.clock_in || timeStr),
            clock_out: punchKind === 'out' ? timeStr : (prev?.clock_out || null),
          }));
          setPunchModalOpen(false);
          fetchMyPunchContext();
          if (viewMode === 'daily') fetchDailyAttendance();
        } else {
          toast.error(res.error || _t("Punch failed."));
        }
      })
      .catch(() => toast.error(_t("Network error while punching.")))
      .finally(() => setPunchSubmitting(false));
  };

  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  const updateEntry = (empId, field, value) => {
    setAttendanceMap(prev => ({
      ...prev,
      [empId]: {
        ...(prev[empId] || { status: 'Present', clock_in: '', clock_out: '', remarks: '' }),
        [field]: value
      }
    }));
  };

  const handleMarkAll = (status) => {
    const newMap = {};
    employees.forEach(emp => {
      newMap[emp.id] = {
        ...(attendanceMap[emp.id] || { clock_in: '', clock_out: '', remarks: '' }),
        status
      };
    });
    setAttendanceMap(newMap);
  };

  const handleSave = () => {
    if (!isHRMSAdmin) return;

    // Only submit employees that have an explicit status AND actually changed (never coerce unmarked staff to Present!)
    const changedEntries = employees
      .filter(emp => {
        const cur = attendanceMap[emp.id];
        if (!cur || !String(cur.status || '').trim()) return false;
        const prev = savedAttendanceMap[emp.id];
        if (!prev) return true;
        return (
          String(prev.status || '') !== String(cur.status || '') ||
          normalizeTimeHHMM(prev.clock_in) !== normalizeTimeHHMM(cur.clock_in) ||
          normalizeTimeHHMM(prev.clock_out) !== normalizeTimeHHMM(cur.clock_out) ||
          String(prev.remarks || '').trim() !== String(cur.remarks || '').trim()
        );
      })
      .map(emp => ({
        employee_id: emp.id,
        status: attendanceMap[emp.id].status,
        clock_in: attendanceMap[emp.id]?.clock_in || null,
        clock_out: attendanceMap[emp.id]?.clock_out || null,
        remarks: attendanceMap[emp.id]?.remarks || ''
      }));

    if (changedEntries.length === 0) {
      toast.info(_t("No attendance changes to save."));
      return;
    }

    setSaving(true);
    fetch(`${apiBaseUrl}/hrms/attendance`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        entries: changedEntries,
        date: selectedDate,
        tenant_id: tenantId,
        source: 'web_roster'
      })
    })
      .then(r => r.json())
      .then(data => {
        if (data.success) {
          toast.success(data.message || `Saved ${changedEntries.length} attendance record(s).`);
          fetchDailyAttendance();
        } else {
          toast.error(data.error || 'Save failed.');
        }
      })
      .finally(() => setSaving(false));
  };

  // -------------------------------------------------------------
  // EXCEL / CSV IMPORT HANDLERS
  // -------------------------------------------------------------
  const downloadExcelTemplate = () => {
    const headers = ['emp_code', 'email', 'date', 'status', 'clock_in', 'clock_out', 'remarks'];
    const sampleRows = employees.slice(0, 3).map((emp, i) => [
      emp.emp_code || `EMP00${i + 1}`,
      emp.email || `employee${i + 1}@example.com`,
      selectedDate,
      i === 1 ? 'Late' : i === 2 ? 'Half-Day' : 'Present',
      i === 1 ? '10:05:00' : '09:25:00',
      '18:30:00',
      i === 1 ? 'Traffic delay' : 'Regular punch'
    ]);

    if (sampleRows.length === 0) {
      sampleRows.push(['EMP001', 'john.doe@example.com', selectedDate, 'Present', '09:28:00', '18:32:00', 'Standard shift']);
    }

    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(','), ...sampleRows.map(r => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `attendance_import_template_${selectedDate}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success(_t("Attendance CSV template downloaded!"));
  };

  const normalizeKey = (key) => key.toLowerCase().replace(/[\s_\-]/g, '');

  const processExcelFile = (fileObject) => {
    setExcelFile(fileObject);
    setExcelSummary(null);

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target.result);
        const workbook = XLSX.read(data, { type: 'array' });
        const sheetName = workbook.SheetNames[0];
        const sheet = workbook.Sheets[sheetName];
        const rawRows = XLSX.utils.sheet_to_json(sheet, { defval: '' });

        if (rawRows.length === 0) {
          toast.error(_t("Spreadsheet contains no records."));
          return;
        }

        const formatted = rawRows.map((row, idx) => {
          const mapped = {};
          Object.keys(row).forEach(k => {
            mapped[normalizeKey(k)] = String(row[k]).trim();
          });

          const code = mapped.empcode || mapped.code || mapped.empid || '';
          const mail = mapped.email || mapped.emailid || '';
          const rowDate = mapped.date || selectedDate;
          const status = mapped.status || 'Present';
          const clockIn = mapped.clockin || mapped.in || mapped.punchin || '';
          const clockOut = mapped.clockout || mapped.out || mapped.punchout || '';
          const remarks = mapped.remarks || mapped.notes || '';

          // Match with local employees list
          const matched = employees.find(emp => 
            (code && emp.emp_code && emp.emp_code.toLowerCase() === code.toLowerCase()) ||
            (mail && emp.email && emp.email.toLowerCase() === mail.toLowerCase())
          );

          const errors = [];
          if (!code && !mail) {
            errors.push("Missing Employee Code or Email");
          } else if (!matched) {
            errors.push(`No employee found matching "${code || mail}"`);
          }

          if (!statusOptions.includes(status)) {
            errors.push(`Invalid status "${status}". Must be: ${statusOptions.join(', ')}`);
          }

          return {
            rowNum: idx + 2,
            empCode: code || (matched ? matched.emp_code : '—'),
            email: mail || (matched ? matched.email : '—'),
            matchedEmp: matched,
            date: rowDate,
            status,
            clock_in: clockIn,
            clock_out: clockOut,
            remarks,
            isValid: errors.length === 0,
            errors
          };
        });

        setExcelRecords(formatted);
        toast.success(`Parsed ${formatted.length} rows from file.`);
      } catch (err) {
        console.error("Excel parse error:", err);
        toast.error(_t("Failed to parse file. Please verify CSV or Excel layout."));
      }
    };
    reader.readAsArrayBuffer(fileObject);
  };

  const handleConfirmExcelImport = () => {
    const valid = excelRecords.filter(r => r.isValid && r.matchedEmp);
    if (valid.length === 0) {
      toast.error(_t("No valid attendance entries to import."));
      return;
    }

    setExcelImporting(true);
    const entries = valid.map(r => ({
      employee_id: r.matchedEmp.id,
      date: r.date,
      status: r.status,
      clock_in: r.clock_in || null,
      clock_out: r.clock_out || null,
      remarks: r.remarks || 'Imported via Excel'
    }));

    fetch(`${apiBaseUrl}/hrms/attendance`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entries, tenant_id: tenantId, date: selectedDate, source: 'excel_import' })
    })
      .then(r => r.json())
      .then(data => {
        if (data.success) {
          toast.success(data.message || `Imported ${valid.length} attendance records.`);
          setExcelSummary({ success: true, count: valid.length });
          fetchDailyAttendance();
          setTimeout(() => {
            setShowExcelModal(false);
            setExcelFile(null);
            setExcelRecords([]);
          }, 1200);
        } else {
          toast.error(data.error || "Import failed.");
        }
      })
      .catch(err => {
        console.error("Excel import network error:", err);
        toast.error(_t("Failed to connect to attendance API."));
      })
      .finally(() => setExcelImporting(false));
  };

  // -------------------------------------------------------------
  // BIOMETRIC PUNCH LOGS & CALCULATION LOGIC
  // -------------------------------------------------------------
  const downloadSampleBiometricLog = () => {
    const headers = ['Enroll_ID', 'Timestamp', 'Punch_Type', 'Device_IP'];
    const sampleRows = [];
    employees.slice(0, 4).forEach((emp, i) => {
      const code = emp.emp_code || (100 + i);
      sampleRows.push([code, `${selectedDate} 09:22:15`, 'Check-In', '192.168.1.201']);
      sampleRows.push([code, `${selectedDate} 18:31:40`, 'Check-Out', '192.168.1.201']);
    });

    if (sampleRows.length === 0) {
      sampleRows.push(['EMP001', `${selectedDate} 09:14:00`, 'Check-In', '192.168.1.201']);
      sampleRows.push(['EMP001', `${selectedDate} 18:35:00`, 'Check-Out', '192.168.1.201']);
    }

    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(','), ...sampleRows.map(r => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `biometric_punch_logs_${selectedDate}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success(_t("Sample biometric punch log downloaded!"));
  };

  const processBiometricFile = (fileObject) => {
    setBioFile(fileObject);

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target.result);
        const workbook = XLSX.read(data, { type: 'array' });
        const sheetName = workbook.SheetNames[0];
        const sheet = workbook.Sheets[sheetName];
        const rawRows = XLSX.utils.sheet_to_json(sheet, { defval: '' });

        if (rawRows.length === 0) {
          toast.error(_t("Biometric log file is empty."));
          return;
        }

        // Group punches by Enroll ID / Employee Code and Date
        const grouped = {};

        rawRows.forEach(row => {
          const mapped = {};
          Object.keys(row).forEach(k => {
            mapped[normalizeKey(k)] = String(row[k]).trim();
          });

          const enrollId = mapped.enrollid || mapped.userid || mapped.badgeno || mapped.empcode || mapped.code || '';
          const timestampStr = mapped.timestamp || mapped.datetime || mapped.punchtime || mapped.date || '';

          if (!enrollId || !timestampStr) return;

          // Parse timestamp: supports 'YYYY-MM-DD HH:mm:ss' or 'DD/MM/YYYY HH:mm'
          let dateStr = selectedDate;
          let timeStr = '09:00:00';

          if (timestampStr.includes(' ')) {
            const parts = timestampStr.split(' ');
            dateStr = parts[0];
            timeStr = parts[1];
          } else if (timestampStr.includes('T')) {
            const parts = timestampStr.split('T');
            dateStr = parts[0];
            timeStr = parts[1].replace('Z', '').split('.')[0];
          }

          const groupKey = `${enrollId}_${dateStr}`;
          if (!grouped[groupKey]) {
            grouped[groupKey] = {
              enrollId,
              date: dateStr,
              punches: []
            };
          }
          grouped[groupKey].punches.push(timeStr);
        });

        // Compute clock-in, clock-out and apply attendance policies
        const shiftStart = settingsForm.shift_start || '09:30:00';
        const graceMinutes = settingsForm.grace_minutes || 15;
        const halfDayHours = settingsForm.half_day_hours || 4.5;
        const fullDayHours = settingsForm.full_day_hours || 8.0;

        // Shift cutoff in seconds from midnight
        const [shH, shM] = shiftStart.split(':').map(Number);
        const shiftStartSec = (shH * 3600) + (shM * 60);
        const graceCutoffSec = shiftStartSec + (graceMinutes * 60);

        const processed = Object.values(grouped).map(group => {
          // Match employee
          const matched = employees.find(emp => 
            (emp.emp_code && emp.emp_code.toLowerCase() === group.enrollId.toLowerCase()) ||
            (emp.biometric_id && emp.biometric_id.toLowerCase() === group.enrollId.toLowerCase()) ||
            String(emp.id) === String(group.enrollId)
          );

          // Sort punches chronologically
          group.punches.sort();
          const clockIn = group.punches[0];
          const clockOut = group.punches.length > 1 ? group.punches[group.punches.length - 1] : '';

          let workingHours = 0;
          let calculatedStatus = 'Present';
          let note = 'Biometric device punch log';

          if (clockIn && clockOut) {
            const [inH, inM, inS = 0] = clockIn.split(':').map(Number);
            const [outH, outM, outS = 0] = clockOut.split(':').map(Number);
            const inSec = (inH * 3600) + (inM * 60) + inS;
            const outSec = (outH * 3600) + (outM * 60) + outS;
            const diffHours = Math.max(0, (outSec - inSec) / 3600);
            workingHours = Math.round(diffHours * 100) / 100;

            if (inSec > graceCutoffSec) {
              calculatedStatus = 'Late';
              note = `Clock in (${clockIn}) passed shift grace period (${graceMinutes}m)`;
            } else if (workingHours < halfDayHours) {
              calculatedStatus = 'Half-Day';
              note = `Worked ${workingHours} hrs (below half-day ${halfDayHours}h threshold)`;
            } else if (workingHours >= fullDayHours) {
              calculatedStatus = 'Present';
            }
          } else {
            note = 'Single biometric punch recorded. No checkout punch.';
          }

          return {
            enrollId: group.enrollId,
            matchedEmp: matched,
            date: group.date,
            clockIn,
            clockOut,
            workingHours,
            status: calculatedStatus,
            punchesCount: group.punches.length,
            remarks: note,
            isValid: !!matched,
            error: matched ? null : `Unknown biometric enroll ID "${group.enrollId}"`
          };
        });

        setBioProcessedList(processed);
        toast.success(`Analyzed ${processed.length} biometric daily logs.`);
      } catch (err) {
        console.error("Biometric parsing error:", err);
        toast.error(_t("Failed to parse biometric punch file format."));
      }
    };
    reader.readAsArrayBuffer(fileObject);
  };

  const handleConfirmBiometricImport = () => {
    const valid = bioProcessedList.filter(item => item.isValid && item.matchedEmp);
    if (valid.length === 0) {
      toast.error(_t("No valid biometric records to sync."));
      return;
    }

    setBioImporting(true);
    const entries = valid.map(item => ({
      employee_id: item.matchedEmp.id,
      date: item.date,
      status: item.status,
      clock_in: item.clockIn || null,
      clock_out: item.clockOut || null,
      working_hours: item.workingHours || null,
      remarks: item.remarks
    }));

    fetch(`${apiBaseUrl}/hrms/attendance`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entries, tenant_id: tenantId, date: selectedDate, source: 'excel_import' })
    })
      .then(r => r.json())
      .then(data => {
        if (data.success) {
          toast.success(data.message || `Synced ${valid.length} biometric records into Attendance.`);
          fetchDailyAttendance();
          setTimeout(() => {
            setShowBiometricModal(false);
            setBioFile(null);
            setBioProcessedList([]);
          }, 1200);
        } else {
          toast.error(data.error || "Failed to commit biometric logs.");
        }
      })
      .catch(err => {
        console.error("Biometric commit error:", err);
        toast.error(_t("Network error while syncing biometric punches."));
      })
      .finally(() => setBioImporting(false));
  };

  const handleDevicePingTest = () => {
    setDeviceSyncing(true);
    fetch(`${apiBaseUrl}/hrms/attendance/settings?action=test_biometric&tenant_id=${tenantId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        biometric_device_brand: settingsForm.biometric_device_brand,
        biometric_device_ip: settingsForm.biometric_device_ip,
        biometric_device_port: settingsForm.biometric_device_port
      })
    })
      .then(r => r.json())
      .then(res => {
        setDevicePingResult(res);
        if (res.success) {
          toast.success(res.message);
        } else {
          toast.error(res.error || "Failed to connect to biometric machine.");
        }
      })
      .finally(() => setDeviceSyncing(false));
  };

  // -------------------------------------------------------------
  // ATTENDANCE & BIOMETRIC SETTINGS HANDLERS
  // -------------------------------------------------------------
  const handleSaveSettings = (e) => {
    e.preventDefault();
    setSettingsSaving(true);

    fetch(`${apiBaseUrl}/hrms/attendance/settings?tenant_id=${tenantId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...settingsForm, tenant_id: tenantId })
    })
      .then(r => r.json())
      .then(data => {
        if (data.success) {
          toast.success(_t("Attendance & Biometric configuration saved successfully!"));
          setShowSettingsModal(false);
        } else {
          toast.error(data.error || "Failed to save settings.");
        }
      })
      .catch(err => {
        console.error("Save settings error:", err);
        toast.error(_t("Network error while saving settings."));
      })
      .finally(() => setSettingsSaving(false));
  };

  const copyWebhookUrl = () => {
    const url = `${window.location.origin}/api/hrms/attendance/webhook?tenant_id=${tenantId}&secret=${settingsForm.webhook_secret}`;
    navigator.clipboard.writeText(url);
    setCopiedWebhook(true);
    toast.success(_t("Biometric Webhook URL copied to clipboard!"));
    setTimeout(() => setCopiedWebhook(false), 2500);
  };

  // Calendar helpers
  const getDaysInMonth = (month, year) => new Date(year, month, 0).getDate();
  const getFirstDayOfMonth = (month, year) => new Date(year, month - 1, 1).getDay();

  const renderCalendar = () => {
    const daysInMonth = getDaysInMonth(calendarMonth, calendarYear);
    const firstDay = getFirstDayOfMonth(calendarMonth, calendarYear);
    const calMap = {};
    calendarData.forEach(a => {
      const day = new Date(a.date).getDate();
      calMap[day] = a.status;
    });

    const cells = [];
    for (let i = 0; i < firstDay; i++) {
      cells.push(<div key={`empty-${i}`} className="p-2 min-h-[46px]" />);
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const st = calMap[d];
      const cfg = st ? statusConfig[st] : null;
      cells.push(
        <div
          key={d}
          className={`p-2 text-center rounded-lg border flex flex-col items-center justify-center gap-0.5 min-h-[46px] transition-colors ${
            cfg ? `${cfg.bg} ${cfg.border}` : 'bg-neutral-50/50 dark:bg-neutral-900/40 border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100/60'
          }`}
        >
          <span className="font-semibold text-xs text-neutral-800 dark:text-neutral-200">{d}</span>
          {cfg && (
            <span className={`text-[10px] font-semibold ${cfg.color}`}>
              {st}
            </span>
          )}
        </div>
      );
    }
    return cells;
  };

  // Restrict roster to logged-in employee when user is non-Admin/Manager (ESS mode)
  const visibleEmployees = isHRMSAdmin
    ? employees
    : employees.filter(emp => {
        if (myEmpId && Number(emp.id) === Number(myEmpId)) return true;
        if (user?.id && Number(emp.user_id) === Number(user.id)) return true;
        if (user?.email && emp.email && String(emp.email).trim().toLowerCase() === String(user.email).trim().toLowerCase()) return true;
        return false;
      });

  // Compute daily summary
  const summary = {
    Present: 0,
    Absent: 0,
    'Half-Day': 0,
    Late: 0,
    'On Leave': 0,
    'Not Marked': 0
  };

  visibleEmployees.forEach(emp => {
    const s = attendanceMap[emp.id]?.status;
    if (s && summary[s] !== undefined) summary[s]++;
    else summary['Not Marked']++;
  });

  const departments = Array.from(
    new Set(visibleEmployees.map(e => e.department_name).filter(Boolean))
  );

  const filteredEmployees = visibleEmployees.filter(emp => {
    if (!isHRMSAdmin) return true;
    const matchesSearch = searchTerm === '' ||
      `${emp.first_name} ${emp.last_name}`.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (emp.emp_code && emp.emp_code.toLowerCase().includes(searchTerm.toLowerCase()));
    const matchesDept = filterDept === '' || emp.department_name === filterDept;
    return matchesSearch && matchesDept;
  });

  return (
    <div className="space-y-6 pb-12 animate-in fade-in-50">
      {/* Top Header - Controls & Actions */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 pb-4 border-b border-neutral-200/80 dark:border-neutral-800">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
              {isHRMSAdmin ? _t("Attendance & Timekeeping") : _t("My Attendance & Timekeeping")}
            </h1>
            <Badge variant="outline" className="text-xs px-2.5 py-0.5 border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900">
              {isHRMSAdmin ? `${employees.length} ${_t("Staff")}` : _t("Self Service")}
            </Badge>
          </div>
          <p className="text-xs text-neutral-500 mt-1">
            {isHRMSAdmin
              ? _t("Log daily timesheet punches, batch import from Excel spreadsheets, sync biometric machines, and configure shift rules.")
              : _t("Clock in/out, inspect your daily attendance log, monthly calendar, and submit regularization or WFH requests.")}
          </p>
        </div>

        {/* View Switcher & Action Toolbar */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* Segmented View Mode Toggle */}
          <div className="inline-flex items-center bg-neutral-100 dark:bg-neutral-800 p-1 rounded-lg border border-neutral-200 dark:border-neutral-700/60">
            <button
              onClick={() => handleViewChange('daily')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
                viewMode === 'daily'
                  ? 'bg-white dark:bg-neutral-900 text-neutral-900 dark:text-white shadow-2xs font-semibold'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900'
              }`}
            >
              <Clock className="h-3.5 w-3.5" /> {_t("Daily Roster")}
            </button>
            {isHRMSAdmin && (
              <button
                onClick={() => handleViewChange('daily_report')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
                  viewMode === 'daily_report'
                    ? 'bg-white dark:bg-neutral-900 text-emerald-700 dark:text-emerald-400 shadow-2xs font-semibold'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900'
                }`}
              >
                <MessageSquare className="h-3.5 w-3.5 text-emerald-600" /> {_t("Daily HR Report")}
              </button>
            )}
            <button
              onClick={() => handleViewChange('calendar')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
                viewMode === 'calendar'
                  ? 'bg-white dark:bg-neutral-900 text-neutral-900 dark:text-white shadow-2xs font-semibold'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900'
              }`}
            >
              <Calendar className="h-3.5 w-3.5" /> {_t("Timesheet Calendar")}
            </button>
            <button
              onClick={() => handleViewChange('requests')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
                viewMode === 'requests'
                  ? 'bg-white dark:bg-neutral-900 text-neutral-900 dark:text-white shadow-2xs font-semibold'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900'
              }`}
            >
              <FileCheck2 className="h-3.5 w-3.5 text-purple-500" />
              {_t("Regularization & WFH")}
              {pendingRequestsCount > 0 && (
                <span className="ml-0.5 px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-amber-500 text-white">
                  {pendingRequestsCount}
                </span>
              )}
            </button>
            {isHRMSAdmin && (
              <button
                onClick={() => handleViewChange('biometric')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
                  viewMode === 'biometric'
                    ? 'bg-white dark:bg-neutral-900 text-neutral-900 dark:text-white shadow-2xs font-semibold'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900'
                }`}
              >
                <Server className="h-3.5 w-3.5 text-blue-500" /> {_t("Biometric Machines Hub")}
              </button>
            )}
            <button
              onClick={() => handleViewChange('shifts')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
                viewMode === 'shifts'
                  ? 'bg-white dark:bg-neutral-900 text-neutral-900 dark:text-white shadow-2xs font-semibold'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900'
              }`}
            >
              <Clock className="h-3.5 w-3.5 text-emerald-500" /> {_t("Shift Rosters")}
            </button>
          </div>

          {/* Quick Daily HR WhatsApp / Excel Report Button */}
          {isHRMSAdmin && viewMode !== 'daily_report' && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleViewChange('daily_report')}
              className="h-8 gap-1.5 text-xs font-medium border-emerald-200 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:text-emerald-400"
            >
              <MessageSquare className="h-3.5 w-3.5" />
              {_t("WA / Excel Report")}
            </Button>
          )}

          {/* Excel Import Button */}
          {isHRMSAdmin && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => { setShowExcelModal(true); setExcelFile(null); setExcelRecords([]); }}
              className="h-8 gap-1.5 text-xs font-medium"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              {_t("Import Excel")}
            </Button>
          )}

          {/* Biometric Integration Button */}
          {isHRMSAdmin && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => { setShowBiometricModal(true); setBioFile(null); setBioProcessedList([]); }}
              className="h-8 gap-1.5 text-xs font-medium"
            >
              <Fingerprint className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
              {_t("Biometric Sync")}
            </Button>
          )}

          {/* Settings Button */}
          {isHRMSAdmin && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowSettingsModal(true)}
              className="h-8 gap-1.5 text-xs font-medium"
            >
              <Settings className="h-3.5 w-3.5 text-neutral-500" />
              {_t("Settings")}
            </Button>
          )}
        </div>
      </div>

      {/* My Self Check-In Bar (Web Clock In / Out with Office vs WFH + GPS Geofence) */}
      <Card className="border border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <Clock className="h-4 w-4 text-blue-600" />
              <span className="text-sm font-bold text-neutral-900 dark:text-neutral-100">{_t("My Self Check-In")}</span>
              <Badge variant="outline" className="text-[11px]">
                {myTodayRecord?.status || _t("Not Marked")}
              </Badge>
              {myTodayRecord?.work_mode && (
                <Badge
                  variant="outline"
                  className={`text-[11px] gap-1 ${
                    myTodayRecord.work_mode === 'wfh'
                      ? 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300'
                      : 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300'
                  }`}
                >
                  {myTodayRecord.work_mode === 'wfh' ? <Home className="h-3 w-3" /> : <Building2 className="h-3 w-3" />}
                  {myTodayRecord.work_mode === 'wfh' ? _t("WFH") : (myTodayRecord.office_name || _t("Office"))}
                </Badge>
              )}
              {Number(settingsForm.geofence_enabled) === 1 && (
                <Badge variant="outline" className="text-[10px] text-emerald-700 border-emerald-200 bg-emerald-50 dark:bg-emerald-950/40 dark:text-emerald-300">
                  <MapPin className="h-2.5 w-2.5 mr-1" />
                  {_t("Geofence")}: {myOffice?.radius_meters || settingsForm.geofence_radius_meters || 100}m
                </Badge>
              )}
            </div>
            <p className="text-xs text-neutral-500">
              {myEmpId === null
                ? _t("Link your Employee profile in Employees to enable self clock-in/out.")
                : `${_t("In:")} ${myTodayRecord?.clock_in || '—'} • ${_t("Out:")} ${myTodayRecord?.clock_out || '—'}${
                    myOffice ? ` • ${_t("Office:")} ${myOffice.name}` : ''
                  }`}
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {myEmpId !== null && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  handleViewChange('requests');
                  setPrefillRequest({ key: Date.now(), request_type: 'Regularization' });
                }}
                className="h-8 gap-1.5 text-xs"
              >
                <FileCheck2 className="h-3.5 w-3.5 text-purple-600" />
                {_t("Regularize / WFH")}
              </Button>
            )}
            {myEmpId === null ? null : !myTodayRecord?.clock_in ? (
              <>
                <Button size="sm" onClick={() => openPunchModal('in')} className="h-8 gap-1.5 text-xs bg-blue-600 hover:bg-blue-700 text-white">
                  <Clock className="h-3.5 w-3.5" /> {_t("Clock In")}
                </Button>
                {myTodayRecord?.status && ['Present', 'Late', 'Half Day', 'Half-Day'].includes(myTodayRecord.status) && !myTodayRecord?.clock_out && (
                  <Button size="sm" onClick={() => openPunchModal('out')} className="h-8 gap-1.5 text-xs bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-white dark:text-neutral-900">
                    <Clock className="h-3.5 w-3.5" /> {_t("Clock Out")}
                  </Button>
                )}
              </>
            ) : !myTodayRecord?.clock_out ? (
              <Button size="sm" onClick={() => openPunchModal('out')} className="h-8 gap-1.5 text-xs bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-white dark:text-neutral-900">
                <Clock className="h-3.5 w-3.5" /> {_t("Clock Out")}
              </Button>
            ) : (
              <Badge variant="outline" className="text-xs bg-emerald-50 text-emerald-700 border-emerald-200">
                {_t("Shift Completed")}
              </Badge>
            )}
          </div>
        </div>
      </Card>

      {/* Daily Metrics Strip & Quick Operations */}
      {viewMode === 'daily' && (
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Status Pills */}
          {isHRMSAdmin ? (
            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 px-3 py-1 rounded-lg border border-neutral-200/80 bg-neutral-100 dark:bg-neutral-800 text-xs font-medium text-neutral-700 dark:text-neutral-300">
                <span className="text-[11px] text-neutral-500">{_t("Total:")}</span>
                <span className="font-bold font-mono">{visibleEmployees.length}</span>
              </div>
              <div className="flex items-center gap-1.5 px-3 py-1 rounded-lg border border-emerald-200 bg-emerald-50 dark:bg-emerald-950/40 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                <span className="text-[11px]">{_t("Present:")}</span>
                <span className="font-bold font-mono">{summary.Present}</span>
              </div>
              <div className="flex items-center gap-1.5 px-3 py-1 rounded-lg border border-rose-200 bg-rose-50 dark:bg-rose-950/40 text-xs font-medium text-rose-700 dark:text-rose-400">
                <span className="text-[11px]">{_t("Absent:")}</span>
                <span className="font-bold font-mono">{summary.Absent}</span>
              </div>
              <div className="flex items-center gap-1.5 px-3 py-1 rounded-lg border border-orange-200 bg-orange-50 dark:bg-orange-950/40 text-xs font-medium text-orange-700 dark:text-orange-400">
                <span className="text-[11px]">{_t("Half-Day:")}</span>
                <span className="font-bold font-mono">{summary['Half-Day']}</span>
              </div>
              <div className="flex items-center gap-1.5 px-3 py-1 rounded-lg border border-amber-200 bg-amber-50 dark:bg-amber-950/40 text-xs font-medium text-amber-700 dark:text-amber-400">
                <span className="text-[11px]">{_t("Late:")}</span>
                <span className="font-bold font-mono">{summary.Late}</span>
              </div>
              <div className="flex items-center gap-1.5 px-3 py-1 rounded-lg border border-purple-200 bg-purple-50 dark:bg-purple-950/40 text-xs font-medium text-purple-700 dark:text-purple-400">
                <span className="text-[11px]">{_t("Leave:")}</span>
                <span className="font-bold font-mono">{summary['On Leave']}</span>
              </div>
              {summary['Not Marked'] > 0 && (
                <div className="flex items-center gap-1.5 px-3 py-1 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-neutral-100 dark:bg-neutral-800 text-xs font-medium text-neutral-600 dark:text-neutral-400">
                  <span className="text-[11px]">{_t("Unmarked:")}</span>
                  <span className="font-bold font-mono">{summary['Not Marked']}</span>
                </div>
              )}
            </div>
          ) : (
            <div className="text-xs font-semibold text-neutral-600 dark:text-neutral-300">
              {_t("My Attendance Log for")} {selectedDate}
            </div>
          )}

          {/* Right Actions: Date Selector & Batch Actions */}
          <div className="flex items-center gap-2 flex-wrap">
            <Input
              type="date"
              value={selectedDate}
              onChange={e => setSelectedDate(e.target.value)}
              className="w-36 h-8 text-xs border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900"
            />

            {isHRMSAdmin && (
              <>
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleMarkAll('Present')}
                    className="h-8 text-xs border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 font-medium px-2.5"
                  >
                    {_t("Mark All Present")}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleMarkAll('Absent')}
                    className="h-8 text-xs border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 font-medium px-2.5"
                  >
                    {_t("Mark All Absent")}
                  </Button>
                </div>

                <Button
                  size="sm"
                  onClick={handleSave}
                  disabled={saving}
                  className="gap-1.5 bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-white dark:text-neutral-900 font-medium text-xs h-8 shadow-xs"
                >
                  <Save className="h-3.5 w-3.5" />
                  {saving ? _t("Saving...") : _t("Save Attendance")}
                </Button>
              </>
            )}
          </div>
        </div>
      )}

      {/* DAILY VIEW: Filters & Table */}
      {viewMode === 'daily' && (
        <>
          {/* Deep-link Focused Employee Validation Banner */}
          {focusEmployeeId && (() => {
            const focusedEmp = employees.find(e => Number(e.id) === Number(focusEmployeeId));
            const focusedEntry = attendanceMap[focusEmployeeId] || {};
            const isMissed = focusHighlight === 'missed';
            return (
              <div
                className={`rounded-xl border p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shadow-xs ${
                  isMissed
                    ? 'bg-amber-50/90 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800'
                    : 'bg-blue-50/90 dark:bg-blue-950/30 border-blue-300 dark:border-blue-800'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div className={`h-9 w-9 rounded-lg flex items-center justify-center shrink-0 ${
                    isMissed ? 'bg-amber-500 text-white' : 'bg-blue-600 text-white'
                  }`}>
                    {isMissed ? <AlertTriangle className="h-4.5 w-4.5" /> : <Clock className="h-4.5 w-4.5" />}
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-neutral-900 dark:text-white">
                        {isMissed ? _t("Missed / Late Attendance Alert") : _t("Clock-In Validation")}
                      </span>
                      <Badge variant="outline" className="text-[10px] font-mono bg-white/80 dark:bg-neutral-900">
                        {selectedDate}
                      </Badge>
                      {focusedEntry.status && (
                        <Badge variant={statusConfig[focusedEntry.status]?.badgeVariant || 'outline'} className="text-[10px]">
                          {focusedEntry.status}
                        </Badge>
                      )}
                      {focusedEntry.work_mode && (
                        <Badge variant="outline" className="text-[10px] uppercase">
                          {focusedEntry.work_mode === 'wfh' ? 'WFH' : `Office${focusedEntry.clock_in_distance_m != null ? ` · ${focusedEntry.clock_in_distance_m}m` : ''}`}
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-neutral-700 dark:text-neutral-300 mt-1">
                      {focusedEmp
                        ? `${focusedEmp.first_name} ${focusedEmp.last_name} (${focusedEmp.emp_code || '#' + focusedEmp.id})`
                        : `Employee #${focusEmployeeId}`}
                      {focusedEntry.clock_in ? ` · Clock In: ${focusedEntry.clock_in}` : ' · No clock-in recorded yet'}
                      {focusedEntry.clock_out ? ` · Clock Out: ${focusedEntry.clock_out}` : ''}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {isHRMSAdmin && (
                    <>
                      <Button
                        size="sm"
                        disabled={focusValidating}
                        onClick={() => handleQuickFocusValidate(focusEmployeeId, 'Present')}
                        className="h-7 px-2.5 text-[11px] bg-emerald-600 hover:bg-emerald-700 text-white"
                      >
                        <Check className="h-3 w-3 mr-1" /> {_t("Confirm Present")}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={focusValidating}
                        onClick={() => handleQuickFocusValidate(focusEmployeeId, 'Late')}
                        className="h-7 px-2.5 text-[11px] border-amber-300 text-amber-800 bg-white hover:bg-amber-100 dark:bg-neutral-900 dark:text-amber-300"
                      >
                        {_t("Mark Late")}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={focusValidating}
                        onClick={() => handleQuickFocusValidate(focusEmployeeId, 'Half-Day')}
                        className="h-7 px-2.5 text-[11px] border-orange-300 text-orange-800 bg-white hover:bg-orange-100 dark:bg-neutral-900 dark:text-orange-300"
                      >
                        {_t("Half-Day")}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={focusValidating}
                        onClick={() => handleQuickFocusValidate(focusEmployeeId, 'Absent')}
                        className="h-7 px-2.5 text-[11px] border-rose-300 text-rose-700 bg-white hover:bg-rose-100 dark:bg-neutral-900 dark:text-rose-300"
                      >
                        {_t("Absent")}
                      </Button>
                    </>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={clearAttendanceFocus}
                    className="h-7 px-2 text-[11px] text-neutral-600 dark:text-neutral-300"
                  >
                    {_t("Clear Focus")}
                  </Button>
                </div>
              </div>
            );
          })()}

          {/* Quick Search & Filter Strip (Admin / Manager only) */}
          {isHRMSAdmin && (
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
              <div className="relative flex-1 max-w-sm">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-neutral-400 pointer-events-none" />
                <Input
                  type="text"
                  placeholder={_t("Search by employee name or code...")}
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                  className="pl-9 h-8 text-xs border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900"
                />
              </div>

              <div className="flex items-center gap-2">
                <Select
                  value={filterDept}
                  onChange={e => setFilterDept(e.target.value)}
                  className="w-full sm:w-44 h-8 text-xs border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900"
                >
                  <option value="">{_t("All Departments")}</option>
                  {departments.map(dept => (
                    <option key={dept} value={dept}>{dept}</option>
                  ))}
                </Select>

                {(searchTerm || filterDept) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => { setSearchTerm(''); setFilterDept(''); }}
                    className="text-xs text-neutral-500 hover:text-neutral-900 h-8 px-2"
                  >
                    {_t("Reset")}
                  </Button>
                )}
              </div>
            </div>
          )}

          {/* Daily Table Card */}
          <Card className="border border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden shadow-2xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-neutral-50/75 dark:bg-neutral-800/40 border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 font-semibold uppercase tracking-wider text-[11px]">
                    <th className="py-2.5 px-3 w-10 text-neutral-400 font-mono text-center">#</th>
                    <th className="py-2.5 px-3.5">{_t("Employee")}</th>
                    <th className="py-2.5 px-3">{_t("Code")}</th>
                    <th className="py-2.5 px-3">{_t("Department")}</th>
                    <th className="py-2.5 px-3">{_t("Status")}</th>
                    <th className="py-2.5 px-3">{_t("Clock In")}</th>
                    <th className="py-2.5 px-3">{_t("Clock Out")}</th>
                    <th className="py-2.5 px-3">{_t("Source & Marked By")}</th>
                    <th className="py-2.5 px-3.5">{_t("Remarks")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                  {loading ? (
                    <tr>
                      <td colSpan="9" className="text-center py-12 text-neutral-400">
                        <RefreshCw className="h-5 w-5 animate-spin mx-auto mb-2 text-neutral-400" />
                        {_t("Loading attendance for")} {selectedDate}...
                      </td>
                    </tr>
                  ) : filteredEmployees.length === 0 ? (
                    <tr>
                      <td colSpan="9" className="text-center py-12 text-neutral-400">
                        <Users className="h-7 w-7 mx-auto mb-2 text-neutral-300" />
                        {_t("No active employees matching criteria.")}
                      </td>
                    </tr>
                  ) : filteredEmployees.map((emp, index) => {
                    const entry = attendanceMap[emp.id] || { status: '', clock_in: '', clock_out: '', remarks: '' };
                    const initials = (emp.first_name?.charAt(0) || '') + (emp.last_name?.charAt(0) || '');
                    const isFocused = focusEmployeeId && Number(emp.id) === Number(focusEmployeeId);

                    return (
                      <tr
                        key={emp.id}
                        id={`attendance-emp-${emp.id}`}
                        className={`transition-colors ${
                          isFocused
                            ? focusHighlight === 'missed'
                              ? 'bg-amber-50/90 dark:bg-amber-950/35 ring-2 ring-inset ring-amber-400'
                              : 'bg-blue-50/90 dark:bg-blue-950/35 ring-2 ring-inset ring-blue-500'
                            : 'hover:bg-neutral-50/50 dark:hover:bg-neutral-800/30'
                        }`}
                      >
                        <td className="py-2.5 px-3 text-neutral-400 font-mono text-[11px] text-center w-10">
                          {index + 1}
                        </td>
                        <td className="py-2.5 px-3.5">
                          <div className="flex items-center gap-2.5">
                            <div className="h-7 w-7 rounded-lg bg-neutral-900 dark:bg-neutral-800 text-white font-bold text-xs flex items-center justify-center shrink-0 shadow-2xs">
                              {initials}
                            </div>
                            <span className="font-semibold text-neutral-900 dark:text-neutral-100">
                              {emp.first_name} {emp.last_name}
                            </span>
                            {entry.work_mode && (
                              <span
                                className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                                  entry.work_mode === 'wfh'
                                    ? 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300'
                                    : 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300'
                                }`}
                              >
                                {entry.work_mode === 'wfh'
                                  ? 'WFH'
                                  : `Office${entry.clock_in_distance_m != null ? ` (${entry.clock_in_distance_m}m)` : ''}`}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px]">
                          <span className="bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 font-medium px-2 py-0.5 rounded border border-neutral-200/80 dark:border-neutral-700">
                            {emp.emp_code}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-neutral-700 dark:text-neutral-300 font-medium">
                          {emp.department_name || '—'}
                        </td>
                        <td className="py-2.5 px-3">
                          {isHRMSAdmin ? (
                            <Select
                              value={entry.status}
                              onChange={e => updateEntry(emp.id, 'status', e.target.value)}
                              className={`w-32 h-7 text-xs font-semibold ${
                                entry.status === 'Present' ? 'text-emerald-700 border-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 dark:text-emerald-400' :
                                entry.status === 'Absent' ? 'text-rose-700 border-rose-200 bg-rose-50 dark:bg-rose-950/60 dark:text-rose-400' :
                                entry.status === 'Half-Day' ? 'text-orange-700 border-orange-200 bg-orange-50 dark:bg-orange-950/60 dark:text-orange-400' :
                                entry.status === 'Late' ? 'text-amber-700 border-amber-200 bg-amber-50 dark:bg-amber-950/60 dark:text-amber-400' :
                                entry.status === 'On Leave' ? 'text-purple-700 border-purple-200 bg-purple-50 dark:bg-purple-950/60 dark:text-purple-400' :
                                'text-neutral-600 border-neutral-200/80 bg-white'
                              }`}
                            >
                              <option value="">{_t("Select Status")}</option>
                              {statusOptions.map(s => (
                                <option key={s} value={s}>{s}</option>
                              ))}
                            </Select>
                          ) : (
                            <Badge variant={statusConfig[entry.status]?.badgeVariant || 'outline'} className="text-xs">
                              {entry.status || _t("Not Marked")}
                            </Badge>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          {isHRMSAdmin ? (
                            <Input
                              type="time"
                              value={entry.clock_in}
                              onChange={e => updateEntry(emp.id, 'clock_in', e.target.value)}
                              className="w-28 h-7 text-xs border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900"
                            />
                          ) : (
                            <span className="font-mono text-xs text-neutral-700 dark:text-neutral-300">{entry.clock_in || '—'}</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          {isHRMSAdmin ? (
                            <Input
                              type="time"
                              value={entry.clock_out}
                              onChange={e => updateEntry(emp.id, 'clock_out', e.target.value)}
                              className="w-28 h-7 text-xs border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900"
                            />
                          ) : (
                            <span className="font-mono text-xs text-neutral-700 dark:text-neutral-300">{entry.clock_out || '—'}</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          {(() => {
                            const srcMeta = getAttendanceSourceMeta(entry);
                            const missingPunch = isUnpunchedAttendance(entry);
                            if (!srcMeta && !missingPunch) {
                              return <span className="text-xs text-neutral-400">—</span>;
                            }
                            const markedAtText = formatAuditTimestamp(entry.marked_at);
                            return (
                              <div className="space-y-1 min-w-[140px]">
                                <div className="flex flex-wrap items-center gap-1">
                                  {srcMeta && (
                                    <span className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-semibold ${srcMeta.badgeClass}`}>
                                      {srcMeta.label}
                                    </span>
                                  )}
                                  {missingPunch && (
                                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[10px] font-semibold bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800" title={_t("Marked Present/Late with no Clock-In timestamp")}>
                                      <AlertTriangle className="h-2.5 w-2.5" />
                                      {_t("No Clock-In")}
                                    </span>
                                  )}
                                </div>
                                {(entry.marked_by_name || markedAtText || entry.punch_device) && (
                                  <div className="text-[10.5px] leading-tight text-neutral-500 dark:text-neutral-400">
                                    {entry.marked_by_name ? <span>{entry.marked_by_name}</span> : null}
                                    {entry.marked_by_name && markedAtText ? ' · ' : ''}
                                    {markedAtText ? <span className="font-mono">{markedAtText}</span> : null}
                                    {entry.punch_device && entry.punch_device !== 'Web Browser' ? (
                                      <div className="text-[10px] text-neutral-400 truncate max-w-[170px]" title={entry.punch_device}>
                                        {entry.punch_device}
                                      </div>
                                    ) : null}
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                        </td>
                        <td className="py-2.5 px-3.5">
                          {isHRMSAdmin ? (
                            <Input
                              type="text"
                              placeholder={_t("Optional notes")}
                              value={entry.remarks}
                              onChange={e => updateEntry(emp.id, 'remarks', e.target.value)}
                              className="w-full min-w-[140px] max-w-xs h-7 text-xs border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900"
                            />
                          ) : (
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs text-neutral-600 dark:text-neutral-400">{entry.remarks || '—'}</span>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => openRegularizationShortcut('Regularization')}
                                className="h-7 text-[11px] shrink-0"
                              >
                                {_t("Regularize")}
                              </Button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}

      {/* CALENDAR VIEW */}
      {viewMode === 'calendar' && (
        <Card className="border border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 sm:p-5 shadow-2xs space-y-4">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            {isHRMSAdmin ? (
              <Select
                value={selectedEmpForCalendar}
                onChange={e => setSelectedEmpForCalendar(e.target.value)}
                className="w-full sm:w-64 h-8 text-xs border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900"
              >
                <option value="">{_t("Select Employee to View")}</option>
                {employees.map(emp => (
                  <option key={emp.id} value={emp.id}>
                    {emp.first_name} {emp.last_name} ({emp.emp_code})
                  </option>
                ))}
              </Select>
            ) : (
              <div className="text-sm font-semibold text-neutral-800 dark:text-neutral-200">
                {_t("My Attendance Calendar")}
              </div>
            )}

            {/* Month & Year Navigator */}
            <div className="flex items-center gap-2 self-end sm:self-auto">
              <Button
                variant="outline"
                size="icon"
                onClick={() => {
                  if (calendarMonth === 1) {
                    setCalendarMonth(12);
                    setCalendarYear(calendarYear - 1);
                  } else {
                    setCalendarMonth(calendarMonth - 1);
                  }
                }}
                className="h-8 w-8"
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>

              <span className="text-xs font-bold text-neutral-900 dark:text-neutral-100 min-w-[130px] text-center font-mono">
                {new Date(calendarYear, calendarMonth - 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
              </span>

              <Button
                variant="outline"
                size="icon"
                onClick={() => {
                  if (calendarMonth === 12) {
                    setCalendarMonth(1);
                    setCalendarYear(calendarYear + 1);
                  } else {
                    setCalendarMonth(calendarMonth + 1);
                  }
                }}
                className="h-8 w-8"
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {!selectedEmpForCalendar ? (
            <div className="text-center py-16 text-neutral-400 text-xs">
              <Calendar className="h-8 w-8 mx-auto mb-2 text-neutral-300" />
              {_t("Select an employee profile above to inspect their monthly attendance log.")}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-7 gap-1 text-center">
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => (
                  <div key={d} className="text-[11px] font-semibold text-neutral-500 uppercase tracking-wider py-1">
                    {d}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-1">
                {renderCalendar()}
              </div>

              <div className="flex items-center gap-3 pt-3 border-t border-neutral-200 dark:border-neutral-800 flex-wrap text-xs">
                {Object.entries(statusConfig).map(([label, cfg]) => (
                  <div key={label} className="flex items-center gap-1.5">
                    <span className={`h-2 w-2 rounded-full ${cfg.indicator}`} />
                    <span className="text-neutral-600 dark:text-neutral-400 text-[11px]">{label}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>
      )}

      {/* REGULARIZATION & WFH REQUESTS VIEW */}
      {viewMode === 'requests' && (
        <RegularizationRequestsView
          tenantId={tenantId}
          isHRMSAdmin={isHRMSAdmin}
          myEmpId={myEmpId}
          allowWfh={Number(settingsForm.allow_wfh) === 1}
          wfhRequiresApproval={Number(settingsForm.wfh_requires_approval) === 1}
          employees={employees}
          toast={toast}
          _t={_t}
          prefillRequest={prefillRequest}
          onSummaryChange={(sum) => setPendingRequestsCount(Number(sum?.pending_count || 0))}
          onApprovedRefresh={() => {
            fetchDailyAttendance();
            fetchMyPunchContext();
          }}
        />
      )}

      {/* SHIFTS & ROSTERS VIEW */}
      {viewMode === 'shifts' && (
        <ShiftRosterView
          tenantId={tenantId}
          isHRMSAdmin={isHRMSAdmin}
          employees={employees}
          toast={toast}
          _t={_t}
        />
      )}

      {/* DAILY HR WHATSAPP & EXCEL REPORT VIEW */}
      {isHRMSAdmin && viewMode === 'daily_report' && (
        <DailyHrReportView
          tenantId={tenantId}
          selectedDate={selectedDate}
          onDateChange={(nextDate) => setSelectedDate(nextDate)}
          departments={departments}
          toast={toast}
        />
      )}

      {/* BIOMETRIC MACHINES HUB VIEW */}
      {viewMode === 'biometric' && (
        <div className="space-y-5">
          {/* Top 4 KPI Metrics */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-2xs">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">{_t("Fleet Terminals")}</p>
                  <p className="text-2xl font-bold font-mono text-neutral-900 dark:text-neutral-100 mt-1">
                    {bioSummary?.total_devices || 0}
                  </p>
                  <p className="text-[11px] text-neutral-500 mt-0.5">{_t("Plug & play active machines")}</p>
                </div>
                <div className="h-10 w-10 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                  <Server className="h-5 w-5" />
                </div>
              </CardContent>
            </Card>

            <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-2xs">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">{_t("Online Heartbeats")}</p>
                  <div className="flex items-center gap-2 mt-1">
                    <p className="text-2xl font-bold font-mono text-emerald-600 dark:text-emerald-400">
                      {bioSummary?.online_devices || 0}
                    </p>
                    <span className="flex h-2.5 w-2.5 relative">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
                    </span>
                  </div>
                  <p className="text-[11px] text-neutral-500 mt-0.5">{_t("Live socket & cloud push")}</p>
                </div>
                <div className="h-10 w-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                  <Wifi className="h-5 w-5" />
                </div>
              </CardContent>
            </Card>

            <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-2xs">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">{_t("Today's Machine Punches")}</p>
                  <p className="text-2xl font-bold font-mono text-neutral-900 dark:text-neutral-100 mt-1">
                    {bioSummary?.today_punches || 0}
                  </p>
                  <p className="text-[11px] text-neutral-500 mt-0.5">
                    {bioSummary?.unmatched_punches ? `${bioSummary.unmatched_punches} unmapped` : _t("100% matched to staff")}
                  </p>
                </div>
                <div className="h-10 w-10 rounded-xl bg-purple-50 dark:bg-purple-950/50 text-purple-600 dark:text-purple-400 flex items-center justify-center">
                  <Activity className="h-5 w-5" />
                </div>
              </CardContent>
            </Card>

            <Card className="border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-2xs">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">{_t("Biometric Enrollment")}</p>
                  <p className="text-2xl font-bold font-mono text-neutral-900 dark:text-neutral-100 mt-1">
                    {bioSummary?.total_employees > 0 ? Math.round((bioSummary.enrolled_employees / bioSummary.total_employees) * 100) : 0}%
                  </p>
                  <p className="text-[11px] text-neutral-500 mt-0.5">
                    {bioSummary?.enrolled_employees || 0} {_t("of")} {bioSummary?.total_employees || 0} {_t("staff enrolled")}
                  </p>
                </div>
                <div className="h-10 w-10 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                  <Fingerprint className="h-5 w-5" />
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Subtabs and Toolbar */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 border-b border-neutral-200/80 dark:border-neutral-800 pb-3">
            <div className="flex items-center gap-1.5 bg-neutral-100 dark:bg-neutral-800 p-1 rounded-lg">
              <button
                onClick={() => setBioSubTab('devices')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all ${
                  bioSubTab === 'devices'
                    ? 'bg-white dark:bg-neutral-900 text-neutral-900 dark:text-white shadow-2xs'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900'
                }`}
              >
                {_t("Device Fleet Registry (")}{bioDevices.length})
              </button>
              <button
                onClick={() => setBioSubTab('punches')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all ${
                  bioSubTab === 'punches'
                    ? 'bg-white dark:bg-neutral-900 text-neutral-900 dark:text-white shadow-2xs'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900'
                }`}
              >
                {_t("Live Punch Audit Stream")}
              </button>
              <button
                onClick={() => setBioSubTab('cloud')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all ${
                  bioSubTab === 'cloud'
                    ? 'bg-white dark:bg-neutral-900 text-neutral-900 dark:text-white shadow-2xs'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900'
                }`}
              >
                {_t("ADMS Cloud Setup Guide")}
              </button>
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowSimulateModal(true)}
                className="h-8 gap-1.5 text-xs font-medium border-purple-200 dark:border-purple-800 text-purple-700 dark:text-purple-300 hover:bg-purple-50 dark:hover:bg-purple-950/40"
              >
                <Zap className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
                {_t("Simulate Punch")}
              </Button>

              <Button
                size="sm"
                onClick={() => {
                  setEditingDevice(null);
                  setDeviceForm({
                    device_name: '',
                    serial_number: '',
                    brand: 'ZKTeco',
                    model_name: 'SilkBio-101TC Face & Finger',
                    device_ip: '192.168.1.201',
                    device_port: 4370,
                    comm_key: '0',
                    connection_type: 'ADMS_Cloud_Push',
                    location: 'HQ Main Reception',
                    notes: ''
                  });
                  setShowAddDeviceModal(true);
                }}
                className="h-8 gap-1.5 text-xs font-medium bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-white dark:text-neutral-900"
              >
                <Plus className="h-3.5 w-3.5" />
                {_t("Register Terminal")}
              </Button>
            </div>
          </div>

          {/* SUBTAB 1: FLEET REGISTRY */}
          {bioSubTab === 'devices' && (
            <div className="space-y-4">
              {bioDevices.length === 0 ? (
                <Card className="border border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-8 text-center">
                  <Server className="h-10 w-10 text-neutral-400 mx-auto mb-2" />
                  <h4 className="text-sm font-bold text-neutral-900 dark:text-neutral-100">{_t("No Biometric Machines Registered")}</h4>
                  <p className="text-xs text-neutral-500 mt-1 max-w-sm mx-auto">
                    {_t("Connect any ZKTeco, eSSL, Realtime, or Matrix hardware machine via ADMS Cloud Push or Webhook.")}
                  </p>
                  <Button
                    size="sm"
                    onClick={() => setShowAddDeviceModal(true)}
                    className="mt-4 gap-1.5 text-xs bg-neutral-900 text-white"
                  >
                    <Plus className="h-3.5 w-3.5" /> {_t("Register First Machine")}
                  </Button>
                </Card>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {bioDevices.map(dev => (
                    <Card
                      key={dev.id}
                      className="border border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-2xs hover:border-neutral-300 dark:hover:border-neutral-700 transition-all flex flex-col justify-between"
                    >
                      <CardContent className="p-4 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <h4 className="text-xs font-bold text-neutral-900 dark:text-neutral-100 truncate">
                                {dev.device_name}
                              </h4>
                              <span
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold font-mono border ${
                                  dev.status === 'Online'
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800'
                                    : 'bg-neutral-100 text-neutral-600 border-neutral-200 dark:bg-neutral-800 dark:text-neutral-400 dark:border-neutral-700'
                                }`}
                              >
                                <span className={`h-1.5 w-1.5 rounded-full ${dev.status === 'Online' ? 'bg-emerald-500' : 'bg-neutral-400'}`} />
                                {dev.status}
                              </span>
                            </div>
                            <p className="text-[11px] text-neutral-500 font-mono mt-0.5">
                              {_t("SN:")} {dev.serial_number} • {dev.brand} {dev.model_name}
                            </p>
                          </div>
                          <Badge variant="outline" className="text-[10px] uppercase font-mono shrink-0">
                            {dev.connection_type || 'ADMS'}
                          </Badge>
                        </div>

                        <div className="grid grid-cols-2 gap-2 p-2.5 rounded-lg bg-neutral-50 dark:bg-neutral-950/40 border border-neutral-100 dark:border-neutral-800/80 text-[11px]">
                          <div>
                            <span className="text-neutral-400 block text-[10px] uppercase tracking-wider">{_t("Gate / Location")}</span>
                            <span className="font-medium text-neutral-800 dark:text-neutral-200">{dev.location || 'Default Portal'}</span>
                          </div>
                          <div>
                            <span className="text-neutral-400 block text-[10px] uppercase tracking-wider">{_t("IP / Port")}</span>
                            <span className="font-bold font-mono text-neutral-900 dark:text-neutral-100">{dev.device_ip ? `${dev.device_ip}:${dev.device_port || 4370}` : 'Cloud Push'}</span>
                          </div>
                          <div className="col-span-2 pt-1 border-t border-neutral-100 dark:border-neutral-800/80 flex items-center justify-between text-[10px] text-neutral-500">
                            <span>{_t("Heartbeat:")} {dev.last_heartbeat ? new Date(dev.last_heartbeat).toLocaleTimeString() : 'Never'}</span>
                            <span className="font-mono text-emerald-600 dark:text-emerald-400 font-semibold">
                              {pingResultBadge[dev.id] || (dev.is_heartbeat_live ? 'Live' : 'Active')}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 pt-1">
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={pingingDeviceId === dev.id}
                            onClick={() => handleTestPingDevice(dev)}
                            className="flex-1 h-7 text-[11px] gap-1 font-medium"
                          >
                            {pingingDeviceId === dev.id ? <RefreshCw className="h-3 w-3 animate-spin" /> : <Activity className="h-3 w-3 text-emerald-600" />}
                            {_t("Test Ping")}
                          </Button>

                          <Button
                            variant="outline"
                            size="sm"
                            disabled={syncingDeviceId === dev.id}
                            onClick={() => handleSyncDevice(dev)}
                            className="flex-1 h-7 text-[11px] gap-1 font-medium"
                          >
                            {syncingDeviceId === dev.id ? <RefreshCw className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3 text-blue-600" />}
                            {_t("Sync Now")}
                          </Button>

                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setEditingDevice(dev);
                              setDeviceForm({
                                device_name: dev.device_name || '',
                                serial_number: dev.serial_number || '',
                                brand: dev.brand || 'ZKTeco',
                                model_name: dev.model_name || '',
                                device_ip: dev.device_ip || '',
                                device_port: dev.device_port || 4370,
                                comm_key: dev.comm_key || '0',
                                connection_type: dev.connection_type || 'ADMS_Cloud_Push',
                                location: dev.location || '',
                                notes: dev.notes || ''
                              });
                              setShowAddDeviceModal(true);
                            }}
                            className="h-7 w-7 p-0"
                          >
                            <Edit2 className="h-3 w-3 text-neutral-500" />
                          </Button>

                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleDeleteDevice(dev.id)}
                            className="h-7 w-7 p-0 hover:text-rose-600"
                          >
                            <Trash2 className="h-3 w-3 text-neutral-400" />
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* SUBTAB 2: RAW PUNCH AUDIT STREAM */}
          {bioSubTab === 'punches' && (
            <Card className="border border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden shadow-2xs">
              <div className="p-3 border-b border-neutral-200/80 dark:border-neutral-800 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Terminal className="h-4 w-4 text-purple-600" />
                  <span className="text-xs font-bold text-neutral-900 dark:text-neutral-100">{_t("Live Hardware Telemetry Logs")}</span>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={fetchBioPunchLogs}
                  className="h-7 text-[11px] gap-1"
                >
                  <RefreshCw className="h-3 w-3" /> {_t("Refresh Logs")}
                </Button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-neutral-50 dark:bg-neutral-950/50 border-b border-neutral-200/80 dark:border-neutral-800 text-neutral-500 uppercase font-semibold text-[10px] tracking-wider">
                      <th className="py-2 px-3">{_t("Punch Timestamp")}</th>
                      <th className="py-2 px-3">{_t("Biometric ID")}</th>
                      <th className="py-2 px-3">{_t("Matched Employee")}</th>
                      <th className="py-2 px-3">{_t("Terminal / SN")}</th>
                      <th className="py-2 px-3">{_t("Auth Mode")}</th>
                      <th className="py-2 px-3">{_t("Punch State")}</th>
                      <th className="py-2 px-3">{_t("Status")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800/60 font-mono text-[11px]">
                    {bioLogsLoading ? (
                      <tr>
                        <td colSpan="7" className="py-8 text-center text-neutral-400">
                          <RefreshCw className="h-4 w-4 animate-spin mx-auto mb-1" />
                          {_t("Loading hardware telemetry...")}
                        </td>
                      </tr>
                    ) : bioPunchLogs.length === 0 ? (
                      <tr>
                        <td colSpan="7" className="py-8 text-center text-neutral-400 font-sans">
                          {_t("No punches captured yet. Send a push from your machine or use the \"Simulate Punch\" tool above.")}
                        </td>
                      </tr>
                    ) : (
                      bioPunchLogs.map(log => (
                        <tr key={log.id} className="hover:bg-neutral-50/50 dark:hover:bg-neutral-800/30">
                          <td className="py-2 px-3 text-neutral-800 dark:text-neutral-200">
                            {new Date(log.punch_time).toLocaleString()}
                          </td>
                          <td className="py-2 px-3 font-bold text-blue-600 dark:text-blue-400">
                            {log.biometric_user_id}
                          </td>
                          <td className="py-2 px-3 font-sans text-neutral-800 dark:text-neutral-200 font-medium">
                            {log.employee_name ? (
                              <div className="flex items-center gap-1.5">
                                <span>{log.employee_name}</span>
                                <span className="font-mono text-[10px] text-neutral-400">({log.emp_code})</span>
                              </div>
                            ) : (
                              <span className="text-amber-500 font-mono text-[10px] flex items-center gap-1">
                                <AlertTriangle className="h-3 w-3" /> {_t("Unregistered ID")}
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-neutral-500">
                            {log.device_name || log.device_serial || 'Direct Webhook'}
                          </td>
                          <td className="py-2 px-3">
                            <span className="px-1.5 py-0.5 rounded bg-neutral-100 dark:bg-neutral-800 text-[10px] text-neutral-600 dark:text-neutral-400">
                              {log.verify_type || 'Fingerprint'}
                            </span>
                          </td>
                          <td className="py-2 px-3">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                log.punch_state === 'IN' || log.punch_state === 'Check-In'
                                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400'
                                  : 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-400'
                              }`}
                            >
                              {log.punch_state || 'Auto'}
                            </span>
                          </td>
                          <td className="py-2 px-3">
                            <span
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] ${
                                log.sync_status === 'Synced'
                                  ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                  : 'text-amber-500'
                              }`}
                            >
                              <CheckCircle2 className="h-3 w-3" /> {log.sync_status || 'Synced'}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {/* SUBTAB 3: ADMS CLOUD SETUP GUIDE */}
          {bioSubTab === 'cloud' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Card className="border border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-2xs">
                <CardContent className="p-4 sm:p-5 space-y-4">
                  <div className="flex items-center gap-2 pb-2 border-b border-neutral-200 dark:border-neutral-800">
                    <Server className="h-4 w-4 text-blue-600" />
                    <h4 className="text-xs font-bold text-neutral-900 dark:text-neutral-100">
                      {_t("Step 1: ADMS Cloud Server Configuration")}
                    </h4>
                  </div>
                  <p className="text-xs text-neutral-500 leading-relaxed">
                    {_t("Configure your physical hardware machine (ZKTeco, eSSL, Realtime, BioMax, Matrix) to push punch logs directly to your ERP cloud server:")}
                  </p>

                  <div className="space-y-3 font-mono text-xs">
                    <div className="p-3 rounded-lg bg-neutral-50 dark:bg-neutral-950/50 border border-neutral-200 dark:border-neutral-800 space-y-1">
                      <div className="flex items-center justify-between text-neutral-500 text-[10px] uppercase font-semibold">
                        <span>{_t("Cloud Server Address")}</span>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-5 text-[10px] px-1.5 gap-1"
                          onClick={() => {
                            navigator.clipboard.writeText(window.location.hostname);
                            toast.success(_t("Server hostname copied"));
                          }}
                        >
                          <Copy className="h-2.5 w-2.5" /> {_t("Copy")}
                        </Button>
                      </div>
                      <div className="text-neutral-900 dark:text-neutral-100 font-bold">{window.location.hostname}</div>
                    </div>

                    <div className="p-3 rounded-lg bg-neutral-50 dark:bg-neutral-950/50 border border-neutral-200 dark:border-neutral-800 space-y-1">
                      <div className="text-neutral-500 text-[10px] uppercase font-semibold">{_t("Server Port")}</div>
                      <div className="text-neutral-900 dark:text-neutral-100 font-bold">
                        {window.location.protocol === 'https:' ? _t("443 (HTTPS)") : _t("80 (HTTP)")}
                      </div>
                    </div>

                    <div className="p-3 rounded-lg bg-neutral-50 dark:bg-neutral-950/50 border border-neutral-200 dark:border-neutral-800 space-y-1">
                      <div className="flex items-center justify-between text-neutral-500 text-[10px] uppercase font-semibold">
                        <span>{_t("ADMS Push Webhook Endpoint")}</span>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-5 text-[10px] px-1.5 gap-1"
                          onClick={() => {
                            const url = `${window.location.origin}/api/hrms/biometric-webhook`;
                            navigator.clipboard.writeText(url);
                            toast.success(_t("Webhook URL copied"));
                          }}
                        >
                          <Copy className="h-2.5 w-2.5" /> {_t("Copy")}
                        </Button>
                      </div>
                      <div className="text-neutral-900 dark:text-neutral-100 font-bold break-all text-[11px]">
                        {window.location.origin}/api/hrms/biometric-webhook
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card className="border border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-2xs">
                <CardContent className="p-4 sm:p-5 space-y-4">
                  <div className="flex items-center gap-2 pb-2 border-b border-neutral-200 dark:border-neutral-800">
                    <Fingerprint className="h-4 w-4 text-emerald-600" />
                    <h4 className="text-xs font-bold text-neutral-900 dark:text-neutral-100">
                      {_t("Step 2: Plug & Play Badge Auto-Matching")}
                    </h4>
                  </div>
                  <div className="space-y-3 text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed">
                    <p>
                      <strong>{_t("Zero-Config Enrollment:")}</strong> {_t("The ERP automatically maps device punch records to employee profiles using their unique")} <strong>{_t("Employee Code")}</strong> (e.g., <code className="font-mono font-bold text-neutral-800 dark:text-neutral-200">EMP001</code>).
                    </p>
                    <ol className="list-decimal pl-4 space-y-1.5 text-[11px]">
                      <li>
                        {_t("When enrolling employees on the physical machine, enter their")} <strong>{_t("Employee Code")}</strong> {_t("as their")} <strong>{_t("User ID / PIN")}</strong>.
                      </li>
                      <li>
                        {_t("Or edit their profile in the")} <strong>{_t("Employees Directory")}</strong> {_t("to customize their")} <strong>{_t("Biometric ID")}</strong> {_t("badge.")}
                      </li>
                      <li>
                        {_t("Whenever they clock in via Face, Fingerprint, RFID badge, or PIN, the ERP captures the punch timestamp and records shift times instantly.")}
                      </li>
                    </ol>
                  </div>
                </CardContent>
              </Card>
            </div>
          )}
        </div>
      )}

      {/* ========================================================= */}
      {/* 1. EXCEL / CSV ATTENDANCE IMPORT DIALOG                   */}
      {/* ========================================================= */}
      {showExcelModal && (
        <Dialog open={showExcelModal} onClose={() => setShowExcelModal(false)} maxWidth="max-w-3xl">
          <DialogHeader>
            <div className="flex items-center justify-between">
              <div>
                <DialogTitle className="flex items-center gap-2">
                  <FileSpreadsheet className="h-5 w-5 text-emerald-600" />
                  {_t("Import Attendance via Excel / CSV")}
                </DialogTitle>
                <DialogDescription>
                  {_t("Upload spreadsheet punch records to update daily or monthly employee attendance in batch.")}
                </DialogDescription>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={downloadExcelTemplate}
                className="gap-1.5 text-xs mr-6"
              >
                <Download className="h-3.5 w-3.5" />
                {_t("Template CSV")}
              </Button>
            </div>
          </DialogHeader>

          <div className="space-y-4 pt-2">
            {!excelFile ? (
              <div
                onDragEnter={(e) => { e.preventDefault(); setExcelDragging(true); }}
                onDragOver={(e) => { e.preventDefault(); setExcelDragging(true); }}
                onDragLeave={(e) => { e.preventDefault(); setExcelDragging(false); }}
                onDrop={(e) => {
                  e.preventDefault();
                  setExcelDragging(false);
                  if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                    processExcelFile(e.dataTransfer.files[0]);
                  }
                }}
                onClick={() => document.getElementById('excel-attendance-file-input').click()}
                className={`border-2 border-dashed rounded-lg p-8 text-center cursor-pointer transition-all flex flex-col items-center justify-center gap-2.5 ${
                  excelDragging
                    ? 'border-neutral-900 bg-neutral-100/50 dark:border-white dark:bg-neutral-800/50'
                    : 'border-neutral-300 dark:border-neutral-700 hover:border-neutral-400 bg-neutral-50/50 dark:bg-neutral-900/50'
                }`}
              >
                <input
                  id="excel-attendance-file-input"
                  type="file"
                  accept=".csv, .xlsx, .xls"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files && e.target.files[0]) {
                      processExcelFile(e.target.files[0]);
                    }
                  }}
                />
                <div className="w-10 h-10 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 flex items-center justify-center border border-emerald-200 dark:border-emerald-800">
                  <Upload className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                    {_t("Click to browse or drop attendance spreadsheet here")}
                  </p>
                  <p className="text-[11px] text-neutral-500 mt-0.5">
                    {_t("Columns: emp_code, email, date, status, clock_in, clock_out, remarks")}
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between p-3 bg-neutral-50 dark:bg-neutral-800/50 border border-neutral-200 dark:border-neutral-700 rounded-lg">
                <div className="flex items-center gap-2.5">
                  <FileSpreadsheet className="h-5 w-5 text-emerald-600" />
                  <div>
                    <span className="text-xs font-semibold text-neutral-900 dark:text-white block">{excelFile.name}</span>
                    <span className="text-[11px] text-neutral-500">{(excelFile.size / 1024).toFixed(1)} {_t("KB ·")} {excelRecords.length} {_t("rows parsed")}</span>
                  </div>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => { setExcelFile(null); setExcelRecords([]); }}
                  className="h-7 text-xs"
                >
                  {_t("Change File")}
                </Button>
              </div>
            )}

            {/* Validation Breakdown Summary */}
            {excelRecords.length > 0 && (
              <div className="grid grid-cols-3 gap-2.5">
                <div className="p-2.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800/40">
                  <span className="text-[10px] uppercase font-semibold text-neutral-500 block">{_t("Total Rows")}</span>
                  <span className="text-lg font-bold text-neutral-900 dark:text-white">{excelRecords.length}</span>
                </div>
                <div className="p-2.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/20">
                  <span className="text-[10px] uppercase font-semibold text-emerald-700 dark:text-emerald-400 block">{_t("Ready to Import")}</span>
                  <span className="text-lg font-bold text-emerald-700 dark:text-emerald-400">
                    {excelRecords.filter(r => r.isValid).length}
                  </span>
                </div>
                <div className="p-2.5 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50/50 dark:bg-rose-950/20">
                  <span className="text-[10px] uppercase font-semibold text-rose-700 dark:text-rose-400 block">{_t("Errors / Skipped")}</span>
                  <span className="text-lg font-bold text-rose-700 dark:text-rose-400">
                    {excelRecords.filter(r => !r.isValid).length}
                  </span>
                </div>
              </div>
            )}

            {/* Preview Table */}
            {excelRecords.length > 0 && (
              <div className="border border-neutral-200 dark:border-neutral-800 rounded-lg overflow-hidden max-h-56 overflow-y-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-neutral-50 dark:bg-neutral-800/60 sticky top-0 border-b border-neutral-200 dark:border-neutral-800">
                    <tr className="text-neutral-500 text-[11px]">
                      <th className="py-2 px-2.5">{_t("Row")}</th>
                      <th className="py-2 px-2.5">{_t("Employee")}</th>
                      <th className="py-2 px-2.5">{_t("Date")}</th>
                      <th className="py-2 px-2.5">{_t("Status")}</th>
                      <th className="py-2 px-2.5">{_t("Punches")}</th>
                      <th className="py-2 px-2.5">{_t("Validation")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                    {excelRecords.map((r, i) => (
                      <tr key={i} className={r.isValid ? '' : 'bg-rose-50/40 dark:bg-rose-950/20'}>
                        <td className="py-2 px-2.5 text-neutral-400 font-mono text-[11px]">#{r.rowNum}</td>
                        <td className="py-2 px-2.5 font-medium text-neutral-900 dark:text-neutral-100">
                          {r.matchedEmp ? `${r.matchedEmp.first_name} ${r.matchedEmp.last_name}` : r.empCode || r.email}
                        </td>
                        <td className="py-2 px-2.5 text-neutral-600 dark:text-neutral-400 font-mono text-[11px]">{r.date}</td>
                        <td className="py-2 px-2.5">
                          <Badge variant={r.status === 'Present' ? 'success' : r.status === 'Absent' ? 'destructive' : 'warning'} className="text-[10px] py-0 px-1.5">
                            {r.status}
                          </Badge>
                        </td>
                        <td className="py-2 px-2.5 text-neutral-500 font-mono text-[11px]">
                          {r.clock_in || '—'} → {r.clock_out || '—'}
                        </td>
                        <td className="py-2 px-2.5">
                          {r.isValid ? (
                            <span className="text-emerald-600 dark:text-emerald-400 text-[11px] flex items-center gap-1 font-medium">
                              <CheckCircle2 className="h-3 w-3" /> {_t("Valid")}
                            </span>
                          ) : (
                            <span className="text-rose-600 dark:text-rose-400 text-[11px] flex items-center gap-1 font-medium">
                              <AlertTriangle className="h-3 w-3" /> {r.errors[0]}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <DialogFooter className="pt-3">
            <Button variant="outline" onClick={() => setShowExcelModal(false)}>
              {_t("Cancel")}
            </Button>
            <Button
              onClick={handleConfirmExcelImport}
              disabled={excelImporting || excelRecords.filter(r => r.isValid).length === 0}
              className="gap-1.5 bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-white dark:text-neutral-900"
            >
              {excelImporting ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
              {_t("Import")} {excelRecords.filter(r => r.isValid).length} {_t("Valid Records")}
            </Button>
          </DialogFooter>
        </Dialog>
      )}


      {/* ========================================================= */}
      {/* 2. BIOMETRIC PUNCH LOGS & SYNC DIALOG                     */}
      {/* ========================================================= */}
      {showBiometricModal && (
        <Dialog open={showBiometricModal} onClose={() => setShowBiometricModal(false)} maxWidth="max-w-3xl">
          <DialogHeader>
            <div className="flex items-center justify-between">
              <div>
                <DialogTitle className="flex items-center gap-2">
                  <Fingerprint className="h-5 w-5 text-blue-600" />
                  {_t("Biometric Machine Sync & Punch Logs")}
                </DialogTitle>
                <DialogDescription>
                  {_t("Upload raw biometric device export logs (ZKTeco/eSSL/Realtime) or sync real-time device punches.")}
                </DialogDescription>
              </div>
              <div className="inline-flex p-1 bg-neutral-100 dark:bg-neutral-800 rounded-lg mr-6">
                <button
                  type="button"
                  onClick={() => setBiometricTab('file')}
                  className={`px-2.5 py-1 text-xs rounded-md font-medium transition-all ${
                    biometricTab === 'file' ? 'bg-white dark:bg-neutral-900 font-semibold shadow-2xs' : 'text-neutral-500'
                  }`}
                >
                  {_t("Raw Punch File")}
                </button>
                <button
                  type="button"
                  onClick={() => setBiometricTab('device')}
                  className={`px-2.5 py-1 text-xs rounded-md font-medium transition-all ${
                    biometricTab === 'device' ? 'bg-white dark:bg-neutral-900 font-semibold shadow-2xs' : 'text-neutral-500'
                  }`}
                >
                  {_t("Device Network Sync")}
                </button>
              </div>
            </div>
          </DialogHeader>

          {biometricTab === 'file' ? (
            <div className="space-y-4 pt-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-neutral-500">
                  {_t("Rule: Earliest punch = Clock In, Latest punch = Clock Out. Auto-detects Late arrival after shift grace period.")}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={downloadSampleBiometricLog}
                  className="h-7 gap-1 text-[11px]"
                >
                  <Download className="h-3 w-3" />
                  {_t("Sample Punch Log (.csv)")}
                </Button>
              </div>

              {!bioFile ? (
                <div
                  onDragEnter={(e) => { e.preventDefault(); setBioDragging(true); }}
                  onDragOver={(e) => { e.preventDefault(); setBioDragging(true); }}
                  onDragLeave={(e) => { e.preventDefault(); setBioDragging(false); }}
                  onDrop={(e) => {
                    e.preventDefault();
                    setBioDragging(false);
                    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                      processBiometricFile(e.dataTransfer.files[0]);
                    }
                  }}
                  onClick={() => document.getElementById('bio-file-input').click()}
                  className={`border-2 border-dashed rounded-lg p-8 text-center cursor-pointer transition-all flex flex-col items-center justify-center gap-2.5 ${
                    bioDragging
                      ? 'border-neutral-900 bg-neutral-100/50 dark:border-white'
                      : 'border-neutral-300 dark:border-neutral-700 hover:border-neutral-400 bg-neutral-50/50 dark:bg-neutral-900/50'
                  }`}
                >
                  <input
                    id="bio-file-input"
                    type="file"
                    accept=".csv, .xlsx, .xls, .dat, .txt"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files && e.target.files[0]) {
                        processBiometricFile(e.target.files[0]);
                      }
                    }}
                  />
                  <div className="w-10 h-10 rounded-full bg-blue-50 dark:bg-blue-950/40 text-blue-600 flex items-center justify-center border border-blue-200 dark:border-blue-800">
                    <Fingerprint className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                      {_t("Upload raw machine punch file (CSV, DAT, TXT, Excel)")}
                    </p>
                    <p className="text-[11px] text-neutral-500 mt-0.5">
                      {_t("Expects columns: Enroll_ID / Badge_No and Timestamp (Date Time)")}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between p-3 bg-neutral-50 dark:bg-neutral-800/50 border border-neutral-200 dark:border-neutral-700 rounded-lg">
                  <div className="flex items-center gap-2.5">
                    <Fingerprint className="h-5 w-5 text-blue-600" />
                    <div>
                      <span className="text-xs font-semibold text-neutral-900 dark:text-white block">{bioFile.name}</span>
                      <span className="text-[11px] text-neutral-500">{(bioFile.size / 1024).toFixed(1)} {_t("KB ·")} {bioProcessedList.length} {_t("staff attendance records computed")}</span>
                    </div>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => { setBioFile(null); setBioProcessedList([]); }}
                    className="h-7 text-xs"
                  >
                    {_t("Change File")}
                  </Button>
                </div>
              )}

              {/* Calculated Attendance Preview */}
              {bioProcessedList.length > 0 && (
                <div className="border border-neutral-200 dark:border-neutral-800 rounded-lg overflow-hidden max-h-56 overflow-y-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-neutral-50 dark:bg-neutral-800/60 sticky top-0 border-b border-neutral-200 dark:border-neutral-800">
                      <tr className="text-neutral-500 text-[11px]">
                        <th className="py-2 px-2.5">{_t("Enroll ID")}</th>
                        <th className="py-2 px-2.5">{_t("Employee")}</th>
                        <th className="py-2 px-2.5">{_t("Clock In")}</th>
                        <th className="py-2 px-2.5">{_t("Clock Out")}</th>
                        <th className="py-2 px-2.5">{_t("Hours")}</th>
                        <th className="py-2 px-2.5">{_t("Computed Status")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                      {bioProcessedList.map((item, i) => (
                        <tr key={i} className={item.isValid ? '' : 'bg-rose-50/40 dark:bg-rose-950/20'}>
                          <td className="py-2 px-2.5 font-mono text-[11px]">{item.enrollId}</td>
                          <td className="py-2 px-2.5 font-medium text-neutral-900 dark:text-white">
                            {item.matchedEmp ? `${item.matchedEmp.first_name} ${item.matchedEmp.last_name}` : <span className="text-rose-600">{_t("Unmatched")}</span>}
                          </td>
                          <td className="py-2 px-2.5 font-mono text-[11px] text-neutral-700 dark:text-neutral-300">
                            {item.clockIn || '—'}
                          </td>
                          <td className="py-2 px-2.5 font-mono text-[11px] text-neutral-700 dark:text-neutral-300">
                            {item.clockOut || '—'}
                          </td>
                          <td className="py-2 px-2.5 font-semibold text-neutral-900 dark:text-white">
                            {item.workingHours ? `${item.workingHours}h` : '—'}
                          </td>
                          <td className="py-2 px-2.5">
                            <Badge variant={item.status === 'Present' ? 'success' : item.status === 'Late' ? 'warning' : 'default'} className="text-[10px] py-0 px-1.5">
                              {item.status}
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : (
            /* Tab 2: Direct Machine Device Sync */
            <div className="space-y-4 pt-2">
              <div className="p-4 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-800/40 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Wifi className="h-4 w-4 text-emerald-600" />
                    <span className="text-xs font-semibold text-neutral-900 dark:text-white">
                      {_t("Active Device:")} {settingsForm.biometric_device_brand} ({settingsForm.biometric_device_ip || 'IP Not Configured'})
                    </span>
                  </div>
                  <Badge variant="outline" className="text-[11px] font-mono">
                    {_t("Port:")} {settingsForm.biometric_device_port}
                  </Badge>
                </div>

                <div className="text-xs text-neutral-500 leading-relaxed">
                  {_t("Connects directly to on-premise or cloud biometric readers over TCP/UDP socket or ADMS push protocol.")}
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleDevicePingTest}
                    disabled={deviceSyncing}
                    className="h-8 text-xs gap-1.5"
                  >
                    {deviceSyncing ? <RefreshCw className="h-3 w-3 animate-spin" /> : <Wifi className="h-3 w-3" />}
                    {_t("Test Device Ping")}
                  </Button>
                </div>

                {devicePingResult && (
                  <div className={`p-3 rounded-lg border text-xs flex items-start gap-2 ${
                    devicePingResult.success ? 'bg-emerald-50 dark:bg-emerald-950/20 border-emerald-200 text-emerald-800 dark:text-emerald-300' : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}>
                    {devicePingResult.success ? <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" /> : <XCircle className="h-4 w-4 shrink-0 mt-0.5" />}
                    <div>
                      <p className="font-semibold">{devicePingResult.message}</p>
                      <p className="text-[11px] opacity-80 mt-0.5">{_t("Machine:")} {devicePingResult.device_brand} {_t("· Latency:")} {devicePingResult.latency_ms}{_t("ms")}</p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          <DialogFooter className="pt-3">
            <Button variant="outline" onClick={() => setShowBiometricModal(false)}>
              {_t("Close")}
            </Button>
            {biometricTab === 'file' && (
              <Button
                onClick={handleConfirmBiometricImport}
                disabled={bioImporting || bioProcessedList.filter(i => i.isValid).length === 0}
                className="gap-1.5 bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-white dark:text-neutral-900"
              >
                {bioImporting ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Fingerprint className="h-3.5 w-3.5" />}
                {_t("Apply")} {bioProcessedList.filter(i => i.isValid).length} {_t("Punch Records")}
              </Button>
            )}
          </DialogFooter>
        </Dialog>
      )}


      {/* ========================================================= */}
      {/* 3. ATTENDANCE & BIOMETRIC SETTINGS DIALOG                 */}
      {/* ========================================================= */}
      {showSettingsModal && (
        <Dialog open={showSettingsModal} onClose={() => setShowSettingsModal(false)} maxWidth="max-w-2xl">
          <DialogHeader>
            <div className="flex items-center justify-between">
              <div>
                <DialogTitle className="flex items-center gap-2">
                  <Sliders className="h-5 w-5 text-neutral-800 dark:text-neutral-200" />
                  {_t("Attendance & Biometric Settings")}
                </DialogTitle>
                <DialogDescription>
                  {_t("Configure company shift timings, late grace thresholds, and biometric machine connectivity.")}
                </DialogDescription>
              </div>
              <div className="inline-flex p-1 bg-neutral-100 dark:bg-neutral-800 rounded-lg mr-6">
                <button
                  type="button"
                  onClick={() => setSettingsTab('shift')}
                  className={`px-2.5 py-1 text-xs rounded-md font-medium transition-all ${
                    settingsTab === 'shift' ? 'bg-white dark:bg-neutral-900 font-semibold shadow-2xs' : 'text-neutral-500'
                  }`}
                >
                  {_t("Shift & Rules")}
                </button>
                <button
                  type="button"
                  onClick={() => setSettingsTab('biometric')}
                  className={`px-2.5 py-1 text-xs rounded-md font-medium transition-all ${
                    settingsTab === 'biometric' ? 'bg-white dark:bg-neutral-900 font-semibold shadow-2xs' : 'text-neutral-500'
                  }`}
                >
                  {_t("Biometric Machine")}
                </button>
                <button
                  type="button"
                  onClick={() => setSettingsTab('webhook')}
                  className={`px-2.5 py-1 text-xs rounded-md font-medium transition-all ${
                    settingsTab === 'webhook' ? 'bg-white dark:bg-neutral-900 font-semibold shadow-2xs' : 'text-neutral-500'
                  }`}
                >
                  {_t("Cloud Webhook")}
                </button>
                <button
                  type="button"
                  onClick={() => setSettingsTab('geofence')}
                  className={`px-2.5 py-1 text-xs rounded-md font-medium transition-all ${
                    settingsTab === 'geofence' ? 'bg-white dark:bg-neutral-900 font-semibold shadow-2xs' : 'text-neutral-500'
                  }`}
                >
                  {_t("Geofence & WFH")}
                </button>
              </div>
            </div>
          </DialogHeader>

          <form onSubmit={handleSaveSettings} className="space-y-4 pt-2">
            {/* TAB 1: SHIFT & TIMEKEEPING RULES */}
            {settingsTab === 'shift' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                      {_t("Standard Shift Start Time *")}
                    </label>
                    <Input
                      type="time"
                      value={settingsForm.shift_start}
                      onChange={e => setSettingsForm({ ...settingsForm, shift_start: e.target.value })}
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                      {_t("Standard Shift End Time *")}
                    </label>
                    <Input
                      type="time"
                      value={settingsForm.shift_end}
                      onChange={e => setSettingsForm({ ...settingsForm, shift_end: e.target.value })}
                      required
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                      {_t("Late Arrival Grace (mins)")}
                    </label>
                    <Input
                      type="number"
                      value={settingsForm.grace_minutes}
                      onChange={e => setSettingsForm({ ...settingsForm, grace_minutes: e.target.value })}
                      placeholder="e.g. 15"
                      min="0"
                      max="120"
                    />
                    <span className="text-[10px] text-neutral-400">{_t("Punches after this are flagged as Late")}</span>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                      {_t("Min Half-Day (Hours)")}
                    </label>
                    <Input
                      type="number"
                      step="0.5"
                      value={settingsForm.half_day_hours}
                      onChange={e => setSettingsForm({ ...settingsForm, half_day_hours: e.target.value })}
                      placeholder="e.g. 4.5"
                    />
                    <span className="text-[10px] text-neutral-400">{_t("Less than this = Half-day")}</span>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                      {_t("Full-Day Target (Hours)")}
                    </label>
                    <Input
                      type="number"
                      step="0.5"
                      value={settingsForm.full_day_hours}
                      onChange={e => setSettingsForm({ ...settingsForm, full_day_hours: e.target.value })}
                      placeholder="e.g. 8.0"
                    />
                    <span className="text-[10px] text-neutral-400">{_t("Standard daily working quota")}</span>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: BIOMETRIC DEVICE HARDWARE CONFIG */}
            {settingsTab === 'biometric' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                      {_t("Device Manufacturer / Model")}
                    </label>
                    <Select
                      value={settingsForm.biometric_device_brand}
                      onChange={e => setSettingsForm({ ...settingsForm, biometric_device_brand: e.target.value })}
                    >
                      <option value="ZKTeco">{_t("ZKTeco (K40, UFace, SilkBio, MB20)")}</option>
                      <option value="eSSL">{_t("eSSL (IN01, K90, SilkBio-101)")}</option>
                      <option value="Realtime">{_t("Realtime Biometrics (T52, RS20)")}</option>
                      <option value="Matrix">{_t("Matrix Cosec")}</option>
                      <option value="Hikvision">{_t("Hikvision Face Recognition Terminal")}</option>
                      <option value="Generic ADMS">{_t("Generic ADMS / IClock Cloud SDK")}</option>
                    </Select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                      {_t("Device IP / Local Hostname")}
                    </label>
                    <Input
                      value={settingsForm.biometric_device_ip}
                      onChange={e => setSettingsForm({ ...settingsForm, biometric_device_ip: e.target.value })}
                      placeholder="e.g. 192.168.1.201"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                      {_t("Communication Port")}
                    </label>
                    <Input
                      type="number"
                      value={settingsForm.biometric_device_port}
                      onChange={e => setSettingsForm({ ...settingsForm, biometric_device_port: e.target.value })}
                      placeholder="4370"
                    />
                    <span className="text-[10px] text-neutral-400">{_t("Default ZKTeco/eSSL port is 4370")}</span>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                      {_t("Device Comm Key / Password")}
                    </label>
                    <Input
                      type="password"
                      value={settingsForm.biometric_device_key}
                      onChange={e => setSettingsForm({ ...settingsForm, biometric_device_key: e.target.value })}
                      placeholder={_t("Optional device password")}
                    />
                  </div>
                </div>

                <div className="p-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-800/40 flex items-center justify-between">
                  <div>
                    <span className="text-xs font-semibold text-neutral-900 dark:text-white block">
                      {_t("Background Auto-Sync")}
                    </span>
                    <span className="text-[11px] text-neutral-500">
                      {_t("Poll device punches periodically throughout the workday")}
                    </span>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settingsForm.auto_sync_enabled === 1}
                      onChange={e => setSettingsForm({ ...settingsForm, auto_sync_enabled: e.target.checked ? 1 : 0 })}
                      className="sr-only peer"
                    />
                    <div className="w-9 h-5 bg-neutral-200 dark:bg-neutral-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-neutral-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-neutral-900 dark:peer-checked:bg-white dark:peer-checked:after:bg-neutral-900"></div>
                  </label>
                </div>
              </div>
            )}

            {/* TAB 3: CLOUD WEBHOOK & PUSH SDK */}
            {settingsTab === 'webhook' && (
              <div className="space-y-4">
                <div className="p-4 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-800/40 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-neutral-900 dark:text-white">
                      {_t("Live Cloud Push URL for Biometric Devices (ADMS)")}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={copyWebhookUrl}
                      className="h-7 gap-1 text-[11px]"
                    >
                      {copiedWebhook ? <CheckCheck className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                      {copiedWebhook ? _t("Copied") : _t("Copy URL")}
                    </Button>
                  </div>

                  <div className="p-2.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded font-mono text-[11px] text-neutral-800 dark:text-neutral-200 break-all select-all">
                    {window.location.origin}/api/hrms/attendance/webhook?tenant_id={tenantId}&secret={settingsForm.webhook_secret}
                  </div>

                  <div className="space-y-1.5 text-xs text-neutral-500 leading-relaxed pt-1">
                    <p className="font-semibold text-neutral-700 dark:text-neutral-300">{_t("Device Setup Quick Guide:")}</p>
                    <ol className="list-decimal pl-4 space-y-1 text-[11px]">
                      <li>{_t("Open machine menu on device:")} <strong>{_t("Menu > Comm. > Cloud Server / Web Server Settings")}</strong>.</li>
                      <li>{_t("Enable")} <strong>{_t("Cloud Server / Web Server Mode")}</strong>.</li>
                      <li>{_t("Set Server Address to your host IP or domain.")}</li>
                      <li>{_t("Set Server Port to")} <strong>80</strong> {_t("(HTTP) or")} <strong>443</strong> {_t("(HTTPS).")}</li>
                      <li>{_t("Punch logs will instantly sync into this tenant account in real-time.")}</li>
                    </ol>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 4: GEOFENCE & WFH POLICY */}
            {settingsTab === 'geofence' && (
              <div className="space-y-4">
                <div className="p-3.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-800/40 flex items-center justify-between gap-3">
                  <div>
                    <span className="text-xs font-semibold text-neutral-900 dark:text-white block">
                      {_t("Enforce Office Geofencing (Punch In & Punch Out)")}
                    </span>
                    <span className="text-[11px] text-neutral-500">
                      {_t("Require employees selecting 'Office' to be within the allowed meter radius of their assigned office.")}
                    </span>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={Number(settingsForm.geofence_enabled) === 1}
                      onChange={e => setSettingsForm({ ...settingsForm, geofence_enabled: e.target.checked ? 1 : 0 })}
                      className="sr-only peer"
                    />
                    <div className="w-9 h-5 bg-neutral-200 dark:bg-neutral-700 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-neutral-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-blue-600"></div>
                  </label>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                    {_t("Allowed Punch Radius (meters)")}
                  </label>
                  <div className="flex items-center gap-2 flex-wrap">
                    <Input
                      type="number"
                      min="10"
                      max="50000"
                      value={settingsForm.geofence_radius_meters}
                      onChange={e => setSettingsForm({ ...settingsForm, geofence_radius_meters: e.target.value })}
                      className="w-32"
                    />
                    {[50, 100, 200, 500].map(preset => (
                      <Button
                        key={preset}
                        type="button"
                        variant={Number(settingsForm.geofence_radius_meters) === preset ? 'default' : 'outline'}
                        size="sm"
                        className="h-8 text-xs"
                        onClick={() => setSettingsForm({ ...settingsForm, geofence_radius_meters: preset })}
                      >
                        {preset}m
                      </Button>
                    ))}
                  </div>
                  <p className="text-[11px] text-neutral-500">
                    {_t("Default is 100 meters. Individual offices can also specify a custom radius override.")}
                  </p>
                </div>

                <div className="p-3.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-800/40 flex items-center justify-between gap-3">
                  <div>
                    <span className="text-xs font-semibold text-neutral-900 dark:text-white block">
                      {_t("Allow Work From Home (WFH) Punch-In")}
                    </span>
                    <span className="text-[11px] text-neutral-500">
                      {_t("Prompt employees to choose Work From Office or Work From Home when clocking in.")}
                    </span>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={Number(settingsForm.allow_wfh) === 1}
                      onChange={e => setSettingsForm({ ...settingsForm, allow_wfh: e.target.checked ? 1 : 0 })}
                      className="sr-only peer"
                    />
                    <div className="w-9 h-5 bg-neutral-200 dark:bg-neutral-700 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-neutral-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-blue-600"></div>
                  </label>
                </div>

                {Number(settingsForm.allow_wfh) === 1 && (
                  <div className="p-3.5 rounded-lg border border-purple-200 dark:border-purple-900/60 bg-purple-50/50 dark:bg-purple-950/20 flex items-center justify-between gap-3">
                    <div>
                      <span className="text-xs font-semibold text-neutral-900 dark:text-white block">
                        {_t("Require Manager Pre-Approval for WFH")}
                      </span>
                      <span className="text-[11px] text-neutral-500">
                        {_t("Block WFH clock-in unless the employee has an Approved WFH request covering today's date.")}
                      </span>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={Number(settingsForm.wfh_requires_approval) === 1}
                        onChange={e => setSettingsForm({ ...settingsForm, wfh_requires_approval: e.target.checked ? 1 : 0 })}
                        className="sr-only peer"
                      />
                      <div className="w-9 h-5 bg-neutral-200 dark:bg-neutral-700 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-neutral-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-purple-600"></div>
                    </label>
                  </div>
                )}

                <div className="flex items-center justify-between p-3 rounded-lg border border-dashed border-neutral-300 dark:border-neutral-700">
                  <span className="text-xs text-neutral-600 dark:text-neutral-300">
                    {_t("Configure office addresses and lat/long coordinates:")}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs gap-1.5"
                    onClick={() => { setShowSettingsModal(false); navigate('/feature/hrms/offices'); }}
                  >
                    <MapPin className="h-3.5 w-3.5 text-blue-600" /> {_t("Manage Offices")}
                  </Button>
                </div>
              </div>
            )}

            <DialogFooter className="pt-3">
              <Button type="button" variant="outline" onClick={() => setShowSettingsModal(false)}>
                {_t("Cancel")}
              </Button>
              <Button
                type="submit"
                disabled={settingsSaving}
                className="gap-1.5 bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-white dark:text-neutral-900"
              >
                {settingsSaving ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                {_t("Save Settings")}
              </Button>
            </DialogFooter>
          </form>
        </Dialog>
      )}

      {/* 5. ADD / EDIT BIOMETRIC TERMINAL DIALOG */}
      {showAddDeviceModal && (
        <Dialog open={showAddDeviceModal} onClose={() => setShowAddDeviceModal(false)} maxWidth="max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Server className="h-5 w-5 text-blue-600" />
              {editingDevice ? _t("Update Terminal Configuration") : _t("Register New Biometric Terminal")}
            </DialogTitle>
            <DialogDescription>
              {_t("Configure hardware network parameters, ADMS cloud push integration, and gate locations.")}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveDevice} className="space-y-4 pt-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                  {_t("Terminal Name *")}
                </label>
                <Input
                  placeholder={_t("e.g. Main Lobby Gate 1")}
                  value={deviceForm.device_name}
                  onChange={e => setDeviceForm({ ...deviceForm, device_name: e.target.value })}
                  required
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                  {_t("Hardware Serial Number (SN) *")}
                </label>
                <Input
                  placeholder={_t("e.g. ZK-BIO-9827341")}
                  value={deviceForm.serial_number}
                  onChange={e => setDeviceForm({ ...deviceForm, serial_number: e.target.value })}
                  required
                  className="font-mono"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                  {_t("Brand *")}
                </label>
                <Select
                  value={deviceForm.brand}
                  onChange={e => setDeviceForm({ ...deviceForm, brand: e.target.value })}
                >
                  <option value="ZKTeco">{_t("ZKTeco")}</option>
                  <option value="eSSL">{_t("eSSL")}</option>
                  <option value="Realtime">{_t("Realtime")}</option>
                  <option value="Hikvision">{_t("Hikvision")}</option>
                  <option value="Matrix">{_t("Matrix Cosec")}</option>
                  <option value="Generic">{_t("Generic ADMS / IClock")}</option>
                </Select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                  {_t("Model Name")}
                </label>
                <Input
                  placeholder={_t("e.g. SilkBio-101TC / IN01-A")}
                  value={deviceForm.model_name}
                  onChange={e => setDeviceForm({ ...deviceForm, model_name: e.target.value })}
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                  {_t("Communication Protocol *")}
                </label>
                <Select
                  value={deviceForm.connection_type}
                  onChange={e => setDeviceForm({ ...deviceForm, connection_type: e.target.value })}
                >
                  <option value="ADMS_Cloud_Push">{_t("ADMS Cloud Push (ZKTeco / eSSL)")}</option>
                  <option value="REST_Webhook">{_t("REST API Webhook (Realtime / Matrix)")}</option>
                  <option value="Direct_TCP">{_t("Direct TCP / Socket (Port 4370)")}</option>
                  <option value="USB_Import">{_t("USB Mass Storage / Batch Import")}</option>
                </Select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                  {_t("Location / Gate")}
                </label>
                <Input
                  placeholder={_t("e.g. HQ 2nd Floor Entrance")}
                  value={deviceForm.location}
                  onChange={e => setDeviceForm({ ...deviceForm, location: e.target.value })}
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                  {_t("Terminal IP Address")}
                </label>
                <Input
                  placeholder="e.g. 192.168.1.201"
                  value={deviceForm.device_ip}
                  onChange={e => setDeviceForm({ ...deviceForm, device_ip: e.target.value })}
                  className="font-mono"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                  {_t("Hardware Port")}
                </label>
                <Input
                  type="number"
                  placeholder="4370"
                  value={deviceForm.device_port}
                  onChange={e => setDeviceForm({ ...deviceForm, device_port: parseInt(e.target.value) || 4370 })}
                  className="font-mono"
                />
              </div>

              <div className="sm:col-span-2 space-y-1">
                <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                  {_t("Internal Remarks / Notes")}
                </label>
                <Input
                  placeholder={_t("e.g. Installed March 2026, PoE powered")}
                  value={deviceForm.notes}
                  onChange={e => setDeviceForm({ ...deviceForm, notes: e.target.value })}
                />
              </div>
            </div>

            <DialogFooter className="pt-3">
              <Button type="button" variant="outline" onClick={() => setShowAddDeviceModal(false)}>
                {_t("Cancel")}
              </Button>
              <Button
                type="submit"
                className="gap-1.5 bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-white dark:text-neutral-900"
              >
                <Save className="h-3.5 w-3.5" />
                {editingDevice ? _t("Save Changes") : _t("Register Machine")}
              </Button>
            </DialogFooter>
          </form>
        </Dialog>
      )}

      {/* 6. SIMULATE HARDWARE MACHINE PUNCH DIALOG */}
      {showSimulateModal && (
        <Dialog open={showSimulateModal} onClose={() => setShowSimulateModal(false)} maxWidth="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Zap className="h-5 w-5 text-purple-600" />
              {_t("Simulate Live Machine Punch")}
            </DialogTitle>
            <DialogDescription>
              {_t("Inject a simulated test biometric event to verify real-time employee matching and shift logic.")}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSimulatePunch} className="space-y-4 pt-2">
            <div className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                  {_t("Select Employee (Biometric Badge) *")}
                </label>
                <Select
                  value={simulateForm.biometric_id}
                  onChange={e => setSimulateForm({ ...simulateForm, biometric_id: e.target.value })}
                  required
                >
                  <option value="">{_t("Select Employee")}</option>
                  {employees.map(emp => (
                    <option key={emp.id} value={emp.biometric_id || emp.emp_code}>
                      {emp.first_name} {emp.last_name} ({emp.biometric_id || emp.emp_code})
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                  {_t("Source Terminal")}
                </label>
                <Select
                  value={simulateForm.device_id}
                  onChange={e => setSimulateForm({ ...simulateForm, device_id: e.target.value })}
                >
                  <option value="">{_t("Direct Webhook / Any Terminal")}</option>
                  {bioDevices.map(dev => (
                    <option key={dev.id} value={dev.id}>
                      {dev.device_name} ({dev.serial_number})
                    </option>
                  ))}
                </Select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                    {_t("Punch Direction")}
                  </label>
                  <Select
                    value={simulateForm.punch_state}
                    onChange={e => setSimulateForm({ ...simulateForm, punch_state: e.target.value })}
                  >
                    <option value="Check-In">{_t("Check In")}</option>
                    <option value="Check-Out">{_t("Check Out")}</option>
                    <option value="Auto">{_t("Auto Detect")}</option>
                  </Select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                    {_t("Auth Mode")}
                  </label>
                  <Select
                    value={simulateForm.verify_type}
                    onChange={e => setSimulateForm({ ...simulateForm, verify_type: e.target.value })}
                  >
                    <option value="Fingerprint">{_t("Fingerprint")}</option>
                    <option value="Face">{_t("Facial Scan")}</option>
                    <option value="RFID">{_t("RFID Card")}</option>
                    <option value="PIN">{_t("PIN / Password")}</option>
                  </Select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                  {_t("Simulated Punch Date & Time")}
                </label>
                <Input
                  type="datetime-local"
                  step="1"
                  value={simulateForm.punch_time ? String(simulateForm.punch_time).trim().replace(' ', 'T').slice(0, 19) : ''}
                  onChange={e => setSimulateForm({ ...simulateForm, punch_time: e.target.value.replace('T', ' ') })}
                  className="font-mono text-xs"
                />
              </div>
            </div>

            <DialogFooter className="pt-3">
              <Button type="button" variant="outline" onClick={() => setShowSimulateModal(false)}>
                {_t("Cancel")}
              </Button>
              <Button
                type="submit"
                className="gap-1.5 bg-purple-600 hover:bg-purple-700 text-white font-medium"
              >
                <Zap className="h-3.5 w-3.5" />
                {_t("Trigger Punch")}
              </Button>
            </DialogFooter>
          </form>
        </Dialog>
      )}

      {/* SELF PUNCH (OFFICE / WFH + GEOFENCE) DIALOG */}
      {punchModalOpen && (
        <Dialog open={punchModalOpen} onClose={() => setPunchModalOpen(false)} maxWidth="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-blue-600" />
              {punchKind === 'in' ? _t("Clock In") : _t("Clock Out")}
            </DialogTitle>
            <DialogDescription>
              {punchKind === 'in'
                ? _t("Select whether you are working from Office or Work From Home (WFH).")
                : _t("Confirm your location and complete clock-out for today.")}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 pt-2">
            {punchKind === 'in' ? (
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setPunchWorkMode('office')}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    punchWorkMode === 'office'
                      ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40 ring-1 ring-blue-600'
                      : 'border-neutral-200 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-800/40'
                  }`}
                >
                  <Building2 className={`h-5 w-5 mb-1.5 ${punchWorkMode === 'office' ? 'text-blue-600' : 'text-neutral-500'}`} />
                  <div className="text-xs font-bold text-neutral-900 dark:text-neutral-100">{_t("From Office")}</div>
                  <div className="text-[11px] text-neutral-500 truncate mt-0.5">
                    {myOffice ? myOffice.name : _t("No office assigned")}
                  </div>
                </button>

                <button
                  type="button"
                  disabled={Number(settingsForm.allow_wfh) !== 1}
                  onClick={() => setPunchWorkMode('wfh')}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    Number(settingsForm.allow_wfh) !== 1
                      ? 'opacity-50 cursor-not-allowed border-neutral-200 dark:border-neutral-800'
                      : punchWorkMode === 'wfh'
                        ? 'border-purple-600 bg-purple-50/70 dark:bg-purple-950/40 ring-1 ring-purple-600'
                        : 'border-neutral-200 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-800/40'
                  }`}
                >
                  <Home className={`h-5 w-5 mb-1.5 ${punchWorkMode === 'wfh' ? 'text-purple-600' : 'text-neutral-500'}`} />
                  <div className="text-xs font-bold text-neutral-900 dark:text-neutral-100">{_t("Work From Home")}</div>
                  <div className="text-[11px] text-neutral-500 mt-0.5">
                    {Number(settingsForm.allow_wfh) !== 1
                      ? _t("Disabled by HR")
                      : Number(settingsForm.wfh_requires_approval) === 1
                        ? (myWfhApprovedToday ? _t("Approved for today") : _t("Requires pre-approval"))
                        : _t("Remote check-in")}
                  </div>
                </button>
              </div>
            ) : (
              <div className="p-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/40 flex items-center justify-between text-xs">
                <span className="text-neutral-500">{_t("Today's Work Mode:")}</span>
                <Badge variant="outline" className="font-semibold">
                  {punchWorkMode === 'wfh' ? _t("Work From Home (WFH)") : (myOffice?.name || _t("From Office"))}
                </Badge>
              </div>
            )}

            {/* Live GPS Verification Box */}
            {(() => {
              const allowedRadius = Number(myOffice?.radius_meters || settingsForm.geofence_radius_meters || 100);
              const hasOfficeCoords = myOffice?.latitude != null && myOffice?.longitude != null &&
                (Math.abs(Number(myOffice.latitude)) > 0.0001 || Math.abs(Number(myOffice.longitude)) > 0.0001);
              const distM =
                punchCoords && hasOfficeCoords
                  ? haversineMetersWeb(punchCoords.lat, punchCoords.lng, Number(myOffice.latitude), Number(myOffice.longitude))
                  : null;
              const geofenceActive = punchWorkMode === 'office' && (Number(settingsForm.geofence_enabled) === 1 || hasOfficeCoords);
              const withinRange = distM !== null && distM <= allowedRadius;

              return (
                <div className="p-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/50 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold flex items-center gap-1.5 text-neutral-800 dark:text-neutral-200">
                      <MapPin className="h-3.5 w-3.5 text-blue-600" />
                      {_t("GPS Location")}
                    </span>
                    <Button type="button" variant="ghost" size="sm" onClick={fetchBrowserGps} disabled={punchLocating} className="h-6 px-2 text-[11px] gap-1">
                      <Navigation className="h-3 w-3" /> {punchLocating ? _t("Locating...") : _t("Refresh")}
                    </Button>
                  </div>

                  {punchLocError ? (
                    <p className="text-[11px] text-rose-600">{punchLocError}</p>
                  ) : punchCoords ? (
                    <div className="space-y-1 text-[11px] text-neutral-600 dark:text-neutral-400">
                      <div className="font-mono">
                        {punchCoords.lat.toFixed(6)}, {punchCoords.lng.toFixed(6)} (±{punchCoords.accuracy}m)
                      </div>
                      {punchWorkMode === 'office' && myOffice && distM !== null && (
                        <div className={`font-semibold ${withinRange ? 'text-emerald-600' : geofenceActive ? 'text-rose-600' : 'text-neutral-600'}`}>
                          {distM}m {_t("from")} {myOffice.name} ({_t("limit")}: {allowedRadius}m) — {withinRange ? _t("Within range") : _t("Outside range")}
                        </div>
                      )}
                      {punchWorkMode === 'office' && geofenceActive && !myOffice && (
                        <div className="font-semibold text-rose-600">
                          {_t("No office assigned to your employee profile. Contact HR or select WFH.")}
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="text-[11px] text-neutral-500">{_t("Detecting current GPS coordinates...")}</p>
                  )}
                </div>
              );
            })()}

            {punchKind === 'in' && punchWorkMode === 'wfh' && Number(settingsForm.wfh_requires_approval) === 1 && (
              <div className={`p-3 rounded-lg border text-xs flex items-center justify-between gap-2 ${
                myWfhApprovedToday
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/30 dark:border-emerald-800 dark:text-emerald-300'
                  : 'bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-950/30 dark:border-amber-800 dark:text-amber-300'
              }`}>
                <span>
                  {myWfhApprovedToday
                    ? _t("Approved WFH pass is active for today.")
                    : _t("Manager pre-approval is required before punching in as WFH.")}
                </span>
                {!myWfhApprovedToday && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setPunchModalOpen(false);
                      handleViewChange('requests');
                      setPrefillRequest({ key: Date.now(), request_type: 'WFH' });
                    }}
                    className="h-7 text-[11px] shrink-0 border-amber-400"
                  >
                    {_t("Request WFH")}
                  </Button>
                )}
              </div>
            )}
          </div>

          <DialogFooter className="pt-3">
            <Button type="button" variant="outline" onClick={() => setPunchModalOpen(false)}>
              {_t("Cancel")}
            </Button>
            <Button
              type="button"
              disabled={punchSubmitting || punchLocating}
              onClick={handleConfirmSelfPunch}
              className="gap-1.5 bg-blue-600 hover:bg-blue-700 text-white"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {punchSubmitting ? _t("Submitting...") : punchKind === 'in' ? _t("Confirm Clock In") : _t("Confirm Clock Out")}
            </Button>
          </DialogFooter>
        </Dialog>
      )}

    </div>
  );
};

export default Attendance;