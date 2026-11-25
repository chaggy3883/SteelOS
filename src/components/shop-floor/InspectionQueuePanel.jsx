import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Ban, Stamp, Loader2, Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import { stationName } from '@/lib/shopStations';
import { formatDuration } from '@/lib/pieceLocation';

// Every piece waiting for an inspector, with the stage the worker asked for
// (pieces.inspection_stage), who called it and how long it has waited.
// Approve one row, or tick rows and Approve Selected, or Approve All — the
// batch always works on the rows shown (filter by worker or project first)
// and asks before it does anything, listing the piece marks. The stamp is
// typed once and applied to each piece; each piece still gets its own
// inspection record, status history and timeline event, at its own stage.
// Rejecting is one piece at a time and needs notes.
export const STAGE_LABEL = { '1_Layout': 'Layout', '2_Weld': 'Weld' };

export default function InspectionQueuePanel({ pieces, workerFor, projectsById, stageFor, canInspect, onApprove, onReject, onSelect }) {
  const [stamp, setStamp] = useState('');
  const [notes, setNotes] = useState('');
  const [workerFilter, setWorkerFilter] = useState('');
  const [projectFilter, setProjectFilter] = useState('');
  const [selected, setSelected] = useState(() => new Set());
  const [confirm, setConfirm] = useState(null); // { pieces, label }
  const [rejecting, setRejecting] = useState(null); // piece
  const [rejectNotes, setRejectNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t); }, []);

  const workers = useMemo(() => [...new Set(pieces.map((p) => workerFor(p)).filter(Boolean))].sort(), [pieces, workerFor]);
  const projects = useMemo(() => [...new Set(pieces.map((p) => p.project_id).filter(Boolean))]
    .map((id) => ({ id, name: projectsById.get(id)?.name || id }))
    .sort((a, b) => a.name.localeCompare(b.name)), [pieces, projectsById]);
  const visible = useMemo(() => pieces
    .filter((p) => !workerFilter || workerFor(p) === workerFilter)
    .filter((p) => !projectFilter || p.project_id === projectFilter)
    .sort((a, b) => new Date(a.inspection_requested_at || a.updated_date || 0) - new Date(b.inspection_requested_at || b.updated_date || 0)),
  [pieces, workerFilter, projectFilter, workerFor]);
  const visibleIds = new Set(visible.map((p) => p.id));
  const selectedVisible = visible.filter((p) => selected.has(p.id));
  const filtered = !!(workerFilter || projectFilter);
  const scopeLabel = [workerFilter && `worker ${workerFilter}`, projectFilter && (projectsById.get(projectFilter)?.name || 'project')].filter(Boolean).join(', ');

  const toggle = (id) => setSelected((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const allChecked = visible.length > 0 && visible.every((p) => selected.has(p.id));
  const toggleAll = () => setSelected((prev) => {
    const n = new Set(prev);
    if (allChecked) visible.forEach((p) => n.delete(p.id)); else visible.forEach((p) => n.add(p.id));
    return n;
  });

  const needStamp = !stamp.trim();
  const ask = (list, label) => { if (list.length) setConfirm({ pieces: list, label }); };
  const runApprove = async () => {
    if (!confirm) return;
    setBusy(true);
    try {
      await onApprove(confirm.pieces, { stamp: stamp.trim(), notes });
      setSelected((prev) => { const n = new Set(prev); confirm.pieces.forEach((p) => n.delete(p.id)); return n; });
      setNotes('');
      setConfirm(null);
    } finally { setBusy(false); }
  };
  const runReject = async () => {
    if (!rejecting || !rejectNotes.trim() || needStamp) return;
    setBusy(true);
    try {
      await onReject(rejecting, { stamp: stamp.trim(), notes: rejectNotes.trim() });
      setSelected((prev) => { const n = new Set(prev); n.delete(rejecting.id); return n; });
      setRejecting(null);
      setRejectNotes('');
    } finally { setBusy(false); }
  };

  const waitFor = (p) => (p.inspection_requested_at ? formatDuration(p.inspection_requested_at, now) : '—');

  return (
    <div className="space-y-3" data-inspection-queue>
      {!canInspect && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-700">
          <Lock className="w-3.5 h-3.5" />Only an inspector can approve or reject from this queue. Scanning a piece and using the QA gateway works as before.
        </div>
      )}
      <div className="grid gap-2 md:grid-cols-[1fr_1fr_1.2fr]">
        <label className="text-xs space-y-1">
          <span className="text-muted-foreground">Worker</span>
          <select aria-label="Filter by worker" className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm" value={workerFilter} onChange={(e) => setWorkerFilter(e.target.value)}>
            <option value="">All workers</option>
            {workers.map((w) => <option key={w} value={w}>{w}</option>)}
          </select>
        </label>
        <label className="text-xs space-y-1">
          <span className="text-muted-foreground">Project</span>
          <select aria-label="Filter by project" className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm" value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)}>
            <option value="">All projects</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <div className="text-xs space-y-1">
          <Label className="text-xs text-muted-foreground" htmlFor="queue-stamp">Digital stamp (applied to each piece)</Label>
          <div className="relative">
            <Stamp className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input id="queue-stamp" value={stamp} onChange={(e) => setStamp(e.target.value)} className="pl-9 h-9" placeholder="INSP-JD-4471" disabled={!canInspect} />
          </div>
        </div>
      </div>
      <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={1} placeholder="Approval notes (optional, applied to each approved piece)" disabled={!canInspect} />

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted-foreground mr-auto">
          {visible.length} waiting{filtered ? ` (${scopeLabel})` : ''}{selectedVisible.length ? ` • ${selectedVisible.length} selected` : ''}
        </span>
        <Button size="sm" variant="outline" disabled={!canInspect || needStamp || !selectedVisible.length || busy} onClick={() => ask(selectedVisible, 'Approve Selected')}>
          <CheckCircle2 className="w-4 h-4 mr-1" />Approve Selected
        </Button>
        <Button size="sm" className="bg-green-600 hover:bg-green-700 text-white border-0" disabled={!canInspect || needStamp || !visible.length || busy} onClick={() => ask(visible, 'Approve All')}>
          <CheckCircle2 className="w-4 h-4 mr-1" />Approve All{filtered ? ' shown' : ''}
        </Button>
      </div>
      {canInspect && needStamp && visible.length > 0 && <p className="text-xs text-muted-foreground -mt-1">Enter your digital stamp to approve or reject.</p>}

      {visible.length === 0 ? (
        <p className="text-sm text-muted-foreground p-4">{pieces.length ? 'Nothing waiting for this filter.' : 'Nothing is waiting for inspection.'}</p>
      ) : (
        <div className="rounded-lg border border-border divide-y divide-border">
          <div className="flex items-center gap-3 px-3 py-2 text-xs text-muted-foreground">
            <Checkbox checked={allChecked} onCheckedChange={toggleAll} disabled={!canInspect} aria-label="Select all shown" />
            <span className="flex-1">Piece</span>
            <span className="hidden md:block w-20">Stage</span>
            <span className="hidden md:block w-28">Worker</span>
            <span className="w-20 text-right">Waiting</span>
            <span className="w-[150px]" />
          </div>
          {visible.map((p) => {
            const stage = stageFor(p);
            return (
              <div key={p.id} className="flex items-center gap-3 px-3 py-2 text-sm" data-queue-piece={p.piece_mark}>
                <Checkbox checked={selected.has(p.id) && visibleIds.has(p.id)} onCheckedChange={() => toggle(p.id)} disabled={!canInspect} aria-label={`Select ${p.piece_mark}`} />
                <button type="button" className="flex-1 min-w-0 text-left" onClick={() => onSelect?.(p)}>
                  <span className="font-medium">{p.piece_mark}</span>
                  <span className="block text-xs text-muted-foreground truncate">
                    {[projectsById.get(p.project_id)?.name, stationName(p.current_station_id)].filter(Boolean).join(' • ')}
                    <span className="md:hidden"> • {STAGE_LABEL[stage] || stage} • {workerFor(p) || '—'}</span>
                  </span>
                </button>
                <span className="hidden md:block w-20"><span className={`rounded-full px-2 py-0.5 text-xs font-medium ${stage === '2_Weld' ? 'bg-orange-500/10 text-orange-700' : 'bg-blue-500/10 text-blue-700'}`}>{STAGE_LABEL[stage] || stage}</span></span>
                <span className="hidden md:block w-28 truncate text-muted-foreground">{workerFor(p) || '—'}</span>
                <span className="w-20 text-right tabular-nums text-muted-foreground">{waitFor(p)}</span>
                <div className="w-[150px] flex justify-end gap-1.5">
                  <Button size="sm" variant="outline" className="h-8 px-2 text-green-700 border-green-500/30" disabled={!canInspect || needStamp || busy} onClick={() => ask([p], `Approve ${p.piece_mark}`)}>Approve</Button>
                  <Button size="sm" variant="outline" className="h-8 px-2 text-red-600 border-red-500/30" disabled={!canInspect || needStamp || busy} onClick={() => { setRejecting(p); setRejectNotes(''); }}>Reject</Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={!!confirm} onOpenChange={(o) => { if (!o && !busy) setConfirm(null); }}>
        <DialogContent>
          {confirm && (
            <>
              <DialogHeader>
                <DialogTitle>{confirm.label}: {confirm.pieces.length} piece{confirm.pieces.length === 1 ? '' : 's'}?</DialogTitle>
                <DialogDescription>
                  {filtered ? `Only the pieces shown for ${scopeLabel}.` : confirm.pieces.length > 1 ? 'No filter is set — this is every piece in the shop\'s inspection queue.' : 'This piece only.'}
                  {' '}Each gets its own inspection record with stamp {stamp.trim()}, at the stage the worker called for.
                </DialogDescription>
              </DialogHeader>
              <div className="max-h-56 overflow-y-auto rounded-md border border-border divide-y divide-border text-sm">
                {confirm.pieces.map((p) => (
                  <div key={p.id} className="flex items-center justify-between px-3 py-1.5">
                    <span className="font-medium">{p.piece_mark}</span>
                    <span className="text-xs text-muted-foreground">{STAGE_LABEL[stageFor(p)]} → {stageFor(p) === '2_Weld' ? 'ready for paint (time stops)' : 'weld unlocked'}</span>
                  </div>
                ))}
              </div>
              <DialogFooter>
                <Button variant="outline" disabled={busy} onClick={() => setConfirm(null)}>Cancel</Button>
                <Button className="bg-green-600 hover:bg-green-700 text-white border-0" disabled={busy} onClick={runApprove}>
                  {busy ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <CheckCircle2 className="w-4 h-4 mr-1" />}
                  Approve {confirm.pieces.length}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!rejecting} onOpenChange={(o) => { if (!o && !busy) setRejecting(null); }}>
        <DialogContent>
          {rejecting && (
            <>
              <DialogHeader>
                <DialogTitle>Reject {rejecting.piece_mark} — {STAGE_LABEL[stageFor(rejecting)]}</DialogTitle>
                <DialogDescription>It goes back to the worker ({stageFor(rejecting) === '2_Weld' ? 'weld' : 'layout'} rework) and its time starts again. Say what needs fixing.</DialogDescription>
              </DialogHeader>
              <Textarea autoFocus value={rejectNotes} onChange={(e) => setRejectNotes(e.target.value)} rows={3} placeholder="What needs to be fixed (required)" aria-label="Rejection notes" />
              <DialogFooter>
                <Button variant="outline" disabled={busy} onClick={() => setRejecting(null)}>Cancel</Button>
                <Button className="bg-red-600 hover:bg-red-700 text-white border-0" disabled={busy || !rejectNotes.trim()} onClick={runReject}>
                  <Ban className="w-4 h-4 mr-1" />Reject
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
