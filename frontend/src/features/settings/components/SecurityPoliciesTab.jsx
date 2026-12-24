import React, { useState, useEffect } from 'react';
import { 
  ShieldCheck, 
  ShieldAlert, 
  Key, 
  Mail, 
  Users, 
  Lock, 
  AlertTriangle, 
  CheckCircle2, 
  Save, 
  Smartphone, 
  Globe, 
  Clock, 
  Sparkles,
  Info,
  MapPin
} from 'lucide-react';
import { apiBaseUrl, crmFetch } from '../../../utils/env.js';
import { useAuth } from '../../../context/AuthContext';
import { useToast } from '../../../components/NotificationContext';
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
  Button,
  Badge,
  Input,
  Select
} from '../../../components/ui';
import { useI18n } from '../../../i18n/I18nContext';

export default function SecurityPoliciesTab() {
  const { t: _t } = useI18n();
  const toast = useToast();
  const { user } = useAuth();
  const isSuperadmin = user?.role === 'Superadmin';
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [policies, setPolicies] = useState({
    enforce_2fa: false,
    single_session_only: true,
    new_device_alert: true,
    strict_device_lock: true,
    max_failed_attempts: 5,
    lockout_duration_mins: 15
  });
  const [locPolicy, setLocPolicy] = useState({
    tracking_interval_seconds: 300,
    min_distance_meters: 25,
    require_background: 1,
    gps_mandatory: 1,
    working_hours_only: 1,
    working_hours_start: '09:30',
    working_hours_end: '18:30',
    working_days: 'Mon,Tue,Wed,Thu,Fri,Sat'
  });

  const fetchPolicies = async () => {
    setLoading(true);
    try {
      const [secRes, locRes] = await Promise.all([
        crmFetch(`${apiBaseUrl}/security-policies`).then(r => r.json()).catch(() => null),
        crmFetch(`${apiBaseUrl}/location-tracking?action=config`).then(r => r.json()).catch(() => null),
      ]);
      if (secRes && secRes.success && secRes.data) {
        setPolicies(secRes.data);
      }
      if (locRes && locRes.success && (locRes.tenant_config || locRes.config)) {
        const cfg = locRes.tenant_config || locRes.config;
        setLocPolicy({
          tracking_interval_seconds: Number(cfg.tracking_interval_seconds || 300),
          min_distance_meters: Number(cfg.min_distance_meters ?? 25),
          require_background: cfg.require_background ? 1 : 0,
          gps_mandatory: cfg.gps_mandatory === 0 ? 0 : 1,
          working_hours_only: cfg.working_hours_only === 0 ? 0 : 1,
          working_hours_start: cfg.working_hours_start || '09:30',
          working_hours_end: cfg.working_hours_end || '18:30',
          working_days: cfg.working_days || 'Mon,Tue,Wed,Thu,Fri,Sat'
        });
      }
    } catch (err) {
      console.error('Error fetching security policies:', err);
      toast.error(_t("Unable to fetch security policies"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPolicies();
  }, []);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const [res, locSaveRes] = await Promise.all([
        crmFetch(`${apiBaseUrl}/security-policies`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(policies)
        }),
        crmFetch(`${apiBaseUrl}/location-tracking?action=config`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            tracking_interval_seconds: locPolicy.tracking_interval_seconds,
            min_distance_meters: locPolicy.min_distance_meters,
            require_background: locPolicy.require_background ? 1 : 0,
            gps_mandatory: locPolicy.gps_mandatory ? 1 : 0,
            working_hours_only: locPolicy.working_hours_only ? 1 : 0,
            working_hours_start: locPolicy.working_hours_start || '09:30',
            working_hours_end: locPolicy.working_hours_end || '18:30',
            working_days: locPolicy.working_days || 'Mon,Tue,Wed,Thu,Fri,Sat',
          })
        }).catch(() => null)
      ]);
      const data = await res.json();
      const locJson = locSaveRes ? await locSaveRes.json().catch(() => null) : null;
      if (data && data.success) {
        toast.success(
          locJson && !locJson.success
            ? `Security saved (GPS policy note: ${locJson.error || 'unchanged'})`
            : (data.message || 'Login & GPS security policies saved successfully.')
        );
        if (data.data) {
          setPolicies(data.data);
        }
      } else {
        toast.error(data.error || 'Failed to update security policies');
      }
    } catch (err) {
      console.error('Error saving security policies:', err);
      toast.error(_t("Failed to save security policies"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-6 animate-in fade-in duration-300">
      
      {/* Policy Overview Header */}
      <Card className="border-neutral-200/80 shadow-xs bg-white">
        <CardHeader className="p-5 border-b border-neutral-100 bg-white">
          <div className="flex items-center gap-2 text-neutral-900">
            <ShieldCheck className="h-5 w-5 text-indigo-600" />
            <CardTitle className="text-base font-semibold text-neutral-900">
              {isSuperadmin
                ? _t("System & Superadmin Login Security Controls")
                : _t("Organization Login Security & Access Controls")}
            </CardTitle>
          </div>
          <CardDescription className="text-xs text-neutral-500 mt-1">
            {isSuperadmin
              ? _t("Applies exclusively to Superadmin / system-level accounts. Per-tenant 2FA and sign-in alert controls are configured individually inside Tenant Management.")
              : _t("Enforce enterprise authentication policies, multi-factor verification, and session concurrency controls for all organization members.")}
          </CardDescription>
        </CardHeader>

        <CardContent className="p-6 space-y-6">

          {/* POLICY 1: 2FA Email OTP Verification */}
          <div className="flex items-start justify-between gap-4 p-4 rounded-xl border border-neutral-200/90 bg-neutral-50/50 hover:bg-neutral-50 transition-colors">
            <div className="space-y-1.5 pr-2">
              <div className="flex items-center gap-2.5">
                <div className="p-1.5 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-700">
                  <Mail className="h-4 w-4" />
                </div>
                <label htmlFor="enforce_2fa" className="font-semibold text-sm text-neutral-900 cursor-pointer">
                  {_t("Require Email OTP Verification on Login (2-Step Verification)")}
                </label>
                <Badge variant="outline" className="text-[10px] bg-indigo-50 text-indigo-700 border-indigo-200 font-semibold">
                  {_t("Recommended")}
                </Badge>
              </div>
              <p className="text-xs text-neutral-500 pl-8 leading-relaxed">
                When enabled, every user who signs in with their password will automatically receive a single-use 6-digit verification code on their registered email address. Access is only granted after verifying this code.
              </p>
            </div>
            <div className="pt-1">
              <input
                id="enforce_2fa"
                type="checkbox"
                checked={policies.enforce_2fa}
                onChange={(e) => setPolicies({ ...policies, enforce_2fa: e.target.checked })}
                className="h-5 w-5 rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900 cursor-pointer"
              />
            </div>
          </div>

          {/* POLICY 2: Single Active Session Enforcement (No 2 Logins at same time) */}
          <div className="flex items-start justify-between gap-4 p-4 rounded-xl border border-neutral-200/90 bg-neutral-50/50 hover:bg-neutral-50 transition-colors">
            <div className="space-y-1.5 pr-2">
              <div className="flex items-center gap-2.5">
                <div className="p-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700">
                  <Lock className="h-4 w-4" />
                </div>
                <label htmlFor="single_session_only" className="font-semibold text-sm text-neutral-900 cursor-pointer">
                  {_t("Strict Single Session (No 2 Logins at the Same Time)")}
                </label>
                <Badge variant="outline" className="text-[10px] bg-rose-50 text-rose-700 border-rose-200 font-semibold">
                  {_t("Zero Concurrency")}
                </Badge>
              </div>
              <p className="text-xs text-neutral-500 pl-8 leading-relaxed">
                Prevents account sharing and concurrent browser logins. If a user logs in from a second laptop, phone, or browser, their previous active session is immediately terminated and logged out with a security alert.
              </p>
            </div>
            <div className="pt-1">
              <input
                id="single_session_only"
                type="checkbox"
                checked={policies.single_session_only}
                onChange={(e) => setPolicies({ ...policies, single_session_only: e.target.checked })}
                className="h-5 w-5 rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900 cursor-pointer"
              />
            </div>
          </div>

          {/* POLICY 3: Google-style New Device Login Alerts */}
          <div className="flex items-start justify-between gap-4 p-4 rounded-xl border border-neutral-200/90 bg-neutral-50/50 hover:bg-neutral-50 transition-colors">
            <div className="space-y-1.5 pr-2">
              <div className="flex items-center gap-2.5">
                <div className="p-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700">
                  <Globe className="h-4 w-4" />
                </div>
                <label htmlFor="new_device_alert" className="font-semibold text-sm text-neutral-900 cursor-pointer">
                  {_t("Send Email Security Alert on New Device Sign-in")}
                </label>
                <Badge variant="outline" className="text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200 font-semibold">
                  {_t("Google Security Standard")}
                </Badge>
              </div>
              <p className="text-xs text-neutral-500 pl-8 leading-relaxed">
                {_t("Immediately dispatches an automated security alert email to the user whenever a login originates from a new device, operating system, or unusual IP address.")}
              </p>
            </div>
            <div className="pt-1">
              <input
                id="new_device_alert"
                type="checkbox"
                checked={policies.new_device_alert}
                onChange={(e) => setPolicies({ ...policies, new_device_alert: e.target.checked })}
                className="h-5 w-5 rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900 cursor-pointer"
              />
            </div>
          </div>

          {/* POLICY 3b: Strict Mobile Device Hardware Lock (1 Device per User until Admin Resets) */}
          <div className="flex items-start justify-between gap-4 p-4 rounded-xl border border-indigo-200/90 bg-indigo-50/35 hover:bg-indigo-50/55 transition-colors">
            <div className="space-y-1.5 pr-2">
              <div className="flex items-center gap-2.5 flex-wrap">
                <div className="p-1.5 rounded-lg bg-indigo-100 border border-indigo-200 text-indigo-700">
                  <Smartphone className="h-4 w-4" />
                </div>
                <label htmlFor="strict_device_lock" className="font-semibold text-sm text-neutral-900 cursor-pointer">
                  {_t("Strict Mobile Device Lock (Block New Phones Until Admin Reset)")}
                </label>
                <Badge variant="outline" className="text-[10px] bg-indigo-50 text-indigo-700 border-indigo-200 font-semibold">
                  {_t("Anti-Credential Sharing")}
                </Badge>
              </div>
              <p className="text-xs text-neutral-600 pl-8 leading-relaxed">
                {_t("Binds each mobile user account to their first verified smartphone hardware ID. Any sign-in attempt from another phone is strictly blocked and flagged as a security alert until an Admin resets the device binding inside Tracking -> User Info.")}
              </p>
            </div>
            <div className="pt-1">
              <input
                id="strict_device_lock"
                type="checkbox"
                checked={policies.strict_device_lock !== false}
                onChange={(e) => setPolicies({ ...policies, strict_device_lock: e.target.checked })}
                className="h-5 w-5 rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900 cursor-pointer"
              />
            </div>
          </div>

          {/* POLICY 3c: Mandatory Mobile GPS Lock */}
          <div className="p-4 rounded-xl border border-amber-200/90 bg-amber-50/40 space-y-3">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1.5 pr-2">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <div className="p-1.5 rounded-lg bg-amber-100 border border-amber-200 text-amber-700">
                    <MapPin className="h-4 w-4" />
                  </div>
                  <label htmlFor="gps_mandatory" className="font-semibold text-sm text-neutral-900 cursor-pointer">
                    {_t("Require Mandatory GPS on Mobile App (Block Usage If GPS Off)")}
                  </label>
                  <Badge variant="outline" className="text-[10px] bg-amber-50 text-amber-700 border-amber-200 font-semibold">
                    {locPolicy.gps_mandatory ? _t("Mandatory") : _t("Optional")}
                  </Badge>
                </div>
                <p className="text-xs text-neutral-600 pl-8 leading-relaxed">
                  {_t("When enabled, mobile users must keep device GPS and Location permissions active to use the app. Turning GPS off immediately locks all screens until GPS is re-enabled.")}
                </p>
              </div>
              <div className="pt-1">
                <input
                  id="gps_mandatory"
                  type="checkbox"
                  checked={Boolean(locPolicy.gps_mandatory)}
                  onChange={(e) => setLocPolicy({ ...locPolicy, gps_mandatory: e.target.checked ? 1 : 0 })}
                  className="h-5 w-5 rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900 cursor-pointer"
                />
              </div>
            </div>
            {Boolean(locPolicy.gps_mandatory) && (
              <label className="flex items-center gap-2 pl-8 text-xs font-medium text-neutral-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(locPolicy.require_background)}
                  onChange={(e) => setLocPolicy({ ...locPolicy, require_background: e.target.checked ? 1 : 0 })}
                  className="rounded border-neutral-300"
                />
                <span>{_t('Also require Background "Allow all the time" permission on standalone Android/iOS builds')}</span>
              </label>
            )}
            <div className="pl-8 pt-2 border-t border-amber-200/70 space-y-2.5">
              <label className="flex items-start gap-2 text-xs font-medium text-neutral-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(locPolicy.working_hours_only)}
                  onChange={(e) => setLocPolicy({ ...locPolicy, working_hours_only: e.target.checked ? 1 : 0 })}
                  className="rounded border-neutral-300 mt-0.5"
                />
                <div>
                  <span className="font-semibold block">
                    {_t('Track Location Only During Working Hours (Pause After Shift, Leave & Holidays)')}
                  </span>
                  <span className="text-[11px] text-neutral-500 block mt-0.5">
                    {_t('GPS logging and mandatory GPS app lock stay active only during working hours on working days, stopping automatically once clocked out or on Approved Leave.')}
                  </span>
                </div>
              </label>
              {Boolean(locPolicy.working_hours_only) && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pl-5">
                  <div>
                    <label className="text-[11px] font-semibold text-neutral-600 block mb-1">{_t('Shift Start')}</label>
                    <Input
                      type="time"
                      value={locPolicy.working_hours_start}
                      onChange={(e) => setLocPolicy({ ...locPolicy, working_hours_start: e.target.value })}
                      className="h-8 text-xs bg-white"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-neutral-600 block mb-1">{_t('Shift End')}</label>
                    <Input
                      type="time"
                      value={locPolicy.working_hours_end}
                      onChange={(e) => setLocPolicy({ ...locPolicy, working_hours_end: e.target.value })}
                      className="h-8 text-xs bg-white"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-neutral-600 block mb-1">{_t('Working Days')}</label>
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => {
                        const list = (locPolicy.working_days || '').split(',').map((s) => s.trim()).filter(Boolean);
                        const active = list.includes(d);
                        return (
                          <button
                            key={d}
                            type="button"
                            onClick={() => {
                              const next = active ? list.filter((x) => x !== d) : [...list, d];
                              setLocPolicy({ ...locPolicy, working_days: next.length ? next.join(',') : d });
                            }}
                            className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border cursor-pointer ${
                              active ? 'bg-neutral-900 text-white border-neutral-900' : 'bg-white text-neutral-600 border-neutral-200'
                            }`}
                          >
                            {d}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* POLICY 4: Brute-Force Password Lockout Settings */}
          <div className="p-4 rounded-xl border border-neutral-200/90 bg-neutral-50/50 space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="p-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-700">
                <AlertTriangle className="h-4 w-4" />
              </div>
              <span className="font-semibold text-sm text-neutral-900">
                {_t("Brute-Force Account Lockout Protection")}
              </span>
              <Badge variant="outline" className="text-[10px] bg-amber-50 text-amber-700 border-amber-200 font-semibold">
                {_t("Anti-Bot Guard")}
              </Badge>
            </div>
            <p className="text-xs text-neutral-500 pl-8">
              {_t("Protect user credentials against automated dictionary or credential stuffing attacks by locking the account after repeated password failures.")}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pl-8 pt-1">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-neutral-700 block">
                  {_t("Max Consecutive Failed Attempts")}
                </label>
                <Input
                  type="number"
                  min="3"
                  max="15"
                  value={policies.max_failed_attempts}
                  onChange={(e) => setPolicies({ ...policies, max_failed_attempts: parseInt(e.target.value) || 5 })}
                  className="h-9 text-xs"
                />
                <p className="text-[11px] text-neutral-400">{_t("Account locks after this number of failed passwords (default: 5).")}</p>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-neutral-700 block">
                  {_t("Lockout Duration (Minutes)")}
                </label>
                <Input
                  type="number"
                  min="5"
                  max="120"
                  value={policies.lockout_duration_mins}
                  onChange={(e) => setPolicies({ ...policies, lockout_duration_mins: parseInt(e.target.value) || 15 })}
                  className="h-9 text-xs"
                />
                <p className="text-[11px] text-neutral-400">{_t("Minutes before user can re-attempt login (default: 15 mins).")}</p>
              </div>
            </div>
          </div>

        </CardContent>

        <CardFooter className="p-5 border-t border-neutral-100 bg-white flex items-center justify-between">
          <div className="text-xs text-neutral-400 flex items-center gap-1.5">
            <Info className="h-3.5 w-3.5" />
            <span>{_t("Changes apply immediately across all team member sign-ins.")}</span>
          </div>

          <Button
            type="submit"
            disabled={saving || loading}
            className="h-9 px-4 gap-2 text-xs font-medium bg-neutral-900 hover:bg-neutral-800 text-white shadow-xs cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{saving ? _t("Saving Policies...") : _t("Save Security Policies")}</span>
          </Button>
        </CardFooter>
      </Card>

    </form>
  );
}

