// Extranet penginapan lokal: properti, tipe kamar, kalender ketersediaan & harga per malam.
// Semua operasi tulis bersifat atomik (validasi semua tanggal dulu, baru diterapkan).
const crypto = require('crypto');
const { bad, notFound, forbidden, conflict } = require('./errors');
const { eachDate, stayNights, todayStr, parseDate } = require('./dates');
const { reqStr, reqInt, reqMoney, optGeo, isMoney } = require('./validate');

const ACC_TYPES = ['homestay', 'guesthouse', 'villa', 'glamping', 'hotel'];

class AccommodationService {
  constructor({ today = todayStr } = {}) {
    this.today = today;
    this.accommodations = new Map(); // id -> {...}
    this.rooms = new Map();          // id -> {...}
    this.calendar = new Map();       // `${roomId}|${date}` -> {total, booked, price, closed}
    this.bookings = new Map();       // booking_ref -> {...}
  }

  // ---------- Properti & kamar ----------
  createAccommodation(ownerId, body = {}) {
    const type = reqStr(body, 'accommodation_type', 50).toLowerCase();
    if (!ACC_TYPES.includes(type)) throw bad('VALIDATION_ERROR', `accommodation_type harus salah satu dari ${ACC_TYPES.join(', ')}`);
    const a = {
      accommodation_id: crypto.randomUUID(), owner_id: ownerId,
      name: reqStr(body, 'name', 150), accommodation_type: type,
      address: reqStr(body, 'address', 500), ...optGeo(body),
      description: body.description ?? null,
      local_owned: body.local_owned === undefined ? true : body.local_owned === true,
    };
    for (const x of this.accommodations.values())
      if (x.name === a.name && x.address === a.address) throw conflict('DUPLICATE', 'Properti dengan nama dan alamat sama sudah terdaftar');
    this.accommodations.set(a.accommodation_id, a);
    return a;
  }

  // Properti milik pemilik beserta tipe kamarnya
  listOwned(ownerId) {
    return [...this.accommodations.values()].filter((a) => a.owner_id === ownerId)
      .map((a) => ({ ...a, rooms: [...this.rooms.values()].filter((r) => r.accommodation_id === a.accommodation_id) }));
  }

  _ownedAccommodation(ownerId, id) {
    const a = this.accommodations.get(id);
    if (!a) throw notFound('Penginapan tidak ditemukan');
    if (a.owner_id !== ownerId) throw forbidden('Penginapan ini bukan milik Anda');
    return a;
  }
  _ownedRoom(ownerId, roomId) {
    const r = this.rooms.get(roomId);
    if (!r) throw notFound('Kamar tidak ditemukan');
    this._ownedAccommodation(ownerId, r.accommodation_id);
    return r;
  }

  addRoom(ownerId, accommodationId, body = {}) {
    this._ownedAccommodation(ownerId, accommodationId);
    const r = {
      room_id: crypto.randomUUID(), accommodation_id: accommodationId,
      room_type: reqStr(body, 'room_type', 100),
      capacity: reqInt(body, 'capacity', 1),
      total_rooms: reqInt(body, 'total_rooms', 1),
      base_price: reqMoney(body, 'base_price'),
    };
    for (const x of this.rooms.values())
      if (x.accommodation_id === accommodationId && x.room_type.toLowerCase() === r.room_type.toLowerCase())
        throw conflict('DUPLICATE', 'Tipe kamar sudah ada di properti ini');
    this.rooms.set(r.room_id, r);
    return r;
  }

  // ---------- Kalender ----------
  _cell(roomId, date) { return this.calendar.get(`${roomId}|${date}`); }
  _view(room, date) {
    const c = this._cell(room.room_id, date) || {};
    const total = c.total ?? room.total_rooms;
    const booked = c.booked ?? 0;
    const closed = c.closed === true;
    return { date, total_rooms: total, booked, available: closed ? 0 : Math.max(0, total - booked),
             price: c.price ?? room.base_price, closed };
  }

  getCalendar(roomId, from, to) {
    const room = this.rooms.get(roomId);
    if (!room) throw notFound('Kamar tidak ditemukan');
    return eachDate(from, to).map((d) => this._view(room, d));
  }

