// Closing station_logs rows with their labor share (allocated_minutes) —
// the one place a shop timer stops, so every close path (Complete, Pause,
// the shift-end fail-safe, final weld approval, the Command Center clock)
// charges a piece only its share of the worker's time. See
// src/lib/laborAllocation.js for the math.
import { db } from '@/api/apiClient';
import { allocateLogMinutes, parkedIntervalsFromEvents, offClockIntervalsFromPunches } from '@/lib/laborAllocation';

const ms = (iso) => new Date(iso).getTime();

// Closes `logs` (station_logs rows) as `status` ('Complete' | 'Paused').
//   endIso       — when they stop (default now); or
//   endTimes     — Map(logId -> iso) when each stops at its own time (shift end).
//   autoPaused   — the shift-end fail-safe flag.
//   elapsedFloor — the minimum raw elapsed_minutes (1 for a worker's own
//                  close, 0 for the fail-safe, matching the old behavior).
// Returns the updated rows (same order).
export async function closeStationLogs(logs, { status, endIso, endTimes, autoPaused = false, elapsedFloor = 1, knownLogs = [] } = {}) {
  const closing = (logs || []).filter(Boolean);
  if (!closing.length) return [];
  const nowIso = new Date().toISOString();
  const endFor = (log) => endTimes?.get(log.id) || endIso || nowIso;
  const endOverrides = new Map(closing.map((l) => [l.id, ms(endFor(l))]));

  // Everything each worker had that could overlap, and the inspection waits
  // of those pieces (parked time gets no labor).
  const workers = [...new Set(closing.map((l) => l.employee_id || ''))];
  const workerLogs = new Map();
  await Promise.all(workers.map(async (emp) => {
    const fromDb = emp ? await db.entities.station_logs.filter({ employee_id: emp }, '-created_date', 2000).catch(() => []) : [];
    const merged = new Map();
    [...knownLogs.filter((l) => (l.employee_id || '') === emp), ...fromDb, ...closing.filter((l) => (l.employee_id || '') === emp)]
      .forEach((l) => merged.set(l.id, { ...merged.get(l.id), ...l }));
    workerLogs.set(emp, [...merged.values()]);
  }));
  const earliest = Math.min(...closing.map((l) => ms(l.start_time)).filter(Number.isFinite));
  const latest = Math.max(...[...endOverrides.values()]);
  const overlapping = [...workerLogs.values()].flat().filter((l) => {
    const s = ms(l.start_time);
    const e = l.status === 'In_Progress' || !l.end_time ? Infinity : ms(l.end_time);
    return s < latest && e > earliest;
  });
  const pieceIds = [...new Set(overlapping.map((l) => l.piece_id))];
  const eventLists = await Promise.all(pieceIds.map((id) => db.entities.piece_timing_events.filter({ piece_id: id }, 'scanned_at', 2000).catch(() => [])));
  const parked = parkedIntervalsFromEvents(eventLists.flat());

  // Each worker's lunches, breaks and clocked-out time from the time clock
  // (the tablet's typed ID is the employee number, sometimes "EMP-n").
  const offClockByWorker = new Map();
  const typedIds = workers.filter(Boolean);
  if (typedIds.length) {
    const employees = await db.entities.employees.list('-created_date', 5000).catch(() => []);
    const byNumber = new Map();
    employees.forEach((e) => {
      const n = String(e.employee_number || '').trim();
      if (n) { byNumber.set(n, e); byNumber.set(`EMP-${n}`, e); }
    });
    await Promise.all(typedIds.map(async (typed) => {
      const employee = byNumber.get(String(typed).trim());
      if (!employee) return;
      const punches = await db.entities.attendance_punches.filter({ employee_id: employee.id }, '-punch_time', 2000).catch(() => []);
      offClockByWorker.set(typed, offClockIntervalsFromPunches(punches));
    }));
  }

  const updates = closing.map((log) => {
    const end = endFor(log);
    const raw = Math.round((ms(end) - ms(log.start_time)) / 60000);
    const elapsed_minutes = Math.max(elapsedFloor, Number.isFinite(raw) ? raw : 0);
    const allocated_minutes = allocateLogMinutes(log, workerLogs.get(log.employee_id || '') || [log], parked, end, endOverrides, offClockByWorker.get(log.employee_id || '') || []);
    return { log, data: { status, end_time: end, elapsed_minutes, allocated_minutes, auto_paused: !!autoPaused } };
  });
  // One at a time — the local data layer writes the whole table per update.
  const out = [];
  for (const u of updates) {
    out.push(await db.entities.station_logs.update(u.log.id, u.data));
  }
  return out;
}
