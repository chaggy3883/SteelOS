import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Printer, Download, Tag, PackageCheck } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { db } from '@/api/apiClient';
import { getEffectiveCompany } from '@/lib/tenantContext';
import { buildPieceLabelsPdf } from '@/lib/pieceLabelPdf';
import { buildKitListPdf } from '@/lib/kitListPdf';
import { groupKits } from '@/lib/kitList';
import { ensureKitQrCodes, markKitsKitted } from '@/lib/kitting';
import { normalizePieceLabelSettings, normalizeKitTagSettings, labelSizeText } from '@/lib/pieceLabelSettings';
import { downloadFile } from '@/lib/downloadFile';
import { useToast } from '@/components/ui/use-toast';

const STYLES = [
  { key: 'piece', label: 'Piece labels', icon: Tag },
  { key: 'kit', label: 'Kit List tags', icon: PackageCheck },
];

// Preview + print for the selected pieces' labels, in either style:
//  * Piece labels — one per piece, with the piece's own QR (QR-…).
//  * Kit List tags — one per assembly (copies grouped), listing the parts
//    pulled for it, with the kit's own QR (KIT-…). Printing can mark the
//    kits pulled ("kitted", ready for fabrication); scanning the kit QR on
//    the shop floor does the same.
// The PDF is one label per page at the company's size for that style (Admin
// → Piece Labels), so the label printer prints it 1:1 — pick that printer in
// the print dialog and set scale to "Actual size" / 100%.
export default function PieceLabelPrintDialog({ open, onClose, pieces, project, sequenceAreas, onChanged }) {
  const { toast } = useToast();
  const [style, setStyle] = useState('piece');
  const [settings, setSettings] = useState(null);
  const [pdf, setPdf] = useState(null); // { url, blob, filename }
  const [error, setError] = useState(null);
  const [me, setMe] = useState(null);
  const [markPulled, setMarkPulled] = useState(true);
  const [kits, setKits] = useState([]);
  const [busy, setBusy] = useState(false);
  // One pull time for the preview and what gets saved.
  const pullAtRef = useRef(new Date().toISOString());
  const frameRef = useRef(null);
  // Kit QR codes handed out while this dialog is open — reused on every
  // rebuild so toggling options never gives a kit a second code.
  const kitCacheRef = useRef({ key: '', kits: null });

  useEffect(() => {
    if (!open) return;
    pullAtRef.current = new Date().toISOString();
    db.auth.me().then(setMe).catch(() => setMe(null));
  }, [open]);

  const pullerName = me?.full_name || me?.email || '';

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    let url = null;
    setPdf(null);
    setError(null);
    (async () => {
      try {
        const company = await getEffectiveCompany().catch(() => null);
        const s = normalizePieceLabelSettings(company?.piece_label_settings);
        if (cancelled) return;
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
            kits: withQr,
            project,
            sequenceAreas,
            settings: s,
            pulled: markPulled ? { at: pullAtRef.current, by: pullerName } : null,
            printedAt: new Date().toISOString(),
          });
        } else {
          built = await buildPieceLabelsPdf({ pieces, project, sequenceAreas, settings: s });
        }
        if (cancelled) return;
        url = URL.createObjectURL(built.blob);
        setPdf({ url, blob: built.blob, filename: built.filename });
      } catch (e) {
        console.error('Labels failed', e);
        if (!cancelled) setError(e?.message || 'Could not build the labels.');
      }
    })();
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url); };
  }, [open, pieces, project, sequenceAreas, style, markPulled, pullerName]);

  // Kit tags: record the pull when the tags actually go out.
  const recordPull = async () => {
    if (style !== 'kit' || !markPulled) return;
    const marked = await markKitsKitted(kits, { by: pullerName, at: pullAtRef.current });
    // Printing again from this dialog must not record a second pull.
    const done = kits.map((k) => {
      const ps = k.pieces.map((p) => (p.kit_status === 'kitted' ? p : { ...p, kit_status: 'kitted', kitted_at: pullAtRef.current, kitted_by: pullerName }));
      return { ...k, pieces: ps, first: ps[0] };
    });
    setKits(done);
    kitCacheRef.current = { ...kitCacheRef.current, kits: done };
    if (marked) {
      toast({ title: `${kits.length} kit${kits.length === 1 ? '' : 's'} marked kitted`, description: 'Ready for fabrication.' });
      onChanged?.();
    }
  };

  const handlePrint = async () => {
    if (!pdf) return;
    setBusy(true);
    try {
      await recordPull();
      try {
        frameRef.current?.contentWindow?.focus();
        frameRef.current?.contentWindow?.print();
      } catch {
        window.open(pdf.url, '_blank');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDownload = async () => {
    if (!pdf) return;
    setBusy(true);
    try {
      await recordPull();
      downloadFile(pdf.blob, pdf.filename);
    } finally {
      setBusy(false);
    }
  };

  const missingQr = pieces.filter((p) => !p.qr_payload_string).length;
  const grouped = style === 'kit' ? groupKits(pieces) : [];
  const kitCount = grouped.length;
  const alreadyKitted = grouped.filter((k) => k.pieces.every((p) => p.kit_status === 'kitted')).length;
  const kitSize = settings ? normalizeKitTagSettings(settings) : null;
  const sizeText = settings
    ? (style === 'kit' ? `${kitSize.width_in}" x ${kitSize.height_in}" kit tags, one per assembly` : `${labelSizeText(settings)} labels, one per page`)
    : 'Loading label settings…';

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            Print {style === 'kit' ? `kit list tags — ${kitCount} assembl${kitCount === 1 ? 'y' : 'ies'}` : `labels — ${pieces.length} piece${pieces.length === 1 ? '' : 's'}`}
          </DialogTitle>
        </DialogHeader>
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Label style">
          {STYLES.map(({ key, label, icon: Icon }) => (
            <Button key={key} type="button" size="sm" role="tab" aria-selected={style === key} variant={style === key ? 'default' : 'outline'} onClick={() => setStyle(key)} className="gap-1.5">
              <Icon className="w-3.5 h-3.5" />{label}
            </Button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          {sizeText} — sizes are set by an admin in Admin → Piece Labels. In the print window pick your label printer and print at actual size (100%).
        </p>
        {style === 'piece' && missingQr > 0 && (
          <p className="text-xs text-amber-600">{missingQr} selected piece{missingQr === 1 ? ' has' : 's have'} no QR code yet and will print without one.</p>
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
        <div className="h-[420px] rounded border bg-muted/30 flex items-center justify-center overflow-hidden">
          {error ? (
            <p className="text-sm text-destructive px-4 text-center">{error}</p>
          ) : pdf ? (
            <iframe ref={frameRef} title="Label preview" src={pdf.url} className="w-full h-full bg-white" />
          ) : (
            <span className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" />Building labels…</span>
          )}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose}>Close</Button>
          <Button variant="outline" disabled={!pdf || busy} onClick={handleDownload}>
            <Download className="w-4 h-4 mr-1.5" />Download PDF
          </Button>
          <Button disabled={!pdf || busy} onClick={handlePrint}><Printer className="w-4 h-4 mr-1.5" />Print</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
