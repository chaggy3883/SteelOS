// Employee work schedules and the attendance checks made against them: late
// clock-in, long lunch, missed lunch punch, early clock-out and no-shows.
// Pure functions, no db, so the report, payroll and the kiosk share them.
//
// Two records:
//
// WorkSchedule — a schedule the company keeps on file ("Normal", "Summer
//   hours", "Overtime push"). Several can exist; only one is active at a time.
//   { name, is_active, shifts: [up to 3 { key '1'|'2'|'3', name, start_time
//     'HH:MM', end_time, lunch_start, lunch_minutes, grace_minutes,
//     lunch_punch_required, auto_deduct_lunch }],
//     default_days: { mon: '1', …, sat: 'off', sun: 'off' }  — everyone,
//     assignments: { [employeeId]: { tue: '2', sat: '1', … } } — per person,
//       per day, over the default }
//
// WeekSchedule — one per week (week_start = that Monday, 'YYYY-MM-DD'),
//   copied from the active schedule. It's what each day is judged against,
//   so HR can show what the schedule was. Each day carries its own shifts
//   (up to 3), so one day's hours can differ. Today and earlier days can't
//   change (the db refuses it too: weekLockViolation); every change to a
//   later day is written to change_log.
//   { week_start, schedule_id, schedule_name, days: { mon: { shifts }, … },
//     default_days, assignments, change_log: [{ at, by, day, employee_id,
//     employee_name, from, to, note }] }
//
// A "day schedule" is one employee's shift on one date, in the flat shape
// the checks below take: { name, schedule_name, week_start, shift_key,
// work_days: [dayKey], start_time, end_time, lunch_start, lunch_minutes,
// grace_minutes, lunch_punch_required, auto_deduct_lunch }.
//
// Lunch can be punched either way: Start Break → End Break, or Clock Out →
// Clock In again later. A shift that runs past midnight belongs to the day
// it started.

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
const DAY_INDEX = new Map(DAYS.map((d, i) => [d.key, i]));

export const FALLBACK_SHIFT_END = '17:00';
export const MAX_SHIFTS = 3;
export const SHIFT_KEYS = ['1', '2', '3'];
export const OFF = 'off';
// A clock-in this soon after a clock-out is coming back from lunch, not a
// new shift (matters for shifts that cross midnight).
const SAME_SHIFT_GAP_MINUTES = 180;

// Who sets schedules and sees the late report: admin, shop manager, HR admin
// (super_admin too, while impersonating a company).
export const SCHEDULE_ROLES = ['admin', 'super_admin', 'shop_manager', 'hr_admin'];
export const canManageSchedules = (roles) => (roles || []).some((r) => SCHEDULE_ROLES.includes(String(r).toLowerCase().trim()));

const SHIFT_DEFAULTS = {
  1: { name: '1st Shift', start_time: '06:00', end_time: '16:30', lunch_start: '11:30' },
  2: { name: '2nd Shift', start_time: '15:00', end_time: '23:30', lunch_start: '19:00' },
  3: { name: '3rd Shift', start_time: '23:00', end_time: '07:30', lunch_start: '03:00' },
};

export const emptyShift = (key = '1') => ({
  key,
  ...SHIFT_DEFAULTS[key],
  lunch_minutes: 30,
  grace_minutes: 5,
  lunch_punch_required: true,
  auto_deduct_lunch: false,
});

