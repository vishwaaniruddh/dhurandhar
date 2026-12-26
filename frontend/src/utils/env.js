export function getAppBasePath() {
  if (import.meta.env.VITE_APP_BASE_PATH !== undefined && import.meta.env.VITE_APP_BASE_PATH !== '') {
    return import.meta.env.VITE_APP_BASE_PATH;
  }
  let path = window.location.pathname;
  if (path.endsWith('/') && path !== '/') {
    path = path.slice(0, -1);
  }
  
  // We detect the base path (e.g. /lead or empty string) in the presence of dynamic routes.
  // All top-level React Router paths begin with one of these segment names.
  const topLevelSegments = [
    'login',
    'login2',
    'signup',
    'start-trial',
    'pricing',
    'reset-password',
    'select-app',
    'employees',
    'offices',
    'contacts',
    'users',
    'settings',
    'tracking',
    'tracking2',
    'help',
    'chat',
    'meetings',
    'superadmin',
    'feature',
    'print',
    'payslip'
  ];
  
  const segments = path.split('/');
  const matchedIndex = segments.findIndex(seg => topLevelSegments.includes(seg));
  
  if (matchedIndex !== -1) {
    const baseSegments = segments.slice(0, matchedIndex);
    return baseSegments.join('/');
  }
  
  if (path === '/lead' || path.startsWith('/lead/')) {
    return '/lead';
  }
  return '';
}

export const basePath = getAppBasePath();
export const isProd = window.location.hostname !== 'localhost' || window.location.port !== '5173';

export function getApiBaseUrl() {
  if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
    return 'http://localhost/lead/api';
  }
  if (import.meta.env.VITE_API_URL) {
    return import.meta.env.VITE_API_URL;
  }
  return window.location.origin + basePath + '/api';
}

export const apiBaseUrl = getApiBaseUrl();

export function getSocketUrl() {
  if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
    return 'http://localhost:3001';
  }
  if (import.meta.env.VITE_SOCKET_URL) {
    return import.meta.env.VITE_SOCKET_URL;
  }
  return 'https://dhurandhar-socket.sarsspl.com';
}

export const socketUrl = getSocketUrl();

export function getAuthHeaders(customHeaders = {}) {
  const token = localStorage.getItem('crm_token');
  const tenantId = localStorage.getItem('crm_tenant_id') || '1';
  const sessionId = localStorage.getItem('crm_session_id');
  const headers = {
    'X-Tenant-ID': tenantId,
    ...customHeaders,
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  if (sessionId) {
    headers['X-Session-ID'] = sessionId;
  }
  return headers;
}

export function crmFetch(url, options = {}) {
  const headers = getAuthHeaders(options.headers || {});
  return fetch(url, {
    ...options,
    headers,
  });
}

