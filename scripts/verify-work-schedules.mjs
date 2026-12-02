// node scripts/verify-work-schedules.mjs — checks src/lib/workSchedules.js
import assert from 'node:assert/strict';
import { evaluateDay, lateMinutesFor, shiftEndFor, daySchedule, attendanceExceptions, summarizeExceptions, validateSchedule, describeSchedule, normalizeSchedule } from '../src/lib/workSchedules.js';

const sched = { id: 's1', name: 'Shop', work_days: ['mon', 'tue', 'wed', 'thu', 'fri'], start_time: '06:00', end_time: '16:30', lunch_start: '11:30', lunch_minutes: 30, lunch_punch_required: true, grace_minutes: 5, is_default: true };
const at = (hm, day = '2026-11-30') => new Date(`${day}T${hm}:00`).toISOString(); // a Monday
const p = (type, hm, day) => ({ employee_id: 'e1', punch_type: type, punch_time: at(hm, day) });

// On time, normal lunch with breaks, full day.
let r = evaluateDay(sched, [p('Clock_In', '05:58'), p('Start_Break', '11:31'), p('End_Break', '12:00'), p('Clock_Out', '16:31')]);
assert.deepEqual(r.flags, []); assert.equal(r.lunchTakenMinutes, 29);
// Late 12 min, lunch by clock-out/clock-in 45 min, left 20 min early.
r = evaluateDay(sched, [p('Clock_In', '06:12'), p('Clock_Out', '11:30'), p('Clock_In', '12:15'), p('Clock_Out', '16:10')]);
assert.deepEqual(r.flags, ['late', 'long_lunch', 'early_out']);
assert.equal(r.lateMinutes, 12); assert.equal(r.lunchOverMinutes, 15); assert.equal(r.earlyOutMinutes, 20);
// Within grace: 06:05 isn't late.
assert.equal(lateMinutesFor(sched, at('06:05')), 0);
assert.equal(lateMinutesFor(sched, at('06:06')), 6);
// Saturday: no scheduled shift.
assert.equal(lateMinutesFor(sched, at('09:00', '2026-12-05')), null);
// Worked through lunch with no punch.
r = evaluateDay(sched, [p('Clock_In', '06:00'), p('Clock_Out', '16:30')]);
assert.deepEqual(r.flags, ['missed_lunch']);
// Day still in progress before lunch ends: not missed yet.
r = evaluateDay(sched, [p('Clock_In', '06:00')], new Date(at('11:45')));
assert.deepEqual(r.flags, []);
// Break, then clocked out from the break: day ended, no lunch gap pairing.
r = evaluateDay(sched, [p('Clock_In', '06:00'), p('Start_Break', '11:30'), p('Clock_Out', '12:30')]);
assert.equal(r.lastOut, at('12:30')); assert.ok(r.flags.includes('early_out'));
// Snapshot on the clock-in wins over today's schedule.
r = evaluateDay({ ...sched, start_time: '07:00' }, [{ ...p('Clock_In', '06:30'), schedule_snapshot: sched }, p('Start_Break', '11:30'), p('End_Break', '12:00'), p('Clock_Out', '16:30')]);
assert.equal(r.lateMinutes, 30);
// Shift end from schedule, fallback 5 PM, never before start.
assert.equal(shiftEndFor(sched, at('06:00')).toISOString(), at('16:30'));
assert.equal(shiftEndFor(null, at('06:00')).toISOString(), at('17:00'));
assert.equal(shiftEndFor(null, at('18:00')).toISOString(), at('18:00'));
// Overnight shift ends next day.
const night = { ...sched, start_time: '22:00', end_time: '06:30' };
assert.equal(shiftEndFor(night, at('22:00')).toISOString(), at('06:30', '2026-12-01'));
// A schedule saved before shifts existed still works (one shift, its days).
const legacy = normalizeSchedule(sched);
assert.equal(legacy.is_active, true); assert.equal(legacy.shifts.length, 1); assert.equal(legacy.default_days.mon, '1'); assert.equal(legacy.default_days.sat, 'off');
assert.equal(daySchedule({ employee: { id: 'e1' }, date: at('09:00'), schedules: [sched] }).start_time, '06:00');
assert.equal(daySchedule({ employee: { id: 'e1' }, date: at('09:00', '2026-12-05'), schedules: [sched] }), null);
assert.equal(daySchedule({ employee: {}, date: at('09:00'), schedules: [{ ...sched, is_default: false }] }), null);
// Report grouping.
const rows = attendanceExceptions({ punches: [p('Clock_In', '06:20'), p('Clock_Out', '16:30'), p('Clock_In', '06:00', '2026-12-01'), p('Start_Break', '11:30', '2026-12-01'), p('End_Break', '12:00', '2026-12-01'), p('Clock_Out', '16:30', '2026-12-01')], employees: [{ id: 'e1', full_name: 'A' }], schedules: [sched], from: '2026-11-30T12:00:00', to: '2026-12-01T12:00:00' });
assert.equal(rows.length, 2); assert.equal(rows[0].date, '2026-12-01');
const sum = summarizeExceptions(rows);
assert.equal(sum[0].lateDays, 1); assert.equal(sum[0].lateMinutes, 20); assert.equal(sum[0].missedLunch, 1);
assert.equal(validateSchedule({ ...legacy, name: '' }), 'Give the schedule a name.');
assert.equal(validateSchedule(legacy), null);
assert.equal(describeSchedule({ ...sched }), 'Mon–Fri 6:00 AM – 4:30 PM, lunch 11:30 AM (30 min)');
console.log('work schedule checks passed');

