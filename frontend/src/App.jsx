import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import AppShell from './components/layout/AppShell';
import { basePath, apiBaseUrl } from './utils/env.js';
import { isStaffRole } from './utils/roles.js';
import { AuthProvider, useAuth } from './context/AuthContext';
import { NotificationProvider } from './components/NotificationContext';
import Dashboard from './features/leads/pages/Dashboard';
import LeadsTable from './features/leads/pages/LeadsTable';
import Reports from './features/leads/pages/Reports';
import Pipeline from './features/leads/pages/Pipeline';
import Contacts from './pages/Contacts';
import SettingsPage from './pages/SettingsPage';
import OrgSetupWizard from './pages/OrgSetupWizard';
import HelpCenter from './pages/HelpCenter';
import LeadSources from './features/leads/pages/LeadSources';
import EmailTemplates from './features/leads/pages/EmailTemplates';
import Workflows from './features/leads/pages/Workflows';
import Deduplicate from './features/leads/pages/Deduplicate';
import CustomFields from './features/leads/pages/CustomFields';
import Tags from './features/leads/pages/Tags';
import Territories from './features/leads/pages/Territories';
import Approvals from './features/leads/pages/Approvals';
import WebToLead from './features/leads/pages/WebToLead';
import AutoDelegation from './features/leads/pages/AutoDelegation';
import Leaderboard from './features/leads/pages/Leaderboard';
import Sales from './features/leads/pages/Sales';
import Tenants from './features/superadmin/pages/Tenants';
import TenantReports from './features/superadmin/pages/TenantReports';
import Apps from './features/superadmin/pages/Apps';
import Comparison from './features/superadmin/pages/Comparison';
import DatabaseSync from './features/superadmin/pages/DatabaseSync';
import TenantUsers from './features/superadmin/pages/TenantUsers';
import AppReleases from './features/superadmin/pages/AppReleases';
import GlobalChatPage from './pages/GlobalChatPage';
import MeetingsPage from './pages/MeetingsPage';
import MeetingRoom from './pages/MeetingRoom';
import Login from './pages/Login';
import LandingPage from './pages/LandingPage';
import PricingPage from './pages/PricingPage';
import SignupTrialPage from './pages/SignupTrialPage';
import ResetPassword from './pages/ResetPassword';
import SADashboard from './features/leads/pages/SADashboard';
import SAMyLeads from './features/leads/pages/SAMyLeads';
import SAPipeline from './features/leads/pages/SAPipeline';
import SATasks from './features/leads/pages/SATasks';
import VisitsAndActivity from './features/leads/pages/VisitsAndActivity';
import HRMSDashboard from './features/hrms/pages/HRMSDashboard';
import HRMSEmployees from './features/hrms/pages/Employees';
import HRMSEmployeeSettings from './features/hrms/pages/EmployeeSettingsPage';
import HRMSDepartments from './features/hrms/pages/Departments';
import HRMSOffices from './features/hrms/pages/Offices';
import HRMSAttendance from './features/hrms/pages/Attendance';
import HRMSOvertime from './features/hrms/pages/Overtime';
import HRMSExpenses from './features/hrms/pages/Expenses';
import HRMSContractors from './features/hrms/pages/Contractors';
import HRMSLeaveManagement from './features/hrms/pages/LeaveManagement';
import HRMSPayroll from './features/hrms/pages/Payroll';
import HRMSHolidays from './features/hrms/pages/Holidays';
import HRMSBulkOperations from './features/hrms/pages/BulkOperations';
import HRMSRecruitment from './features/hrms/pages/Recruitment';
import HRMSAssets from './features/hrms/pages/Assets';
import HRMSWorkUpdates from './features/hrms/pages/WorkUpdates';
import HRMSPerformance from './features/hrms/pages/Performance';
import HRMSOrgPolicyHub from './features/hrms/pages/OrgPolicyHub';
import HRMSLoansAndExit from './features/hrms/pages/LoansAndExit';
import HRMSPayslipPage from './features/hrms/pages/PayslipPage';
import SelectApp from './pages/SelectApp';
import { useSettings } from './components/SettingsContext';
import { I18nProvider, useI18n } from './i18n/I18nContext';
import LiveTrackingMapV2 from './features/tracking/LiveTrackingMapV2';
import { CRMProvider } from './features/leads/context/CRMContext';
import { HRMSProvider } from './features/hrms/context/HRMSContext';
import { Outlet } from 'react-router-dom';
import { InventoryProvider } from './features/inventory/context/InventoryContext';

