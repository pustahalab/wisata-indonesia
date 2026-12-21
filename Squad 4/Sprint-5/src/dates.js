const { bad } = require('./errors');
const RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_RANGE_DAYS = 366;

function parseDate(s, field = 'tanggal') {
  if (typeof s !== 'string' || !RE.test(s)) throw bad('VALIDATION_ERROR', `${field} harus berformat YYYY-MM-DD`);
  const d = new Date(s + 'T00:00:00Z');
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) throw bad('VALIDATION_ERROR', `${field} bukan tanggal yang valid`);
  return d;
}
function addDays(s, n) {
  const d = parseDate(s);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
// Semua tanggal dari `from` sampai `to` (inklusif)
function eachDate(from, to) {
  const a = parseDate(from, 'from'), b = parseDate(to, 'to');
  if (b < a) throw bad('VALIDATION_ERROR', 'to tidak boleh sebelum from');
  const days = Math.round((b - a) / 86400000) + 1;
  if (days > MAX_RANGE_DAYS) throw bad('RANGE_TOO_LONG', `rentang maksimal ${MAX_RANGE_DAYS} hari`);
  return Array.from({ length: days }, (_, i) => addDays(from, i));
}
// Malam menginap: checkin inklusif, checkout eksklusif
function stayNights(checkin, checkout) {
  const a = parseDate(checkin, 'checkin'), b = parseDate(checkout, 'checkout');
  if (b <= a) throw bad('VALIDATION_ERROR', 'checkout harus setelah checkin');
  return eachDate(checkin, addDays(checkout, -1));
}
const todayStr = () => new Date().toISOString().slice(0, 10);
module.exports = { parseDate, addDays, eachDate, stayNights, todayStr, MAX_RANGE_DAYS };
