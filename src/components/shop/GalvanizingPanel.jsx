import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftCircle, ArrowRightCircle, Flame, Loader2, RotateCcw, ScanLine } from 'lucide-react';
import { db } from '@/api/apiClient';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { galvStatus, daysAtGalvanizer, galvTagCodes, galvUnitCount, unitsReturned } from '@/lib/galvanizing';
import { findPieceMarksByCode, sendToGalvanizer, receiveFromGalvanizer } from '@/lib/galvanizingActions';
import PieceLabelPrintDialog from '@/components/projects/PieceLabelPrintDialog';

const fmt = (iso) => (iso ? new Date(iso).toLocaleDateString() : '—');

// Shop Management → Galvanizing: everything going to and coming back from the
// galvanizer. Scan kettle tags to send pieces out or receive them back (a
// small part's tags are counted one by one); see what's waiting, what's out
// and for how long; re-dip a returned piece (same tag). Pieces without a
// kettle tag yet are flagged before they leave.
export default function GalvanizingPanel({ projects = [] }) {
  const { toast } = useToast();
  const [pieceMarks, setPieceMarks] = useState(null);
  const [mode, setMode] = useState('receive');
  const [scan, setScan] = useState('');
  const [selected, setSelected] = useState(new Set());
  const [me, setMe] = useState(null);
  const [printFor, setPrintFor] = useState(null); // { pieces, project }
  const inputRef = useRef(null);

  const load = async () => setPieceMarks(await db.entities.PieceMark.list('-created_date', 20000).catch(() => []));
  useEffect(() => { load(); db.auth.me().then(setMe).catch(() => setMe(null)); }, []);
  const by = me?.full_name || me?.email || '';
  const projectById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const job = (pm) => { const p = projectById.get(pm.project_id); return p?.project_number || p?.name || '—'; };

  const groups = useMemo(() => {
    const rows = (pieceMarks || []).filter((pm) => galvStatus(pm));
    return {
      ready: rows.filter((pm) => galvStatus(pm) === 'needs'),
      out: rows.filter((pm) => pm.galv_status === 'at_galvanizer').sort((a, b) => new Date(a.galv_sent_at) - new Date(b.galv_sent_at)),
      back: rows.filter((pm) => pm.galv_status === 'returned').sort((a, b) => new Date(b.galv_returned_at) - new Date(a.galv_returned_at)).slice(0, 100),
    };
  }, [pieceMarks]);

  const send = async (pms, { redip = false } = {}) => {
    const untagged = pms.filter((pm) => !pm.galv_tag_printed_at);
    if (untagged.length && !redip && !window.confirm(`${untagged.map((p) => p.piece_mark).join(', ')} ${untagged.length === 1 ? 'has' : 'have'} no Galvanized QR Label printed. Send anyway?`)) return;
    await sendToGalvanizer(pms, { by, redip });
    toast({ title: redip ? `Sent back for re-dip: ${pms.map((p) => p.piece_mark).join(', ')}` : `${pms.length} sent to the galvanizer`, description: redip ? 'Same kettle tag.' : undefined });
    setSelected(new Set());
    load();
  };

  const handleScan = async () => {
    const value = scan.trim();
    if (!value) return;
    setScan('');
    const res = await findPieceMarksByCode(value);
    const pm = res.kind === 'code' ? res.pieces[0] : res.pieces.length === 1 ? res.pieces[0] : null;
    if (!pm) {
      toast({ title: res.pieces.length > 1 ? 'More than one piece matches' : 'Tag not found', description: res.pieces.length > 1 ? 'Scan the kettle tag QR instead of typing the mark.' : undefined, variant: 'destructive' });
    } else if (mode === 'receive') {
      if (pm.galv_status !== 'at_galvanizer') {
        toast({ title: `${pm.piece_mark} isn't out at the galvanizer`, description: pm.galv_status === 'returned' ? `Already back ${fmt(pm.galv_returned_at)}.` : 'It was never sent out.', variant: 'destructive' });
      } else {
        const r = await receiveFromGalvanizer(pm, { unit: res.unit, by });
        toast({ title: r.complete ? `${pm.piece_mark} back from the galvanizer` : `${pm.piece_mark}: part ${res.unit} back`, description: r.of > 1 ? `${r.back} of ${r.of} parts back.` : `${daysAtGalvanizer(r.piece)} day(s) out.` });
        load();
      }
    } else if (pm.galv_status === 'at_galvanizer') {
      toast({ title: `${pm.piece_mark} is already at the galvanizer`, description: `Sent ${fmt(pm.galv_sent_at)}.` });
    } else {
      await send([pm], { redip: pm.galv_status === 'returned' });
    }
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  const printTags = (pms) => {
    const jobs = [...new Set(pms.map((p) => p.project_id))];
    if (jobs.length > 1) { toast({ title: 'Print tags one job at a time', variant: 'destructive' }); return; }
    setPrintFor({ pieces: pms, project: projectById.get(jobs[0]) || null });
  };

  if (!pieceMarks) return <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>;

  const chosen = groups.ready.filter((pm) => selected.has(pm.id));

  return (
    <div className="space-y-4" data-galvanizing-panel>
      <div className="grid grid-cols-3 gap-3">
        {[['Ready to send', groups.ready.length], ['At the galvanizer', groups.out.length], ['Back (recent)', groups.back.length]].map(([label, n]) => (
          <div key={label} className="steel-card p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="text-2xl font-bold tabular-nums">{n}</p></div>
        ))}
      </div>

      <div className="steel-card p-4 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant={mode === 'send' ? 'default' : 'outline'} className="gap-1.5" onClick={() => setMode('send')}><ArrowRightCircle className="w-4 h-4" />Send out</Button>
          <Button size="sm" variant={mode === 'receive' ? 'default' : 'outline'} className="gap-1.5" onClick={() => setMode('receive')}><ArrowLeftCircle className="w-4 h-4" />Receive back</Button>
          <div className="flex items-center gap-2 flex-1 min-w-[240px]">
            <ScanLine className="w-4 h-4 text-muted-foreground" />
            <Input ref={inputRef} value={scan} onChange={(e) => setScan(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && handleScan()}
              placeholder={mode === 'send' ? 'Scan a kettle tag to send it out' : 'Scan a kettle tag that came back'} className="h-9" aria-label="Scan kettle tag" />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">Scanning a returned piece in “Send out” sends it back for a re-dip. Small parts are counted tag by tag; the piece is back when every part is.</p>
      </div>

      <section className="steel-card p-4 space-y-2" data-galv-ready>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold flex items-center gap-2"><Flame className="w-4 h-4 text-amber-600" />Ready to send ({groups.ready.length})</h3>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={!chosen.length} onClick={() => printTags(chosen)}>Print kettle tags</Button>
            <Button size="sm" disabled={!chosen.length} onClick={() => send(chosen)}>Send {chosen.length || ''} to galvanizer</Button>
          </div>
        </div>
        {groups.ready.length === 0 ? <p className="text-sm text-muted-foreground py-3 text-center">Nothing waiting to be galvanized.</p> : (
          <table className="w-full text-sm">
            <thead><tr className="border-b border-border text-xs text-muted-foreground uppercase">
              <th className="w-8 py-2"><input type="checkbox" aria-label="Select all ready" checked={chosen.length === groups.ready.length} onChange={(e) => setSelected(e.target.checked ? new Set(groups.ready.map((p) => p.id)) : new Set())} /></th>
              <th className="text-left py-2">Job</th><th className="text-left py-2">Piece</th><th className="text-left py-2">Tags</th><th className="text-left py-2">Kettle tag</th>
            </tr></thead>
            <tbody>
              {groups.ready.map((pm) => (
                <tr key={pm.id} className="border-b border-border/50">
                  <td className="py-2"><input type="checkbox" aria-label={`Select ${pm.piece_mark}`} checked={selected.has(pm.id)} onChange={() => setSelected((prev) => { const n = new Set(prev); if (n.has(pm.id)) n.delete(pm.id); else n.add(pm.id); return n; })} /></td>
                  <td className="py-2">{job(pm)}</td>
                  <td className="py-2 font-mono">{pm.piece_mark}</td>
                  <td className="py-2">{galvTagCodes(pm).length}</td>
                  <td className="py-2">{pm.galv_tag_printed_at ? <span className="text-green-700 dark:text-green-300 text-xs">Printed {fmt(pm.galv_tag_printed_at)}</span> : <span className="text-amber-700 dark:text-amber-300 text-xs font-medium">Not printed</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="steel-card p-4 space-y-2" data-galv-out>
        <h3 className="font-semibold">At the galvanizer ({groups.out.length})</h3>
        {groups.out.length === 0 ? <p className="text-sm text-muted-foreground py-3 text-center">Nothing out right now.</p> : (
          <table className="w-full text-sm">
            <thead><tr className="border-b border-border text-xs text-muted-foreground uppercase">
              <th className="text-left py-2">Job</th><th className="text-left py-2">Piece</th><th className="text-left py-2">Sent</th><th className="text-right py-2">Days out</th><th className="text-right py-2">Dip</th><th className="text-right py-2">Parts back</th><th className="py-2" />
            </tr></thead>
            <tbody>
              {groups.out.map((pm) => {
                const days = daysAtGalvanizer(pm);
                const of = galvUnitCount(pm);
                return (
                  <tr key={pm.id} className="border-b border-border/50">
                    <td className="py-2">{job(pm)}</td>
                    <td className="py-2 font-mono">{pm.piece_mark}</td>
                    <td className="py-2">{fmt(pm.galv_sent_at)}{pm.galv_sent_by ? <span className="text-xs text-muted-foreground"> by {pm.galv_sent_by}</span> : null}</td>
                    <td className={`py-2 text-right tabular-nums ${days > 10 ? 'text-red-600 dark:text-red-400 font-semibold' : ''}`}>{days}</td>
                    <td className="py-2 text-right">{(Number(pm.galv_dip_count) || 1) > 1 ? `Re-dip ${pm.galv_dip_count}` : '1'}</td>
                    <td className="py-2 text-right">{of > 1 ? `${unitsReturned(pm).size} of ${of}` : '—'}</td>
                    <td className="py-2 text-right"><Button size="sm" variant="ghost" onClick={async () => { await receiveFromGalvanizer(pm, { by }); toast({ title: `${pm.piece_mark} received back` }); load(); }}>Received</Button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      <section className="steel-card p-4 space-y-2" data-galv-back>
        <h3 className="font-semibold">Back from the galvanizer</h3>
        {groups.back.length === 0 ? <p className="text-sm text-muted-foreground py-3 text-center">Nothing back yet.</p> : (
          <table className="w-full text-sm">
            <thead><tr className="border-b border-border text-xs text-muted-foreground uppercase">
              <th className="text-left py-2">Job</th><th className="text-left py-2">Piece</th><th className="text-left py-2">Back</th><th className="text-right py-2">Days out</th><th className="text-right py-2">Dips</th><th className="py-2" />
            </tr></thead>
            <tbody>
              {groups.back.map((pm) => (
                <tr key={pm.id} className="border-b border-border/50">
                  <td className="py-2">{job(pm)}</td>
                  <td className="py-2 font-mono">{pm.piece_mark}</td>
                  <td className="py-2">{fmt(pm.galv_returned_at)}</td>
                  <td className="py-2 text-right tabular-nums">{daysAtGalvanizer(pm)}</td>
                  <td className="py-2 text-right">{pm.galv_dip_count || 1}</td>
                  <td className="py-2 text-right">
                    <Button size="sm" variant="ghost" className="gap-1" onClick={() => send([pm], { redip: true })}><RotateCcw className="w-3.5 h-3.5" />Re-dip</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {printFor && (
        <PieceLabelPrintDialog
          open
          onClose={() => setPrintFor(null)}
          pieces={printFor.pieces}
          project={printFor.project}
          initialStyle="galvanized"
          source="galvanizing"
          onChanged={load}
        />
      )}
    </div>
  );
}