// Global Fetch Interceptor to attach JWT token and X-Session-ID
const originalFetch = window.fetch;
window.fetch = async function () {
  let [resource, config] = arguments;
  const token = localStorage.getItem('crm_token');
  const sessionId = localStorage.getItem('crm_session_id');
  if (token && typeof resource === 'string' && resource.includes(apiBaseUrl)) {
    if (!config) config = {};
    if (!config.headers) config.headers = {};
    config.headers['Authorization'] = `Bearer ${token}`;
    if (sessionId) {
      config.headers['X-Session-ID'] = sessionId;
    }
  }
  const response = await originalFetch(resource, config);
  if (response.status === 401) {
    try {
      const clone = response.clone();
      const body = await clone.json();
      if (body && body.code === 'SESSION_REVOKED') {
        localStorage.clear();
        alert('Security Alert: Your session was terminated because your account was signed in from another device. Multiple simultaneous logins are prohibited.');
        window.location.href = basePath + '/login';
      }
    } catch (e) {}
  }
  return response;
};
import InventoryDashboard from './features/inventory/pages/InventoryDashboard';
import InventoryProducts from './features/inventory/pages/Products';
import InventoryWarehouses from './features/inventory/pages/Warehouses';
import InventoryStockLogs from './features/inventory/pages/StockLogs';
import InventorySuppliers from './features/inventory/pages/Suppliers';
import InventoryPurchaseOrders from './features/inventory/pages/PurchaseOrders';
import InventoryCourierTracker from './features/inventory/pages/CourierTracker';
import InventorySalesOrders from './features/inventory/pages/SalesOrders';
import InventoryBulkOperations from './features/inventory/pages/InventoryBulk';
import { AccountingProvider } from './features/accounting/context/AccountingContext';
import AccountingDashboard from './features/accounting/pages/AccountingDashboard';
import ChartOfAccounts from './features/accounting/pages/ChartOfAccounts';
import JournalLedger from './features/accounting/pages/JournalLedger';
import Invoices from './features/accounting/pages/Invoices';
import Bills from './features/accounting/pages/Bills';
import Transactions from './features/accounting/pages/Transactions';
import FinancialStatements from './features/accounting/pages/FinancialStatements';
import { ServiceDeskProvider } from './features/servicedesk/context/ServiceDeskContext';
import ServiceDeskDashboard from './features/servicedesk/pages/ServiceDeskDashboard';
import SDTickets from './features/servicedesk/pages/Tickets';
import SDTicketDetail from './features/servicedesk/pages/TicketDetail';
import SDMyTickets from './features/servicedesk/pages/MyTickets';
import { MessagingProvider } from './features/messaging/context/MessagingContext';
import MessagingDashboard from './features/messaging/pages/MessagingDashboard';
import MailPage from './features/messaging/pages/MailPage';
import WhatsAppPage from './features/messaging/pages/WhatsAppPage';
import SMSPage from './features/messaging/pages/SMSPage';

const CRMLayout = () => (
  <CRMProvider>
    <Outlet />
  </CRMProvider>
);

const HRMSLayout = () => (
  <HRMSProvider>
    <Outlet />
  </HRMSProvider>
);

const InventoryLayout = () => (
  <InventoryProvider>
    <Outlet />
  </InventoryProvider>
);

const AccountingLayout = () => (
  <AccountingProvider>
    <Outlet />
  </AccountingProvider>
);

