import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarClock, ChevronLeft, ChevronRight, Copy, Edit2, History, Loader2, Lock, Plus, Printer, RotateCcw, ShieldCheck, Star, Trash2, X } from 'lucide-react';
import { db } from '@/api/apiClient';
import { getEffectiveCompany } from '@/lib/tenantContext';
import { computeOvertimeForClockOut, startOfWeek } from '@/lib/attendanceMath';
import {
  DAYS, OFF, MAX_SHIFTS, SHIFT_KEYS, emptySchedule, emptyShift, normalizeSchedule, activeSchedule,
  describeShift, describeDays, validateSchedule, formatHM, shiftsOn, shiftCodeFor, findWeek, buildWeek,
  weekStartKey, weekDate, addDaysKey, isDayLocked, dayKey, setWeekCell, setWeekDayShifts,
  refillWeekFromSchedule, attendanceExceptions, summarizeExceptions, canManageSchedules,
  scheduledDaysWithoutPunches, daySchedule,
} from '@/lib/workSchedules';
import { ensureWeek } from '@/lib/workScheduleActions';
import PageHeader from '@/components/ui/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';

const TABS = [
  { id: 'week', label: 'Weekly Schedule' },
  { id: 'schedules', label: 'Schedules' },
  { id: 'report', label: 'Late & Lunch Report' },
];

const isActiveEmployee = (e) => e.is_active !== false && !e.termination_date;
const toDateInput = (d) => dayKey(d);
const noon = (key) => new Date(`${key}T12:00:00`);
const fmtTime = (iso) => (iso ? new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '—');
const fmtDay = (key) => (key ? noon(key).toLocaleDateString([], { weekday: 'short', month: 'numeric', day: 'numeric' }) : '');
const fmtShort = (key) => (key ? noon(key).toLocaleDateString([], { month: 'numeric', day: 'numeric' }) : '');
const fmtStamp = (iso) => (iso ? new Date(iso).toLocaleString([], { month: 'numeric', day: 'numeric', year: '2-digit', hour: 'numeric', minute: '2-digit' }) : '');
const FLAG_LABEL = { late: 'Late in', long_lunch: 'Long lunch', missed_lunch: 'No lunch punch', early_out: 'Left early' };
const FLAG_TONE = {
  late: 'bg-red-500/10 text-red-700 dark:text-red-300',
  long_lunch: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
  missed_lunch: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
  early_out: 'bg-sky-500/10 text-sky-700 dark:text-sky-300',
};
const SHIFT_TONE = {
  1: 'bg-sky-500/10 text-sky-800 dark:text-sky-200 border-sky-500/30',
  2: 'bg-amber-500/10 text-amber-800 dark:text-amber-200 border-amber-500/30',
  3: 'bg-violet-500/10 text-violet-800 dark:text-violet-200 border-violet-500/30',
  [OFF]: 'bg-background text-muted-foreground border-input',
};
const changeText = (c) => [c.note, c.from || c.to ? `${c.from} → ${c.to}` : ''].filter(Boolean).join(': ');
const shortTimes = (sh) => `${formatHM(sh.start_time).replace(':00', '').replace(' ', '')}–${formatHM(sh.end_time).replace(':00', '').replace(' ', '')}`;

