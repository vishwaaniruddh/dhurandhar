import { useState, useEffect, useCallback } from 'react';
import { apiBaseUrl } from '../../../utils/env.js';
import { Clock, Plus, RefreshCw, Trash2, Users, Edit3, Moon, Sun, CalendarCheck } from 'lucide-react';
import { Card, CardContent } from '../../../components/ui/card';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Select } from '../../../components/ui/select';
import { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '../../../components/ui/dialog';

const DAYS = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export default function ShiftRosterView({ tenantId, isHRMSAdmin, employees = [], toast, _t }) {
  const [shifts, setShifts] = useState([]);
  const [rosters, setRosters] = useState([]);
  const [myShift, setMyShift] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [shiftModal, setShiftModal] = useState(false);
  const [shiftForm, setShiftForm] = useState({
    id: null,
    name: '',
    code: '',
    start_time: '09:30',
    end_time: '18:30',
    grace_minutes: 15,
    half_day_hours: 4.5,
    full_day_hours: 8.0,
    weekly_offs: 'Sun',
    is_night_shift: false,
    is_active: true,
  });

  const [rosterModal, setRosterModal] = useState(false);
  const [rosterForm, setRosterForm] = useState({
    shift_id: '',
    employee_ids: [],
    effective_from: new Date().toISOString().split('T')[0],
    effective_to: '',
    day_of_week: '',
    notes: '',
  });

  const loadData = useCallback(() => {
    setLoading(true);
    Promise.all([
      fetch(`${apiBaseUrl}/hrms/shifts?tenant_id=${tenantId}`).then(r => r.json()),
      fetch(`${apiBaseUrl}/hrms/shifts?action=rosters&tenant_id=${tenantId}`).then(r => r.json()),
      fetch(`${apiBaseUrl}/hrms/shifts?action=my_shift&tenant_id=${tenantId}`).then(r => r.json()),
    ])
      .then(([sRes, rRes, mRes]) => {
        if (sRes?.success) setShifts(sRes.data || []);
        if (rRes?.success) setRosters(rRes.data || []);
        if (mRes?.success) setMyShift(mRes.data || null);
      })
      .catch(() => toast.error(_t('Unable to load shifts & rosters.')))
      .finally(() => setLoading(false));
  }, [tenantId, toast, _t]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openCreateShift = () => {
    setShiftForm({
      id: null,
      name: '',
      code: '',
      start_time: '09:30',
      end_time: '18:30',
      grace_minutes: 15,
      half_day_hours: 4.5,
      full_day_hours: 8.0,
      weekly_offs: 'Sun',
      is_night_shift: false,
      is_active: true,
    });
    setShiftModal(true);
  };

  const openEditShift = (s) => {
    setShiftForm({
      id: s.id,
      name: s.name || '',
      code: s.code || '',
      start_time: String(s.start_time || '09:30:00').slice(0, 5),
      end_time: String(s.end_time || '18:30:00').slice(0, 5),
      grace_minutes: Number(s.grace_minutes ?? 15),
      half_day_hours: Number(s.half_day_hours ?? 4.5),
      full_day_hours: Number(s.full_day_hours ?? 8.0),
      weekly_offs: s.weekly_offs || 'Sun',
      is_night_shift: Boolean(Number(s.is_night_shift)),
      is_active: Boolean(Number(s.is_active ?? 1)),
    });
    setShiftModal(true);
  };

  const handleSaveShift = (e) => {
    e.preventDefault();
    if (!shiftForm.name.trim()) return toast.error(_t('Shift name is required.'));
    setSaving(true);
    fetch(`${apiBaseUrl}/hrms/shifts?action=shift&tenant_id=${tenantId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...shiftForm, tenant_id: tenantId }),
    })
      .then(r => r.json())
      .then(res => {
        if (res?.success) {
          toast.success(res.message || _t('Shift saved.'));
          setShiftModal(false);
          loadData();
        } else {
          toast.error(res?.error || _t('Failed to save shift.'));
        }
      })
      .catch(() => toast.error(_t('Network error saving shift.')))
      .finally(() => setSaving(false));
  };

  const handleDeleteShift = (id) => {
    if (!window.confirm(_t('Delete this shift and its roster assignments?'))) return;
    fetch(`${apiBaseUrl}/hrms/shifts?action=shift&id=${id}&tenant_id=${tenantId}`, { method: 'DELETE' })
      .then(r => r.json())
      .then(res => {
        if (res?.success) {
          toast.success(_t('Shift deleted.'));
          loadData();
        } else toast.error(res?.error || _t('Failed to delete shift.'));
      });
  };

  const handleAssignRoster = (e) => {
    e.preventDefault();
    if (!rosterForm.shift_id || rosterForm.employee_ids.length === 0) {
      return toast.error(_t('Select a shift and at least one employee.'));
    }
    setSaving(true);
    fetch(`${apiBaseUrl}/hrms/shifts?action=assign_roster&tenant_id=${tenantId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...rosterForm, tenant_id: tenantId }),
    })
      .then(r => r.json())
      .then(res => {
        if (res?.success) {
          toast.success(res.message || _t('Shift roster updated.'));
          setRosterModal(false);
          loadData();
        } else {
          toast.error(res?.error || _t('Could not assign shift roster.'));
        }
      })
      .catch(() => toast.error(_t('Network error assigning roster.')))
      .finally(() => setSaving(false));
  };

  const handleRemoveRoster = (id) => {
    fetch(`${apiBaseUrl}/hrms/shifts?action=roster&id=${id}&tenant_id=${tenantId}`, { method: 'DELETE' })
      .then(r => r.json())
      .then(res => {
        if (res?.success) {
          toast.success(_t('Roster assignment removed.'));
          loadData();
        }
      });
  };

  const toggleEmpSelection = (id) => {
    const numId = Number(id);
    setRosterForm(f => ({
      ...f,
      employee_ids: f.employee_ids.includes(numId)
        ? f.employee_ids.filter(x => x !== numId)
        : [...f.employee_ids, numId],
    }));
  };

  return (
    <div className="space-y-5">
      {/* My Today Shift Banner */}
      {myShift && (
        <Card className="border-blue-200/80 bg-blue-50/50 dark:border-blue-900/50 dark:bg-blue-950/20">
          <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="h-9 w-9 rounded-lg bg-blue-600 text-white flex items-center justify-center">
                {myShift.is_night_shift ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
              </div>
              <div>
                <p className="text-xs font-semibold text-blue-900 dark:text-blue-200">
                  {_t("Your Active Shift Today")}: {myShift.shift_name}
                </p>
                <p className="text-[11px] text-blue-700/80 dark:text-blue-300/80">
                  {String(myShift.shift_start).slice(0, 5)} – {String(myShift.shift_end).slice(0, 5)} · Grace {myShift.grace_minutes}m · Half-day &lt; {myShift.half_day_hours}h
                </p>
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={loadData} className="h-8 text-xs">
              <RefreshCw className={`h-3.5 w-3.5 mr-1 ${loading ? 'animate-spin' : ''}`} /> {_t('Refresh')}
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Shifts Catalog */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-neutral-900 dark:text-white flex items-center gap-2">
            <Clock className="h-4 w-4 text-blue-600" /> {_t('Shift Definitions')}
          </h3>
          <p className="text-xs text-neutral-500">{_t('Define multi-shift timings for automatic Late & Half-Day calculation on punch-in/out.')}</p>
        </div>
        {isHRMSAdmin && (
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => { setRosterForm(f => ({ ...f, shift_id: shifts[0]?.id ? String(shifts[0].id) : '', employee_ids: [] })); setRosterModal(true); }} disabled={shifts.length === 0}>
              <Users className="h-3.5 w-3.5 mr-1.5" /> {_t('Assign Roster')}
            </Button>
            <Button size="sm" onClick={openCreateShift}>
              <Plus className="h-3.5 w-3.5 mr-1.5" /> {_t('New Shift')}
            </Button>
          </div>
        )}
      </div>

      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        {shifts.length === 0 ? (
          <Card className="col-span-full">
            <CardContent className="p-6 text-center text-xs text-neutral-500">
              {_t('No custom shifts configured yet. Employees currently use your organization default shift from Attendance Settings.')}
            </CardContent>
          </Card>
        ) : (
          shifts.map(s => (
            <Card key={s.id} className="border-neutral-200/80 dark:border-neutral-800">
              <CardContent className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm text-neutral-900 dark:text-white">{s.name}</span>
                      {s.code && <Badge variant="outline" className="text-[10px] font-mono">{s.code}</Badge>}
                      {Number(s.is_night_shift) === 1 && <Badge className="bg-indigo-100 text-indigo-700 text-[10px] border-0">Night</Badge>}
                    </div>
                    <p className="text-xs font-mono text-neutral-600 dark:text-neutral-300 mt-1">
                      {String(s.start_time).slice(0, 5)} – {String(s.end_time).slice(0, 5)}
                    </p>
                  </div>
                  {isHRMSAdmin && (
                    <div className="flex items-center gap-1">
                      <button onClick={() => openEditShift(s)} className="p-1 text-neutral-400 hover:text-neutral-700"><Edit3 className="h-3.5 w-3.5" /></button>
                      <button onClick={() => handleDeleteShift(s.id)} className="p-1 text-neutral-400 hover:text-rose-600"><Trash2 className="h-3.5 w-3.5" /></button>
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap gap-2 text-[11px] text-neutral-500 pt-1 border-t border-neutral-100 dark:border-neutral-800">
                  <span>Grace: {s.grace_minutes}m</span>
                  <span>·</span>
                  <span>Half-Day &lt; {s.half_day_hours}h</span>
                  <span>·</span>
                  <span>Off: {s.weekly_offs || 'Sun'}</span>
                  <span className="ml-auto font-medium text-blue-600">{s.assigned_count || 0} staff</span>
                </div>
              </CardContent>
            </Card>
          ))
        )}
      </div>

      {/* Employee Roster Table */}
      <Card>
        <CardContent className="p-4 space-y-3">
          <h4 className="text-sm font-bold flex items-center gap-2">
            <CalendarCheck className="h-4 w-4 text-emerald-600" /> {_t('Assigned Employee Rosters')}
          </h4>
          {rosters.length === 0 ? (
            <p className="text-xs text-neutral-500 py-4 text-center">{_t('No employee-specific shift rosters assigned yet.')}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500">
                  <tr>
                    <th className="py-2 px-2">{_t('Employee')}</th>
                    <th className="py-2 px-2">{_t('Shift')}</th>
                    <th className="py-2 px-2">{_t('Window')}</th>
                    <th className="py-2 px-2">{_t('Effective')}</th>
                    <th className="py-2 px-2">{_t('Day Rule')}</th>
                    {isHRMSAdmin && <th className="py-2 px-2 text-right">{_t('Action')}</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                  {rosters.map(r => (
                    <tr key={r.id}>
                      <td className="py-2 px-2 font-medium">{r.employee_name} <span className="text-neutral-400">({r.emp_code})</span></td>
                      <td className="py-2 px-2">{r.shift_name}</td>
                      <td className="py-2 px-2 font-mono">{String(r.start_time).slice(0, 5)}–{String(r.end_time).slice(0, 5)}</td>
                      <td className="py-2 px-2">{r.effective_from} → {r.effective_to || 'Ongoing'}</td>
                      <td className="py-2 px-2">{r.day_of_week || 'All Days'}</td>
                      {isHRMSAdmin && (
                        <td className="py-2 px-2 text-right">
                          <button onClick={() => handleRemoveRoster(r.id)} className="text-neutral-400 hover:text-rose-600">
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Create/Edit Shift Modal */}
      <Dialog open={shiftModal} onOpenChange={setShiftModal}>
        <form onSubmit={handleSaveShift} className="space-y-3">
          <DialogHeader>
            <DialogTitle>{shiftForm.id ? _t('Edit Shift') : _t('Create Shift')}</DialogTitle>
            <DialogDescription>{_t('Configure shift window, late grace, and half-day thresholds.')}</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium">{_t('Shift Name *')}</label>
              <Input value={shiftForm.name} onChange={e => setShiftForm(f => ({ ...f, name: e.target.value }))} placeholder="e.g. Morning Shift" required />
            </div>
            <div>
              <label className="text-xs font-medium">{_t('Code')}</label>
              <Input value={shiftForm.code} onChange={e => setShiftForm(f => ({ ...f, code: e.target.value }))} placeholder="e.g. MORN" />
            </div>
            <div>
              <label className="text-xs font-medium">{_t('Start Time')}</label>
              <Input type="time" value={shiftForm.start_time} onChange={e => setShiftForm(f => ({ ...f, start_time: e.target.value }))} />
            </div>
            <div>
              <label className="text-xs font-medium">{_t('End Time')}</label>
              <Input type="time" value={shiftForm.end_time} onChange={e => setShiftForm(f => ({ ...f, end_time: e.target.value }))} />
            </div>
            <div>
              <label className="text-xs font-medium">{_t('Grace (mins)')}</label>
              <Input type="number" min="0" value={shiftForm.grace_minutes} onChange={e => setShiftForm(f => ({ ...f, grace_minutes: Number(e.target.value) || 0 }))} />
            </div>
            <div>
              <label className="text-xs font-medium">{_t('Half-Day Hours')}</label>
              <Input type="number" step="0.5" min="1" value={shiftForm.half_day_hours} onChange={e => setShiftForm(f => ({ ...f, half_day_hours: Number(e.target.value) || 4.5 }))} />
            </div>
            <div>
              <label className="text-xs font-medium">{_t('Full-Day Hours')}</label>
              <Input type="number" step="0.5" min="2" value={shiftForm.full_day_hours} onChange={e => setShiftForm(f => ({ ...f, full_day_hours: Number(e.target.value) || 8 }))} />
            </div>
            <div>
              <label className="text-xs font-medium">{_t('Weekly Offs')}</label>
              <Input value={shiftForm.weekly_offs} onChange={e => setShiftForm(f => ({ ...f, weekly_offs: e.target.value }))} placeholder="Sun or Sat,Sun" />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
            <input type="checkbox" checked={shiftForm.is_night_shift} onChange={e => setShiftForm(f => ({ ...f, is_night_shift: e.target.checked }))} />
            {_t('Overnight / Night Shift (crosses midnight)')}
          </label>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setShiftModal(false)}>{_t('Cancel')}</Button>
            <Button type="submit" disabled={saving}>{saving ? _t('Saving...') : _t('Save Shift')}</Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Assign Roster Modal */}
      <Dialog open={rosterModal} onOpenChange={setRosterModal}>
        <form onSubmit={handleAssignRoster} className="space-y-3">
          <DialogHeader>
            <DialogTitle>{_t('Assign Shift Roster')}</DialogTitle>
            <DialogDescription>{_t('Assign one or more staff members to a shift starting from a date.')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2.5">
            <div>
              <label className="text-xs font-medium">{_t('Select Shift *')}</label>
              <Select value={rosterForm.shift_id} onChange={e => setRosterForm(f => ({ ...f, shift_id: e.target.value }))} required>
                <option value="">{_t('-- Choose Shift --')}</option>
                {shifts.map(s => (
                  <option key={s.id} value={s.id}>{s.name} ({String(s.start_time).slice(0, 5)}–{String(s.end_time).slice(0, 5)})</option>
                ))}
              </Select>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-xs font-medium">{_t('From Date *')}</label>
                <Input type="date" value={rosterForm.effective_from} onChange={e => setRosterForm(f => ({ ...f, effective_from: e.target.value }))} required />
              </div>
              <div>
                <label className="text-xs font-medium">{_t('To Date')}</label>
                <Input type="date" value={rosterForm.effective_to} onChange={e => setRosterForm(f => ({ ...f, effective_to: e.target.value }))} />
              </div>
              <div>
                <label className="text-xs font-medium">{_t('Weekday Rule')}</label>
                <Select value={rosterForm.day_of_week} onChange={e => setRosterForm(f => ({ ...f, day_of_week: e.target.value }))}>
                  {DAYS.map(d => <option key={d || 'all'} value={d}>{d || 'All Days'}</option>)}
                </Select>
              </div>
            </div>
            <div>
              <label className="text-xs font-medium">{_t('Employees')} ({rosterForm.employee_ids.length} selected)</label>
              <div className="max-h-44 overflow-y-auto border border-neutral-200 dark:border-neutral-800 rounded-lg divide-y divide-neutral-100 dark:divide-neutral-800 mt-1">
                {employees.map(emp => (
                  <label key={emp.id} className="flex items-center gap-2 px-3 py-2 text-xs cursor-pointer hover:bg-neutral-50 dark:hover:bg-neutral-800/40">
                    <input type="checkbox" checked={rosterForm.employee_ids.includes(Number(emp.id))} onChange={() => toggleEmpSelection(emp.id)} />
                    <span className="font-medium">{emp.first_name} {emp.last_name}</span>
                    <span className="text-neutral-400 ml-auto">{emp.emp_code}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRosterModal(false)}>{_t('Cancel')}</Button>
            <Button type="submit" disabled={saving}>{saving ? _t('Assigning...') : _t('Assign Roster')}</Button>
          </DialogFooter>
        </form>
      </Dialog>
    </div>
  );
}
