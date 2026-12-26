import { useState, useEffect, useRef } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { basePath, apiBaseUrl } from '../../utils/env.js';
import { isManagementRole, isStaffRole } from '../../utils/roles.js';
import { initSocket, disconnectSocket } from '../../utils/socket.js';
import CallWidget from '../chat/CallWidget.jsx';
import { useAuth } from '../../context/AuthContext';
import {
  LayoutDashboard, Users, GitBranch, UserCircle, BarChart3,
  Settings, UserCheck, CheckSquare, IndianRupee, Building, LogOut, Menu, ChevronDown, ChevronRight, Shield, LayoutGrid,
  Clock, CalendarDays, Wallet, CalendarHeart, Warehouse, Truck, Package, ClipboardList, History, Upload, UserPlus, ShoppingBag, Laptop,
  Receipt, Headphones, Ticket, MessageSquare, MessageCircle, Scale, Video, Mail, Phone, Send, Zap, GitMerge,
  Sliders, Tag, Globe, ShieldAlert, Code2, Trophy, Bot, Timer, Briefcase, MapPin, Smartphone, ClipboardCheck, X, Sparkles
} from 'lucide-react';
import { useSettings } from '../SettingsContext';
import { useI18n } from '../../i18n/I18nContext';
import LanguageSwitcher from '../LanguageSwitcher';
import ImpersonationBanner from './ImpersonationBanner';
import NotificationBell from './NotificationBell';
import WorkUpdateReminderBanner from './WorkUpdateReminderBanner';
import TrialBanner from './TrialBanner';
import OrgSetupBanner from './OrgSetupBanner';

