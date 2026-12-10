"use strict";

/**
 * File: backend/config/redis.js
 * Tanggung Jawab: Rafael Elano Prasetya
 * Deskripsi: Inisialisasi koneksi Redis (ioredis) dengan fallback otomatis jika Redis offline.
 */

// const Redis = require("ioredis");

function createRedisClient() {
  // TODO (Rafael):
  // 1. Baca URL Redis dari process.env.REDIS_URL (default: "redis://localhost:6379")
  // 2. Buat instance ioredis dengan lazyConnect / retryStrategy agar tidak crash jika Redis belum jalan
  // 3. Tangani event "connect" dan "error" dengan log yang informatif
  // 4. Kembalikan client Redis (atau null jika ingin berjalan di mode in-memory fallback)
  return null;
}

module.exports = {
  createRedisClient,
};
