import { useState, useEffect, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Sparkles, ArrowRight, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { apiBaseUrl } from '../../utils/env.js';

const DISMISS_KEY = 'crm_org_setup_banner_dismissed';

const OrgSetupBanner = () => {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [completion, setCompletion] = useState(null);
  const [dismissed, setDismissed] = useState(() => sessionStorage.getItem(DISMISS_KEY) === '1');

  const isTenantAdmin = user && (user.role === 'Admin' || user.role === 'Manager') && user.role !== 'Superadmin';
  const onWizardPage = location.pathname === '/setup-wizard';

  const fetchCompletion = useCallback(async () => {
    if (!isTenantAdmin) return;
    try {
      const res = await fetch(`${apiBaseUrl}/org-setup`);
      const data = await res.json();
      if (data.success && data.data?.completion) {
        setCompletion(data.data.completion);
      }
    } catch {
      // ignore non-blocking banner fetch failures
    }
  }, [isTenantAdmin]);

  useEffect(() => {
    fetchCompletion();
    const handler = () => fetchCompletion();
    window.addEventListener('crm:org-setup-updated', handler);
    return () => window.removeEventListener('crm:org-setup-updated', handler);
  }, [fetchCompletion]);

  if (!isTenantAdmin || onWizardPage || dismissed || !completion?.needs_setup) {
    return null;
  }

  return (
    <div className="mb-4 rounded-xl border border-blue-200 bg-gradient-to-r from-blue-50 via-white to-slate-50 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
      <div className="flex items-center gap-3 min-w-0">
        <div className="h-8 w-8 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0">
          <Sparkles className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <div className="text-xs font-bold text-slate-900">
            Complete your Organization Setup ({completion.completed_steps} of {completion.total_steps} steps configured)
          </div>
          <div className="text-[11px] text-slate-600 truncate">
            Configure your organization SMTP mail, departments, office GPS location, and team directory in one guided wizard.
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => navigate('/setup-wizard')}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0A0F1C] hover:bg-slate-800 text-white text-xs font-semibold transition"
        >
          Launch Setup Wizard <ArrowRight className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => {
            sessionStorage.setItem(DISMISS_KEY, '1');
            setDismissed(true);
          }}
          className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
          title="Dismiss for now"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
};

export default OrgSetupBanner;
