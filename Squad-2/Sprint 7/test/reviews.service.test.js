const test = require('node:test');
const assert = require('node:assert/strict');
const { ReviewsService } = require('../dist/reviews/reviews.service');
const { PointsService } = require('../dist/points/points.service');

const USER = '11111111-1111-4111-8111-111111111111';
const DEST = '22222222-2222-4222-8222-222222222222';
const VISIT = '33333333-3333-4333-8333-333333333333';
const BOOKING = '44444444-4444-4444-8444-444444444444';
const REVIEW = '55555555-5555-4555-8555-555555555555';
const ADMIN = '66666666-6666-4666-8666-666666666666';
const VALID = { visit_id: VISIT, rating: 5, comment: 'Pemandangan sangat bagus' };

// Database tiruan: setiap handler dicocokkan dengan potongan teks SQL (spasi dirapikan).
function makeDb(overrides = []) {
  const log = [];
  let connects = 0;
  const base = [
    ['FROM destinations WHERE id = $1 FOR UPDATE', () => ({ rowCount: 1, rows: [{ name: 'Kawah Bromo' }] })],
    ['AND bi.id = $2', () => ({ rowCount: 1, rows: [{ booking_id: BOOKING, booking_item_id: VISIT }] })],
    ['INSERT INTO destination_reviews', () => ({ rowCount: 1, rows: [{ id: REVIEW }] })],
    ['FROM users WHERE id = $1 FOR UPDATE', () => ({ rowCount: 1, rows: [{ id: USER }] })],
    ['FROM point_transactions WHERE user_id', () => ({ rowCount: 1, rows: [{ total: '0' }] })],
    ['INSERT INTO point_transactions', () => ({ rowCount: 1, rows: [{ id: 'pt-1' }] })],
    ['UPDATE users SET point_balance', () => ({ rowCount: 1, rows: [] })],
    ['UPDATE destinations SET', () => ({ rowCount: 1, rows: [] })],
  ];
  const handlers = [...overrides, ...base];
  const run = async (sql, params) => {
    const text = sql.replace(/\s+/g, ' ').trim();
    log.push({ text, params });
    if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(text)) return { rowCount: 0, rows: [] };
    for (const [needle, fn] of handlers) if (text.includes(needle)) return fn(params, text);
    throw new Error(`Query tak terduga: ${text.slice(0, 90)}`);
  };
  const client = { query: run, release() { this.released = true; } };
  const pool = { connect: async () => { connects += 1; return client; }, query: run };
  const service = new ReviewsService(pool, new PointsService(pool));
  const points = new PointsService(pool);
  const find = (needle) => log.filter((entry) => entry.text.includes(needle));
  return { service, points, log, client, find, connects: () => connects };
}

test.beforeEach(() => {
  delete process.env.REVIEW_POINTS;
  delete process.env.APPROVAL_POINTS;
  delete process.env.REVIEW_DAILY_POINT_CAP;
});

test('createReview: ulasan tersimpan, poin +10, rating destinasi dihitung ulang, lalu COMMIT', async () => {
  const db = makeDb();
  const result = await db.service.createReview(USER, DEST, VALID);
  assert.deepEqual(result, { review_id: REVIEW, points_awarded: 10 });
  assert.equal(db.find('INSERT INTO point_transactions')[0].params[1], 10);
  assert.deepEqual(db.find('UPDATE users SET point_balance')[0].params, [USER, 10]);
  assert.equal(db.find('UPDATE destinations SET').length, 1);
  assert.equal(db.log.at(-1).text, 'COMMIT');
  assert.equal(db.find('ROLLBACK').length, 0);
  assert.equal(db.client.released, true);
});

test('createReview: ditolak 403 dan di-ROLLBACK bila tiket belum dipindai', async () => {
  const db = makeDb([['AND bi.id = $2', () => ({ rowCount: 0, rows: [] })]]);
  await assert.rejects(db.service.createReview(USER, DEST, VALID), (e) => e.getStatus() === 403);
  assert.equal(db.find('INSERT INTO destination_reviews').length, 0);
  assert.equal(db.find('ROLLBACK').length, 1);
  assert.equal(db.client.released, true);
});

test('createReview: ditolak 409 bila kunjungan sudah diulas, tanpa poin', async () => {
  const db = makeDb([['INSERT INTO destination_reviews', () => ({ rowCount: 0, rows: [] })]]);
  await assert.rejects(db.service.createReview(USER, DEST, VALID), (e) => e.getStatus() === 409);
  assert.equal(db.find('INSERT INTO point_transactions').length, 0);
  assert.equal(db.find('ROLLBACK').length, 1);
});

