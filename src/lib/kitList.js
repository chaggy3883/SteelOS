// Kit List tags — pure helpers (no db). A kit list tag goes on the bundle of
// parts pulled for one assembly: the assembly mark, its main member and every
// part that gets fit to it, with per-assembly and total quantities. It has
// its own QR code (KIT-…, see generateKitPayload in qrSerialization.js),
// separate from each piece's QR (QR-…), so scanning the tag marks the
// assembly as kitted (pulled and ready for fabrication) instead of moving a
// piece through a station.
//
// One tag per assembly: the selected PieceMarks are grouped by assembly_mark
// (2B2-1, 2B2-2 … are copies of 2B2); a piece with no assembly_mark is its
// own kit.

// "W14X48" -> { family: 'W', size: '14 x 48' }; "L4X3-1/2X3/8" -> L / 4 x 3-1/2 x 3/8.
export function splitProfile(profile) {
  const p = String(profile || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!p) return { family: '', size: '' };
  const m = p.match(/^([A-Z]+)(.*)$/);
  if (!m) return { family: '', size: p };
  const size = m[2].replace(/X/g, ' x ').replace(/\s+/g, ' ').trim();
  return { family: m[1], size };
}

// "W14X48" -> "W 14 x 48" (the parts list's description style).
export const spacedProfile = (profile) => {
  const { family, size } = splitProfile(profile);
  return [family, size].filter(Boolean).join(' ');
};

export const kitKey = (pieceMark) => String(pieceMark.assembly_mark || pieceMark.piece_mark || pieceMark.id);

// Selected PieceMarks -> kits, in the order first seen.
export function groupKits(pieceMarks) {
  const byKey = new Map();
  (pieceMarks || []).forEach((pm) => {
    const key = `${pm.project_id || ''}|${kitKey(pm)}`;
    if (!byKey.has(key)) byKey.set(key, { key, mark: kitKey(pm), projectId: pm.project_id, pieces: [] });
    byKey.get(key).pieces.push(pm);
  });
  return [...byKey.values()].map((kit) => ({
    ...kit,
    copies: kit.pieces.length,
    // Every copy carries the same bill of material; use the first.
    first: kit.pieces[0],
  }));
}

const qtyOf = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 1;
};

// The rows on the tag: main member first, then the parts, then hardware.
// `x{each} ({total})` — each per assembly, total for the copies in this kit.
export function kitRows(kit) {
  const pm = kit.first || {};
  const rows = [];
  const main = pm.main_member;
  if (main && (main.profile || main.part_mark)) {
    rows.push({
      mark: main.part_mark || kit.mark,
      each: qtyOf(main.quantity_per_assembly),
      profile: main.profile || pm.material_profile || '',
      grade: main.grade || pm.material_grade || '',
      length: main.length || pm.finished_length || '',
    });
  } else if (pm.material_profile || pm.material_shape) {
    rows.push({
      mark: pm.piece_mark || kit.mark,
      each: 1,
      profile: pm.material_profile || pm.material_shape || '',
      grade: pm.material_grade || '',
      length: pm.finished_length || '',
    });
  }
  (Array.isArray(pm.parts) ? pm.parts : []).forEach((part) => {
    rows.push({
      mark: part.part_mark || '-',
      each: qtyOf(part.quantity_per_assembly ?? part.quantity),
      profile: part.profile || part.description || '',
      grade: part.grade || '',
      length: part.length || '',
    });
  });
  return rows.map((r) => ({
    ...r,
    total: r.each * kit.copies,
    description: [spacedProfile(r.profile), r.grade].filter(Boolean).join(' '),
  }));
}

const fmtStamp = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  const yy = String(d.getFullYear()).slice(2);
  const date = `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}/${yy}`;
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return `${date} ${time}`;
};

// Everything printed on one kit tag.
//   pulled — { at, by } when the kit was (or is being) pulled, else null.
export function kitTagValues(kit, { project, sequenceAreas = [], pulled = null, printedAt = new Date().toISOString() } = {}) {
  const pm = kit.first || {};
  const main = pm.main_member || {};
  const { family, size } = splitProfile(main.profile || pm.material_profile || pm.material_shape || '');
  const area = sequenceAreas.find((a) => a.id === pm.sequence_area_id);
  const sequence = area?.name || pm.sequence || '';
  const workPackage = pm.lot || pm.phase || '';
  const spec = [
    family,
    size,
    main.grade || pm.material_grade || '',
    main.length || pm.finished_length || '',
    sequence ? (/^seq/i.test(sequence) ? sequence : `Seq ${sequence}`) : '',
    workPackage ? (/^wp/i.test(workPackage) ? workPackage : `WP ${workPackage}`) : '',
  ].filter(Boolean);
  const rows = kitRows(kit);
  // Already kitted: when and by whom it really was. Otherwise the pull being
  // recorded with this print (if any).
  const kitPulled = pm.kitted_at ? { at: pm.kitted_at, by: pm.kitted_by || '' } : pulled;
  return {
    mark: kit.mark,
    jobNumber: project?.project_number || '',
    jobName: project?.name || '',
    spec: spec.join(' | '),
    rows,
    partCount: rows.length,
    copies: kit.copies,
    qr: pm.kit_qr_payload_string || '',
    pulledText: kitPulled ? ['Pulled', fmtStamp(kitPulled.at), kitPulled.by].filter(Boolean).join(' | ') : 'Pulled | ________________ | ________________',
    printedText: `Printed ${fmtStamp(printedAt)}`,
  };
}
