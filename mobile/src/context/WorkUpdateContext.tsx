import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { AppState, AppStateStatus, Vibration } from 'react-native';
import { apiFetch } from '../api/client';
import { useAuth } from './AuthContext';

export interface WorkUpdateSettings {
  id: number;
  tenant_id: number;
  enabled: boolean;
  interval_minutes: number;
  interval_label: string;
  is_mandatory: boolean;
  require_text: boolean;
  allow_media: boolean;
  require_media: boolean;
  allowed_media_types: 'image,video' | 'image' | 'video' | string;
  require_location: boolean;
  work_start_time: string;
  work_end_time: string;
  working_days: string;
  applies_to: 'everyone' | 'staff_and_managers' | 'employees_only' | string;
  notify_on_overdue: boolean;
  grace_minutes: number;
  require_clockin?: boolean;
  skip_on_leave_holiday?: boolean;
}

export interface WorkUpdateStatus {
  enabled: boolean;
  is_applicable: boolean;
  within_work_window: boolean;
  clocked_in?: boolean;
  clocked_out?: boolean;
  on_leave?: boolean;
  leave_reason?: string | null;
  is_holiday?: boolean;
  holiday_name?: string | null;
  status_code: 'disabled' | 'not_applicable' | 'outside_hours' | 'non_working_day' | 'on_leave' | 'holiday' | 'absent' | 'not_clocked_in' | 'clocked_out' | 'upcoming' | 'up_to_date' | 'overdue' | string;
  is_due: boolean;
  is_mandatory: boolean;
  minutes_remaining: number | null;
  minutes_overdue: number;
  next_due_at: string | null;
  today_count: number;
  last_update: any | null;
  effective_shift?: {
    shift_id?: number | null;
    shift_name?: string;
    shift_start?: string;
    shift_end?: string;
    weekly_offs?: string;
  } | null;
  settings: WorkUpdateSettings;
  server_time?: string;
  notification_emitted?: boolean;
}

interface WorkUpdateContextValue {
  status: WorkUpdateStatus | null;
  loading: boolean;
  bannerDismissed: boolean;
  refreshStatus: () => Promise<void>;
  notifyWorkUpdateSubmitted: () => Promise<void>;
  dismissBanner: () => void;
}

const WorkUpdateContext = createContext<WorkUpdateContextValue>({
  status: null,
  loading: false,
  bannerDismissed: false,
  refreshStatus: async () => {},
  notifyWorkUpdateSubmitted: async () => {},
  dismissBanner: () => {},
});

export const useWorkUpdate = () => useContext(WorkUpdateContext);

export const WorkUpdateProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [status, setStatus] = useState<WorkUpdateStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [dismissedSlot, setDismissedSlot] = useState<string | null>(null);
  const lastAlertedSlotRef = useRef<string | null>(null);

  const isEligibleAuth = Boolean(user && user.role !== 'Superadmin');

  const refreshStatus = useCallback(async () => {
    if (!isEligibleAuth) {
      setStatus(null);
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch('/hrms/work-updates?action=status', { timeoutMs: 10000 });
      if (res?.success && res.data) {
        const nextStatus: WorkUpdateStatus = res.data;
        setStatus(nextStatus);

        const slotKey = nextStatus.next_due_at || 'due';
        if (nextStatus.is_due && nextStatus.enabled && nextStatus.is_applicable) {
          if (lastAlertedSlotRef.current !== slotKey) {
            lastAlertedSlotRef.current = slotKey;
            setDismissedSlot(null);
            try {
              Vibration.vibrate([0, 180, 90, 180]);
            } catch {
              // ignore vibration errors
            }
          }
        } else {
          lastAlertedSlotRef.current = null;
        }
      }
    } catch {
      // ignore background offline poll errors
    } finally {
      setLoading(false);
    }
  }, [isEligibleAuth]);

  const notifyWorkUpdateSubmitted = useCallback(async () => {
    lastAlertedSlotRef.current = null;
    setDismissedSlot(null);
    await refreshStatus();
  }, [refreshStatus]);

  const dismissBanner = useCallback(() => {
    if (status?.is_mandatory) return;
    setDismissedSlot(status?.next_due_at || 'due');
  }, [status]);

  useEffect(() => {
    if (!isEligibleAuth) {
      setStatus(null);
      return;
    }

    void refreshStatus();
    const timer = setInterval(() => {
      void refreshStatus();
    }, 60000);

    const sub = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active') {
        void refreshStatus();
      }
    });

    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [isEligibleAuth, refreshStatus]);

  const currentSlot = status?.next_due_at || 'due';
  const bannerDismissed = Boolean(!status?.is_mandatory && dismissedSlot === currentSlot);

  return (
    <WorkUpdateContext.Provider
      value={{
        status,
        loading,
        bannerDismissed,
        refreshStatus,
        notifyWorkUpdateSubmitted,
        dismissBanner,
      }}
    >
      {children}
    </WorkUpdateContext.Provider>
  );
};
