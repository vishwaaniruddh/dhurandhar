import React, { useState, useEffect, useRef, useTransition } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  Bell, 
  CheckCheck, 
  Trash2, 
  UserPlus, 
  GitPullRequest, 
  CreditCard, 
  Layers, 
  AlertTriangle, 
  Check, 
  RefreshCw,
  ExternalLink,
  Volume2,
  VolumeX,
  X,
  Search,
  CheckCircle2,
  XCircle,
  Megaphone,
  Radio,
  SlidersHorizontal,
  Send,
  Sparkles,
  ArrowRight,
  Clock
} from 'lucide-react';
import { apiBaseUrl, basePath, crmFetch } from '../../utils/env.js';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../i18n/I18nContext';

// Synthesize pleasant, crisp two-tone audio chime using Web Audio API (zero external assets needed)
function playNotificationChime() {
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    const ctx = new AudioContext();

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    // Two-tone pleasant harmony: 587.33Hz (D5) -> 880Hz (A5)
    osc.frequency.setValueAtTime(587.33, now);
    osc.frequency.exponentialRampToValueAtTime(880.00, now + 0.08);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.40);
  } catch (err) {
    // Audio context may be restricted by autoplay policy before first user gesture
  }
}

// Format relative timestamps
function timeAgo(dateString) {
  if (!dateString) return '';
  try {
    const now = new Date();
    const normalized = dateString.includes('T') ? dateString : dateString.replace(' ', 'T');
    const date = new Date(normalized);
    const diffInSeconds = Math.floor((now - date) / 1000);
    if (diffInSeconds < 45) return 'Just now';
    const diffInMinutes = Math.floor(diffInSeconds / 60);
    if (diffInMinutes < 60) return `${diffInMinutes}m ago`;
    const diffInHours = Math.floor(diffInMinutes / 60);
    if (diffInHours < 24) return `${diffInHours}h ago`;
    const diffInDays = Math.floor(diffInHours / 24);
    if (diffInDays < 7) return `${diffInDays}d ago`;
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  } catch {
    return dateString;
  }
}

const HRMS_NOTIF_TYPES = ['attendance_punch', 'attendance_missed', 'work_update_due', 'work_update_submitted'];
const CRM_NOTIF_TYPES = ['lead_assigned', 'stage_change', 'delegation_request', 'web_lead', 'approval_required', 'approval_decision', 'overdue_task', 'task_reminder', 'task_assigned'];
const DEFAULT_CATEGORY_COUNTS = {
  all: 0,
  unread: 0,
  hrms: 0,
  hrms_validate_punch: 0,
  hrms_not_punched: 0,
  hrms_work_updates: 0,
  crm: 0,
  approvals: 0,
  leads: 0,
  payments: 0,
  tasks: 0,
  system: 0
};

