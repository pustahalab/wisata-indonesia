// Marketplace transportasi lokal: armada (mobil/jip/kapal/motor/bus), skema sewa, kalender unit, harga & reservasi.
const crypto = require('crypto');
const { bad, notFound, forbidden, conflict } = require('./errors');
const { eachDate, todayStr, parseDate } = require('./dates');
const { reqStr, reqInt, reqMoney, optGeo, isMoney } = require('./validate');

const VEHICLE_TYPES = ['mobil', 'motor', 'bus', 'kapal', 'jip'];
// 'self_drive' (dokumen arsitektur) adalah alias 'without_driver' (skema Sprint 1)
const SCHEMES = ['with_driver', 'without_driver', 'per_route'];
const UNITS = ['per_hour', 'per_day', 'per_trip'];

class TransportService {
  constructor({ today = todayStr } = {}) {
    this.today = today;
    this.vehicles = new Map();
    this.calendar = new Map(); // `${id}|${date}` -> {total, booked, price, closed}
    this.bookings = new Map();
  }

  createVehicle(ownerId, body = {}) {
    const vehicle_type = reqStr(body, 'vehicle_type', 50).toLowerCase();
    if (!VEHICLE_TYPES.includes(vehicle_type)) throw bad('VALIDATION_ERROR', `vehicle_type harus salah satu dari ${VEHICLE_TYPES.join(', ')}`);
    let rental_scheme = reqStr(body, 'rental_scheme', 50).toLowerCase();
    if (rental_scheme === 'self_drive') rental_scheme = 'without_driver';
    if (!SCHEMES.includes(rental_scheme)) throw bad('VALIDATION_ERROR', `rental_scheme harus salah satu dari ${SCHEMES.join(', ')}`);
    const price_unit = reqStr(body, 'price_unit', 30);
    if (!UNITS.includes(price_unit)) throw bad('VALIDATION_ERROR', `price_unit harus salah satu dari ${UNITS.join(', ')}`);
    if (rental_scheme === 'per_route' && price_unit !== 'per_trip')
      throw bad('VALIDATION_ERROR', 'skema per_route harus memakai price_unit per_trip');
    const v = {
      transport_id: crypto.randomUUID(), owner_id: ownerId,
      service_name: reqStr(body, 'service_name', 150), vehicle_type, rental_scheme, price_unit,
      capacity: reqInt(body, 'capacity', 1), units_total: reqInt(body, 'units_total', 1),
      base_price: reqMoney(body, 'base_price'), address: reqStr(body, 'address', 500), ...optGeo(body),
      route: rental_scheme === 'per_route' ? reqStr(body, 'route', 200) : (body.route ?? null),
    };
    for (const x of this.vehicles.values())
      if (x.service_name === v.service_name && x.address === v.address) throw conflict('DUPLICATE', 'Layanan sudah terdaftar');
    this.vehicles.set(v.transport_id, v);
    return v;
  }

  listOwned(ownerId) { return [...this.vehicles.values()].filter((v) => v.owner_id === ownerId); }

  _owned(ownerId, id) {
    const v = this.vehicles.get(id);
    if (!v) throw notFound('Layanan transportasi tidak ditemukan');
    if (v.owner_id !== ownerId) throw forbidden('Layanan ini bukan milik Anda');
    return v;
  }
  _view(v, date) {
    const c = this.calendar.get(`${v.transport_id}|${date}`) || {};
    const total = c.total ?? v.units_total, booked = c.booked ?? 0, closed = c.closed === true;
    return { date, units_total: total, booked, available: closed ? 0 : Math.max(0, total - booked), price: c.price ?? v.base_price, closed };
  }
  getCalendar(id, from, to) {
    const v = this.vehicles.get(id);
    if (!v) throw notFound('Layanan transportasi tidak ditemukan');
    return eachDate(from, to).map((d) => this._view(v, d));
  }

  setCalendar(ownerId, id, body = {}) {
    const v = this._owned(ownerId, id);
    const { from, to, units_total, price, closed } = body;
    const dates = eachDate(from, to);
    if (units_total === undefined && price === undefined && closed === undefined)
      throw bad('VALIDATION_ERROR', 'minimal satu dari units_total, price, atau closed wajib diisi');
    if (units_total !== undefined && !(Number.isInteger(units_total) && units_total >= 0 && units_total <= v.units_total))
      throw bad('VALIDATION_ERROR', `units_total harus bilangan bulat 0..${v.units_total}`);
    if (price !== undefined && price !== null && !isMoney(price)) throw bad('VALIDATION_ERROR', 'price harus angka >= 0 atau null');
    if (closed !== undefined && typeof closed !== 'boolean') throw bad('VALIDATION_ERROR', 'closed harus true/false');
    if (parseDate(from) < parseDate(this.today())) throw bad('PAST_DATE', 'tidak dapat mengubah kalender untuk tanggal yang sudah lewat');
    for (const d of dates) {
      const booked = this.calendar.get(`${id}|${d}`)?.booked ?? 0;
      if (units_total !== undefined && units_total < booked) throw conflict('BELOW_BOOKED', `Pada ${d} sudah ada ${booked} unit terpesan`, { date: d, booked });
      if (closed === true && booked > 0) throw conflict('HAS_BOOKINGS', `Pada ${d} sudah ada ${booked} unit terpesan`, { date: d, booked });
    }
    for (const d of dates) {
      const key = `${id}|${d}`;
      const c = this.calendar.get(key) || { total: null, booked: 0, price: null, closed: false };
      if (units_total !== undefined) c.total = units_total;
      if (price !== undefined) c.price = price;
      if (closed !== undefined) c.closed = closed;
      this.calendar.set(key, c);
    }
    return { transport_id: id, updated_dates: dates.length };
  }

