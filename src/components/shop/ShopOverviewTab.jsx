import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from 'recharts';
import { BarChart3, Download, List, Loader2, RefreshCw } from 'lucide-react';
import { db } from '@/api/apiClient';
import { getActiveStations } from '@/lib/shopStations';
import { stationName, getEmployeeScorecards } from '@/lib/shopOpsMetrics';
import {
  WINDOWS, scansByStation, nonConformances, topEmployees, activeJobs, recentInspections, hotJobs,
  employeeResolver, toCsv,
} from '@/lib/shopOverviewMetrics';
import { downloadFile } from '@/lib/downloadFile';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';

// Slice colors — distinct in light and dark mode.
const COLORS = ['#3b82f6', '#f59e0b', '#10b981', '#ef4444', '#8b5cf6', '#06b6d4', '#ec4899', '#84cc16', '#f97316', '#64748b'];
const REFRESH_MS = 45000;

const fmtWhen = (iso) => (iso ? new Date(iso).toLocaleString([], { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');
const jobLabel = (p) => p?.project_number || p?.name || '—';

function WindowPicker({ value, onChange, label }) {
  return (
    <div className="flex flex-wrap gap-1" role="group" aria-label={label}>
      {WINDOWS.map((w) => (
        <button
          key={w.key}
          type="button"
          aria-pressed={value === w.key}
          onClick={() => onChange(w.key)}
          className={`px-2 py-0.5 rounded text-[11px] font-medium border transition-colors ${value === w.key ? 'bg-primary text-primary-foreground border-primary' : 'border-border text-muted-foreground hover:text-foreground'}`}
        >
          {w.label}
        </button>
      ))}
    </div>
  );
}

function CardHead({ count, title, sub, children }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
      <div>
        <p className="leading-none"><span className="text-3xl font-bold tabular-nums">{count}</span> <span className="text-base font-semibold">{title}</span></p>
        {sub && <p className="text-xs text-muted-foreground mt-1">{sub}</p>}
      </div>
      <div className="flex items-center gap-1.5">{children}</div>
    </div>
  );
}

const IconBtn = ({ label, onClick, children, pressed }) => (
  <Button type="button" variant={pressed ? 'default' : 'outline'} size="icon" className="h-7 w-7" title={label} aria-label={label} aria-pressed={pressed} onClick={onClick}>{children}</Button>
);

// Donut + legend (or a plain list), with the center showing the total.
function Donut({ data, total, centerSub, asList }) {
  if (!data.slices.length) return <p className="text-sm text-muted-foreground py-10 text-center">Nothing in this time frame.</p>;
  const legend = (
    <ul className="space-y-1 text-xs min-w-[160px] flex-1">
      {data.slices.map((s, i) => (
        <li key={s.label} className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: COLORS[i % COLORS.length] }} />
          <span className="truncate flex-1">{s.label}</span>
          <span className="tabular-nums text-muted-foreground">{s.count} ({s.pct}%)</span>
        </li>
      ))}
    </ul>
  );
  if (asList) return legend;
  return (
    <div className="flex flex-wrap items-center justify-center gap-4">
      <div className="relative w-36 h-36 shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data.slices} dataKey="count" nameKey="label" innerRadius="62%" outerRadius="100%" paddingAngle={1} stroke="none" isAnimationActive={false}>
              {data.slices.map((s, i) => <Cell key={s.label} fill={COLORS[i % COLORS.length]} />)}
            </Pie>
            <Tooltip formatter={(v, n) => [v, n]} />
          </PieChart>
        </ResponsiveContainer>
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <span className="text-xl font-bold tabular-nums leading-none">{total}</span>
          <span className="text-[10px] text-muted-foreground mt-0.5">{centerSub}</span>
        </div>
      </div>
      {legend}
    </div>
  );
}

