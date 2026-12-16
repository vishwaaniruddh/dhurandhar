import { useState, useEffect, useCallback } from 'react';
import { apiBaseUrl } from '../../../utils/env.js';
import { isManagementRole } from '../../../utils/roles.js';
import { useHRMS } from '../context/HRMSContext';
import {
  MapPin, Plus, Edit3, Trash2, Navigation, Building2,
  Users, CheckCircle2, ExternalLink, RefreshCw, Star, UserPlus, AlertTriangle, Search
} from 'lucide-react';
import { Card, CardContent } from '../../../components/ui/card';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '../../../components/ui/dialog';
import { useI18n } from '../../../i18n/I18nContext';

const emptyForm = {
  name: '',
  code: '',
  address: '',
  city: '',
  state: '',
  country: '',
  latitude: '',
  longitude: '',
  radius_meters: '',
  is_default: false,
  is_active: true,
};

const Offices = () => {
  const { t: _t } = useI18n();
  const { toast, tenantId, activeRole } = useHRMS();

  const [offices, setOffices] = useState([]);
  const [unassignedCount, setUnassignedCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [editingOffice, setEditingOffice] = useState(null);
  const [form, setForm] = useState(emptyForm);

  // Assign Staff / Users Modal states
  const [assignOffice, setAssignOffice] = useState(null);
  const [assignMembers, setAssignMembers] = useState([]);
  const [assignLoading, setAssignLoading] = useState(false);
  const [assignSaving, setAssignSaving] = useState(false);
  const [assignSearch, setAssignSearch] = useState('');
  const [selectedEmpIds, setSelectedEmpIds] = useState(new Set());
  const [selectedUserIds, setSelectedUserIds] = useState(new Set());

  const canManage = isManagementRole(activeRole);

  const fetchOffices = useCallback(() => {
    setLoading(true);
    fetch(`${apiBaseUrl}/hrms/offices?include_inactive=1&tenant_id=${tenantId}`)
      .then(r => r.json())
      .then(res => {
        if (res.success) {
          setOffices(res.data || []);
          setUnassignedCount(Number(res.unassigned_employee_count ?? 0));
        }
      })
      .finally(() => setLoading(false));
  }, [tenantId]);

  const openAssignModal = (office) => {
    setAssignOffice(office);
    setAssignSearch('');
    setAssignLoading(true);
    Promise.all([
      fetch(`${apiBaseUrl}/hrms/employees?status=Active&tenant_id=${tenantId}`).then(r => r.json()).catch(() => ({})),
      fetch(`${apiBaseUrl}/users`).then(r => r.json()).catch(() => ({})),
    ])
      .then(([empRes, userRes]) => {
        const emps = empRes?.success && Array.isArray(empRes.data) ? empRes.data : [];
        const usrs = userRes?.success && Array.isArray(userRes.data) ? userRes.data : [];
        const linkedUserIds = new Set(emps.filter(e => e.user_id).map(e => Number(e.user_id)));

        const rows = [
          ...emps.map(e => ({
            key: `emp-${e.id}`,
            kind: 'employee',
            empId: Number(e.id),
            userId: e.user_id ? Number(e.user_id) : null,
            name: `${e.first_name || ''} ${e.last_name || ''}`.trim(),
            subtitle: `${e.emp_code || 'EMP'}${e.email ? ` • ${e.email}` : ''}`,
            officeId: e.office_id ? Number(e.office_id) : null,
            officeName: e.office_name || '',
          })),
          ...usrs
            .filter(u => Number(u.is_active ?? 1) === 1 && !linkedUserIds.has(Number(u.id)) && !u.employee_id)
            .map(u => ({
              key: `usr-${u.id}`,
              kind: 'user',
              empId: null,
              userId: Number(u.id),
              name: `${u.first_name || ''} ${u.last_name || ''}`.trim(),
              subtitle: `${u.role || 'User'} • ${u.email || ''}`,
              officeId: u.office_id ? Number(u.office_id) : null,
              officeName: u.office_name || '',
            })),
        ];

        const initEmps = new Set(rows.filter(r => r.kind === 'employee' && r.officeId === Number(office.id)).map(r => r.empId));
        const initUsers = new Set(rows.filter(r => r.kind === 'user' && r.officeId === Number(office.id)).map(r => r.userId));
        setSelectedEmpIds(initEmps);
        setSelectedUserIds(initUsers);
        setAssignMembers(rows);
      })
      .finally(() => setAssignLoading(false));
  };

  const toggleAssignRow = (row) => {
    if (row.kind === 'employee') {
      setSelectedEmpIds(prev => {
        const next = new Set(prev);
        if (next.has(row.empId)) next.delete(row.empId);
        else next.add(row.empId);
        return next;
      });
    } else {
      setSelectedUserIds(prev => {
        const next = new Set(prev);
        if (next.has(row.userId)) next.delete(row.userId);
        else next.add(row.userId);
        return next;
      });
    }
  };

  const selectAllUnassignedInModal = () => {
    setSelectedEmpIds(prev => {
      const next = new Set(prev);
      assignMembers.filter(r => r.kind === 'employee' && !r.officeId).forEach(r => next.add(r.empId));
      return next;
    });
    setSelectedUserIds(prev => {
      const next = new Set(prev);
      assignMembers.filter(r => r.kind === 'user' && !r.officeId).forEach(r => next.add(r.userId));
      return next;
    });
  };

  const handleSaveAssignMembers = () => {
    if (!assignOffice) return;
    setAssignSaving(true);
    fetch(`${apiBaseUrl}/hrms/offices?action=assign_members&tenant_id=${tenantId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        office_id: assignOffice.id,
        employee_ids: Array.from(selectedEmpIds),
        user_ids: Array.from(selectedUserIds),
        tenant_id: tenantId,
      }),
    })
      .then(r => r.json())
      .then(res => {
        if (res.success) {
          toast.success(res.message || _t("Members assigned to office."));
          setAssignOffice(null);
          fetchOffices();
        } else {
          toast.error(res.error || _t("Assignment failed."));
        }
      })
      .finally(() => setAssignSaving(false));
  };

  const handleAssignAllUnassigned = (office) => {
    if (!office) return;
    fetch(`${apiBaseUrl}/hrms/offices?action=assign_unassigned&tenant_id=${tenantId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ office_id: office.id, tenant_id: tenantId }),
    })
      .then(r => r.json())
      .then(res => {
        if (res.success) {
          toast.success(res.message || _t("Unassigned staff linked."));
          fetchOffices();
        } else {
          toast.error(res.error || _t("Could not assign staff."));
        }
      });
  };

  useEffect(() => {
    fetchOffices();
  }, [fetchOffices]);

  const openAdd = () => {
    setEditingOffice(null);
    setForm({ ...emptyForm, is_default: offices.length === 0 });
    setShowModal(true);
  };

  const openEdit = (office) => {
    setEditingOffice(office);
    setForm({
      name: office.name || '',
      code: office.code || '',
      address: office.address || '',
      city: office.city || '',
      state: office.state || '',
      country: office.country || '',
      latitude: office.latitude != null ? String(office.latitude) : '',
      longitude: office.longitude != null ? String(office.longitude) : '',
      radius_meters: office.radius_meters != null ? String(office.radius_meters) : '',
      is_default: Boolean(Number(office.is_default)),
      is_active: Number(office.is_active ?? 1) === 1,
    });
    setShowModal(true);
  };

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      toast.error(_t("Browser geolocation is not supported."));
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setForm(prev => ({
          ...prev,
          latitude: pos.coords.latitude.toFixed(7),
          longitude: pos.coords.longitude.toFixed(7),
        }));
        setLocating(false);
        toast.success(_t("Current GPS coordinates captured."));
      },
      (err) => {
        setLocating(false);
        toast.error(err?.message || _t("Unable to fetch current GPS coordinates."));
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  };

  const handleLatChange = (val) => {
    // Support pasting "19.0760, 72.8777" directly into the latitude box
    if (val.includes(',')) {
      const parts = val.split(',').map(s => s.trim());
      if (parts.length >= 2 && !Number.isNaN(Number(parts[0])) && !Number.isNaN(Number(parts[1]))) {
        setForm(prev => ({ ...prev, latitude: parts[0], longitude: parts[1] }));
        return;
      }
    }
    setForm(prev => ({ ...prev, latitude: val }));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!form.name.trim()) {
      toast.error(_t("Office name is required."));
      return;
    }
    if (!form.latitude.trim() || !form.longitude.trim()) {
      toast.error(_t("Latitude and Longitude are required."));
      return;
    }
    setSaving(true);
    const payload = {
      ...(editingOffice ? { id: editingOffice.id } : {}),
      name: form.name.trim(),
      code: form.code.trim(),
      address: form.address.trim(),
      city: form.city.trim(),
      state: form.state.trim(),
      country: form.country.trim(),
      latitude: Number(form.latitude),
      longitude: Number(form.longitude),
      radius_meters: form.radius_meters !== '' ? Number(form.radius_meters) : null,
      is_default: form.is_default ? 1 : 0,
      is_active: form.is_active ? 1 : 0,
      tenant_id: tenantId,
    };

    fetch(`${apiBaseUrl}/hrms/offices`, {
      method: editingOffice ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
      .then(r => r.json())
      .then(res => {
        if (res.success) {
          toast.success(res.message || _t("Office saved."));
          setShowModal(false);
          fetchOffices();
        } else {
          toast.error(res.error || _t("Could not save office."));
        }
      })
      .finally(() => setSaving(false));
  };

  const handleDelete = (office) => {
    if (!confirm(`Delete office "${office.name}"?`)) return;
    fetch(`${apiBaseUrl}/hrms/offices?id=${office.id}&tenant_id=${tenantId}`, { method: 'DELETE' })
      .then(r => r.json())
      .then(res => {
        if (res.success) {
          toast.success(res.message || _t("Office deleted."));
          fetchOffices();
        } else {
          toast.error(res.error || _t("Delete failed."));
        }
      });
  };

  return (
    <div className="space-y-6 pb-12 animate-in fade-in-50">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-neutral-200/80 dark:border-neutral-800 pb-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
              {_t("Office Locations")}
            </h2>
            <Badge variant="outline" className="text-xs px-2.5 py-0.5">
              {offices.length} {_t("Offices")}
            </Badge>
          </div>
          <p className="text-xs text-neutral-500 mt-1">
            {_t("Configure office addresses and GPS coordinates (lat/long) for employee assignment and attendance geofencing.")}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={fetchOffices} className="h-8 gap-1.5 text-xs">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {_t("Refresh")}
          </Button>
          {canManage && (
            <Button
              size="sm"
              onClick={openAdd}
              className="h-8 gap-1.5 text-xs bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-white dark:text-neutral-900"
            >
              <Plus className="h-3.5 w-3.5" />
              {_t("Add Office")}
            </Button>
          )}
        </div>
      </div>

      {canManage && unassignedCount > 0 && offices.length > 0 && (
        <Card className="border-amber-300 bg-amber-50/70 dark:bg-amber-950/30 dark:border-amber-800/60 p-3.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs text-amber-900 dark:text-amber-200">
              <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
              <span>
                <strong>{unassignedCount}</strong> {_t("active employee(s) do not have an assigned office yet.")}
              </span>
            </div>
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs border-amber-400 text-amber-900 dark:text-amber-100 hover:bg-amber-100/70 shrink-0"
              onClick={() => handleAssignAllUnassigned(offices.find(o => Number(o.is_default) === 1 && Number(o.is_active) === 1) || offices.find(o => Number(o.is_active) === 1) || offices[0])}
            >
              {_t("Assign Unassigned to")} {(offices.find(o => Number(o.is_default) === 1 && Number(o.is_active) === 1) || offices.find(o => Number(o.is_active) === 1) || offices[0])?.name}
            </Button>
          </div>
        </Card>
      )}

      {loading ? (
        <div className="text-center py-12 text-xs text-neutral-400">{_t("Loading office locations...")}</div>
      ) : offices.length === 0 ? (
        <Card className="border-dashed py-14 text-center">
          <Building2 className="mx-auto h-10 w-10 text-neutral-400 mb-2 opacity-60" />
          <p className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">{_t("No office locations configured yet.")}</p>
          <p className="text-xs text-neutral-500 mt-1 max-w-md mx-auto">
            {_t("Add your office branches with latitude & longitude so employees can be linked and geo-fenced when clocking in and out.")}
          </p>
          {canManage && (
            <Button size="sm" onClick={openAdd} className="mt-4 gap-1.5 text-xs">
              <Plus className="h-3.5 w-3.5" /> {_t("Add First Office")}
            </Button>
          )}
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {offices.map((office) => (
            <Card key={office.id} className="border border-neutral-200/80 dark:border-neutral-800 shadow-2xs hover:shadow-sm transition-shadow">
              <CardContent className="p-5 flex flex-col justify-between h-full space-y-4">
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-lg bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0 border border-blue-200/80 dark:border-blue-800/60">
                        <MapPin className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <h3 className="text-sm font-bold text-neutral-900 dark:text-neutral-100 truncate">
                            {office.name}
                          </h3>
                          {office.code && (
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300">
                              {office.code}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                          {Number(office.is_default) === 1 && (
                            <Badge variant="outline" className="text-[10px] bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 gap-1">
                              <Star className="h-2.5 w-2.5" /> {_t("Default")}
                            </Badge>
                          )}
                          <Badge
                            variant="outline"
                            className={`text-[10px] ${
                              Number(office.is_active) === 1
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400'
                                : 'bg-neutral-100 text-neutral-500 border-neutral-200'
                            }`}
                          >
                            {Number(office.is_active) === 1 ? _t("Active") : _t("Inactive")}
                          </Badge>
                          {office.radius_meters ? (
                            <Badge variant="outline" className="text-[10px] font-mono">
                              {office.radius_meters}m {_t("override")}
                            </Badge>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    {canManage && (
                      <div className="flex items-center gap-1 shrink-0">
                        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openEdit(office)}>
                          <Edit3 className="h-3.5 w-3.5" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-neutral-400 hover:text-rose-600" onClick={() => handleDelete(office)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    )}
                  </div>

                  {office.address && (
                    <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed">
                      {[office.address, office.city, office.state, office.country].filter(Boolean).join(', ')}
                    </p>
                  )}

                  <div className="p-2.5 rounded-lg bg-neutral-50 dark:bg-neutral-900/60 border border-neutral-200/70 dark:border-neutral-800 flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] text-neutral-700 dark:text-neutral-300">
                      {Number(office.latitude).toFixed(6)}, {Number(office.longitude).toFixed(6)}
                    </span>
                    <a
                      href={`https://maps.google.com/?q=${office.latitude},${office.longitude}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:underline"
                    >
                      {_t("Map")} <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>

                <div className="pt-3 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-between gap-2 text-xs text-neutral-500">
                  <span className="flex items-center gap-1.5 font-medium text-neutral-700 dark:text-neutral-300">
                    <Users className="h-3.5 w-3.5 text-neutral-400" />
                    {office.employee_count || 0} {_t("Assigned")}
                  </span>
                  {canManage ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => openAssignModal(office)}
                      className="h-7 px-2.5 text-[11px] gap-1"
                    >
                      <UserPlus className="h-3 w-3 text-blue-600" /> {_t("Assign Users")}
                    </Button>
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={showModal} onClose={() => setShowModal(false)} maxWidth="max-w-xl">
        <DialogHeader>
          <DialogTitle>{editingOffice ? _t("Edit Office Location") : _t("Add Office Location")}</DialogTitle>
          <DialogDescription>
            {_t("Set exact latitude and longitude so employee punch-in/out distance can be verified.")}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 pt-2">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2 space-y-1">
              <label className="text-xs font-medium">{_t("Office Name *")}</label>
              <Input
                value={form.name}
                onChange={e => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. Mumbai HQ"
                required
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">{_t("Code")}</label>
              <Input
                value={form.code}
                onChange={e => setForm({ ...form, code: e.target.value })}
                placeholder="e.g. MUM-HQ"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium">{_t("Address / Location")}</label>
            <Input
              value={form.address}
              onChange={e => setForm({ ...form, address: e.target.value })}
              placeholder="Street, building, landmark..."
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium">{_t("City")}</label>
              <Input value={form.city} onChange={e => setForm({ ...form, city: e.target.value })} placeholder="Mumbai" />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">{_t("State")}</label>
              <Input value={form.state} onChange={e => setForm({ ...form, state: e.target.value })} placeholder="Maharashtra" />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">{_t("Country")}</label>
              <Input value={form.country} onChange={e => setForm({ ...form, country: e.target.value })} placeholder="India" />
            </div>
          </div>

          <div className="p-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/40 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 block">
                  {_t("GPS Coordinates *")}
                </span>
                <span className="text-[11px] text-neutral-500">
                  {_t("Tip: You can paste 'lat, lng' into Latitude or use current GPS.")}
                </span>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleUseCurrentLocation}
                disabled={locating}
                className="h-7 text-xs gap-1.5"
              >
                <Navigation className="h-3.5 w-3.5 text-blue-600" />
                {locating ? _t("Locating...") : _t("Use Current GPS")}
              </Button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">{_t("Latitude *")}</label>
                <Input
                  value={form.latitude}
                  onChange={e => handleLatChange(e.target.value)}
                  placeholder="e.g. 19.076090"
                  required
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">{_t("Longitude *")}</label>
                <Input
                  value={form.longitude}
                  onChange={e => setForm({ ...form, longitude: e.target.value })}
                  placeholder="e.g. 72.877426"
                  required
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            <div className="space-y-1">
              <label className="text-xs font-medium">{_t("Custom Geofence Radius (meters, optional)")}</label>
              <Input
                type="number"
                min="10"
                max="50000"
                value={form.radius_meters}
                onChange={e => setForm({ ...form, radius_meters: e.target.value })}
                placeholder={_t("Blank = use tenant default")}
              />
            </div>

            <div className="flex items-center gap-4 pb-1.5">
              <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.is_default}
                  onChange={e => setForm({ ...form, is_default: e.target.checked })}
                />
                {_t("Default Office")}
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.is_active}
                  onChange={e => setForm({ ...form, is_active: e.target.checked })}
                />
                {_t("Active")}
              </label>
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setShowModal(false)}>
              {_t("Cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? _t("Saving...") : editingOffice ? _t("Save Changes") : _t("Create Office")}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      <Dialog open={Boolean(assignOffice)} onClose={() => setAssignOffice(null)} maxWidth="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-blue-600" />
            {_t("Assign Staff & Users to")} {assignOffice?.name}
          </DialogTitle>
          <DialogDescription>
            {_t("Select employees or system users to link to this office. Users without an employee profile will be linked automatically.")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 pt-2">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-neutral-400" />
              <Input
                value={assignSearch}
                onChange={e => setAssignSearch(e.target.value)}
                placeholder={_t("Search name, code, email...")}
                className="pl-9 h-8 text-xs"
              />
            </div>
            <Button type="button" variant="outline" size="sm" onClick={selectAllUnassignedInModal} className="h-8 text-xs shrink-0">
              {_t("Select Unassigned")}
            </Button>
          </div>

          <div className="max-h-72 overflow-y-auto divide-y divide-neutral-200 dark:divide-neutral-800 border border-neutral-200 dark:border-neutral-800 rounded-lg">
            {assignLoading ? (
              <div className="py-10 text-center text-xs text-neutral-400">{_t("Loading employees & users...")}</div>
            ) : assignMembers
                .filter(m => !assignSearch.trim() || `${m.name} ${m.subtitle}`.toLowerCase().includes(assignSearch.trim().toLowerCase()))
                .map(row => {
                  const checked = row.kind === 'employee' ? selectedEmpIds.has(row.empId) : selectedUserIds.has(row.userId);
                  return (
                    <label
                      key={row.key}
                      className="flex items-center justify-between gap-3 px-3 py-2.5 hover:bg-neutral-50 dark:hover:bg-neutral-800/40 cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleAssignRow(row)}
                          className="h-4 w-4 rounded border-neutral-300"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 truncate">{row.name}</div>
                          <div className="text-[11px] text-neutral-500 truncate">{row.subtitle}</div>
                        </div>
                      </div>
                      <Badge
                        variant="outline"
                        className={`text-[10px] shrink-0 ${
                          row.officeId === Number(assignOffice?.id)
                            ? 'bg-blue-50 text-blue-700 border-blue-200'
                            : row.officeName
                              ? 'bg-neutral-50 text-neutral-600'
                              : 'bg-amber-50 text-amber-700 border-amber-200'
                        }`}
                      >
                        {row.officeName || _t("Unassigned")}
                      </Badge>
                    </label>
                  );
                })}
          </div>
        </div>

        <DialogFooter className="pt-3">
          <Button type="button" variant="outline" onClick={() => setAssignOffice(null)}>
            {_t("Cancel")}
          </Button>
          <Button type="button" onClick={handleSaveAssignMembers} disabled={assignSaving || (selectedEmpIds.size + selectedUserIds.size === 0)}>
            {assignSaving ? _t("Assigning...") : `${_t("Assign Selected")} (${selectedEmpIds.size + selectedUserIds.size})`}
          </Button>
        </DialogFooter>
      </Dialog>
    </div>
  );
};

export default Offices;
