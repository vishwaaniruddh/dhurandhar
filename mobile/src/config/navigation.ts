import {
  LayoutDashboard, Users, GitBranch, UserCircle, BarChart3,
  Settings, UserCheck, CheckSquare, IndianRupee, Building, LayoutGrid,
  Clock, CalendarDays, Wallet, CalendarHeart, Warehouse, Truck, Package,
  ClipboardList, History, Upload, UserPlus, ShoppingBag, Laptop, Receipt,
  MessageSquare, Scale, Mail, Phone, Zap, GitMerge,
  Sliders, Tag, Globe, ShieldAlert, Code2, Trophy, Bot, Timer, Briefcase,
  Shield, Ticket, MapPin, Calculator, Headphones, ClipboardCheck
} from 'lucide-react-native';
import React from 'react';

export interface NavSubItem {
  to: string;
  label: string;
  icon: React.ComponentType<any>;
}

export type NavItem =
  | { isHeader: true; label: string }
  | { isDropdown: true; label: string; icon: React.ComponentType<any>; subItems: NavSubItem[] }
  | { isHeader?: false; isDropdown?: false; to: string; label: string; icon: React.ComponentType<any> };

export const adminNavItems: NavItem[] = [
  { isHeader: true, label: 'Sales Workspace' },
  { to: '/(app)/leads', icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/(app)/leads/leads', icon: Users, label: 'Leads' },
  { to: '/(app)/leads/pipeline', icon: GitBranch, label: 'Sales Pipeline' },
  { to: '/(app)/leads/visits-activity', icon: ClipboardCheck, label: 'Visits & Team Activity' },
  { to: '/(app)/leads/approvals', icon: ShieldAlert, label: 'Deal Approvals' },
  { to: '/(app)/leads/sales', icon: IndianRupee, label: 'Closed Deals' },
  { to: '/(app)/shared/contacts', icon: UserCircle, label: 'Contacts' },

  { isHeader: true, label: 'Performance & Insights' },
  { to: '/(app)/leads/leaderboard', icon: Trophy, label: 'Sales Leaderboard' },
  { to: '/(app)/leads/reports', icon: BarChart3, label: 'Reports & Analytics' },

  { isHeader: true, label: 'Lead Capture & Automation' },
  { to: '/(app)/leads/web-to-lead', icon: Code2, label: 'Web Forms' },
  { to: '/(app)/leads/lead-sources', icon: GitBranch, label: 'Lead Sources' },
  { to: '/(app)/leads/territories', icon: Globe, label: 'Territories & Routing' },
  { to: '/(app)/leads/workflows', icon: Zap, label: 'Automations' },
  { to: '/(app)/leads/auto-delegation', icon: Bot, label: 'Auto-Delegation' },
  { to: '/(app)/leads/mails', icon: Mail, label: 'Email Templates' },

  { isHeader: true, label: 'Administration' },
  { to: '/(app)/hrms/employees', icon: Users, label: 'Employees' },
  { to: '/(app)/hrms/offices', icon: MapPin, label: 'Office Locations' },
  {
    isDropdown: true,
    icon: Shield,
    label: 'CRM Settings',
    subItems: [
      { to: '/(app)/leads/custom-fields', icon: Sliders, label: 'Custom Fields' },
      { to: '/(app)/leads/tags', icon: Tag, label: 'Tags & Badges' },
      { to: '/(app)/leads/deduplicate', icon: GitMerge, label: 'Lead Deduplication' },
    ],
  },
  { to: '/(app)/shared/tracking-map', icon: MapPin, label: 'Live Location Map' },
  { to: '/(app)/shared/settings', icon: Settings, label: 'System Settings' },
];

export const saNavItems: NavItem[] = [
  { isHeader: true, label: 'My Workspace' },
  { to: '/(app)/leads/sa-dashboard', icon: LayoutDashboard, label: 'My Dashboard' },
  { to: '/(app)/leads/sa-leads', icon: Users, label: 'My Leads' },
  { to: '/(app)/leads/sa-pipeline', icon: GitBranch, label: 'My Pipeline' },
  { to: '/(app)/leads/visits-activity', icon: ClipboardCheck, label: 'Visits & Team Activity' },
  { to: '/(app)/leads/approvals', icon: ShieldAlert, label: 'Deal Approvals' },
  { to: '/(app)/leads/sa-sales', icon: IndianRupee, label: 'My Won Deals' },
  { to: '/(app)/leads/tasks', icon: CheckSquare, label: 'My Tasks' },

  { isHeader: true, label: 'Performance' },
  { to: '/(app)/leads/leaderboard', icon: Trophy, label: 'Sales Leaderboard' },

  { isHeader: true, label: 'System' },
  { to: '/(app)/shared/tracking-map', icon: MapPin, label: 'Live Location Map' },
  { to: '/(app)/shared/settings', icon: Settings, label: 'Settings' },
];

export const superadminNavItems: NavItem[] = [
  { isHeader: true, label: 'Tenant Management' },
  { to: '/(app)/superadmin', icon: Building, label: 'Tenants' },
  { to: '/(app)/superadmin/users', icon: UserCheck, label: 'Users' },
  { to: '/(app)/superadmin/apps', icon: LayoutGrid, label: 'Apps & Licenses' },

  { isHeader: true, label: 'Analytics & Tools' },
  { to: '/(app)/superadmin/analytics', icon: BarChart3, label: 'Tenant Analytics' },
  { to: '/(app)/superadmin/comparison', icon: Scale, label: 'CRM Benchmarks' },
  { to: '/(app)/superadmin/contacts', icon: Users, label: 'Global Directory' },

  { isHeader: true, label: 'System' },
  { to: '/(app)/shared/tracking-map', icon: MapPin, label: 'Live Location Map' },
  { to: '/(app)/shared/settings', icon: Settings, label: 'System Settings' },
];

export const hrmsNavItems: NavItem[] = [
  { isHeader: true, label: 'HR Workspace' },
  { to: '/(app)/hrms', icon: LayoutDashboard, label: 'HR Dashboard' },

  { isHeader: true, label: 'Personnel & Payroll' },
  { to: '/(app)/hrms/employees', icon: Users, label: 'Employees' },
  { to: '/(app)/hrms/contractors', icon: Briefcase, label: 'Contractors & Vendors' },
  { to: '/(app)/hrms/attendance', icon: Clock, label: 'Attendance' },
  { to: '/(app)/hrms/work-updates', icon: ClipboardCheck, label: 'Work Updates' },
  { to: '/(app)/hrms/overtime', icon: Timer, label: 'Overtime (OT)' },
  { to: '/(app)/hrms/expenses', icon: Receipt, label: 'Expenses & Travel' },
  { to: '/(app)/hrms/leaves', icon: CalendarDays, label: 'Leave Requests' },
  { to: '/(app)/hrms/payroll', icon: Wallet, label: 'Payroll & Salaries' },
  { to: '/(app)/hrms/loans-exit', icon: IndianRupee, label: 'Loans & Exit (F&F)' },
  { to: '/(app)/hrms/performance', icon: Trophy, label: 'Performance & OKRs' },
  { to: '/(app)/hrms/org-hub', icon: GitBranch, label: 'Org Chart & Policies' },
  { to: '/(app)/hrms/assets', icon: Laptop, label: 'Asset Management' },

  { isHeader: true, label: 'Hiring & Operations' },
  { to: '/(app)/hrms/recruitment', icon: UserPlus, label: 'Recruitment (ATS)' },
  { to: '/(app)/hrms/bulk-operations', icon: Upload, label: 'Bulk Operations' },

  { isHeader: true, label: 'Administration' },
  {
    isDropdown: true,
    icon: Shield,
    label: 'HR Settings',
    subItems: [
      { to: '/(app)/hrms/departments', icon: Building, label: 'Departments' },
      { to: '/(app)/hrms/offices', icon: MapPin, label: 'Office Locations' },
      { to: '/(app)/hrms/holidays', icon: CalendarHeart, label: 'Holiday Calendar' },
      { to: '/(app)/hrms/payroll?tab=structures', icon: Sliders, label: 'Salary Structures' },
    ],
  },
  { to: '/(app)/shared/tracking-map', icon: MapPin, label: 'Live Location Map' },
  { to: '/(app)/shared/settings', icon: Settings, label: 'Settings' },
];

export const hrmsEmployeeNavItems: NavItem[] = [
  { isHeader: true, label: 'Self Service' },
  { to: '/(app)/hrms', icon: LayoutDashboard, label: 'My Dashboard' },
  { to: '/(app)/hrms/attendance', icon: Clock, label: 'My Attendance' },
  { to: '/(app)/hrms/work-updates', icon: ClipboardCheck, label: 'My Work Updates' },
  { to: '/(app)/hrms/overtime', icon: Timer, label: 'My Overtime' },
  { to: '/(app)/hrms/expenses', icon: Receipt, label: 'My Expenses & Travel' },
  { to: '/(app)/hrms/leaves', icon: CalendarDays, label: 'My Leaves' },
  { to: '/(app)/hrms/payroll', icon: Wallet, label: 'My Payslips' },
  { to: '/(app)/hrms/loans-exit', icon: IndianRupee, label: 'Loans & Resignation' },
  { to: '/(app)/hrms/performance', icon: Trophy, label: 'My Performance' },
  { to: '/(app)/hrms/org-hub', icon: GitBranch, label: 'Org Chart & Policies' },
  { to: '/(app)/hrms/assets', icon: Laptop, label: 'My IT Assets' },
  { to: '/(app)/hrms/holidays', icon: CalendarHeart, label: 'Holidays' },

  { isHeader: true, label: 'System' },
  { to: '/(app)/shared/tracking-map', icon: MapPin, label: 'Live Location Map' },
  { to: '/(app)/shared/settings', icon: Settings, label: 'Settings' },
];

export const inventoryNavItems: NavItem[] = [
  { isHeader: true, label: 'Overview' },
  { to: '/(app)/inventory', icon: LayoutDashboard, label: 'Dashboard' },

  { isHeader: true, label: 'Product & Stock' },
  { to: '/(app)/inventory/products', icon: Package, label: 'Product Catalog' },
  { to: '/(app)/inventory/warehouses', icon: Warehouse, label: 'Warehouses' },
  { to: '/(app)/inventory/logs', icon: History, label: 'Stock Movement Logs' },

  { isHeader: true, label: 'Orders & Partners' },
  { to: '/(app)/inventory/orders', icon: ClipboardList, label: 'Purchase Orders' },
  { to: '/(app)/inventory/sales-orders', icon: ShoppingBag, label: 'Sales Orders' },
  { to: '/(app)/inventory/suppliers', icon: Users, label: 'Suppliers' },

  { isHeader: true, label: 'Logistics & Ops' },
  { to: '/(app)/inventory/couriers', icon: Truck, label: 'Courier Tracker' },
  { to: '/(app)/inventory/bulk-operations', icon: Upload, label: 'Bulk Operations' },
  { to: '/(app)/shared/tracking-map', icon: MapPin, label: 'Live Location Map' },

  { isHeader: true, label: 'Administration' },
  { to: '/(app)/hrms/employees', icon: Users, label: 'Employees' },
  { to: '/(app)/hrms/offices', icon: MapPin, label: 'Office Locations' },
  { to: '/(app)/shared/settings', icon: Settings, label: 'Settings' },
];

export const accountingNavItems: NavItem[] = [
  { isHeader: true, label: 'Overview' },
  { to: '/(app)/accounting', icon: LayoutDashboard, label: 'Dashboard' },

  { isHeader: true, label: 'Transactions & Ledger' },
  { to: '/(app)/accounting/accounts', icon: Building, label: 'Chart of Accounts' },
  { to: '/(app)/accounting/journals', icon: ClipboardList, label: 'Journal Ledger' },
  { to: '/(app)/accounting/transactions', icon: Wallet, label: 'Bank Transactions' },

  { isHeader: true, label: 'Sales & Purchases' },
  { to: '/(app)/accounting/invoices', icon: Receipt, label: 'Invoices' },
  { to: '/(app)/accounting/bills', icon: ClipboardList, label: 'Supplier Bills' },
  { to: '/(app)/accounting/suppliers', icon: Users, label: 'Suppliers' },

  { isHeader: true, label: 'Financial Reports' },
  { to: '/(app)/accounting/reports', icon: BarChart3, label: 'Financial Statements' },
  { to: '/(app)/shared/tracking-map', icon: MapPin, label: 'Live Location Map' },

  { isHeader: true, label: 'Administration' },
  { to: '/(app)/hrms/employees', icon: Users, label: 'Employees' },
  { to: '/(app)/hrms/offices', icon: MapPin, label: 'Office Locations' },
  { to: '/(app)/shared/settings', icon: Settings, label: 'Settings' },
];

export const servicedeskNavItems: NavItem[] = [
  { isHeader: true, label: 'Overview' },
  { to: '/(app)/servicedesk', icon: LayoutDashboard, label: 'Dashboard' },

  { isHeader: true, label: 'Tickets' },
  { to: '/(app)/servicedesk/tickets', icon: Ticket, label: 'All Tickets' },
  { to: '/(app)/servicedesk/my-tickets', icon: MessageSquare, label: 'My Tickets' },
  { to: '/(app)/shared/tracking-map', icon: MapPin, label: 'Live Location Map' },

  { isHeader: true, label: 'Administration' },
  { to: '/(app)/hrms/employees', icon: Users, label: 'Employees' },
  { to: '/(app)/hrms/offices', icon: MapPin, label: 'Office Locations' },
  { to: '/(app)/shared/settings', icon: Settings, label: 'Settings' },
];

export const messagingNavItems: NavItem[] = [
  { isHeader: true, label: 'Overview' },
  { to: '/(app)/messaging', icon: LayoutDashboard, label: 'Dashboard' },

  { isHeader: true, label: 'Outreach Channels' },
  { to: '/(app)/messaging/mail', icon: Mail, label: 'Email Campaigns' },
  { to: '/(app)/messaging/whatsapp', icon: MessageSquare, label: 'WhatsApp Broadcast' },
  { to: '/(app)/messaging/sms', icon: Phone, label: 'SMS Outreach' },
  { to: '/(app)/shared/tracking-map', icon: MapPin, label: 'Live Location Map' },

  { isHeader: true, label: 'System' },
  { to: '/(app)/hrms/employees', icon: Users, label: 'Employees' },
  { to: '/(app)/shared/settings', icon: Settings, label: 'Settings' },
];

export function inferActiveAppFromPath(pathname: string, fallbackApp: string | null): string {
  if (pathname.startsWith('/superadmin')) return 'superadmin';
  if (pathname.startsWith('/hrms')) return 'hrms';
  if (pathname.startsWith('/inventory')) return 'inventory';
  if (pathname.startsWith('/accounting')) return 'accounting';
  if (pathname.startsWith('/servicedesk')) return 'servicedesk';
  if (pathname.startsWith('/messaging')) return 'messaging';
  if (pathname.startsWith('/leads')) return 'crm';
  return fallbackApp || 'crm';
}

export function getNavItemsForWorkspace(role: string, activeApp: string): NavItem[] {
  if (role === 'Superadmin') return superadminNavItems;
  if (activeApp === 'hrms') {
    const isHRMSAdmin = ['Admin', 'Manager', 'Superadmin'].includes(role);
    return isHRMSAdmin ? hrmsNavItems : hrmsEmployeeNavItems;
  }
  if (activeApp === 'inventory') {
    const isInvAdmin = ['Admin', 'Manager', 'Superadmin'].includes(role);
    if (isInvAdmin) return inventoryNavItems;
    const allowedRoutes = new Set([
      '/(app)/inventory',
      '/(app)/inventory/products',
      '/(app)/inventory/sales-orders',
      '/(app)/inventory/couriers',
      '/(app)/shared/tracking-map',
      '/(app)/shared/settings',
    ]);
    return inventoryNavItems.filter(
      (item) => ('isHeader' in item && item.isHeader && item.label !== 'Administration') || ('to' in item && allowedRoutes.has(item.to))
    );
  }
  if (activeApp === 'accounting') return accountingNavItems;
  if (activeApp === 'servicedesk') return servicedeskNavItems;
  if (activeApp === 'messaging') return messagingNavItems;
  if (role === 'Sales Associate' || role === 'Employee') return saNavItems;
  return adminNavItems;
}

export function getWorkspaceLabel(role: string, activeApp: string): string {
  if (role === 'Superadmin') return 'Superadmin Console';
  switch (activeApp) {
    case 'hrms':
      return 'HRMS Module';
    case 'inventory':
      return 'Inventory Module';
    case 'accounting':
      return 'Accounting Module';
    case 'servicedesk':
      return 'ServiceDesk Module';
    case 'messaging':
      return 'Messaging Module';
    default:
      return 'CRM & Leads Module';
  }
}

export function getHeaderTitle(pathname: string): string {
  if (pathname === '/more') return 'More & Tools';
  if (pathname === '/leads') return 'CRM Dashboard Overview';
  if (pathname === '/leads/leads') return 'Leads Management';
  if (pathname === '/leads/pipeline') return 'Sales Pipeline';
  if (pathname === '/leads/visits-activity') return 'Visits & Team Activity';
  if (pathname === '/leads/approvals') return 'Deal Approval Requests';
  if (pathname === '/leads/sales') return 'Closed Deals & Revenue';
  if (pathname === '/leads/leaderboard') return 'Sales Performance Leaderboard';
  if (pathname === '/leads/reports') return 'Sales Reports & Analytics';
  if (pathname === '/leads/web-to-lead') return 'Web-to-Lead Forms';
  if (pathname === '/leads/lead-sources') return 'Lead Sources';
  if (pathname === '/leads/territories') return 'Territories & Routing';
  if (pathname === '/leads/workflows') return 'Workflow Automations';
  if (pathname === '/leads/auto-delegation') return 'Auto-Delegation';
  if (pathname === '/leads/mails') return 'Email Templates';
  if (pathname === '/leads/custom-fields') return 'Custom Fields';
  if (pathname === '/leads/tags') return 'Tags & Badges';
  if (pathname === '/leads/deduplicate') return 'Lead Deduplication';
  if (pathname === '/leads/sa-dashboard') return 'Sales Associate Dashboard';
  if (pathname === '/leads/sa-leads') return 'My Assigned Leads';
  if (pathname === '/leads/sa-pipeline') return 'My Sales Pipeline';
  if (pathname === '/leads/sa-sales') return 'My Won Deals';
  if (pathname === '/leads/tasks') return 'My Tasks & Follow-ups';

  if (pathname === '/hrms') return 'HR Dashboard Overview';
  if (pathname === '/hrms/employees') return 'Employee Directory';
  if (pathname === '/hrms/contractors') return 'Contractors & Vendors';
  if (pathname === '/hrms/attendance') return 'Attendance & Biometrics';
  if (pathname === '/hrms/work-updates') return 'Work Updates';
  if (pathname === '/hrms/overtime') return 'Overtime (OT) Management';
  if (pathname === '/hrms/leaves') return 'Leave Management';
  if (pathname === '/hrms/payroll') return 'Payroll & Salaries';
  if (pathname === '/hrms/payslip') return 'Salary Payslip';
  if (pathname === '/hrms/assets') return 'IT Asset Management';
  if (pathname === '/hrms/recruitment') return 'Recruitment (ATS)';
  if (pathname === '/hrms/bulk-operations') return 'Bulk Operations';
  if (pathname === '/hrms/departments') return 'Departments & Designations';
  if (pathname === '/hrms/offices') return 'Office Locations';
  if (pathname === '/hrms/holidays') return 'Holiday Calendar';

  if (pathname === '/inventory') return 'Inventory Dashboard';
  if (pathname === '/inventory/products') return 'Product Catalog';
  if (pathname === '/inventory/warehouses') return 'Warehouses';
  if (pathname === '/inventory/logs') return 'Stock Movement Logs';
  if (pathname === '/inventory/orders') return 'Purchase Orders';
  if (pathname === '/inventory/sales-orders') return 'Sales Orders';
  if (pathname === '/inventory/suppliers') return 'Suppliers';
  if (pathname === '/inventory/couriers') return 'Courier Tracker';
  if (pathname === '/inventory/bulk-operations') return 'Bulk Operations';

  if (pathname === '/accounting') return 'Accounting Dashboard';
  if (pathname === '/accounting/accounts') return 'Chart of Accounts';
  if (pathname === '/accounting/journals') return 'Journal Ledger';
  if (pathname === '/accounting/transactions') return 'Bank Transactions';
  if (pathname === '/accounting/invoices') return 'Invoices';
  if (pathname === '/accounting/bills') return 'Supplier Bills';
  if (pathname === '/accounting/suppliers') return 'Suppliers';
  if (pathname === '/accounting/reports') return 'Financial Statements';

  if (pathname === '/servicedesk') return 'ServiceDesk Dashboard';
  if (pathname === '/servicedesk/tickets') return 'All Support Tickets';
  if (pathname === '/servicedesk/my-tickets') return 'My Assigned Tickets';

  if (pathname === '/messaging') return 'Messaging Hub';
  if (pathname === '/messaging/mail') return 'Email Campaigns';
  if (pathname === '/messaging/whatsapp') return 'WhatsApp Broadcast';
  if (pathname === '/messaging/sms') return 'SMS Outreach';

  if (pathname === '/superadmin') return 'Tenant Management';
  if (pathname === '/superadmin/users') return 'Users';
  if (pathname === '/superadmin/apps') return 'Apps & Licenses';
  if (pathname === '/superadmin/analytics') return 'Tenant Analytics';
  if (pathname === '/superadmin/comparison') return 'CRM Benchmarks';
  if (pathname === '/superadmin/contacts') return 'Global Directory';

  if (pathname === '/shared/chat') return 'Team Chat';
  if (pathname === '/shared/meetings') return 'Video Meetings';
  if (pathname === '/shared/contacts') return 'Contacts Directory';
  if (pathname === '/shared/users') return 'Employee Directory';
  if (pathname === '/shared/settings') return 'System Settings';
  if (pathname === '/shared/tracking-map') return 'Live Location Map';
  return 'Dhurandhar ERP';
}

export interface WorkspaceCatalogItem {
  id: string;
  label: string;
  shortLabel: string;
  color: string;
  defaultRoute: string;
  icon: React.ComponentType<any>;
}

export const WORKSPACE_CATALOG: Record<string, WorkspaceCatalogItem> = {
  crm: {
    id: 'crm',
    label: 'CRM & Leads',
    shortLabel: 'CRM',
    color: '#1D4ED8',
    defaultRoute: '/(app)/leads',
    icon: Briefcase,
  },
  hrms: {
    id: 'hrms',
    label: 'HRMS & Payroll',
    shortLabel: 'HRMS',
    color: '#18181B',
    defaultRoute: '/(app)/hrms',
    icon: Users,
  },
  inventory: {
    id: 'inventory',
    label: 'Inventory & Orders',
    shortLabel: 'Inventory',
    color: '#DC2626',
    defaultRoute: '/(app)/inventory',
    icon: Package,
  },
  accounting: {
    id: 'accounting',
    label: 'Accounting & Ledger',
    shortLabel: 'Accounts',
    color: '#1D4ED8',
    defaultRoute: '/(app)/accounting',
    icon: Calculator,
  },
  messaging: {
    id: 'messaging',
    label: 'Messaging Hub',
    shortLabel: 'Messaging',
    color: '#18181B',
    defaultRoute: '/(app)/messaging',
    icon: MessageSquare,
  },
  servicedesk: {
    id: 'servicedesk',
    label: 'ServiceDesk',
    shortLabel: 'Support',
    color: '#DC2626',
    defaultRoute: '/(app)/servicedesk',
    icon: Headphones,
  },
  superadmin: {
    id: 'superadmin',
    label: 'Superadmin Console',
    shortLabel: 'Admin',
    color: '#18181B',
    defaultRoute: '/(app)/superadmin',
    icon: Shield,
  },
};

export function getAccessibleWorkspaces(role: string, assignedApps?: string[] | null): WorkspaceCatalogItem[] {
  if (role === 'Superadmin') {
    return [WORKSPACE_CATALOG.superadmin];
  }
  const list = Array.isArray(assignedApps) && assignedApps.length > 0 ? assignedApps : ['crm', 'hrms', 'inventory'];
  const out: WorkspaceCatalogItem[] = [];
  for (const id of list) {
    const meta = WORKSPACE_CATALOG[id];
    if (!meta) continue;
    if (id === 'crm' && (role === 'Sales Associate' || role === 'Employee')) {
      out.push({ ...meta, defaultRoute: '/(app)/leads/sa-dashboard' });
    } else {
      out.push(meta);
    }
  }
  return out.length > 0 ? out : [WORKSPACE_CATALOG.crm];
}

export interface FlattenedScreenItem {
  to: string;
  label: string;
  icon: React.ComponentType<any>;
  section: string;
}

export function flattenWorkspaceScreens(role: string, appId: string): FlattenedScreenItem[] {
  const nav = getNavItemsForWorkspace(role, appId);
  const out: FlattenedScreenItem[] = [];
  let currentSection = 'Overview';
  for (const item of nav) {
    if ('isHeader' in item && item.isHeader) {
      currentSection = item.label;
      continue;
    }
    if ('isDropdown' in item && item.isDropdown) {
      for (const sub of item.subItems) {
        out.push({ to: sub.to, label: sub.label, icon: sub.icon, section: item.label });
      }
      continue;
    }
    const navLink = item as { to: string; label: string; icon: React.ComponentType<any> };
    out.push({ to: navLink.to, label: navLink.label, icon: navLink.icon, section: currentSection });
  }
  return out;
}

export interface SegregatedMoreItem {
  to: string;
  label: string;
  icon: React.ComponentType<any>;
  badgeKey?:
    | 'tasks'
    | 'approvals'
    | 'contacts'
    | 'live'
    | 'leaves'
    | 'overtime'
    | 'expenses'
    | 'appraisals'
    | 'contractors'
    | 'assets'
    | 'recruitment'
    | 'work_updates';
  subtitle?: string;
  accentColor?: string;
  showDivider?: boolean;
}

export interface SegregatedMoreSection {
  id: string;
  title: string;
  layout: 'bento' | 'two-col' | 'list';
  rightCounterKey?: 'hrms_approvals';
  items: SegregatedMoreItem[];
}

const PRIMARY_BOTTOM_ROUTES_BY_APP: Record<string, Set<string>> = {
  crm: new Set([
    '/(app)/leads',
    '/(app)/leads/sa-dashboard',
    '/(app)/leads/leads',
    '/(app)/leads/sa-leads',
    '/(app)/leads/pipeline',
    '/(app)/leads/sa-pipeline',
    '/(app)/leads/sales',
    '/(app)/leads/sa-sales',
  ]),
  hrms: new Set(['/(app)/hrms', '/(app)/hrms/attendance', '/(app)/hrms/payroll', '/(app)/hrms/employees']),
  inventory: new Set([
    '/(app)/inventory',
    '/(app)/inventory/products',
    '/(app)/inventory/orders',
    '/(app)/inventory/warehouses',
  ]),
  accounting: new Set([
    '/(app)/accounting',
    '/(app)/accounting/invoices',
    '/(app)/accounting/reports',
    '/(app)/accounting/accounts',
  ]),
};

export function getSegregatedMoreSections(role: string, activeApp: string): SegregatedMoreSection[] {
  if (role !== 'Superadmin' && activeApp === 'crm') {
    if (role === 'Sales Associate' || role === 'Employee') {
      return [
        {
          id: 'daily',
          title: 'Daily Execution',
          layout: 'bento',
          items: [
            { to: '/(app)/leads/visits-activity', label: 'Visits & Team Activity', icon: ClipboardCheck, accentColor: '#0284C7' },
            { to: '/(app)/leads/tasks', label: 'My Tasks', icon: CheckSquare, badgeKey: 'tasks', accentColor: '#1D4ED8' },
            { to: '/(app)/leads/approvals', label: 'Deal Approvals', icon: ShieldAlert, badgeKey: 'approvals', accentColor: '#DC2626' },
            { to: '/(app)/shared/tracking-map', label: 'Live Field Map', icon: MapPin, badgeKey: 'live', accentColor: '#059669' },
          ],
        },
        {
          id: 'insights',
          title: 'Performance & Insights',
          layout: 'two-col',
          items: [{ to: '/(app)/leads/leaderboard', label: 'Sales Leaderboard', icon: Trophy }],
        },
        {
          id: 'admin',
          title: 'Administration',
          layout: 'list',
          items: [{ to: '/(app)/shared/settings', label: 'System Settings', icon: Settings }],
        },
      ];
    }

    return [
      {
        id: 'daily',
        title: 'Daily Execution',
        layout: 'bento',
        items: [
          { to: '/(app)/leads/visits-activity', label: 'Visits & Team Activity', icon: ClipboardCheck, accentColor: '#0284C7' },
          { to: '/(app)/leads/tasks', label: 'Tasks & Follow-ups', icon: CheckSquare, badgeKey: 'tasks', accentColor: '#1D4ED8' },
          { to: '/(app)/leads/approvals', label: 'Deal Approvals', icon: ShieldAlert, badgeKey: 'approvals', accentColor: '#DC2626' },
          { to: '/(app)/shared/contacts', label: 'Contacts', icon: UserCircle, badgeKey: 'contacts' },
          { to: '/(app)/shared/tracking-map', label: 'Live Field Map', icon: MapPin, badgeKey: 'live', accentColor: '#1D4ED8' },
        ],
      },
      {
        id: 'insights',
        title: 'Performance & Insights',
        layout: 'two-col',
        items: [
          { to: '/(app)/leads/leaderboard', label: 'Sales Leaderboard', icon: Trophy },
          { to: '/(app)/leads/reports', label: 'Reports & Analytics', icon: BarChart3 },
        ],
      },
      {
        id: 'capture',
        title: 'Capture & Automation',
        layout: 'two-col',
        items: [
          { to: '/(app)/leads/web-to-lead', label: 'Web Forms', icon: Code2 },
          { to: '/(app)/leads/lead-sources', label: 'Lead Sources', icon: GitBranch },
          { to: '/(app)/leads/territories', label: 'Territories & Routing', icon: Globe },
          { to: '/(app)/leads/workflows', label: 'Automations', icon: Zap },
          { to: '/(app)/leads/auto-delegation', label: 'Auto-Delegation', icon: Bot },
          { to: '/(app)/leads/mails', label: 'Email Templates', icon: Mail },
        ],
      },
      {
        id: 'admin',
        title: 'Administration',
        layout: 'list',
        items: [
          { to: '/(app)/hrms/employees', label: 'Employees', icon: Users },
          { to: '/(app)/hrms/offices', label: 'Office Locations', icon: MapPin },
          { to: '/(app)/leads/custom-fields', label: 'Custom Fields', icon: Sliders },
          { to: '/(app)/leads/tags', label: 'Tags & Badges', icon: Tag },
          { to: '/(app)/leads/deduplicate', label: 'Lead Deduplication', icon: GitMerge },
          { to: '/(app)/shared/settings', label: 'System Settings', icon: Settings },
        ],
      },
    ];
  }

  if (role !== 'Superadmin' && activeApp === 'hrms') {
    if (role === 'Employee' || role === 'Sales Associate') {
      return [
        {
          id: 'ess_self',
          title: 'Self Service',
          layout: 'list',
          items: [
            { to: '/(app)/hrms/work-updates', label: 'My Work Updates', subtitle: 'Progress notes, media & GPS', icon: ClipboardCheck, badgeKey: 'work_updates', accentColor: '#1D4ED8' },
            { to: '/(app)/hrms/overtime', label: 'My Overtime', subtitle: 'Claim & review extra hours', icon: Timer, accentColor: '#1D4ED8' },
            { to: '/(app)/hrms/expenses', label: 'My Expenses & Travel', subtitle: 'Bills, mileage & reimbursements', icon: Receipt, accentColor: '#1D4ED8' },
            { to: '/(app)/hrms/leaves', label: 'My Leaves', subtitle: 'Balances & time-off requests', icon: CalendarDays, accentColor: '#1D4ED8' },
            { to: '/(app)/hrms/payroll', label: 'My Payslips', subtitle: 'Monthly statements & tax', icon: Wallet },
            { to: '/(app)/hrms/loans-exit', label: 'Loans & Resignation', subtitle: 'Advances, EMIs & F&F exit status', icon: IndianRupee, accentColor: '#1D4ED8' },
            { to: '/(app)/hrms/performance', label: 'My Performance & OKRs', subtitle: 'Goals, self-reviews & kudos', icon: Trophy, accentColor: '#1D4ED8' },
            { to: '/(app)/hrms/org-hub', label: 'Org Chart & HR Policies', subtitle: 'Reporting lines, handbook & training', icon: GitBranch, accentColor: '#1D4ED8' },
            { to: '/(app)/hrms/assets', label: 'My IT Assets', subtitle: 'Assigned hardware & devices', icon: Laptop },
            { to: '/(app)/hrms/holidays', label: 'Holidays', subtitle: 'Annual holiday calendar', icon: CalendarHeart },
          ],
        },
        {
          id: 'ess_sys',
          title: 'System',
          layout: 'list',
          items: [
            { to: '/(app)/shared/tracking-map', label: 'Live Location Map', subtitle: 'Field GPS telemetry', icon: MapPin, badgeKey: 'live' },
            { to: '/(app)/shared/settings', label: 'System Settings', subtitle: 'Preferences & offline sync', icon: Settings },
          ],
        },
      ];
    }

    return [
      {
        id: 'hrms_approvals',
        title: 'Approvals & Requests',
        layout: 'list',
        rightCounterKey: 'hrms_approvals',
        items: [
          {
            to: '/(app)/hrms/leaves',
            label: 'Leave Requests Inbox',
            subtitle: 'Annual, sick & comp-off',
            icon: CalendarDays,
            badgeKey: 'leaves',
            accentColor: '#1D4ED8',
          },
          {
            to: '/(app)/hrms/overtime',
            label: 'Overtime Review Queue',
            subtitle: 'Shift extensions & logs',
            icon: Timer,
            badgeKey: 'overtime',
            accentColor: '#1D4ED8',
          },
          {
            to: '/(app)/hrms/expenses',
            label: 'Expense & Travel Claims',
            subtitle: 'Receipts, mileage & payouts',
            icon: Receipt,
            badgeKey: 'expenses',
            accentColor: '#1D4ED8',
          },
          {
            to: '/(app)/hrms/loans-exit',
            label: 'Loans & Exit (F&F)',
            subtitle: 'Salary advances, EMIs & final settlement',
            icon: IndianRupee,
            accentColor: '#1D4ED8',
          },
          {
            to: '/(app)/hrms/performance',
            label: 'Performance & OKRs',
            subtitle: 'Cycles, goals & appraisals',
            icon: Trophy,
            badgeKey: 'appraisals',
            accentColor: '#1D4ED8',
          },
          {
            to: '/(app)/hrms/org-hub',
            label: 'Org Chart, Policies & LMS',
            subtitle: 'Reporting tree, handbook & courses',
            icon: GitBranch,
            accentColor: '#1D4ED8',
          },
        ],
      },
      {
        id: 'hrms_workforce',
        title: 'Workforce & Operations',
        layout: 'list',
        items: [
          {
            to: '/(app)/hrms/work-updates',
            label: 'Periodic Work Updates',
            subtitle: 'Intervals, team check-ins & GPS',
            icon: ClipboardCheck,
            badgeKey: 'work_updates',
            accentColor: '#1D4ED8',
          },
          {
            to: '/(app)/hrms/contractors',
            label: 'Contractors & Vendors Directory',
            subtitle: 'External agencies & SLAs',
            icon: Briefcase,
            badgeKey: 'contractors',
          },
          {
            to: '/(app)/hrms/assets',
            label: 'Asset Management',
            subtitle: 'Laptops, IDs & hardware',
            icon: Laptop,
            badgeKey: 'assets',
          },
          {
            to: '/(app)/hrms/recruitment',
            label: 'Recruitment Pipeline',
            subtitle: 'Openings & interview stages',
            icon: UserPlus,
            badgeKey: 'recruitment',
          },
          {
            to: '/(app)/hrms/bulk-operations',
            label: 'Bulk Operations',
            subtitle: 'CSV imports & mass onboarding',
            icon: Upload,
          },
          {
            to: '/(app)/shared/tracking-map',
            label: 'Live Location Map',
            subtitle: 'GPS travel trail & check-ins',
            icon: MapPin,
            badgeKey: 'live',
          },
        ],
      },
      {
        id: 'hrms_config',
        title: 'Configuration',
        layout: 'list',
        items: [
          {
            to: '/(app)/hrms/holidays',
            label: 'Shift & Holiday Policies',
            subtitle: 'Rosters, grace periods & calendars',
            icon: CalendarHeart,
          },
          {
            to: '/(app)/hrms/departments',
            label: 'Departments & Designations',
            subtitle: 'Org units & reporting lines',
            icon: Building,
          },
          {
            to: '/(app)/hrms/offices',
            label: 'Office Locations',
            subtitle: 'Addresses, GPS coordinates & geofencing',
            icon: MapPin,
          },
          {
            to: '/(app)/hrms/payroll?tab=structures',
            label: 'Payroll Rules & Structures',
            subtitle: 'Packages, templates & deductions',
            icon: Sliders,
          },
          {
            to: '/(app)/shared/settings',
            label: 'System Settings',
            subtitle: 'App preferences & updates',
            icon: Settings,
          },
        ],
      },
    ];
  }

  const nav = getNavItemsForWorkspace(role, activeApp);
  const skipRoutes = role === 'Superadmin' ? new Set<string>() : PRIMARY_BOTTOM_ROUTES_BY_APP[activeApp] || new Set<string>();
  const sections: SegregatedMoreSection[] = [];
  let current: SegregatedMoreSection | null = null;

  const ensureSection = (title: string, layout: 'bento' | 'two-col' | 'list' = 'two-col') => {
    const existing = sections.find((s) => s.title === title);
    if (existing) return existing;
    const next: SegregatedMoreSection = {
      id: `${title}-${sections.length}`,
      title,
      layout,
      items: [],
    };
    sections.push(next);
    return next;
  };

  for (const item of nav) {
    if ('isHeader' in item && item.isHeader) {
      const upper = item.label.toUpperCase();
      const layout = upper.includes('ADMIN') || upper.includes('SYSTEM') ? 'list' : 'two-col';
      current = ensureSection(item.label, layout);
      continue;
    }
    if ('isDropdown' in item && item.isDropdown) {
      const sec = ensureSection(item.label, 'list');
      for (const sub of item.subItems) {
        if (!skipRoutes.has(sub.to)) {
          sec.items.push({ to: sub.to, label: sub.label, icon: sub.icon });
        }
      }
      continue;
    }
    const navLink = item as { to: string; label: string; icon: React.ComponentType<any> };
    if (skipRoutes.has(navLink.to)) continue;
    const sec = current || ensureSection('Workspace Tools', 'two-col');
    sec.items.push({
      to: navLink.to,
      label: navLink.label,
      icon: navLink.icon,
      badgeKey: navLink.to === '/(app)/shared/tracking-map' ? 'live' : undefined,
    });
  }

  return sections.filter((s) => s.items.length > 0);
}
