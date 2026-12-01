// node scripts/verify-work-schedules.mjs — checks src/lib/workSchedules.js
import assert from 'node:assert/strict';
import { evaluateDay, lateMinutesFor, shiftEndFor, scheduleForEmployee, attendanceExceptions, summarizeExceptions, validateSchedule, describeSchedule } from '../src/lib/workSchedules.js';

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
// Employee's own schedule, else company default.
assert.equal(scheduleForEmployee({ work_schedule_id: 's2' }, [sched, { id: 's2' }]).id, 's2');
assert.equal(scheduleForEmployee({ work_schedule_id: 'gone' }, [sched]).id, 's1');
assert.equal(scheduleForEmployee({}, [{ id: 'x' }]), null);
// Report grouping.
const rows = attendanceExceptions({ punches: [p('Clock_In', '06:20'), p('Clock_Out', '16:30'), p('Clock_In', '06:00', '2026-12-01'), p('Start_Break', '11:30', '2026-12-01'), p('End_Break', '12:00', '2026-12-01'), p('Clock_Out', '16:30', '2026-12-01')], employees: [{ id: 'e1', full_name: 'A' }], schedules: [sched], from: '2026-11-30T12:00:00', to: '2026-12-01T12:00:00' });
assert.equal(rows.length, 2); assert.equal(rows[0].date, '2026-12-01');
const sum = summarizeExceptions(rows);
assert.equal(sum[0].lateDays, 1); assert.equal(sum[0].lateMinutes, 20); assert.equal(sum[0].missedLunch, 1);
assert.equal(validateSchedule({ ...sched, name: '' }), 'Give the schedule a name.');
assert.equal(validateSchedule(sched), null);
assert.equal(describeSchedule(sched), 'Mon–Fri 6:00 AM – 4:30 PM, lunch 11:30 AM (30 min)');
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
