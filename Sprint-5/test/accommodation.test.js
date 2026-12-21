const test = require('node:test');
const assert = require('node:assert');
const { setup } = require('./helpers');

const code = (c) => (e) => e.code === c;

test('kalender default mengikuti stok & harga dasar tipe kamar', () => {
  const { acc, room } = setup();
  const days = acc.getCalendar(room.room_id, '2026-12-22', '2026-12-24');
  assert.strictEqual(days.length, 3);
  assert.deepStrictEqual([days[0].available, days[0].price, days[0].closed], [3, 350000, false]);
});

test('pemilik dapat mengatur stok, harga, dan menutup tanggal', () => {
  const { acc, room } = setup();
  acc.setCalendar('owner-1', room.room_id, { from: '2026-12-24', to: '2026-12-26', price: 500000, total_rooms: 2 });
  acc.setCalendar('owner-1', room.room_id, { from: '2026-12-25', to: '2026-12-25', closed: true });
  const d = Object.fromEntries(acc.getCalendar(room.room_id, '2026-12-24', '2026-12-26').map((x) => [x.date, x]));
  assert.strictEqual(d['2026-12-24'].available, 2);
  assert.strictEqual(d['2026-12-24'].price, 500000);
  assert.strictEqual(d['2026-12-25'].available, 0);
  // price null mengembalikan ke harga dasar
  acc.setCalendar('owner-1', room.room_id, { from: '2026-12-24', to: '2026-12-24', price: null });
  assert.strictEqual(acc.getCalendar(room.room_id, '2026-12-24', '2026-12-24')[0].price, 350000);
});

test('bukan pemilik ditolak (403) & kamar tak dikenal 404', () => {
  const { acc, room } = setup();
  assert.throws(() => acc.setCalendar('owner-lain', room.room_id, { from: '2026-12-24', to: '2026-12-24', closed: true }), code('FORBIDDEN'));
  assert.throws(() => acc.setCalendar('owner-1', 'tidak-ada', { from: '2026-12-24', to: '2026-12-24', closed: true }), code('NOT_FOUND'));
});

test('validasi input kalender', () => {
  const { acc, room } = setup();
  const set = (b) => () => acc.setCalendar('owner-1', room.room_id, b);
  assert.throws(set({ from: '2026-12-24', to: '2026-12-23', closed: true }), code('VALIDATION_ERROR'));   // to < from
  assert.throws(set({ from: '2026-02-30', to: '2026-03-01', closed: true }), code('VALIDATION_ERROR'));   // tanggal tak valid
  assert.throws(set({ from: '2026-12-24', to: '2026-12-24' }), code('VALIDATION_ERROR'));                 // tak ada perubahan
  assert.throws(set({ from: '2026-12-24', to: '2026-12-24', total_rooms: 4 }), code('VALIDATION_ERROR')); // > kapasitas fisik
  assert.throws(set({ from: '2026-12-24', to: '2026-12-24', total_rooms: -1 }), code('VALIDATION_ERROR'));
  assert.throws(set({ from: '2026-12-24', to: '2026-12-24', price: -5 }), code('VALIDATION_ERROR'));
  assert.throws(set({ from: '2026-12-24', to: '2026-12-24', price: NaN }), code('VALIDATION_ERROR'));
  assert.throws(set({ from: '2026-12-24', to: '2028-12-24', closed: true }), code('RANGE_TOO_LONG'));
  assert.throws(set({ from: '2026-12-20', to: '2026-12-22', closed: true }), code('PAST_DATE'));
});

test('stok tidak boleh dikurangi di bawah kamar terpesan & tanggal terpesan tak bisa ditutup', () => {
  const { acc, room } = setup();
  acc.reserve({ room_id: room.room_id, checkin: '2026-12-25', checkout: '2026-12-26', quantity: 2, booking_ref: 'B1' });
  assert.throws(() => acc.setCalendar('owner-1', room.room_id, { from: '2026-12-25', to: '2026-12-25', total_rooms: 1 }), code('BELOW_BOOKED'));
  assert.throws(() => acc.setCalendar('owner-1', room.room_id, { from: '2026-12-25', to: '2026-12-25', closed: true }), code('HAS_BOOKINGS'));
  acc.setCalendar('owner-1', room.room_id, { from: '2026-12-25', to: '2026-12-25', total_rooms: 2 }); // = terpesan: boleh
});

test('perubahan rentang bersifat atomik: gagal di satu tanggal tidak mengubah tanggal lain', () => {
  const { acc, room } = setup();
  acc.reserve({ room_id: room.room_id, checkin: '2026-12-26', checkout: '2026-12-27', quantity: 1, booking_ref: 'B1' });
  assert.throws(() => acc.setCalendar('owner-1', room.room_id, { from: '2026-12-24', to: '2026-12-27', closed: true }), code('HAS_BOOKINGS'));
  const days = acc.getCalendar(room.room_id, '2026-12-24', '2026-12-27');
  assert.ok(days.every((d) => d.closed === false));
});

test('harga per malam memakai override kalender; checkout tidak dihitung', () => {
  const { acc, room } = setup();
  acc.setCalendar('owner-1', room.room_id, { from: '2026-12-31', to: '2026-12-31', price: 700000 });
  const q = acc.quote(room.room_id, '2026-12-30', '2027-01-01', 2); // malam 30 & 31
  assert.strictEqual(q.lines.length, 2);
  assert.strictEqual(q.total_price, (350000 + 700000) * 2);
});

