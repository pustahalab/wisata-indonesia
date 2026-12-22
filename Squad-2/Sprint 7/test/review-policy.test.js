const test = require('node:test');
const assert = require('node:assert/strict');
const policy = require('../dist/reviews/review-policy');
const { requireAdmin, requireUser } = require('../dist/reviews/auth-context');

const UUID = '11111111-1111-4111-8111-111111111111';

test('parseReviewInput menerima input valid dan merapikan komentar', () => {
  const result = policy.parseReviewInput({ visit_id: UUID, rating: 5, comment: '  Pemandangan sangat bagus  ' });
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, { visitId: UUID, rating: 5, comment: 'Pemandangan sangat bagus' });
});

test('parseReviewInput menolak visit_id, rating, dan komentar yang salah', () => {
  const bad = [
    { visit_id: 'abc', rating: 5, comment: 'Pemandangan sangat bagus' },
    { visit_id: UUID, rating: 0, comment: 'Pemandangan sangat bagus' },
    { visit_id: UUID, rating: 6, comment: 'Pemandangan sangat bagus' },
    { visit_id: UUID, rating: 3.5, comment: 'Pemandangan sangat bagus' },
    { visit_id: UUID, rating: '5', comment: 'Pemandangan sangat bagus' },
    { visit_id: UUID, rating: 5, comment: 'pendek' },
    { visit_id: UUID, rating: 5, comment: '            ' },
    { visit_id: UUID, rating: 5, comment: 'a'.repeat(policy.COMMENT_MAX + 1) },
    { visit_id: UUID, rating: 5 },
  ];
  for (const body of bad) assert.equal(policy.parseReviewInput(body).ok, false, JSON.stringify(body).slice(0, 60));
  assert.equal(policy.parseReviewInput(null).ok, false);
  assert.equal(policy.parseReviewInput({ visit_id: UUID, rating: 5, comment: 'a'.repeat(policy.COMMENT_MAX) }).ok, true);
});

test('batas poin harian: penuh, sebagian, dan tidak negatif', () => {
  const cfg = { review: 10, approval: 50, dailyCap: 30 };
  assert.equal(policy.reviewPointsToAward(0, cfg), 10);
  assert.equal(policy.reviewPointsToAward(25, cfg), 5);
  assert.equal(policy.reviewPointsToAward(30, cfg), 0);
  assert.equal(policy.reviewPointsToAward(99, cfg), 0);
  assert.equal(policy.reviewPointsToAward(-5, cfg), 10);
});

test('readPointConfig memakai bawaan untuk nilai kosong atau tidak valid', () => {
  assert.deepEqual(policy.readPointConfig({}), { review: 10, approval: 50, dailyCap: 30 });
  assert.deepEqual(policy.readPointConfig({ REVIEW_POINTS: '15', APPROVAL_POINTS: '80', REVIEW_DAILY_POINT_CAP: '0' }), { review: 15, approval: 80, dailyCap: 0 });
  assert.deepEqual(policy.readPointConfig({ REVIEW_POINTS: 'abc', APPROVAL_POINTS: '-3', REVIEW_DAILY_POINT_CAP: '' }), { review: 10, approval: 50, dailyCap: 30 });
});

test('displayName menyamarkan nama belakang', () => {
  assert.equal(policy.displayName('Dewi Anggraini'), 'Dewi A.');
  assert.equal(policy.displayName('  raka   putra  pratama '), 'raka P.');
  assert.equal(policy.displayName('Salsa'), 'Salsa');
  assert.equal(policy.displayName(null), 'Wisatawan');
  assert.equal(policy.displayName('   '), 'Wisatawan');
});

test('clampInt dan parseStatus', () => {
  assert.equal(policy.clampInt('999', 20, 1, 50), 50);
  assert.equal(policy.clampInt('-5', 0, 0, 100), 0);
  assert.equal(policy.clampInt('abc', 20, 1, 50), 20);
  assert.equal(policy.clampInt(undefined, 20, 1, 50), 20);
  assert.equal(policy.parseStatus('hidden'), 'hidden');
  assert.equal(policy.parseStatus('deleted'), null);
});

test('requireUser dan requireAdmin', () => {
  assert.equal(requireUser(UUID), UUID);
  assert.throws(() => requireUser(undefined), (e) => e.getStatus() === 401);
  assert.throws(() => requireUser('bukan-uuid'), (e) => e.getStatus() === 401);
  assert.throws(() => requireAdmin(UUID, 'tourist'), (e) => e.getStatus() === 403);
  assert.equal(requireAdmin(UUID, 'admin'), UUID);
});
