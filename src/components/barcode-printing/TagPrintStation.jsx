import React, { useEffect, useMemo, useState } from 'react';
import { Flame, Loader2, PackageCheck, Printer, Search, Tag, X } from 'lucide-react';
import { db } from '@/api/apiClient';
import { getEffectiveCompany } from '@/lib/tenantContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/components/ui/use-toast';
import { findPieceMarksByCode, setNeedsGalvanizing } from '@/lib/galvanizingActions';
import { needsGalvanizing, galvStatus, GALV_STATUS_LABEL } from '@/lib/galvanizing';
import { normalizePrinters, TAG_KINDS, markTagJob } from '@/lib/tagPrinting';
import PieceLabelPrintDialog from '@/components/projects/PieceLabelPrintDialog';

const KIND_ICON = { standard: Tag, galvanized: Flame, kit: PackageCheck };

// Shop Management → Label Printing: print any tag for any piece. Type a piece
// number, a serial, or scan any tag (sticker, kettle tag or kit tag — a kit
// tag brings up its pieces, so their Galvanized QR Labels carry each piece's
// own code), then pick Standard QR Label, Galvanized QR Label or Kit List
// tag. Below: each printer's queue of tags sent to it from elsewhere.
export default function TagPrintStation() {
  const { toast } = useToast();
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [found, setFound] = useState(null); // { pieces, kind }
  const [selected, setSelected] = useState(new Set());
  const [projects, setProjects] = useState([]);
  const [company, setCompany] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [printerFilter, setPrinterFilter] = useState('all');
  const [dialog, setDialog] = useState(null); // { pieces, style, project, job? }
  const [me, setMe] = useState(null);

  const loadQueue = async () => setJobs(await db.entities.TagPrintJob.filter({ status: 'queued' }, '-requested_at', 500).catch(() => []));
  useEffect(() => {
    db.entities.Project.list('name', 5000).then(setProjects).catch(() => setProjects([]));
    getEffectiveCompany().then(setCompany).catch(() => setCompany(null));
    db.auth.me().then(setMe).catch(() => setMe(null));
    loadQueue();
  }, []);

  const projectById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const printers = normalizePrinters(company?.label_printers);
  const printerById = new Map(printers.map((p) => [p.id, p]));

  const search = async () => {
    if (!query.trim()) return;
    setSearching(true);
    try {
      const res = await findPieceMarksByCode(query);
      setFound(res);
      setSelected(new Set(res.pieces.map((p) => p.id)));
      if (!res.pieces.length) toast({ title: 'Nothing found', description: 'Check the piece number, serial or tag.', variant: 'destructive' });
    } finally {
      setSearching(false);
    }
  };

  const chosen = (found?.pieces || []).filter((p) => selected.has(p.id));
  const chosenProjects = [...new Set(chosen.map((p) => p.project_id))];

  const open = (style) => {
    if (!chosen.length) return;
    if (chosenProjects.length > 1) {
      toast({ title: 'Pick pieces from one job', description: 'That piece number is on more than one job — tick only the job you want.', variant: 'destructive' });
      return;
    }
    setDialog({ pieces: chosen, style, project: projectById.get(chosenProjects[0]) || null });
  };

  const refreshFound = async () => {
    if (!found) return;
    const ids = new Set(found.pieces.map((p) => p.id));
    const all = await db.entities.PieceMark.list('-created_date', 20000);
    setFound({ ...found, pieces: all.filter((p) => ids.has(p.id)) });
  };

  const openJob = async (job) => {
    const all = await db.entities.PieceMark.list('-created_date', 20000);
    const ids = new Set(job.piece_mark_ids || []);
    const pieces = all.filter((p) => ids.has(p.id));
    if (!pieces.length) { toast({ title: 'Those pieces no longer exist', variant: 'destructive' }); return; }
    setDialog({ pieces, style: job.tag_kind, project: projectById.get(pieces[0].project_id) || null, job });
  };

  const visibleJobs = jobs.filter((j) => printerFilter === 'all' || j.printer_id === printerFilter);

  return (
    <div className="space-y-4" data-tag-print-station>
      <div className="steel-card p-4 space-y-3">
        <div>
          <h3 className="font-semibold flex items-center gap-2"><Printer className="w-4 h-4 text-primary" />Print a tag</h3>
          <p className="text-xs text-muted-foreground">Enter a piece number or serial, or scan any tag. Then print the tag you need — reprints included.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Input value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && search()} placeholder="Piece number, serial, or scan a tag" className="h-9 w-72" aria-label="Find piece" />
          <Button size="sm" className="h-9 gap-1.5" onClick={search} disabled={searching}>{searching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}Find</Button>
          {found && <Button size="sm" variant="ghost" className="h-9" onClick={() => { setFound(null); setQuery(''); }}><X className="w-4 h-4" /></Button>}
        </div>

        {found?.pieces.length > 0 && (
          <>
            {found.kind === 'kit' && <p className="text-xs text-muted-foreground">Kit tag scanned — these are its pieces. Galvanized QR Labels carry each piece's own QR code.</p>}
            <div className="overflow-x-auto">
              <table className="w-full text-sm" data-found-pieces>
                <thead>
                  <tr className="border-b border-border text-xs text-muted-foreground uppercase">
                    <th className="py-2 pr-2 w-8" />
                    <th className="text-left py-2 pr-2">Piece</th>
                    <th className="text-left py-2 pr-2">Job</th>
                    <th className="text-left py-2 pr-2">Serial</th>
                    <th className="text-left py-2 pr-2">Galvanizing</th>
                  </tr>
                </thead>
                <tbody>
                  {found.pieces.map((p) => {
                    const job = projectById.get(p.project_id);
                    const status = galvStatus(p);
                    return (
                      <tr key={p.id} className="border-b border-border/50">
                        <td className="py-2 pr-2">
                          <input type="checkbox" aria-label={`Select ${p.piece_mark}`} checked={selected.has(p.id)}
                            onChange={() => setSelected((prev) => { const n = new Set(prev); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); return n; })} />
                        </td>
                        <td className="py-2 pr-2 font-mono font-medium">{p.piece_mark}{Number(p.quantity) > 1 && p.item_type && p.item_type !== 'Piece_Mark' ? <span className="text-xs text-muted-foreground"> ×{p.quantity}</span> : null}</td>
                        <td className="py-2 pr-2">{job?.project_number || job?.name || '—'}</td>
                        <td className="py-2 pr-2 font-mono text-xs">{p.serial_number || '—'}</td>
                        <td className="py-2 pr-2">
                          <label className="inline-flex items-center gap-2 text-xs">
                            <Switch checked={needsGalvanizing(p)} aria-label={`${p.piece_mark} needs galvanizing`}
                              onCheckedChange={async (v) => { await setNeedsGalvanizing(p, v); refreshFound(); }} />
                            {status ? GALV_STATUS_LABEL[status] : 'No'}
                          </label>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap gap-2">
              {Object.entries(TAG_KINDS).map(([key, { label }]) => {
                const Icon = KIND_ICON[key];
                return (
                  <Button key={key} size="sm" variant={key === 'galvanized' ? 'default' : 'outline'} className="gap-1.5" disabled={!chosen.length} onClick={() => open(key)} data-print-kind={key}>
                    <Icon className="w-3.5 h-3.5" />{label}
                  </Button>
                );
              })}
            </div>
          </>
        )}
      </div>

      <div className="steel-card p-4 space-y-3" data-print-queue>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-semibold">Print queue</h3>
            <p className="text-xs text-muted-foreground">Tags sent to a printer from Paint, Galvanizing, Pieces or here. Print them at that printer, then mark them done.</p>
          </div>
          <select value={printerFilter} onChange={(e) => setPrinterFilter(e.target.value)} className="h-8 rounded-md border border-input bg-background px-2 text-sm" aria-label="Printer queue">
            <option value="all">All printers</option>
            {printers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        {printers.length === 0 && <p className="text-xs text-muted-foreground">No printers set up yet — add them in Admin → Piece Labels.</p>}
        {visibleJobs.length === 0 ? (
          <p className="text-sm text-muted-foreground py-3 text-center">Nothing waiting.</p>
        ) : (
          <div className="space-y-1.5">
            {visibleJobs.map((j) => {
              const Icon = KIND_ICON[j.tag_kind] || Tag;
              return (
                <div key={j.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-2.5 text-sm" data-queue-job={j.id}>
                  <div className="min-w-0">
                    <p className="font-medium flex items-center gap-1.5"><Icon className="w-3.5 h-3.5" />{TAG_KINDS[j.tag_kind]?.label} × {j.tag_count} — {j.summary}</p>
                    <p className="text-xs text-muted-foreground">{printerById.get(j.printer_id)?.name || 'Removed printer'} • from {j.source || '—'} • {j.requested_by || 'Unknown'} • {new Date(j.requested_at).toLocaleString()}</p>
                  </div>
                  <div className="flex gap-1.5">
                    <Button size="sm" className="gap-1.5" onClick={() => openJob(j)}><Printer className="w-3.5 h-3.5" />Print</Button>
                    <Button size="sm" variant="ghost" onClick={async () => { await markTagJob(j, 'canceled'); loadQueue(); }}>Cancel</Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {dialog && (
        <PieceLabelPrintDialog
          open
          onClose={() => setDialog(null)}
          pieces={dialog.pieces}
          project={dialog.project}
          initialStyle={dialog.style}
          source="label_printing"
          hideQueue={!!dialog.job}
          recordOnPrint={!dialog.job}
          onPrinted={dialog.job ? async () => {
            await markTagJob(dialog.job, 'printed', me?.full_name || me?.email);
            loadQueue();
            toast({ title: 'Marked printed' });
          } : undefined}
          onChanged={() => { refreshFound(); loadQueue(); }}
        />
      )}
    </div>
  );
}
