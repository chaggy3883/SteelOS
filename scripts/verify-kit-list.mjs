// node scripts/verify-kit-list.mjs — checks src/lib/kitList.js
import assert from 'node:assert/strict';
import { splitProfile, groupKits, kitRows, kitTagValues } from '../src/lib/kitList.js';

assert.deepEqual(splitProfile('W14X48'), { family: 'W', size: '14 x 48' });
assert.deepEqual(splitProfile('L4X3-1/2X3/8'), { family: 'L', size: '4 x 3-1/2 x 3/8' });
assert.deepEqual(splitProfile('HSS6X6X1/4'), { family: 'HSS', size: '6 x 6 x 1/4' });

const base = {
  project_id: 'A', assembly_mark: 'B190', material_grade: 'A992', sequence: '2', lot: '2',
  main_member: { part_mark: 'B190', quantity_per_assembly: 1, profile: 'W14X48', length: "13'-10 1/4\"", grade: 'A992' },
  parts: [{ part_mark: 'a20', quantity_per_assembly: 4, profile: 'L4X3-1/2X3/8', length: '0\'-8 1/2"', grade: 'A36' }],
};
const kits = groupKits([{ ...base, id: '1', piece_mark: 'B190-1' }, { ...base, id: '2', piece_mark: 'B190-2' }, { id: '3', project_id: 'A', piece_mark: 'P7', material_profile: 'PL1/2X6' }]);
assert.equal(kits.length, 2); assert.equal(kits[0].copies, 2);
const rows = kitRows(kits[0]);
assert.deepEqual(rows.map((r) => [r.mark, r.each, r.total, r.description]), [['B190', 1, 2, 'W 14 x 48 A992'], ['a20', 4, 8, 'L 4 x 3-1/2 x 3/8 A36']]);
const v = kitTagValues(kits[0], { project: { project_number: 'SC-2026', name: 'Sandbox' }, pulled: { at: '2026-09-20T15:42:00', by: 'Myers Berry' } });
assert.equal(v.spec, "W | 14 x 48 | A992 | 13'-10 1/4\" | Seq 2 | WP 2");
assert.equal(v.partCount, 2);
assert.ok(v.pulledText.startsWith('Pulled | 09/20/26') && v.pulledText.endsWith('Myers Berry'));
// Already kitted keeps its own pull info.
const done = groupKits([{ ...base, id: '9', kitted_at: '2026-09-01T08:00:00', kitted_by: 'Al' }]);
assert.ok(kitTagValues(done[0], { pulled: { at: '2026-12-01T08:00:00', by: 'Bo' } }).pulledText.endsWith('Al'));
// Loose piece kit: its own profile as the only row.
assert.deepEqual(kitRows(kits[1]).map((r) => r.description), ['PL 1/2 x 6']);
console.log('kit list checks passed');