// Payroll: unpunched lunch comes out of paid time only when the schedule says so.
{
  const { computeOvertimeForClockOut } = await import('../src/lib/attendanceMath.js');
  const { unpunchedLunchDeduction, scheduledLunchDeduction, scheduleSnapshot } = await import('../src/lib/workSchedules.js');
  const on = { ...sched, auto_deduct_lunch: true };
  const day = '2026-11-30';
  const withSnap = (s) => [{ ...p('Clock_In', '06:00', day), schedule_snapshot: scheduleSnapshot(s) }];
  // Worked 6:00-16:30 with no lunch punch: 630 min, minus 30 when on.
  let r = computeOvertimeForClockOut('e1', at('16:30', day), withSnap(on));
  assert.equal(r.lunch_deducted_minutes, 30); assert.equal(r.total_regular_minutes + r.total_overtime_minutes, 600);
  r = computeOvertimeForClockOut('e1', at('16:30', day), withSnap(sched));
  assert.equal(r.lunch_deducted_minutes, 0); assert.equal(r.total_regular_minutes + r.total_overtime_minutes, 630);
  // Took a punched lunch: nothing extra deducted (the break already is).
  r = computeOvertimeForClockOut('e1', at('16:30', day), [...withSnap(on), p('Start_Break', '11:30', day), p('End_Break', '12:00', day)]);
  assert.equal(r.lunch_deducted_minutes, 0); assert.equal(r.total_regular_minutes + r.total_overtime_minutes, 600);
  // Left before lunch ended: no deduction.
  assert.equal(unpunchedLunchDeduction('e1', at('06:00', day), at('11:40', day), withSnap(on)), 0);
  // Time entries.
  assert.equal(scheduledLunchDeduction(on, `${day}T06:00`, `${day}T16:30`), 30);
  assert.equal(scheduledLunchDeduction(sched, `${day}T06:00`, `${day}T16:30`), 0);
  assert.equal(scheduledLunchDeduction(on, `${day}T13:00`, `${day}T16:30`), 0);
  console.log('payroll lunch checks passed');
}

{
  const { scheduledDaysWithoutPunches } = await import('../src/lib/workSchedules.js');
  // Mon 11/30 – Sun 12/6, punched only Monday, "now" Thursday noon → Tue, Wed, Thu missing.
  const missing = scheduledDaysWithoutPunches({ employee: { id: 'e1' }, schedules: [sched], punches: [p('Clock_In', '06:00')], from: '2026-11-30T00:00:00', to: '2026-12-06T00:00:00', now: new Date('2026-12-03T12:00:00') });
  assert.deepEqual(missing, ['2026-12-01', '2026-12-02', '2026-12-03']);
  console.log('no-show checks passed');
}

