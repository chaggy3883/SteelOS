import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Printer, Download, Tag, PackageCheck, Flame, FileSpreadsheet, Send } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { db } from '@/api/apiClient';
import { getEffectiveCompany } from '@/lib/tenantContext';
import { buildPieceLabelsPdf } from '@/lib/pieceLabelPdf';
import { buildKitListPdf } from '@/lib/kitListPdf';
import { buildGalvTagsPdf } from '@/lib/galvTagPdf';
import { groupKits } from '@/lib/kitList';
import { ensureKitQrCodes, markKitsKitted } from '@/lib/kitting';
import { ensurePieceQrCodes, recordGalvTagsPrinted } from '@/lib/galvanizingActions';
import { galvCsvRows, GALV_CSV_HEADER, galvTagCodes } from '@/lib/galvanizing';
import { toCsv } from '@/lib/shopOverviewMetrics';
import { printersFor, queueTagJob, TAG_KINDS } from '@/lib/tagPrinting';
import {
  normalizePieceLabelSettings, normalizeKitTagSettings, normalizeGalvTagSettings, labelSizeText,
} from '@/lib/pieceLabelSettings';
import { downloadFile } from '@/lib/downloadFile';
import { useToast } from '@/components/ui/use-toast';

const STYLES = [
  { key: 'standard', label: 'Standard QR Label', icon: Tag },
  { key: 'galvanized', label: 'Galvanized QR Label', icon: Flame },
  { key: 'kit', label: 'Kit List tags', icon: PackageCheck },
];
const HERE = '__here__';

