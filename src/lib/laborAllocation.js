// Shop labor time that can't double count.
//
// A worker can have several pieces open at once (ShopFabrication.jsx's
// open-pieces list). Each open piece has its own station_logs row, and each
// row keeps its raw wall-clock length in elapsed_minutes (audit). The labor
// minutes a piece actually gets are in allocated_minutes: sweep the worker's
// timeline, and in any stretch where the worker has k open pieces that are
// not parked, each of them gets 1/k of that stretch. A piece is PARKED while
// it waits in the Inspector Queue (piece_timing_events ready_for_inspection →
// the next inspection_pass / inspection_fail): it gets nothing while it waits.
// A stretch where every open piece is parked is waiting time, not labor.
// A stretch where the WORKER is off the clock (a lunch or break punched on
// the time clock, or clocked out) is nobody's labor either — offClock below.
//
// Pure — no app imports — so scripts/verify-labor-allocation.mjs can run it
// in Node.

const toMs = (v) => {
  if (v == null || v === '') return null;
  const n = typeof v === 'number' ? v : new Date(v).getTime();
  return Number.isFinite(n) ? n : null;
};
const round2 = (n) => Math.round(n * 100) / 100;

// The minutes a station_logs row counts for in hours/KPIs: allocated_minutes
// when it was computed, else (legacy rows) the raw elapsed_minutes.
export function laborMinutes(log) {
  const allocated = Number(log?.allocated_minutes);
  if (log?.allocated_minutes != null && log.allocated_minutes !== '' && Number.isFinite(allocated)) return allocated;
  return Number(log?.elapsed_minutes) || 0;
}

// pieceId -> [{ start, end }] (ms; end null = still waiting) from
// piece_timing_events. Each ready_for_inspection opens a wait; the next
// inspection_pass / inspection_fail for that piece closes it.
export function parkedIntervalsFromEvents(events) {
  const byPiece = new Map();
  [...(events || [])]
    .filter((e) => e && e.piece_id && toMs(e.scanned_at) != null)
    .sort((a, b) => toMs(a.scanned_at) - toMs(b.scanned_at))
    .forEach((e) => {
      const list = byPiece.get(e.piece_id) || [];
      const at = toMs(e.scanned_at);
      const open = list.length && list[list.length - 1].end == null ? list[list.length - 1] : null;
      if (e.event_type === 'ready_for_inspection') {
        if (!open) list.push({ start: at, end: null });
      } else if (e.event_type === 'inspection_pass' || e.event_type === 'inspection_fail') {
        if (open) open.end = at;
      }
      byPiece.set(e.piece_id, list);
    });
  return byPiece;
}

// The worker's off-the-clock stretches from their attendance_punches:
// Start_Break → End_Break, and Clock_Out → their next Clock_In (end null =
// not back yet). [{ start, end }] in ms. A worker with no punches has none,
// so a shop that doesn't use the time clock is unaffected.
export function offClockIntervalsFromPunches(punches) {
  const out = [];
  let breakAt = null;
  let outAt = null;
  [...(punches || [])]
    .filter((p) => p && toMs(p.punch_time) != null)
    .sort((a, b) => toMs(a.punch_time) - toMs(b.punch_time))
    .forEach((p) => {
      const t = toMs(p.punch_time);
      if (p.punch_type === 'Start_Break' && breakAt == null && outAt == null) breakAt = t;
      else if (p.punch_type === 'End_Break' && breakAt != null) { out.push({ start: breakAt, end: t }); breakAt = null; }
      else if (p.punch_type === 'Clock_Out' && outAt == null) {
        if (breakAt != null) { out.push({ start: breakAt, end: t }); breakAt = null; }
        outAt = t;
      } else if (p.punch_type === 'Clock_In' && outAt != null) { out.push({ start: outAt, end: t }); outAt = null; }
    });
  if (breakAt != null) out.push({ start: breakAt, end: null });
  if (outAt != null) out.push({ start: outAt, end: null });
  return out;
}

const isOffClockAt = (offClock, t) => (offClock || []).some((w) => w.start <= t && (w.end == null || t < w.end));

