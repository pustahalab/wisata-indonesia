const test = require('node:test');
const assert = require('node:assert');
const { setup } = require('./helpers');
const { inventoryAvailability, consumeInventory, restoreInventory, toPackageValidationData } = require('../src/adapter');
// validatePackage ada di folder Sprint-4 (repo). Bila arsip ini dijalankan sendirian, tes integrasinya dilewati.
let validatePackage = null;
try { ({ validatePackage } = require('../../Sprint-4/package_validation.js')); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; }

test('format inventaris (cek, potong, kembalikan): accommodation & transport', () => {
  const { acc, trn, room, car } = setup();
  assert.deepStrictEqual(inventoryAvailability(acc, trn, { itemType: 'accommodation', itemId: room.room_id, date: '2026-12-22' }),
    { itemType: 'accommodation', itemId: room.room_id, date: '2026-12-22', totalQuota: 3, soldQuota: 0, availableQuota: 3 });
  consumeInventory(acc, trn, { itemType: 'accommodation', itemId: room.room_id, date: '2026-12-22', quantity: 2, bookingRef: 'RES-1:a' });
  assert.strictEqual(inventoryAvailability(acc, trn, { itemType: 'accommodation', itemId: room.room_id, date: '2026-12-22' }).availableQuota, 1);
  consumeInventory(acc, trn, { itemType: 'transport', itemId: car.transport_id, date: '2026-12-22', quantity: 1, bookingRef: 'RES-1:b' });
  assert.strictEqual(inventoryAvailability(acc, trn, { itemType: 'transport', itemId: car.transport_id, date: '2026-12-22' }).availableQuota, 1);
  restoreInventory(acc, trn, { itemType: 'accommodation', bookingRef: 'RES-1:a' });
  restoreInventory(acc, trn, { itemType: 'transport', bookingRef: 'RES-1:b' });
  assert.strictEqual(inventoryAvailability(acc, trn, { itemType: 'accommodation', itemId: room.room_id, date: '2026-12-22' }).availableQuota, 3);
  assert.strictEqual(inventoryAvailability(acc, trn, { itemType: 'transport', itemId: 'x', date: '2026-12-22' }), null);
  assert.throws(() => inventoryAvailability(acc, trn, { itemType: 'ticket', itemId: 'x', date: '2026-12-22' }), (e) => e.code === 'VALIDATION_ERROR');
});

test('kalender penginapan/armada dipakai validatePackage (validasi paket)', { skip: !validatePackage && '../../Sprint-4/package_validation.js tidak ditemukan' }, () => {
  const { acc, trn, room, car } = setup();
  const dates = ['2026-12-22', '2026-12-23'];
  acc.setCalendar('owner-1', room.room_id, { from: '2026-12-23', to: '2026-12-23', closed: true });
  const data = toPackageValidationData(acc, trn, { lodgings: [{ id: 1, room_id: room.room_id }], fleets: [{ id: 1, transport_id: car.transport_id }], dates });
  const pkg = { name: 'Paket', trip_type: 'private', max_pax: 6, items: [
    { type: 'lodging', ref_id: 1, day: 1, quantity: 3 }, { type: 'fleet', ref_id: 1, day: 1, quantity: 1 } ] };
  assert.strictEqual(validatePackage(pkg, data, '2026-12-22', 6).valid, true);
  // malam ke-2 ditutup pemilik -> paket tidak valid
  const pkg2 = { ...pkg, items: [{ type: 'lodging', ref_id: 1, day: 2, quantity: 1 }] };
  const r = validatePackage(pkg2, data, '2026-12-22', 2);
  assert.strictEqual(r.valid, false);
  assert.match(r.results[0].reason, /Kamar tersedia 0 < 1/);
});
