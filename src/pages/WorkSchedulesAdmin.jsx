import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarClock, Edit2, Loader2, Plus, Printer, ShieldCheck, Star, Trash2 } from 'lucide-react';
import { db } from '@/api/apiClient';
import { getEffectiveCompany } from '@/lib/tenantContext';
import { computeOvertimeForClockOut, startOfWeek } from '@/lib/attendanceMath';
import {
  DAYS, emptySchedule, describeSchedule, validateSchedule,
  scheduleForEmployee, attendanceExceptions, summarizeExceptions,
  canManageSchedules, scheduledDaysWithoutPunches,
} from '@/lib/workSchedules';
import PageHeader from '@/components/ui/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';

const TABS = [
  { id: 'schedules', label: 'Schedules' },
  { id: 'assign', label: 'Assign Employees' },
  { id: 'report', label: 'Late & Lunch Report' },
];

const isActiveEmployee = (e) => e.is_active !== false && !e.termination_date;
const toDateInput = (d) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
const fmtTime = (iso) => (iso ? new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '—');
const fmtDay = (key) => (key ? new Date(`${key}T12:00:00`).toLocaleDateString([], { weekday: 'short', month: 'numeric', day: 'numeric' }) : '');
const FLAG_LABEL = { late: 'Late in', long_lunch: 'Long lunch', missed_lunch: 'No lunch punch', early_out: 'Left early' };
const FLAG_TONE = {
  late: 'bg-red-500/10 text-red-700 dark:text-red-300',
  long_lunch: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
  missed_lunch: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
  early_out: 'bg-sky-500/10 text-sky-700 dark:text-sky-300',
};

