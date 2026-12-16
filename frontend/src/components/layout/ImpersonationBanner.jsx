import React from 'react';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../i18n/I18nContext';
import { basePath } from '../../utils/env';

const ImpersonationBanner = () => {
  const { user } = useAuth();
  const { t } = useI18n();
  
  if (!user) return null;
  
  const activeRole = user.role;
  const isImpersonatingSuperadmin = !!localStorage.getItem('crm_superadmin_token') && activeRole !== 'Superadmin';
  const isImpersonatingTenantAdmin = !!localStorage.getItem('crm_tenant_admin_token');
  const isImpersonating = isImpersonatingSuperadmin || isImpersonatingTenantAdmin;

  if (!isImpersonating) return null;

  const handleStopImpersonation = () => {
    const superadminToken = localStorage.getItem('crm_superadmin_token');
    const tenantAdminToken = localStorage.getItem('crm_tenant_admin_token');

    if (tenantAdminToken) {
      localStorage.setItem('crm_token', tenantAdminToken);
      localStorage.removeItem('crm_tenant_admin_token');
      const targetUrl = window.location.origin + basePath + '/employees';
      window.location.href = targetUrl;
    } else if (superadminToken) {
      localStorage.setItem('crm_token', superadminToken);
      localStorage.removeItem('crm_superadmin_token');
      const targetUrl = window.location.origin + basePath + '/superadmin/tenants';
      window.location.href = targetUrl;
    }
  };

  return (
    <div className="bg-amber-50 border-b border-amber-200 px-6 py-2 flex items-center justify-between text-xs text-amber-900 z-50 flex-shrink-0 shadow-xs">
      <div className="flex items-center gap-2">
        <span className="inline-block w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
        <span>
          {t('Impersonating')} <strong className="font-semibold text-amber-950">{isImpersonatingTenantAdmin ? `${user?.first_name} ${user?.last_name}` : (user?.tenant_name || 'Tenant Admin')}</strong> ({t(user?.role)})
        </span>
      </div>
      <button 
        onClick={handleStopImpersonation}
        className="px-3 py-1 rounded-md bg-white hover:bg-amber-100/70 border border-amber-300 text-amber-900 text-xs font-medium transition-colors shadow-2xs cursor-pointer"
      >
        {t(isImpersonatingTenantAdmin ? 'Return to Admin' : 'Return to Superadmin')}
      </button>
    </div>
  );
};

export default ImpersonationBanner;
