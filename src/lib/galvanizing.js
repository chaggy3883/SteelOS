// Galvanizing — pure helpers (no db). The Galvanized QR Label (kettle tag) is
// a durable metal tag wired to a piece before it goes to the galvanizer; the
// paper QR sticker burns off in the zinc bath, so the kettle tag carries the
// piece's OWN QR code (the same one on its sticker) and every scan in SteelOS
// keeps working on the galvanized piece.
//
// Small parts (a loose-part PieceMark with quantity > 1, e.g. 50 clips) get
// one tag per physical part: the piece's QR code + "-U01", "-U02", … so each
// tag is unique and no code is ever reused. Scanning one resolves to the
// piece (see matchPieceByScan / parseUnitCode).
//
// Status on the PieceMark (galv_status): needs (marked for galvanizing) →
// at_galvanizer (sent) → returned (back in the shop). A re-dip sends a
// returned piece back with the same tag (galv_dip_count goes up).

export const GALV_STATUS_LABEL = {
  needs: 'Needs galvanizing',
  at_galvanizer: 'At the galvanizer',
  returned: 'Back from galvanizer',
};

// Finish code says galvanized (GALV, "HDG", "HOT DIP"), unless someone
// switched it off by hand; or switched on by hand (needs_galvanizing).
export function needsGalvanizing(pm) {
  if (!pm) return false;
  if (pm.needs_galvanizing === true) return true;
  if (pm.needs_galvanizing === false) return false;
  return /\bGALV|\bHDG\b|HOT[\s-]*DIP/i.test(String(pm.finish || ''));
}

// Where it stands: the stored status, else 'needs' when it needs galvanizing.
export const galvStatus = (pm) => pm?.galv_status || (needsGalvanizing(pm) ? 'needs' : null);

// How many kettle tags a piece takes: one per physical part for a loose part
// / bolt / misc metal entered as a quantity; one for a shop piece.
export function galvUnitCount(pm) {
  const qty = Math.floor(Number(pm?.quantity) || 1);
  const multi = pm?.item_type && pm.item_type !== 'Piece_Mark';
  return multi && qty > 1 ? qty : 1;
}

const pad = (n, of) => String(n).padStart(String(of).length < 2 ? 2 : String(of).length, '0');

// The code printed on each of a piece's kettle tags:
// [{ code, unit, of }] — unit/of null for a single-tag piece.
export function galvTagCodes(pm) {
  const base = pm?.qr_payload_string || '';
  const of = galvUnitCount(pm);
  if (of === 1) return [{ code: base, unit: null, of: null }];
  return Array.from({ length: of }, (_, i) => ({ code: base ? `${base}-U${pad(i + 1, of)}` : '', unit: i + 1, of }));
}

// "QR-…-U07" -> { base: "QR-…", unit: 7 }; anything else -> { base: value, unit: null }.
export function parseUnitCode(value) {
  const v = String(value || '').trim();
  const m = v.match(/^(.*)-U(\d+)$/i);
  return m ? { base: m[1], unit: Number(m[2]) } : { base: v, unit: null };
}

// Whole days the piece has been at the galvanizer (or was, if returned).
export function daysAtGalvanizer(pm, now = new Date()) {
  if (!pm?.galv_sent_at) return null;
  const end = pm.galv_status === 'returned' && pm.galv_returned_at ? new Date(pm.galv_returned_at) : new Date(now);
  return Math.max(0, Math.floor((end - new Date(pm.galv_sent_at)) / 86400000));
}

// Units back so far for a multi-tag piece, as a Set of unit numbers.
export const unitsReturned = (pm) => new Set((pm?.galv_units_returned || []).map(Number));

// Rows for the LabeLase Producer import (one per tag). Producer lays out and
// marks the tag; SteelOS supplies the data. Columns are stable — map them to
// the tag template's fields once.
export const GALV_CSV_HEADER = ['QR Code', 'Serial', 'Job Number', 'Job Name', 'Piece Mark', 'Part', 'Of', 'Sequence', 'Weight (lbs)', 'Finish'];
export function galvCsvRows(pieceMarks, projectsById = new Map()) {
  const rows = [];
  pieceMarks.forEach((pm) => {
    const project = projectsById.get(pm.project_id) || {};
    galvTagCodes(pm).forEach((t) => rows.push([
      t.code,
      pm.serial_number || '',
      project.project_number || '',
      project.name || '',
      pm.piece_mark || '',
      t.unit ?? '',
      t.of ?? '',
      pm.sequence || '',
      Number(pm.weight_lbs) || '',
      pm.finish || '',
    ]));
  });
  return rows;
}