test('createReview: 404 bila destinasi tidak ada', async () => {
  const db = makeDb([['FROM destinations WHERE id = $1 FOR UPDATE', () => ({ rowCount: 0, rows: [] })]]);
  await assert.rejects(db.service.createReview(USER, DEST, VALID), (e) => e.getStatus() === 404);
});

test('createReview: batas harian tercapai, ulasan tetap tersimpan tanpa poin', async () => {
  const db = makeDb([['FROM point_transactions WHERE user_id', () => ({ rowCount: 1, rows: [{ total: '30' }] })]]);
  const result = await db.service.createReview(USER, DEST, VALID);
  assert.equal(result.points_awarded, 0);
  assert.equal(db.find('INSERT INTO point_transactions').length, 0);
  assert.equal(db.find('UPDATE users SET point_balance').length, 0);
  assert.equal(db.find('UPDATE destinations SET').length, 1);
  assert.equal(db.log.at(-1).text, 'COMMIT');
});

test('createReview: poin sebagian bila mendekati batas harian', async () => {
  const db = makeDb([['FROM point_transactions WHERE user_id', () => ({ rowCount: 1, rows: [{ total: '25' }] })]]);
  assert.equal((await db.service.createReview(USER, DEST, VALID)).points_awarded, 5);
});

test('createReview: aturan poin mengikuti env', async () => {
  process.env.REVIEW_POINTS = '15';
  const db = makeDb();
  assert.equal((await db.service.createReview(USER, DEST, VALID)).points_awarded, 15);
});

test('createReview: input salah ditolak 400 tanpa menyentuh database', async () => {
  const db = makeDb();
  await assert.rejects(db.service.createReview(USER, DEST, { ...VALID, rating: 9 }), (e) => e.getStatus() === 400);
  await assert.rejects(db.service.createReview(USER, 'bukan-uuid', VALID), (e) => e.getStatus() === 400);
  assert.equal(db.connects(), 0);
  assert.equal(db.log.length, 0);
});

test('setReviewStatus: menyembunyikan ulasan, mencatat admin, menghitung ulang rating', async () => {
  const db = makeDb([
    ['FROM destination_reviews WHERE id = $1', () => ({ rowCount: 1, rows: [{ destination_id: DEST }] })],
    ['SELECT rating_avg, review_count FROM destinations', () => ({ rowCount: 1, rows: [{ rating_avg: '4.50', review_count: 2 }] })],
    ['SELECT id FROM destinations WHERE id = $1 FOR UPDATE', () => ({ rowCount: 1, rows: [{ id: DEST }] })],
    ['UPDATE destination_reviews', () => ({ rowCount: 1, rows: [] })],
  ]);
  const result = await db.service.setReviewStatus(REVIEW, { status: 'hidden' }, ADMIN);
  assert.deepEqual(result, { review_id: REVIEW, status: 'hidden', rating_avg: 4.5, review_count: 2 });
  assert.deepEqual(db.find('UPDATE destination_reviews')[0].params, [REVIEW, 'hidden', ADMIN]);
  assert.equal(db.find('UPDATE destinations SET').length, 1);
  assert.equal(db.log.at(-1).text, 'COMMIT');
});

test('setReviewStatus: 404 bila ulasan tidak ada, 400 bila status salah', async () => {
  const missing = makeDb([['FROM destination_reviews WHERE id = $1', () => ({ rowCount: 0, rows: [] })]]);
  await assert.rejects(missing.service.setReviewStatus(REVIEW, { status: 'hidden' }, ADMIN), (e) => e.getStatus() === 404);
  const bad = makeDb();
  await assert.rejects(bad.service.setReviewStatus(REVIEW, { status: 'deleted' }, ADMIN), (e) => e.getStatus() === 400);
  assert.equal(bad.connects(), 0);
});

const APPROVED = ['FROM destinations WHERE id = $1 FOR UPDATE', () => ({ rowCount: 1, rows: [{ name: 'Curug Cibeureum', status: 'approved', submitted_by_user_id: USER }] })];

test('awardApprovalPoints: pengaju mendapat +50', async () => {
  const db = makeDb([APPROVED]);
  assert.deepEqual(await db.service.awardApprovalPoints(DEST), { points_awarded: 50, already_awarded: false });
  assert.deepEqual(db.find('UPDATE users SET point_balance')[0].params, [USER, 50]);
});

test('awardApprovalPoints: tidak ganda saat dipanggil ulang', async () => {
  const db = makeDb([APPROVED, ['INSERT INTO point_transactions', () => ({ rowCount: 0, rows: [] })]]);
  assert.deepEqual(await db.service.awardApprovalPoints(DEST), { points_awarded: 0, already_awarded: true });
  assert.equal(db.find('UPDATE users SET point_balance').length, 0);
});

