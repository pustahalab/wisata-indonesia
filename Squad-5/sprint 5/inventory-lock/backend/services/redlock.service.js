"use strict";

/**
 * ============================================================================
 * CONTOH IMPLEMENTASI LENGKAP: MESIN DISTRIBUTED LOCK (REDIS REDLOCK)
 * File: backend/services/redlock.service.js
 * Pemilik Awal / Referensi: Rafael Elano Prasetya & George Blaciano (Issue #30)
 * ============================================================================
 *
 * Fungsi modul ini:
 * 1. Membentuk format key resmi NusantaraGo: lock:inventory:{item_type}:{item_id}:{date}
 * 2. Mengakuisisi kunci secara atomik selama 15 menit (900.000 ms) menggunakan token UUID unik.
 * 3. Memastikan pelepasan & perpanjangan lock hanya bisa dilakukan oleh pemilik token yang sah
 *    (menggunakan skrip Lua atomik saat memakai Redis, atau Map atomik pada mode in-memory fallback).
 */

const crypto = require("crypto");

// Default TTL sesuai Blueprint & Dokumen Arsitektur: 15 menit = 900.000 ms
const DEFAULT_LOCK_TTL_MS = Number(process.env.LOCK_TTL_MS) || 15 * 60 * 1000;

// Lua script untuk melepas lock hanya jika nilainya cocok dengan lockToken pemilik
const LUA_RELEASE_SCRIPT = `
  if redis.call("get", KEYS[1]) == ARGV[1] then
    return redis.call("del", KEYS[1])
  else
    return 0
  end
`;

// Lua script untuk memperpanjang TTL lock hanya jika pemiliknya cocok
const LUA_EXTEND_SCRIPT = `
  if redis.call("get", KEYS[1]) == ARGV[1] then
    return redis.call("pexpire", KEYS[1], ARGV[2])
  else
    return 0
  end
`;

/**
 * Membentuk key Redis standar sesuai Dokumen Arsitektur NusantaraGo Bagian 4.
 * Format: lock:inventory:{item_type}:{item_id}:{date}
 */
function buildInventoryLockKey(itemType, itemId, date) {
  if (!itemType || !itemId || !date) {
    throw new Error("itemType, itemId, dan date wajib diisi untuk membentuk lock key");
  }
  return `lock:inventory:${String(itemType).trim()}:${String(itemId).trim()}:${String(date).trim()}`;
}

class RedlockService {
  /**
   * @param {object|null} redisClient - Instance ioredis (opsional). Jika null atau belum ready,
   *                                    service otomatis memakai in-memory fallback.
   */
  constructor(redisClient = null) {
    this.redis = redisClient;
    // Penyimpanan fallback lokal: key -> { lockToken, expiresAt, metadata }
    this.memoryLocks = new Map();
  }

  /**
   * Mengecek apakah koneksi Redis aktif siap dipakai.
   */
  isRedisReady() {
    return Boolean(this.redis && this.redis.status === "ready");
  }

  /**
   * Membersihkan lock yang sudah lewat masa TTL di penyimpanan in-memory.
   */
  _purgeExpiredMemoryLock(key) {
    const entry = this.memoryLocks.get(key);
    if (entry && entry.expiresAt <= Date.now()) {
      this.memoryLocks.delete(key);
      return null;
    }
    return entry || null;
  }

  /**
   * 1. Mengakuisisi lock secara atomik (SET key token PX ttl NX).
   * @param {string} key - Lock key (misal hasil dari buildInventoryLockKey)
   * @param {number} ttlMs - Durasi penguncian dalam milidetik (default 15 menit)
   * @param {object} metadata - Info tambahan untuk keperluan debugging/monitoring
   */
  async acquireLock(key, ttlMs = DEFAULT_LOCK_TTL_MS, metadata = {}) {
    if (!key) {
      throw new Error("Lock key tidak boleh kosong");
    }
    if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
      throw new Error("ttlMs harus berupa angka positif");
    }

    const lockToken = crypto.randomUUID();
    const now = Date.now();
    const expiresAtMs = now + ttlMs;