const ServiceDeskLayout = () => (
  <ServiceDeskProvider>
    <Outlet />
  </ServiceDeskProvider>
);

const MessagingLayout = () => (
  <MessagingProvider>
    <Outlet />
  </MessagingProvider>
);

const ProtectedRoute = ({ children, allowedRoles = [] }) => {
  const { user, loading } = useAuth();
  
  if (loading) {
    return <div style={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff' }}>Loading Workspace...</div>;
  }
  
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  
  // Guard role
  if (allowedRoles.length > 0 && !allowedRoles.includes(user.role)) {
    if (user.role === 'Superadmin') return <Navigate to="/superadmin/tenants" replace />;
    if (isStaffRole(user.role)) {
      const userApps = user.apps || [];
      if (user.role === 'Employee' && userApps.includes('hrms')) {
        return <Navigate to="/feature/hrms" replace />;
      }
      if (userApps.includes('crm')) {
        return <Navigate to="/feature/leads/sa/dashboard" replace />;
      }
      return <Navigate to="/select-app" replace />;
    }
    return <Navigate to="/feature/leads" replace />;
  }

  // Guard apps
  const path = window.location.pathname;
  const userApps = user.apps || [];
  if (user.role !== 'Superadmin') {
    if ((path.includes('/feature/hrms') || path.includes('/print/payslip')) && !userApps.includes('hrms')) {
      return <Navigate to="/select-app" replace />;
    }
    if (path.includes('/feature/leads') && !userApps.includes('crm')) {
      return <Navigate to="/select-app" replace />;
    }
    if (path.includes('/feature/inventory') && !userApps.includes('inventory')) {
      return <Navigate to="/select-app" replace />;
    }
    if (path.includes('/feature/accounting') && !userApps.includes('accounting')) {
      return <Navigate to="/select-app" replace />;
    }
    if (path.includes('/feature/servicedesk') && !userApps.includes('servicedesk')) {
      return <Navigate to="/select-app" replace />;
    }
    if (path.includes('/feature/messaging') && !userApps.includes('messaging')) {
      return <Navigate to="/select-app" replace />;
    }
  }

  return children;
};

const RootRedirect = () => {
  const { user, loading } = useAuth();
  const { t } = useI18n();
  
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  
  if (user.role === 'Superadmin') {
    return <Navigate to="/superadmin/tenants" replace />;
  }
  
  const apps = user.apps || [];
  if (apps.length === 0) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh', color: 'var(--text-primary)', flexDirection: 'column', gap: '16px' }}>
        <h2>{t('No applications provisioned')}</h2>
        <p style={{ color: 'var(--text-muted)' }}>{t('Please contact your system administrator.')}</p>
        <button className="modal-btn primary" onClick={() => { localStorage.clear(); window.location.href = basePath + '/login'; }}>{t('Log Out')}</button>
      </div>
    );
  }

  const activeApp = localStorage.getItem('crm_active_app');
  if (activeApp && apps.includes(activeApp)) {
    if (activeApp === 'hrms') return <Navigate to="/feature/hrms" replace />;
    if (activeApp === 'inventory') return <Navigate to="/feature/inventory" replace />;
    if (activeApp === 'accounting') return <Navigate to="/feature/accounting" replace />;
    if (activeApp === 'servicedesk') return <Navigate to="/feature/servicedesk" replace />;
    if (activeApp === 'messaging') return <Navigate to="/feature/messaging" replace />;
    if (isStaffRole(user.role)) return <Navigate to="/feature/leads/sa/dashboard" replace />;
    return <Navigate to="/feature/leads" replace />;
  }

  if (apps.length === 1) {
    localStorage.setItem('crm_active_app', apps[0]);
    if (apps[0] === 'hrms') return <Navigate to="/feature/hrms" replace />;
    if (apps[0] === 'inventory') return <Navigate to="/feature/inventory" replace />;
    if (apps[0] === 'accounting') return <Navigate to="/feature/accounting" replace />;
    if (apps[0] === 'servicedesk') return <Navigate to="/feature/servicedesk" replace />;
    if (apps[0] === 'messaging') return <Navigate to="/feature/messaging" replace />;
    if (isStaffRole(user.role)) return <Navigate to="/feature/leads/sa/dashboard" replace />;
    return <Navigate to="/feature/leads" replace />;
  }

  return <Navigate to="/select-app" replace />;
};

