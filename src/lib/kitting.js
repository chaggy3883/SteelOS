// Kitting: an assembly's parts pulled and bundled, ready for fabrication.
// Recorded on every PieceMark copy in the kit (kit_status / kitted_at /
// kitted_by) and as a 'kitted' piece_timing_events row on each matching shop
// piece, so it shows in the piece's history and on Shop Management →
// Overview's scan counts. See src/lib/kitList.js for what a kit is.
import { db } from '@/api/apiClient';
import { generateKitPayload, isKitPayload } from '@/lib/qrSerialization';
import { normalizeScanValue } from '@/lib/pieceScan';

// Gives each kit one KIT- QR shared by all its copies (reusing one already
// on a copy when they all agree). Returns the kits with refreshed pieces.
export async function ensureKitQrCodes(kits, project) {
  const label = project?.project_number || project?.id || 'PROJ';
  const out = [];
  for (const kit of kits) {
    const codes = [...new Set(kit.pieces.map((p) => p.kit_qr_payload_string).filter(Boolean))];
    const allHaveSame = codes.length === 1 && kit.pieces.every((p) => p.kit_qr_payload_string === codes[0]);
    if (allHaveSame) { out.push(kit); continue; }
    const code = generateKitPayload(label, kit.mark);
    const pieces = [];
    for (const p of kit.pieces) {
      pieces.push(await db.entities.PieceMark.update(p.id, { kit_qr_payload_string: code }));
    }
    out.push({ ...kit, pieces, first: pieces[0] });
  }
  return out;
}

// Marks the kits' copies kitted (skips copies already kitted). Returns how
// many copies were newly marked.
export async function markKitsKitted(kits, { by = '', at = new Date().toISOString() } = {}) {
  let marked = 0;
  for (const kit of kits) {
    const todo = kit.pieces.filter((p) => p.kit_status !== 'kitted');
    if (!todo.length) continue;
    for (const p of todo) {
      await db.entities.PieceMark.update(p.id, { kit_status: 'kitted', kitted_at: at, kitted_by: by || null });
    }
    marked += todo.length;
    // History on each shop piece built from these copies.
    const shopPieces = (await Promise.all(todo.map((p) => db.entities.pieces.filter({ piece_mark_id: p.id }, '-created_date', 5).catch(() => [])))).flat();
    for (const sp of shopPieces) {
      await db.entities.piece_timing_events.create({
        piece_id: sp.id,
        station_id: null,
        event_type: 'kitted',
        scanned_by: by || 'Unknown',
        scanned_at: at,
        notes: `Kit ${kit.mark} pulled — ready for fabrication`,
      }).catch(() => null);
    }
  }
  return marked;
}

// A scanned code that's a kit QR -> { kit: { mark, pieces }, alreadyKitted }
// or null when it isn't one (or matches nothing).
export async function findKitByScan(scanValue) {
  if (!isKitPayload(scanValue)) return null;
  const code = normalizeScanValue(scanValue);
  const all = await db.entities.PieceMark.list('-created_date', 20000);
  const pieces = all.filter((p) => normalizeScanValue(p.kit_qr_payload_string) === code);
  if (!pieces.length) return { kit: null, alreadyKitted: false };
  const mark = pieces[0].assembly_mark || pieces[0].piece_mark;
  return { kit: { mark, pieces, first: pieces[0], copies: pieces.length }, alreadyKitted: pieces.every((p) => p.kit_status === 'kitted') };
}
