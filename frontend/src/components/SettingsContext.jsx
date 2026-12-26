import React, { createContext, useState, useEffect, useContext } from 'react';
import { apiBaseUrl } from '../utils/env.js';

export const SettingsContext = createContext(null);

export const SettingsProvider = ({ children }) => {
    const [settings, setSettings] = useState(null);
    const [saasVisibility, setSaasVisibility] = useState({
        public_trial_visible: false,
        public_pricing_visible: false,
        loaded: false,
    });
    const [loading, setLoading] = useState(true);

    const fetchSettings = async () => {
        setLoading(true);
        try {
            let type = 'superadmin';
            const token = localStorage.getItem('crm_token') || '';
            const tenantId = localStorage.getItem('crm_tenant_id') || '';

            if (tenantId && tenantId !== '1') {
                type = 'tenant';
            }

            const [res, pubRes] = await Promise.all([
                fetch(`${apiBaseUrl}/settings?type=${type}`, {
                    headers: {
                        'Authorization': `Bearer ${token}`,
                        'X-Tenant-ID': tenantId
                    }
                }),
                fetch(`${apiBaseUrl}/public/signup`).catch(() => null),
            ]);

            if (res.ok) {
                const data = await res.json();
                if (data.success && data.data) {
                    setSettings(data.data);
                    if (data.data.title) {
                        document.title = data.data.title;
                    }
                }
            }

            if (pubRes && pubRes.ok) {
                const pubJson = await pubRes.json();
                const cfg = pubJson?.data?.trial_config || {};
                setSaasVisibility({
                    public_trial_visible: Boolean(cfg.public_trial_visible),
                    public_pricing_visible: Boolean(cfg.public_pricing_visible),
                    loaded: true,
                });
            } else {
                setSaasVisibility((prev) => ({ ...prev, loaded: true }));
            }
        } catch (error) {
            console.error('Error fetching settings:', error);
            setSaasVisibility((prev) => ({ ...prev, loaded: true }));
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchSettings();
        const handleAuthChange = () => fetchSettings();
        window.addEventListener('auth-change', handleAuthChange);
        return () => window.removeEventListener('auth-change', handleAuthChange);
    }, []);

    return (
        <SettingsContext.Provider value={{ settings, saasVisibility, loading, refetchSettings: fetchSettings }}>
            {children}
        </SettingsContext.Provider>
    );
};

export const useSettings = () => useContext(SettingsContext);