const RootEntry = () => {
  const { user, loading } = useAuth();
  const { saasVisibility } = useSettings();
  if (loading || !saasVisibility?.loaded) return null;
  if (!user) {
    return saasVisibility.public_trial_visible ? <LandingPage /> : <Navigate to="/login" replace />;
  }
  return <RootRedirect />;
};

const PublicFeatureGate = ({ feature, children }) => {
  const { user, loading } = useAuth();
  const { saasVisibility } = useSettings();
  if (loading || !saasVisibility?.loaded) return null;
  if (user?.role === 'Superadmin') return children;
  if (feature === 'trial' && saasVisibility.public_trial_visible) return children;
  if (feature === 'pricing' && saasVisibility.public_pricing_visible) return children;
  return <Navigate to={user ? '/' : '/login'} replace />;
};

function App() {
  return (
    <AuthProvider>
      <I18nProvider>
        <BrowserRouter basename={basePath}>
          <NotificationProvider>
          <Routes>
            <Route path="/" element={<RootEntry />} />
            <Route path="/pricing" element={<PublicFeatureGate feature="pricing"><PricingPage /></PublicFeatureGate>} />
            <Route path="/signup" element={<PublicFeatureGate feature="trial"><SignupTrialPage /></PublicFeatureGate>} />
            <Route path="/start-trial" element={<PublicFeatureGate feature="trial"><SignupTrialPage /></PublicFeatureGate>} />
            <Route path="/login" element={<Login />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/select-app" element={
            <ProtectedRoute>
              <SelectApp />
            </ProtectedRoute>
          } />
          
          <Route path="/feature/hrms/payslip" element={
            <ProtectedRoute>
              <HRMSProvider>
                <HRMSPayslipPage standalone={true} />
              </HRMSProvider>
            </ProtectedRoute>
          } />
          <Route path="/feature/hrms/payslip-view" element={
            <ProtectedRoute>
              <HRMSProvider>
                <HRMSPayslipPage standalone={true} />
              </HRMSProvider>
            </ProtectedRoute>
          } />
          <Route path="/print/payslip" element={
            <ProtectedRoute>
              <HRMSProvider>
                <HRMSPayslipPage standalone={true} />
              </HRMSProvider>
            </ProtectedRoute>
          } />
          
          <Route element={
            <ProtectedRoute>
              <AppShell />
            </ProtectedRoute>
          }>

            {/* Leads Module Routes */}
            <Route path="feature/leads" element={<CRMLayout />}>
              <Route index element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager']}>
                  <Dashboard />
                </ProtectedRoute>
              } />
              <Route path="leads" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager']}>
                  <LeadsTable />
                </ProtectedRoute>
              } />
              <Route path="pipeline" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager']}>
                  <Pipeline />
                </ProtectedRoute>
              } />
              <Route path="sales" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Sales Associate']}>
                  <Sales />
                </ProtectedRoute>
              } />
              <Route path="lead-sources" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager']}>
                  <LeadSources />
                </ProtectedRoute>
              } />
              <Route path="mails" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Superadmin']}>
                  <EmailTemplates />
                </ProtectedRoute>
              } />
              <Route path="workflows" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Superadmin']}>
                  <Workflows />
                </ProtectedRoute>
              } />
              <Route path="auto-delegation" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Superadmin']}>
                  <AutoDelegation />
                </ProtectedRoute>
              } />
              <Route path="deduplicate" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Superadmin']}>
                  <Deduplicate />
                </ProtectedRoute>
              } />
              <Route path="custom-fields" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Superadmin']}>
                  <CustomFields />
                </ProtectedRoute>
              } />
              <Route path="tags" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Superadmin']}>
                  <Tags />
                </ProtectedRoute>
              } />
              <Route path="territories" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Superadmin', 'Sales Associate']}>
                  <Territories />
                </ProtectedRoute>
              } />
              <Route path="approvals" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Superadmin', 'Sales Associate']}>
                  <Approvals />
                </ProtectedRoute>
              } />
              <Route path="web-to-lead" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Superadmin']}>
                  <WebToLead />
                </ProtectedRoute>
              } />
              <Route path="leaderboard" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Superadmin', 'Sales Associate']}>
                  <Leaderboard />
                </ProtectedRoute>
              } />
              <Route path="reports" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager']}>
                  <Reports />
                </ProtectedRoute>
              } />
              <Route path="visits-activity" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Superadmin', 'Sales Associate']}>
                  <VisitsAndActivity />
                </ProtectedRoute>
              } />

              {/* Sales Associate Routes */}
              <Route path="sa/dashboard" element={
                <ProtectedRoute allowedRoles={['Sales Associate']}>
                  <SADashboard />
                </ProtectedRoute>
              } />
              <Route path="sa/leads" element={
                <ProtectedRoute allowedRoles={['Sales Associate']}>
                  <SAMyLeads />
                </ProtectedRoute>
              } />
              <Route path="sa/pipeline" element={
                <ProtectedRoute allowedRoles={['Sales Associate']}>
                  <SAPipeline />
                </ProtectedRoute>
              } />
              <Route path="sa/tasks" element={
                <ProtectedRoute allowedRoles={['Sales Associate']}>
                  <SATasks />
                </ProtectedRoute>
              } />
              <Route path="sa/sales" element={
                <ProtectedRoute allowedRoles={['Sales Associate']}>
                  <Sales />
                </ProtectedRoute>
              } />
            </Route>

            {/* HRMS Module Routes */}
            <Route path="feature/hrms" element={<HRMSLayout />}>
              <Route index element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Sales Associate', 'Employee']}>
                  <HRMSDashboard />
                </ProtectedRoute>
              } />
              <Route path="employees" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Sales Associate', 'Employee']}>
                  <HRMSEmployees />
                </ProtectedRoute>
              } />
              <Route path="employees/:id" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Sales Associate', 'Employee']}>
                  <HRMSEmployeeSettings />
                </ProtectedRoute>
              } />
              <Route path="departments" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Sales Associate', 'Employee']}>
                  <HRMSDepartments />
                </ProtectedRoute>
              } />
              <Route path="offices" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Sales Associate', 'Employee']}>
                  <HRMSOffices />
                </ProtectedRoute>
              } />
              <Route path="attendance" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Sales Associate', 'Employee']}>
                  <HRMSAttendance />
                </ProtectedRoute>
              } />
              <Route path="overtime" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Sales Associate', 'Employee']}>
                  <HRMSOvertime />
                </ProtectedRoute>
              } />
              <Route path="expenses" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Sales Associate', 'Employee']}>
                  <HRMSExpenses />
                </ProtectedRoute>
              } />
              <Route path="contractors" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Sales Associate', 'Employee']}>
                  <HRMSContractors />
                </ProtectedRoute>
              } />
              <Route path="leaves" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Sales Associate', 'Employee']}>
                  <HRMSLeaveManagement />
                </ProtectedRoute>
              } />
              <Route path="payroll" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Sales Associate', 'Employee']}>
                  <HRMSPayroll />
                </ProtectedRoute>
              } />
              <Route path="holidays" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Sales Associate', 'Employee']}>
                  <HRMSHolidays />
                </ProtectedRoute>
              } />
              <Route path="bulk-operations" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager']}>
                  <HRMSBulkOperations />
                </ProtectedRoute>
              } />
              <Route path="recruitment" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Sales Associate', 'Employee']}>
                  <HRMSRecruitment />
                </ProtectedRoute>
              } />
              <Route path="assets" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Sales Associate', 'Employee']}>
                  <HRMSAssets />
                </ProtectedRoute>
              } />
              <Route path="work-updates" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Sales Associate', 'Employee']}>
                  <HRMSWorkUpdates />
                </ProtectedRoute>
              } />
              <Route path="performance" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Sales Associate', 'Employee']}>
                  <HRMSPerformance />
                </ProtectedRoute>
              } />
              <Route path="org-hub" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Sales Associate', 'Employee']}>
                  <HRMSOrgPolicyHub />
                </ProtectedRoute>
              } />
              <Route path="loans-exit" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Sales Associate', 'Employee']}>
                  <HRMSLoansAndExit />
                </ProtectedRoute>
              } />
            </Route>

            {/* Inventory Module Routes */}
            <Route path="feature/inventory" element={<InventoryLayout />}>
              <Route index element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Sales Associate']}>
                  <InventoryDashboard />
                </ProtectedRoute>
              } />
              <Route path="products" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Sales Associate']}>
                  <InventoryProducts />
                </ProtectedRoute>
              } />
              <Route path="warehouses" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager']}>
                  <InventoryWarehouses />
                </ProtectedRoute>
              } />
              <Route path="logs" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager']}>
                  <InventoryStockLogs />
                </ProtectedRoute>
              } />
              <Route path="suppliers" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager']}>
                  <InventorySuppliers />
                </ProtectedRoute>
              } />
              <Route path="orders" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager']}>
                  <InventoryPurchaseOrders />
                </ProtectedRoute>
              } />
              <Route path="couriers" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Sales Associate']}>
                  <InventoryCourierTracker />
                </ProtectedRoute>
              } />
              <Route path="sales-orders" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Sales Associate']}>
                  <InventorySalesOrders />
                </ProtectedRoute>
              } />
              <Route path="bulk-operations" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager']}>
                  <InventoryBulkOperations />
                </ProtectedRoute>
              } />
            </Route>

            {/* Accounting Module Routes */}
            <Route path="feature/accounting" element={<AccountingLayout />}>
              <Route index element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager']}>
                  <AccountingDashboard />
                </ProtectedRoute>
              } />
              <Route path="accounts" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager']}>
                  <ChartOfAccounts />
                </ProtectedRoute>
              } />
              <Route path="journals" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager']}>
                  <JournalLedger />
                </ProtectedRoute>
              } />
              <Route path="invoices" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager']}>
                  <Invoices />
                </ProtectedRoute>
              } />
              <Route path="bills" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager']}>
                  <Bills />
                </ProtectedRoute>
              } />
              <Route path="transactions" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager']}>
                  <Transactions />
                </ProtectedRoute>
              } />
              <Route path="suppliers" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager']}>
                  <InventoryProvider>
                    <InventorySuppliers />
                  </InventoryProvider>
                </ProtectedRoute>
              } />
              <Route path="reports" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager']}>
                  <FinancialStatements />
                </ProtectedRoute>
              } />
            </Route>

            {/* Service Desk Module Routes */}
            <Route path="feature/servicedesk" element={<ServiceDeskLayout />}>
              <Route index element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Sales Associate']}>
                  <ServiceDeskDashboard />
                </ProtectedRoute>
              } />
              <Route path="tickets" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager']}>
                  <SDTickets />
                </ProtectedRoute>
              } />
              <Route path="tickets/:id" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Sales Associate']}>
                  <SDTicketDetail />
                </ProtectedRoute>
              } />
              <Route path="my-tickets" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Sales Associate']}>
                  <SDMyTickets />
                </ProtectedRoute>
              } />
            </Route>

            {/* Messaging Module Routes */}
            <Route path="feature/messaging" element={<MessagingLayout />}>
              <Route index element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager']}>
                  <MessagingDashboard />
                </ProtectedRoute>
              } />
              <Route path="mail" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager']}>
                  <MailPage />
                </ProtectedRoute>
              } />
              <Route path="whatsapp" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager']}>
                  <WhatsAppPage />
                </ProtectedRoute>
              } />
              <Route path="sms" element={
                <ProtectedRoute allowedRoles={['Admin', 'Manager']}>
                  <SMSPage />
                </ProtectedRoute>
              } />
            </Route>

            {/* Core / Shell Routes */}
            <Route path="employees" element={
              <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Sales Associate', 'Employee']}>
                <HRMSProvider>
                  <HRMSEmployees />
                </HRMSProvider>
              </ProtectedRoute>
            } />
            <Route path="employees/:id" element={
              <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Sales Associate', 'Employee']}>
                <HRMSProvider>
                  <HRMSEmployeeSettings />
                </HRMSProvider>
              </ProtectedRoute>
            } />
            <Route path="offices" element={
              <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Sales Associate', 'Employee']}>
                <HRMSProvider>
                  <HRMSOffices />
                </HRMSProvider>
              </ProtectedRoute>
            } />
            <Route path="contacts" element={
              <ProtectedRoute allowedRoles={['Admin', 'Manager']}>
                <Contacts />
              </ProtectedRoute>
            } />
            <Route path="users" element={
              <ProtectedRoute allowedRoles={['Admin', 'Manager']}>
                <Navigate to="/employees" replace />
              </ProtectedRoute>
            } />
            <Route path="settings" element={
              <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Superadmin', 'Sales Associate', 'Employee']}>
                <SettingsPage />
              </ProtectedRoute>
            } />
            <Route path="setup-wizard" element={
              <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Superadmin']}>
                <OrgSetupWizard />
              </ProtectedRoute>
            } />
            <Route path="tracking" element={
              <ProtectedRoute allowedRoles={['Admin', 'Manager', 'Superadmin', 'Sales Associate', 'Employee']}>
                <LiveTrackingMapV2 />
              </ProtectedRoute>
            } />
            <Route path="tracking2" element={<Navigate to="/tracking" replace />} />
            <Route path="help" element={<HelpCenter />} />
            
            {/* Superadmin Routes */}
            <Route path="superadmin/tenants" element={
              <ProtectedRoute allowedRoles={['Superadmin']}>
                <Tenants />
              </ProtectedRoute>
            } />
            <Route path="superadmin/users" element={
              <ProtectedRoute allowedRoles={['Superadmin']}>
                <TenantUsers />
              </ProtectedRoute>
            } />
            <Route path="superadmin/analytics" element={
              <ProtectedRoute allowedRoles={['Superadmin']}>
                <TenantReports />
              </ProtectedRoute>
            } />
            <Route path="superadmin/apps" element={
              <ProtectedRoute allowedRoles={['Superadmin']}>
                <Apps />
              </ProtectedRoute>
            } />
            <Route path="superadmin/comparison" element={
              <ProtectedRoute allowedRoles={['Superadmin']}>
                <Comparison />
              </ProtectedRoute>
            } />
            <Route path="superadmin/db-sync" element={
              <ProtectedRoute allowedRoles={['Superadmin']}>
                <DatabaseSync />
              </ProtectedRoute>
            } />
            <Route path="superadmin/app-releases" element={
              <ProtectedRoute allowedRoles={['Superadmin']}>
                <AppReleases />
              </ProtectedRoute>
            } />
            <Route path="superadmin/contacts" element={
              <ProtectedRoute allowedRoles={['Superadmin']}>
                <Contacts />
              </ProtectedRoute>
            } />
            
            <Route path="chat" element={
              <ProtectedRoute>
                <GlobalChatPage />
              </ProtectedRoute>
            } />
            <Route path="meetings" element={
              <ProtectedRoute>
                <MeetingsPage />
              </ProtectedRoute>
            } />
            <Route path="meetings/:meetingCode" element={
              <ProtectedRoute>
                <MeetingRoom />
              </ProtectedRoute>
            } />
          </Route>

          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
        </NotificationProvider>
      </BrowserRouter>
      </I18nProvider>
    </AuthProvider>
  );
}

export default App;
