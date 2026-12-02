// node scripts/verify-station-gates.mjs — station rules in src/lib/shopStations.js
import assert from 'node:assert/strict';
import { buildShopStationConfig, inspectionGateBlock, requiredCertFor } from '../src/lib/shopStations.js';

const stock = buildShopStationConfig(null);
const qaPass = [{ piece_id: 'p1', stage: '2_Weld', status: 'Approved' }];
// Stock rules: Paint needs a passed weld inspection; others don't.
const block = inspectionGateBlock({ stationId: 6, pieceId: 'p1', pieceLabel: 'B1', qaInspections: [] }, stock);
assert.equal(block.title, "B1 can't start at Paint yet");
assert.match(block.message, /weld inspection/);
assert.equal(inspectionGateBlock({ stationId: 6, pieceId: 'p1', qaInspections: qaPass }, stock), null);
assert.equal(inspectionGateBlock({ stationId: 4, pieceId: 'p1', qaInspections: [] }, stock), null);
// Expedite override skips it.
assert.equal(inspectionGateBlock({ stationId: 6, pieceId: 'p1', qaInspections: [], overrides: [{ piece_id: 'p1', override_type: 'Expedite_Part' }] }, stock), null);
// Certifications: stock Shot Blaster OSHA 10, Iron Worker Rigging.
assert.equal(requiredCertFor(2, stock), 'OSHA_10'); assert.equal(requiredCertFor(3, stock), 'Rigging'); assert.equal(requiredCertFor(4, stock), null);
// A company list saved before the rules existed keeps the old rules.
const old = buildShopStationConfig({ shop_stations: [{ id: 6, name: 'Paint Booth' }, { id: 2, name: 'Blast' }] });
assert.ok(inspectionGateBlock({ stationId: 6, pieceId: 'p1', qaInspections: [] }, old));
assert.equal(requiredCertFor(2, old), 'OSHA_10');
// A company that turned the Paint rule off, and put a layout check on Drill.
const custom = buildShopStationConfig({ shop_stations: [{ id: 6, name: 'Paint', requires_inspection: null }, { id: 4, name: 'Drill', requires_inspection: '1_Layout', required_cert: 'Forklift' }] });
assert.equal(inspectionGateBlock({ stationId: 6, pieceId: 'p1', qaInspections: [] }, custom), null);
assert.match(inspectionGateBlock({ stationId: 4, pieceId: 'p1', qaInspections: [] }, custom).message, /layout/);
assert.equal(requiredCertFor(4, custom), 'Forklift');
console.log('station gate checks passed');