const isParkedAt = (parkedByPiece, pieceId, t) => (parkedByPiece?.get(pieceId) || [])
  .some((w) => w.start <= t && (w.end == null || t < w.end));

// Interval of a log in ms. An open log runs to "infinity" (it's still open);
// endOverrides lets a caller close several logs at once (shift-end, final
// weld approval) and have each see the others' new end times.
const logSpan = (log, endOverrides) => {
  const start = toMs(log.start_time);
  const override = endOverrides?.get?.(log.id);
  const end = override != null ? override : (log.status === 'In_Progress' ? null : toMs(log.end_time));
  return { start, end: end == null ? Infinity : end };
};

// Allocated minutes for one log over [log.start_time, endMs].
// workerLogs: every station_logs row for the same worker that could overlap
// (the log itself included). parkedByPiece: parkedIntervalsFromEvents(...).
// offClock: offClockIntervalsFromPunches(the worker's punches) — no piece
// gets labor while the worker is on lunch, on break or clocked out.
export function allocateLogMinutes(log, workerLogs, parkedByPiece, endMs, endOverrides, offClock = []) {
  const from = toMs(log.start_time);
  const to = toMs(endMs);
  if (from == null || to == null || to <= from) return 0;
  const spans = (workerLogs || [])
    .filter((l) => l && toMs(l.start_time) != null)
    .map((l) => ({ log: l, ...logSpan(l, endOverrides) }))
    .filter((s) => s.start < to && s.end > from);
  if (!spans.some((s) => s.log.id === log.id)) spans.push({ log, start: from, end: to });

  const cuts = new Set([from, to]);
  spans.forEach((s) => { if (s.start > from && s.start < to) cuts.add(s.start); if (s.end > from && s.end < to) cuts.add(s.end); });
  spans.forEach((s) => (parkedByPiece?.get(s.log.piece_id) || []).forEach((w) => {
    if (w.start > from && w.start < to) cuts.add(w.start);
    if (w.end != null && w.end > from && w.end < to) cuts.add(w.end);
  }));
  (offClock || []).forEach((w) => {
    if (w.start > from && w.start < to) cuts.add(w.start);
    if (w.end != null && w.end > from && w.end < to) cuts.add(w.end);
  });
  const points = [...cuts].sort((a, b) => a - b);

  let ms = 0;
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    const mid = a + (b - a) / 2;
    if (isOffClockAt(offClock, mid)) continue;
    const active = spans.filter((s) => s.start <= mid && mid < s.end && !isParkedAt(parkedByPiece, s.log.piece_id, mid));
    if (active.some((s) => s.log.id === log.id)) ms += (b - a) / active.length;
  }
  return round2(ms / 60000);
}

// Minutes a piece spent waiting for its latest inspection (request → result,
// or → untilMs when still waiting).
export function inspectionWaitMinutes(events, pieceId, untilMs) {
  const waits = parkedIntervalsFromEvents((events || []).filter((e) => e.piece_id === pieceId)).get(pieceId) || [];
  const last = waits[waits.length - 1];
  if (!last) return null;
  const end = last.end ?? toMs(untilMs) ?? Date.now();
  return round2(Math.max(0, end - last.start) / 60000);
}

// Waiting time no piece is charged for: stretches where the worker had open
// pieces but every one of them was parked. Over [fromMs, toMs].
export function unallocatedWaitMinutes(workerLogs, parkedByPiece, fromMs, toMs_) {
  const from = toMs(fromMs);
  const to = toMs(toMs_);
  if (from == null || to == null || to <= from) return 0;
  const spans = (workerLogs || []).map((l) => ({ log: l, ...logSpan(l) })).filter((s) => s.start != null && s.start < to && s.end > from);
  const cuts = new Set([from, to]);
  spans.forEach((s) => {
    [s.start, s.end].forEach((t) => { if (t > from && t < to) cuts.add(t); });
    (parkedByPiece?.get(s.log.piece_id) || []).forEach((w) => [w.start, w.end].forEach((t) => { if (t != null && t > from && t < to) cuts.add(t); }));
  });
  const points = [...cuts].sort((a, b) => a - b);
  let ms = 0;
  for (let i = 0; i < points.length - 1; i += 1) {
    const mid = points[i] + (points[i + 1] - points[i]) / 2;
    const open = spans.filter((s) => s.start <= mid && mid < s.end);
    if (open.length && open.every((s) => isParkedAt(parkedByPiece, s.log.piece_id, mid))) ms += points[i + 1] - points[i];
  }
  return round2(ms / 60000);
}