function getNotificationApp(notif) {
  const t = String(notif?.type || '');
  const lnk = String(notif?.link || '');
  if (HRMS_NOTIF_TYPES.includes(t) || lnk.startsWith('/feature/hrms/')) {
    return { key: 'hrms', label: 'HRMS', pillClass: 'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300' };
  }
  if (t === 'payment_received') {
    return { key: 'payments', label: 'Payments', pillClass: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300' };
  }
  if (CRM_NOTIF_TYPES.includes(t) || lnk.startsWith('/feature/leads/') || lnk.startsWith('/leads') || lnk.startsWith('/approvals') || lnk.startsWith('/tasks')) {
    return { key: 'crm', label: 'CRM', pillClass: 'bg-violet-100 text-violet-800 dark:bg-violet-950/70 dark:text-violet-300' };
  }
  return { key: 'system', label: 'System', pillClass: 'bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300' };
}

function matchesNotificationCategory(notif, category) {
  const t = String(notif?.type || '');
  const appKey = getNotificationApp(notif).key;
  switch (category) {
    case 'all': return true;
    case 'unread': return !notif?.is_read;
    case 'hrms': return appKey === 'hrms';
    case 'hrms_validate_punch': return t === 'attendance_punch';
    case 'hrms_not_punched': return t === 'attendance_missed';
    case 'hrms_work_updates': return t === 'work_update_due' || t === 'work_update_submitted';
    case 'crm': return appKey === 'crm';
    case 'approvals': return ['approval_required', 'approval_decision'].includes(t);
    case 'leads': return ['lead_assigned', 'stage_change', 'delegation_request', 'web_lead'].includes(t);
    case 'tasks': return ['overdue_task', 'task_reminder', 'task_assigned'].includes(t);
    case 'payments': return t === 'payment_received';
    case 'system': return appKey === 'system';
    default: return true;
  }
}

// Color and icon mapping per notification event type
function getNotificationConfig(type) {
  switch (type) {
    case 'approval_required':
      return {
        icon: AlertTriangle,
        bgColor: 'bg-amber-500/10 text-amber-600 border-amber-200 dark:border-amber-800',
        badge: 'Approval Needed',
        pillColor: 'bg-amber-100 text-amber-800'
      };
    case 'approval_decision':
      return {
        icon: CheckCircle2,
        bgColor: 'bg-indigo-500/10 text-indigo-600 border-indigo-200',
        badge: 'Governance',
        pillColor: 'bg-indigo-100 text-indigo-800'
      };
    case 'lead_assigned':
      return {
        icon: UserPlus,
        bgColor: 'bg-blue-500/10 text-blue-600 border-blue-200',
        badge: 'Assignment',
        pillColor: 'bg-blue-100 text-blue-800'
      };
    case 'web_lead':
      return {
        icon: Sparkles,
        bgColor: 'bg-cyan-500/10 text-cyan-600 border-cyan-200',
        badge: 'Web Inbound',
        pillColor: 'bg-cyan-100 text-cyan-800'
      };
    case 'delegation_request':
      return {
        icon: GitPullRequest,
        bgColor: 'bg-purple-500/10 text-purple-600 border-purple-200',
        badge: 'Delegation',
        pillColor: 'bg-purple-100 text-purple-800'
      };
    case 'payment_received':
      return {
        icon: CreditCard,
        bgColor: 'bg-emerald-500/10 text-emerald-600 border-emerald-200',
        badge: 'Payment',
        pillColor: 'bg-emerald-100 text-emerald-800'
      };
    case 'stage_change':
      return {
        icon: Layers,
        bgColor: 'bg-violet-500/10 text-violet-600 border-violet-200',
        badge: 'Pipeline',
        pillColor: 'bg-violet-100 text-violet-800'
      };
    case 'overdue_task':
      return {
        icon: AlertTriangle,
        bgColor: 'bg-rose-500/10 text-rose-600 border-rose-200',
        badge: 'Overdue Task',
        pillColor: 'bg-rose-100 text-rose-800'
      };
    case 'task_reminder':
      return {
        icon: CheckCircle2,
        bgColor: 'bg-orange-500/10 text-orange-600 border-orange-200',
        badge: 'Task Due',
        pillColor: 'bg-orange-100 text-orange-800'
      };
    case 'work_update_due':
      return {
        icon: AlertTriangle,
        bgColor: 'bg-rose-500/10 text-rose-600 border-rose-200',
        badge: 'Work Update',
        pillColor: 'bg-rose-100 text-rose-800'
      };
    case 'work_update_submitted':
      return {
        icon: CheckCircle2,
        bgColor: 'bg-emerald-500/10 text-emerald-600 border-emerald-200',
        badge: 'Work Update',
        pillColor: 'bg-emerald-100 text-emerald-800'
      };
    case 'attendance_punch':
      return {
        icon: Clock,
        bgColor: 'bg-blue-500/10 text-blue-600 border-blue-200',
        badge: 'Validate Punch',
        pillColor: 'bg-blue-100 text-blue-800'
      };
    case 'attendance_missed':
      return {
        icon: AlertTriangle,
        bgColor: 'bg-amber-500/10 text-amber-600 border-amber-200',
        badge: 'Not Punched',
        pillColor: 'bg-amber-100 text-amber-800'
      };
    case 'task_assigned':
      return {
        icon: CheckCircle2,
        bgColor: 'bg-sky-500/10 text-sky-600 border-sky-200',
        badge: 'Task',
        pillColor: 'bg-sky-100 text-sky-800'
      };
    default:
      return {
        icon: Bell,
        bgColor: 'bg-neutral-500/10 text-neutral-600 border-neutral-200',
        badge: 'System',
        pillColor: 'bg-neutral-100 text-neutral-800'
      };
  }
}

export default function NotificationBell() {
  const { t: _t } = useI18n();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState('all'); // 'all' | 'unread' | 'hrms' | 'crm' | 'payments' | 'system'
  const [hrmsSubTab, setHrmsSubTab] = useState('hrms'); // 'hrms' | 'hrms_validate_punch' | 'hrms_not_punched' | 'hrms_work_updates'
  const [crmSubTab, setCrmSubTab] = useState('crm'); // 'crm' | 'leads' | 'approvals' | 'tasks'
  const [searchQuery, setSearchQuery] = useState('');
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [categoryCounts, setCategoryCounts] = useState(DEFAULT_CATEGORY_COUNTS);
  const [loading, setLoading] = useState(false);

  const effectiveCategory = activeTab === 'hrms' ? hrmsSubTab : activeTab === 'crm' ? crmSubTab : activeTab;
  const effectiveCategoryRef = useRef(effectiveCategory);
  effectiveCategoryRef.current = effectiveCategory;
  const [soundEnabled, setSoundEnabled] = useState(() => {
    return localStorage.getItem('crm_notification_sound') !== 'false';
  });
  const [desktopEnabled, setDesktopEnabled] = useState(() => {
    return window.Notification && window.Notification.permission === 'granted';
  });

  // Floating live Toast state
  const [liveToast, setLiveToast] = useState(null);
  const knownNotificationIds = useRef(new Set());
  const isFirstLoad = useRef(true);
  const dropdownRef = useRef(null);

  // Broadcast modal for admins
  const [showBroadcastModal, setShowBroadcastModal] = useState(false);
  const [broadcastData, setBroadcastData] = useState({ title: '', message: '', link: '' });
  const [broadcasting, setBroadcasting] = useState(false);

  // Request browser desktop notification permission
  const requestDesktopPermission = async () => {
    if (!('Notification' in window)) return;
    try {
      const permission = await Notification.requestPermission();
      setDesktopEnabled(permission === 'granted');
      if (permission === 'granted') {
        playNotificationChime();
        new Notification('Dhurandhar ERP Alerts Active', {
          body: 'Lead, Sales, Approval & Chat alerts will pop up here.',
        });
      }
    } catch (e) {
      console.error('Desktop notification permission error:', e);
    }
  };

  const resolveNotificationLink = (notif) => {
    let raw = String(notif?.link || '').trim();
    if (!raw) return null;

    if (raw === '/leads' || raw.startsWith('/leads?')) {
      raw = raw.replace(/^\/leads/, '/feature/leads/leads');
    } else if (raw === '/approvals' || raw.startsWith('/approvals?')) {
      raw = raw.replace(/^\/approvals/, '/feature/leads/approvals');
    } else if (raw === '/tasks' || raw.startsWith('/tasks?')) {
      raw = raw.replace(/^\/tasks/, '/feature/leads/tasks');
    }

    if ((notif.type === 'attendance_punch' || notif.type === 'attendance_missed') && notif.entity_id && !raw.includes('employee_id=')) {
      const sep = raw.includes('?') ? '&' : '?';
      const dateStr = notif.created_at ? String(notif.created_at).slice(0, 10) : '';
      const datePart = /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? `&date=${dateStr}` : '';
      const highlight = notif.type === 'attendance_missed' ? 'missed' : 'validate';
      raw = `${raw}${sep}employee_id=${encodeURIComponent(notif.entity_id)}${datePart}&highlight=${highlight}`;
    }

    return raw;
  };

  const navigateToNotification = async (notif) => {
    const targetLink = resolveNotificationLink(notif);
    if (!targetLink) return;

    if (user?.role === 'Superadmin' && targetLink.startsWith('/feature/') && notif?.tenant_id) {
      try {
        const currentToken = localStorage.getItem('crm_token');
        const res = await crmFetch(`${apiBaseUrl}/tenants`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'impersonate',
            tenant_id: Number(notif.tenant_id),
          }),
        });
        const data = await res.json();
        if (data?.success && data?.token) {
          if (currentToken && !localStorage.getItem('crm_superadmin_token')) {
            localStorage.setItem('crm_superadmin_token', currentToken);
          }
          localStorage.setItem('crm_token', data.token);
          if (targetLink.startsWith('/feature/hrms')) localStorage.setItem('crm_active_app', 'hrms');
          else if (targetLink.startsWith('/feature/leads')) localStorage.setItem('crm_active_app', 'crm');
          else if (targetLink.startsWith('/feature/inventory')) localStorage.setItem('crm_active_app', 'inventory');
          else if (targetLink.startsWith('/feature/accounting')) localStorage.setItem('crm_active_app', 'accounting');
          window.location.href = `${basePath}${targetLink}`;
          return;
        }
      } catch (err) {
        console.warn('Auto-impersonate for notification failed:', err);
      }
    }

    navigate(targetLink);
  };

  const showDesktopNotification = (notif) => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;
    try {
      const n = new Notification(notif.title || 'Dhurandhar ERP', {
        body: notif.message || '',
        tag: `erp-${notif.id || Date.now()}`,
      });
      n.onclick = () => {
        window.focus();
        void navigateToNotification(notif);
        n.close();
      };
    } catch (e) {}
  };

  const toggleSound = () => {
    const nextState = !soundEnabled;
    setSoundEnabled(nextState);
    localStorage.setItem('crm_notification_sound', String(nextState));
    if (nextState) playNotificationChime();
  };

  // Fetch notifications from backend
  const fetchNotifications = async (silent = false, categoryOverride = null) => {
    if (!silent) setLoading(true);
    try {
      const cat = categoryOverride || effectiveCategoryRef.current || 'all';
      const res = await crmFetch(`${apiBaseUrl}/notifications?limit=60&category=${encodeURIComponent(cat)}`);
      const data = await res.json();
      if (data && data.success) {
        const list = Array.isArray(data.data) ? data.data : [];
        setNotifications(list);
        setUnreadCount(typeof data.unread_count === 'number' ? data.unread_count : 0);
        if (data.category_counts) {
          setCategoryCounts({ ...DEFAULT_CATEGORY_COUNTS, ...data.category_counts });
        }

        // Check for new incoming unread notifications to trigger Toast + Chime + Desktop alert
        if (!isFirstLoad.current && list.length > 0) {
          const fresh = list.filter(n => !n.is_read && !knownNotificationIds.current.has(n.id));
          if (fresh.length > 0) {
            const latest = fresh[0];
            // Play sound if enabled
            if (soundEnabled) playNotificationChime();

            // Show floating toast
            setLiveToast(latest);

            // Desktop push
            showDesktopNotification(latest);
          }
        }

        // Update known IDs
        list.forEach(n => knownNotificationIds.current.add(n.id));
        isFirstLoad.current = false;
      }
    } catch (err) {
      console.error('Failed to load notifications:', err);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  // Poll notifications every 15 seconds + listen for instant Socket.IO alerts
  useEffect(() => {
    fetchNotifications(true);
    const timer = setInterval(() => {
      fetchNotifications(true);
    }, 15000);

    const handleSocketNotif = (e) => {
      const item = e?.detail;
      if (!item) return;
      const nid = Number(item.id || Date.now());
      if (item.id && knownNotificationIds.current.has(nid)) return;
      if (item.id) knownNotificationIds.current.add(nid);

      setNotifications(prev => [item, ...prev.slice(0, 59)]);
      setUnreadCount(c => c + 1);
      setCategoryCounts(c => {
        const next = { ...c, all: (c.all || 0) + 1, unread: (c.unread || 0) + 1 };
        const appKey = getNotificationApp(item).key;
        if (appKey === 'hrms') next.hrms = (next.hrms || 0) + 1;
        if (appKey === 'crm') next.crm = (next.crm || 0) + 1;
        if (appKey === 'payments') next.payments = (next.payments || 0) + 1;
        if (appKey === 'system') next.system = (next.system || 0) + 1;
        if (item.type === 'attendance_punch') next.hrms_validate_punch = (next.hrms_validate_punch || 0) + 1;
        if (item.type === 'attendance_missed') next.hrms_not_punched = (next.hrms_not_punched || 0) + 1;
        if (['work_update_due', 'work_update_submitted'].includes(item.type)) next.hrms_work_updates = (next.hrms_work_updates || 0) + 1;
        if (['approval_required', 'approval_decision'].includes(item.type)) next.approvals = (next.approvals || 0) + 1;
        if (['lead_assigned', 'stage_change', 'delegation_request', 'web_lead'].includes(item.type)) next.leads = (next.leads || 0) + 1;
        if (['overdue_task', 'task_reminder', 'task_assigned'].includes(item.type)) next.tasks = (next.tasks || 0) + 1;
        return next;
      });
      if (soundEnabled) playNotificationChime();
      setLiveToast(item);
      showDesktopNotification(item);
    };

    const handlePermChanged = () => {
      setDesktopEnabled(typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted');
    };

    window.addEventListener('crm:notification', handleSocketNotif);
    window.addEventListener('crm:notification-permission-changed', handlePermChanged);
    return () => {
      clearInterval(timer);
      window.removeEventListener('crm:notification', handleSocketNotif);
      window.removeEventListener('crm:notification-permission-changed', handlePermChanged);
    };
  }, [soundEnabled, desktopEnabled]);

  useEffect(() => {
    if (isOpen) {
      fetchNotifications(false, effectiveCategory);
    }
  }, [effectiveCategory, isOpen]);

  // Auto-dismiss live toast after 6 seconds
  useEffect(() => {
    if (!liveToast) return;
    const timer = setTimeout(() => {
      setLiveToast(null);
    }, 6000);
    return () => clearTimeout(timer);
  }, [liveToast]);

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  const handleMarkAsRead = async (id, e) => {
    if (e) e.stopPropagation();
    try {
      await crmFetch(`${apiBaseUrl}/notifications?action=mark_read`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id })
      });
      setNotifications(prev => prev.map(n => n.id === id ? { ...n, is_read: true } : n));
      setUnreadCount(prev => Math.max(0, prev - 1));
      setCategoryCounts(prev => ({ ...prev, unread: Math.max(0, prev.unread - 1) }));
    } catch (err) {
      console.error('Failed to mark notification as read:', err);
    }
  };

  const handleMarkAllAsRead = async () => {
    try {
      await crmFetch(`${apiBaseUrl}/notifications?action=mark_all_read`, {
        method: 'POST'
      });
      setNotifications(prev => prev.map(n => ({ ...n, is_read: true })));
      setUnreadCount(0);
      setCategoryCounts(prev => ({ ...prev, unread: 0 }));
    } catch (err) {
      console.error('Failed to mark all as read:', err);
    }
  };

  const handleDeleteNotification = async (id, e) => {
    if (e) e.stopPropagation();
    try {
      await crmFetch(`${apiBaseUrl}/notifications?action=delete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id })
      });
      setNotifications(prev => {
        const target = prev.find(n => n.id === id);
        if (target && !target.is_read) {
          setUnreadCount(c => Math.max(0, c - 1));
          setCategoryCounts(c => ({ ...c, unread: Math.max(0, c.unread - 1) }));
        }
        return prev.filter(n => n.id !== id);
      });
    } catch (err) {
      console.error('Failed to delete notification:', err);
    }
  };

  const handleClearAll = async () => {
    if (!window.confirm('Clear all notifications from your queue?')) return;
    try {
      await crmFetch(`${apiBaseUrl}/notifications?action=clear_all`, {
        method: 'POST'
      });
      setNotifications([]);
      setUnreadCount(0);
      setCategoryCounts(DEFAULT_CATEGORY_COUNTS);
    } catch (err) {
      console.error('Failed to clear notifications:', err);
    }
  };

  // Inline Quick Approval for Managers & Admins directly from the notification card!
  const handleQuickApprovalAction = async (notif, action, e) => {
    if (e) e.stopPropagation();
    try {
      const res = await crmFetch(`${apiBaseUrl}/notifications?action=quick_${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          notification_id: notif.id,
          request_id: notif.entity_id
        })
      });
      const data = await res.json();
      if (data && data.success) {
        // Update notification row
        setNotifications(prev => prev.map(n => {
          if (n.id === notif.id) {
            return {
              ...n,
              is_read: true,
              title: `[${action === 'approve' ? 'Approved' : 'Rejected'}] ${n.title}`
            };
          }
          return n;
        }));
        setUnreadCount(prev => Math.max(0, prev - 1));
        if (soundEnabled) playNotificationChime();
      } else {
        alert(data.error || 'Approval action failed');
      }
    } catch (err) {
      console.error('Quick approval failed:', err);
      alert('Error communicating with approval server.');
    }
  };

  // Inline Quick Attendance Validation directly from Clock-In / Missed Punch notifications
  const handleQuickAttendanceValidate = async (notif, status, e) => {
    if (e) e.stopPropagation();
    try {
      const dateStr = notif.created_at ? String(notif.created_at).slice(0, 10) : '';
      const res = await crmFetch(`${apiBaseUrl}/notifications?action=validate_attendance`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          notification_id: notif.id,
          employee_id: notif.entity_id,
          date: /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : '',
          status,
        })
      });
      const data = await res.json();
      if (data && data.success) {
        setNotifications(prev => prev.map(n => {
          if (n.id === notif.id) {
            return {
              ...n,
              is_read: true,
              title: `[Validated: ${status}] ${n.title}`
            };
          }
          return n;
        }));
        setUnreadCount(prev => Math.max(0, prev - 1));
        setCategoryCounts(prev => ({ ...prev, unread: Math.max(0, (prev.unread || 1) - 1) }));
        if (soundEnabled) playNotificationChime();
      } else {
        alert(data.error || 'Failed to validate attendance.');
      }
    } catch (err) {
      console.error('Quick attendance validation failed:', err);
      alert('Error communicating with attendance server.');
    }
  };

  // Sync Live Data: Purges legacy dummy mock records and generates real notifications from active pipeline leads & tasks
  const handleSyncLiveData = async () => {
    setLoading(true);
    try {
      const res = await crmFetch(`${apiBaseUrl}/notifications?action=sync_live`, {
        method: 'POST'
      });
      const data = await res.json();
      await fetchNotifications(true);
      if (soundEnabled) playNotificationChime();
    } catch (err) {
      console.error('Failed to sync live notifications:', err);
    } finally {
      setLoading(false);
    }
  };

  // Instant Test Alert
  const handleSendTestNotification = async () => {
    try {
      await crmFetch(`${apiBaseUrl}/notifications?action=test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'lead_assigned',
          title: 'Live Notification Alert',
          message: 'Real-time notification engine is active with interactive toasts and audio chimes.'
        })
      });
      await fetchNotifications(true);
    } catch (err) {
      console.error('Failed to trigger test notification:', err);
    }
  };

  // Admin Broadcast Announcement
  const handleSendBroadcast = async (e) => {
    e.preventDefault();
    if (!broadcastData.title.trim() || !broadcastData.message.trim()) return;
    setBroadcasting(true);
    try {
      const res = await crmFetch(`${apiBaseUrl}/notifications?action=broadcast`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(broadcastData)
      });
      const data = await res.json();
      if (data && data.success) {
        setShowBroadcastModal(false);
        setBroadcastData({ title: '', message: '', link: '' });
        await fetchNotifications(true);
      } else {
        alert(data.error || 'Broadcast failed.');
      }
    } catch (err) {
      alert('Broadcast delivery error.');
    } finally {
      setBroadcasting(false);
    }
  };

  const handleItemClick = (notif) => {
    if (!notif.is_read) {
      handleMarkAsRead(notif.id);
    }
    setIsOpen(false);
    void navigateToNotification(notif);
  };

  // Filter list by active app/sub-category and search term
  const displayedList = notifications.filter(n => {
    if (!matchesNotificationCategory(n, effectiveCategory)) return false;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchTitle = (n.title || '').toLowerCase().includes(q);
      const matchMsg = (n.message || '').toLowerCase().includes(q);
      return matchTitle || matchMsg;
    }
    return true;
  });

  return (
    <>
      {/* ----------------- 1. LIVE FLOATING TOAST BANNER (BOTTOM-RIGHT) ----------------- */}
      {liveToast && (
        <div className="fixed bottom-5 right-5 z-[9998] w-96 max-w-[92vw] bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl shadow-2xl p-4 flex gap-3.5 items-start animate-in slide-in-from-bottom-4 fade-in duration-200">
          <div className="shrink-0 w-9 h-9 rounded-xl bg-blue-500/10 text-blue-600 flex items-center justify-center">
            <Bell className="h-5 w-5 animate-bounce" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="text-xs font-bold text-neutral-900 dark:text-neutral-100 truncate">
                {liveToast.title}
              </span>
              <span className="text-[10px] text-neutral-400">{_t("Just now")}</span>
            </div>
            <p className="text-xs text-neutral-600 dark:text-neutral-400 line-clamp-2 leading-relaxed">
              {liveToast.message}
            </p>
            <div className="mt-2.5 flex items-center gap-2">
              {resolveNotificationLink(liveToast) && (
                <button
                  onClick={() => {
                    const target = liveToast;
                    setLiveToast(null);
                    void navigateToNotification(target);
                  }}
                  className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white flex items-center gap-1 transition-colors cursor-pointer"
                >
                  <span>{_t("View Details")}</span>
                  <ArrowRight className="h-3 w-3" />
                </button>
              )}
              <button
                onClick={() => setLiveToast(null)}
                className="px-2 py-1 text-xs text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-300 transition-colors cursor-pointer"
              >
                {_t("Dismiss")}
              </button>
              {typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default' && (
                <button
                  onClick={requestDesktopPermission}
                  className="ml-auto px-2 py-1 text-[11px] font-semibold text-amber-700 bg-amber-50 hover:bg-amber-100 rounded-md transition-colors cursor-pointer"
                >
                  {_t("Enable Desktop Popups")}
                </button>
              )}
            </div>
          </div>
          <button
            onClick={() => setLiveToast(null)}
            className="text-neutral-400 hover:text-neutral-600 p-1 rounded-md"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* ----------------- 2. NAVBAR BELL BUTTON & POPUP ----------------- */}
      <div className="relative" ref={dropdownRef}>
        <button
          onClick={() => {
            setIsOpen(!isOpen);
            if (!isOpen) fetchNotifications(true);
          }}
          aria-label={_t("Notifications")}
          title={_t("In-App Notifications")}
          className="relative p-2 rounded-lg text-neutral-600 hover:text-neutral-900 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:text-white dark:hover:bg-neutral-800 transition-all cursor-pointer"
        >
          <Bell className="h-4.5 w-4.5 text-neutral-600 dark:text-neutral-300" />
          {unreadCount > 0 && (
            <span className="absolute top-1 right-1 flex items-center justify-center min-w-4.5 h-4.5 px-1 rounded-full bg-rose-500 text-white font-bold text-[10px] leading-none shadow-sm border-2 border-white dark:border-neutral-900 animate-in zoom-in-50">
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </button>

        {/* Dropdown Card */}
        {isOpen && (
          <div 
            className="absolute right-0 mt-2 w-[450px] max-w-[95vw] bg-white dark:bg-neutral-900 rounded-2xl shadow-2xl border border-neutral-200 dark:border-neutral-800 z-50 overflow-hidden flex flex-col animate-in fade-in slide-in-from-top-2 duration-150"
            style={{ maxHeight: '85vh' }}
          >
            {/* Header */}
            <div className="px-4 py-3.5 border-b border-neutral-100 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/90 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-sm text-neutral-900 dark:text-neutral-100">{_t("Notification Center")}</span>
                  {unreadCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                      {unreadCount} {_t("new")}
                    </span>
                  )}
                </div>
              </div>

              {/* Header Action Controls */}
              <div className="flex items-center gap-1">
                {/* Audio chime toggle */}
                <button
                  onClick={toggleSound}
                  title={soundEnabled ? _t("Mute notification sound") : _t("Enable notification chime")}
                  className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                    soundEnabled 
                      ? 'text-blue-600 bg-blue-50 dark:bg-blue-950 dark:text-blue-300' 
                      : 'text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300'
                  }`}
                >
                  {soundEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                </button>

                {/* Desktop push toggle */}
                {window.Notification && (
                  <button
                    onClick={requestDesktopPermission}
                    title={desktopEnabled ? _t("Desktop notifications enabled") : _t("Click to enable OS desktop notifications")}
                    className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                      desktopEnabled 
                        ? 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950 dark:text-emerald-300' 
                        : 'text-neutral-400 hover:text-neutral-600'
                    }`}
                  >
                    <Radio className="h-3.5 w-3.5" />
                  </button>
                )}

                {/* Refresh */}
                <button
                  onClick={() => fetchNotifications()}
                  title={_t("Refresh notifications")}
                  className="p-1.5 rounded-lg text-neutral-500 hover:text-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-blue-600' : ''}`} />
                </button>

                {/* Mark all as read */}
                {unreadCount > 0 && (
                  <button
                    onClick={handleMarkAllAsRead}
                    title={_t("Mark all as read")}
                    className="flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/50 transition-colors cursor-pointer"
                  >
                    <CheckCheck className="h-3.5 w-3.5" />
                    <span>{_t("Read all")}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Search Input Bar */}
            <div className="px-3 py-2 bg-neutral-50/40 dark:bg-neutral-800/40 border-b border-neutral-100 dark:border-neutral-800">
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={_t("Filter notifications by employee, deal, or keyword...")}
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg text-neutral-800 dark:text-neutral-200 focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
                {searchQuery && (
                  <button
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>

            {/* App-wise Category Filter Tabs */}
            <div className="flex border-b border-neutral-100 dark:border-neutral-800 px-2 pt-1.5 bg-white dark:bg-neutral-900 overflow-x-auto text-xs font-medium scrollbar-none gap-0.5">
              {[
                { key: 'all', label: _t('All'), count: categoryCounts.all || notifications.length },
                { key: 'unread', label: _t('Unread'), count: unreadCount, isUnread: true },
                { key: 'hrms', label: _t('HRMS'), count: categoryCounts.hrms || 0 },
                { key: 'crm', label: _t('CRM'), count: categoryCounts.crm || 0 },
                { key: 'payments', label: _t('Payments'), count: categoryCounts.payments || 0 },
                { key: 'system', label: _t('System'), count: categoryCounts.system || 0 },
              ].map((tab) => (
                <button
                  key={tab.key}
                  onClick={() => setActiveTab(tab.key)}
                  className={`pb-2 px-2.5 whitespace-nowrap border-b-2 transition-all cursor-pointer flex items-center gap-1 ${
                    activeTab === tab.key
                      ? 'border-blue-600 text-blue-600 font-bold'
                      : 'border-transparent text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-300'
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.isUnread ? (
                    tab.count > 0 && (
                      <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                        {tab.count}
                      </span>
                    )
                  ) : (
                    tab.count > 0 && (
                      <span className={`text-[10px] ${activeTab === tab.key ? 'text-blue-600 font-bold' : 'text-neutral-400'}`}>
                        ({tab.count})
                      </span>
                    )
                  )}
                </button>
              ))}
            </div>

            {/* HRMS Sub-filter Strip */}
            {activeTab === 'hrms' && (
              <div className="px-3 py-2 bg-sky-50/60 dark:bg-sky-950/20 border-b border-sky-100 dark:border-sky-900/50 flex items-center gap-1.5 overflow-x-auto scrollbar-none">
                {[
                  { key: 'hrms', label: _t('HRMS (All)'), count: categoryCounts.hrms || 0 },
                  { key: 'hrms_validate_punch', label: _t('Validate Punch'), count: categoryCounts.hrms_validate_punch || 0 },
                  { key: 'hrms_not_punched', label: _t('Not Punched'), count: categoryCounts.hrms_not_punched || 0 },
                  { key: 'hrms_work_updates', label: _t('Work Updates'), count: categoryCounts.hrms_work_updates || 0 },
                ].map((sub) => (
                  <button
                    key={sub.key}
                    onClick={() => setHrmsSubTab(sub.key)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap transition-all cursor-pointer flex items-center gap-1 border ${
                      hrmsSubTab === sub.key
                        ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                        : 'bg-white dark:bg-neutral-900 text-neutral-600 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700 hover:border-blue-300'
                    }`}
                  >
                    <span>{sub.label}</span>
                    <span className={`text-[10px] ${hrmsSubTab === sub.key ? 'text-blue-100' : 'text-neutral-400'}`}>
                      {sub.count}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {/* CRM Sub-filter Strip */}
            {activeTab === 'crm' && (
              <div className="px-3 py-2 bg-violet-50/60 dark:bg-violet-950/20 border-b border-violet-100 dark:border-violet-900/50 flex items-center gap-1.5 overflow-x-auto scrollbar-none">
                {[
                  { key: 'crm', label: _t('All CRM'), count: categoryCounts.crm || 0 },
                  { key: 'leads', label: _t('Deals & Leads'), count: categoryCounts.leads || 0 },
                  { key: 'approvals', label: _t('Approvals'), count: categoryCounts.approvals || 0 },
                  { key: 'tasks', label: _t('Tasks'), count: categoryCounts.tasks || 0 },
                ].map((sub) => (
                  <button
                    key={sub.key}
                    onClick={() => setCrmSubTab(sub.key)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap transition-all cursor-pointer flex items-center gap-1 border ${
                      crmSubTab === sub.key
                        ? 'bg-violet-600 text-white border-violet-600 shadow-2xs'
                        : 'bg-white dark:bg-neutral-900 text-neutral-600 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700 hover:border-violet-300'
                    }`}
                  >
                    <span>{sub.label}</span>
                    <span className={`text-[10px] ${crmSubTab === sub.key ? 'text-violet-100' : 'text-neutral-400'}`}>
                      {sub.count}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {/* Notifications Scrollable List */}
            <div className="overflow-y-auto flex-1 divide-y divide-neutral-100 dark:divide-neutral-800/60 max-h-[50vh]">
              {displayedList.length === 0 ? (
                <div className="py-12 px-4 text-center">
                  <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-neutral-100 dark:bg-neutral-800 text-neutral-400 mb-3">
                    <Bell className="h-6 w-6" />
                  </div>
                  <p className="text-sm font-semibold text-neutral-800 dark:text-neutral-200">
                    {activeTab === 'unread' ? 'All caught up!' : 'No notifications found'}
                  </p>
                  <p className="text-xs text-neutral-500 mt-1 max-w-xs mx-auto">
                    {activeTab === 'unread' 
                      ? "You've addressed all priority notifications."
                      : searchQuery 
                        ? 'No alerts match your search query.'
                        : 'Assignments, stage movements, and approvals will appear here.'}
                  </p>
                  <div className="mt-4 flex items-center justify-center gap-2">
                    <button
                      onClick={handleSyncLiveData}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-50 text-blue-600 hover:bg-blue-100 dark:bg-blue-950/60 dark:text-blue-300 transition-colors cursor-pointer flex items-center gap-1.5"
                    >
                      <Sparkles className="h-3 w-3" />
                      <span>{_t("Sync Real Pipeline Events")}</span>
                    </button>
                  </div>
                </div>
              ) : (
                displayedList.map((notif) => {
                  const config = getNotificationConfig(notif.type);
                  const IconComponent = config.icon;
                  const isApprovalRequest = notif.type === 'approval_required' && !notif.title.includes('[Approved]') && !notif.title.includes('[Rejected]');
                  const isAttendanceAlert = (notif.type === 'attendance_punch' || notif.type === 'attendance_missed') && Boolean(notif.entity_id) && !notif.title.includes('[Validated:');

                  return (
                    <div
                      key={notif.id}
                      onClick={() => handleItemClick(notif)}
                      className={`p-3.5 flex gap-3 hover:bg-neutral-50/90 dark:hover:bg-neutral-800/50 transition-all cursor-pointer relative group ${
                        !notif.is_read ? 'bg-blue-50/20 dark:bg-blue-950/20' : ''
                      }`}
                    >
                      {/* Left accent bar for unread */}
                      {!notif.is_read && (
                        <span className="absolute left-0 top-3 bottom-3 w-1 bg-blue-600 rounded-r" />
                      )}

                      {/* Event Icon */}
                      <div className={`shrink-0 w-8.5 h-8.5 rounded-xl border flex items-center justify-center ${config.bgColor}`}>
                        <IconComponent className="h-4 w-4" />
                      </div>

                      {/* Content */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-1 mb-0.5">
                          <span className={`text-xs font-bold truncate ${!notif.is_read ? 'text-neutral-900 dark:text-neutral-100' : 'text-neutral-700 dark:text-neutral-300'}`}>
                            {notif.title}
                          </span>
                          <span className="text-[10px] text-neutral-400 shrink-0">
                            {timeAgo(notif.created_at)}
                          </span>
                        </div>
                        
                        <p className="text-xs text-neutral-600 dark:text-neutral-400 line-clamp-2 leading-relaxed">
                          {notif.message}
                        </p>

                        {/* Inline Interactive Actions for Approval Workflows */}
                        {isApprovalRequest && (
                          <div className="mt-2.5 p-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-200">
                              {_t("Manager Action:")}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                onClick={(e) => handleQuickApprovalAction(notif, 'approve', e)}
                                title={_t("Approve deal governance trigger")}
                                className="px-2 py-0.5 rounded text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1 shadow-xs transition-colors cursor-pointer"
                              >
                                <Check className="h-3 w-3" />
                                <span>{_t("Approve")}</span>
                              </button>
                              <button
                                onClick={(e) => handleQuickApprovalAction(notif, 'reject', e)}
                                title={_t("Reject deal trigger")}
                                className="px-2 py-0.5 rounded text-[11px] font-bold bg-rose-600 hover:bg-rose-700 text-white flex items-center gap-1 shadow-xs transition-colors cursor-pointer"
                              >
                                <X className="h-3 w-3" />
                                <span>{_t("Reject")}</span>
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Inline Interactive Actions for Attendance Validation */}
                        {isAttendanceAlert && (
                          <div className="mt-2.5 p-2 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 flex flex-wrap items-center justify-between gap-1.5">
                            <span className="text-[11px] font-semibold text-blue-800 dark:text-blue-200">
                              {_t("Validate:")}
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                onClick={(e) => handleQuickAttendanceValidate(notif, 'Present', e)}
                                className="px-2 py-0.5 rounded text-[10.5px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1 shadow-xs transition-colors cursor-pointer"
                              >
                                <Check className="h-3 w-3" />
                                <span>{_t("Present")}</span>
                              </button>
                              <button
                                onClick={(e) => handleQuickAttendanceValidate(notif, 'Late', e)}
                                className="px-2 py-0.5 rounded text-[10.5px] font-bold bg-amber-600 hover:bg-amber-700 text-white shadow-xs transition-colors cursor-pointer"
                              >
                                {_t("Late")}
                              </button>
                              <button
                                onClick={(e) => handleQuickAttendanceValidate(notif, 'Half-Day', e)}
                                className="px-2 py-0.5 rounded text-[10.5px] font-bold bg-orange-600 hover:bg-orange-700 text-white shadow-xs transition-colors cursor-pointer"
                              >
                                {_t("Half-Day")}
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Tags and deep-link indicator */}
                        <div className="mt-2 flex items-center justify-between text-[11px]">
                          <div className="flex items-center gap-1.5">
                            <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold ${getNotificationApp(notif).pillClass}`}>
                              {getNotificationApp(notif).label}
                            </span>
                            <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold ${config.pillColor}`}>
                              {config.badge}
                            </span>
                          </div>

                          {notif.link && (
                            <span className="text-blue-600 dark:text-blue-400 group-hover:underline flex items-center gap-0.5 text-[10px] font-medium">
                              <span>{_t("Open Record")}</span>
                              <ExternalLink className="h-2.5 w-2.5" />
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Hover action buttons (Mark read & Delete) */}
                      <div className="opacity-0 group-hover:opacity-100 transition-opacity flex flex-col justify-center gap-1 shrink-0">
                        {!notif.is_read && (
                          <button
                            onClick={(e) => handleMarkAsRead(notif.id, e)}
                            title={_t("Mark as read")}
                            className="p-1 rounded-md hover:bg-neutral-200/80 dark:hover:bg-neutral-700 text-neutral-500 hover:text-blue-600 transition-colors cursor-pointer"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          onClick={(e) => handleDeleteNotification(notif.id, e)}
                          title={_t("Remove notification")}
                          className="p-1 rounded-md hover:bg-neutral-200/80 dark:hover:bg-neutral-700 text-neutral-400 hover:text-rose-600 transition-colors cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Footer Utility Toolbar */}
            <div className="px-3.5 py-2.5 border-t border-neutral-100 dark:border-neutral-800 bg-neutral-50/80 dark:bg-neutral-900/90 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <button
                  onClick={handleSyncLiveData}
                  title={_t("Purge legacy mock data and sync real notifications from active deals")}
                  className="flex items-center gap-1 text-neutral-600 hover:text-blue-600 dark:text-neutral-400 dark:hover:text-blue-400 transition-colors cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5 text-blue-500" />
                  <span>{_t("Sync Live")}</span>
                </button>
                <span className="text-neutral-300 dark:text-neutral-700">|</span>
                <button
                  onClick={handleSendTestNotification}
                  title={_t("Trigger a test notification to test audio & toasts")}
                  className="text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200 transition-colors cursor-pointer"
                >
                  {_t("Test Alert")}
                </button>
                <span className="text-neutral-300 dark:text-neutral-700">|</span>
                <button
                  onClick={() => setShowBroadcastModal(true)}
                  title={_t("Broadcast announcement to team")}
                  className="flex items-center gap-1 text-neutral-500 hover:text-indigo-600 transition-colors cursor-pointer"
                >
                  <Megaphone className="h-3.5 w-3.5" />
                  <span>{_t("Broadcast")}</span>
                </button>
              </div>

              {notifications.length > 0 && (
                <button
                  onClick={handleClearAll}
                  className="flex items-center gap-1 text-neutral-400 hover:text-rose-600 transition-colors cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{_t("Clear queue")}</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* ----------------- 3. TEAM BROADCAST MODAL ----------------- */}
      {showBroadcastModal && (
        <div className="fixed inset-0 z-[10000] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-neutral-900 rounded-2xl shadow-2xl border border-neutral-200 dark:border-neutral-800 w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-150">
            <div className="px-5 py-4 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between bg-neutral-50/50 dark:bg-neutral-900">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 flex items-center justify-center">
                  <Megaphone className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-neutral-900 dark:text-white">{_t("Team Announcement")}</h3>
                  <p className="text-[11px] text-neutral-500">{_t("Deliver an in-app alert to all team members")}</p>
                </div>
              </div>
              <button
                onClick={() => setShowBroadcastModal(false)}
                className="text-neutral-400 hover:text-neutral-600 p-1 rounded-md"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSendBroadcast} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                  {_t("Announcement Title")}
                </label>
                <input
                  type="text"
                  required
                  value={broadcastData.title}
                  onChange={(e) => setBroadcastData({ ...broadcastData, title: e.target.value })}
                  placeholder={_t("e.g., Monthly Sales Sprint Kickoff")}
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                  {_t("Message Body")}
                </label>
                <textarea
                  required
                  rows={3}
                  value={broadcastData.message}
                  onChange={(e) => setBroadcastData({ ...broadcastData, message: e.target.value })}
                  placeholder={_t("Enter details for your team...")}
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                  {_t("Action Link (Optional)")}
                </label>
                <input
                  type="text"
                  value={broadcastData.link}
                  onChange={(e) => setBroadcastData({ ...broadcastData, link: e.target.value })}
                  placeholder="/feature/leads/pipeline"
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowBroadcastModal(false)}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                >
                  {_t("Cancel")}
                </button>
                <button
                  type="submit"
                  disabled={broadcasting}
                  className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>{broadcasting ? _t("Sending...") : _t("Broadcast Now")}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
