// HTTP API (tanpa framework). Autentikasi sementara: header x-owner-id (stub).
// Produksi: ganti dengan middleware JWT dan pengecekan partner_type = accommodation/transport.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { AppError, bad } = require('./errors');
const { AccommodationService } = require('./accommodation');
const { TransportService } = require('./transport');
const { RouteService } = require('./route');
const { inventoryAvailability, consumeInventory, restoreInventory } = require('./adapter');

const BASE = '/api/v1';
const intOrU = (v) => (v === undefined || v === null || v === '' ? undefined : Number(v));

function createApp({ today } = {}) {
  const acc = new AccommodationService({ today });
  const trn = new TransportService({ today });
  const rt = new RouteService({ transport: trn, today });

  const owner = (req) => {
    const id = req.headers['x-owner-id'];
    if (!id || typeof id !== 'string') throw new AppError(401, 'UNAUTHORIZED', 'header x-owner-id wajib diisi');
    return id;
  };

  // [method, regex, handler(ctx) -> [status, body]]
  const routes = [
    ['GET', /^\/health$/, () => [200, { status: 'ok' }]],

    // ----- Extranet penginapan (pemilik) -----
    ['GET', /^\/extranet\/accommodations$/, (c) => [200, { accommodations: acc.listOwned(owner(c.req)) }]],
    ['POST', /^\/extranet\/accommodations$/, (c) => [201, acc.createAccommodation(owner(c.req), c.body)]],
    ['POST', /^\/extranet\/accommodations\/([^/]+)\/rooms$/, (c) => [201, acc.addRoom(owner(c.req), c.m[1], c.body)]],
    ['PUT', /^\/extranet\/rooms\/([^/]+)\/calendar$/, (c) => [200, acc.setCalendar(owner(c.req), c.m[1], c.body)]],
    ['GET', /^\/extranet\/rooms\/([^/]+)\/calendar$/, (c) => [200, { room_id: c.m[1], days: acc.getCalendar(c.m[1], c.q.get('from'), c.q.get('to')) }]],

    // ----- Marketplace transportasi (mitra) -----
    ['GET', /^\/extranet\/transport$/, (c) => [200, { vehicles: trn.listOwned(owner(c.req)) }]],
    ['POST', /^\/extranet\/transport$/, (c) => [201, trn.createVehicle(owner(c.req), c.body)]],
    ['PUT', /^\/extranet\/transport\/([^/]+)\/calendar$/, (c) => [200, trn.setCalendar(owner(c.req), c.m[1], c.body)]],
    ['GET', /^\/extranet\/transport\/([^/]+)\/calendar$/, (c) => [200, { transport_id: c.m[1], days: trn.getCalendar(c.m[1], c.q.get('from'), c.q.get('to')) }]],

    // ----- Publik (wisatawan) -----
    ['GET', /^\/accommodations\/search$/, (c) => [200, { results: acc.search({
      checkin: c.q.get('checkin'), checkout: c.q.get('checkout'), guests: intOrU(c.q.get('guests')),
      local_only: c.q.get('local_only') === 'true', max_price: intOrU(c.q.get('max_price')),
      accommodation_type: c.q.get('accommodation_type') || undefined }) }]],
    ['GET', /^\/accommodations\/rooms\/([^/]+)\/quote$/, (c) => [200, acc.quote(c.m[1], c.q.get('checkin'), c.q.get('checkout'), intOrU(c.q.get('quantity')) ?? 1)]],
    ['GET', /^\/transport\/search$/, (c) => [200, { results: trn.search({
      vehicle_type: c.q.get('vehicle_type') || undefined, rental_scheme: c.q.get('rental_scheme') || undefined,
      start_date: c.q.get('start_date'), end_date: c.q.get('end_date') || undefined, pax: intOrU(c.q.get('pax')),
      hours: intOrU(c.q.get('hours')), trips: intOrU(c.q.get('trips')), max_price: intOrU(c.q.get('max_price')) }) }]],

    // ----- Kalkulator estimasi rute multi-moda -----
    ['POST', /^\/extranet\/routes\/nodes$/, (c) => [201, rt.addNode(owner(c.req), c.body)]],
    ['POST', /^\/extranet\/routes\/segments$/, (c) => [201, rt.addSegment(owner(c.req), c.body)]],
    ['GET', /^\/routes\/nodes$/, (c) => [200, { nodes: rt.listNodes({ kind: c.q.get('kind') || undefined, q: c.q.get('q') || undefined }) }]],
    ['GET', /^\/routes\/segments$/, () => [200, { segments: rt.listSegments() }]],
    ['GET', /^\/routes\/estimate$/, (c) => [200, rt.estimate({
      from: c.q.get('from') ?? undefined, to: c.q.get('to') ?? undefined, pax: intOrU(c.q.get('pax')), date: c.q.get('date') || undefined,
      optimize: c.q.get('optimize') || undefined, modes: c.q.get('modes') || undefined, max_transfers: intOrU(c.q.get('max_transfers')) })]],

    // ----- Reservasi langsung -----
    ['POST', /^\/accommodations\/reservations$/, (c) => [201, acc.reserve(c.body)]],
    ['DELETE', /^\/accommodations\/reservations\/([^/]+)$/, (c) => [200, acc.cancel(decodeURIComponent(c.m[1]))]],
    ['POST', /^\/transport\/reservations$/, (c) => [201, trn.reserve(c.body)]],
    ['DELETE', /^\/transport\/reservations\/([^/]+)$/, (c) => [200, trn.cancel(decodeURIComponent(c.m[1]))]],

    // ----- Antarmuka Inventory Locking (cek, potong, kembalikan stok) -----
    ['GET', /^\/inventory\/availability$/, (c) => {
      const r = inventoryAvailability(acc, trn, { itemType: c.q.get('itemType'), itemId: c.q.get('itemId'), date: c.q.get('date') });
      return r ? [200, r] : [404, { success: false, code: 'NOT_FOUND', message: 'Item tidak ditemukan' }];
    }],
    ['POST', /^\/inventory\/consume$/, (c) => [201, consumeInventory(acc, trn, c.body)]],
    ['POST', /^\/inventory\/restore$/, (c) => [200, restoreInventory(acc, trn, c.body)]],
  ];

  const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };
  const pub = path.join(__dirname, '..', 'public');

  const handler = async (req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(body));
    };
    try {
      const url = new URL(req.url, 'http://x');
      if (!url.pathname.startsWith(BASE)) { // file statis UI
        const f = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
        const full = path.normalize(path.join(pub, f));
        if (!full.startsWith(pub) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) return send(404, { success: false, code: 'NOT_FOUND' });
        res.writeHead(200, { 'content-type': MIME[path.extname(full)] || 'application/octet-stream' });
        return res.end(fs.readFileSync(full));
      }
      const p = url.pathname.slice(BASE.length);
      let body = {};
      if (['POST', 'PUT', 'PATCH'].includes(req.method)) {
        const chunks = []; let size = 0;
        for await (const ch of req) { size += ch.length; if (size > 1e6) throw bad('PAYLOAD_TOO_LARGE', 'body terlalu besar'); chunks.push(ch); }
        const raw = Buffer.concat(chunks).toString('utf8');
        if (raw) { try { body = JSON.parse(raw); } catch { throw bad('INVALID_JSON', 'body bukan JSON yang valid'); } }
        if (body === null || typeof body !== 'object' || Array.isArray(body)) throw bad('VALIDATION_ERROR', 'body harus berupa objek JSON');
      }
      let pathMatched = false;
      for (const [method, re, fn] of routes) {
        const m = re.exec(p);
        if (!m) continue;
        pathMatched = true;
        if (method !== req.method) continue;
        const [status, data] = fn({ req, m, q: url.searchParams, body });
        return send(status, status < 400 ? { success: true, data } : data);
      }
      return send(pathMatched ? 405 : 404, { success: false, code: pathMatched ? 'METHOD_NOT_ALLOWED' : 'NOT_FOUND', message: 'Endpoint tidak ditemukan' });
    } catch (e) {
      if (e instanceof AppError) {
        const { status, code, message, ...extra } = e;
        return send(status, { success: false, code, message, ...extra, status: undefined });
      }
      console.error(e);
      return send(500, { success: false, code: 'INTERNAL_ERROR', message: 'Terjadi kesalahan server' });
    }
  };
  return { handler, acc, trn, rt, server: http.createServer(handler) };
}
module.exports = { createApp };
