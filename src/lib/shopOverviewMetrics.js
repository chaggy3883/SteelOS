// Shop Management & Operations → Overview: the shop tracking dashboard's
// numbers. Pure (no db, no React) so scripts/verify-shop-overview.mjs can
// check it in Node.
//
// Sources: piece_timing_events (every scan), qa_inspections (Layout / Weld
// inspections), ncr_records (non-conformance reports), station_logs (which
// stations a piece has finished), pieces + projects.

export const WINDOWS = [
  { key: 'day', label: '1 Day', days: 1 },
  { key: '3day', label: '3 Day', days: 3 },
  { key: '7day', label: '7 Day', days: 7 },
  { key: 'month', label: 'Month', days: 30 },
];

// A "scan" is a station / tag scan on the floor. Pairs that the same scan
// writes twice (station clock start + complete, inspection results) aren't
// counted again here — inspections have their own card.
export const SCAN_EVENT_TYPES = ['arrived', 'start_work', 'start', 'scan_generic', 'received', 'kitted', 'galv_sent', 'galv_returned'];
const EVENT_GROUP_LABEL = { received: 'Received / Jobsite', kitted: 'Kitted', galv_sent: 'Sent to galvanizer', galv_returned: 'Back from galvanizer' };

export const NCR_CATEGORY_LABEL = {
  weld: 'Weld', dimension: 'Dimensions', finish: 'Finish / Paint', material: 'Material', assembly: 'Assembly', other: 'Other',
};
const STAGE_LABEL = { '1_Layout': 'Layout', '2_Weld': 'Weld' };

const toMs = (v) => {
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : null;
};

// Start of the window: midnight `days - 1` days before `now` (1 Day = today).
export function windowStart(days, now = new Date()) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - (days - 1));
  return d.getTime();
}

const inWindow = (iso, days, now) => {
  const t = toMs(iso);
  return t != null && t >= windowStart(days, now) && t <= new Date(now).getTime();
};

const isScan = (e) => SCAN_EVENT_TYPES.includes(e?.event_type);

// Employee lookup for a scan's scanned_by / an inspector_id: typed number
// ("101", "EMP-101"), employee id, or a name.
export function employeeResolver(employees = []) {
  const map = new Map();
  employees.forEach((e) => {
    const n = String(e.employee_number || '').trim();
    if (n) { map.set(n.toLowerCase(), e); map.set(`emp-${n}`.toLowerCase(), e); }
    if (e.id) map.set(String(e.id).toLowerCase(), e);
    if (e.full_name) map.set(String(e.full_name).toLowerCase(), e);
  });
  return (key) => {
    const k = String(key || '').trim();
    if (!k) return { key: 'unknown', name: 'Unknown' };
    const e = map.get(k.toLowerCase());
    return e ? { key: e.id, name: e.full_name || k } : { key: k.toLowerCase(), name: k };
  };
}

// { total, slices: [{ label, count, pct }] } — scans by station (or by what
// was scanned when there's no station: received on site, kitted).
export function scansByStation(events, { days, now = new Date(), stationName = (id) => `Station ${id}` }) {
  const counts = new Map();
  let total = 0;
  (events || []).forEach((e) => {
    if (!isScan(e) || !inWindow(e.scanned_at, days, now)) return;
    const label = e.station_id != null && e.station_id !== '' ? stationName(e.station_id) : (EVENT_GROUP_LABEL[e.event_type] || 'Other scans');
    counts.set(label, (counts.get(label) || 0) + 1);
    total += 1;
  });
  return slicesFrom(counts, total);
}

function slicesFrom(counts, total) {
  const slices = [...counts.entries()]
    .map(([label, count]) => ({ label, count, pct: total ? Math.round((count / total) * 1000) / 10 : 0 }))
    .sort((a, b) => b.count - a.count);
  return { total, slices };
}

// Failed inspections (by stage, or the inspector's note when it names the
// problem) + NCRs (by defect category) in the window, and the inspection pass
// rate. { total, passPct, inspected, slices }
export function nonConformances(inspections, ncrs, { days, now = new Date() }) {
  const counts = new Map();
  let total = 0;
  let passed = 0;
  let failed = 0;
  (inspections || []).forEach((q) => {
    if (!inWindow(q.inspected_at || q.created_date, days, now)) return;
    if (q.status === 'Approved') { passed += 1; return; }
    if (q.status !== 'Failed') return;
    failed += 1;
    const label = `${STAGE_LABEL[q.stage] || 'QA'} inspection failed`;
    counts.set(label, (counts.get(label) || 0) + 1);
    total += 1;
  });
  (ncrs || []).forEach((n) => {
    if (!inWindow(n.created_date, days, now)) return;
    const label = NCR_CATEGORY_LABEL[n.defect_category] || 'Other';
    counts.set(label, (counts.get(label) || 0) + 1);
    total += 1;
  });
  const inspected = passed + failed;
  return { ...slicesFrom(counts, total), inspected, passPct: inspected ? Math.round((passed / inspected) * 10000) / 100 : null };
}

