// Employee work schedules (WorkSchedule entity) and the attendance checks
// made against them: late clock-in, long lunch, missed lunch punch and early
// clock-out. Pure functions, no db, so the report and the kiosk share them.
//
// A schedule: { name, work_days: ['mon',...], start_time 'HH:MM', end_time,
//   lunch_start 'HH:MM' | '', lunch_minutes, lunch_punch_required,
//   grace_minutes, is_default }
// Each employee uses employees.work_schedule_id, else the company's default
// schedule (is_default), else none (nothing is flagged, and shift end falls
// back to 5 PM).
//
// Lunch can be punched either way: Start Break → End Break, or Clock Out →
// Clock In again later the same day.

export const DAYS = [
  { key: 'mon', label: 'Mon', dow: 1 },
  { key: 'tue', label: 'Tue', dow: 2 },
  { key: 'wed', label: 'Wed', dow: 3 },
  { key: 'thu', label: 'Thu', dow: 4 },
  { key: 'fri', label: 'Fri', dow: 5 },
  { key: 'sat', label: 'Sat', dow: 6 },
  { key: 'sun', label: 'Sun', dow: 0 },
];
const DAY_BY_DOW = new Map(DAYS.map((d) => [d.dow, d.key]));

export const FALLBACK_SHIFT_END = '17:00';

// Who sets schedules and sees the late report: admin, shop manager, HR admin
// (super_admin too, while impersonating a company).
export const SCHEDULE_ROLES = ['admin', 'super_admin', 'shop_manager', 'hr_admin'];
export const canManageSchedules = (roles) => (roles || []).some((r) => SCHEDULE_ROLES.includes(String(r).toLowerCase().trim()));

export const emptySchedule = () => ({
  name: '',
  work_days: ['mon', 'tue', 'wed', 'thu', 'fri'],
  start_time: '06:00',
  end_time: '16:30',
  lunch_start: '11:30',
  lunch_minutes: 30,
  lunch_punch_required: true,
  auto_deduct_lunch: false,
  grace_minutes: 5,
  is_default: false,
});

// 'HH:MM' → minutes after midnight, or null.
export const parseHM = (hm) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hm || '').trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
};