// Weekly schedules: up to 3 shifts, one active schedule, a copy per week,
// days today and earlier locked, every change logged.
{
  const ws = await import('../src/lib/workSchedules.js');
  const shift1 = { ...ws.emptyShift('1') };
  const shift2 = { ...ws.emptyShift('2') };
  const shift3 = { ...ws.emptyShift('3') }; // 11 PM – 7:30 AM
  const normal = { id: 'n', name: 'Normal', is_active: true, shifts: [shift1, shift2, shift3],
    default_days: { mon: '1', tue: '1', wed: '1', thu: '1', fri: '1', sat: 'off', sun: 'off' },
    assignments: { e2: { mon: '2', tue: '2', wed: '2', thu: '2', fri: '2' }, e3: { mon: '3', tue: '3', wed: '3', thu: '3', fri: '3' } } };
  const summer = { id: 's', name: 'Summer', is_active: false, shifts: [{ ...shift1, start_time: '05:00', end_time: '15:30' }], default_days: { mon: '1', tue: '1', wed: '1', thu: '1', fri: '1' }, assignments: {} };
  assert.equal(ws.activeSchedule([summer, normal]).id, 'n');
  assert.equal(ws.validateShifts([shift1, shift2, shift3, { ...shift1 }]), 'Up to 3 shifts a day.');
  assert.equal(ws.weekStartKey(new Date('2026-12-06T12:00:00')), '2026-11-30'); // Sunday → that Monday
  assert.equal(ws.weekStartKey(new Date('2026-11-30T12:00:00')), '2026-11-30');

  const week = { id: 'w', ...ws.buildWeek(normal, '2026-11-30'), created_date: '2026-11-29T10:00:00Z' };
  const ctx = { weeks: [week], schedules: [normal, summer] };
  const mon = new Date('2026-11-30T12:00:00');
  assert.equal(ws.daySchedule({ employee: { id: 'e1' }, date: mon, ...ctx }).name, '1st Shift');
  assert.equal(ws.daySchedule({ employee: { id: 'e2' }, date: mon, ...ctx }).start_time, '15:00');
  assert.equal(ws.daySchedule({ employee: { id: 'e1' }, date: new Date('2026-12-05T12:00:00'), ...ctx }), null);
  // The week decides, not the active schedule: switching active doesn't change a made week.
  const switched = [{ ...normal, is_active: false }, { ...summer, is_active: true }];
  assert.equal(ws.daySchedule({ employee: { id: 'e1' }, date: mon, weeks: [week], schedules: switched }).start_time, '06:00');
  // A week with no record falls back to the active schedule.
  assert.equal(ws.daySchedule({ employee: { id: 'e1' }, date: new Date('2026-12-07T12:00:00'), weeks: [week], schedules: switched }).start_time, '05:00');

  // Wednesday noon: Mon–Wed locked, Thu–Sun open.
  const now = new Date('2026-12-02T12:00:00');
  assert.equal(ws.isDayLocked('2026-11-30', 'wed', now), true);
  assert.equal(ws.isDayLocked('2026-11-30', 'thu', now), false);
  assert.throws(() => ws.setWeekCell(week, { employeeId: 'e1', dk: 'wed', code: '2', by: 'HR', now }), /can.t change/);
  const patch = ws.setWeekCell(week, { employeeId: 'e1', employeeName: 'A', dk: 'thu', code: '2', by: 'HR', now });
  assert.equal(patch.change_log.length, 1);
  assert.equal(patch.change_log[0].day, '2026-12-03');
  assert.match(patch.change_log[0].from, /^1st Shift/); assert.match(patch.change_log[0].to, /^2nd Shift/);
  const week2 = { ...week, ...patch };
  assert.equal(ws.shiftCodeFor(week2, 'e1', 'thu'), '2');
  assert.equal(ws.weekLockViolation(week, week2, now), null);
  // The db refuses a change to a locked day, a shift-hours change on one, or an edited history.
  const bad = { ...week2, assignments: { ...week2.assignments, e1: { ...week2.assignments.e1, tue: 'off' } } };
  assert.match(ws.weekLockViolation(week2, bad, now), /can.t change/);
  const badHours = { ...week2, days: { ...week2.days, mon: { shifts: [{ ...shift1, start_time: '07:00' }, shift2, shift3] } } };
  assert.match(ws.weekLockViolation(week2, badHours, now), /can.t change/);
  assert.match(ws.weekLockViolation(week2, { ...week2, change_log: [] }, now), /history/);
  // Changing Friday's hours is fine and logged; people on a removed shift go off.
  const dayPatch = ws.setWeekDayShifts(week2, { dk: 'fri', shifts: [{ ...shift1, end_time: '14:30' }], by: 'HR', now });
  assert.equal(dayPatch.assignments.e2.fri, 'off');
  assert.equal(ws.weekLockViolation(week2, { ...week2, ...dayPatch }, now), null);
  assert.ok(dayPatch.change_log.some((c) => c.note === 'Shift hours' && c.to === 'removed'));
  // Reload from another schedule changes only open days.
  const week3 = { ...week2, ...ws.refillWeekFromSchedule(week2, summer, { by: 'HR', now }) };
  assert.equal(ws.weekLockViolation(week2, week3, now), null);
  assert.equal(ws.shiftsOn(week3, 'thu')[0].start_time, '05:00');
  assert.equal(ws.shiftsOn(week3, 'mon')[0].start_time, '06:00');
  assert.equal(ws.shiftCodeFor(week3, 'e2', 'mon'), '2');
  assert.equal(ws.shiftCodeFor(week3, 'e2', 'thu'), '1');

  // 3rd shift crosses midnight: the whole shift is Monday's.
  const q = (type, iso) => ({ employee_id: 'e3', punch_type: type, punch_time: new Date(iso).toISOString() });
  const night = [q('Clock_In', '2026-11-30T23:10:00'), q('Clock_Out', '2026-12-01T03:00:00'), q('Clock_In', '2026-12-01T03:30:00'), q('Clock_Out', '2026-12-01T07:30:00')];
  assert.deepEqual([...ws.groupPunchesByShiftDay(night).keys()], ['e3|2026-11-30']);
  const rows3 = ws.attendanceExceptions({ punches: night, employees: [{ id: 'e3' }], ...ctx, from: '2026-11-30T00:00:00', to: '2026-12-01T00:00:00', now });
  assert.equal(rows3.length, 1); assert.equal(rows3[0].shiftName, '3rd Shift');
  assert.deepEqual(rows3[0].flags, ['late']); assert.equal(rows3[0].lateMinutes, 10); assert.equal(rows3[0].lunchTakenMinutes, 30);
  // Shift end for 3rd-shift work started at 1 AM is 7:30 AM that morning.
  assert.equal(ws.shiftEndAt({ employee: { id: 'e3' }, ...ctx }, new Date('2026-12-01T01:00:00')).getTime(), new Date('2026-12-01T07:30:00').getTime());
  assert.equal(ws.shiftEndAt({ employee: { id: 'e1' }, ...ctx }, new Date('2026-12-01T09:00:00')).getTime(), new Date('2026-12-01T16:30:00').getTime());
  // The shift running now.
  assert.equal(ws.shiftNameAt(ctx, new Date('2026-12-01T02:00:00')), '3rd Shift');
  assert.equal(ws.shiftNameAt(ctx, new Date('2026-12-01T10:00:00')), '1st Shift');
  assert.equal(ws.shiftNameAt(ctx, new Date('2026-12-01T20:00:00')), '2nd Shift');
  // No-shows: only shifts that have started.
  const ns = ws.scheduledDaysWithoutPunches({ employee: { id: 'e1' }, ...ctx, punches: [], from: '2026-11-30T00:00:00', to: '2026-12-06T00:00:00', now: new Date('2026-12-02T05:00:00') });
  assert.deepEqual(ns, ['2026-11-30', '2026-12-01']);
  // Payroll lunch deduction follows a 3rd shift across midnight.
  const snap = ws.scheduleSnapshot({ ...ws.daySchedule({ employee: { id: 'e3' }, date: mon, ...ctx }), auto_deduct_lunch: true });
  const nightNoLunch = [{ ...q('Clock_In', '2026-11-30T23:00:00'), schedule_snapshot: snap }];
  const out = new Date('2026-12-01T07:30:00').toISOString();
  assert.equal(ws.unpunchedLunchDeduction('e3', nightNoLunch[0].punch_time, out, nightNoLunch), 30);
  const nightLunch = [...nightNoLunch, q('Start_Break', '2026-12-01T03:00:00'), q('End_Break', '2026-12-01T03:30:00')];
  assert.equal(ws.unpunchedLunchDeduction('e3', nightNoLunch[0].punch_time, out, nightLunch), 0);
  console.log('weekly schedule checks passed');
}
