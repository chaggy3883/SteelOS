// Checks src/lib/laborAllocation.js against the multi-piece shop scenarios
// (ShopFabrication.jsx open-pieces list). Run: node scripts/verify-labor-allocation.mjs
import {
  allocateLogMinutes, parkedIntervalsFromEvents, unallocatedWaitMinutes, laborMinutes, workerDayTieOut, inspectionWaitMinutes,
  offClockIntervalsFromPunches,
} from '../src/lib/laborAllocation.js';

const T0 = new Date('2026-11-25T07:00:00').getTime();
const at = (min) => new Date(T0 + min * 60000).toISOString();
let failures = 0;
const check = (label, got, want) => {
  const ok = Math.abs(got - want) < 0.011;
  if (!ok) failures += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}: ${got}${ok ? '' : ` (want ${want})`}`);
};
const log = (piece, start, end = null) => ({ id: `log-${piece}`, piece_id: piece, employee_id: 'EMP-101', status: end == null ? 'In_Progress' : 'Complete', start_time: at(start), end_time: end == null ? null : at(end) });
const ev = (piece, type, min) => ({ piece_id: piece, event_type: type, scanned_at: at(min) });
const PIECES = ['A', 'B', 'C', 'D', 'E'];

// (a) Five pieces open together for 60 minutes, then closed.
{
  const logs = PIECES.map((p) => log(p, 0, 60));
  const alloc = PIECES.map((p) => allocateLogMinutes(logs.find((l) => l.piece_id === p), logs, new Map(), at(60)));
  console.log('\n(a) five open for 60 min');
  PIECES.forEach((p, i) => check(`  ${p}`, alloc[i], 12));
  check('  total', alloc.reduce((s, n) => s + n, 0), 60);
  // Scanned a few seconds apart, the total is still the wall-clock 60.
  const staggered = PIECES.map((p, i) => ({ ...log(p, i * 0.25, 60) }));
  const total = PIECES.reduce((s, p) => s + allocateLogMinutes(staggered.find((l) => l.piece_id === p), staggered, new Map(), at(60)), 0);
  check('  staggered scans 15 s apart, total', total, 60);
}

// (b)-(d) Inspection parking.
//   0     A-E scanned, all running
//   30    A, B called for Layout (parked)
//   40    A approved (individually) → rejoins; C called for Layout (parked)
//   45    B + C approved via Approve Selected → rejoin
//   60    all five called for Weld (parked)
//   70    Weld Approve All → every open log closes at 70
{
  const events = [
    ev('A', 'ready_for_inspection', 30), ev('B', 'ready_for_inspection', 30),
    ev('A', 'inspection_pass', 40), ev('C', 'ready_for_inspection', 40),
    ev('B', 'inspection_pass', 45), ev('C', 'inspection_pass', 45),
    ...PIECES.map((p) => ev(p, 'ready_for_inspection', 60)),
    ...PIECES.map((p) => ev(p, 'inspection_pass', 70)),
  ];
  const parked = parkedIntervalsFromEvents(events);
  const logs = PIECES.map((p) => log(p, 0, 70));
  const window = (p, from, to) => {
    // allocation of piece p restricted to [from, to]: difference of cumulative values
    const cum = (end) => allocateLogMinutes({ ...logs.find((l) => l.piece_id === p) }, logs.map((l) => ({ ...l, end_time: at(Math.min(70, end)), status: 'Complete' })), parked, at(end));
    return Math.round((cum(to) - (from > 0 ? cum(from) : 0)) * 100) / 100;
  };
  console.log('\n(b) minute 30-40: A, B parked for Layout; C, D, E working');
  check('  A', window('A', 30, 40), 0);
  check('  B', window('B', 30, 40), 0);
  ['C', 'D', 'E'].forEach((p) => check(`  ${p}`, window(p, 30, 40), 10 / 3));
  console.log('\n(c)/(d) whole run, closed by Weld Approve All at minute 70');
  const want = { A: 6 + 0 + 5 / 3 + 3, B: 6 + 0 + 0 + 3, C: 6 + 10 / 3 + 0 + 3, D: 6 + 10 / 3 + 5 / 3 + 3, E: 6 + 10 / 3 + 5 / 3 + 3 };
  let total = 0;
  PIECES.forEach((p) => { const m = allocateLogMinutes(logs.find((l) => l.piece_id === p), logs, parked, at(70)); total += m; check(`  ${p}`, m, want[p]); });
  check('  total labor (wall clock with someone working = 60)', total, 60);
  check('  unallocated waiting 60-70 (all parked)', unallocatedWaitMinutes(logs, parked, at(0), at(70)), 10);
  check('  A layout wait recorded', inspectionWaitMinutes(events.filter((e) => e.event_type !== 'ready_for_inspection' || e.scanned_at !== at(60)).filter((e) => !(e.event_type === 'inspection_pass' && e.scanned_at === at(70))), 'A'), 10);
}

// Legacy rows fall back to elapsed_minutes; tie-out flags labor over attendance.
{
  console.log('\nconsumers + tie-out');
  check('  legacy row uses elapsed', laborMinutes({ elapsed_minutes: 42 }), 42);
  check('  allocated wins', laborMinutes({ elapsed_minutes: 60, allocated_minutes: 12 }), 12);
  const rows = workerDayTieOut({
    stationLogs: [{ ...log('A', 0, 60), allocated_minutes: 50 }, { ...log('B', 0, 60), id: 'x', elapsed_minutes: 60 }],
    punches: [{ employee_id: 'EMP-101', punch_type: 'Clock_In', punch_time: at(0) }, { employee_id: 'EMP-101', punch_type: 'Clock_Out', punch_time: at(90) }],
  });
  check('  labor minutes summed', rows[0].laborMinutes, 110);
  check('  attendance minutes', rows[0].attendanceMinutes, 90);
  check('  flagged (1 = yes)', rows[0].flagged ? 1 : 0, 1);
}

{
  console.log('\nlunch on the time clock (work schedules)');
  const punch = (type, min) => ({ employee_id: 'e1', punch_type: type, punch_time: at(min) });
  // Two pieces open 0-120; lunch break 60-90 -> 90 working minutes split 2 ways.
  const logs = [log('A', 0, 120), log('B', 0, 120)];
  const off = offClockIntervalsFromPunches([punch('Clock_In', 0), punch('Start_Break', 60), punch('End_Break', 90)]);
  check('  one break interval', off.length, 1);
  check('  A gets 45', allocateLogMinutes(logs[0], logs, new Map(), at(120), undefined, off), 45);
  check('  B gets 45', allocateLogMinutes(logs[1], logs, new Map(), at(120), undefined, off), 45);
  // Lunch by clocking out and back in counts the same.
  const off2 = offClockIntervalsFromPunches([punch('Clock_In', 0), punch('Clock_Out', 60), punch('Clock_In', 90)]);
  check('  clock-out lunch: A gets 45', allocateLogMinutes(logs[0], logs, new Map(), at(120), undefined, off2), 45);
  // Clocked out at 100 and never back: a timer left running to 120 stops counting at 100.
  const off3 = offClockIntervalsFromPunches([punch('Clock_In', 0), punch('Clock_Out', 100)]);
  check('  clocked out at 100, single piece to 120', allocateLogMinutes(log('A', 0, 120), [log('A', 0, 120)], new Map(), at(120), undefined, off3), 100);
  // No punches (shop not on the time clock): unchanged.
  check('  no punches = no change', allocateLogMinutes(logs[0], logs, new Map(), at(120), undefined, offClockIntervalsFromPunches([])), 60);
}

console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