export const formatHM = (hm) => {
  const mins = parseHM(hm);
  if (mins == null) return '';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

export const describeSchedule = (s) => {
  if (!s) return 'No schedule';
  const days = DAYS.filter((d) => (s.work_days || []).includes(d.key)).map((d) => d.label);
  const dayText = days.length === 5 && !days.includes('Sat') && !days.includes('Sun') ? 'Mon–Fri' : days.join(', ') || 'No days';
  const lunch = s.lunch_start && Number(s.lunch_minutes) > 0 ? `, lunch ${formatHM(s.lunch_start)} (${Number(s.lunch_minutes)} min)` : '';
  return `${dayText} ${formatHM(s.start_time)} – ${formatHM(s.end_time)}${lunch}`;
};

// What's wrong with a schedule form, or null when it's fine.
export const validateSchedule = (s) => {
  if (!String(s.name || '').trim()) return 'Give the schedule a name.';
  if (!(s.work_days || []).length) return 'Pick at least one work day.';
  if (parseHM(s.start_time) == null || parseHM(s.end_time) == null) return 'Enter a start and end time.';
  if (parseHM(s.start_time) === parseHM(s.end_time)) return 'Start and end can\'t be the same time.';
  if (s.lunch_start && parseHM(s.lunch_start) == null) return 'Lunch start isn\'t a valid time.';
  if (Number(s.lunch_minutes) < 0 || Number(s.grace_minutes) < 0) return 'Minutes can\'t be negative.';
  return null;
};

export const scheduleForEmployee = (employee, schedules) => {
  const list = schedules || [];
  if (employee?.work_schedule_id) {
    const own = list.find((s) => s.id === employee.work_schedule_id);
    if (own) return own;
  }
  return list.find((s) => s.is_default) || null;
};

const atMinutes = (date, minutes) => {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setMinutes(minutes);
  return d;
};

const dayKey = (date) => {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// The fields copied onto the first Clock_In punch of a day, so later edits
// to the schedule don't change how that day was judged.
export const scheduleSnapshot = (s) => (s ? {
  schedule_id: s.id || null,
  name: s.name || '',
  work_days: s.work_days || [],
  start_time: s.start_time,
  end_time: s.end_time,
  lunch_start: s.lunch_start || '',
  lunch_minutes: Number(s.lunch_minutes) || 0,
  lunch_punch_required: !!s.lunch_punch_required,
  auto_deduct_lunch: !!s.auto_deduct_lunch,
  grace_minutes: Number(s.grace_minutes) || 0,
} : null);

// That day's scheduled times, or null when it isn't a work day for this
// schedule. An end at or before the start runs past midnight.
export const scheduledDay = (s, date) => {
  if (!s) return null;
  if (!(s.work_days || []).includes(DAY_BY_DOW.get(new Date(date).getDay()))) return null;
  const startMin = parseHM(s.start_time);
  const endMin = parseHM(s.end_time);
  if (startMin == null || endMin == null) return null;
  const start = atMinutes(date, startMin);
  const end = atMinutes(date, endMin <= startMin ? endMin + 24 * 60 : endMin);
  const lunchMin = parseHM(s.lunch_start);
  const lunchMinutes = Number(s.lunch_minutes) || 0;
  let lunchStart = null;
  if (lunchMin != null && lunchMinutes > 0) {
    lunchStart = atMinutes(date, lunchMin < startMin ? lunchMin + 24 * 60 : lunchMin);
  }
  return {
    start,
    end,
    lunchStart,
    lunchEnd: lunchStart ? new Date(lunchStart.getTime() + lunchMinutes * 60000) : null,
    lunchMinutes,
    graceMinutes: Number(s.grace_minutes) || 0,
    lunchPunchRequired: !!s.lunch_punch_required,
  };
};

// When a shift that started at `startedAt` ends: the schedule's end time on
// that day (work day or not), else 5 PM. Never before `startedAt`.
export const shiftEndFor = (s, startedAt) => {
  const started = new Date(startedAt);
  const startMin = parseHM(s?.start_time);
  let endMin = parseHM(s?.end_time);
  if (endMin == null) endMin = parseHM(FALLBACK_SHIFT_END);
  if (startMin != null && endMin <= startMin) endMin += 24 * 60;
  const end = atMinutes(started, endMin);
  return end < started ? started : end;
};

const minutesBetween = (a, b) => Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60000);

// Minutes late for a clock-in at `punchTime` (0 when within the grace
// period or early), or null when there's no scheduled shift that day.
export const lateMinutesFor = (s, punchTime) => {
  const day = scheduledDay(s, punchTime);
  if (!day) return null;
  const late = minutesBetween(day.start, punchTime);
  return late > day.graceMinutes ? late : 0;
};

// One employee's punches for one calendar day (punch_time order) judged
// against a schedule. `now` is for a day still in progress.
export const evaluateDay = (s, punches, now = new Date()) => {
  const sorted = [...punches].sort((a, b) => new Date(a.punch_time) - new Date(b.punch_time));
  const firstIn = sorted.find((p) => p.punch_type === 'Clock_In');
  const dayDate = firstIn?.punch_time || sorted[0]?.punch_time;
  const sched = firstIn?.schedule_snapshot || s;
  const day = dayDate ? scheduledDay(sched, dayDate) : null;
  const result = {
    date: dayDate ? dayKey(dayDate) : null,
    scheduleName: sched?.name || null,
    scheduled: day,
    firstIn: firstIn?.punch_time || null,
    lateMinutes: 0,
    lunchOut: null,
    lunchIn: null,
    lunchTakenMinutes: null,
    lunchOverMinutes: 0,
    missedLunchPunch: false,
    lastOut: null,
    earlyOutMinutes: 0,
    flags: [],
  };
  if (!firstIn || !day) return result;

  const late = minutesBetween(day.start, firstIn.punch_time);
  if (late > day.graceMinutes) { result.lateMinutes = late; result.flags.push('late'); }

  // Gaps after the first clock-in: a break, or a clock-out followed by a
  // later clock-in.
  const gaps = [];
  let openAt = null;
  let lastOut = null;
  sorted.slice(sorted.indexOf(firstIn) + 1).forEach((p) => {
    if (p.punch_type === 'Start_Break' || p.punch_type === 'Clock_Out') {
      if (!openAt) openAt = p.punch_time;
      if (p.punch_type === 'Clock_Out') lastOut = p.punch_time;
    } else if ((p.punch_type === 'End_Break' || p.punch_type === 'Clock_In') && openAt) {
      gaps.push({ out: openAt, in: p.punch_time });
      openAt = null;
      if (p.punch_type === 'Clock_In') lastOut = null;
    }
  });
  // A trailing clock-out (no clock-in after it) ends the day, not a lunch.
  const dayEnded = !!lastOut && !!openAt;
  result.lastOut = dayEnded ? lastOut : null;

  if (day.lunchStart) {
    // The lunch is the gap that starts closest to the scheduled lunch.
    const lunch = gaps.reduce((best, g) => {
      const d = Math.abs(new Date(g.out) - day.lunchStart);
      return !best || d < best.d ? { ...g, d } : best;
    }, null);
    if (lunch) {
      result.lunchOut = lunch.out;
      result.lunchIn = lunch.in;
      result.lunchTakenMinutes = minutesBetween(lunch.out, lunch.in);
      const over = result.lunchTakenMinutes - day.lunchMinutes;
      if (over > day.graceMinutes) { result.lunchOverMinutes = over; result.flags.push('long_lunch'); }
    } else if (day.lunchPunchRequired) {
      // Only once they've actually worked through the lunch window.
      const workedUntil = result.lastOut ? new Date(result.lastOut) : new Date(now);
      if (new Date(firstIn.punch_time) < day.lunchStart && workedUntil >= day.lunchEnd) {
        result.missedLunchPunch = true;
        result.flags.push('missed_lunch');
      }
    }
  }

  if (result.lastOut) {
    const early = minutesBetween(result.lastOut, day.end);
    if (early > day.graceMinutes) { result.earlyOutMinutes = early; result.flags.push('early_out'); }
  }
  return result;
};

// Every employee-day with punches in [from, to] (dates, inclusive), judged
// against that employee's schedule. Rows are sorted newest first.
export const attendanceExceptions = ({ punches, employees, schedules, from, to, now = new Date() }) => {
  const fromKey = dayKey(from);
  const toKey = dayKey(to);
  const empById = new Map((employees || []).map((e) => [e.id, e]));
  const groups = new Map();
  (punches || []).forEach((p) => {
    if (!p.punch_time || !p.employee_id) return;
    const k = dayKey(p.punch_time);
    if (k < fromKey || k > toKey) return;
    const g = `${p.employee_id}|${k}`;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(p);
  });
  const rows = [];
  groups.forEach((list, g) => {
    const [employeeId] = g.split('|');
    const employee = empById.get(employeeId) || null;
    const evaluation = evaluateDay(scheduleForEmployee(employee, schedules), list, now);
    rows.push({ employeeId, employee, ...evaluation });
  });
  return rows.sort((a, b) => (a.date === b.date ? String(a.employee?.full_name || '').localeCompare(String(b.employee?.full_name || '')) : a.date < b.date ? 1 : -1));
};

// Per-employee totals for the report header.
export const summarizeExceptions = (rows) => {
  const by = new Map();
  rows.forEach((r) => {
    if (!by.has(r.employeeId)) by.set(r.employeeId, { employeeId: r.employeeId, employee: r.employee, days: 0, lateDays: 0, lateMinutes: 0, longLunches: 0, lunchOverMinutes: 0, missedLunch: 0, earlyOuts: 0 });
    const s = by.get(r.employeeId);
    s.days += 1;
    if (r.lateMinutes) { s.lateDays += 1; s.lateMinutes += r.lateMinutes; }
    if (r.lunchOverMinutes) { s.longLunches += 1; s.lunchOverMinutes += r.lunchOverMinutes; }
    if (r.missedLunchPunch) s.missedLunch += 1;
    if (r.earlyOutMinutes) s.earlyOuts += 1;
  });
  return [...by.values()].sort((a, b) => (b.lateDays - a.lateDays) || (b.lateMinutes - a.lateMinutes));
};

// Payroll: minutes to take out of a shift's paid time for a lunch nobody
// punched. Only when the day's schedule (the snapshot on that day's first
// clock-in) has auto_deduct_lunch on, the employee punched no lunch, and
// this shift (shiftStartTime → clockOutTime, one clock-in to its clock-out)
// covered the whole scheduled lunch. 0 otherwise.
export const unpunchedLunchDeduction = (employeeId, shiftStartTime, clockOutTime, allPunches) => {
  const startKey = dayKey(shiftStartTime);
  const dayPunches = (allPunches || []).filter((p) => p.employee_id === employeeId
    && p.punch_time && dayKey(p.punch_time) === startKey
    && new Date(p.punch_time) <= new Date(clockOutTime));
  const firstIn = dayPunches
    .filter((p) => p.punch_type === 'Clock_In')
    .sort((a, b) => new Date(a.punch_time) - new Date(b.punch_time))[0];
  const snap = firstIn?.schedule_snapshot;
  if (!snap?.auto_deduct_lunch) return 0;
  // The clock-out being computed may not be saved yet (the kiosk computes
  // before it writes), so judge the day as if it were.
  const hasOut = dayPunches.some((p) => p.punch_type === 'Clock_Out' && new Date(p.punch_time).getTime() === new Date(clockOutTime).getTime());
  const judged = hasOut ? dayPunches : [...dayPunches, { employee_id: employeeId, punch_type: 'Clock_Out', punch_time: new Date(clockOutTime).toISOString() }];
  const day = evaluateDay(snap, judged, new Date(clockOutTime));
  if (!day.missedLunchPunch || !day.scheduled?.lunchStart) return 0;
  const covers = new Date(shiftStartTime) <= day.scheduled.lunchStart && new Date(clockOutTime) >= day.scheduled.lunchEnd;
  return covers ? day.scheduled.lunchMinutes : 0;
};

// Payroll time entries (TimeEntry: one clock-in/clock-out, no breaks): the
// scheduled lunch minutes to take out when the schedule has auto_deduct_lunch
// on and the entry covers the whole scheduled lunch that day. 0 otherwise.
export const scheduledLunchDeduction = (s, clockIn, clockOut) => {
  if (!s?.auto_deduct_lunch || !clockIn || !clockOut) return 0;
  const day = scheduledDay(s, clockIn);
  if (!day?.lunchStart) return 0;
  return new Date(clockIn) <= day.lunchStart && new Date(clockOut) >= day.lunchEnd ? day.lunchMinutes : 0;
};

// Report link (Admin → Work Schedules → Late & Lunch Report) for one
// employee and date range ('YYYY-MM-DD').
export const lateReportLink = ({ employeeId, from, to } = {}) => {
  const q = new URLSearchParams({ tab: 'report' });
  if (employeeId) q.set('employee', employeeId);
  if (from) q.set('from', from);
  if (to) q.set('to', to);
  return `/admin/work-schedules?${q.toString()}`;
};

// Scheduled work days in [from, to] (dates, inclusive; never after `now`'s
// day) on which the employee has no punches at all: 'YYYY-MM-DD'[].
export const scheduledDaysWithoutPunches = ({ employee, schedules, punches, from, to, now = new Date() }) => {
  const s = scheduleForEmployee(employee, schedules);
  if (!s || !employee) return [];
  const punched = new Set((punches || []).filter((p) => p.employee_id === employee.id && p.punch_time).map((p) => dayKey(p.punch_time)));
  const out = [];
  const d = new Date(from);
  d.setHours(12, 0, 0, 0);
  const last = new Date(Math.min(new Date(to).getTime(), new Date(now).getTime()));
  const lastKey = dayKey(last);
  for (let i = 0; i < 400 && dayKey(d) <= lastKey; i += 1) {
    if (scheduledDay(s, d) && !punched.has(dayKey(d))) out.push(dayKey(d));
    d.setDate(d.getDate() + 1);
  }
  return out;
};
