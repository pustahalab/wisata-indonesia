// Kalkulator estimasi rute multi-moda (first mile -> last mile).
// Rute = rantai ruas (segment) antar simpul (node): bandara, pelabuhan, stasiun, terminal, desa wisata.
// Setiap ruas punya moda, jarak, durasi, dan tarif. Ruas yang ditautkan ke armada marketplace
// (transport_id) memakai harga dan ketersediaan kalender armada tersebut.
const crypto = require('crypto');
const { bad, notFound, conflict, AppError } = require('./errors');
const { parseDate, todayStr } = require('./dates');
const { reqStr, reqInt, reqMoney } = require('./validate');

// Profil moda. speed = km/jam rata-rata, circuity = pengali jarak garis lurus -> jarak tempuh,
// buffer = menit tunggu/naik per ruas (check-in bandara, antre kapal, dsb).
// Angka ini sama dengan tabel route_mode_profiles di sql/05_route_calculator.sql.
const MODES = {
  pesawat:    { speed: 700, circuity: 1.05, buffer: 90 },
  kereta:     { speed: 80,  circuity: 1.2,  buffer: 30 },
  bus:        { speed: 45,  circuity: 1.3,  buffer: 20 },
  mobil:      { speed: 40,  circuity: 1.3,  buffer: 10 },
  jip:        { speed: 25,  circuity: 1.3,  buffer: 10 },
  motor:      { speed: 40,  circuity: 1.3,  buffer: 5 },
  kapal:      { speed: 25,  circuity: 1.15, buffer: 30 },
  jalan_kaki: { speed: 4.5, circuity: 1.2,  buffer: 0 },
};
const NODE_KINDS = ['airport', 'port', 'station', 'terminal', 'village', 'destination', 'lodging'];
const OPTIMIZE = ['fastest', 'cheapest', 'fewest_transfers'];
const MAX_TRANSFERS_LIMIT = 6;

function haversineKm(a, b) {
  const R = 6371.0088, rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude), dLng = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const round1 = (n) => Math.round(n * 10) / 10;
const fmtDuration = (min) => { const h = Math.floor(min / 60), m = min % 60; return h ? (m ? `${h} j ${m} m` : `${h} j`) : `${m} m`; };

class MinHeap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(item) {
    const a = this.a; a.push(item);
    let i = a.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (this._lt(a[i], a[p])) { [a[i], a[p]] = [a[p], a[i]]; i = p; } else break; }
  }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last; let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1; let m = i;
        if (l < a.length && this._lt(a[l], a[m])) m = l;
        if (r < a.length && this._lt(a[r], a[m])) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m], a[i]]; i = m;
      }
    }
    return top;
  }
  _lt(x, y) { return x.w[0] < y.w[0] || (x.w[0] === y.w[0] && x.w[1] < y.w[1]); }
}

class RouteService {
  // transport: TransportService (opsional) untuk ruas bertautan armada marketplace
  constructor({ transport = null, today = todayStr } = {}) {
    this.transport = transport;
    this.today = today;
    this.nodes = new Map();
    this.segments = new Map();
  }

  // ---------- Simpul ----------
  addNode(ownerId, body = {}) {
    const kind = reqStr(body, 'kind', 30).toLowerCase();
    if (!NODE_KINDS.includes(kind)) throw bad('VALIDATION_ERROR', `kind harus salah satu dari ${NODE_KINDS.join(', ')}`);
    const { latitude, longitude } = body;
    if (typeof latitude !== 'number' || typeof longitude !== 'number' || !(latitude >= -90 && latitude <= 90) || !(longitude >= -180 && longitude <= 180))
      throw bad('VALIDATION_ERROR', 'latitude (-90..90) dan longitude (-180..180) wajib diisi');
    const n = { node_id: crypto.randomUUID(), owner_id: ownerId, name: reqStr(body, 'name', 150), kind, latitude, longitude };
    for (const x of this.nodes.values())
      if (x.name.toLowerCase() === n.name.toLowerCase()) throw conflict('DUPLICATE', 'Simpul dengan nama sama sudah ada');
    this.nodes.set(n.node_id, n);
    return n;
  }