const adminNavItems = [
  { isHeader: true, label: 'Sales Workspace' },
  { to: '/feature/leads', icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/feature/leads/leads', icon: Users, label: 'Leads' },
  { to: '/feature/leads/pipeline', icon: GitBranch, label: 'Sales Pipeline' },
  { to: '/feature/leads/visits-activity', icon: ClipboardCheck, label: 'Visits & Team Activity' },
  { to: '/feature/leads/approvals', icon: ShieldAlert, label: 'Deal Approvals' },
  { to: '/feature/leads/sales', icon: IndianRupee, label: 'Closed Deals' },
  { to: '/contacts', icon: UserCircle, label: 'Contacts' },

  { isHeader: true, label: 'Performance & Insights' },
  { to: '/feature/leads/leaderboard', icon: Trophy, label: 'Sales Leaderboard' },
  { to: '/feature/leads/reports', icon: BarChart3, label: 'Reports & Analytics' },

  { isHeader: true, label: 'Lead Capture & Automation' },
  { to: '/feature/leads/web-to-lead', icon: Code2, label: 'Web Forms' },
  { to: '/feature/leads/lead-sources', icon: GitBranch, label: 'Lead Sources' },
  { to: '/feature/leads/territories', icon: Globe, label: 'Territories & Routing' },
  { to: '/feature/leads/workflows', icon: Zap, label: 'Automations' },
  { to: '/feature/leads/auto-delegation', icon: Bot, label: 'Auto-Delegation' },
  { to: '/feature/leads/mails', icon: Mail, label: 'Email Templates' },

  { isHeader: true, label: 'Administration' },
  { to: '/setup-wizard', icon: Sparkles, label: 'Setup Wizard' },
  { to: '/employees', icon: Users, label: 'Employees' },
  { to: '/offices', icon: MapPin, label: 'Office Locations' },
  {
    isDropdown: true,
    icon: Shield,
    label: 'CRM Settings',
    subItems: [
      { to: '/feature/leads/custom-fields', icon: Sliders, label: 'Custom Fields' },
      { to: '/feature/leads/tags', icon: Tag, label: 'Tags & Badges' },
      { to: '/feature/leads/deduplicate', icon: GitMerge, label: 'Lead Deduplication' }
    ]
  },
  { to: '/tracking', icon: MapPin, label: 'Live Location Map' },
  { to: '/settings', icon: Settings, label: 'System Settings' }
];

const saNavItems = [
  { isHeader: true, label: 'My Workspace' },
  { to: '/feature/leads/sa/dashboard', icon: LayoutDashboard, label: 'My Dashboard' },
  { to: '/feature/leads/sa/leads', icon: Users, label: 'My Leads' },
  { to: '/feature/leads/sa/pipeline', icon: GitBranch, label: 'My Pipeline' },
  { to: '/feature/leads/visits-activity', icon: ClipboardCheck, label: 'Visits & Team Activity' },
  { to: '/feature/leads/approvals', icon: ShieldAlert, label: 'Deal Approvals' },
  { to: '/feature/leads/sa/sales', icon: IndianRupee, label: 'My Won Deals' },
  { to: '/feature/leads/sa/tasks', icon: CheckSquare, label: 'My Tasks' },

  { isHeader: true, label: 'Performance' },
  { to: '/feature/leads/leaderboard', icon: Trophy, label: 'Sales Leaderboard' },

  { isHeader: true, label: 'System' },
  { to: '/tracking', icon: MapPin, label: 'Live Location Map' },
  { to: '/setup-wizard', icon: Sparkles, label: 'Setup Wizard' },
  { to: '/settings', icon: Settings, label: 'Settings' }
];

const superadminNavItems = [
  { isHeader: true, label: 'Tenant Management' },
  { to: '/superadmin/tenants', icon: Building, label: 'Tenants' },
  { to: '/superadmin/users', icon: UserCheck, label: 'Users' },
  { to: '/superadmin/apps', icon: LayoutGrid, label: 'Apps & Licenses' },

  { isHeader: true, label: 'Analytics & Tools' },
  { to: '/superadmin/analytics', icon: BarChart3, label: 'Tenant Analytics' },
  { to: '/superadmin/comparison', icon: Scale, label: 'CRM Benchmarks' },
  { to: '/superadmin/contacts', icon: Users, label: 'Global Directory' },

  { isHeader: true, label: 'System' },
  { to: '/tracking', icon: MapPin, label: 'Live Location Map' },
  { to: '/superadmin/app-releases', icon: Smartphone, label: 'Mobile App Updates' },
  { to: '/settings', icon: Settings, label: 'System Settings' }
];

const hrmsNavItems = [
  { isHeader: true, label: 'HR Workspace' },
  { to: '/feature/hrms', icon: LayoutDashboard, label: 'HR Dashboard' },

  { isHeader: true, label: 'Personnel & Payroll' },
  { to: '/employees', icon: Users, label: 'Employees' },
  { to: '/feature/hrms/contractors', icon: Briefcase, label: 'Contractors & Vendors' },
  { to: '/feature/hrms/attendance', icon: Clock, label: 'Attendance' },
  { to: '/feature/hrms/work-updates', icon: ClipboardCheck, label: 'Work Updates' },
  { to: '/feature/hrms/overtime', icon: Timer, label: 'Overtime (OT)' },
  { to: '/feature/hrms/expenses', icon: Receipt, label: 'Expenses & Travel' },
  { to: '/feature/hrms/leaves', icon: CalendarDays, label: 'Leave Requests' },
  { to: '/feature/hrms/payroll', icon: Wallet, label: 'Payroll & Salaries' },
  { to: '/feature/hrms/loans-exit', icon: IndianRupee, label: 'Loans & Exit (F&F)' },
  { to: '/feature/hrms/performance', icon: Trophy, label: 'Performance & OKRs' },
  { to: '/feature/hrms/org-hub', icon: GitBranch, label: 'Org Chart & Policies' },
  { to: '/feature/hrms/assets', icon: Laptop, label: 'Asset Management' },

  { isHeader: true, label: 'Hiring & Operations' },
  { to: '/feature/hrms/recruitment', icon: UserPlus, label: 'Recruitment (ATS)' },
  { to: '/feature/hrms/bulk-operations', icon: Upload, label: 'Bulk Operations' },

  { isHeader: true, label: 'Administration' },
  {
    isDropdown: true,
    icon: Shield,
    label: 'HR Settings',
    subItems: [
      { to: '/feature/hrms/departments', icon: Building, label: 'Departments' },
      { to: '/offices', icon: MapPin, label: 'Office Locations' },
      { to: '/feature/hrms/holidays', icon: CalendarHeart, label: 'Holiday Calendar' },
      { to: '/feature/hrms/payroll?tab=structures', icon: Sliders, label: 'Salary Structures' }
    ]
  },
  { to: '/tracking', icon: MapPin, label: 'Live Location Map' },
  { to: '/setup-wizard', icon: Sparkles, label: 'Setup Wizard' },
  { to: '/settings', icon: Settings, label: 'Settings' }
];

const hrmsEmployeeNavItems = [
  { isHeader: true, label: 'Self Service' },
  { to: '/feature/hrms', icon: LayoutDashboard, label: 'My Dashboard' },
  { to: '/feature/hrms/attendance', icon: Clock, label: 'My Attendance' },
  { to: '/feature/hrms/work-updates', icon: ClipboardCheck, label: 'My Work Updates' },
  { to: '/feature/hrms/overtime', icon: Timer, label: 'My Overtime' },
  { to: '/feature/hrms/expenses', icon: Receipt, label: 'My Expenses & Travel' },
  { to: '/feature/hrms/leaves', icon: CalendarDays, label: 'My Leaves' },
  { to: '/feature/hrms/payroll', icon: Wallet, label: 'My Payslips' },
  { to: '/feature/hrms/loans-exit', icon: IndianRupee, label: 'Loans & Resignation' },
  { to: '/feature/hrms/performance', icon: Trophy, label: 'My Performance & OKRs' },
  { to: '/feature/hrms/org-hub', icon: GitBranch, label: 'Org Chart & Policies' },
  { to: '/feature/hrms/assets', icon: Laptop, label: 'My IT Assets' },
  { to: '/feature/hrms/holidays', icon: CalendarHeart, label: 'Holidays' },

  { isHeader: true, label: 'System' },
  { to: '/tracking', icon: MapPin, label: 'Live Location Map' },
  { to: '/setup-wizard', icon: Sparkles, label: 'Setup Wizard' },
  { to: '/settings', icon: Settings, label: 'Settings' }
];

const inventoryNavItems = [
  { isHeader: true, label: 'Overview' },
  { to: '/feature/inventory', icon: LayoutDashboard, label: 'Dashboard' },

  { isHeader: true, label: 'Product & Stock' },
  { to: '/feature/inventory/products', icon: Package, label: 'Product Catalog' },
  { to: '/feature/inventory/warehouses', icon: Warehouse, label: 'Warehouses' },
  { to: '/feature/inventory/logs', icon: History, label: 'Stock Movement Logs' },

  { isHeader: true, label: 'Orders & Partners' },
  { to: '/feature/inventory/orders', icon: ClipboardList, label: 'Purchase Orders' },
  { to: '/feature/inventory/sales-orders', icon: ShoppingBag, label: 'Sales Orders' },
  { to: '/feature/inventory/suppliers', icon: Users, label: 'Suppliers' },

  { isHeader: true, label: 'Logistics & Ops' },
  { to: '/feature/inventory/couriers', icon: Truck, label: 'Courier Tracker' },
  { to: '/feature/inventory/bulk-operations', icon: Upload, label: 'Bulk Operations' },
  { to: '/tracking', icon: MapPin, label: 'Live Location Map' },

  { isHeader: true, label: 'Administration' },
  { to: '/setup-wizard', icon: Sparkles, label: 'Setup Wizard' },
  { to: '/employees', icon: Users, label: 'Employees' },
  { to: '/offices', icon: MapPin, label: 'Office Locations' },
  { to: '/settings', icon: Settings, label: 'Settings' }
];

const accountingNavItems = [
  { isHeader: true, label: 'Overview' },
  { to: '/feature/accounting', icon: LayoutDashboard, label: 'Dashboard' },

  { isHeader: true, label: 'Transactions & Ledger' },
  { to: '/feature/accounting/accounts', icon: Building, label: 'Chart of Accounts' },
  { to: '/feature/accounting/journals', icon: ClipboardList, label: 'Journal Ledger' },
  { to: '/feature/accounting/transactions', icon: Wallet, label: 'Bank Transactions' },

  { isHeader: true, label: 'Sales & Purchases' },
  { to: '/feature/accounting/invoices', icon: Receipt, label: 'Invoices' },
  { to: '/feature/accounting/bills', icon: ClipboardList, label: 'Supplier Bills' },
  { to: '/feature/accounting/suppliers', icon: Users, label: 'Suppliers' },

  { isHeader: true, label: 'Financial Reports' },
  { to: '/feature/accounting/reports', icon: BarChart3, label: 'Financial Statements' },
  { to: '/tracking', icon: MapPin, label: 'Live Location Map' },

  { isHeader: true, label: 'Administration' },
  { to: '/setup-wizard', icon: Sparkles, label: 'Setup Wizard' },
  { to: '/employees', icon: Users, label: 'Employees' },
  { to: '/offices', icon: MapPin, label: 'Office Locations' },
  { to: '/settings', icon: Settings, label: 'Settings' }
];

const servicedeskNavItems = [
  { isHeader: true, label: 'Overview' },
  { to: '/feature/servicedesk', icon: LayoutDashboard, label: 'Dashboard' },

  { isHeader: true, label: 'Tickets' },
  { to: '/feature/servicedesk/tickets', icon: Ticket, label: 'All Tickets' },
  { to: '/feature/servicedesk/my-tickets', icon: MessageSquare, label: 'My Tickets' },
  { to: '/tracking', icon: MapPin, label: 'Live Location Map' },

  { isHeader: true, label: 'Administration' },
  { to: '/setup-wizard', icon: Sparkles, label: 'Setup Wizard' },
  { to: '/employees', icon: Users, label: 'Employees' },
  { to: '/offices', icon: MapPin, label: 'Office Locations' },
  { to: '/settings', icon: Settings, label: 'Settings' }
];

const messagingNavItems = [
  { isHeader: true, label: 'Overview' },
  { to: '/feature/messaging', icon: LayoutDashboard, label: 'Dashboard' },

  { isHeader: true, label: 'Outreach Channels' },
  { to: '/feature/messaging/mail', icon: Mail, label: 'Email Campaigns' },
  { to: '/feature/messaging/whatsapp', icon: MessageSquare, label: 'WhatsApp Broadcast' },
  { to: '/feature/messaging/sms', icon: Phone, label: 'SMS Outreach' },
  { to: '/tracking', icon: MapPin, label: 'Live Location Map' },

  { isHeader: true, label: 'System' },
  { to: '/employees', icon: Users, label: 'Employees' },
  { to: '/settings', icon: Settings, label: 'Settings' }
];


const AppShell = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { settings } = useSettings();
  const { user, logout } = useAuth();
  const { t } = useI18n();

  const [callState, setCallState] = useState('idle');
  const [callData, setCallData] = useState(null);
  const [socketInstance, setSocketInstance] = useState(null);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [chatToast, setChatToast] = useState(null);
  const [notifPermission, setNotifPermission] = useState(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );
  const chatDirectoryRef = useRef({});
  const chatToastTimerRef = useRef(null);
  const pathnameRef = useRef(location.pathname);

  const handleEnableBrowserPopups = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const perm = await Notification.requestPermission();
      setNotifPermission(perm);
      window.dispatchEvent(new Event('crm:notification-permission-changed'));
      if (perm === 'granted') {
        playChatChime();
        new Notification('Dhurandhar ERP Alerts Enabled', {
          body: 'You will now receive instant desktop popups for chats, leads, sales, and approvals.',
        });
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    pathnameRef.current = location.pathname;
  }, [location.pathname]);

  const playChatChime = () => {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.setValueAtTime(880, now + 0.08);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.26);
    } catch {
      // ignore autoplay block
    }
  };

  useEffect(() => {
    if (!user) {
      setUnreadChatCount(0);
      return;
    }
    const token = localStorage.getItem('crm_token');
    if (!token) return;
    fetch(`${apiBaseUrl}/chat?action=contacts`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => r.json())
      .then((data) => {
        if (data?.success && Array.isArray(data.data)) {
          const map = {};
          let total = 0;
          data.data.forEach((c) => {
            map[String(c.id)] = `${c.first_name || ''} ${c.last_name || ''}`.trim() || c.email || `User #${c.id}`;
            total += Number(c.unread_count) || 0;
          });
          chatDirectoryRef.current = map;
          setUnreadChatCount(total);
        }
      })
      .catch(() => {});
  }, [user, location.pathname]);

  useEffect(() => {
    const token = localStorage.getItem('crm_token');
    if (user && token) {
      const activeSocket = initSocket(token);
      setSocketInstance(activeSocket);

      if (activeSocket) {
        activeSocket.on('call-made', (data) => {
          setCallState('ringing');
          setCallData({
            peerId: data.from,
            peerName: data.callerName || `User #${data.from}`,
            isVideo: data.isVideo,
            isIncoming: true,
            offer: data.offer
          });
          if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
            try {
              const callNotif = new Notification(`Incoming ${data.isVideo ? 'Video' : 'Voice'} Call`, {
                body: `${data.callerName || 'Teammate'} is calling you`,
                tag: 'incoming-call',
              });
              callNotif.onclick = () => {
                window.focus();
                callNotif.close();
              };
            } catch {
              // ignore
            }
          }
        });

        activeSocket.on('notification:new', (payload) => {
          if (!payload || String(payload.user_id) !== String(user.id)) return;
          window.dispatchEvent(new CustomEvent('crm:notification', { detail: payload }));
        });

        activeSocket.on('new_message', (msg) => {
          if (!msg || String(msg.sender_id) === String(user.id)) return;
          const senderId = String(msg.sender_id);
          const senderName = chatDirectoryRef.current[senderId] || 'Team Message';
          const preview = msg.message?.trim() || (msg.attachment_name ? `📎 ${msg.attachment_name}` : 'New message');
          const onChatPage = pathnameRef.current === '/chat';
          const isTabInactive = typeof document !== 'undefined' && (document.hidden || (typeof document.hasFocus === 'function' && !document.hasFocus()));

          if (!onChatPage) {
            setUnreadChatCount((c) => c + 1);
            setChatToast({ id: String(msg.id || Date.now()), senderName, text: preview });
            if (chatToastTimerRef.current) clearTimeout(chatToastTimerRef.current);
            chatToastTimerRef.current = setTimeout(() => setChatToast(null), 5000);
          }

          if (!onChatPage || isTabInactive) {
            playChatChime();
            if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
              try {
                const n = new Notification(senderName, { body: preview, tag: `chat-${senderId}` });
                n.onclick = () => {
                  window.focus();
                  navigate('/chat');
                  n.close();
                };
              } catch {
                // ignore
              }
            }
          }
        });
      }
    }

    return () => {
      if (chatToastTimerRef.current) clearTimeout(chatToastTimerRef.current);
      disconnectSocket();
      setSocketInstance(null);
    };
  }, [user]);

  if (!user) return null;
  const activeRole = user ? user.role : 'Admin/Manager';
  const activeAgent = user ? `${user.first_name} ${user.last_name}` : 'Emily Davis';

  const [showWelcomeModal, setShowWelcomeModal] = useState(() => {
    return user && (user.is_first_login === 1 || user.is_first_login === '1');
  });

  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isProfileDropdownOpen, setIsProfileDropdownOpen] = useState(false);
  const [openDropdowns, setOpenDropdowns] = useState({});

  const toggleDropdown = (label) => {
    setOpenDropdowns(prev => ({ ...prev, [label]: !prev[label] }));
  };

  const handleCloseWelcomeModal = () => {
    if (!user) return;
    
    fetch(`${apiBaseUrl}/auth`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ user_id: user.id })
    })
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          // Update local session via useAuth fetch on reload or just locally
          user.is_first_login = 0;
          // localStorage.setItem('crm_user', JSON.stringify(user));
        }
      })
      .catch(err => console.warn('Error updating first login flag:', err))
      .finally(() => {
        setShowWelcomeModal(false);
      });
  };

  const handleLogout = () => {
    logout();
    navigate('/login');
  };


  const activeApp = location.pathname.startsWith('/feature/hrms')
    ? 'hrms'
    : (location.pathname.startsWith('/feature/inventory')
      ? 'inventory'
      : (location.pathname.startsWith('/feature/accounting')
        ? 'accounting'
        : (location.pathname.startsWith('/feature/servicedesk')
          ? 'servicedesk'
          : (location.pathname.startsWith('/feature/messaging')
            ? 'messaging'
            : (location.pathname.startsWith('/feature/leads') ? 'crm' : (localStorage.getItem('crm_active_app') || 'crm'))))));

  useEffect(() => {
    if (location.pathname.startsWith('/feature/')) {
      localStorage.setItem('crm_active_app', activeApp);
    }
  }, [location.pathname, activeApp]);

  const isHRMSAdmin = isManagementRole(activeRole);

  const currentNavItems = activeRole === 'Superadmin'
    ? superadminNavItems
    : (activeApp === 'hrms'
      ? (isHRMSAdmin ? hrmsNavItems : hrmsEmployeeNavItems)
      : (activeApp === 'inventory'
        ? inventoryNavItems
        : (activeApp === 'accounting'
          ? accountingNavItems
          : (activeApp === 'servicedesk'
            ? servicedeskNavItems
            : (activeApp === 'messaging'
              ? messagingNavItems
              : (isStaffRole(activeRole) ? saNavItems : adminNavItems))))));

  const getHeaderTitle = () => {
    const path = location.pathname;
    if (path === '/' || path === '/feature/leads') return 'CRM Dashboard Overview';
    if (path === '/feature/leads/leads') return 'Leads Management';
    if (path === '/feature/leads/pipeline') return 'Sales Pipeline';
    if (path === '/feature/leads/approvals') return 'Deal Approval Requests';
    if (path === '/feature/leads/sales') return 'Closed Deals & Revenue';
    if (path === '/feature/leads/leaderboard') return 'Sales Performance Leaderboard';
    if (path === '/feature/leads/reports') return 'Sales Reports & Analytics';
    if (path === '/feature/leads/visits-activity') return 'Field Visits & Team Activity';
    if (path === '/feature/leads/web-to-lead') return 'Web-to-Lead Forms';
    if (path === '/feature/leads/lead-sources') return 'Lead Sources';
    if (path === '/feature/leads/territories') return 'Territories & Regional Routing';
    if (path === '/feature/leads/workflows') return 'Workflow Automation Engine';
    if (path === '/feature/leads/mails') return 'Email Templates & Automation';
    if (path === '/feature/leads/deduplicate') return 'Lead Deduplication';
    if (path === '/feature/leads/custom-fields') return 'Custom Fields & Schema';
    if (path === '/feature/leads/tags') return 'Tags & Badges Directory';
    if (path === '/contacts') return 'Contacts Directory';
    if (path === '/employees') return 'Employees Directory';
    if (path === '/offices') return 'Office Locations';
    if (path === '/users') return 'Employees Directory';
    if (path === '/chat') return 'Team Chat & Direct Messages';
    if (path === '/meetings' || path.startsWith('/meetings')) return 'Video Meetings & Calls';
    if (path === '/settings') return 'System Settings';
    if (path === '/setup-wizard') return 'Organization Setup Wizard';
    if (path === '/tracking') return 'Live Location Map';

    // Inventory Routes
    if (path === '/feature/inventory') return 'Inventory Dashboard';
    if (path === '/feature/inventory/products') return 'Product Catalog & Tag Directory';
    if (path === '/feature/inventory/warehouses') return 'Multi-Warehouse Inventory Stock';
    if (path === '/feature/inventory/orders') return 'Purchase Order Registry';
    if (path === '/feature/inventory/sales-orders') return 'Sales Order Dispatch Hub';
    if (path === '/feature/inventory/logs') return 'Stock Movement Logs';
    if (path === '/feature/inventory/suppliers' || path === '/feature/accounting/suppliers') return 'Supplier Directory';
    if (path === '/feature/inventory/couriers') return 'Courier Shipments Tracking';
    if (path === '/feature/inventory/bulk-operations') return 'Inventory Bulk Operations';

    // Accounting Routes
    if (path === '/feature/accounting') return 'Accounting Dashboard';
    if (path === '/feature/accounting/accounts') return 'Chart of Accounts';
    if (path === '/feature/accounting/journals') return 'General Ledger Journal Entries';
    if (path === '/feature/accounting/invoices') return 'Customer Billing & Invoices';
    if (path === '/feature/accounting/bills') return 'Supplier Bills Directory';
    if (path === '/feature/accounting/transactions') return 'Bank & Cash Transactions Ledger';
    if (path === '/feature/accounting/reports') return 'Financial Statements';

    // Service Desk Routes
    if (path === '/feature/servicedesk') return 'Service Desk Dashboard';
    if (path === '/feature/servicedesk/tickets') return 'All Support Tickets';
    if (path === '/feature/servicedesk/my-tickets') return 'My Assigned Tickets';
    if (path.startsWith('/feature/servicedesk/tickets/')) return 'Ticket Detail';
    
    // Superadmin Routes
    if (path === '/superadmin/tenants') return 'Tenant Management';
    if (path === '/superadmin/users') return 'Users';
    if (path === '/superadmin/analytics') return 'Tenant Analytics';
    if (path === '/superadmin/comparison') return 'Global CRM Market Comparison';
    if (path === '/superadmin/contacts') return 'Global Directory';
    if (path === '/superadmin/apps') return 'Enterprise App Directory';
    if (path === '/superadmin/app-releases') return 'Mobile App Updates';

    // HRMS Routes
    if (path === '/feature/hrms') return 'HR Dashboard Overview';
    if (path === '/feature/hrms/employees') return 'Employee Directory';
    if (path === '/feature/hrms/contractors') return 'Contractual & Third-Party Workforce';
    if (path === '/feature/hrms/departments') return 'Departments & Designations';
    if (path === '/feature/hrms/offices') return 'Office Locations';
    if (path === '/feature/hrms/attendance') return 'Attendance & Timekeeping';
    if (path === '/feature/hrms/work-updates') return 'Periodic Work Updates';
    if (path === '/feature/hrms/overtime') return 'Overtime (OT) Management & Approvals';
    if (path === '/feature/hrms/leaves') return 'Leave Management';
    if (path === '/feature/hrms/payroll') return 'Payroll & Compensation';
    if (path === '/feature/hrms/assets') return 'IT Asset Management & Tracking';
    if (path === '/feature/hrms/holidays') return 'Holiday Calendar';
    if (path === '/feature/hrms/recruitment') return 'Recruitment & Candidate Tracking (ATS)';
    if (path === '/feature/hrms/bulk-operations') return 'Bulk Import Operations';
    
    // SA Routes
    if (path === '/feature/leads/sa/dashboard') return 'Sales Associate Dashboard';
    if (path === '/feature/leads/sa/leads') return 'My Assigned Leads';
    if (path === '/feature/leads/sa/pipeline') return 'My Sales Pipeline';
    if (path === '/feature/leads/sa/sales') return 'My Won Deals';
    if (path === '/feature/leads/sa/tasks') return 'My Tasks & Follow-ups';

    // Messaging Routes
    if (path === '/feature/messaging') return 'Messaging & Outreach Hub';
    if (path === '/feature/messaging/mail') return 'Email Campaigns';
    if (path === '/feature/messaging/whatsapp') return 'WhatsApp Channel';
    if (path === '/feature/messaging/sms') return 'SMS Channel';
    
    return 'Workspace';
  };

  const getUserInitials = () => {
    if (!user) return 'U';
    const first = user.first_name ? user.first_name.charAt(0) : '';
    const last = user.last_name ? user.last_name.charAt(0) : '';
    return (first + last).toUpperCase();
  };

  const isSuperadminShell = activeRole === 'Superadmin';

  return (
    <div className={`app-layout ${isSuperadminShell ? 'superadmin-shell' : ''}`}>
      {/* Sidebar Overlay */}
      {isMobileMenuOpen && (
        <div className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm lg:hidden" onClick={() => setIsMobileMenuOpen(false)}></div>
      )}
      
      {/* ShadCN Mira Dark Sidebar */}
      <aside className={`sidebar ${isMobileMenuOpen ? 'open' : ''}`}>
        
        {/* Logo Card Header */}
        <div className="sidebar-logo-card">
          <div className="sidebar-logo-icon-box">
            <img 
              src={settings?.logo_url ? `${apiBaseUrl}/${settings.logo_url.replace(/^\/?api\//, '')}` : `${basePath}/bauhaus-logo.svg`} 
              alt="Logo" 
              className="w-full h-full object-contain" 
              onError={(e) => {
                e.currentTarget.onerror = null;
                e.currentTarget.src = `${basePath}/bauhaus-logo.svg`;
              }}
            />
          </div>
          <div className="flex flex-col overflow-hidden">
            <span className="font-semibold text-neutral-100 text-xs tracking-tight truncate leading-snug">
              {settings?.software_name || 'SAR Workforce'}
            </span>
            <span className="text-[10.5px] text-neutral-400 truncate font-medium">
              {isSuperadminShell
                ? t('Superadmin Console')
                : activeApp === 'hrms'
                ? t('HRMS Module')
                : activeApp === 'inventory'
                ? 'Inventory'
                : activeApp === 'accounting'
                ? 'Accounting'
                : activeApp === 'messaging'
                ? 'Messaging'
                : 'CRM'}
            </span>
          </div>
        </div>

        {/* Navigation Items Scroll Area */}
        <nav className="sidebar-nav-container scrollbar-thin">
          {currentNavItems.map((item, idx) => {
            if (item.isHeader) {
              return (
                <div 
                  key={idx} 
                  className={`sidebar-section-header ${idx === 0 ? 'first' : 'with-divider'}`}
                >
                  {t(item.label)}
                </div>
              );
            }

            if (item.isDropdown) {
              const isChildActive = item.subItems?.some(s => location.pathname === s.to);
              const isOpen = openDropdowns[item.label] !== undefined ? openDropdowns[item.label] : isChildActive;
              return (
                <div key={item.label}>
                  <button 
                    type="button"
                    className={`sidebar-dropdown-btn ${isOpen ? 'open' : ''}`}
                    onClick={() => toggleDropdown(item.label)}
                  >
                    <div className="flex items-center gap-2.5">
                      <item.icon className="h-4 w-4 flex-shrink-0 text-neutral-400" />
                      <span>{t(item.label)}</span>
                    </div>
                    {isOpen ? <ChevronDown className="h-3.5 w-3.5 text-neutral-400" /> : <ChevronRight className="h-3.5 w-3.5 text-neutral-400" />}
                  </button>
                  {isOpen && (
                    <div className="sidebar-sub-container">
                      {item.subItems.map(subItem => (
                        <NavLink
                          key={subItem.to}
                          to={subItem.to}
                          end={true}
                          className={({ isActive }) => `sidebar-sub-link ${isActive ? 'active' : ''}`}
                          onClick={() => setIsMobileMenuOpen(false)}
                        >
                          <subItem.icon className="h-3.5 w-3.5 flex-shrink-0 text-neutral-400" />
                          <span>{t(subItem.label)}</span>
                        </NavLink>
                      ))}
                    </div>
                  )}
                </div>
              );
            }

            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={true}
                className={({ isActive }) => `sidebar-nav-link ${isActive ? 'active' : ''}`}
                onClick={() => setIsMobileMenuOpen(false)}
              >
                <item.icon className="h-4 w-4 flex-shrink-0 text-neutral-400" />
                <span className="truncate">{t(item.label)}</span>
              </NavLink>
            );
          })}
        </nav>

        {isSuperadminShell && (
          <div className="mt-3 pt-3 border-t border-white/10">
            <div className="rounded-xl bg-white/[0.04] border border-white/10 px-3 py-2.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[10.5px] font-semibold text-slate-200 truncate">
                  {t('Platform Telemetry')}
                </div>
                <div className="text-[10px] text-slate-400 truncate">
                  {socketInstance?.connected ? t('Socket Sync Online') : t('Cloud API Healthy')}
                </div>
              </div>
              <span
                className={`h-2 w-2 rounded-full shrink-0 ${
                  socketInstance?.connected ? 'bg-emerald-400 animate-pulse' : 'bg-blue-400'
                }`}
              />
            </div>
          </div>
        )}
      </aside>

      {/* Main Area */}
      <div className="main-area">
        <ImpersonationBanner />
        {/* Top Header */}

        <header className="top-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <button 
              className="mobile-menu-btn" 
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            >
              <Menu size={22} />
            </button>
            <div className="header-title">
              {t(getHeaderTitle())}
            </div>
          </div>
          
          <div className="flex items-center gap-2.5">
            {/* Quick Collaboration: Chat & Video Meetings */}
            <div className="flex items-center gap-1 bg-neutral-100/90 p-0.5 rounded-lg border border-neutral-200">
              <NavLink
                to="/chat"
                className={({ isActive }) => `flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-all ${
                  isActive 
                    ? 'bg-white text-neutral-900 shadow-xs font-semibold' 
                    : 'text-neutral-600 hover:text-neutral-900 hover:bg-neutral-200/60'
                }`}
                title={t('Direct Messages & Team Chat')}
              >
                <MessageSquare className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{t('Chat')}</span>
                {unreadChatCount > 0 && (
                  <span className="ml-0.5 inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full bg-[#25d366] text-white text-[10px] font-bold leading-none">
                    {unreadChatCount > 99 ? '99+' : unreadChatCount}
                  </span>
                )}
              </NavLink>

              <NavLink
                to="/meetings"
                className={({ isActive }) => `flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-all ${
                  isActive 
                    ? 'bg-white text-neutral-900 shadow-xs font-semibold' 
                    : 'text-neutral-600 hover:text-neutral-900 hover:bg-neutral-200/60'
                }`}
                title={t('Video Calls & Scheduled Meetings')}
              >
                <Video className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{t('Meetings')}</span>
              </NavLink>

              <NavLink
                to="/tracking"
                className={({ isActive }) => `flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-all ${
                  isActive 
                    ? 'bg-white text-neutral-900 shadow-xs font-semibold' 
                    : 'text-neutral-600 hover:text-neutral-900 hover:bg-neutral-200/60'
                }`}
                title={t('Live Location Map')}
              >
                <MapPin className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{t('Live Map')}</span>
              </NavLink>
            </div>

            {/* App Switcher Button */}
            {user && user.role !== 'Superadmin' && user.apps && user.apps.length > 1 && (
              <button 
                onClick={() => navigate('/select-app')}
                className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 hover:border-neutral-300 text-neutral-700 hover:text-neutral-900 text-xs font-medium transition-all shadow-xs cursor-pointer"
              >
                <LayoutGrid className="h-3.5 w-3.5 text-neutral-500" />
                <span>{t(activeApp === 'hrms' ? 'HRMS Module' : (activeApp === 'inventory' ? 'Inventory Module' : (activeApp === 'accounting' ? 'Accounting Module' : (activeApp === 'messaging' ? 'Messaging Module' : 'CRM Module'))))}</span>
              </button>
            )}

            {/* Quick Language Switcher */}
            <LanguageSwitcher variant="header" />

            {/* 1-Click Browser Desktop Notification Opt-in */}
            {user && notifPermission === 'default' && (
              <button
                type="button"
                onClick={handleEnableBrowserPopups}
                className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-[11px] font-semibold transition cursor-pointer"
                title={t('Allow browser popup notifications on your desktop')}
              >
                <span>{t('Enable Popups')}</span>
              </button>
            )}

            {/* In-App Notification Center */}
            {user && <NotificationBell />}

            <div className="flex items-center gap-3 relative">
              {/* User Profile Initials Button */}
              {user && (
                <button 
                  onClick={() => setIsProfileDropdownOpen(!isProfileDropdownOpen)}
                  className="h-8 w-8 rounded-full bg-neutral-900 hover:bg-neutral-800 text-white border border-neutral-900 font-semibold text-xs flex items-center justify-center transition-transform hover:scale-105 shadow-xs cursor-pointer"
                >
                  {getUserInitials()}
                </button>
              )}

              {/* Click-away overlay */}
              {isProfileDropdownOpen && (
                <div 
                  style={{ position: 'fixed', inset: 0, zIndex: 99 }} 
                  onClick={() => setIsProfileDropdownOpen(false)} 
                />
              )}

              {/* Profile Dropdown */}
              {isProfileDropdownOpen && (
                <div style={{
                  position: 'absolute',
                  top: 'calc(100% + 8px)',
                  right: '0',
                  background: 'var(--bg-card)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-md)',
                  boxShadow: 'var(--shadow-lg)',
                  minWidth: '220px',
                  zIndex: 100,
                  padding: '8px 0',
                  display: 'flex',
                  flexDirection: 'column',
                  animation: 'scaleUp 0.2s cubic-bezier(0.16, 1, 0.3, 1)'
                }}>
                  <div style={{ padding: '8px 16px', borderBottom: '1px solid var(--border)', marginBottom: '4px' }}>
                    <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>{user.first_name} {user.last_name}</div>
                    <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>{t(user.role)}</div>
                  </div>
                  <button 
                    style={{ padding: '10px 16px', background: 'none', border: 'none', color: 'var(--text-primary)', textAlign: 'left', fontSize: '13px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '10px', transition: 'background 0.2s' }}
                    onClick={() => { setIsProfileDropdownOpen(false); navigate('/settings'); }}
                    onMouseEnter={(e) => e.currentTarget.style.background = 'var(--bg-hover)'}
                    onMouseLeave={(e) => e.currentTarget.style.background = 'none'}
                  >
                    <UserCircle size={16} /> {t('Profile Settings')}
                  </button>
                  <button 
                    style={{ padding: '10px 16px', background: 'none', border: 'none', color: 'var(--accent-red)', textAlign: 'left', fontSize: '13px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '10px', transition: 'background 0.2s' }}
                    onClick={() => { setIsProfileDropdownOpen(false); handleLogout(); }}
                    onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(239, 68, 68, 0.1)'}
                    onMouseLeave={(e) => e.currentTarget.style.background = 'none'}
                  >
                    <LogOut size={16} /> {t('Log Out')}
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page Content */}
        <div className="page-content">
          <TrialBanner />
          <OrgSetupBanner />
          <WorkUpdateReminderBanner />
          <Outlet context={{ activeRole, activeAgent, setCallState, setCallData, socket: socketInstance }} />
        </div>
      </div>

      {/* FIRST TIME WELCOME MODAL */}
      {showWelcomeModal && (
        <div className="modal-overlay" style={{ zIndex: 1001 }}>
          <div className="modal-container" style={{ maxWidth: '500px', padding: '36px', textAlign: 'center', background: 'rgba(20, 27, 45, 0.95)', border: '1px solid var(--border-light)' }} onClick={(e) => e.stopPropagation()}>
            <div style={{
              width: '64px',
              height: '64px',
              background: 'rgba(34, 211, 238, 0.1)',
              color: 'var(--accent-cyan)',
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 20px',
              border: '2px solid var(--accent-cyan)'
            }}>
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
              </svg>
            </div>
            
            <h2 style={{ fontSize: '24px', fontWeight: 700, color: 'var(--text-white)', marginBottom: '12px' }}>
              {t("Welcome to Your CRM Dashboard!")}
            </h2>
            <p style={{ fontSize: '14px', color: 'var(--text-secondary)', marginBottom: '24px', lineHeight: '1.6' }}>
              {t("Hello")} <strong>{user?.first_name}</strong>, your organization workspace for <strong>{user?.tenant_name}</strong> {t("is ready. You can now configure your pipeline, invite managers and sales associates, and start managing your customer leads.")}
            </p>
            
            <div style={{ textAlign: 'left', background: 'var(--bg-hover)', padding: '16px', borderRadius: 'var(--radius-md)', marginBottom: '24px', border: '1px solid var(--border)' }}>
              <h4 style={{ fontSize: '12px', fontWeight: 700, color: 'var(--accent-cyan)', textTransform: 'uppercase', marginBottom: '8px', letterSpacing: '0.04em' }}>{t("Getting Started Checklist:")}</h4>
              <ul style={{ paddingLeft: '20px', fontSize: '13px', color: 'var(--text-primary)', display: 'flex', flexDirection: 'column', gap: '8px', margin: 0 }}>
                <li>{t("Go to the")} <strong>{t("Users")}</strong> {t("tab to create accounts for your team.")}</li>
                <li>{t("Go to the")} <strong>{t("Leads")}</strong> {t("tab to add new customer leads.")}</li>
                <li>{t("Assign leads to your agents to start logging activities.")}</li>
              </ul>
            </div>
            
            <button
              onClick={handleCloseWelcomeModal}
              style={{
                padding: '12px 24px',
                background: 'var(--gradient-blue)',
                color: 'white',
                border: 'none',
                borderRadius: 'var(--radius-md)',
                fontSize: '14px',
                fontWeight: 600,
                cursor: 'pointer',
                boxShadow: '0 4px 14px rgba(34, 211, 238, 0.3)',
                transition: 'all 0.2s',
                width: '100%'
              }}
            >
              {t("Let's Get Started!")}
            </button>
          </div>
        </div>
      )}
      {/* Chat Widget Removed */}

      <CallWidget 
        socket={socketInstance}
        callState={callState}
        setCallState={setCallState}
        callData={callData}
        setCallData={setCallData}
      />

      {chatToast && (
        <div
          onClick={() => {
            setChatToast(null);
            navigate('/chat');
          }}
          className="fixed bottom-5 right-5 z-[999] max-w-sm bg-white border border-emerald-200 rounded-xl shadow-2xl p-3.5 flex items-start gap-3 cursor-pointer hover:bg-emerald-50/40 transition animate-in slide-in-from-bottom-3"
        >
          <div className="w-9 h-9 rounded-full bg-[#00a884] text-white flex items-center justify-center flex-shrink-0">
            <MessageCircle size={18} />
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-xs font-bold text-neutral-900 truncate">{chatToast.senderName}</div>
            <div className="text-xs text-neutral-600 truncate mt-0.5">{chatToast.text}</div>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setChatToast(null);
            }}
            className="text-neutral-400 hover:text-neutral-700 p-0.5"
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
};

export default AppShell;