// Admin → Work Schedules: the company's schedules, which employee works
// which, and the late / lunch report built from time clock punches against
// them (src/lib/workSchedules.js).
export default function WorkSchedulesAdmin() {
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = TABS.some((t) => t.id === searchParams.get('tab')) ? searchParams.get('tab') : 'schedules';
  const [me, setMe] = useState(null);
  const [checking, setChecking] = useState(true);
  const [loading, setLoading] = useState(true);
  const [schedules, setSchedules] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [punches, setPunches] = useState(null);
  const [form, setForm] = useState(null); // { id?, ...schedule }
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(null);
  const [search, setSearch] = useState('');
  const [dept, setDept] = useState('');
  const [selected, setSelected] = useState(new Set());
  const [bulkSchedule, setBulkSchedule] = useState('');
  // The report opens pre-filtered from payroll links (?employee=&from=&to=).
  const [from, setFrom] = useState(searchParams.get('from') || toDateInput(startOfWeek(new Date())));
  const [to, setTo] = useState(searchParams.get('to') || toDateInput(new Date()));
  const [reportEmployee, setReportEmployee] = useState(searchParams.get('employee') || '');
  const [company, setCompany] = useState(null);
  // 'all' or an employee id while the printable report is up.
  const [printing, setPrinting] = useState(null);
  const [showAllDays, setShowAllDays] = useState(false);

  useEffect(() => {
    db.auth.me().then(setMe).catch(() => setMe(null)).finally(() => setChecking(false));
    getEffectiveCompany().then(setCompany).catch(() => setCompany(null));
  }, []);

  useEffect(() => {
    if (!printing) return undefined;
    const done = () => setPrinting(null);
    window.addEventListener('afterprint', done);
    const t = setTimeout(() => window.print(), 150);
    return () => { clearTimeout(t); window.removeEventListener('afterprint', done); };
  }, [printing]);

  const load = async () => {
    setLoading(true);
    try {
      const [s, e] = await Promise.all([
        db.entities.WorkSchedule.list('name', 500),
        db.entities.employees.list('full_name', 5000),
      ]);
      setSchedules(s);
      setEmployees(e.filter(isActiveEmployee));
    } catch {
      setSchedules([]);
      setEmployees([]);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, []);

  useEffect(() => {
    if (tab !== 'report' || punches) return;
    db.entities.attendance_punches.list('-punch_time', 20000).then(setPunches).catch(() => setPunches([]));
  }, [tab, punches]);

  const defaultSchedule = schedules.find((s) => s.is_default) || null;
  const scheduleById = useMemo(() => new Map(schedules.map((s) => [s.id, s])), [schedules]);
  const departments = useMemo(() => [...new Set(employees.map((e) => e.department).filter(Boolean))].sort(), [employees]);
  const countBySchedule = useMemo(() => {
    const m = new Map();
    employees.forEach((e) => {
      const s = scheduleForEmployee(e, schedules);
      if (s) m.set(s.id, (m.get(s.id) || 0) + 1);
    });
    return m;
  }, [employees, schedules]);

  // ---- Schedules ----
  const saveSchedule = async () => {
    const err = validateSchedule(form);
    if (err) { toast({ title: err, variant: 'destructive' }); return; }
    setSaving(true);
    try {
      const data = {
        name: form.name.trim(),
        work_days: DAYS.map((d) => d.key).filter((k) => form.work_days.includes(k)),
        start_time: form.start_time,
        end_time: form.end_time,
        lunch_start: form.lunch_start || '',
        lunch_minutes: Number(form.lunch_minutes) || 0,
        lunch_punch_required: !!form.lunch_punch_required,
        auto_deduct_lunch: !!form.auto_deduct_lunch,
        grace_minutes: Number(form.grace_minutes) || 0,
        // The first schedule a company makes is its default.
        is_default: !!form.is_default || schedules.length === 0 || (!!form.id && schedules.length === 1),
      };
      const saved = form.id ? await db.entities.WorkSchedule.update(form.id, data) : await db.entities.WorkSchedule.create(data);
      if (saved.is_default) {
        await Promise.all(schedules.filter((s) => s.is_default && s.id !== saved.id).map((s) => db.entities.WorkSchedule.update(s.id, { is_default: false })));
      }
      toast({ title: form.id ? 'Schedule saved' : 'Schedule added' });
      setForm(null);
      await load();
    } catch (e) {
      toast({ title: 'Could not save the schedule', description: e.message, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const makeDefault = async (s) => {
    await Promise.all(schedules.filter((x) => x.is_default && x.id !== s.id).map((x) => db.entities.WorkSchedule.update(x.id, { is_default: false })));
    await db.entities.WorkSchedule.update(s.id, { is_default: true });
    toast({ title: `${s.name} is now the company default` });
    await load();
  };

  const deleteSchedule = async () => {
    const s = deleting;
    try {
      const assigned = employees.filter((e) => e.work_schedule_id === s.id);
      await Promise.all(assigned.map((e) => db.entities.employees.update(e.id, { work_schedule_id: null })));
      await db.entities.WorkSchedule.delete(s.id);
      toast({ title: `${s.name} deleted`, description: assigned.length ? `${assigned.length} employee(s) moved to the company default.` : undefined });
      setDeleting(null);
      await load();
    } catch (e) {
      toast({ title: 'Could not delete', description: e.message, variant: 'destructive' });
    }
  };

  // ---- Assign ----
  const visibleEmployees = employees.filter((e) => {
    if (dept && e.department !== dept) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return `${e.full_name} ${e.employee_number} ${e.department || ''} ${e.job_title || ''}`.toLowerCase().includes(q);
  });

  const assign = async (ids, scheduleId) => {
    try {
      await Promise.all(ids.map((id) => db.entities.employees.update(id, { work_schedule_id: scheduleId || null })));
      setEmployees((prev) => prev.map((e) => (ids.includes(e.id) ? { ...e, work_schedule_id: scheduleId || null } : e)));
      if (ids.length > 1) toast({ title: `${ids.length} employees updated` });
    } catch (e) {
      toast({ title: 'Could not update', description: e.message, variant: 'destructive' });
    }
  };

  // ---- Report ----
  const reportRows = useMemo(() => {
    if (!punches) return [];
    return attendanceExceptions({
      punches: reportEmployee ? punches.filter((p) => p.employee_id === reportEmployee) : punches,
      employees,
      schedules,
      from: `${from}T00:00:00`,
      to: `${to}T00:00:00`,
    });
  }, [punches, employees, schedules, from, to, reportEmployee]);
  // Scheduled days with no punches at all, per employee.
  const noShows = useMemo(() => {
    const m = new Map();
    if (!punches) return m;
    employees.forEach((e) => {
      if (reportEmployee && e.id !== reportEmployee) return;
      const days = scheduledDaysWithoutPunches({ employee: e, schedules, punches, from: `${from}T00:00:00`, to: `${to}T00:00:00` });
      if (days.length) m.set(e.id, days);
    });
    return m;
  }, [punches, employees, schedules, from, to, reportEmployee]);
  const summary = useMemo(() => {
    const rows = summarizeExceptions(reportRows).map((r) => ({ ...r, noShows: noShows.get(r.employeeId)?.length || 0 }));
    const seen = new Set(rows.map((r) => r.employeeId));
    noShows.forEach((days, id) => {
      if (!seen.has(id)) rows.push({ employeeId: id, employee: employees.find((e) => e.id === id), days: 0, lateDays: 0, lateMinutes: 0, longLunches: 0, lunchOverMinutes: 0, missedLunch: 0, earlyOuts: 0, noShows: days.length });
    });
    return rows;
  }, [reportRows, noShows, employees]);
  // Paid minutes per employee per day for the printout — the same math
  // payroll uses (breaks out, an unpunched lunch out when the schedule says
  // so), bucketed on the clock-out's day like Hours at a Glance.
  const workedByEmployeeDay = useMemo(() => {
    const m = new Map();
    if (!punches) return m;
    const byEmp = new Map();
    punches.forEach((p) => { if (!byEmp.has(p.employee_id)) byEmp.set(p.employee_id, []); byEmp.get(p.employee_id).push(p); });
    byEmp.forEach((list, id) => list.filter((p) => p.punch_type === 'Clock_Out').forEach((p) => {
      const r = computeOvertimeForClockOut(id, p.punch_time, list);
      const k = `${id}|${toDateInput(p.punch_time)}`;
      m.set(k, (m.get(k) || 0) + r.total_regular_minutes + r.total_overtime_minutes);
    }));
    return m;
  }, [punches]);
  const detailRows = showAllDays ? reportRows : reportRows.filter((r) => r.flags.length);

  if (checking) return <div className="flex items-center justify-center h-96"><Loader2 className="w-8 h-8 text-primary animate-spin" /></div>;
  if (!canManageSchedules(me?.roles)) {
    return (
      <div className="flex flex-col items-center justify-center h-96 gap-3">
        <ShieldCheck className="w-12 h-12 text-muted-foreground" />
        <h2 className="text-lg font-semibold">Admin Access Required</h2>
        <p className="text-sm text-muted-foreground">Work schedules are managed by admin, shop manager and HR admin.</p>
      </div>
    );
  }

  return (
    <>
    <div className="p-6 max-w-7xl mx-auto space-y-4 print:hidden">
      <PageHeader title="Work Schedules" subtitle="Each employee's shift and lunch, and who clocked in late or took a long lunch" />

      <div className="flex flex-wrap gap-1 border-b border-border" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setSearchParams({ tab: t.id })}
            className={`px-3 py-2 text-sm font-medium border-b-2 -mb-px ${tab === t.id ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex justify-center py-12"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
      ) : tab === 'schedules' ? (
        <div className="space-y-3" data-ws-schedules>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">
              Employees without their own schedule use the company default. Shop timers left running are paused at the end of the worker's shift.
            </p>
            <Button size="sm" className="gap-1.5" onClick={() => setForm(emptySchedule())}><Plus className="w-4 h-4" />Add Schedule</Button>
          </div>
          {schedules.length === 0 ? (
            <div className="steel-card p-8 text-center space-y-2">
              <CalendarClock className="w-8 h-8 mx-auto text-muted-foreground" />
              <p className="font-medium">No schedules yet</p>
              <p className="text-sm text-muted-foreground">Add one (for example "Shop 6:00–4:30"). The first one becomes the company default. Until then nobody is flagged late and shop timers pause at 5 PM.</p>
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {schedules.map((s) => (
                <div key={s.id} className="steel-card p-4 space-y-2" data-ws-schedule={s.name}>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold flex items-center gap-2">
                        {s.name}
                        {s.is_default && <span className="text-[11px] px-2 py-0.5 rounded-full bg-primary/10 text-primary font-medium">Company default</span>}
                      </p>
                      <p className="text-sm text-muted-foreground">{describeSchedule(s)}</p>
                    </div>
                    <div className="flex gap-1">
                      <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Edit ${s.name}`} onClick={() => setForm({ ...emptySchedule(), ...s })}><Edit2 className="w-4 h-4" /></Button>
                      <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive" aria-label={`Delete ${s.name}`} onClick={() => setDeleting(s)}><Trash2 className="w-4 h-4" /></Button>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    <span>{Number(s.grace_minutes) || 0} min grace</span>
                    <span>{s.lunch_punch_required ? 'Must clock out for lunch' : 'Lunch punch optional'}</span>
                    {s.auto_deduct_lunch && <span>Unpunched lunch deducted from pay</span>}
                    <span>{countBySchedule.get(s.id) || 0} employee(s)</span>
                    {!s.is_default && (
                      <button type="button" className="inline-flex items-center gap-1 text-primary hover:underline" onClick={() => makeDefault(s)}><Star className="w-3 h-3" />Make default</button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : tab === 'assign' ? (
        <div className="space-y-3" data-ws-assign>
          <div className="steel-card p-3 flex flex-wrap items-center gap-2">
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, number, title" className="h-9 w-56" />
            <select value={dept} onChange={(e) => setDept(e.target.value)} className="h-9 rounded-md border border-input bg-background px-2 text-sm" aria-label="Department">
              <option value="">All departments</option>
              {departments.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
            <div className="flex-1" />
            <span className="text-sm text-muted-foreground">{selected.size} selected</span>
            <select value={bulkSchedule} onChange={(e) => setBulkSchedule(e.target.value)} className="h-9 rounded-md border border-input bg-background px-2 text-sm" aria-label="Schedule for selected">
              <option value="">Company default</option>
              {schedules.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <Button size="sm" disabled={selected.size === 0} onClick={async () => { await assign([...selected], bulkSchedule); setSelected(new Set()); }}>Assign selected</Button>
          </div>
          <div className="steel-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/50 text-xs text-muted-foreground uppercase tracking-wide">
                    <th className="py-2.5 px-3 w-10">
                      <Checkbox
                        aria-label="Select all"
                        checked={visibleEmployees.length > 0 && visibleEmployees.every((e) => selected.has(e.id))}
                        onCheckedChange={(c) => setSelected(c ? new Set(visibleEmployees.map((e) => e.id)) : new Set())}
                      />
                    </th>
                    <th className="text-left py-2.5 px-3">Employee</th>
                    <th className="text-left py-2.5 px-3">Department</th>
                    <th className="text-left py-2.5 px-3">Schedule</th>
                    <th className="text-left py-2.5 px-3">Hours</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleEmployees.length === 0 ? (
                    <tr><td colSpan={5} className="py-10 text-center text-muted-foreground">No employees match.</td></tr>
                  ) : visibleEmployees.map((e) => {
                    const effective = scheduleForEmployee(e, schedules);
                    return (
                      <tr key={e.id} className="border-b border-border/50" data-ws-employee={e.employee_number}>
                        <td className="py-2 px-3">
                          <Checkbox
                            aria-label={`Select ${e.full_name}`}
                            checked={selected.has(e.id)}
                            onCheckedChange={(c) => setSelected((prev) => { const n = new Set(prev); if (c) n.add(e.id); else n.delete(e.id); return n; })}
                          />
                        </td>
                        <td className="py-2 px-3"><span className="font-medium">{e.full_name}</span> <span className="text-xs text-muted-foreground">#{e.employee_number}</span></td>
                        <td className="py-2 px-3 text-muted-foreground">{e.department || '—'}</td>
                        <td className="py-2 px-3">
                          <select
                            value={e.work_schedule_id && scheduleById.has(e.work_schedule_id) ? e.work_schedule_id : ''}
                            onChange={(ev) => assign([e.id], ev.target.value)}
                            className="h-8 rounded-md border border-input bg-background px-2 text-sm"
                            aria-label={`Schedule for ${e.full_name}`}
                          >
                            <option value="">Company default{defaultSchedule ? ` (${defaultSchedule.name})` : ''}</option>
                            {schedules.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                          </select>
                        </td>
                        <td className="py-2 px-3 text-xs text-muted-foreground">{effective ? describeSchedule(effective) : 'No schedule'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-3" data-ws-report>
          <div className="steel-card p-3 flex flex-wrap items-end gap-3">
            <div>
              <Label className="text-xs">From</Label>
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 mt-1" aria-label="From" />
            </div>
            <div>
              <Label className="text-xs">To</Label>
              <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 mt-1" aria-label="To" />
            </div>
            <div>
              <Label className="text-xs">Employee</Label>
              <select value={reportEmployee} onChange={(e) => setReportEmployee(e.target.value)} className="h-9 mt-1 block rounded-md border border-input bg-background px-2 text-sm" aria-label="Employee">
                <option value="">Everyone</option>
                {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
              </select>
            </div>
            <label className="flex items-center gap-2 text-sm h-9">
              <Switch checked={showAllDays} onCheckedChange={setShowAllDays} />Show on-time days too
            </label>
            <div className="flex-1" />
            <Button size="sm" variant="outline" className="gap-1.5" disabled={!punches || summary.length === 0} onClick={() => setPrinting(reportEmployee || 'all')}>
              <Printer className="w-4 h-4" />{reportEmployee ? 'Print this employee' : 'Print every employee'}
            </Button>
          </div>
          {!punches ? (
            <div className="flex justify-center py-12"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
          ) : (
            <>
              {schedules.length === 0 && (
                <p className="text-sm text-amber-700 dark:text-amber-300">No schedules set up yet, so nothing can be flagged. Add one on the Schedules tab.</p>
              )}
              <div className="steel-card overflow-hidden">
                <div className="px-4 py-3 border-b border-border">
                  <h3 className="font-semibold">By employee</h3>
                  <p className="text-xs text-muted-foreground">Late means clocked in after the scheduled start plus the grace minutes.</p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm" data-ws-summary>
                    <thead>
                      <tr className="border-b border-border bg-muted/50 text-xs text-muted-foreground uppercase tracking-wide">
                        <th className="text-left py-2.5 px-3">Employee</th>
                        <th className="text-right py-2.5 px-3">Days worked</th>
                        <th className="text-right py-2.5 px-3">Late days</th>
                        <th className="text-right py-2.5 px-3">Minutes late</th>
                        <th className="text-right py-2.5 px-3">Long lunches</th>
                        <th className="text-right py-2.5 px-3">No lunch punch</th>
                        <th className="text-right py-2.5 px-3">Left early</th>
                        <th className="text-right py-2.5 px-3">No-show days</th>
                        <th className="py-2.5 px-3"><span className="sr-only">Print</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {summary.length === 0 ? (
                        <tr><td colSpan={9} className="py-10 text-center text-muted-foreground">No punches in this date range.</td></tr>
                      ) : summary.map((s) => (
                        <tr key={s.employeeId} className="border-b border-border/50">
                          <td className="py-2 px-3 font-medium">{s.employee?.full_name || 'Unknown employee'}</td>
                          <td className="py-2 px-3 text-right font-mono">{s.days}</td>
                          <td className={`py-2 px-3 text-right font-mono ${s.lateDays ? 'text-red-600 dark:text-red-400 font-semibold' : ''}`}>{s.lateDays}</td>
                          <td className="py-2 px-3 text-right font-mono">{s.lateMinutes}</td>
                          <td className="py-2 px-3 text-right font-mono">{s.longLunches}{s.lunchOverMinutes ? ` (+${s.lunchOverMinutes}m)` : ''}</td>
                          <td className="py-2 px-3 text-right font-mono">{s.missedLunch}</td>
                          <td className="py-2 px-3 text-right font-mono">{s.earlyOuts}</td>
                          <td className={`py-2 px-3 text-right font-mono ${s.noShows ? 'text-red-600 dark:text-red-400 font-semibold' : ''}`}>{s.noShows}</td>
                          <td className="py-2 px-3 text-right">
                            <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Print ${s.employee?.full_name || 'employee'}`} onClick={() => setPrinting(s.employeeId)}><Printer className="w-3.5 h-3.5" /></Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="steel-card overflow-hidden">
                <div className="px-4 py-3 border-b border-border">
                  <h3 className="font-semibold">{showAllDays ? 'Every day' : 'Days with a flag'}</h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm" data-ws-detail>
                    <thead>
                      <tr className="border-b border-border bg-muted/50 text-xs text-muted-foreground uppercase tracking-wide">
                        <th className="text-left py-2.5 px-3">Day</th>
                        <th className="text-left py-2.5 px-3">Employee</th>
                        <th className="text-left py-2.5 px-3">Scheduled</th>
                        <th className="text-left py-2.5 px-3">In</th>
                        <th className="text-left py-2.5 px-3">Lunch</th>
                        <th className="text-left py-2.5 px-3">Out</th>
                        <th className="text-left py-2.5 px-3">Flags</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detailRows.length === 0 ? (
                        <tr><td colSpan={7} className="py-10 text-center text-muted-foreground">{reportRows.length ? 'Nobody was late or off on lunch in this range.' : 'No punches in this date range.'}</td></tr>
                      ) : detailRows.map((r) => (
                        <tr key={`${r.employeeId}-${r.date}`} className="border-b border-border/50 align-top">
                          <td className="py-2 px-3 whitespace-nowrap">{fmtDay(r.date)}</td>
                          <td className="py-2 px-3">{r.employee?.full_name || 'Unknown employee'}</td>
                          <td className="py-2 px-3 text-xs text-muted-foreground whitespace-nowrap">
                            {r.scheduled ? `${fmtTime(r.scheduled.start)} – ${fmtTime(r.scheduled.end)}` : 'Not a scheduled day'}
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            {fmtTime(r.firstIn)}
                            {r.lateMinutes ? <span className="block text-xs text-red-600 dark:text-red-400">{r.lateMinutes} min late</span> : null}
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            {r.lunchOut ? `${fmtTime(r.lunchOut)} – ${fmtTime(r.lunchIn)}` : '—'}
                            {r.lunchTakenMinutes != null && <span className="block text-xs text-muted-foreground">{r.lunchTakenMinutes} min{r.scheduled ? ` of ${r.scheduled.lunchMinutes}` : ''}</span>}
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            {r.lastOut ? fmtTime(r.lastOut) : <span className="text-muted-foreground">Still in</span>}
                            {r.earlyOutMinutes ? <span className="block text-xs text-sky-700 dark:text-sky-300">{r.earlyOutMinutes} min early</span> : null}
                          </td>
                          <td className="py-2 px-3">
                            <div className="flex flex-wrap gap-1">
                              {r.flags.length === 0 ? <span className="text-xs text-muted-foreground">On time</span> : r.flags.map((f) => (
                                <span key={f} className={`text-[11px] px-2 py-0.5 rounded-full font-medium ${FLAG_TONE[f]}`}>{FLAG_LABEL[f]}</span>
                              ))}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>{form?.id ? 'Edit Schedule' : 'Add Schedule'}</DialogTitle></DialogHeader>
          {form && (
            <div className="space-y-4" data-ws-form>
              <div>
                <Label>Name</Label>
                <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Shop 6:00–4:30" className="mt-1" aria-label="Schedule name" />
              </div>
              <div>
                <Label>Work days</Label>
                <div className="flex flex-wrap gap-1.5 mt-1">
                  {DAYS.map((d) => {
                    const on = form.work_days.includes(d.key);
                    return (
                      <button
                        key={d.key}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setForm({ ...form, work_days: on ? form.work_days.filter((k) => k !== d.key) : [...form.work_days, d.key] })}
                        className={`h-8 w-12 rounded-md border text-sm font-medium ${on ? 'bg-primary text-primary-foreground border-primary' : 'border-input text-muted-foreground hover:bg-muted'}`}
                      >
                        {d.label}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>Start</Label>
                  <Input type="time" value={form.start_time} onChange={(e) => setForm({ ...form, start_time: e.target.value })} className="mt-1" aria-label="Start time" />
                </div>
                <div>
                  <Label>End</Label>
                  <Input type="time" value={form.end_time} onChange={(e) => setForm({ ...form, end_time: e.target.value })} className="mt-1" aria-label="End time" />
                </div>
                <div>
                  <Label>Lunch starts</Label>
                  <Input type="time" value={form.lunch_start || ''} onChange={(e) => setForm({ ...form, lunch_start: e.target.value })} className="mt-1" aria-label="Lunch start" />
                </div>
                <div>
                  <Label>Lunch length (min)</Label>
                  <Input type="number" min="0" value={form.lunch_minutes} onChange={(e) => setForm({ ...form, lunch_minutes: e.target.value })} className="mt-1" aria-label="Lunch minutes" />
                </div>
                <div>
                  <Label>Grace (min)</Label>
                  <Input type="number" min="0" value={form.grace_minutes} onChange={(e) => setForm({ ...form, grace_minutes: e.target.value })} className="mt-1" aria-label="Grace minutes" />
                </div>
              </div>
              <label className="flex items-center justify-between gap-3 text-sm">
                <span>Must clock out for lunch<span className="block text-xs text-muted-foreground">Working through lunch with no punch gets flagged.</span></span>
                <Switch checked={!!form.lunch_punch_required} onCheckedChange={(c) => setForm({ ...form, lunch_punch_required: c })} />
              </label>
              <label className="flex items-center justify-between gap-3 text-sm">
                <span>Take unpunched lunch out of paid hours<span className="block text-xs text-muted-foreground">If someone works through lunch without punching, payroll pays the shift minus the scheduled lunch.</span></span>
                <Switch checked={!!form.auto_deduct_lunch} onCheckedChange={(c) => setForm({ ...form, auto_deduct_lunch: c })} aria-label="Auto-deduct lunch" />
              </label>
              <label className="flex items-center justify-between gap-3 text-sm">
                <span>Company default<span className="block text-xs text-muted-foreground">Used by everyone without their own schedule.</span></span>
                <Switch checked={!!form.is_default} onCheckedChange={(c) => setForm({ ...form, is_default: c })} />
              </label>
              {form.end_time && form.start_time && form.end_time <= form.start_time && (
                <p className="text-xs text-muted-foreground">Ends the next day (overnight shift).</p>
              )}
              <p className="text-xs text-muted-foreground">{describeSchedule(form)}{form.lunch_start && !Number(form.lunch_minutes) ? ' — set a lunch length to track lunch' : ''}</p>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)}>Cancel</Button>
            <Button onClick={saveSchedule} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Delete {deleting?.name}?</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">
            {(() => {
              const n = employees.filter((e) => e.work_schedule_id === deleting?.id).length;
              return n ? `${n} employee(s) on this schedule will move to the company default.` : 'No employees are assigned to it.';
            })()}
            {deleting?.is_default ? ' This is the company default, so pick a new default afterward.' : ''}
            {' '}Days already worked keep the schedule they were judged against.
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)}>Cancel</Button>
            <Button variant="destructive" onClick={deleteSchedule}>Delete</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>

    {printing && punches && (
      <div className="hidden print:block text-black bg-white" data-ws-print>
        {(printing === 'all' ? summary : summary.filter((x) => x.employeeId === printing)).map((sumRow, idx, all) => {
          const emp = sumRow.employee || employees.find((e) => e.id === sumRow.employeeId);
          const days = reportRows.filter((r) => r.employeeId === sumRow.employeeId);
          const missing = noShows.get(sumRow.employeeId) || [];
          const lines = [
            ...days.map((r) => ({ key: r.date, row: r })),
            ...missing.map((d) => ({ key: d, missing: true })),
          ].sort((a, b) => (a.key < b.key ? -1 : 1));
          const workedTotal = days.reduce((t, r) => t + (workedByEmployeeDay.get(`${sumRow.employeeId}|${r.date}`) || 0), 0);
          const sched = scheduleForEmployee(emp, schedules);
          return (
            <section key={sumRow.employeeId} className={`p-8 text-[11px] ${idx < all.length - 1 ? 'break-after-page' : ''}`} data-ws-print-employee={sumRow.employeeId}>
              <div className="flex items-start justify-between border-b border-black pb-2 mb-3">
                <div className="flex items-center gap-3">
                  {company?.logo_url && <img src={company.logo_url} alt="" className="h-10 w-auto object-contain" />}
                  <div>
                    <p className="text-base font-bold">{company?.name || ''}</p>
                    <p className="text-xs">Attendance Report</p>
                  </div>
                </div>
                <div className="text-right text-xs">
                  <p>{fmtDay(from)} – {fmtDay(to)}</p>
                  <p>Printed {new Date().toLocaleDateString()}</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 mb-3">
                <div>
                  <p className="text-sm font-bold">{emp?.full_name || 'Unknown employee'}{emp?.employee_number ? ` #${emp.employee_number}` : ''}</p>
                  <p>{[emp?.department, emp?.job_title].filter(Boolean).join(' • ')}</p>
                </div>
                <div className="text-right">
                  <p>Schedule: {sched ? `${sched.name} — ${describeSchedule(sched)}` : 'None'}</p>
                  <p>Grace: {Number(sched?.grace_minutes) || 0} min</p>
                </div>
              </div>
              <table className="w-full border-collapse mb-3">
                <tbody>
                  <tr>
                    {[
                      ['Days worked', sumRow.days],
                      ['Paid hours', (workedTotal / 60).toFixed(2)],
                      ['Late days', `${sumRow.lateDays} (${sumRow.lateMinutes} min)`],
                      ['Long lunches', `${sumRow.longLunches}${sumRow.lunchOverMinutes ? ` (+${sumRow.lunchOverMinutes} min)` : ''}`],
                      ['No lunch punch', sumRow.missedLunch],
                      ['Left early', sumRow.earlyOuts],
                      ['No-show days', sumRow.noShows || 0],
                    ].map(([label, value]) => (
                      <td key={label} className="border border-black px-2 py-1 align-top">
                        <p className="text-[9px] uppercase">{label}</p>
                        <p className="text-sm font-bold">{value}</p>
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
              <table className="w-full border-collapse">
                <thead>
                  <tr className="text-left">
                    {['Day', 'Scheduled', 'In', 'Lunch', 'Out', 'Paid hrs', 'Notes'].map((h) => <th key={h} className="border border-black px-2 py-1 bg-gray-100">{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {lines.length === 0 ? (
                    <tr><td colSpan={7} className="border border-black px-2 py-2 text-center">No punches in this date range.</td></tr>
                  ) : lines.map((l) => (l.missing ? (
                    <tr key={l.key}>
                      <td className="border border-black px-2 py-1 whitespace-nowrap">{fmtDay(l.key)}</td>
                      <td className="border border-black px-2 py-1" colSpan={5}>Scheduled — no punches</td>
                      <td className="border border-black px-2 py-1 font-bold">No-show</td>
                    </tr>
                  ) : (
                    <tr key={l.key}>
                      <td className="border border-black px-2 py-1 whitespace-nowrap">{fmtDay(l.row.date)}</td>
                      <td className="border border-black px-2 py-1 whitespace-nowrap">{l.row.scheduled ? `${fmtTime(l.row.scheduled.start)} – ${fmtTime(l.row.scheduled.end)}` : 'Not scheduled'}</td>
                      <td className="border border-black px-2 py-1 whitespace-nowrap">{fmtTime(l.row.firstIn)}{l.row.lateMinutes ? ` (${l.row.lateMinutes} late)` : ''}</td>
                      <td className="border border-black px-2 py-1 whitespace-nowrap">{l.row.lunchOut ? `${fmtTime(l.row.lunchOut)} – ${fmtTime(l.row.lunchIn)} (${l.row.lunchTakenMinutes} min)` : '—'}</td>
                      <td className="border border-black px-2 py-1 whitespace-nowrap">{l.row.lastOut ? fmtTime(l.row.lastOut) : '—'}{l.row.earlyOutMinutes ? ` (${l.row.earlyOutMinutes} early)` : ''}</td>
                      <td className="border border-black px-2 py-1 text-right">{((workedByEmployeeDay.get(`${sumRow.employeeId}|${l.row.date}`) || 0) / 60).toFixed(2)}</td>
                      <td className="border border-black px-2 py-1">{l.row.flags.map((f) => FLAG_LABEL[f]).join(', ')}</td>
                    </tr>
                  )))}
                </tbody>
              </table>
              <div className="grid grid-cols-2 gap-8 mt-10">
                <p className="border-t border-black pt-1">Employee signature / date</p>
                <p className="border-t border-black pt-1">Supervisor signature / date</p>
              </div>
            </section>
          );
        })}
      </div>
    )}
    </>
  );
}
