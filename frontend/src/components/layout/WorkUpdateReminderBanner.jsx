import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { AlertTriangle, BellRing, ArrowRight, X } from 'lucide-react';
import { apiBaseUrl, crmFetch } from '../../utils/env.js';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../i18n/I18nContext';

export default function WorkUpdateReminderBanner() {
  const { t } = useI18n();
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [status, setStatus] = useState(null);
  const [dismissedSlot, setDismissedSlot] = useState('');

  const fetchStatus = useCallback(async () => {
    if (!user || user.role === 'Superadmin') return;
    try {
      const res = await crmFetch(`${apiBaseUrl}/hrms/work-updates?action=status`);
      const json = await res.json();
      if (json?.success && json.data) {
        setStatus(json.data);
      }
    } catch {
      // ignore network glitches
    }
  }, [user]);

  useEffect(() => {
    fetchStatus();
    const timer = setInterval(fetchStatus, 60000);
    const onSubmitted = () => {
      setDismissedSlot('');
      fetchStatus();
    };
    window.addEventListener('hrms:work-update-submitted', onSubmitted);
    return () => {
      clearInterval(timer);
      window.removeEventListener('hrms:work-update-submitted', onSubmitted);
    };
  }, [fetchStatus, location.pathname]);

  if (!user || user.role === 'Superadmin') return null;
  if (!status || !status.enabled || !status.is_applicable || !status.is_due) return null;
  // Do not duplicate banner directly above the Work Updates page itself
  if (location.pathname === '/feature/hrms/work-updates') return null;

  const slotKey = status.next_due_at || 'due';
  if (!status.is_mandatory && dismissedSlot === slotKey) return null;

  const isMandatory = Boolean(status.is_mandatory);

  return (
    <div
      className={`mb-4 rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-xs ${
        isMandatory
          ? 'bg-rose-50 border-rose-300 text-rose-900 dark:bg-rose-950/30 dark:border-rose-800 dark:text-rose-100'
          : 'bg-amber-50 border-amber-300 text-amber-900 dark:bg-amber-950/30 dark:border-amber-800 dark:text-amber-100'
      }`}
    >
      <div className="flex items-center gap-3 min-w-0">
        <div
          className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 ${
            isMandatory ? 'bg-rose-600 text-white' : 'bg-amber-500 text-white'
          }`}
        >
          {isMandatory ? <AlertTriangle className="h-4 w-4" /> : <BellRing className="h-4 w-4" />}
        </div>
        <div className="min-w-0">
          <div className="text-xs font-bold flex items-center gap-2 flex-wrap">
            <span>{isMandatory ? t('Mandatory Work Update Due') : t('Periodic Work Update Reminder')}</span>
            {status.minutes_overdue > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-black/10 dark:bg-white/15 text-[10px] font-mono">
                {status.minutes_overdue}m {t('overdue')}
              </span>
            )}
          </div>
          <div className="text-[11px] opacity-85 truncate">
            {status.settings?.interval_label || t('Scheduled check-in')} — {t('Submit your progress note, photo/video, and GPS location.')}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => navigate('/feature/hrms/work-updates?compose=1')}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-white shadow-xs cursor-pointer ${
            isMandatory ? 'bg-rose-600 hover:bg-rose-700' : 'bg-amber-600 hover:bg-amber-700'
          }`}
        >
          <span>{t('Post Work Update')}</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
        {!isMandatory && (
          <button
            type="button"
            onClick={() => setDismissedSlot(slotKey)}
            className="p-1 rounded-md hover:bg-black/10 cursor-pointer"
            title={t('Dismiss')}
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
}