test('awardApprovalPoints: 409 bila belum approved atau tanpa pengaju', async () => {
  const pending = makeDb([['FROM destinations WHERE id = $1 FOR UPDATE', () => ({ rowCount: 1, rows: [{ name: 'X', status: 'pending', submitted_by_user_id: USER }] })]]);
  await assert.rejects(pending.service.awardApprovalPoints(DEST), (e) => e.getStatus() === 409);
  const orphan = makeDb([['FROM destinations WHERE id = $1 FOR UPDATE', () => ({ rowCount: 1, rows: [{ name: 'X', status: 'approved', submitted_by_user_id: null }] })]]);
  await assert.rejects(orphan.service.awardApprovalPoints(DEST), (e) => e.getStatus() === 409);
  assert.equal(pending.find('INSERT INTO point_transactions').length, 0);
});

test('listReviewableVisits: memetakan baris dan tanggal ISO', async () => {
  const db = makeDb([['FROM ticket_scan_events se', () => ({ rowCount: 1, rows: [{ visit_id: VISIT, booking_code: 'NG-1', destination_id: DEST, destination_name: 'Kawah Bromo', visit_date: '2026-12-20', scanned_at: new Date('2026-12-19T22:12:00Z') }] })]]);
  const { items } = await db.service.listReviewableVisits(USER);
  assert.deepEqual(items, [{ visit_id: VISIT, booking_code: 'NG-1', destination_id: DEST, destination_name: 'Kawah Bromo', visit_date: '2026-12-20', scanned_at: '2026-12-19T22:12:00.000Z' }]);
  assert.deepEqual(db.log[0].params, [USER]);
});

test('listDestinationReviews: nama disamarkan, rating angka, limit dibatasi 50', async () => {
  const db = makeDb([
    ['SELECT name, rating_avg, review_count FROM destinations', () => ({ rowCount: 1, rows: [{ name: 'Kawah Bromo', rating_avg: '4.30', review_count: 120 }] })],
    ['FROM destination_reviews r', () => ({ rowCount: 1, rows: [{ review_id: REVIEW, destination_id: DEST, destination_name: 'Kawah Bromo', rating: 5, comment: 'Bagus sekali', status: 'published', verified: true, author_full_name: 'Dewi Anggraini', visit_date: '2026-12-06', created_at: new Date('2026-12-07T02:10:00Z') }] })],
  ]);
  const result = await db.service.listDestinationReviews(DEST, '999', '-5');
  assert.equal(result.rating_avg, 4.3);
  assert.equal(result.review_count, 120);
  assert.equal(result.items[0].author_name, 'Dewi A.');
  assert.equal(result.items[0].verified, true);
  assert.equal(result.items[0].created_at, '2026-12-07T02:10:00.000Z');
  assert.deepEqual(db.find('FROM destination_reviews r')[0].params, [DEST, 50, 0]);
});

test('listDestinationReviews: 404 bila destinasi tidak ada', async () => {
  const db = makeDb([['SELECT name, rating_avg, review_count FROM destinations', () => ({ rowCount: 0, rows: [] })]]);
  await assert.rejects(db.service.listDestinationReviews(DEST), (e) => e.getStatus() === 404);
});

test('listAdminReviews: filter status opsional, status salah ditolak 400', async () => {
  const db = makeDb([['FROM destination_reviews r', () => ({ rowCount: 0, rows: [] })]]);
  await db.service.listAdminReviews(undefined);
  await db.service.listAdminReviews('hidden');
  const calls = db.find('FROM destination_reviews r');
  assert.equal(calls[0].params[0], null);
  assert.equal(calls[1].params[0], 'hidden');
  await assert.rejects(db.service.listAdminReviews('apa-saja'), (e) => e.getStatus() === 400);
});

test('PointsService.getSummary: saldo tidak negatif dan riwayat dipetakan', async () => {
  const db = makeDb([
    ['SELECT point_balance FROM users', () => ({ rowCount: 1, rows: [{ point_balance: null }] })],
    ['FROM point_transactions WHERE user_id = $1 ORDER BY', () => ({ rowCount: 1, rows: [{ id: 'pt-1', points: 10, reason: 'review_posted', description: 'Ulasan terverifikasi: Kawah Bromo', created_at: new Date('2026-12-07T02:10:00Z') }] })],
  ]);
  const summary = await db.points.getSummary(USER, 20);
  assert.equal(summary.balance, 0);
  assert.equal(summary.items[0].created_at, '2026-12-07T02:10:00.000Z');
  assert.equal(summary.items[0].reason, 'review_posted');
});
