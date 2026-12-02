// The company's label printers and the tag print queue.
//
// Printers (Company.label_printers, Admin → Piece Labels): any number of
// both kinds —
//   sticker  QR sticker printers: Standard QR Labels and Kit List tags
//   kettle   metal kettle tag printers (e.g. LabeLase): Galvanized QR Labels
// output 'pdf' prints through the printer's Windows driver; 'csv' downloads a
// data file for the printer's own software (LabeLase Producer).
//
// A tag can be printed right where you are, or sent to another printer's
// queue (TagPrintJob) — e.g. the office or shipping sends a reprint to the
// one kettle tag printer at Paint, and whoever is there prints it from Shop
// Management → Label Printing → Print queue.
import { db } from '@/api/apiClient';

export const TAG_KINDS = {
  standard: { label: 'Standard QR Label', printerKind: 'sticker' },
  galvanized: { label: 'Galvanized QR Label', printerKind: 'kettle' },
  kit: { label: 'Kit List tag', printerKind: 'sticker' },
};

export const PRINTER_KIND_LABEL = { sticker: 'QR sticker printer', kettle: 'Kettle tag printer' };

const newId = () => `printer-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function normalizePrinters(raw) {
  return (Array.isArray(raw) ? raw : [])
    .filter((p) => p && String(p.name || '').trim())
    .map((p) => ({
      id: p.id || newId(),
      name: String(p.name).trim(),
      kind: p.kind === 'kettle' ? 'kettle' : 'sticker',
      location: String(p.location || '').trim(),
      output: p.output === 'csv' ? 'csv' : 'pdf',
    }));
}

export const newPrinter = (kind = 'sticker') => ({ id: newId(), name: '', kind, location: '', output: kind === 'kettle' ? 'csv' : 'pdf' });

export const printersFor = (company, tagKind) => {
  const want = TAG_KINDS[tagKind]?.printerKind;
  return normalizePrinters(company?.label_printers).filter((p) => p.kind === want);
};

export async function queueTagJob({ printer, tagKind, pieceMarks, tagCount, summary, requestedBy, source }) {
  return db.entities.TagPrintJob.create({
    printer_id: printer.id,
    tag_kind: tagKind,
    piece_mark_ids: pieceMarks.map((p) => p.id),
    tag_count: tagCount ?? pieceMarks.length,
    summary: summary || pieceMarks.map((p) => p.piece_mark).join(', '),
    requested_by: requestedBy || '',
    requested_at: new Date().toISOString(),
    source: source || '',
    status: 'queued',
  });
}

export const markTagJob = (job, status, by) => db.entities.TagPrintJob.update(job.id, {
  status,
  ...(status === 'printed' ? { printed_at: new Date().toISOString(), printed_by: by || null } : {}),
});
