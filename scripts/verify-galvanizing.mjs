// node scripts/verify-galvanizing.mjs — checks src/lib/galvanizing.js and the
// small-part tag scan in src/lib/pieceScan.js.
import assert from 'node:assert/strict';
import { needsGalvanizing, galvStatus, galvTagCodes, parseUnitCode, galvUnitCount, daysAtGalvanizer, galvCsvRows, GALV_CSV_HEADER } from '../src/lib/galvanizing.js';
import { matchPieceByScan } from '../src/lib/pieceScan.js';

assert.equal(needsGalvanizing({ finish: 'GALV' }), true);
assert.equal(needsGalvanizing({ finish: 'SC1E BC1E' }), false);
assert.equal(needsGalvanizing({ finish: 'hot dip' }), true);
assert.equal(needsGalvanizing({ finish: 'GALV', needs_galvanizing: false }), false);
assert.equal(needsGalvanizing({ finish: '', needs_galvanizing: true }), true);
assert.equal(galvStatus({ finish: 'GALV' }), 'needs');
assert.equal(galvStatus({ finish: 'GALV', galv_status: 'at_galvanizer' }), 'at_galvanizer');
assert.equal(galvStatus({ finish: 'PAINT' }), null);

// Shop piece: one tag with the piece's own code.
const beam = { qr_payload_string: 'QR-26-8-B1-ABC', item_type: 'Piece_Mark', quantity: 1 };
assert.deepEqual(galvTagCodes(beam), [{ code: 'QR-26-8-B1-ABC', unit: null, of: null }]);
// Small parts: one tag per part, unique, from the same code.
const clips = { qr_payload_string: 'QR-26-8-C1-XYZ', item_type: 'Loose_Part', quantity: 12 };
const codes = galvTagCodes(clips);
assert.equal(galvUnitCount(clips), 12); assert.equal(codes.length, 12);
assert.equal(codes[0].code, 'QR-26-8-C1-XYZ-U01'); assert.equal(codes[11].code, 'QR-26-8-C1-XYZ-U12');
assert.equal(new Set(codes.map((c) => c.code)).size, 12);
assert.deepEqual(parseUnitCode('QR-26-8-C1-XYZ-U07'), { base: 'QR-26-8-C1-XYZ', unit: 7 });
assert.deepEqual(parseUnitCode('QR-26-8-B1-ABC'), { base: 'QR-26-8-B1-ABC', unit: null });
// A Piece_Mark with quantity still gets one tag (shop pieces are one per record).
assert.equal(galvUnitCount({ item_type: 'Piece_Mark', quantity: 3 }), 1);

// Scanning a small part's tag finds the piece; the beam's own code still works.
const pieces = [{ id: 'b', ...beam }, { id: 'c', ...clips }];
assert.equal(matchPieceByScan(pieces, 'qr-26-8-c1-xyz-u03').piece.id, 'c');
assert.equal(matchPieceByScan(pieces, 'QR-26-8-B1-ABC').piece.id, 'b');

assert.equal(daysAtGalvanizer({ galv_sent_at: '2026-12-01T08:00:00', galv_status: 'returned', galv_returned_at: '2026-12-05T09:00:00' }), 4);
const rows = galvCsvRows([{ ...clips, piece_mark: 'C1', project_id: 'A', serial_number: 'HAN-1', weight_lbs: 24 }], new Map([['A', { project_number: '26-8', name: 'Job' }]]));
assert.equal(rows.length, 12); assert.equal(rows[0].length, GALV_CSV_HEADER.length);
assert.deepEqual(rows[2].slice(0, 7), ['QR-26-8-C1-XYZ-U03', 'HAN-1', '26-8', 'Job', 'C1', 3, 12]);
console.log('galvanizing checks passed');