// Edits a list of up to 3 shifts (name, hours, lunch, grace, lunch rules).
function ShiftsEditor({ shifts, onChange }) {
  const set = (i, patch) => onChange(shifts.map((sh, j) => (j === i ? { ...sh, ...patch } : sh)));
  const nextKey = SHIFT_KEYS.find((k) => !shifts.some((sh) => sh.key === k));
  return (
    <div className="space-y-3" data-ws-shifts-editor>
      {shifts.map((sh, i) => (
        <div key={sh.key} className={`rounded-lg border p-3 space-y-2 ${SHIFT_TONE[sh.key]}`} data-ws-shift-edit={sh.key}>
          <div className="flex items-center gap-2">
            <Input value={sh.name} onChange={(e) => set(i, { name: e.target.value })} className="h-8 bg-background text-foreground" aria-label={`Shift ${sh.key} name`} />
            {shifts.length > 1 && (
              <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" aria-label={`Remove ${sh.name}`} onClick={() => onChange(shifts.filter((_, j) => j !== i))}><X className="w-4 h-4" /></Button>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-foreground">
            <div><Label className="text-xs">Start</Label><Input type="time" value={sh.start_time} onChange={(e) => set(i, { start_time: e.target.value })} className="h-8 mt-0.5 bg-background" aria-label={`${sh.name} start`} /></div>
            <div><Label className="text-xs">End</Label><Input type="time" value={sh.end_time} onChange={(e) => set(i, { end_time: e.target.value })} className="h-8 mt-0.5 bg-background" aria-label={`${sh.name} end`} /></div>
            <div><Label className="text-xs">Lunch starts</Label><Input type="time" value={sh.lunch_start || ''} onChange={(e) => set(i, { lunch_start: e.target.value })} className="h-8 mt-0.5 bg-background" aria-label={`${sh.name} lunch start`} /></div>
            <div><Label className="text-xs">Lunch (min)</Label><Input type="number" min="0" value={sh.lunch_minutes} onChange={(e) => set(i, { lunch_minutes: e.target.value })} className="h-8 mt-0.5 bg-background" aria-label={`${sh.name} lunch minutes`} /></div>
            <div><Label className="text-xs">Grace (min)</Label><Input type="number" min="0" value={sh.grace_minutes} onChange={(e) => set(i, { grace_minutes: e.target.value })} className="h-8 mt-0.5 bg-background" aria-label={`${sh.name} grace minutes`} /></div>
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-foreground">
            <label className="flex items-center gap-2"><Switch checked={!!sh.lunch_punch_required} onCheckedChange={(c) => set(i, { lunch_punch_required: c })} />Must clock out for lunch</label>
            <label className="flex items-center gap-2"><Switch checked={!!sh.auto_deduct_lunch} onCheckedChange={(c) => set(i, { auto_deduct_lunch: c })} aria-label={`${sh.name} auto-deduct lunch`} />Take unpunched lunch out of pay</label>
            {sh.end_time && sh.start_time && sh.end_time <= sh.start_time && <span className="text-muted-foreground">Ends the next day</span>}
          </div>
        </div>
      ))}
      {nextKey && (
        <Button size="sm" variant="outline" className="gap-1.5" onClick={() => onChange([...shifts, emptyShift(nextKey)])}><Plus className="w-4 h-4" />Add {emptyShift(nextKey).name}</Button>
      )}
      <p className="text-xs text-muted-foreground">Up to {MAX_SHIFTS} shifts a day. Grace is how many minutes after the start still counts as on time.</p>
    </div>
  );
}

// Employees × days, each cell the shift they work that day (or Off).
function ShiftGrid({ employees, source, dates, locked, onCell, defaultRow }) {
  const counts = DAYS.map((d) => {
    const c = {};
    employees.forEach((e) => { const code = shiftCodeFor(source, e.id, d.key); c[code] = (c[code] || 0) + 1; });
    return c;
  });
  const cellSelect = (value, dk, onChange, label, disabled) => (
    <select
      value={value}
      disabled={disabled}
      onChange={(ev) => onChange(ev.target.value)}
      className={`h-8 w-full min-w-[5.5rem] rounded-md border px-1 text-xs font-medium ${SHIFT_TONE[value] || SHIFT_TONE[OFF]} ${disabled ? 'opacity-70 cursor-not-allowed' : ''}`}
      aria-label={label}
    >
      {shiftsOn(source, dk).map((sh) => <option key={sh.key} value={sh.key}>{sh.name}</option>)}
      <option value={OFF}>Off</option>
    </select>
  );
  return (
    <div className="steel-card overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm" data-ws-grid>
          <thead>
            <tr className="border-b border-border bg-muted/50 text-xs text-muted-foreground">
              <th className="text-left py-2 px-3 min-w-[11rem]">Employee</th>
              {DAYS.map((d) => (
                <th key={d.key} className="text-left py-2 px-1.5 align-top" data-ws-day={d.key}>
                  <div className="flex items-center gap-1 font-semibold uppercase tracking-wide">
                    {d.label}{dates ? <span className="font-normal normal-case">{fmtShort(dates[d.key])}</span> : null}
                    {locked?.(d.key) && <Lock className="w-3 h-3" aria-label="Locked" />}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {defaultRow && (
              <tr className="border-b border-border bg-muted/20" data-ws-default-row>
                <td className="py-2 px-3"><span className="font-medium">Everyone (default)</span><span className="block text-xs text-muted-foreground">Unless set below</span></td>
                {DAYS.map((d) => (
                  <td key={d.key} className="py-1.5 px-1.5">{cellSelect(shiftCodeFor(source, null, d.key), d.key, (v) => defaultRow(d.key, v), `Default ${d.label}`, false)}</td>
                ))}
              </tr>
            )}
            {employees.length === 0 ? (
              <tr><td colSpan={8} className="py-10 text-center text-muted-foreground">No employees match.</td></tr>
            ) : employees.map((e) => (
              <tr key={e.id} className="border-b border-border/50" data-ws-employee={e.employee_number}>
                <td className="py-1.5 px-3"><span className="font-medium">{e.full_name}</span> <span className="text-xs text-muted-foreground">#{e.employee_number}</span></td>
                {DAYS.map((d) => (
                  <td key={d.key} className="py-1.5 px-1.5">{cellSelect(shiftCodeFor(source, e.id, d.key), d.key, (v) => onCell(e, d.key, v), `${e.full_name} ${d.label}`, !!locked?.(d.key))}</td>
                ))}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="bg-muted/30 text-[11px] text-muted-foreground">
              <td className="py-2 px-3 font-medium">Working</td>
              {DAYS.map((d, i) => (
                <td key={d.key} className="py-2 px-1.5 align-top">
                  {shiftsOn(source, d.key).map((sh) => <div key={sh.key}>{sh.name.replace(' Shift', '')}: {counts[i][sh.key] || 0}</div>)}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

// Admin → Work Schedules: the company's schedules (one active), each week's
// schedule made from it (only days still to come can change; every change
// is logged), and the late / lunch report judged against each week
// (src/lib/workSchedules.js).
export default function WorkSchedulesAdmin() {
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab') === 'assign' ? 'schedules' : searchParams.get('tab');
  const tab = TABS.some((t) => t.id === rawTab) ? rawTab : 'week';
  const [me, setMe] = useState(null);
  const [checking, setChecking] = useState(true);
  const [loading, setLoading] = useState(true);
  const [schedules, setSchedules] = useState([]);
  const [weeks, setWeeks] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [punches, setPunches] = useState(null);
  const [form, setForm] = useState(null); // schedule being edited
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(null);
  const [search, setSearch] = useState('');
  const [dept, setDept] = useState('');
  const [planId, setPlanId] = useState('');
  const [weekStart, setWeekStart] = useState(searchParams.get('week') || weekStartKey(new Date()));
  const [dayEdit, setDayEdit] = useState(null); // { dk, shifts, alsoLater }
  const [confirmRefill, setConfirmRefill] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  // The report opens pre-filtered from payroll links (?employee=&from=&to=).
  const [from, setFrom] = useState(searchParams.get('from') || toDateInput(startOfWeek(new Date())));
  const [to, setTo] = useState(searchParams.get('to') || toDateInput(new Date()));
  const [reportEmployee, setReportEmployee] = useState(searchParams.get('employee') || '');
  const [company, setCompany] = useState(null);
  // 'week', 'all' or an employee id while a printout is up.
  const [printing, setPrinting] = useState(null);
  const [showAllDays, setShowAllDays] = useState(false);

  useEffect(() => {
    db.auth.me().then(setMe).catch(() => setMe(null)).finally(() => setChecking(false));
    getEffectiveCompany().then(setCompany).catch(() => setCompany(null));
  }, []);
  const by = me?.full_name || me?.email || '';
  // Schedule edits run one at a time, each on the latest saved record, so
  // quick clicks never overwrite each other.
  const writeQueue = useRef(Promise.resolve());
  const enqueue = (fn) => {
    const run = writeQueue.current.then(fn, fn);
    writeQueue.current = run.catch(() => {});
    return run;
  };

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
      const [s, w, e] = await Promise.all([
        db.entities.WorkSchedule.list('name', 500),
        db.entities.WeekSchedule.list('-week_start', 2000).catch(() => []),
        db.entities.employees.list('full_name', 5000),
      ]);
      setSchedules(s);
      setEmployees(e.filter(isActiveEmployee));
      // This week's schedule is made from the active one the first time
      // anyone needs it.
      const ensured = await ensureWeek(new Date(), { schedules: s, weeks: w }).catch(() => ({ weeks: w }));
      setWeeks(ensured.weeks);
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

  const plans = useMemo(() => schedules.map(normalizeSchedule), [schedules]);
  const active = activeSchedule(schedules);
  const plan = plans.find((p) => p.id === planId) || active || plans[0] || null;
  const departments = useMemo(() => [...new Set(employees.map((e) => e.department).filter(Boolean))].sort(), [employees]);
  const visibleEmployees = employees.filter((e) => {
    if (dept && e.department !== dept) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return `${e.full_name} ${e.employee_number} ${e.department || ''} ${e.job_title || ''}`.toLowerCase().includes(q);
  });
  const scheduleCtx = useMemo(() => ({ schedules, weeks }), [schedules, weeks]);

  // ---- Schedules ----
  const saveSchedule = async () => {
    const err = validateSchedule(form);
    if (err) { toast({ title: err, variant: 'destructive' }); return; }
    setSaving(true);
    try {
      const isActive = !!form.is_active || schedules.length === 0 || (!!form.id && schedules.length === 1);
      const data = {
        name: form.name.trim(),
        is_active: isActive,
        is_default: isActive,
        shifts: form.shifts.map((sh) => ({ ...sh, name: sh.name.trim(), lunch_minutes: Number(sh.lunch_minutes) || 0, grace_minutes: Number(sh.grace_minutes) || 0 })),
        default_days: form.default_days,
        assignments: form.assignments || {},
      };
      // A shift removed from the schedule takes its people with it.
      const keys = new Set(data.shifts.map((sh) => sh.key));
      DAYS.forEach((d) => { if (data.default_days[d.key] !== OFF && !keys.has(data.default_days[d.key])) data.default_days[d.key] = OFF; });
      Object.values(data.assignments).forEach((row) => DAYS.forEach((d) => { if (row[d.key] && row[d.key] !== OFF && !keys.has(row[d.key])) row[d.key] = OFF; }));
      const saved = form.id ? await db.entities.WorkSchedule.update(form.id, data) : await db.entities.WorkSchedule.create(data);
      if (saved.is_active) {
        await Promise.all(schedules.filter((s) => (s.is_active || s.is_default) && s.id !== saved.id).map((s) => db.entities.WorkSchedule.update(s.id, { is_active: false, is_default: false })));
      }
      toast({ title: form.id ? 'Schedule saved' : 'Schedule added', description: 'Weeks already made keep their copy — use "Reload from active schedule" on a week to pick up changes.' });
      setForm(null);
      setPlanId(saved.id);
      await load();
    } catch (e) {
      toast({ title: 'Could not save the schedule', description: e.message, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const makeActive = async (s) => {
    await Promise.all(schedules.filter((x) => (x.is_active || x.is_default) && x.id !== s.id).map((x) => db.entities.WorkSchedule.update(x.id, { is_active: false, is_default: false })));
    await db.entities.WorkSchedule.update(s.id, { is_active: true, is_default: true });
    toast({ title: `${s.name} is now the active schedule`, description: 'New weeks are made from it. Weeks already made keep their copy — reload a week to switch it.' });
    await load();
  };

  const duplicate = (s) => setForm({ ...emptySchedule(), ...JSON.parse(JSON.stringify(s)), id: undefined, name: `${s.name} (copy)`, is_active: false });

  const deleteSchedule = async () => {
    const s = deleting;
    try {
      await db.entities.WorkSchedule.delete(s.id);
      toast({ title: `${s.name} deleted` });
      setDeleting(null);
      if (planId === s.id) setPlanId('');
      await load();
    } catch (e) {
      toast({ title: 'Could not delete', description: e.message, variant: 'destructive' });
    }
  };

  // makePatch(latest normalized schedule) → fields to save.
  const savePlanPatch = (makePatch) => {
    if (!plan) return;
    const id = plan.id;
    enqueue(async () => {
      try {
        const latest = normalizeSchedule(await db.entities.WorkSchedule.get(id));
        const saved = await db.entities.WorkSchedule.update(id, makePatch(latest));
        setSchedules((prev) => prev.map((s) => (s.id === saved.id ? saved : s)));
      } catch (e) {
        toast({ title: 'Could not update', description: e.message, variant: 'destructive' });
      }
    });
  };

  // ---- Week ----
  const week = findWeek(weeks, noon(weekStart));
  const thisWeek = weekStartKey(new Date());
  const weekDates = Object.fromEntries(DAYS.map((d) => [d.key, weekDate(weekStart, d.key)]));
  const lockedDay = (dk) => isDayLocked(weekStart, dk);
  const openDays = DAYS.filter((d) => !lockedDay(d.key));
  const goWeek = (key) => { setWeekStart(key); setSearchParams({ tab: 'week', week: key }); };

  // makePatch(latest saved week) → fields to save, or null for no change.
  // Throws (a locked day) are shown, nothing is saved.
  const saveWeekPatch = (makePatch) => {
    if (!week) return Promise.resolve(false);
    const id = week.id;
    return enqueue(async () => {
      try {
        const latest = await db.entities.WeekSchedule.get(id);
        const patch = makePatch(latest);
        if (!patch) return true;
        const saved = await db.entities.WeekSchedule.update(id, patch);
        setWeeks((prev) => prev.map((w) => (w.id === saved.id ? saved : w)));
        return true;
      } catch (e) {
        toast({ title: 'Not changed', description: e.message, variant: 'destructive' });
        return false;
      }
    });
  };

  const createWeek = async () => {
    if (!active) { toast({ title: 'Set up a schedule first', description: 'Add one on the Schedules tab.', variant: 'destructive' }); return; }
    try {
      const created = await db.entities.WeekSchedule.create({ ...buildWeek(active, weekStart), created_by_name: by });
      setWeeks((prev) => [...prev, created]);
      toast({ title: `Week of ${fmtShort(weekStart)} made from ${active.name}` });
    } catch (e) {
      toast({ title: 'Could not make the week', description: e.message, variant: 'destructive' });
    }
  };

  const changeCell = (e, dk, code) => {
    saveWeekPatch((latest) => setWeekCell(latest, { employeeId: e.id, employeeName: e.full_name, dk, code, by }));
  };

  const saveDayShifts = async () => {
    const { dk: first, shifts, alsoLater } = dayEdit;
    const ok = await saveWeekPatch((latest) => {
      let w = latest;
      const targets = [first, ...(alsoLater ? DAYS.slice(DAYS.findIndex((d) => d.key === first) + 1).map((d) => d.key).filter((k) => !isDayLocked(latest.week_start, k)) : [])];
      targets.forEach((dk) => { w = { ...w, ...setWeekDayShifts(w, { dk, shifts, by }) }; });
      return { days: w.days, assignments: w.assignments, default_days: w.default_days, change_log: w.change_log };
    });
    if (ok) setDayEdit(null);
  };

  const refill = async () => {
    await saveWeekPatch((latest) => refillWeekFromSchedule(latest, active, { by }));
    setConfirmRefill(false);
  };

  // ---- Report ----
  const reportRows = useMemo(() => {
    if (!punches) return [];
    return attendanceExceptions({
      punches: reportEmployee ? punches.filter((p) => p.employee_id === reportEmployee) : punches,
      employees,
      ...scheduleCtx,
      from: `${from}T00:00:00`,
      to: `${to}T00:00:00`,
    });
  }, [punches, employees, scheduleCtx, from, to, reportEmployee]);
  // Scheduled shifts with no punches at all, per employee.
  const noShows = useMemo(() => {
    const m = new Map();
    if (!punches) return m;
    employees.forEach((e) => {
      if (reportEmployee && e.id !== reportEmployee) return;
      const days = scheduledDaysWithoutPunches({ employee: e, ...scheduleCtx, punches, from: `${from}T00:00:00`, to: `${to}T00:00:00` });
      if (days.length) m.set(e.id, days);
    });
    return m;
  }, [punches, employees, scheduleCtx, from, to, reportEmployee]);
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
  // The week schedules covering the report range (for the HR printout).
  const reportWeeks = useMemo(() => {
    const out = [];
    for (let k = weekStartKey(noon(from)); k <= to && out.length < 60; k = addDaysKey(k, 7)) out.push({ key: k, week: findWeek(weeks, noon(k)) });
    return out;
  }, [weeks, from, to]);
  const detailRows = showAllDays ? reportRows : reportRows.filter((r) => r.flags.length);
  const scheduledText = (r) => (r.scheduled ? `${r.shiftName ? `${r.shiftName} ` : ''}${fmtTime(r.scheduled.start)} – ${fmtTime(r.scheduled.end)}` : 'Not scheduled');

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

  const filters = (
    <div className="flex flex-wrap items-center gap-2">
      <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, number, title" className="h-9 w-56" />
      <select value={dept} onChange={(e) => setDept(e.target.value)} className="h-9 rounded-md border border-input bg-background px-2 text-sm" aria-label="Department">
        <option value="">All departments</option>
        {departments.map((d) => <option key={d} value={d}>{d}</option>)}
      </select>
    </div>
  );

  return (
    <>
    <div className="p-6 max-w-7xl mx-auto space-y-4 print:hidden">
      <PageHeader title="Work Schedules" subtitle="Each week's shifts, who works them, and who clocked in late or took a long lunch" />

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
      ) : tab === 'week' ? (
        <div className="space-y-3" data-ws-week>
          <div className="steel-card p-3 flex flex-wrap items-center gap-2">
            <Button size="icon" variant="outline" className="h-9 w-9" aria-label="Previous week" onClick={() => goWeek(addDaysKey(weekStart, -7))}><ChevronLeft className="w-4 h-4" /></Button>
            <div className="px-2">
              <p className="font-semibold" data-ws-week-title>Week of {noon(weekStart).toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' })}</p>
              <p className="text-xs text-muted-foreground">
                {weekStart === thisWeek ? 'This week' : weekStart < thisWeek ? 'Past week' : 'Upcoming week'}
                {week ? ` • from "${week.schedule_name || 'schedule'}"${week.created_date ? `, made ${fmtStamp(week.created_date)}${week.created_by_name ? ` by ${week.created_by_name}` : ''}` : ''}` : ''}
              </p>
            </div>
            <Button size="icon" variant="outline" className="h-9 w-9" aria-label="Next week" onClick={() => goWeek(addDaysKey(weekStart, 7))}><ChevronRight className="w-4 h-4" /></Button>
            {weekStart !== thisWeek && <Button size="sm" variant="ghost" onClick={() => goWeek(thisWeek)}>This week</Button>}
            <div className="flex-1" />
            {week && openDays.length > 0 && active && (
              <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setConfirmRefill(true)}><RotateCcw className="w-4 h-4" />Reload from active schedule</Button>
            )}
            {week && <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setShowHistory((v) => !v)}><History className="w-4 h-4" />Changes ({(week.change_log || []).length})</Button>}
            {week && <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setPrinting('week')}><Printer className="w-4 h-4" />Print week</Button>}
          </div>

          {!week ? (
            <div className="steel-card p-8 text-center space-y-2" data-ws-no-week>
              <CalendarClock className="w-8 h-8 mx-auto text-muted-foreground" />
              {weekStart < thisWeek ? (
                <>
                  <p className="font-medium">No schedule was saved for this week</p>
                  <p className="text-sm text-muted-foreground">It was before weekly schedules. The report judges these days by each clock-in's saved shift, or the active schedule.</p>
                </>
              ) : !active ? (
                <>
                  <p className="font-medium">No schedules yet</p>
                  <p className="text-sm text-muted-foreground">Add one on the Schedules tab (for example "Normal" with a 1st Shift 6:00–4:30). Until then nobody is flagged late and shop timers pause at 5 PM.</p>
                  <Button size="sm" onClick={() => setSearchParams({ tab: 'schedules' })}>Go to Schedules</Button>
                </>
              ) : (
                <>
                  <p className="font-medium">This week's schedule isn't made yet</p>
                  <p className="text-sm text-muted-foreground">Make it from the active schedule, "{active.name}", then change anyone's days.</p>
                  <Button size="sm" className="gap-1.5" onClick={createWeek}><Plus className="w-4 h-4" />Make week from {active.name}</Button>
                </>
              )}
            </div>
          ) : (
            <>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7" data-ws-day-shifts>
                {DAYS.map((d) => {
                  const lockedNow = lockedDay(d.key);
                  return (
                    <div key={d.key} className={`rounded-lg border border-border p-2 text-xs space-y-1 ${lockedNow ? 'bg-muted/40' : ''}`} data-ws-day-card={d.key}>
                      <div className="flex items-center justify-between">
                        <span className="font-semibold">{d.label} {fmtShort(weekDates[d.key])}</span>
                        {lockedNow ? <Lock className="w-3 h-3 text-muted-foreground" aria-label="Locked" /> : (
                          <button type="button" className="text-primary hover:underline inline-flex items-center gap-0.5" onClick={() => setDayEdit({ dk: d.key, shifts: shiftsOn(week, d.key), alsoLater: false })} aria-label={`Edit ${d.label} shifts`}><Edit2 className="w-3 h-3" />Hours</button>
                        )}
                      </div>
                      {shiftsOn(week, d.key).map((sh) => (
                        <div key={sh.key} className={`rounded border px-1.5 py-0.5 ${SHIFT_TONE[sh.key]}`}>{sh.name.replace(' Shift', '')}: {shortTimes(sh)}</div>
                      ))}
                    </div>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                {filters}
                <p className="text-xs text-muted-foreground flex items-center gap-1"><Lock className="w-3 h-3" />Today and earlier days are locked — they're the record HR goes by.</p>
              </div>
              <ShiftGrid employees={visibleEmployees} source={week} dates={weekDates} locked={lockedDay} onCell={changeCell} />
              {showHistory && (
                <div className="steel-card overflow-hidden" data-ws-history>
                  <div className="px-4 py-3 border-b border-border"><h3 className="font-semibold">Changes to this week</h3></div>
                  {(week.change_log || []).length === 0 ? (
                    <p className="text-sm text-muted-foreground p-4">No changes since it was made.</p>
                  ) : (
                    <table className="w-full text-sm">
                      <thead><tr className="border-b border-border bg-muted/50 text-xs text-muted-foreground uppercase"><th className="text-left py-2 px-3">When</th><th className="text-left py-2 px-3">By</th><th className="text-left py-2 px-3">Day</th><th className="text-left py-2 px-3">Who</th><th className="text-left py-2 px-3">Change</th></tr></thead>
                      <tbody>
                        {[...week.change_log].reverse().map((c, i) => (
                          <tr key={i} className="border-b border-border/50">
                            <td className="py-2 px-3 whitespace-nowrap">{fmtStamp(c.at)}</td>
                            <td className="py-2 px-3">{c.by || '—'}</td>
                            <td className="py-2 px-3 whitespace-nowrap">{fmtDay(c.day)}</td>
                            <td className="py-2 px-3">{c.employee_name || (c.note ? 'Everyone' : '—')}</td>
                            <td className="py-2 px-3">{changeText(c)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      ) : tab === 'schedules' ? (
        <div className="space-y-4" data-ws-schedules>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground max-w-3xl">
              Keep as many schedules as you like ("Normal", "Summer hours"); one is active. Each week gets its own copy of the active schedule, so the week can be changed and tracked on its own.
            </p>
            <Button size="sm" className="gap-1.5" onClick={() => setForm(emptySchedule())}><Plus className="w-4 h-4" />Add Schedule</Button>
          </div>
          {plans.length === 0 ? (
            <div className="steel-card p-8 text-center space-y-2">
              <CalendarClock className="w-8 h-8 mx-auto text-muted-foreground" />
              <p className="font-medium">No schedules yet</p>
              <p className="text-sm text-muted-foreground">Add one with up to 3 shifts. The first one becomes the active schedule.</p>
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {plans.map((s) => (
                <div key={s.id} className={`steel-card p-4 space-y-2 ${plan?.id === s.id ? 'ring-2 ring-primary/40' : ''}`} data-ws-schedule={s.name}>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold flex items-center gap-2">
                        {s.name}
                        {s.is_active && <span className="text-[11px] px-2 py-0.5 rounded-full bg-primary/10 text-primary font-medium">Active</span>}
                      </p>
                      <div className="mt-1 space-y-0.5">
                        {s.shifts.map((sh) => <p key={sh.key} className="text-sm text-muted-foreground"><span className="font-medium text-foreground">{sh.name}</span> {describeShift(sh)}</p>)}
                      </div>
                      <p className="text-xs text-muted-foreground mt-1">Default: {describeDays(s.default_days, s.shifts)}{Object.keys(s.assignments).length ? ` • ${Object.keys(s.assignments).length} employee(s) set differently` : ''}</p>
                    </div>
                    <div className="flex gap-1">
                      <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Edit ${s.name}`} onClick={() => setForm({ ...emptySchedule(), ...JSON.parse(JSON.stringify(s)) })}><Edit2 className="w-4 h-4" /></Button>
                      <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Copy ${s.name}`} onClick={() => duplicate(s)}><Copy className="w-4 h-4" /></Button>
                      <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive" aria-label={`Delete ${s.name}`} onClick={() => setDeleting(s)}><Trash2 className="w-4 h-4" /></Button>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                    <button type="button" className="text-primary hover:underline" onClick={() => setPlanId(s.id)}>Set who works what</button>
                    {!s.is_active && (
                      <button type="button" className="inline-flex items-center gap-1 text-primary hover:underline" onClick={() => makeActive(s)}><Star className="w-3 h-3" />Make active</button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
          {plan && (
            <div className="space-y-2" data-ws-plan-grid>
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h3 className="font-semibold">Who works what — {plan.name}</h3>
                  <p className="text-xs text-muted-foreground">The default row covers everyone; change a person's day to put them on another shift or off. New weeks copy this.</p>
                </div>
                {filters}
              </div>
              <ShiftGrid
                employees={visibleEmployees}
                source={plan}
                onCell={(e, dk, v) => savePlanPatch((p) => ({ assignments: { ...p.assignments, [e.id]: { ...(p.assignments[e.id] || {}), [dk]: v } } }))}
                defaultRow={(dk, v) => savePlanPatch((p) => ({ default_days: { ...p.default_days, [dk]: v } }))}
              />
            </div>
          )}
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
              {plans.length === 0 && weeks.length === 0 && (
                <p className="text-sm text-amber-700 dark:text-amber-300">No schedules set up yet, so nothing can be flagged. Add one on the Schedules tab.</p>
              )}
              <div className="steel-card overflow-hidden">
                <div className="px-4 py-3 border-b border-border">
                  <h3 className="font-semibold">By employee</h3>
                  <p className="text-xs text-muted-foreground">Each day is judged against that week's schedule. Late means clocked in after the shift start plus the grace minutes.</p>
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
                          <td className="py-2 px-3 text-xs text-muted-foreground whitespace-nowrap">{scheduledText(r)}</td>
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
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{form?.id ? 'Edit Schedule' : 'Add Schedule'}</DialogTitle></DialogHeader>
          {form && (
            <div className="space-y-4" data-ws-form>
              <div>
                <Label>Name</Label>
                <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Normal" className="mt-1" aria-label="Schedule name" />
              </div>
              <div>
                <Label>Shifts</Label>
                <div className="mt-1"><ShiftsEditor shifts={form.shifts} onChange={(shifts) => setForm({ ...form, shifts })} /></div>
              </div>
              <div>
                <Label>Default days (everyone, unless set per person)</Label>
                <div className="grid grid-cols-7 gap-1.5 mt-1">
                  {DAYS.map((d) => {
                    const v = form.default_days[d.key] || OFF;
                    return (
                      <div key={d.key}>
                        <p className="text-xs text-center text-muted-foreground">{d.label}</p>
                        <select value={form.shifts.some((sh) => sh.key === v) ? v : OFF} onChange={(e) => setForm({ ...form, default_days: { ...form.default_days, [d.key]: e.target.value } })}
                          className={`h-8 w-full rounded-md border px-1 text-xs ${SHIFT_TONE[v] || SHIFT_TONE[OFF]}`} aria-label={`Default ${d.label}`}>
                          {form.shifts.map((sh) => <option key={sh.key} value={sh.key}>{sh.name.replace(' Shift', '')}</option>)}
                          <option value={OFF}>Off</option>
                        </select>
                      </div>
                    );
                  })}
                </div>
              </div>
              <label className="flex items-center justify-between gap-3 text-sm">
                <span>Active schedule<span className="block text-xs text-muted-foreground">New weeks are made from it. Only one can be active.</span></span>
                <Switch checked={!!form.is_active} onCheckedChange={(c) => setForm({ ...form, is_active: c })} aria-label="Active schedule" />
              </label>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)}>Cancel</Button>
            <Button onClick={saveSchedule} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!dayEdit} onOpenChange={(o) => !o && setDayEdit(null)}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{dayEdit ? `${DAYS.find((d) => d.key === dayEdit.dk).label} ${fmtShort(weekDates[dayEdit.dk])} — shift hours` : ''}</DialogTitle></DialogHeader>
          {dayEdit && (
            <div className="space-y-3" data-ws-day-edit>
              <ShiftsEditor shifts={dayEdit.shifts} onChange={(shifts) => setDayEdit({ ...dayEdit, shifts })} />
              {DAYS.findIndex((d) => d.key === dayEdit.dk) < DAYS.length - 1 && (
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox checked={dayEdit.alsoLater} onCheckedChange={(c) => setDayEdit({ ...dayEdit, alsoLater: !!c })} />
                  Use these hours for the rest of this week too
                </label>
              )}
              <p className="text-xs text-muted-foreground">Only this week changes. Anyone on a removed shift that day goes off. The change is logged.</p>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDayEdit(null)}>Cancel</Button>
            <Button onClick={saveDayShifts}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={confirmRefill} onOpenChange={setConfirmRefill}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Reload from {active?.name}?</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">
            {openDays.length === 7 ? 'Every day this week' : `${openDays[0]?.label}–Sun`} gets {active?.name}'s shifts and who works what, replacing changes made to those days. Today and earlier days stay as they are. The reload is logged.
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmRefill(false)}>Cancel</Button>
            <Button onClick={refill}>Reload</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Delete {deleting?.name}?</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">
            Weeks already made from it keep their copy, so past days stay judged the way they were.
            {deleting?.is_active ? ' This is the active schedule — make another one active afterward, or new weeks can\'t be made.' : ''}
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)}>Cancel</Button>
            <Button variant="destructive" onClick={deleteSchedule}>Delete</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>

    {printing === 'week' && week && (
      <div className="hidden print:block text-black bg-white p-6 text-[10px]" data-ws-print-week>
        <div className="flex items-start justify-between border-b border-black pb-2 mb-3">
          <div className="flex items-center gap-3">
            {company?.logo_url && <img src={company.logo_url} alt="" className="h-10 w-auto object-contain" />}
            <div>
              <p className="text-base font-bold">{company?.name || ''}</p>
              <p className="text-xs">Work Schedule — week of {noon(weekStart).toLocaleDateString()}</p>
            </div>
          </div>
          <div className="text-right text-xs">
            <p>From "{week.schedule_name}"{week.created_date ? `, made ${fmtStamp(week.created_date)}` : ''}</p>
            <p>Printed {new Date().toLocaleString()}</p>
          </div>
        </div>
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th className="border border-black px-1 py-1 bg-gray-100 text-left">Employee</th>
              {DAYS.map((d) => (
                <th key={d.key} className="border border-black px-1 py-1 bg-gray-100 text-left align-top">
                  {d.label} {fmtShort(weekDates[d.key])}
                  {shiftsOn(week, d.key).map((sh) => <div key={sh.key} className="font-normal">{sh.name.replace(' Shift', '')}: {shortTimes(sh)}</div>)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visibleEmployees.map((e) => (
              <tr key={e.id}>
                <td className="border border-black px-1 py-0.5">{e.full_name}</td>
                {DAYS.map((d) => {
                  const code = shiftCodeFor(week, e.id, d.key);
                  const sh = shiftsOn(week, d.key).find((x) => x.key === code);
                  return <td key={d.key} className="border border-black px-1 py-0.5">{sh ? sh.name.replace(' Shift', '') : 'Off'}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}

    {printing && printing !== 'week' && punches && (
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
          const changes = reportWeeks.flatMap(({ week: w }) => (w?.change_log || [])
            .filter((c) => c.day >= from && c.day <= to && (c.employee_id === sumRow.employeeId || !c.employee_id)));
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
              <div className="mb-3">
                <p className="text-sm font-bold">{emp?.full_name || 'Unknown employee'}{emp?.employee_number ? ` #${emp.employee_number}` : ''}</p>
                <p>{[emp?.department, emp?.job_title].filter(Boolean).join(' • ')}</p>
                <div className="mt-1" data-ws-print-weeks>
                  {reportWeeks.map(({ key, week: w }) => (
                    <p key={key}>
                      Week of {fmtShort(key)}: {w ? `schedule "${w.schedule_name}" made ${fmtStamp(w.created_date)}${w.created_by_name ? ` by ${w.created_by_name}` : ''}` : 'no weekly schedule saved (judged by the shift saved at clock-in, or the active schedule)'}
                    </p>
                  ))}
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
                  ) : lines.map((l) => {
                    if (l.missing) {
                      const s = daySchedule({ employee: emp || { id: sumRow.employeeId }, date: noon(l.key), ...scheduleCtx });
                      return (
                        <tr key={l.key}>
                          <td className="border border-black px-2 py-1 whitespace-nowrap">{fmtDay(l.key)}</td>
                          <td className="border border-black px-2 py-1 whitespace-nowrap">{s ? `${s.name} ${formatHM(s.start_time)} – ${formatHM(s.end_time)}` : ''}</td>
                          <td className="border border-black px-2 py-1" colSpan={4}>No punches</td>
                          <td className="border border-black px-2 py-1 font-bold">No-show</td>
                        </tr>
                      );
                    }
                    return (
                      <tr key={l.key}>
                        <td className="border border-black px-2 py-1 whitespace-nowrap">{fmtDay(l.row.date)}</td>
                        <td className="border border-black px-2 py-1 whitespace-nowrap">{scheduledText(l.row)}</td>
                        <td className="border border-black px-2 py-1 whitespace-nowrap">{fmtTime(l.row.firstIn)}{l.row.lateMinutes ? ` (${l.row.lateMinutes} late)` : ''}</td>
                        <td className="border border-black px-2 py-1 whitespace-nowrap">{l.row.lunchOut ? `${fmtTime(l.row.lunchOut)} – ${fmtTime(l.row.lunchIn)} (${l.row.lunchTakenMinutes} min)` : '—'}</td>
                        <td className="border border-black px-2 py-1 whitespace-nowrap">{l.row.lastOut ? fmtTime(l.row.lastOut) : '—'}{l.row.earlyOutMinutes ? ` (${l.row.earlyOutMinutes} early)` : ''}</td>
                        <td className="border border-black px-2 py-1 text-right">{((workedByEmployeeDay.get(`${sumRow.employeeId}|${l.row.date}`) || 0) / 60).toFixed(2)}</td>
                        <td className="border border-black px-2 py-1">{l.row.flags.map((f) => FLAG_LABEL[f]).join(', ')}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {changes.length > 0 && (
                <div className="mt-3" data-ws-print-changes>
                  <p className="font-bold mb-1">Schedule changes for these days</p>
                  <table className="w-full border-collapse">
                    <tbody>
                      {changes.map((c, i) => (
                        <tr key={i}>
                          <td className="border border-black px-2 py-0.5 whitespace-nowrap">{fmtDay(c.day)}</td>
                          <td className="border border-black px-2 py-0.5">{changeText(c)}</td>
                          <td className="border border-black px-2 py-0.5 whitespace-nowrap">changed {fmtStamp(c.at)}{c.by ? ` by ${c.by}` : ''}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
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