const dayKey = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// Attendance minutes per day for one employee's punches: Clock_In→Clock_Out
// pairs minus Start_Break→End_Break; a day with no usable pair falls back to
// the punches' total_regular_minutes + total_overtime_minutes.
export function attendanceMinutesByDay(punches) {
  const byDay = new Map();
  const sorted = [...(punches || [])].filter((p) => toMs(p.punch_time) != null).sort((a, b) => toMs(a.punch_time) - toMs(b.punch_time));
  const days = new Map();
  sorted.forEach((p) => { const k = dayKey(toMs(p.punch_time)); if (!days.has(k)) days.set(k, []); days.get(k).push(p); });
  days.forEach((list, k) => {
    let worked = 0; let inAt = null; let breakAt = null; let paired = false;
    list.forEach((p) => {
      const t = toMs(p.punch_time);
      if (p.punch_type === 'Clock_In') inAt = t;
      else if (p.punch_type === 'Clock_Out' && inAt != null) { worked += t - inAt; inAt = null; paired = true; }
      else if (p.punch_type === 'Start_Break') breakAt = t;
      else if (p.punch_type === 'End_Break' && breakAt != null) { worked -= t - breakAt; breakAt = null; }
    });
    const fallback = list.reduce((s, p) => s + (Number(p.total_regular_minutes) || 0) + (Number(p.total_overtime_minutes) || 0), 0) * 60000;
    byDay.set(k, round2(Math.max(0, paired ? worked : fallback) / 60000));
  });
  return byDay;
}

// Report-only tie-out: per worker per day, labor minutes on station_logs vs
// attendance minutes. A row is flagged when labor exceeds attendance (or
// there's labor with no attendance at all). employeeKeyFor(log) maps a log's
// employee_id (the typed tablet ID) to the attendance employee_id.
export function workerDayTieOut({ stationLogs, punches, employeeKeyFor = (log) => log.employee_id, toleranceMinutes = 1 }) {
  const labor = new Map(); // key -> { employeeKey, day, minutes, logs }
  (stationLogs || []).forEach((log) => {
    if (log.status === 'In_Progress') return;
    const start = toMs(log.start_time);
    if (start == null || !log.employee_id) return;
    const employeeKey = employeeKeyFor(log);
    const day = dayKey(start);
    const k = `${employeeKey}|${day}`;
    const row = labor.get(k) || { employeeKey, employeeId: log.employee_id, day, laborMinutes: 0, logCount: 0 };
    row.laborMinutes += laborMinutes(log);
    row.logCount += 1;
    labor.set(k, row);
  });
  const punchesByEmployee = new Map();
  (punches || []).forEach((p) => { if (!punchesByEmployee.has(p.employee_id)) punchesByEmployee.set(p.employee_id, []); punchesByEmployee.get(p.employee_id).push(p); });
  const attendance = new Map();
  punchesByEmployee.forEach((list, emp) => attendanceMinutesByDay(list).forEach((m, day) => attendance.set(`${emp}|${day}`, m)));
  return [...labor.values()].map((row) => {
    const attendanceMinutes = attendance.get(`${row.employeeKey}|${row.day}`) ?? null;
    const laborRounded = round2(row.laborMinutes);
    return {
      ...row,
      laborMinutes: laborRounded,
      attendanceMinutes,
      overMinutes: attendanceMinutes == null ? laborRounded : round2(Math.max(0, laborRounded - attendanceMinutes)),
      flagged: attendanceMinutes == null ? laborRounded > 0 : laborRounded > attendanceMinutes + toleranceMinutes,
    };
  }).sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : String(a.employeeId).localeCompare(String(b.employeeId))));
}