export const emptySchedule = () => ({
  name: '',
  is_active: false,
  shifts: [emptyShift('1')],
  default_days: { mon: '1', tue: '1', wed: '1', thu: '1', fri: '1', sat: OFF, sun: OFF },
  assignments: {},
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

const SHIFT_FIELDS = ['key', 'name', 'start_time', 'end_time', 'lunch_start', 'lunch_minutes', 'grace_minutes', 'lunch_punch_required', 'auto_deduct_lunch'];

export const normalizeShift = (s, i = 0) => {
  const key = SHIFT_KEYS.includes(String(s?.key)) ? String(s.key) : SHIFT_KEYS[i] || '1';
  return {
    key,
    name: String(s?.name || '').trim() || SHIFT_DEFAULTS[key].name,
    start_time: s?.start_time || '',
    end_time: s?.end_time || '',
    lunch_start: s?.lunch_start || '',
    lunch_minutes: Number(s?.lunch_minutes) || 0,
    grace_minutes: Number(s?.grace_minutes) || 0,
    lunch_punch_required: !!s?.lunch_punch_required,
    auto_deduct_lunch: !!s?.auto_deduct_lunch,
  };
};

const normalizeCode = (c) => (SHIFT_KEYS.includes(String(c)) ? String(c) : OFF);
const normalizeDays = (days) => Object.fromEntries(DAYS.map((d) => [d.key, normalizeCode(days?.[d.key])]));
const normalizeAssignments = (a) => {
  const out = {};
  Object.entries(a || {}).forEach(([id, row]) => {
    const clean = {};
    DAYS.forEach((d) => { if (row?.[d.key] != null && row[d.key] !== '') clean[d.key] = normalizeCode(row[d.key]); });
    if (Object.keys(clean).length) out[id] = clean;
  });
  return out;
};

// A WorkSchedule in the current shape. Schedules saved before shifts existed
// (one start/end + work_days, is_default) become a one-shift schedule.
export const normalizeSchedule = (s) => {
  if (!s) return null;
  if (Array.isArray(s.shifts) && s.shifts.length) {
    return {
      ...s,
      is_active: s.is_active ?? !!s.is_default,
      shifts: s.shifts.slice(0, MAX_SHIFTS).map(normalizeShift),
      default_days: normalizeDays(s.default_days),
      assignments: normalizeAssignments(s.assignments),
    };
  }
  const shift = normalizeShift({ ...s, key: '1', name: '1st Shift' });
  return {
    ...s,
    is_active: s.is_active ?? !!s.is_default,
    shifts: [shift],
    default_days: Object.fromEntries(DAYS.map((d) => [d.key, (s.work_days || []).includes(d.key) ? '1' : OFF])),
    assignments: {},
  };
};

export const activeSchedule = (schedules) => {
  const list = (schedules || []).map(normalizeSchedule).filter(Boolean);
  return list.find((s) => s.is_active) || null;
};

export const describeShift = (sh) => {
  if (!sh) return 'Off';
  const lunch = sh.lunch_start && Number(sh.lunch_minutes) > 0 ? `, lunch ${formatHM(sh.lunch_start)} (${Number(sh.lunch_minutes)} min)` : '';
  return `${formatHM(sh.start_time)} – ${formatHM(sh.end_time)}${lunch}`;
};

// A day schedule ("6:00 AM – 4:30 PM, lunch …"), or a whole schedule
// (each shift's hours).
export const describeSchedule = (s) => {
  if (!s) return 'No schedule';
  if (Array.isArray(s.shifts)) return s.shifts.map((sh) => `${sh.name} ${describeShift(sh)}`).join('; ') || 'No shifts';
  const days = DAYS.filter((d) => (s.work_days || []).includes(d.key)).map((d) => d.label);
  const dayText = days.length === 5 && !days.includes('Sat') && !days.includes('Sun') ? 'Mon–Fri' : days.join(', ') || 'No days';
  return `${dayText} ${describeShift(s)}`;
};

// "Mon–Fri 1st Shift, Sat 2nd Shift" for a row of day codes.
export const describeDays = (row, shifts) => {
  const nameOf = (code) => (shifts || []).find((sh) => sh.key === code)?.name || null;
  const parts = [];
  let i = 0;
  while (i < DAYS.length) {
    const code = row?.[DAYS[i].key] || OFF;
    let j = i;
    while (j + 1 < DAYS.length && (row?.[DAYS[j + 1].key] || OFF) === code) j += 1;
    const name = code === OFF ? null : nameOf(code);
    if (name) parts.push(`${i === j ? DAYS[i].label : `${DAYS[i].label}–${DAYS[j].label}`} ${name}`);
    i = j + 1;
  }
  return parts.join(', ') || 'Off every day';
};

export const validateShift = (sh) => {
  if (!String(sh.name || '').trim()) return 'Give each shift a name.';
  if (parseHM(sh.start_time) == null || parseHM(sh.end_time) == null) return `${sh.name}: enter a start and end time.`;
  if (parseHM(sh.start_time) === parseHM(sh.end_time)) return `${sh.name}: start and end can't be the same time.`;
  if (sh.lunch_start && parseHM(sh.lunch_start) == null) return `${sh.name}: lunch start isn't a valid time.`;
  if (Number(sh.lunch_minutes) < 0 || Number(sh.grace_minutes) < 0) return `${sh.name}: minutes can't be negative.`;
  return null;
};

export const validateShifts = (shifts) => {
  if (!(shifts || []).length) return 'Add at least one shift.';
  if (shifts.length > MAX_SHIFTS) return `Up to ${MAX_SHIFTS} shifts a day.`;
  for (const sh of shifts) {
    const err = validateShift(sh);
    if (err) return err;
  }
  const names = shifts.map((sh) => String(sh.name).trim().toLowerCase());
  if (new Set(names).size !== names.length) return 'Two shifts have the same name.';
  return null;
};

// What's wrong with a schedule form, or null when it's fine.
export const validateSchedule = (s) => {
  if (!String(s.name || '').trim()) return 'Give the schedule a name.';
  return validateShifts(s.shifts);
};

const atMinutes = (date, minutes) => {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setMinutes(minutes);
  return d;
};

export const dayKey = (date) => {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const noonOf = (key) => new Date(`${key}T12:00:00`);

export const weekdayKey = (date) => DAY_BY_DOW.get(new Date(date).getDay());

// The Monday that starts the week holding `date`, 'YYYY-MM-DD'.
export const weekStartKey = (date) => {
  const d = new Date(date);
  d.setHours(12, 0, 0, 0);
  const dow = d.getDay();
  d.setDate(d.getDate() + (dow === 0 ? -6 : 1 - dow));
  return dayKey(d);
};

export const addDaysKey = (key, n) => {
  const d = noonOf(key);
  d.setDate(d.getDate() + n);
  return dayKey(d);
};

// 'YYYY-MM-DD' of one weekday in the week starting `weekStart`.
export const weekDate = (weekStart, dk) => addDaysKey(weekStart, DAY_INDEX.get(dk) ?? 0);

// Today and earlier are locked: a week's schedule only changes for days
// still to come.
export const isDayLocked = (weekStart, dk, now = new Date()) => weekDate(weekStart, dk) <= dayKey(now);

// The shifts a schedule or week has on one weekday.
export const shiftsOn = (source, dk) => {
  if (!source) return [];
  const own = source.days?.[dk]?.shifts;
  return (Array.isArray(own) ? own : source.shifts || []).map(normalizeShift);
};

// The shift code ('1'|'2'|'3'|'off') one employee works on one weekday.
export const shiftCodeFor = (source, employeeId, dk) => {
  if (!source) return OFF;
  const own = employeeId ? source.assignments?.[employeeId]?.[dk] : undefined;
  return normalizeCode(own != null && own !== '' ? own : source.default_days?.[dk]);
};

// The WeekSchedule for the week holding `date` (the first one saved if a
// race made two).
export const findWeek = (weeks, date) => {
  const key = weekStartKey(date);
  return (weeks || [])
    .filter((w) => w.week_start === key)
    .sort((a, b) => String(a.created_date || '').localeCompare(String(b.created_date || '')))[0] || null;
};

// A new week copied from a schedule.
export const buildWeek = (schedule, weekStart) => {
  const s = normalizeSchedule(schedule);
  return {
    week_start: weekStart,
    schedule_id: s?.id || null,
    schedule_name: s?.name || '',
    days: Object.fromEntries(DAYS.map((d) => [d.key, { shifts: (s?.shifts || []).map((sh) => ({ ...sh })) }])),
    default_days: { ...(s?.default_days || normalizeDays({})) },
    assignments: JSON.parse(JSON.stringify(s?.assignments || {})),
    change_log: [],
  };
};

// One employee's shift on one date, as a day schedule, or null when they're
// off. Judged by that week's WeekSchedule; a week with none saved (before
// weekly schedules, or not made yet) falls back to the active schedule.
export const daySchedule = ({ employee, date, weeks, schedules }) => {
  const week = findWeek(weeks, date);
  let source = week;
  if (!source) {
    const list = (schedules || []).map(normalizeSchedule).filter(Boolean);
    // An employee still pointed at an older schedule (from before weekly
    // schedules) keeps it until a week is saved.
    source = (employee?.work_schedule_id && list.find((s) => s.id === employee.work_schedule_id)) || list.find((s) => s.is_active) || null;
  }
  if (!source) return null;
  const dk = weekdayKey(date);
  const code = shiftCodeFor(source, employee?.id, dk);
  if (code === OFF) return null;
  const shift = shiftsOn(source, dk).find((sh) => sh.key === code);
  if (!shift) return null;
  return {
    ...shift,
    id: source.id || null,
    name: shift.name,
    schedule_name: week ? week.schedule_name || '' : source.name || '',
    week_start: week ? week.week_start : null,
    shift_key: code,
    work_days: [dk],
  };
};

// The fields copied onto the first Clock_In punch of a day, so the day keeps
// the schedule it was judged against.
export const scheduleSnapshot = (s) => (s ? {
  schedule_id: s.id || null,
  name: s.name || '',
  schedule_name: s.schedule_name || '',
  week_start: s.week_start || null,
  shift_key: s.shift_key || null,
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
  if (!(s.work_days || []).includes(weekdayKey(date))) return null;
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

// Shift end for work started at `startedAt` by this employee: the shift
// they're on at that moment (yesterday's overnight shift included), else
// that day's shift, else 5 PM.
export const shiftEndAt = ({ employee, weeks, schedules }, startedAt) => {
  const t = new Date(startedAt);
  for (const offset of [-1, 0]) {
    const d = new Date(t);
    d.setDate(d.getDate() + offset);
    const s = daySchedule({ employee, date: d, weeks, schedules });
    const day = s && scheduledDay(s, d);
    if (day && t >= new Date(day.start.getTime() - 4 * 3600000) && t < day.end) return day.end;
  }
  return shiftEndFor(daySchedule({ employee, date: t, weeks, schedules }), t);
};

// The shift running at `now` for the company ("1st Shift"), from this week's
// schedule (or the active one), or null between shifts / with none set up.
export const shiftNameAt = ({ weeks, schedules }, now = new Date()) => {
  const source = findWeek(weeks, now) || activeSchedule(schedules);
  if (!source) return null;
  const t = new Date(now);
  for (const offset of [-1, 0]) {
    const d = new Date(t);
    d.setDate(d.getDate() + offset);
    const prevSource = offset === -1 ? (findWeek(weeks, d) || source) : source;
    for (const sh of shiftsOn(prevSource, weekdayKey(d))) {
      const day = scheduledDay({ ...sh, work_days: [weekdayKey(d)] }, d);
      if (day && t >= day.start && t < day.end) return sh.name;
    }
  }
  return null;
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

// Punches split into shift days: `${employeeId}|YYYY-MM-DD` (the day the
// shift's first clock-in was on) → punches. A shift that runs past midnight
// stays on the day it started; a clock-in within 3 hours of a clock-out is
// coming back from lunch.
export const groupPunchesByShiftDay = (punches) => {
  const byEmp = new Map();
  (punches || []).forEach((p) => {
    if (!p.punch_time || !p.employee_id) return;
    if (!byEmp.has(p.employee_id)) byEmp.set(p.employee_id, []);
    byEmp.get(p.employee_id).push(p);
  });
  const groups = new Map();
  byEmp.forEach((list, emp) => {
    list.sort((a, b) => new Date(a.punch_time) - new Date(b.punch_time));
    let current = null;
    let open = false;
    let lastOutAt = null;
    list.forEach((p) => {
      const recentOut = lastOutAt && minutesBetween(lastOutAt, p.punch_time) <= SAME_SHIFT_GAP_MINUTES;
      if (p.punch_type === 'Clock_In') {
        if (!(current && (open || recentOut))) current = dayKey(p.punch_time);
        open = true;
        lastOutAt = null;
      } else {
        if (!current || (!open && !recentOut)) current = dayKey(p.punch_time);
        if (p.punch_type === 'Clock_Out') { open = false; lastOutAt = p.punch_time; }
      }
      const g = `${emp}|${current}`;
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(p);
    });
  });
  return groups;
};

// One employee's punches for one shift day (punch_time order) judged
// against a schedule. `now` is for a day still in progress.
export const evaluateDay = (s, punches, now = new Date()) => {
  const sorted = [...punches].sort((a, b) => new Date(a.punch_time) - new Date(b.punch_time));
  const firstIn = sorted.find((p) => p.punch_type === 'Clock_In');
  const dayDate = firstIn?.punch_time || sorted[0]?.punch_time;
  const sched = firstIn?.schedule_snapshot || s;
  const day = dayDate ? scheduledDay(sched, dayDate) : null;
  const result = {
    date: dayDate ? dayKey(dayDate) : null,
    scheduleName: sched?.schedule_name || null,
    shiftName: day ? sched?.name || null : null,
    weekStart: sched?.week_start || null,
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

// Every employee shift day with punches in [from, to] (dates, inclusive),
// judged against that day's schedule. Rows are sorted newest first.
export const attendanceExceptions = ({ punches, employees, schedules, weeks, from, to, now = new Date() }) => {
  const fromKey = dayKey(from);
  const toKey = dayKey(to);
  const empById = new Map((employees || []).map((e) => [e.id, e]));
  const rows = [];
  groupPunchesByShiftDay(punches).forEach((list, g) => {
    const [employeeId, key] = g.split('|');
    if (key < fromKey || key > toKey) return;
    const employee = empById.get(employeeId) || null;
    const sched = daySchedule({ employee: employee || { id: employeeId }, date: noonOf(key), weeks, schedules });
    rows.push({ employeeId, employee, ...evaluateDay(sched, list, now) });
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
// punched. Only when the day's schedule (the snapshot on that shift day's
// first clock-in) has auto_deduct_lunch on, the employee punched no lunch,
// and this shift (shiftStartTime → clockOutTime, one clock-in to its
// clock-out) covered the whole scheduled lunch. 0 otherwise.
export const unpunchedLunchDeduction = (employeeId, shiftStartTime, clockOutTime, allPunches) => {
  const outAt = new Date(clockOutTime);
  const mine = (allPunches || []).filter((p) => p.employee_id === employeeId && p.punch_time && new Date(p.punch_time) <= outAt);
  // The clock-out being computed may not be saved yet (the kiosk computes
  // before it writes), so judge the day as if it were.
  const hasOut = mine.some((p) => p.punch_type === 'Clock_Out' && new Date(p.punch_time).getTime() === outAt.getTime());
  const judged = hasOut ? mine : [...mine, { employee_id: employeeId, punch_type: 'Clock_Out', punch_time: outAt.toISOString() }];
  const startMs = new Date(shiftStartTime).getTime();
  let dayPunches = null;
  groupPunchesByShiftDay(judged).forEach((list) => {
    if (list.some((p) => new Date(p.punch_time).getTime() === startMs)) dayPunches = list;
  });
  if (!dayPunches) return 0;
  const firstIn = dayPunches.filter((p) => p.punch_type === 'Clock_In').sort((a, b) => new Date(a.punch_time) - new Date(b.punch_time))[0];
  const snap = firstIn?.schedule_snapshot;
  if (!snap?.auto_deduct_lunch) return 0;
  const day = evaluateDay(snap, dayPunches, outAt);
  if (!day.missedLunchPunch || !day.scheduled?.lunchStart) return 0;
  const covers = new Date(shiftStartTime) <= day.scheduled.lunchStart && outAt >= day.scheduled.lunchEnd;
  return covers ? day.scheduled.lunchMinutes : 0;
};

// Payroll time entries (TimeEntry: one clock-in/clock-out, no breaks): the
// scheduled lunch minutes to take out when the day's schedule has
// auto_deduct_lunch on and the entry covers the whole scheduled lunch. 0
// otherwise.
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

// Scheduled shifts in [from, to] (dates, inclusive) that have started (plus
// grace) by `now` with no punches at all for that shift day: 'YYYY-MM-DD'[].
export const scheduledDaysWithoutPunches = ({ employee, schedules, weeks, punches, from, to, now = new Date() }) => {
  if (!employee) return [];
  const punched = new Set();
  groupPunchesByShiftDay((punches || []).filter((p) => p.employee_id === employee.id)).forEach((_, g) => punched.add(g.split('|')[1]));
  const out = [];
  const lastKey = dayKey(to);
  let key = dayKey(from);
  for (let i = 0; i < 400 && key <= lastKey; i += 1) {
    const s = daySchedule({ employee, date: noonOf(key), weeks, schedules });
    const day = s && scheduledDay(s, noonOf(key));
    if (day && day.start.getTime() + day.graceMinutes * 60000 < new Date(now).getTime() && !punched.has(key)) out.push(key);
    key = addDaysKey(key, 1);
  }
  return out;
};

// ---- Week edits ----

const shiftLabel = (source, dk, code) => {
  if (code === OFF) return 'Off';
  const sh = shiftsOn(source, dk).find((x) => x.key === code);
  return sh ? `${sh.name} (${formatHM(sh.start_time)}–${formatHM(sh.end_time)})` : 'Off';
};

const lockedError = (weekStart, dk) => {
  const d = noonOf(weekDate(weekStart, dk));
  return `${d.toLocaleDateString([], { weekday: 'long', month: 'numeric', day: 'numeric' })} is today or already past — its schedule can't change.`;
};

// Put one employee on a shift (or off) for one day of a week. Returns the
// fields to save ({ assignments, change_log }), or throws for a locked day.
export const setWeekCell = (week, { employeeId, employeeName, dk, code, by, now = new Date() }) => {
  if (isDayLocked(week.week_start, dk, now)) throw new Error(lockedError(week.week_start, dk));
  const next = normalizeCode(code);
  const before = shiftCodeFor(week, employeeId, dk);
  if (before === next) return null;
  const assignments = JSON.parse(JSON.stringify(week.assignments || {}));
  assignments[employeeId] = { ...(assignments[employeeId] || {}), [dk]: next };
  return {
    assignments,
    change_log: [...(week.change_log || []), {
      at: new Date(now).toISOString(), by: by || '', day: weekDate(week.week_start, dk),
      employee_id: employeeId, employee_name: employeeName || '',
      from: shiftLabel(week, dk, before), to: shiftLabel(week, dk, next),
    }],
  };
};

// Change one day's shifts (times, lunch, add or remove a shift, up to 3).
// People on a removed shift that day go off. Returns { days, assignments,
// default_days, change_log }, or throws for a locked day or a bad shift.
export const setWeekDayShifts = (week, { dk, shifts, by, now = new Date() }) => {
  if (isDayLocked(week.week_start, dk, now)) throw new Error(lockedError(week.week_start, dk));
  const clean = (shifts || []).map(normalizeShift);
  const err = validateShifts(clean);
  if (err) throw new Error(err);
  const before = shiftsOn(week, dk);
  const keys = new Set(clean.map((sh) => sh.key));
  const assignments = JSON.parse(JSON.stringify(week.assignments || {}));
  Object.values(assignments).forEach((row) => { if (row[dk] && row[dk] !== OFF && !keys.has(row[dk])) row[dk] = OFF; });
  const default_days = { ...(week.default_days || {}) };
  if (default_days[dk] && default_days[dk] !== OFF && !keys.has(default_days[dk])) default_days[dk] = OFF;
  const day = weekDate(week.week_start, dk);
  const at = new Date(now).toISOString();
  const log = [];
  SHIFT_KEYS.forEach((k) => {
    const a = before.find((sh) => sh.key === k);
    const b = clean.find((sh) => sh.key === k);
    if (!a && !b) return;
    const fa = a ? `${a.name} ${describeShift(a)}` : 'none';
    const fb = b ? `${b.name} ${describeShift(b)}` : 'removed';
    if (fa !== fb) log.push({ at, by: by || '', day, employee_id: null, employee_name: '', from: fa, to: fb, note: 'Shift hours' });
  });
  return {
    days: { ...(week.days || {}), [dk]: { shifts: clean } },
    assignments,
    default_days,
    change_log: [...(week.change_log || []), ...log],
  };
};

// Copy a schedule's shifts and who works what onto every day of the week
// that hasn't come yet. Returns the fields to save.
export const refillWeekFromSchedule = (week, schedule, { by, now = new Date() } = {}) => {
  const s = normalizeSchedule(schedule);
  const open = DAYS.filter((d) => !isDayLocked(week.week_start, d.key, now)).map((d) => d.key);
  if (!s || !open.length) return null;
  const days = { ...(week.days || {}) };
  const default_days = { ...(week.default_days || {}) };
  const assignments = JSON.parse(JSON.stringify(week.assignments || {}));
  open.forEach((dk) => {
    days[dk] = { shifts: s.shifts.map((sh) => ({ ...sh })) };
    default_days[dk] = s.default_days[dk];
    Object.keys(assignments).forEach((id) => { delete assignments[id][dk]; });
    Object.entries(s.assignments).forEach(([id, row]) => {
      if (row[dk] != null) assignments[id] = { ...(assignments[id] || {}), [dk]: row[dk] };
    });
  });
  Object.keys(assignments).forEach((id) => { if (!Object.keys(assignments[id]).length) delete assignments[id]; });
  return {
    days,
    default_days,
    assignments,
    schedule_id: s.id || week.schedule_id || null,
    schedule_name: s.name || week.schedule_name || '',
    change_log: [...(week.change_log || []), {
      at: new Date(now).toISOString(), by: by || '', day: weekDate(week.week_start, open[0]),
      employee_id: null, employee_name: '', from: '', to: '',
      note: `Reloaded ${open.length === 7 ? 'the whole week' : `${DAYS.find((d) => d.key === open[0]).label}–Sun`} from "${s.name}"`,
    }],
  };
};

// Why a WeekSchedule write must be refused (it changes a day that's today or
// past), or null. Used by the db layer, so no screen can get around it.
export const weekLockViolation = (before, after, now = new Date()) => {
  if (!before) return null;
  if (after.week_start !== before.week_start) return 'A week\'s start date can\'t change.';
  const ids = new Set([...Object.keys(before.assignments || {}), ...Object.keys(after.assignments || {})]);
  const pick = (sh) => SHIFT_FIELDS.map((f) => sh[f]);
  for (const d of DAYS) {
    if (!isDayLocked(before.week_start, d.key, now)) continue;
    const msg = lockedError(before.week_start, d.key);
    if (JSON.stringify(shiftsOn(before, d.key).map(pick)) !== JSON.stringify(shiftsOn(after, d.key).map(pick))) return msg;
    if (shiftCodeFor(before, null, d.key) !== shiftCodeFor(after, null, d.key)) return msg;
    for (const id of ids) {
      if (shiftCodeFor(before, id, d.key) !== shiftCodeFor(after, id, d.key)) return msg;
    }
  }
  const oldLog = before.change_log || [];
  const newLog = after.change_log || [];
  if (newLog.length < oldLog.length || JSON.stringify(newLog.slice(0, oldLog.length)) !== JSON.stringify(oldLog)) return 'The change history can\'t be edited.';
  return null;
};