test('reservasi memotong stok, batal mengembalikan, idempotent', () => {
  const { acc, room } = setup();
  const b = acc.reserve({ room_id: room.room_id, checkin: '2026-12-22', checkout: '2026-12-24', quantity: 2, booking_ref: 'B1' });
  assert.strictEqual(b.total_price, 350000 * 2 * 2);
  assert.strictEqual(acc.reserve({ room_id: room.room_id, checkin: '2026-12-22', checkout: '2026-12-24', quantity: 2, booking_ref: 'B1' }).idempotent, true);
  assert.strictEqual(acc.getCalendar(room.room_id, '2026-12-22', '2026-12-22')[0].available, 1); // bukan 3-4
  assert.strictEqual(acc.getCalendar(room.room_id, '2026-12-24', '2026-12-24')[0].available, 3); // checkout bebas
  acc.cancel('B1');
  assert.strictEqual(acc.getCalendar(room.room_id, '2026-12-22', '2026-12-23').every((d) => d.available === 3), true);
  assert.strictEqual(acc.cancel('B1').idempotent, true); // batal ganda tidak menambah stok
  assert.strictEqual(acc.getCalendar(room.room_id, '2026-12-22', '2026-12-22')[0].available, 3);
});

test('reservasi gagal atomik bila salah satu malam penuh/ditutup', () => {
  const { acc, room } = setup();
  acc.setCalendar('owner-1', room.room_id, { from: '2026-12-24', to: '2026-12-24', closed: true });
  assert.throws(() => acc.reserve({ room_id: room.room_id, checkin: '2026-12-23', checkout: '2026-12-26', quantity: 1, booking_ref: 'B2' }), code('NOT_AVAILABLE'));
  assert.strictEqual(acc.getCalendar(room.room_id, '2026-12-23', '2026-12-23')[0].booked, 0);
});

test('race condition: 10 permintaan serentak untuk 1 kamar terakhir -> tepat 1 berhasil', async () => {
  const { acc, room } = setup();
  acc.setCalendar('owner-1', room.room_id, { from: '2026-12-28', to: '2026-12-28', total_rooms: 1 });
  const results = await Promise.allSettled(Array.from({ length: 10 }, (_, i) => Promise.resolve().then(() =>
    acc.reserve({ room_id: room.room_id, checkin: '2026-12-28', checkout: '2026-12-29', quantity: 1, booking_ref: `R${i}` }))));
  assert.strictEqual(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.strictEqual(results.filter((r) => r.status === 'rejected' && r.reason.code === 'NOT_AVAILABLE').length, 9);
  assert.strictEqual(acc.getCalendar(room.room_id, '2026-12-28', '2026-12-28')[0].available, 0);
});

test('booking_ref yang sama untuk reservasi berbeda ditolak', () => {
  const { acc, room } = setup();
  acc.reserve({ room_id: room.room_id, checkin: '2026-12-22', checkout: '2026-12-23', quantity: 1, booking_ref: 'B1' });
  assert.throws(() => acc.reserve({ room_id: room.room_id, checkin: '2026-12-25', checkout: '2026-12-26', quantity: 1, booking_ref: 'B1' }), code('BOOKING_REF_USED'));
});

test('pencarian: jumlah kamar = ceil(tamu/kapasitas), filter lokal & ketersediaan', () => {
  const { acc, room } = setup();
  const hotel = acc.createAccommodation('owner-3', { name: 'Hotel Kota', accommodation_type: 'hotel', address: 'Jl. Kota 1', local_owned: false });
  const hr = acc.addRoom('owner-3', hotel.accommodation_id, { room_type: 'Deluxe', capacity: 2, total_rooms: 10, base_price: 900000 });
  let r = acc.search({ checkin: '2026-12-22', checkout: '2026-12-23', guests: 5 });
  assert.strictEqual(r.length, 2);
  assert.strictEqual(r.find((x) => x.name === 'Homestay Candirejo').options[0].rooms_needed, 3);
  assert.strictEqual(r[0].options[0].total_price, 350000 * 3);
  r = acc.search({ checkin: '2026-12-22', checkout: '2026-12-23', guests: 5, local_only: true });
  assert.deepStrictEqual(r.map((x) => x.name), ['Homestay Candirejo']);
  acc.setCalendar('owner-1', room.room_id, { from: '2026-12-22', to: '2026-12-22', closed: true });
  r = acc.search({ checkin: '2026-12-22', checkout: '2026-12-23', guests: 2 });
  assert.deepStrictEqual(r.map((x) => x.name), ['Hotel Kota']);
  assert.ok(hr);
});

test('properti & tipe kamar duplikat ditolak, input tidak valid ditolak', () => {
  const { acc, a } = setup();
  assert.throws(() => acc.createAccommodation('x', { name: 'Homestay Candirejo', accommodation_type: 'homestay', address: 'Candirejo, Magelang' }), code('DUPLICATE'));
  assert.throws(() => acc.addRoom('owner-1', a.accommodation_id, { room_type: 'standard', capacity: 2, total_rooms: 1, base_price: 1 }), code('DUPLICATE'));
  assert.throws(() => acc.addRoom('owner-1', a.accommodation_id, { room_type: 'X', capacity: 0, total_rooms: 1, base_price: 1 }), code('VALIDATION_ERROR'));
  assert.throws(() => acc.createAccommodation('x', { name: 'A', accommodation_type: 'kapal', address: 'B' }), code('VALIDATION_ERROR'));
  assert.throws(() => acc.createAccommodation('x', { name: 'A', accommodation_type: 'villa', address: 'B', latitude: 99, longitude: 0 }), code('VALIDATION_ERROR'));
});
