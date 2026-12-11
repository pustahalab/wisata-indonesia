// Sprint 4 | Integrasi gateway pembayaran (Midtrans / Xendit) + pencatatan escrow
// Murni logika (tanpa dependensi). Jalankan tes: node payment_gateway.js
const crypto = require('crypto');

// --- Verifikasi webhook ---------------------------------------------------
// Midtrans: signature_key = SHA512(order_id + status_code + gross_amount + ServerKey)
function verifyMidtransSignature(n, serverKey) {
  const expected = crypto.createHash('sha512')
    .update(n.order_id + n.status_code + n.gross_amount + serverKey).digest('hex');
  return expected === n.signature_key;
}
// Xendit: header x-callback-token harus sama dengan token callback akun
function verifyXenditToken(headerToken, callbackToken) {
  return Boolean(headerToken) && headerToken === callbackToken;
}

// --- Normalisasi status gateway -> status internal ------------------------
function midtransStatus(n) {
  if (n.transaction_status === 'settlement') return 'paid';
  if (n.transaction_status === 'capture' && n.fraud_status === 'accept') return 'paid';
  if (['cancel', 'deny'].includes(n.transaction_status)) return 'failed';
  if (n.transaction_status === 'expire') return 'expired';
  return 'pending';
}
function xenditStatus(n) {
  return { PAID: 'paid', SETTLED: 'paid', EXPIRED: 'expired' }[n.status] || 'pending';
}

// --- Buku besar escrow (double-entry) -------------------------------------
let seq = 0;
const newTxn = () => `txn-${++seq}`;

function entry(txn, account, debit, credit, description) {
  return { txn_id: txn, account, debit, credit, description };
}
// Dana masuk dari pelanggan: ditahan di escrow
function recordPaymentReceived(amount) {
  const t = newTxn();
  return [entry(t, 'escrow_cash', amount, 0, 'Dana masuk dari gateway'),
          entry(t, 'escrow_payable', 0, amount, 'Dana ditahan untuk pelanggan')];
}
// Trip selesai: dana dicairkan ke mitra, sisanya fee platform
function recordRelease(amount, feeRate = 0.1) {
  const fee = Math.round(amount * feeRate);
  const t = newTxn();
  return [entry(t, 'escrow_payable', amount, 0, 'Pencairan escrow'),
          entry(t, 'partner_payable', 0, amount - fee, 'Bagian mitra'),
          entry(t, 'platform_revenue', 0, fee, 'Fee platform')];
}
// Pembatalan: dana dikembalikan
function recordRefund(amount) {
  const t = newTxn();
  return [entry(t, 'escrow_payable', amount, 0, 'Refund pelanggan'),
          entry(t, 'escrow_cash', 0, amount, 'Dana keluar ke pelanggan')];
}

function isBalanced(entries) {
  const byTxn = {};
  for (const e of entries) {
    byTxn[e.txn_id] = (byTxn[e.txn_id] || 0) + e.debit - e.credit;
  }
  return Object.values(byTxn).every(v => v === 0);
}

// --- Handler webhook: verifikasi -> status -> ledger ----------------------
function handleWebhook({ gateway, body, headers = {}, config, booking }) {
  const ok = gateway === 'midtrans'
    ? verifyMidtransSignature(body, config.midtransServerKey)
    : verifyXenditToken(headers['x-callback-token'], config.xenditCallbackToken);
  if (!ok) return { http: 401, error: 'Signature/token tidak valid' };

  const status = gateway === 'midtrans' ? midtransStatus(body) : xenditStatus(body);
  if (status === 'paid') {
    if (booking.status !== 'pending_payment') return { http: 200, note: 'Duplikat, diabaikan' }; // idempotent
    return { http: 200, status, ledger: recordPaymentReceived(booking.total_amount) };
  }
  return { http: 200, status, ledger: [] };
}

module.exports = { verifyMidtransSignature, verifyXenditToken, handleWebhook,
                   recordPaymentReceived, recordRelease, recordRefund, isBalanced };

// --- Tes sederhana --------------------------------------------------------
if (require.main === module) {
  const assert = require('assert');
  const cfg = { midtransServerKey: 'SB-Mid-server-xxx', xenditCallbackToken: 'tok123' };
  const booking = { status: 'pending_payment', total_amount: 1500000 };
  const mk = (extra) => {
    const b = { order_id: 'ORD-1', status_code: '200', gross_amount: '1500000.00',
                transaction_status: 'settlement', ...extra };
    b.signature_key = crypto.createHash('sha512')
      .update(b.order_id + b.status_code + b.gross_amount + cfg.midtransServerKey).digest('hex');
    return b;
  };

  let r = handleWebhook({ gateway: 'midtrans', body: mk(), config: cfg, booking });
  assert.strictEqual(r.status, 'paid'); assert.ok(isBalanced(r.ledger));
  console.log('1. Midtrans settlement  -> paid, ledger seimbang: OK');

  r = handleWebhook({ gateway: 'midtrans', body: { ...mk(), signature_key: 'palsu' }, config: cfg, booking });
  assert.strictEqual(r.http, 401);
  console.log('2. Signature palsu       -> ditolak 401: OK');

  r = handleWebhook({ gateway: 'xendit', body: { status: 'PAID' }, headers: { 'x-callback-token': 'tok123' }, config: cfg, booking });
  assert.strictEqual(r.status, 'paid');
  console.log('3. Xendit PAID           -> paid: OK');

  r = handleWebhook({ gateway: 'xendit', body: { status: 'PAID' }, headers: { 'x-callback-token': 'salah' }, config: cfg, booking });
  assert.strictEqual(r.http, 401);
  console.log('4. Token Xendit salah    -> ditolak 401: OK');

  r = handleWebhook({ gateway: 'midtrans', body: mk(), config: cfg, booking: { ...booking, status: 'paid' } });
  assert.strictEqual(r.note, 'Duplikat, diabaikan');
  console.log('5. Webhook ganda         -> diabaikan (idempotent): OK');

  const rel = recordRelease(1500000, 0.1);
  assert.ok(isBalanced(rel)); assert.strictEqual(rel[2].credit, 150000);
  console.log('6. Pencairan escrow      -> mitra 1.350.000 + fee 150.000, seimbang: OK');

  assert.ok(isBalanced(recordRefund(1500000)));
  console.log('7. Refund                -> seimbang: OK');
}
