import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { Alert, AppState, Platform } from 'react-native';
import { apiFetch, setAuthRevokedHandler } from '../api/client';
import { getStorageItem, setStorageItem, removeStorageItem } from '../utils/storage';

export interface AuthUser {
  id: number;
  first_name: string;
  last_name: string;
  email: string;
  contact?: string;
  gender?: string;
  address?: string;
  profile_photo?: string;
  role: 'Superadmin' | 'Admin' | 'Manager' | 'Sales Associate' | 'Employee' | string;
  tenant_id: number | null;
  tenant_name?: string;
  currency_name?: string;
  currency_symbol?: string;
  preferred_language?: string;
  location_config?: {
    tenant_id: number;
    tracking_interval_seconds: number;
    min_distance_meters: number;
    require_background: number;
  };
  apps?: string[];
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  activeApp: string | null;
  isImpersonating: boolean;
  login: (token: string, sessionId?: string | null) => Promise<AuthUser | null>;
  logout: () => Promise<void>;
  fetchUser: (tokenOverride?: string | null) => Promise<AuthUser | null>;
  selectApp: (appId: string) => Promise<void>;
  returnToSuperadmin: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  loading: true,
  activeApp: null,
  isImpersonating: false,
  login: async () => null,
  logout: async () => {},
  fetchUser: async () => null,
  selectApp: async () => {},
  returnToSuperadmin: async () => {},
});

export const useAuth = () => useContext(AuthContext);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeApp, setActiveApp] = useState<string | null>(null);
  const [isImpersonating, setIsImpersonating] = useState(false);

  const fetchUser = useCallback(async (tokenOverride: string | null = null): Promise<AuthUser | null> => {
    const token = tokenOverride || (await getStorageItem('crm_token'));
    if (!token) {
      setUser(null);
      setIsImpersonating(false);
      setLoading(false);
      return null;
    }

    try {
      const data = await apiFetch<{ success: boolean; user?: AuthUser; error?: string }>('/me', {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (data.success && data.user) {
        setUser(data.user);
        if (data.user.tenant_id) {
          await setStorageItem('crm_tenant_id', String(data.user.tenant_id));
        } else {
          await removeStorageItem('crm_tenant_id');
        }

        const [savedApp, superToken, tenantAdminToken] = await Promise.all([
          getStorageItem('crm_active_app'),
          getStorageItem('crm_superadmin_token'),
          getStorageItem('crm_tenant_admin_token'),
        ]);
        setIsImpersonating(Boolean(superToken || tenantAdminToken));

        const apps = data.user.apps || [];
        if (data.user.role === 'Superadmin') {
          setActiveApp('superadmin');
        } else if (savedApp && apps.includes(savedApp)) {
          setActiveApp(savedApp);
        } else if (apps.length === 1) {
          await setStorageItem('crm_active_app', apps[0]);
          setActiveApp(apps[0]);
        } else {
          setActiveApp(savedApp || null);
        }

        return data.user;
      } else {
        await Promise.all([
          removeStorageItem('crm_token'),
          removeStorageItem('crm_session_id'),
        ]);
        setUser(null);
        return null;
      }
    } catch {
      if (!userRef.current) {
        setUser(null);
      }
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchUser();
  }, [fetchUser]);

  const userRef = useRef<AuthUser | null>(null);
  userRef.current = user;
  const revokingRef = useRef(false);

  const login = async (token: string, sessionId: string | null = null) => {
    await setStorageItem('crm_token', token);
    if (sessionId) {
      await setStorageItem('crm_session_id', sessionId);
    }
    return fetchUser(token);
  };

  const selectApp = async (appId: string) => {
    await setStorageItem('crm_active_app', appId);
    setActiveApp(appId);
  };

  const returnToSuperadmin = async () => {
    const [superToken, tenantAdminToken] = await Promise.all([
      getStorageItem('crm_superadmin_token'),
      getStorageItem('crm_tenant_admin_token'),
    ]);
    const restoreToken = tenantAdminToken || superToken;
    if (restoreToken) {
      await setStorageItem('crm_token', restoreToken);
      if (tenantAdminToken) {
        await removeStorageItem('crm_tenant_admin_token');
      } else {
        await removeStorageItem('crm_superadmin_token');
        await removeStorageItem('crm_active_app');
        await removeStorageItem('crm_tenant_id');
      }
      await fetchUser(restoreToken);
    }
  };

  const logout = async () => {
    await Promise.all([
      removeStorageItem('crm_token'),
      removeStorageItem('crm_superadmin_token'),
      removeStorageItem('crm_tenant_admin_token'),
      removeStorageItem('crm_tenant_id'),
      removeStorageItem('crm_session_id'),
      removeStorageItem('crm_active_role'),
      removeStorageItem('crm_active_app'),
    ]);
    setUser(null);
    setActiveApp(null);
    setIsImpersonating(false);
  };

  useEffect(() => {
    setAuthRevokedHandler(async (code, msg) => {
      if (!userRef.current || revokingRef.current) return;
      revokingRef.current = true;
      try {
        await logout();
        if (Platform.OS !== 'web') {
          const title =
            code === 'DEVICE_BLOCKED' || code === 'DEVICE_LOCKED'
              ? 'Device Access Locked'
              : code === 'ACCOUNT_DISABLED'
                ? 'Account Disabled'
                : 'Session Ended';
          Alert.alert(
            title,
            msg || 'Your device binding or session was reset by an administrator. Please sign in again.'
          );
        }
      } finally {
        setTimeout(() => {
          revokingRef.current = false;
        }, 1500);
      }
    });
    return () => setAuthRevokedHandler(null);
  }, []);

  // Re-verify active session & device binding on app resume and periodically while open
  useEffect(() => {
    if (!user) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && userRef.current) {
        void fetchUser();
      }
    });
    const timer = setInterval(() => {
      if (userRef.current && AppState.currentState === 'active') {
        void fetchUser();
      }
    }, 30000);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, [user?.id, fetchUser]);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        activeApp,
        isImpersonating,
        login,
        logout,
        fetchUser,
        selectApp,
        returnToSuperadmin,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
