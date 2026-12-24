import React, { useState, useEffect } from 'react';
import { 
  Laptop, 
  Smartphone, 
  Tablet, 
  Monitor, 
  Globe, 
  Clock, 
  ShieldCheck, 
  CheckCircle2, 
  AlertTriangle, 
  LogOut, 
  RefreshCw, 
  MapPin, 
  ShieldAlert,
  Calendar,
  Layers
} from 'lucide-react';
import { apiBaseUrl, crmFetch } from '../../../utils/env.js';
import { useToast } from '../../../components/NotificationContext';
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  Button,
  Badge,
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from '../../../components/ui';
import { useI18n } from '../../../i18n/I18nContext';

export default function LoginActivityTab() {
  const { t: _t } = useI18n();
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [activities, setActivities] = useState([]);
  const [currentSession, setCurrentSession] = useState(null);
  const [totalActive, setTotalActive] = useState(1);
  const [isImpersonatingSession, setIsImpersonatingSession] = useState(false);
  const [revokingId, setRevokingId] = useState(null);
  const [revokingAll, setRevokingAll] = useState(false);
  const [showRevokeAllModal, setShowRevokeAllModal] = useState(false);

  const fetchActivities = async () => {
    setLoading(true);
    try {
      const currentSessionId = localStorage.getItem('crm_session_id') || '';
      const res = await crmFetch(`${apiBaseUrl}/login-activity?session_id=${encodeURIComponent(currentSessionId)}`);
      const data = await res.json();

      if (data && data.success) {
        setActivities(data.activities || []);
        setCurrentSession(data.current_session || null);
        setTotalActive(Number(data.total_active ?? 0));
        setIsImpersonatingSession(Boolean(data.is_impersonating));

        // Store session id if newly generated (skip during impersonation)
        if (!data.is_impersonating && data.current_session_id && !localStorage.getItem('crm_session_id')) {
          localStorage.setItem('crm_session_id', data.current_session_id);
        }
      } else {
        toast.error(data.error || 'Failed to fetch login activities');
      }
    } catch (err) {
      console.error('Error fetching login activity:', err);
      toast.error(_t("Unable to connect to security server"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchActivities();
  }, []);

  const handleRevokeSingle = async (activity) => {
    if (activity.is_current) {
      toast.error(_t("You cannot revoke your current active session from here. Use Log Out instead."));
      return;
    }

    setRevokingId(activity.id);
    try {
      const res = await crmFetch(`${apiBaseUrl}/login-activity`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          action: 'revoke',
          activity_id: activity.id,
          session_id: activity.session_id
        })
      });
      const data = await res.json();

      if (data && data.success) {
        toast.success(data.message || 'Device session has been signed out.');
        fetchActivities();
      } else {
        toast.error(data.error || 'Failed to revoke session');
      }
    } catch (err) {
      console.error('Revoke error:', err);
      toast.error(_t("Failed to revoke session"));
    } finally {
      setRevokingId(null);
    }
  };

  const handleRevokeAllOthers = async () => {
    setRevokingAll(true);
    try {
      const currentSessionId = localStorage.getItem('crm_session_id') || '';

      const res = await crmFetch(`${apiBaseUrl}/login-activity`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          action: 'revoke_all_others',
          current_session_id: currentSessionId
        })
      });
      const data = await res.json();

      if (data && data.success) {
        toast.success(data.message || 'All other active sessions have been signed out.');
        setShowRevokeAllModal(false);
        fetchActivities();
      } else {
        toast.error(data.error || 'Failed to sign out other sessions');
      }
    } catch (err) {
      console.error('Revoke all error:', err);
      toast.error(_t("Failed to sign out other sessions"));
    } finally {
      setRevokingAll(false);
    }
  };

  const getDeviceIcon = (deviceType) => {
    const dt = (deviceType || '').toLowerCase();
    if (dt.includes('mobile') || dt.includes('phone')) {
      return <Smartphone className="h-5 w-5 text-indigo-600" />;
    }
    if (dt.includes('tablet') || dt.includes('ipad')) {
      return <Tablet className="h-5 w-5 text-amber-600" />;
    }
    return <Laptop className="h-5 w-5 text-neutral-800" />;
  };

  const formatTimestamp = (dateStr) => {
    if (!dateStr) return 'N/A';
    try {
      const d = new Date(dateStr.replace(' ', 'T'));
      return d.toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: 'numeric',
        hour12: true
      });
    } catch (e) {
      return dateStr;
    }
  };

  const getRelativeTime = (dateStr) => {
    if (!dateStr) return '';
    try {
      const d = new Date(dateStr.replace(' ', 'T'));
      const diffMs = Date.now() - d.getTime();
      const diffMins = Math.floor(diffMs / (1000 * 60));
      if (diffMins < 2) return 'Just now';
      if (diffMins < 60) return `${diffMins} minutes ago`;
      const diffHours = Math.floor(diffMins / 60);
      if (diffHours < 24) return `${diffHours} hour${diffHours > 1 ? 's' : ''} ago`;
      const diffDays = Math.floor(diffHours / 24);
      return `${diffDays} day${diffDays > 1 ? 's' : ''} ago`;
    } catch (e) {
      return '';
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      
      {/* Overview & Current Active Device Banner */}
      <Card className="border-neutral-200/80 shadow-xs bg-white overflow-hidden">
        <CardHeader className="p-5 border-b border-neutral-100 bg-neutral-50/50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              <CardTitle className="text-base font-semibold text-neutral-900">
                {_t("Current Active Device")}
              </CardTitle>
            </div>
            <CardDescription className="text-xs text-neutral-500 mt-0.5">
              {_t("The device and network connection you are currently using to access this workspace.")}
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={fetchActivities}
              disabled={loading}
              className="h-8 gap-1.5 text-xs text-neutral-700 hover:text-neutral-900"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{_t("Refresh")}</span>
            </Button>
            {totalActive > 1 && (
              <Button
                variant="destructive"
                size="sm"
                onClick={() => setShowRevokeAllModal(true)}
                className="h-8 gap-1.5 text-xs bg-rose-600 hover:bg-rose-700 text-white shadow-xs"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>{_t("Log Out Other Sessions")}</span>
              </Button>
            )}
          </div>
        </CardHeader>

        <CardContent className="p-6">
          {currentSession ? (
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 p-4 rounded-xl border border-emerald-200/80 bg-emerald-50/30">
              <div className="flex items-start gap-4">
                <div className="p-3 rounded-xl bg-white border border-emerald-200 shadow-xs shrink-0">
                  {getDeviceIcon(currentSession.device_type)}
                </div>
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-neutral-900 text-sm">
                      {currentSession.browser} {_t("on")} {currentSession.os}
                    </span>
                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-300">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                      {_t("This Device (Active Now)")}
                    </span>
                  </div>
                  <div className="flex items-center gap-4 text-xs text-neutral-600 flex-wrap">
                    <span className="flex items-center gap-1 font-mono">
                      <Globe className="h-3.5 w-3.5 text-neutral-400" />
                      {currentSession.ip_address}
                    </span>
                    <span className="flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5 text-neutral-400" />
                      {currentSession.location}
                    </span>
                    <span className="flex items-center gap-1 text-neutral-500">
                      <Clock className="h-3.5 w-3.5 text-neutral-400" />
                      {_t("Logged in:")} {formatTimestamp(currentSession.login_time)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="text-right shrink-0">
                <Badge variant="outline" className="bg-white border-neutral-200 text-neutral-700 text-xs py-1">
                  {_t("Active Sessions:")} <strong className="ml-1 text-neutral-900">{totalActive}</strong>
                </Badge>
              </div>
            </div>
          ) : isImpersonatingSession ? (
            <div className="flex items-center justify-between gap-4 p-4 rounded-xl border border-amber-200 bg-amber-50/60">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-white border border-amber-200 shrink-0">
                  <ShieldAlert className="h-5 w-5 text-amber-600" />
                </div>
                <div>
                  <div className="text-sm font-semibold text-neutral-900">
                    {_t("Superadmin Impersonation Session")}
                  </div>
                  <div className="text-xs text-neutral-600 mt-0.5">
                    {_t("Impersonated visits are not recorded in this user's Recent Login & Device Activity.")}
                  </div>
                </div>
              </div>
              <Badge variant="outline" className="bg-white border-neutral-200 text-neutral-700 text-xs py-1 shrink-0">
                {_t("User Active Sessions:")} <strong className="ml-1 text-neutral-900">{totalActive}</strong>
              </Badge>
            </div>
          ) : (
            <div className="text-center py-6 text-neutral-500 text-xs">
              {_t("Loading current session status...")}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Login History & Known Devices Table */}
      <Card className="border-neutral-200/80 shadow-xs bg-white">
        <CardHeader className="p-5 border-b border-neutral-100 bg-white flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <CardTitle className="text-base font-semibold text-neutral-900">
              {_t("Recent Login & Device Activity")}
            </CardTitle>
            <CardDescription className="text-xs text-neutral-500 mt-0.5">
              {_t("Review recent sign-ins, IP addresses, and revoke any unfamiliar device sessions.")}
            </CardDescription>
          </div>
          <span className="text-xs text-neutral-400 font-mono">
            {_t("Showing last")} {activities.length} {_t("sessions")}
          </span>
        </CardHeader>

        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-neutral-200/80 bg-neutral-50/70 text-neutral-600 font-semibold uppercase tracking-wider text-[11px]">
                  <th className="py-3 px-5">{_t("Device & Browser")}</th>
                  <th className="py-3 px-5">{_t("IP Address & Location")}</th>
                  <th className="py-3 px-5">{_t("Sign-in Timestamp")}</th>
                  <th className="py-3 px-5">{_t("Status")}</th>
                  <th className="py-3 px-5 text-right">{_t("Actions")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {activities.length > 0 ? (
                  activities.map((item) => (
                    <tr 
                      key={item.id} 
                      className={`hover:bg-neutral-50/60 transition-colors ${item.is_current ? 'bg-emerald-50/20' : ''}`}
                    >
                      <td className="py-3.5 px-5">
                        <div className="flex items-center gap-3">
                          <div className="p-2 rounded-lg bg-neutral-100 border border-neutral-200/80 shrink-0">
                            {getDeviceIcon(item.device_type)}
                          </div>
                          <div>
                            <div className="font-semibold text-neutral-900 flex items-center gap-2">
                              <span>{item.browser}</span>
                              {item.is_current && (
                                <span className="text-[10px] bg-neutral-900 text-white px-1.5 py-0.2 rounded font-medium">
                                  {_t("Current")}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-neutral-500">
                              {item.os} • {item.device_type}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-5">
                        <div className="font-mono text-neutral-800 font-medium">{item.ip_address}</div>
                        <div className="text-[11px] text-neutral-500">{item.location}</div>
                      </td>

                      <td className="py-3.5 px-5">
                        <div className="text-neutral-800 font-medium">{formatTimestamp(item.login_time)}</div>
                        <div className="text-[11px] text-neutral-400">
                          {getRelativeTime(item.login_time)}
                        </div>
                      </td>

                      <td className="py-3.5 px-5">
                        {item.status === 'active' ? (
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                            {_t("Active")}
                          </span>
                        ) : item.status === 'revoked' ? (
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium bg-rose-50 text-rose-700 border border-rose-200">
                            {_t("Revoked")}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium bg-neutral-100 text-neutral-600 border border-neutral-200">
                            {_t("Logged Out")}
                          </span>
                        )}
                      </td>

                      <td className="py-3.5 px-5 text-right">
                        {item.is_current ? (
                          <span className="text-[11px] text-neutral-400 italic">{_t("This Device")}</span>
                        ) : item.status === 'active' ? (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={revokingId === item.id}
                            onClick={() => handleRevokeSingle(item)}
                            className="h-7 px-2.5 text-xs text-rose-600 hover:text-rose-700 hover:bg-rose-50 border-rose-200"
                          >
                            <LogOut className="h-3 w-3 mr-1" />
                            <span>{revokingId === item.id ? 'Signing out...' : 'Sign Out'}</span>
                          </Button>
                        ) : (
                          <span className="text-[11px] text-neutral-400">{_t("Terminated")}</span>
                        )}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan="5" className="py-8 text-center text-neutral-500">
                      {loading ? 'Fetching device activity...' : 'No login activity recorded yet.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Confirmation Dialog for Revoking All Other Sessions */}
      <Dialog open={showRevokeAllModal} onOpenChange={setShowRevokeAllModal}>
        <DialogHeader>
          <div className="flex items-center gap-2 text-rose-600">
            <ShieldAlert className="h-5 w-5" />
            <DialogTitle>{_t("Log Out from All Other Devices?")}</DialogTitle>
          </div>
          <DialogDescription>
            This action will immediately terminate and invalidate all other active sessions and logins across other browsers, laptops, or mobile devices. Your current device will remain signed in.
          </DialogDescription>
        </DialogHeader>

        <DialogFooter className="mt-4 gap-2">
          <Button
            variant="outline"
            onClick={() => setShowRevokeAllModal(false)}
            disabled={revokingAll}
          >
            {_t("Cancel")}
          </Button>
          <Button
            variant="destructive"
            onClick={handleRevokeAllOthers}
            disabled={revokingAll}
            className="bg-rose-600 hover:bg-rose-700 text-white"
          >
            {revokingAll ? _t("Signing out sessions...") : _t("Confirm & Log Out All Other Devices")}
          </Button>
        </DialogFooter>
      </Dialog>

    </div>
  );
}