  listNodes({ kind, q } = {}) {
    return [...this.nodes.values()]
      .filter((n) => (!kind || n.kind === kind) && (!q || n.name.toLowerCase().includes(String(q).toLowerCase())))
      .map(({ owner_id, ...n }) => n)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  // id persis, atau nama (tanpa beda huruf besar/kecil)
  resolveNode(ref, field = 'from') {
    if (typeof ref !== 'string' || !ref.trim()) throw bad('VALIDATION_ERROR', `${field} wajib diisi (id atau nama simpul)`);
    const byId = this.nodes.get(ref);
    if (byId) return byId;
    const hits = [...this.nodes.values()].filter((n) => n.name.toLowerCase() === ref.trim().toLowerCase());
    if (hits.length === 1) return hits[0];
    throw notFound(`Simpul "${ref}" tidak ditemukan`);
  }

  // ---------- Ruas ----------
  // Harga ruas (salah satu): fare_per_pax | fare_per_vehicle (+capacity) | transport_id | jalan_kaki (gratis)
  addSegment(ownerId, body = {}) {
    const mode = reqStr(body, 'mode', 30).toLowerCase();
    if (!MODES[mode]) throw bad('VALIDATION_ERROR', `mode harus salah satu dari ${Object.keys(MODES).join(', ')}`);
    const from = this.resolveNode(body.from_node, 'from_node'), to = this.resolveNode(body.to_node, 'to_node');
    if (from.node_id === to.node_id) throw bad('VALIDATION_ERROR', 'from_node dan to_node tidak boleh sama');
    const seg = {
      segment_id: crypto.randomUUID(), owner_id: ownerId, from_node: from.node_id, to_node: to.node_id, mode,
      bidirectional: body.bidirectional === undefined ? true : body.bidirectional === true,
      distance_km: null, duration_min: null, fare_per_pax: null, fare_per_vehicle: null, capacity: null, transport_id: null,
      name: body.name == null ? null : reqStr(body, 'name', 150),
    };
    if (body.distance_km !== undefined && body.distance_km !== null) {
      if (!(typeof body.distance_km === 'number' && Number.isFinite(body.distance_km) && body.distance_km > 0)) throw bad('VALIDATION_ERROR', 'distance_km harus angka > 0');
      seg.distance_km = body.distance_km;
    }
    if (body.duration_min !== undefined && body.duration_min !== null) {
      if (!Number.isInteger(body.duration_min) || body.duration_min < 1) throw bad('VALIDATION_ERROR', 'duration_min harus bilangan bulat >= 1');
      seg.duration_min = body.duration_min;
    }
    const pricing = ['fare_per_pax', 'fare_per_vehicle', 'transport_id'].filter((k) => body[k] !== undefined && body[k] !== null);
    if (pricing.length > 1) throw bad('VALIDATION_ERROR', 'isi salah satu saja: fare_per_pax, fare_per_vehicle, atau transport_id');
    if (pricing.length === 0 && mode !== 'jalan_kaki') throw bad('VALIDATION_ERROR', 'tarif wajib: fare_per_pax, fare_per_vehicle (+capacity), atau transport_id');
    if (body.fare_per_pax != null) seg.fare_per_pax = reqMoney(body, 'fare_per_pax');
    if (body.fare_per_vehicle != null) {
      seg.fare_per_vehicle = reqMoney(body, 'fare_per_vehicle');
      seg.capacity = reqInt(body, 'capacity', 1);
    }
    if (body.transport_id != null) {
      if (!this.transport) throw bad('VALIDATION_ERROR', 'transport_id tidak dapat dipakai: marketplace armada tidak aktif');
      const v = this.transport.vehicles.get(body.transport_id);
      if (!v) throw notFound('Armada transport_id tidak ditemukan');
      if (v.vehicle_type !== mode) throw bad('VALIDATION_ERROR', `mode ruas (${mode}) harus sama dengan jenis armada (${v.vehicle_type})`);
      seg.transport_id = body.transport_id;
    }
    this.segments.set(seg.segment_id, seg);
    return seg;
  }

  listSegments() { return [...this.segments.values()].map(({ owner_id, ...s }) => s); }

  // ---------- Perhitungan satu ruas ----------
  // Mengembalikan leg, atau {skip: alasan} bila ruas tidak bisa dipakai (armada penuh/ditutup, kapasitas, dsb)
  _leg(seg, from, to, { pax, date }) {
    const p = MODES[seg.mode];
    const distance_km = seg.distance_km ?? round1(haversineKm(from, to) * p.circuity);
    const travel_min = seg.duration_min ?? Math.max(1, Math.round((distance_km / p.speed) * 60));
    const leg = {
      segment_id: seg.segment_id, name: seg.name, from_node: from.node_id, from_name: from.name, to_node: to.node_id, to_name: to.name,
      mode: seg.mode, distance_km, travel_min, buffer_min: p.buffer, duration_min: travel_min + p.buffer,
      pricing: null, units: null, cost: 0, transport_id: seg.transport_id,
    };
    if (seg.transport_id) {
      const v = this.transport.vehicles.get(seg.transport_id);
      const units = Math.ceil(pax / v.capacity);
      const opts = { units, pax, hours: v.price_unit === 'per_hour' ? Math.min(24, Math.max(1, Math.ceil(travel_min / 60))) : undefined };
      if (date) {
        let q;
        try { q = this.transport.quote(seg.transport_id, { start_date: date, end_date: v.price_unit === 'per_day' ? date : undefined, ...opts }); }
        catch (e) { if (e instanceof AppError && e.status === 400) return { skip: e.message }; throw e; }
        if (!q.available) return { skip: `${v.service_name} tidak tersedia pada ${q.first_unavailable_date}` };
        leg.cost = q.total_price;
      } else {
        if (v.capacity * units < pax) return { skip: `${v.service_name} kapasitas tidak cukup` };
        const mult = v.price_unit === 'per_hour' ? opts.hours : 1; // per_day dan per_trip: 1 hari / 1 trip
        leg.cost = v.base_price * mult * units;
      }
      leg.pricing = `armada:${v.price_unit}`; leg.units = units; leg.service_name = v.service_name;
    } else if (seg.fare_per_vehicle != null) {
      leg.units = Math.ceil(pax / seg.capacity); leg.cost = seg.fare_per_vehicle * leg.units; leg.pricing = 'per_vehicle';
    } else if (seg.fare_per_pax != null) {
      leg.cost = seg.fare_per_pax * pax; leg.pricing = 'per_pax';
    } else { leg.pricing = 'gratis'; }
    return leg;
  }

  // ---------- Estimasi ----------
  estimate(q = {}) {
    const from = this.resolveNode(q.from, 'from'), to = this.resolveNode(q.to, 'to');
    if (from.node_id === to.node_id) throw bad('SAME_LOCATION', 'asal dan tujuan sama');
    const pax = q.pax === undefined ? 1 : q.pax;
    if (!Number.isInteger(pax) || pax < 1 || pax > 500) throw bad('VALIDATION_ERROR', 'pax harus bilangan bulat 1..500');
    const optimize = q.optimize || 'fastest';
    if (!OPTIMIZE.includes(optimize)) throw bad('VALIDATION_ERROR', `optimize harus salah satu dari ${OPTIMIZE.join(', ')}`);
    const maxTransfers = q.max_transfers === undefined ? 3 : q.max_transfers;
    if (!Number.isInteger(maxTransfers) || maxTransfers < 0 || maxTransfers > MAX_TRANSFERS_LIMIT) throw bad('VALIDATION_ERROR', `max_transfers harus bilangan bulat 0..${MAX_TRANSFERS_LIMIT}`);
    let allowed = null;
    if (q.modes !== undefined) {
      const list = Array.isArray(q.modes) ? q.modes : String(q.modes).split(',').map((s) => s.trim()).filter(Boolean);
      const unknown = list.filter((m) => !MODES[m]);
      if (!list.length || unknown.length) throw bad('VALIDATION_ERROR', `modes tidak valid${unknown.length ? ': ' + unknown.join(', ') : ''}`);
      allowed = new Set(list);
    }
    if (q.date !== undefined && q.date !== null) {
      parseDate(q.date, 'date');
      if (parseDate(q.date) < parseDate(this.today())) throw bad('PAST_DATE', 'date tidak boleh sebelum hari ini');
    }
    const date = q.date || null;

    // Graf berarah untuk permintaan ini (harga tergantung pax dan tanggal)
    const adj = new Map(), skipped = [];
    const add = (seg, a, b) => {
      if (allowed && !allowed.has(seg.mode)) return;
      const leg = this._leg(seg, a, b, { pax, date });
      if (leg.skip) { skipped.push({ segment_id: seg.segment_id, from_name: a.name, to_name: b.name, mode: seg.mode, reason: leg.skip }); return; }
      if (!adj.has(a.node_id)) adj.set(a.node_id, []);
      adj.get(a.node_id).push(leg);
    };
    for (const s of this.segments.values()) {
      const a = this.nodes.get(s.from_node), b = this.nodes.get(s.to_node);
      add(s, a, b);
      if (s.bidirectional) add(s, b, a);
    }

    const maxLegs = maxTransfers + 1;
    const key = { fastest: (r) => [r.duration, r.cost], cheapest: (r) => [r.cost, r.duration], fewest_transfers: (r) => [r.legs, r.duration] };
    const solve = (obj) => {
      const best = new Map(); // `${node}|${legs}` -> w
      const heap = new MinHeap();
      const start = { node: from.node_id, legs: 0, duration: 0, cost: 0, path: [] };
      heap.push({ w: key[obj](start), s: start });
      while (heap.size) {
        const { w, s } = heap.pop();
        const k = `${s.node}|${s.legs}`;
        const seen = best.get(k);
        if (seen && (seen[0] < w[0] || (seen[0] === w[0] && seen[1] <= w[1]))) continue;
        best.set(k, w);
        if (s.node === to.node_id) return s.path;
        if (s.legs >= maxLegs) continue;
        for (const leg of adj.get(s.node) || []) {
          if (s.path.some((p) => p.from_node === leg.to_node) || leg.to_node === from.node_id) continue; // tanpa memutar
          const ns = { node: leg.to_node, legs: s.legs + 1, duration: s.duration + leg.duration_min, cost: s.cost + leg.cost, path: [...s.path, leg] };
          heap.push({ w: key[obj](ns), s: ns });
        }
      }
      return null;
    };

    const labelOf = { fastest: 'Tercepat', cheapest: 'Termurah', fewest_transfers: 'Transit paling sedikit' };
    const routes = new Map(); // tanda rantai ruas -> rute
    for (const obj of [optimize, ...OPTIMIZE.filter((o) => o !== optimize)]) {
      const path = solve(obj);
      if (!path) continue;
      const sig = path.map((l) => `${l.segment_id}${l.from_node}`).join('>');
      if (routes.has(sig)) { routes.get(sig).labels.push(labelOf[obj]); continue; }
      routes.set(sig, this._summarize(path, pax, [labelOf[obj]]));
    }
    if (!routes.size) {
      throw new AppError(404, 'NO_ROUTE', `Tidak ada rute dari ${from.name} ke ${to.name} dengan batas ${maxTransfers} transit`, { skipped });
    }
    const [best, ...alternatives] = [...routes.values()];
    return { from: { node_id: from.node_id, name: from.name }, to: { node_id: to.node_id, name: to.name }, pax, date, optimize,
             max_transfers: maxTransfers, best, alternatives, skipped,
             note: 'Estimasi indikatif; tarif/waktu ruas publik adalah acuan, bukan jadwal resmi.' };
  }

  _summarize(path, pax, labels) {
    const sum = (k) => path.reduce((s, l) => s + l[k], 0);
    const total_duration_min = sum('duration_min'), total_cost = sum('cost');
    return {
      labels, transfers: path.length - 1, modes: path.map((l) => l.mode),
      summary: path.map((l) => l.mode).join(' > '),
      total_distance_km: round1(sum('distance_km')),
      total_travel_min: sum('travel_min'), total_buffer_min: sum('buffer_min'),
      total_duration_min, total_duration_text: fmtDuration(total_duration_min),
      total_cost, cost_per_pax: Math.ceil(total_cost / pax),
      legs: path.map((l, i) => ({ leg_no: i + 1, ...l, travel_text: fmtDuration(l.travel_min) })),
    };
  }
}
module.exports = { RouteService, MODES, NODE_KINDS, OPTIMIZE, haversineKm, fmtDuration };