  // Hari yang dipakai: per_day => start..end inklusif; per_hour/per_trip => hanya start_date
  _usageDates(v, { start_date, end_date }) {
    if (v.price_unit === 'per_day') return eachDate(start_date, end_date || start_date);
    parseDate(start_date, 'start_date');
    return [start_date];
  }

  quote(id, { start_date, end_date, hours, trips, pax, units } = {}) {
    const v = this.vehicles.get(id);
    if (!v) throw notFound('Layanan transportasi tidak ditemukan');
    const dates = this._usageDates(v, { start_date, end_date });
    let unitsNeeded = units;
    if (unitsNeeded === undefined) {
      if (!Number.isInteger(pax) || pax < 1) throw bad('VALIDATION_ERROR', 'pax (atau units) wajib bilangan bulat >= 1');
      unitsNeeded = Math.ceil(pax / v.capacity);
    } else if (!Number.isInteger(unitsNeeded) || unitsNeeded < 1) throw bad('VALIDATION_ERROR', 'units harus bilangan bulat >= 1');
    if (pax !== undefined && unitsNeeded * v.capacity < pax) throw bad('CAPACITY_EXCEEDED', `Kapasitas ${unitsNeeded * v.capacity} < ${pax} pax`);

    let multiplier = 1;
    if (v.price_unit === 'per_hour') {
      if (!Number.isInteger(hours) || hours < 1 || hours > 24) throw bad('VALIDATION_ERROR', 'hours wajib bilangan bulat 1..24 untuk tarif per_hour');
      multiplier = hours;
    } else if (v.price_unit === 'per_trip') {
      trips = trips === undefined ? 1 : trips;
      if (!Number.isInteger(trips) || trips < 1) throw bad('VALIDATION_ERROR', 'trips harus bilangan bulat >= 1');
      multiplier = trips;
    }
    const lines = dates.map((d) => this._view(v, d));
    const unavailable = lines.find((l) => l.available < unitsNeeded);
    const total_price = lines.reduce((s, l) => s + l.price * multiplier * unitsNeeded, 0);
    return { transport_id: id, price_unit: v.price_unit, units: unitsNeeded, multiplier, dates, lines, total_price,
             available: !unavailable, first_unavailable_date: unavailable ? unavailable.date : null };
  }

  search({ vehicle_type, rental_scheme, start_date, end_date, pax, hours, trips, max_price } = {}) {
    if (!Number.isInteger(pax) || pax < 1) throw bad('VALIDATION_ERROR', 'pax harus bilangan bulat >= 1');
    eachDate(start_date, end_date || start_date); // validasi tanggal sekali di awal
    const out = [];
    for (const v of this.vehicles.values()) {
      if (vehicle_type && v.vehicle_type !== vehicle_type) continue;
      if (rental_scheme && v.rental_scheme !== rental_scheme) continue;
      if (v.price_unit === 'per_hour' && hours === undefined) continue; // butuh jumlah jam
      let q;
      try { q = this.quote(v.transport_id, { start_date, end_date, hours, trips, pax }); }
      catch (e) { if (e.status === 400) continue; throw e; } // mis. kapasitas tak cukup
      if (!q.available) continue;
      if (max_price != null && q.total_price > max_price) continue;
      out.push({ transport_id: v.transport_id, service_name: v.service_name, vehicle_type: v.vehicle_type,
        rental_scheme: v.rental_scheme, capacity: v.capacity, price_unit: v.price_unit, route: v.route,
        latitude: v.latitude, longitude: v.longitude, units: q.units, total_price: q.total_price });
    }
    return out.sort((a, b) => a.total_price - b.total_price);
  }

  reserve({ transport_id, start_date, end_date, hours, trips, pax, units, booking_ref } = {}) {
    if (!booking_ref || typeof booking_ref !== 'string') throw bad('VALIDATION_ERROR', 'booking_ref wajib diisi');
    const prev = this.bookings.get(booking_ref);
    if (prev) {
      if (prev.status === 'active' && prev.transport_id === transport_id && prev.start_date === start_date && (prev.end_date ?? null) === (end_date ?? null))
        return { ...prev, idempotent: true };
      throw conflict('BOOKING_REF_USED', 'booking_ref sudah dipakai untuk reservasi lain');
    }
    const q = this.quote(transport_id, { start_date, end_date, hours, trips, pax, units });
    if (!q.available) throw conflict('NOT_AVAILABLE', `Unit tidak cukup pada ${q.first_unavailable_date}`, { date: q.first_unavailable_date });
    for (const d of q.dates) {
      const key = `${transport_id}|${d}`;
      const c = this.calendar.get(key) || { total: null, booked: 0, price: null, closed: false };
      c.booked += q.units;
      this.calendar.set(key, c);
    }
    const b = { booking_ref, transport_id, start_date, end_date: end_date ?? null, dates: q.dates, units: q.units, total_price: q.total_price, status: 'active' };
    this.bookings.set(booking_ref, b);
    return b;
  }

  cancel(booking_ref) {
    const b = this.bookings.get(booking_ref);
    if (!b) throw notFound('Reservasi tidak ditemukan');
    if (b.status === 'cancelled') return { ...b, idempotent: true };
    for (const d of b.dates) { const c = this.calendar.get(`${b.transport_id}|${d}`); c.booked = Math.max(0, c.booked - b.units); }
    b.status = 'cancelled';
    return b;
  }
}
module.exports = { TransportService, VEHICLE_TYPES, SCHEMES, UNITS };