// Shop Management & Operations → Overview: the shop tracking dashboard —
// scans by station, non-conformances, top employees, active jobs with each
// station's percent done, recent inspections and the hottest jobs. Reads
// piece_timing_events and ncr_records itself; the rest comes from the page.
export default function ShopOverviewTab({ pieces = [], stationLogs = [], projects = [], qaInspections = [], employees = [] }) {
  const navigate = useNavigate();
  const [events, setEvents] = useState(null);
  const [ncrs, setNcrs] = useState([]);
  const [now, setNow] = useState(() => new Date());
  const [scanWin, setScanWin] = useState('month');
  const [ncrWin, setNcrWin] = useState('month');
  const [scanList, setScanList] = useState(false);
  const [ncrList, setNcrList] = useState(false);
  const [hotWin, setHotWin] = useState('day');
  const [hotCounts, setHotCounts] = useState(false);
  const [employeeDetail, setEmployeeDetail] = useState(null);

  const load = async () => {
    const [ev, nc] = await Promise.all([
      db.entities.piece_timing_events.list('-scanned_at', 20000).catch(() => []),
      db.entities.ncr_records.list('-created_date', 2000).catch(() => []),
    ]);
    setEvents(ev);
    setNcrs(nc);
    setNow(new Date());
  };
  useEffect(() => {
    load();
    const t = setInterval(load, REFRESH_MS);
    return () => clearInterval(t);
  }, []);

  const stations = getActiveStations();
  const days = (key) => WINDOWS.find((w) => w.key === key).days;
  const ready = events !== null;
  const evs = events || [];

  const scans = useMemo(() => scansByStation(evs, { days: days(scanWin), now, stationName }), [evs, scanWin, now]);
  const ncr = useMemo(() => nonConformances(qaInspections, ncrs, { days: days(ncrWin), now }), [qaInspections, ncrs, ncrWin, now]);
  const top = useMemo(() => topEmployees(evs, { employees, now }), [evs, employees, now]);
  const jobs = useMemo(() => activeJobs({ events: evs, pieces, stationLogs, projects, stations, days: 7, now }), [evs, pieces, stationLogs, projects, stations, now]);
  const inspections = useMemo(() => recentInspections({ inspections: qaInspections, pieces, projects, employees, hours: 48, now }), [qaInspections, pieces, projects, employees, now]);
  const hot = useMemo(() => hotJobs({ events: evs, pieces, projects, now }), [evs, pieces, projects, now]);

  // Station-time scorecards (active minutes, pieces finished, first-time QA
  // pass rate) for the employee detail — formerly a table on Bottleneck Radar.
  const resolve = useMemo(() => employeeResolver(employees), [employees]);
  const scorecards = useMemo(() => {
    const m = new Map();
    getEmployeeScorecards(stationLogs, qaInspections).forEach((sc) => m.set(resolve(sc.employee_id).key, sc));
    return m;
  }, [stationLogs, qaInspections, resolve]);

  const exportCsv = (name, header, rows) => downloadFile(new Blob([toCsv(header, rows)], { type: 'text/csv' }), `${name}-${new Date().toISOString().slice(0, 10)}.csv`);
  const winLabel = (key) => WINDOWS.find((w) => w.key === key).label;

  if (!ready) {
    return <div className="flex items-center justify-center py-20"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>;
  }

  return (
    <div className="space-y-4" data-shop-overview>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">Live from the shop floor scans — refreshes every 45 seconds. Updated {now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.</p>
        <Button size="sm" variant="ghost" className="gap-1.5" onClick={load}><RefreshCw className="w-3.5 h-3.5" />Refresh</Button>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Scans */}
        <section className="steel-card p-4" data-overview-card="scans">
          <CardHead count={scans.total} title="Scans" sub={`By station — ${winLabel(scanWin)}`}>
            <IconBtn label={scanList ? 'Show graph' : 'Show list'} onClick={() => setScanList((v) => !v)}>{scanList ? <BarChart3 className="w-3.5 h-3.5" /> : <List className="w-3.5 h-3.5" />}</IconBtn>
            <IconBtn label="Export CSV" onClick={() => exportCsv('scans-by-station', ['Station', 'Scans', 'Percent'], scans.slices.map((s) => [s.label, s.count, s.pct]))}><Download className="w-3.5 h-3.5" /></IconBtn>
          </CardHead>
          <WindowPicker value={scanWin} onChange={setScanWin} label="Scans time frame" />
          <div className="mt-3"><Donut data={scans} total={scans.total} centerSub="Scans" asList={scanList} /></div>
        </section>

        {/* Non-conformances */}
        <section className="steel-card p-4" data-overview-card="ncr">
          <CardHead count={ncr.total} title="Non-conformances" sub={`Failed inspections and NCRs — ${winLabel(ncrWin)}`}>
            <IconBtn label={ncrList ? 'Show graph' : 'Show list'} onClick={() => setNcrList((v) => !v)}>{ncrList ? <BarChart3 className="w-3.5 h-3.5" /> : <List className="w-3.5 h-3.5" />}</IconBtn>
            <IconBtn label="Export CSV" onClick={() => exportCsv('non-conformances', ['Reason', 'Count', 'Percent'], ncr.slices.map((s) => [s.label, s.count, s.pct]))}><Download className="w-3.5 h-3.5" /></IconBtn>
          </CardHead>
          <WindowPicker value={ncrWin} onChange={setNcrWin} label="Non-conformance time frame" />
          <div className="mt-3">
            <Donut data={ncr} total={ncr.total} centerSub={ncr.passPct == null ? 'no inspections' : `${ncr.passPct}% pass`} asList={ncrList} />
          </div>
          {ncr.inspected > 0 && <p className="text-[11px] text-muted-foreground mt-2">{ncr.inspected} inspection{ncr.inspected === 1 ? '' : 's'} — {ncr.passPct}% passed.</p>}
        </section>

        {/* Top employees */}
        <section className="steel-card p-4 min-w-0" data-overview-card="employees">
          <CardHead count={top.length} title="Top Employees" sub="Scans by employee — click one for station time and QA">
            <IconBtn label="Export CSV" onClick={() => exportCsv('top-employees', ['Employee', '1 Day', '3 Day', '7 Day', 'Month', 'Count'], top.map((r) => [r.name, r.day, r['3day'], r['7day'], r.month, r.count]))}><Download className="w-3.5 h-3.5" /></IconBtn>
          </CardHead>
          <div className="overflow-auto max-h-64">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-card">
                <tr className="text-muted-foreground border-b border-border">
                  <th className="text-left py-1.5 pr-2 font-medium">Employee</th>
                  {WINDOWS.map((w) => <th key={w.key} className="text-right py-1.5 px-1 font-medium">{w.label}</th>)}
                  <th className="text-right py-1.5 pl-1 font-medium">Count</th>
                </tr>
              </thead>
              <tbody>
                {top.length === 0 ? (
                  <tr><td colSpan={6} className="py-6 text-center text-muted-foreground">No scans yet.</td></tr>
                ) : top.map((r) => (
                  <tr key={r.key} className="border-b border-border/40 hover:bg-muted/50 cursor-pointer" onClick={() => setEmployeeDetail(r)}>
                    <td className="py-1.5 pr-2 font-medium truncate max-w-[140px]">{r.name}</td>
                    {WINDOWS.map((w) => <td key={w.key} className="text-right py-1.5 px-1 tabular-nums">{r[w.key]}</td>)}
                    <td className="text-right py-1.5 pl-1 tabular-nums font-semibold">{r.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1.3fr)_minmax(0,0.7fr)]">
        {/* Active jobs */}
        <section className="steel-card p-4 min-w-0" data-overview-card="jobs">
          <CardHead count={jobs.length} title="Active Jobs" sub="Scanned in the last 7 days — percent of each job's pieces done at each station">
            <IconBtn label="Export CSV" onClick={() => exportCsv('active-jobs', ['Job', 'Name', 'Pieces', ...stations.map((s) => s.name), 'On site'], jobs.map((j) => [jobLabel(j.project), j.project.name, j.total, ...stations.map((s) => j.stations[s.id]), j.onSitePct]))}><Download className="w-3.5 h-3.5" /></IconBtn>
          </CardHead>
          <div className="overflow-auto max-h-80">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-card">
                <tr className="text-muted-foreground border-b border-border">
                  <th className="text-left py-1.5 pr-2 font-medium">Job</th>
                  <th className="text-right py-1.5 px-1 font-medium">Total</th>
                  {stations.map((s) => <th key={s.id} className="text-right py-1.5 px-1 font-medium whitespace-nowrap" title={s.name}>{s.short_code || s.name}</th>)}
                  <th className="text-right py-1.5 pl-1 font-medium whitespace-nowrap">On site</th>
                </tr>
              </thead>
              <tbody>
                {jobs.length === 0 ? (
                  <tr><td colSpan={stations.length + 3} className="py-6 text-center text-muted-foreground">No jobs scanned in the last 7 days.</td></tr>
                ) : jobs.map((j) => (
                  <tr key={j.project.id} className="border-b border-border/40 hover:bg-muted/50 cursor-pointer" onClick={() => j.project.id && navigate(`/projects/${j.project.id}`)}>
                    <td className="py-1.5 pr-2 whitespace-nowrap"><span className="font-semibold">{jobLabel(j.project)}</span> <span className="text-muted-foreground">{j.project.project_number ? j.project.name : ''}</span></td>
                    <td className="text-right py-1.5 px-1 tabular-nums">{j.total}</td>
                    {stations.map((s) => (
                      <td key={s.id} className={`text-right py-1.5 px-1 tabular-nums ${j.stations[s.id] >= 100 ? 'text-green-600 dark:text-green-400 font-semibold' : j.stations[s.id] > 0 ? '' : 'text-muted-foreground'}`}>{j.stations[s.id]}%</td>
                    ))}
                    <td className="text-right py-1.5 pl-1 tabular-nums">{j.onSitePct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Recent inspections */}
        <section className="steel-card p-4 min-w-0" data-overview-card="inspections">
          <CardHead count={inspections.length} title="Recent Inspections" sub="Last 48 hours">
            <IconBtn label="Export CSV" onClick={() => exportCsv('recent-inspections', ['Job', 'Date', 'Mark', 'Inspection', 'Inspector', 'Result', 'Notes'], inspections.map((r) => [jobLabel(r.project), fmtWhen(r.at), r.mark, r.stage, r.inspector, r.result, r.notes]))}><Download className="w-3.5 h-3.5" /></IconBtn>
          </CardHead>
          <div className="overflow-auto max-h-80">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-card">
                <tr className="text-muted-foreground border-b border-border">
                  <th className="text-left py-1.5 pr-2 font-medium">Job</th>
                  <th className="text-left py-1.5 px-1 font-medium">Date</th>
                  <th className="text-left py-1.5 px-1 font-medium">Mark</th>
                  <th className="text-left py-1.5 px-1 font-medium">Stage</th>
                  <th className="text-left py-1.5 px-1 font-medium">Inspector</th>
                  <th className="text-left py-1.5 pl-1 font-medium">Result</th>
                </tr>
              </thead>
              <tbody>
                {inspections.length === 0 ? (
                  <tr><td colSpan={6} className="py-6 text-center text-muted-foreground">No inspections in the last 48 hours.</td></tr>
                ) : inspections.map((r) => (
                  <tr key={r.id} className="border-b border-border/40" title={r.notes || undefined}>
                    <td className="py-1.5 pr-2 whitespace-nowrap font-medium">{jobLabel(r.project)}</td>
                    <td className="py-1.5 px-1 whitespace-nowrap text-muted-foreground">{fmtWhen(r.at)}</td>
                    <td className="py-1.5 px-1 font-mono">{r.mark}</td>
                    <td className="py-1.5 px-1">{r.stage}</td>
                    <td className="py-1.5 px-1 truncate max-w-[110px]">{r.inspector}</td>
                    <td className={`py-1.5 pl-1 font-semibold ${r.result === 'Pass' ? 'text-green-600 dark:text-green-400' : r.result === 'Fail' ? 'text-red-600 dark:text-red-400' : ''}`}>{r.result}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Hot jobs */}
        <section className="steel-card p-4 min-w-0" data-overview-card="hot">
          <div className="flex items-center justify-between gap-2 mb-3">
            <p className="text-base font-semibold">Hot Jobs</p>
            <div className="flex gap-1">
              <button type="button" aria-pressed={!hotCounts} onClick={() => setHotCounts(false)} className={`px-2 py-0.5 rounded text-[11px] font-medium border ${!hotCounts ? 'bg-primary text-primary-foreground border-primary' : 'border-border text-muted-foreground'}`}>Most Active</button>
              <button type="button" aria-pressed={hotCounts} onClick={() => setHotCounts(true)} className={`px-2 py-0.5 rounded text-[11px] font-medium border ${hotCounts ? 'bg-primary text-primary-foreground border-primary' : 'border-border text-muted-foreground'}`}>Counts</button>
            </div>
          </div>
          {hotCounts ? (
            <>
              <WindowPicker value={hotWin} onChange={setHotWin} label="Hot jobs time frame" />
              <ul className="mt-3 space-y-1 text-xs">
                {hot[hotWin].length === 0 ? <li className="text-muted-foreground">No scans.</li> : hot[hotWin].map((h) => (
                  <li key={h.project.id} className="flex items-center justify-between gap-2">
                    <button type="button" className="font-medium hover:underline truncate text-left" onClick={() => navigate(`/projects/${h.project.id}`)}>{jobLabel(h.project)}</button>
                    <span className="tabular-nums text-muted-foreground">{h.count}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <div className="space-y-3 text-xs">
              {WINDOWS.map((w) => (
                <div key={w.key}>
                  <p className="text-[11px] text-muted-foreground uppercase tracking-wide">{w.label}</p>
                  {hot[w.key][0] ? (
                    <button type="button" className="font-semibold hover:underline" onClick={() => navigate(`/projects/${hot[w.key][0].project.id}`)}>{jobLabel(hot[w.key][0].project)}</button>
                  ) : <p className="text-muted-foreground">—</p>}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <Dialog open={!!employeeDetail} onOpenChange={(o) => !o && setEmployeeDetail(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>{employeeDetail?.name}</DialogTitle></DialogHeader>
          {employeeDetail && (() => {
            const sc = scorecards.get(employeeDetail.key);
            const stat = (label, value) => (
              <div className="rounded-lg border border-border p-3">
                <p className="text-[11px] text-muted-foreground">{label}</p>
                <p className="text-lg font-bold tabular-nums">{value}</p>
              </div>
            );
            return (
              <div className="space-y-3">
                <div className="grid grid-cols-4 gap-2">
                  {WINDOWS.map((w) => <div key={w.key}>{stat(`Scans ${w.label}`, employeeDetail[w.key])}</div>)}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {stat('Active minutes', sc ? Math.round(sc.totalActiveMinutes) : 0)}
                  {stat('Pieces finished', sc ? sc.partThroughput : 0)}
                  {stat('First-time QA pass', sc?.qaPassRatePct == null ? '—' : `${sc.qaPassRatePct}%`)}
                </div>
                <p className="text-xs text-muted-foreground">Active minutes are this employee's share of station time (split across pieces worked at once). QA pass is first inspections passed on pieces they fit up.</p>
              </div>
            );
          })()}
          <DialogFooter><Button variant="outline" onClick={() => setEmployeeDetail(null)}>Close</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
