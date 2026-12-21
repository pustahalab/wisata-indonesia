// Error terstruktur: dipetakan ke HTTP status oleh src/api.js
class AppError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    Object.assign(this, extra);
  }
}
const bad = (code, msg, extra) => new AppError(400, code, msg, extra);
const notFound = (msg) => new AppError(404, 'NOT_FOUND', msg);
const forbidden = (msg) => new AppError(403, 'FORBIDDEN', msg);
const conflict = (code, msg, extra) => new AppError(409, code, msg, extra);
module.exports = { AppError, bad, notFound, forbidden, conflict };
