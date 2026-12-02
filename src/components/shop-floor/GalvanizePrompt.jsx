import React, { useEffect, useMemo, useState } from 'react';
import { Flame } from 'lucide-react';
import { db } from '@/api/apiClient';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/components/ui/use-toast';
import { needsGalvanizing, galvStatus, GALV_STATUS_LABEL, galvTagCodes } from '@/lib/galvanizing';
import { setNeedsGalvanizing } from '@/lib/galvanizingActions';
import PieceLabelPrintDialog from '@/components/projects/PieceLabelPrintDialog';

// Shop Fabrication → Active Piece, at Paint: if the piece gets galvanized
// (finish code says GALV, or someone switched it on here), print its
// Galvanized QR Label (kettle tag) right here and wire it on. The switch
// lets the worker mark a piece for galvanizing that the detailer file
// doesn't show (or take it off).
export default function GalvanizePrompt({ shopPiece, project }) {
  const { toast } = useToast();
  const [pm, setPm] = useState(null);
  const [printing, setPrinting] = useState(false);

  const load = async () => {
    if (!shopPiece) { setPm(null); return; }
    let row = shopPiece.piece_mark_id ? await db.entities.PieceMark.get(shopPiece.piece_mark_id).catch(() => null) : null;
    if (!row && shopPiece.qr_payload_string) {
      row = (await db.entities.PieceMark.filter({ qr_payload_string: shopPiece.qr_payload_string }, '-created_date', 1).catch(() => []))[0] || null;
    }
    setPm(row);
  };
  useEffect(() => { load(); }, [shopPiece?.id]);
  // Stable list for the dialog (it rebuilds its preview when this changes).
  const dialogPieces = useMemo(() => (pm ? [pm] : []), [pm?.id]);

  if (!pm) return null;
  const needs = needsGalvanizing(pm);
  const status = galvStatus(pm);
  const tagCount = galvTagCodes(pm).length;

  const toggle = async (value) => {
    setPm(await setNeedsGalvanizing(pm, value));
    toast({ title: value ? `${pm.piece_mark} marked for galvanizing` : `${pm.piece_mark} won't be galvanized` });
  };

  return (
    <div className={`rounded-lg border p-3 space-y-2 ${needs ? 'border-amber-500/50 bg-amber-500/10' : 'border-border'}`} data-galvanize-prompt>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold flex items-center gap-2">
          <Flame className={`w-4 h-4 ${needs ? 'text-amber-600' : 'text-muted-foreground'}`} />
          {needs ? 'Gets galvanized' : 'Not galvanized'}
          {needs && status && <span className="text-xs font-normal text-muted-foreground">— {GALV_STATUS_LABEL[status]}</span>}
        </p>
        <label className="flex items-center gap-2 text-xs">
          Needs galvanizing
          <Switch checked={needs} onCheckedChange={toggle} aria-label="Needs galvanizing" />
        </label>
      </div>
      {needs && (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" className="gap-1.5" onClick={() => setPrinting(true)} data-print-galv>
            <Flame className="w-3.5 h-3.5" />{pm.galv_tag_printed_at ? 'Reprint' : 'Print'} Galvanized QR Label{tagCount > 1 ? `s (${tagCount})` : ''}
          </Button>
          <span className="text-xs text-muted-foreground">
            {pm.galv_tag_printed_at
              ? `Printed ${new Date(pm.galv_tag_printed_at).toLocaleString()}${pm.galv_tag_print_count > 1 ? ` (${pm.galv_tag_print_count} times)` : ''}.`
              : 'Wire it on before the piece leaves for the galvanizer — the sticker burns off in the kettle.'}
          </span>
        </div>
      )}
      <PieceLabelPrintDialog
        open={printing}
        onClose={() => setPrinting(false)}
        pieces={dialogPieces}
        project={project}
        initialStyle="galvanized"
        source="paint"
        onChanged={load}
      />
    </div>
  );
}