  // Atur stok/harga/tutup untuk rentang tanggal (inklusif). Atomik.
  setCalendar(ownerId, roomId, body = {}) {
    const room = this._ownedRoom(ownerId, roomId);
    const { from, to, total_rooms, price, closed } = body;
    const dates = eachDate(from, to);
    if (total_rooms === undefined && price === undefined && closed === undefined)
      throw bad('VALIDATION_ERROR', 'minimal satu dari total_rooms, price, atau closed wajib diisi');
    if (total_rooms !== undefined && !(Number.isInteger(total_rooms) && total_rooms >= 0 && total_rooms <= room.total_rooms))
      throw bad('VALIDATION_ERROR', `total_rooms harus bilangan bulat 0..${room.total_rooms} (kapasitas fisik tipe kamar)`);
    if (price !== undefined && price !== null && !isMoney(price)) throw bad('VALIDATION_ERROR', 'price harus angka >= 0 atau null (kembali ke harga dasar)');
    if (closed !== undefined && typeof closed !== 'boolean') throw bad('VALIDATION_ERROR', 'closed harus true/false');
    if (parseDate(from) < parseDate(this.today())) throw bad('PAST_DATE', 'tidak dapat mengubah kalender untuk tanggal yang sudah lewat');

    // Fase 1: validasi semua tanggal
    for (const d of dates) {
      const booked = this._cell(roomId, d)?.booked ?? 0;
      if (total_rooms !== undefined && total_rooms < booked)
        throw conflict('BELOW_BOOKED', `Pada ${d} sudah ada ${booked} kamar terpesan; total_rooms tidak boleh lebih kecil`, { date: d, booked });
      if (closed === true && booked > 0)
        throw conflict('HAS_BOOKINGS', `Pada ${d} sudah ada ${booked} kamar terpesan; tanggal tidak dapat ditutup`, { date: d, booked });
    }
    // Fase 2: terapkan
    for (const d of dates) {
      const key = `${roomId}|${d}`;
      const c = this.calendar.get(key) || { total: null, booked: 0, price: null, closed: false };
      if (total_rooms !== undefined) c.total = total_rooms;
      if (price !== undefined) c.price = price;
      if (closed !== undefined) c.closed = closed;
      this.calendar.set(key, c);
    }
    return { room_id: roomId, updated_dates: dates.length };
  }

  // ---------- Pencarian & harga ----------
  quote(roomId, checkin, checkout, quantity) {
    const room = this.rooms.get(roomId);
    if (!room) throw notFound('Kamar tidak ditemukan');
    const lines = stayNights(checkin, checkout).map((d) => this._view(room, d));
    const unavailable = lines.find((l) => l.available < quantity);
    const total_price = lines.reduce((s, l) => s + l.price * quantity, 0);
    return { room_id: roomId, quantity, lines, total_price, available: !unavailable,
             first_unavailable_date: unavailable ? unavailable.date : null };
  }

  search({ checkin, checkout, guests, local_only = false, max_price, accommodation_type } = {}) {
    stayNights(checkin, checkout);
    if (!Number.isInteger(guests) || guests < 1) throw bad('VALIDATION_ERROR', 'guests harus bilangan bulat >= 1');
    const out = [];
    for (const a of this.accommodations.values()) {
      if (local_only && !a.local_owned) continue;
      if (accommodation_type && a.accommodation_type !== accommodation_type) continue;
      const options = [];
      for (const r of this.rooms.values()) {
        if (r.accommodation_id !== a.accommodation_id) continue;
        const rooms_needed = Math.ceil(guests / r.capacity);
        const q = this.quote(r.room_id, checkin, checkout, rooms_needed);
        if (!q.available) continue;
        if (max_price != null && q.total_price > max_price) continue;
        options.push({ room_id: r.room_id, room_type: r.room_type, capacity: r.capacity, rooms_needed,
                       total_price: q.total_price, price_per_night_avg: Math.round(q.total_price / q.lines.length / rooms_needed) });
      }
      if (options.length) out.push({ accommodation_id: a.accommodation_id, name: a.name,
        accommodation_type: a.accommodation_type, local_owned: a.local_owned, latitude: a.latitude, longitude: a.longitude,
        options: options.sort((x, y) => x.total_price - y.total_price) });
    }
    return out;
  }

  // ---------- Reservasi (dipanggil booking/Squad 5 setelah lock 15 menit) ----------
  reserve({ room_id, checkin, checkout, quantity = 1, booking_ref } = {}) {
    if (!booking_ref || typeof booking_ref !== 'string') throw bad('VALIDATION_ERROR', 'booking_ref wajib diisi');
    if (!Number.isInteger(quantity) || quantity < 1) throw bad('VALIDATION_ERROR', 'quantity harus bilangan bulat >= 1');
    const prev = this.bookings.get(booking_ref);
    if (prev) { // idempotent
      if (prev.status === 'active' && prev.room_id === room_id && prev.checkin === checkin && prev.checkout === checkout && prev.quantity === quantity)
        return { ...prev, idempotent: true };
      throw conflict('BOOKING_REF_USED', 'booking_ref sudah dipakai untuk reservasi lain');
    }
    const room = this.rooms.get(room_id);
    if (!room) throw notFound('Kamar tidak ditemukan');
    const q = this.quote(room_id, checkin, checkout, quantity);
    if (!q.available) throw conflict('NOT_AVAILABLE', `Kamar tidak cukup pada ${q.first_unavailable_date}`, { date: q.first_unavailable_date });
    for (const l of q.lines) {
      const key = `${room_id}|${l.date}`;
      const c = this.calendar.get(key) || { total: null, booked: 0, price: null, closed: false };
      c.booked += quantity;
      this.calendar.set(key, c);
    }
    const b = { booking_ref, room_id, checkin, checkout, quantity, total_price: q.total_price, status: 'active' };
    this.bookings.set(booking_ref, b);
    return b;
  }

  cancel(booking_ref) {
    const b = this.bookings.get(booking_ref);
    if (!b) throw notFound('Reservasi tidak ditemukan');
    if (b.status === 'cancelled') return { ...b, idempotent: true };
    for (const d of stayNights(b.checkin, b.checkout)) {
      const c = this.calendar.get(`${b.room_id}|${d}`);
      c.booked = Math.max(0, c.booked - b.quantity);
    }
    b.status = 'cancelled';
    return b;
  }
}
module.exports = { AccommodationService, ACC_TYPES };