// Scans per employee per window + all-time count, busiest this month first.
// [{ key, name, day, '3day', '7day', month, count }]
export function topEmployees(events, { employees = [], now = new Date() }) {
  const resolve = employeeResolver(employees);
  const rows = new Map();
  (events || []).forEach((e) => {
    if (!isScan(e)) return;
    const who = resolve(e.scanned_by);
    if (!rows.has(who.key)) rows.set(who.key, { key: who.key, name: who.name, day: 0, '3day': 0, '7day': 0, month: 0, count: 0 });
    const r = rows.get(who.key);
    r.count += 1;
    WINDOWS.forEach((w) => { if (inWindow(e.scanned_at, w.days, now)) r[w.key] += 1; });
  });
  return [...rows.values()].sort((a, b) => (b.month - a.month) || (b.count - a.count) || a.name.localeCompare(b.name));
}

// Jobs with any scan in the last `days` days: piece count and, per station,
// the share of the job's pieces that have finished that station; plus the
// share on site. [{ project, total, scans, stations: { [id]: pct }, onSitePct }]
export function activeJobs({ events, pieces, stationLogs, projects, stations, days = 7, now = new Date() }) {
  const pieceById = new Map((pieces || []).map((p) => [p.id, p]));
  const scansByProject = new Map();
  (events || []).forEach((e) => {
    if (!isScan(e) || !inWindow(e.scanned_at, days, now)) return;
    const p = pieceById.get(e.piece_id);
    if (!p?.project_id) return;
    scansByProject.set(p.project_id, (scansByProject.get(p.project_id) || 0) + 1);
  });
  const doneAt = new Map(); // pieceId -> Set(stationId)
  (stationLogs || []).forEach((l) => {
    if (l.status !== 'Complete') return;
    if (!doneAt.has(l.piece_id)) doneAt.set(l.piece_id, new Set());
    doneAt.get(l.piece_id).add(Number(l.station_id));
  });
  const projectById = new Map((projects || []).map((p) => [p.id, p]));
  return [...scansByProject.entries()].map(([projectId, scans]) => {
    const jobPieces = (pieces || []).filter((p) => p.project_id === projectId);
    const total = jobPieces.length;
    const pct = (n) => (total ? Math.round((n / total) * 1000) / 10 : 0);
    const byStation = {};
    (stations || []).forEach((s) => {
      byStation[s.id] = pct(jobPieces.filter((p) => doneAt.get(p.id)?.has(Number(s.id))).length);
    });
    return {
      project: projectById.get(projectId) || { id: projectId, name: projectId },
      total,
      scans,
      stations: byStation,
      onSitePct: pct(jobPieces.filter((p) => p.field_status === 'On_Site').length),
    };
  }).sort((a, b) => b.scans - a.scans);
}

// Inspections in the last `hours` hours, newest first.
// [{ id, at, project, mark, stage, inspector, result }]
export function recentInspections({ inspections, pieces, projects, employees = [], hours = 48, now = new Date() }) {
  const since = new Date(now).getTime() - hours * 3600000;
  const resolve = employeeResolver(employees);
  const pieceById = new Map((pieces || []).map((p) => [p.id, p]));
  const projectById = new Map((projects || []).map((p) => [p.id, p]));
  return (inspections || [])
    .filter((q) => { const t = toMs(q.inspected_at || q.created_date); return t != null && t >= since && t <= new Date(now).getTime(); })
    .map((q) => {
      const piece = pieceById.get(q.piece_id);
      return {
        id: q.id,
        at: q.inspected_at || q.created_date,
        project: projectById.get(piece?.project_id) || null,
        mark: piece?.piece_mark || q.piece_id,
        stage: STAGE_LABEL[q.stage] || q.stage || 'QA',
        inspector: resolve(q.inspector_id).name,
        result: q.status === 'Approved' ? 'Pass' : q.status === 'Failed' ? 'Fail' : (q.status || '—'),
        notes: q.notes || '',
      };
    })
    .sort((a, b) => (toMs(b.at) || 0) - (toMs(a.at) || 0));
}

// Busiest jobs by scans, per window: { day: [{ project, count }], ... }.
export function hotJobs({ events, pieces, projects, now = new Date(), limit = 5 }) {
  const pieceById = new Map((pieces || []).map((p) => [p.id, p]));
  const projectById = new Map((projects || []).map((p) => [p.id, p]));
  const out = {};
  WINDOWS.forEach((w) => {
    const counts = new Map();
    (events || []).forEach((e) => {
      if (!isScan(e) || !inWindow(e.scanned_at, w.days, now)) return;
      const pid = pieceById.get(e.piece_id)?.project_id;
      if (pid) counts.set(pid, (counts.get(pid) || 0) + 1);
    });
    out[w.key] = [...counts.entries()]
      .map(([pid, count]) => ({ project: projectById.get(pid) || { id: pid, name: pid }, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, limit);
  });
  return out;
}

// Rows -> CSV text (for each card's export button).
export function toCsv(header, rows) {
  const esc = (v) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [header, ...rows].map((r) => r.map(esc).join(',')).join('\n');
}