// Preview + print for the selected pieces' tags, in any of three styles:
//  * Standard QR Label — the piece's QR sticker (QR-…).
//  * Galvanized QR Label — the metal kettle tag for the galvanizer: the SAME
//    QR code as the sticker (which burns off in the zinc bath), one tag per
//    part for small parts (…-U01, -U02). Prints as a PDF, or as a CSV for a
//    LabeLase-style printer's own software.
//  * Kit List tags — one per assembly with its own kit QR (KIT-…); printing
//    can mark the kits pulled.
// Print here, or send to one of the company's printers' queues (Admin →
// Piece Labels → Printers). PDFs are one tag per page at the company's size
// for that style, printed at 100% / actual size.
// From a printer's queue: recordOnPrint false (the request already recorded
// it) and onPrinted marks the queued job done.
export default function PieceLabelPrintDialog({ open, onClose, pieces, project, sequenceAreas = [], onChanged, initialStyle = 'standard', source = 'pieces', recordOnPrint = true, onPrinted, hideQueue = false }) {
  const { toast } = useToast();
  const [style, setStyle] = useState(initialStyle);
  const [company, setCompany] = useState(null);
  const [settings, setSettings] = useState(null);
  const [pdf, setPdf] = useState(null); // { url, blob, filename, tagCount }
  const [error, setError] = useState(null);
  const [me, setMe] = useState(null);
  const [markPulled, setMarkPulled] = useState(true);
  const [kits, setKits] = useState([]);
  const [tagged, setTagged] = useState([]); // PieceMarks with QR codes ensured
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState(HERE);
  const pullAtRef = useRef(new Date().toISOString());
  const frameRef = useRef(null);
  // Codes handed out while this dialog is open — reused on every rebuild.
  const kitCacheRef = useRef({ key: '', kits: null });
  const qrCacheRef = useRef({ key: '', pieces: null });

  const projectsById = useMemo(() => new Map(project ? [[project.id, project]] : []), [project]);

  useEffect(() => {
    if (!open) return;
    setStyle(initialStyle);
    setTarget(HERE);
    pullAtRef.current = new Date().toISOString();
    db.auth.me().then(setMe).catch(() => setMe(null));
  }, [open, initialStyle]);

  const pullerName = me?.full_name || me?.email || '';
  const printers = company && !hideQueue ? printersFor(company, style) : [];
  const printer = printers.find((p) => p.id === target) || null;

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    let url = null;
    setPdf(null);
    setError(null);
    (async () => {
      try {
        const c = await getEffectiveCompany().catch(() => null);
        const s = normalizePieceLabelSettings(c?.piece_label_settings);
        if (cancelled) return;
        setCompany(c);
        setSettings(s);
        let built;
        if (style === 'kit') {
          const cacheKey = pieces.map((p) => p.id).join('|');
          let withQr = kitCacheRef.current.key === cacheKey ? kitCacheRef.current.kits : null;
          if (!withQr) {
            withQr = await ensureKitQrCodes(groupKits(pieces), project);
            kitCacheRef.current = { key: cacheKey, kits: withQr };
          }
          if (cancelled) return;
          setKits(withQr);
          built = await buildKitListPdf({
            kits: withQr, project, sequenceAreas, settings: s,
            pulled: markPulled ? { at: pullAtRef.current, by: pullerName } : null,
            printedAt: new Date().toISOString(),
          });
        } else {
          const cacheKey = pieces.map((p) => p.id).join('|');
          let withQr = qrCacheRef.current.key === cacheKey ? qrCacheRef.current.pieces : null;
          if (!withQr) {
            withQr = await ensurePieceQrCodes(pieces, projectsById);
            qrCacheRef.current = { key: cacheKey, pieces: withQr };
          }
          if (cancelled) return;
          setTagged(withQr);
          built = style === 'galvanized'
            ? await buildGalvTagsPdf({ pieceMarks: withQr, projectsById, settings: s })
            : await buildPieceLabelsPdf({ pieces: withQr, project, sequenceAreas, settings: s });
        }
        if (cancelled) return;
        url = URL.createObjectURL(built.blob);
        setPdf({ url, blob: built.blob, filename: built.filename, tagCount: built.tagCount });
      } catch (e) {
        console.error('Labels failed', e);
        if (!cancelled) setError(e?.message || 'Could not build the labels.');
      }
    })();
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url); };
  }, [open, pieces, project, projectsById, sequenceAreas, style, markPulled, pullerName]);

  // What printing (here or queued) records, per style.
  const recordPrinted = async () => {
    if (!recordOnPrint) { await onPrinted?.(); return; }
    if (style === 'kit') {
      if (!markPulled) return;
      const marked = await markKitsKitted(kits, { by: pullerName, at: pullAtRef.current });
      const done = kits.map((k) => {
        const ps = k.pieces.map((p) => (p.kit_status === 'kitted' ? p : { ...p, kit_status: 'kitted', kitted_at: pullAtRef.current, kitted_by: pullerName }));
        return { ...k, pieces: ps, first: ps[0] };
      });
      setKits(done);
      kitCacheRef.current = { ...kitCacheRef.current, kits: done };
      if (marked) toast({ title: `${kits.length} kit${kits.length === 1 ? '' : 's'} marked kitted`, description: 'Ready for fabrication.' });
    } else if (style === 'galvanized') {
      const updated = await recordGalvTagsPrinted(tagged, { by: pullerName });
      setTagged(updated);
      qrCacheRef.current = { ...qrCacheRef.current, pieces: updated };
    }
    onChanged?.();
    await onPrinted?.();
  };

  const withBusy = (fn) => async () => {
    setBusy(true);
    try { await fn(); } finally { setBusy(false); }
  };

  const handlePrint = withBusy(async () => {
    if (!pdf) return;
    await recordPrinted();
    try {
      frameRef.current?.contentWindow?.focus();
      frameRef.current?.contentWindow?.print();
    } catch {
      window.open(pdf.url, '_blank');
    }
  });

  const handleDownload = withBusy(async () => {
    if (!pdf) return;
    await recordPrinted();
    downloadFile(pdf.blob, pdf.filename);
  });

  // LabeLase Producer (or any printer software) data file: one row per tag.
  const handleCsv = withBusy(async () => {
    await recordPrinted();
    const csv = toCsv(GALV_CSV_HEADER, galvCsvRows(tagged, projectsById));
    downloadFile(new Blob([csv], { type: 'text/csv' }), `Galvanized-QR-Labels-${new Date().toISOString().slice(0, 10)}.csv`);
  });

  const handleQueue = withBusy(async () => {
    if (!printer) return;
    const list = style === 'kit' ? kits.flatMap((k) => k.pieces) : tagged;
    const tagCount = style === 'galvanized' ? list.reduce((n, pm) => n + galvTagCodes(pm).length, 0) : style === 'kit' ? kits.length : list.length;
    const summary = `${project?.project_number || project?.name || ''} ${list.map((p) => p.piece_mark).join(', ')}`.trim();
    await queueTagJob({ printer, tagKind: style, pieceMarks: list, tagCount, summary, requestedBy: pullerName, source });
    await recordPrinted();
    toast({ title: `Sent to ${printer.name}`, description: `${tagCount} ${TAG_KINDS[style].label.toLowerCase()}${tagCount === 1 ? '' : 's'} waiting in its print queue.` });
    onClose();
  });

  const missingQr = pieces.filter((p) => !p.qr_payload_string).length;
  const grouped = style === 'kit' ? groupKits(pieces) : [];
  const alreadyKitted = grouped.filter((k) => k.pieces.every((p) => p.kit_status === 'kitted')).length;
  const galvCount = style === 'galvanized' ? pieces.reduce((n, pm) => n + galvTagCodes(pm).length, 0) : 0;
  const sizeText = !settings ? 'Loading label settings…'
    : style === 'kit' ? `${normalizeKitTagSettings(settings).width_in}" x ${normalizeKitTagSettings(settings).height_in}" kit tags, one per assembly`
    : style === 'galvanized' ? `${normalizeGalvTagSettings(settings).width_in}" x ${normalizeGalvTagSettings(settings).height_in}" metal kettle tags, one per piece (one per part for small parts)`
    : `${labelSizeText(settings)} labels, one per page`;
  const title = style === 'kit'
    ? `kit list tags — ${grouped.length} assembl${grouped.length === 1 ? 'y' : 'ies'}`
    : style === 'galvanized'
      ? `galvanized QR labels — ${galvCount} tag${galvCount === 1 ? '' : 's'}`
      : `standard QR labels — ${pieces.length} piece${pieces.length === 1 ? '' : 's'}`;
  const queued = target !== HERE;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Print {title}</DialogTitle>
        </DialogHeader>
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Label style">
          {STYLES.map(({ key, label, icon: Icon }) => (
            <Button key={key} type="button" size="sm" role="tab" aria-selected={style === key} variant={style === key ? 'default' : 'outline'} onClick={() => { setStyle(key); setTarget(HERE); }} className="gap-1.5">
              <Icon className="w-3.5 h-3.5" />{label}
            </Button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          {sizeText} — sizes are set by an admin in Admin → Piece Labels. Printing here: pick the printer in the print window and print at actual size (100%).
        </p>
        {style !== 'kit' && missingQr > 0 && (
          <p className="text-xs text-muted-foreground">{missingQr} piece{missingQr === 1 ? ' had' : 's had'} no QR code yet — {missingQr === 1 ? 'it was' : 'they were'} given a new one that will never be reused.</p>
        )}
        {style === 'galvanized' && (
          <p className="text-xs text-muted-foreground" data-galv-note>
            Same QR code as each piece's sticker, so it scans the same after galvanizing. Small parts get one tag per part. Wire it on before the piece leaves for the galvanizer.
          </p>
        )}
        {style === 'kit' && (
          <div className="space-y-1">
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <Checkbox checked={markPulled} onCheckedChange={(v) => setMarkPulled(v === true)} aria-label="Mark kitted when printed" />
              Mark these assemblies kitted (pulled{pullerName ? ` by ${pullerName}` : ''}) when I print or download
            </label>
            <p className="text-xs text-muted-foreground">
              Each kit tag has its own kit QR code — different from the piece QR codes. Scanning it at Shop Fabrication marks the assembly kitted too.
              {alreadyKitted ? ` ${alreadyKitted} already kitted ${alreadyKitted === 1 ? 'keeps its' : 'keep their'} original pull time.` : ''}
            </p>
          </div>
        )}
        {!hideQueue && <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">Print on:</span>
          <select value={target} onChange={(e) => setTarget(e.target.value)} className="h-8 rounded-md border border-input bg-background px-2 text-sm" aria-label="Printer">
            <option value={HERE}>This computer</option>
            {printers.map((p) => <option key={p.id} value={p.id}>{p.name}{p.location ? ` — ${p.location}` : ''} (queue)</option>)}
          </select>
          {printers.length === 0 && company && (
            <span className="text-xs text-muted-foreground">No {style === 'galvanized' ? 'kettle tag' : 'QR sticker'} printers set up — add them in Admin → Piece Labels to send tags to another station.</span>
          )}
        </div>}
        <div className="h-[380px] rounded border bg-muted/30 flex items-center justify-center overflow-hidden">
          {error ? (
            <p className="text-sm text-destructive px-4 text-center">{error}</p>
          ) : pdf ? (
            <iframe ref={frameRef} title="Label preview" src={pdf.url} className="w-full h-full bg-white" />
          ) : (
            <span className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" />Building labels…</span>
          )}
        </div>
        <DialogFooter className="gap-2 flex-wrap">
          <Button variant="outline" onClick={onClose}>Close</Button>
          {queued ? (
            <Button disabled={!pdf || busy} onClick={handleQueue} data-send-to-printer><Send className="w-4 h-4 mr-1.5" />Send to {printer?.name}</Button>
          ) : (
            <>
              {style === 'galvanized' && (
                <Button variant="outline" disabled={!pdf || busy} onClick={handleCsv} title="Data file for LabeLase Producer or other tag printer software">
                  <FileSpreadsheet className="w-4 h-4 mr-1.5" />Download CSV
                </Button>
              )}
              <Button variant="outline" disabled={!pdf || busy} onClick={handleDownload}>
                <Download className="w-4 h-4 mr-1.5" />Download PDF
              </Button>
              <Button disabled={!pdf || busy} onClick={handlePrint}><Printer className="w-4 h-4 mr-1.5" />Print</Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
