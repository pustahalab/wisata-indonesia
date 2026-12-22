// Uji API sungguhan + PostgreSQL. Database harus baru berisi stub/skema, migration 002 & 004, dan seed.
const assert = require('node:assert');
const API = process.env.API ?? 'http://localhost:3100/api/v1';
const T = '5eed0001-0000-4000-8000-000000000001', A = '5eed0001-0000-4000-8000-000000000002', K = '5eed0001-0000-4000-8000-000000000009';
const call = async (method, path, id, role, body) => {
  const headers = { 'Content-Type': 'application/json', ...(id && { 'x-user-id': id }), ...(role && { 'x-user-role': role }) };
  const r = await fetch(API + path, { method, headers, body: body && JSON.stringify(body) });
  return { s: r.status, d: await r.json() };
};
const check = (label, actual, expected) => { assert.strictEqual(actual, expected, label); console.log('PASS', label); };

(async () => {
  const v = (await call('GET', '/users/me/reviewable-visits', T)).d.items[0];
  const url = `/destinations/${v.destination_id}/reviews`;
  const body = { visit_id: v.visit_id, rating: 5, comment: 'Pemandangan sangat bagus' };
  check('tanpa identitas', (await call('POST', url, null, null, body)).s, 401);
  check('pengguna tanpa scan', (await call('POST', url, K, null, body)).s, 403);
  check('rating tidak valid', (await call('POST', url, T, null, { ...body, rating: 6 })).s, 400);
  const made = await call('POST', url, T, null, body);
  check('ulasan dibuat', made.s, 201);
  check('duplikat ditolak', (await call('POST', url, T, null, body)).s, 409);
  check('tampil terverifikasi', (await call('GET', url)).d.items[0].verified, true);
  check('saldo wisatawan', (await call('GET', '/users/me/points', T)).d.balance, 10);
  check('role admin palsu', (await call('GET', '/admin/reviews', T, 'admin')).s, 403);
  check('sembunyikan', (await call('PATCH', `/reviews/${made.d.review_id}/status`, A, 'admin', { status: 'hidden' })).d.review_count, 0);
  const pts = (n) => `/admin/destinations/5eed0009-0000-4000-8000-00000000000${n}/approval-points`;
  check('pending ditolak', (await call('POST', pts(2), A, 'admin')).s, 409);
  const both = await Promise.all([call('POST', pts(1), A, 'admin'), call('POST', pts(1), A, 'admin')]);
  check('poin serentak hanya sekali', both.reduce((n, r) => n + r.d.points_awarded, 0), 50);
  check('saldo kontributor', (await call('GET', '/users/me/points', K)).d.balance, 50);
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
