const { bad } = require('./errors');
const isStr = (v) => typeof v === 'string' && v.trim().length > 0;
const isInt = (v, min = 0) => Number.isInteger(v) && v >= min;
const isMoney = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
function reqStr(o, k, max = 200) {
  if (!isStr(o[k])) throw bad('VALIDATION_ERROR', `${k} wajib diisi`);
  if (o[k].trim().length > max) throw bad('VALIDATION_ERROR', `${k} maksimal ${max} karakter`);
  return o[k].trim();
}
function reqInt(o, k, min = 1) {
  if (!isInt(o[k], min)) throw bad('VALIDATION_ERROR', `${k} harus bilangan bulat >= ${min}`);
  return o[k];
}
function reqMoney(o, k) {
  if (!isMoney(o[k])) throw bad('VALIDATION_ERROR', `${k} harus angka >= 0`);
  return o[k];
}
function optGeo(o) {
  const { latitude: lat, longitude: lng } = o;
  if (lat == null && lng == null) return { latitude: null, longitude: null };
  if (typeof lat !== 'number' || typeof lng !== 'number' || lat < -90 || lat > 90 || lng < -180 || lng > 180)
    throw bad('VALIDATION_ERROR', 'latitude/longitude tidak valid');
  return { latitude: lat, longitude: lng };
}
module.exports = { isStr, isInt, isMoney, reqStr, reqInt, reqMoney, optGeo };