    // Jalur A: Menggunakan Redis asli jika tersedia & terhubung
    if (this.isRedisReady()) {
      const result = await this.redis.set(key, lockToken, "PX", ttlMs, "NX");
      if (result !== "OK") {
        const remainingTtlMs = await this.redis.pttl(key);
        return {
          acquired: false,
          mode: "redis",
          key,
          lockToken: null,
          remainingTtlMs: remainingTtlMs > 0 ? remainingTtlMs : 0,
        };
      }

      return {
        acquired: true,
        mode: "redis",
        key,
        lockToken,
        ttlMs,
        expiresAt: new Date(expiresAtMs).toISOString(),
      };
    }

    // Jalur B: In-Memory Fallback (aman untuk simulasi lokal / unit test tanpa Redis)
    const activeEntry = this._purgeExpiredMemoryLock(key);
    if (activeEntry) {
      return {
        acquired: false,
        mode: "memory",
        key,
        lockToken: null,
        remainingTtlMs: Math.max(0, activeEntry.expiresAt - now),
      };
    }

    this.memoryLocks.set(key, {
      lockToken,
      expiresAt: expiresAtMs,
      metadata,
    });

    return {
      acquired: true,
      mode: "memory",
      key,
      lockToken,
      ttlMs,
      expiresAt: new Date(expiresAtMs).toISOString(),
    };
  }

  /**
   * 2. Melepas lock secara aman (hanya berhasil jika lockToken cocok dengan pemiliknya).
   */
  async releaseLock(key, lockToken) {
    if (!key || !lockToken) {
      return { released: false, reason: "INVALID_ARGUMENTS" };
    }

    if (this.isRedisReady()) {
      const deletedCount = await this.redis.eval(LUA_RELEASE_SCRIPT, 1, key, lockToken);
      return {
        released: deletedCount === 1,
        mode: "redis",
        reason: deletedCount === 1 ? "RELEASED" : "TOKEN_MISMATCH_OR_EXPIRED",
      };
    }

    const activeEntry = this._purgeExpiredMemoryLock(key);
    if (!activeEntry) {
      return { released: false, mode: "memory", reason: "LOCK_NOT_FOUND_OR_EXPIRED" };
    }
    if (activeEntry.lockToken !== lockToken) {
      return { released: false, mode: "memory", reason: "TOKEN_MISMATCH" };
    }

    this.memoryLocks.delete(key);
    return { released: true, mode: "memory", reason: "RELEASED" };
  }

  /**
   * 3. Memperpanjang masa aktif lock jika pemilik token sah masih membutuhkan waktu.
   */
  async extendLock(key, lockToken, extraTtlMs = DEFAULT_LOCK_TTL_MS) {
    if (!key || !lockToken || !Number.isFinite(extraTtlMs) || extraTtlMs <= 0) {
      return { extended: false, reason: "INVALID_ARGUMENTS" };
    }

    if (this.isRedisReady()) {
      const updated = await this.redis.eval(LUA_EXTEND_SCRIPT, 1, key, lockToken, extraTtlMs);
      return {
        extended: updated === 1,
        mode: "redis",
        expiresAt: updated === 1 ? new Date(Date.now() + extraTtlMs).toISOString() : null,
      };
    }

    const activeEntry = this._purgeExpiredMemoryLock(key);
    if (!activeEntry || activeEntry.lockToken !== lockToken) {
      return { extended: false, mode: "memory" };
    }

    activeEntry.expiresAt = Date.now() + extraTtlMs;
    return {
      extended: true,
      mode: "memory",
      expiresAt: new Date(activeEntry.expiresAt).toISOString(),
    };
  }

  /**
   * 4. Memeriksa daftar lock yang sedang aktif di penyimpanan in-memory (untuk dashboard monitoring).
   */
  getActiveMemoryLocks() {
    const active = [];
    const now = Date.now();
    for (const [key, entry] of this.memoryLocks.entries()) {
      if (entry.expiresAt <= now) {
        this.memoryLocks.delete(key);
        continue;
      }
      active.push({
        key,
        remainingTtlMs: entry.expiresAt - now,
        expiresAt: new Date(entry.expiresAt).toISOString(),
        metadata: entry.metadata,
      });
    }
    return active;
  }
}

module.exports = {
  RedlockService,
  buildInventoryLockKey,
  DEFAULT_LOCK_TTL_MS,
};
