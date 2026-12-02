// node scripts/verify-shop-overview.mjs — checks src/lib/shopOverviewMetrics.js
import assert from 'node:assert/strict';
import { scansByStation, nonConformances, topEmployees, activeJobs, recentInspections, hotJobs, windowStart, toCsv } from '../src/lib/shopOverviewMetrics.js';

const now = new Date('2026-12-02T15:00:00');
const at = (daysAgo, hm = '10:00') => { const d = new Date(`2026-12-02T${hm}:00`); d.setDate(d.getDate() - daysAgo); return d.toISOString(); };
const ev = (piece, type, daysAgo, station = null, by = '101') => ({ piece_id: piece, event_type: type, station_id: station, scanned_by: by, scanned_at: at(daysAgo) });
const names = { 3: 'Iron Worker', 5: 'Fab' };
const stationName = (id) => names[id] || `Station ${id}`;
const events = [
  ev('p1', 'arrived', 0, 3), ev('p1', 'start', 0, 3), ev('p1', 'complete', 0, 3), // complete isn't a scan
  ev('p2', 'arrived', 2, 5, '102'), ev('p2', 'kitted', 5, null, 'Sam'),
  ev('p3', 'received', 20, null), ev('p3', 'qr_created', 0, null),
];
assert.equal(new Date(windowStart(1, now)).getDate(), 2);
let s = scansByStation(events, { days: 1, now, stationName });
assert.equal(s.total, 2); assert.deepEqual(s.slices.map((x) => [x.label, x.count]), [['Iron Worker', 2]]);
s = scansByStation(events, { days: 7, now, stationName });
assert.equal(s.total, 4); assert.ok(s.slices.some((x) => x.label === 'Kitted'));
s = scansByStation(events, { days: 30, now, stationName });
assert.equal(s.total, 5); assert.ok(s.slices.some((x) => x.label === 'Received / Jobsite'));

const insp = [
  { id: 'q1', piece_id: 'p1', stage: '1_Layout', status: 'Approved', inspector_id: '101', inspected_at: at(0, '09:00') },
  { id: 'q2', piece_id: 'p2', stage: '2_Weld', status: 'Failed', inspector_id: '102', inspected_at: at(1, '09:00') },
  { id: 'q3', piece_id: 'p2', stage: '2_Weld', status: 'Approved', inspector_id: '102', inspected_at: at(10) },
];
const ncrs = [{ defect_category: 'dimension', created_date: at(2) }];
let n = nonConformances(insp, ncrs, { days: 7, now });
assert.equal(n.total, 2); assert.equal(n.inspected, 2); assert.equal(n.passPct, 50);
n = nonConformances(insp, ncrs, { days: 1, now });
assert.equal(n.total, 0); assert.equal(n.passPct, 100);

const employees = [{ id: 'e1', employee_number: '101', full_name: 'Casey Nguyen' }, { id: 'e2', employee_number: '102', full_name: 'Riley Foster' }];
const top = topEmployees(events, { employees, now });
const casey = top.find((r) => r.name === 'Casey Nguyen');
assert.equal(casey.day, 2); assert.equal(casey.count, 3); // arrived + start today, received 20 days ago
assert.ok(top.find((r) => r.name === 'Sam'));

const pieces = [
  { id: 'p1', project_id: 'A', piece_mark: 'B1' }, { id: 'p2', project_id: 'A', piece_mark: 'B2' },
  { id: 'p3', project_id: 'B', piece_mark: 'C1', field_status: 'On_Site' },
];
const projects = [{ id: 'A', name: 'Alpha', project_number: '26-1' }, { id: 'B', name: 'Beta', project_number: '26-2' }];
const logs = [{ piece_id: 'p1', station_id: 3, status: 'Complete' }, { piece_id: 'p2', station_id: 3, status: 'In_Progress' }];
const jobs = activeJobs({ events, pieces, stationLogs: logs, projects, stations: [{ id: 3 }, { id: 5 }], days: 7, now });
assert.equal(jobs.length, 1); assert.equal(jobs[0].project.name, 'Alpha'); assert.equal(jobs[0].total, 2);
assert.equal(jobs[0].stations[3], 50); assert.equal(jobs[0].stations[5], 0);

const recent = recentInspections({ inspections: insp, pieces, projects, employees, hours: 48, now });
assert.deepEqual(recent.map((r) => [r.mark, r.result, r.inspector]), [['B1', 'Pass', 'Casey Nguyen'], ['B2', 'Fail', 'Riley Foster']]);

const hot = hotJobs({ events, pieces, projects, now });
assert.equal(hot.day[0].project.name, 'Alpha'); assert.equal(hot.day[0].count, 2);
assert.equal(hot.month.length, 2);

assert.equal(toCsv(['a', 'b'], [['x,y', 'q"z']]), 'a,b\n"x,y","q""z"');
console.log('shop overview checks passed');
