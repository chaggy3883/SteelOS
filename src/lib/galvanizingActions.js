// Galvanizing — the db side: kettle tags printed, pieces sent to and
// received back from the galvanizer, re-dips. Status lives on the PieceMark
// (galvanizing.js); each step is also a piece_timing_events row on the
// matching shop piece so it shows in the piece's history and the Overview.
import { db } from '@/api/apiClient';
import { generatePiecePayload, isKitPayload } from '@/lib/qrSerialization';
import { normalizeScanValue } from '@/lib/pieceScan';
import { galvUnitCount, parseUnitCode, unitsReturned } from '@/lib/galvanizing';

const nowIso = () => new Date().toISOString();

async function shopEvent(pm, eventType, by, notes) {
  const shopPieces = await db.entities.pieces.filter({ piece_mark_id: pm.id }, '-created_date', 5).catch(() => []);
  for (const sp of shopPieces) {
    await db.entities.piece_timing_events.create({
      piece_id: sp.id, station_id: null, event_type: eventType, scanned_by: by || 'Unknown', scanned_at: nowIso(), notes: notes || null,
    }).catch(() => null);
  }
}

// Every piece needs its own QR code before a tag can carry it. Codes are
// made once and kept, so one is never reused for another piece.
export async function ensurePieceQrCodes(pieceMarks, projectsById = new Map()) {
  const out = [];
  for (const pm of pieceMarks) {
    if (pm.qr_payload_string) { out.push(pm); continue; }
    const project = projectsById.get(pm.project_id);
    const code = generatePiecePayload(project?.project_number || pm.project_id, pm.piece_mark);
    out.push(await db.entities.PieceMark.update(pm.id, { qr_payload_string: code }));
  }
  return out;
}

// What a typed or scanned value means: a kit tag (its pieces), a piece's QR /
// small-part tag / serial (that piece), or a piece mark (every piece with that
// mark — the caller picks when several projects share it).
// -> { pieces: PieceMark[], kind: 'kit'|'code'|'mark'|'none', unit }
export async function findPieceMarksByCode(value) {
  const raw = String(value || '').trim();
  if (!raw) return { pieces: [], kind: 'none', unit: null };
  const all = await db.entities.PieceMark.list('-created_date', 20000);
  const norm = normalizeScanValue(raw);
  if (isKitPayload(raw)) {
    return { pieces: all.filter((p) => normalizeScanValue(p.kit_qr_payload_string) === norm), kind: 'kit', unit: null };
  }
  const { base, unit } = parseUnitCode(raw);
  const byCode = all.find((p) => normalizeScanValue(p.qr_payload_string) === norm)
    || (unit != null ? all.find((p) => normalizeScanValue(p.qr_payload_string) === normalizeScanValue(base)) : null)
    || all.find((p) => p.serial_number && normalizeScanValue(p.serial_number) === norm);
  if (byCode) return { pieces: [byCode], kind: 'code', unit: byCode.qr_payload_string && normalizeScanValue(byCode.qr_payload_string) !== norm ? unit : null };
  const byMark = all.filter((p) => normalizeScanValue(p.piece_mark) === norm || normalizeScanValue(p.assembly_mark) === norm);
  return { pieces: byMark, kind: byMark.length ? 'mark' : 'none', unit: null };
}

export async function setNeedsGalvanizing(pm, value) {
  return db.entities.PieceMark.update(pm.id, {
    needs_galvanizing: value,
    // Switched off before it went out: drop the waiting status too.
    ...(value === false && pm.galv_status === 'needs' ? { galv_status: null } : {}),
    ...(value === true && !pm.galv_status ? { galv_status: 'needs' } : {}),
  });
}

export async function recordGalvTagsPrinted(pieceMarks, { by = '' } = {}) {
  const out = [];
  for (const pm of pieceMarks) {
    const updated = await db.entities.PieceMark.update(pm.id, {
      galv_tag_printed_at: nowIso(),
      galv_tag_print_count: (Number(pm.galv_tag_print_count) || 0) + 1,
      galv_status: pm.galv_status || 'needs',
    });
    await shopEvent(pm, 'galv_tag_printed', by, pm.galv_tag_printed_at ? 'Reprint' : null);
    out.push(updated);
  }
  return out;
}

// Sends pieces out. redip: a returned piece going back for another dip —
// same kettle tag, dip count goes up.
export async function sendToGalvanizer(pieceMarks, { by = '', redip = false } = {}) {
  const out = [];
  for (const pm of pieceMarks) {
    const dips = (Number(pm.galv_dip_count) || 0) + 1;
    const updated = await db.entities.PieceMark.update(pm.id, {
      galv_status: 'at_galvanizer',
      galv_sent_at: nowIso(),
      galv_sent_by: by || null,
      galv_returned_at: null,
      galv_returned_by: null,
      galv_units_returned: [],
      galv_dip_count: dips,
    });
    await shopEvent(pm, 'galv_sent', by, redip || dips > 1 ? `Re-dip (dip ${dips})` : null);
    out.push(updated);
  }
  return out;
}

// One kettle tag scanned back in. A small part's tag (unit) counts that part;
// the piece is back once every part is. -> { piece, complete, back, of }
export async function receiveFromGalvanizer(pm, { unit = null, by = '' } = {}) {
  const of = galvUnitCount(pm);
  const back = unitsReturned(pm);
  if (of > 1 && unit != null) back.add(Number(unit));
  const complete = of === 1 || unit == null || back.size >= of;
  const updated = await db.entities.PieceMark.update(pm.id, {
    galv_units_returned: [...back].sort((a, b) => a - b),
    ...(complete ? { galv_status: 'returned', galv_returned_at: nowIso(), galv_returned_by: by || null } : {}),
  });
  if (complete) await shopEvent(pm, 'galv_returned', by, (Number(pm.galv_dip_count) || 0) > 1 ? `Back from re-dip ${pm.galv_dip_count}` : null);
  return { piece: updated, complete, back: of > 1 ? back.size : 1, of };
}
