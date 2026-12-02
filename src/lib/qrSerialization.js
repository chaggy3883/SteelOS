// String-payload stub for down-stream routing. This produces a unique
// identifier string, not a rendered scannable barcode image — no QR-rendering
// library exists in this app, and none is being added at this stage.
export function generateQrPayload(receivingLog) {
  const poPart = (receivingLog?.po_number || 'PO').replace(/\s+/g, '');
  const heatPart = (receivingLog?.material_heat_number || 'NOHEAT').replace(/\s+/g, '');
  return `QR-${poPart}-${heatPart}-${Date.now()}`;
}

// pieces.qr_payload_string must be a globally unique scan target independent
// of piece_mark — piece_mark alone repeats legitimately across projects (see
// matchPieceByScan in pieceScan.js), so it can never be the payload on its
// own. `projectLabel` should be the caller's best available project
// identifier (project_number if on hand, else project_id) — combined with
// piece_mark plus a timestamp+random suffix, this is unique even when two
// projects share both a piece_mark and the same millisecond.
export function generatePiecePayload(projectLabel, pieceMark) {
  const projectPart = String(projectLabel || 'PROJ').replace(/\s+/g, '');
  const markPart = String(pieceMark || 'PM').replace(/\s+/g, '');
  const uniquePart = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  return `QR-${projectPart}-${markPart}-${uniquePart}`.toUpperCase();
}

// Kit list tag QR (one per assembly kit — see src/lib/kitList.js). Starts
// with KIT- so it can never equal a piece QR (QR-…); a scan is routed to
// kitting instead of to a piece. Same project + mark + time/random suffix
// scheme as generatePiecePayload, so it's unique across projects too.
export function generateKitPayload(projectLabel, assemblyMark) {
  const projectPart = String(projectLabel || 'PROJ').replace(/\s+/g, '');
  const markPart = String(assemblyMark || 'ASM').replace(/\s+/g, '');
  const uniquePart = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  return `KIT-${projectPart}-${markPart}-${uniquePart}`.toUpperCase();
}

export const isKitPayload = (value) => /^KIT-/i.test(String(value || '').trim());
