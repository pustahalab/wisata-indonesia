"use strict";

/**
  File: backend/tests/redlock.test.js
  Tanggung Jawab: George Blaciano Kunemara Putra
  Deskripsi: Uji otomatis Redlock 15 menit, rollback multi-item, REST API, & simulasi race condition.
 */

const assert = require("assert");
const crypto = require("crypto");
const http = require("http");
const { createApp } = require("../app");
const {
  RedlockService,
  buildInventoryLockKey,
  DEFAULT_LOCK_TTL_MS,
} = require("../services/redlock.service");

let passed = 0;
let failed = 0;

async function runTest(name, fn) {
  try {
    await fn();
    console.log(`✅ PASS: ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`❌ FAIL: ${name} -> ${err.message}`);
    failed += 1;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Test-only in-memory service harness yang memakai RedlockService asli untuk
 * memverifikasi controller, routing, status HTTP, atomic rollback, dan race condition
 * secara terisolasi tanpa menyentuh implementasi service milik Rafael.
 */
function createHttpTestHarnessService() {
  const redlockService = new RedlockService();
  const reservations = new Map();
  const stockDb = [
    {
      itemType: "accommodation",
      itemId: "HOMESTAY-CANDI-01",
      itemName: "Homestay Griya Borobudur",
      date: "2026-12-20",
      totalQuota: 5,
      soldQuota: 4, // Sisa 1 kamar!
    },
    {
      itemType: "ticket",
      itemId: "TKT-BOROBUDUR",
      itemName: "Tiket Masuk Candi Borobudur",
      date: "2026-12-20",
      totalQuota: 100,
      soldQuota: 50,
    },
    {
      itemType: "transport",
      itemId: "JEEP-BROMO-01",
      itemName: "Jeep Bromo Sunrise",
      date: "2026-12-20",
      totalQuota: 2,
      soldQuota: 2, // Sudah habis!
    },
  ];

  function findStock(itemType, itemId, date) {
    return stockDb.find(
      (s) => s.itemType === itemType && s.itemId === itemId && s.date === date,
    );
  }

  return {
    redlockService,

    listInventory() {
      return {
        items: stockDb.map((item) => ({
          ...item,
          remainingQuota: Math.max(0, item.totalQuota - item.soldQuota),
        })),
        activeLocks: redlockService.getActiveMemoryLocks(),
      };
    },

    async lockInventoryItems({ userId, items, ttlMs = DEFAULT_LOCK_TTL_MS }) {
      const acquiredLocks = [];

      try {
        for (const reqItem of items) {
          const stock = findStock(
            reqItem.itemType,
            reqItem.itemId,
            reqItem.date,
          );
          if (!stock) {
            const err = new Error(`Item ${reqItem.itemId} tidak ditemukan`);
            err.statusCode = 404;
            err.code = "NOT_FOUND";
            throw err;
          }

          const remaining = stock.totalQuota - stock.soldQuota;
          if (remaining < reqItem.quantity) {
            const err = new Error(
              `Stok item ${reqItem.itemId} habis atau kuota tidak mencukupi`,
            );
            err.statusCode = 409;
            err.code = "OUT_OF_STOCK";
            throw err;
          }

          const key = buildInventoryLockKey(
            reqItem.itemType,
            reqItem.itemId,
            reqItem.date,
          );
          const lockResult = await redlockService.acquireLock(key, ttlMs, {
            userId,
            quantity: reqItem.quantity,
          });

          if (!lockResult.acquired) {
            const err = new Error(
              `Item ${reqItem.itemId} sedang dikunci oleh pengguna lain`,
            );
            err.statusCode = 409;
            err.code = "INVENTORY_LOCKED";
            err.remainingTtlMs = lockResult.remainingTtlMs;
            throw err;
          }

          acquiredLocks.push({
            ...lockResult,
            itemType: reqItem.itemType,
            itemId: reqItem.itemId,
            date: reqItem.date,
            quantity: reqItem.quantity,
          });
        }

        const reservationId = `RES-${crypto.randomUUID().slice(0, 8)}`;
        const expiresAt = acquiredLocks[0].expiresAt;
        const record = {
          reservationId,
          userId,
          status: "LOCKED",
          ttlMs,
          expiresAt,
          locks: acquiredLocks.map(
            ({
              key,
              lockToken,
              expiresAt: exp,
              itemType,
              itemId,
              date,
              quantity,
            }) => ({
              key,
              lockToken,
              expiresAt: exp,
              itemType,
              itemId,
              date,
              quantity,
            }),
          ),
        };
        reservations.set(reservationId, record);

        return {
          reservationId: record.reservationId,
          expiresAt: record.expiresAt,
          ttlMs: record.ttlMs,
          locks: record.locks,
        };
      } catch (err) {
        // Atomic rollback seluruh lock yang sudah sempat diambil pada transaksi ini
        for (const acquired of acquiredLocks) {
          await redlockService.releaseLock(acquired.key, acquired.lockToken);
        }
        throw err;
      }
    },

    async confirmReservation({ reservationId, lockTokens }) {
      const reservation = reservations.get(reservationId);
      if (!reservation) {
        const err = new Error("Reservasi tidak ditemukan");
        err.statusCode = 404;
        err.code = "NOT_FOUND";
        throw err;
      }
      if (reservation.status !== "LOCKED") {
        const err = new Error(
          `Reservasi sudah berstatus ${reservation.status}`,
        );
        err.statusCode = 409;
        err.code =
          reservation.status === "CONFIRMED"
            ? "ALREADY_CONFIRMED"
            : "ALREADY_RELEASED";
        throw err;
      }

      const tokenList = Array.isArray(lockTokens) ? lockTokens : [lockTokens];
      for (const lockItem of reservation.locks) {
        if (!tokenList.includes(lockItem.lockToken)) {
          const err = new Error(
            "lockToken tidak cocok atau tidak berhak mengonfirmasi reservasi",
          );
          err.statusCode = 403;
          err.code = "TOKEN_MISMATCH";
          throw err;
        }
      }

      for (const lockItem of reservation.locks) {
        const stock = findStock(
          lockItem.itemType,
          lockItem.itemId,
          lockItem.date,
        );
        if (!stock || stock.totalQuota - stock.soldQuota < lockItem.quantity) {
          const err = new Error("Kuota sudah tidak tersedia saat konfirmasi");
          err.statusCode = 409;
          err.code = "OUT_OF_STOCK";
          throw err;
        }
      }

      for (const lockItem of reservation.locks) {
        const stock = findStock(
          lockItem.itemType,
          lockItem.itemId,
          lockItem.date,
        );
        stock.soldQuota += lockItem.quantity;
        await redlockService.releaseLock(lockItem.key, lockItem.lockToken);
      }

      reservation.status = "CONFIRMED";
      reservation.confirmedAt = new Date().toISOString();
      return reservation;
    },

    async releaseReservation({ reservationId, lockTokens }) {
      const reservation = reservations.get(reservationId);
      if (!reservation) {
        const err = new Error("Reservasi tidak ditemukan");
        err.statusCode = 404;
        err.code = "NOT_FOUND";
        throw err;
      }
      if (reservation.status !== "LOCKED") {
        const err = new Error(
          `Reservasi sudah berstatus ${reservation.status}`,
        );
        err.statusCode = 409;
        err.code = "ALREADY_RELEASED";
        throw err;
      }

      const tokenList = Array.isArray(lockTokens) ? lockTokens : [lockTokens];
      for (const lockItem of reservation.locks) {
        if (!tokenList.includes(lockItem.lockToken)) {
          const err = new Error("lockToken tidak cocok untuk melepas lock ini");
          err.statusCode = 403;
          err.code = "TOKEN_MISMATCH";
          throw err;
        }
      }

      for (const lockItem of reservation.locks) {
        await redlockService.releaseLock(lockItem.key, lockItem.lockToken);
      }

      reservation.status = "RELEASED";
      reservation.releasedAt = new Date().toISOString();
      return reservation;
    },
  };
}

async function runTests() {
  console.log("==============================================================");
  console.log("🧪 PENGUJIAN INVENTORY LOCKING 15 MENIT (ISSUE #30 - SQUAD 5)");
  console.log(
    "==============================================================\n",
  );

  // ---------------------------------------------------------------------------
  // BAGIAN A: PENGUJIAN UNIT REDLOCK SERVICE ASLI
  // ---------------------------------------------------------------------------
  await runTest(
    "1. Format key lock resmi sesuai arsitektur NusantaraGo",
    () => {
      const key = buildInventoryLockKey(
        "accommodation",
        "HOMESTAY-CANDI-01",
        "2026-12-20",
      );
      assert.strictEqual(
        key,
        "lock:inventory:accommodation:HOMESTAY-CANDI-01:2026-12-20",
      );
      assert.throws(() => buildInventoryLockKey("", "ID", "2026-12-20"));
    },
  );

  await runTest(
    "2. Akuisisi lock 15 menit (900.000 ms) oleh User A & penolakan User B",
    async () => {
      const redlock = new RedlockService();
      const key = buildInventoryLockKey(
        "accommodation",
        "HOMESTAY-CANDI-01",
        "2026-12-20",
      );

      const lockA = await redlock.acquireLock(key, DEFAULT_LOCK_TTL_MS, {
        userId: "USER-A",
      });
      assert.strictEqual(lockA.acquired, true);
      assert.strictEqual(lockA.ttlMs, 900000);
      assert.ok(lockA.lockToken);

      const lockB = await redlock.acquireLock(key, DEFAULT_LOCK_TTL_MS, {
        userId: "USER-B",
      });
      assert.strictEqual(lockB.acquired, false);
      assert.strictEqual(lockB.lockToken, null);
      assert.ok(lockB.remainingTtlMs > 0);
    },
  );

  await runTest(
    "3. Pelepasan lock aman: token salah ditolak, token sah berhasil",
    async () => {
      const redlock = new RedlockService();
      const key = buildInventoryLockKey(
        "ticket",
        "TKT-BOROBUDUR",
        "2026-12-20",
      );

      const lockA = await redlock.acquireLock(key, 60000, { userId: "USER-A" });
      const hijackAttempt = await redlock.releaseLock(
        key,
        "token-palsu-hacker",
      );
      assert.strictEqual(hijackAttempt.released, false);
      assert.strictEqual(hijackAttempt.reason, "TOKEN_MISMATCH");

      const validRelease = await redlock.releaseLock(key, lockA.lockToken);
      assert.strictEqual(validRelease.released, true);

      const lockB = await redlock.acquireLock(key, 60000, { userId: "USER-B" });
      assert.strictEqual(lockB.acquired, true);
    },
  );

  await runTest(
    "4. Perpanjangan lock (extendLock) hanya sah untuk pemilik token",
    async () => {
      const redlock = new RedlockService();
      const key = buildInventoryLockKey(
        "transport",
        "JEEP-BROMO-01",
        "2026-12-20",
      );

      const lockA = await redlock.acquireLock(key, 1000, { userId: "USER-A" });
      const badExtend = await redlock.extendLock(key, "token-salah", 5000);
      assert.strictEqual(badExtend.extended, false);

      const goodExtend = await redlock.extendLock(key, lockA.lockToken, 5000);
      assert.strictEqual(goodExtend.extended, true);
    },
  );

  await runTest(
    "5. Auto-expire lock ketika TTL habis (simulasi TTL 50 ms)",
    async () => {
      const redlock = new RedlockService();
      const key = buildInventoryLockKey(
        "package",
        "PKG-DIENG-01",
        "2026-12-20",
      );

      const lock1 = await redlock.acquireLock(key, 50, { userId: "USER-A" });
      assert.strictEqual(lock1.acquired, true);

      await sleep(80);
      assert.strictEqual(redlock.getActiveMemoryLocks().length, 0);

      const lock2 = await redlock.acquireLock(key, 60000, { userId: "USER-B" });
      assert.strictEqual(lock2.acquired, true);
    },
  );

  await runTest(
    "6. Simulasi Race Condition (10 request serentak ke RedlockService -> 1 menang, 9 ditolak)",
    async () => {
      const redlock = new RedlockService();
      const key = buildInventoryLockKey(
        "accommodation",
        "HOMESTAY-CANDI-01",
        "2026-12-20",
      );

      const concurrentRequests = Array.from({ length: 10 }, (_, idx) =>
        redlock.acquireLock(key, DEFAULT_LOCK_TTL_MS, {
          userId: `USER-${idx + 1}`,
        }),
      );
      const results = await Promise.all(concurrentRequests);

      const winners = results.filter((r) => r.acquired === true);
      const losers = results.filter((r) => r.acquired === false);
      assert.strictEqual(winners.length, 1);
      assert.strictEqual(losers.length, 9);
    },
  );

  // ---------------------------------------------------------------------------
  // BAGIAN B: PENGUJIAN HTTP API, CONTROLLER, VALIDASI & RACE CONDITION END-TO-END
  // ---------------------------------------------------------------------------
  const harnessService = createHttpTestHarnessService();
  const app = createApp(harnessService);
  const server = http.createServer(app);

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    await runTest(
      "7. GET /health dan GET /api/v1/inventory (termasuk filter itemType)",
      async () => {
        const healthRes = await fetch(`${baseUrl}/health`);
        const healthJson = await healthRes.json();
        assert.strictEqual(healthRes.status, 200);
        assert.strictEqual(healthJson.status, "ok");
        assert.strictEqual(healthJson.issue, "#30");
        assert.strictEqual(healthJson.lockTtlMs, 900000);

        const invRes = await fetch(
          `${baseUrl}/api/v1/inventory?itemType=accommodation`,
        );
        const invJson = await invRes.json();
        assert.strictEqual(invRes.status, 200);
        assert.strictEqual(invJson.success, true);
        assert.strictEqual(invJson.data.items.length, 1);
        assert.strictEqual(invJson.data.items[0].remainingQuota, 1);
      },
    );

    await runTest(
      "8. Validasi input HTTP: body invalid (400), JSON rusak (400), & 404 route",
      async () => {
        const badLockRes = await fetch(`${baseUrl}/api/v1/inventory/lock`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId: "", items: [] }),
        });
        assert.strictEqual(badLockRes.status, 400);

        const badJsonRes = await fetch(`${baseUrl}/api/v1/inventory/lock`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{invalid-json",
        });
        const badJsonBody = await badJsonRes.json();
        assert.strictEqual(badJsonRes.status, 400);
        assert.strictEqual(badJsonBody.code, "INVALID_JSON");

        const notFoundRes = await fetch(
          `${baseUrl}/api/v1/inventory/unknown-endpoint`,
        );
        assert.strictEqual(notFoundRes.status, 404);
      },
    );

    await runTest(
      "9. Multi-Item Bundling & Atomic Rollback via HTTP (item ke-2 habis -> item ke-1 ikut lepas)",
      async () => {
        const res = await fetch(`${baseUrl}/api/v1/inventory/lock`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userId: "USR-BUNDLING",
            items: [
              {
                itemType: "ticket",
                itemId: "TKT-BOROBUDUR",
                date: "2026-12-20",
                quantity: 1,
              },
              {
                itemType: "transport",
                itemId: "JEEP-BROMO-01",
                date: "2026-12-20",
                quantity: 1,
              }, // Stok 0
            ],
          }),
        });
        assert.strictEqual(res.status, 409);

        // Pastikan lock untuk TKT-BOROBUDUR sudah otomatis dilepas (rollback)
        const locksRes = await fetch(`${baseUrl}/api/v1/inventory/locks`);
        const locksJson = await locksRes.json();
        assert.strictEqual(locksRes.status, 200);
        assert.strictEqual(locksJson.data.totalActiveLocks, 0);
      },
    );

    await runTest(
      "10. Siklus HTTP lengkap: Lock (201) -> Salah Token (403) -> Release (200) -> Confirm (200)",
      async () => {
        // A. User A mengunci tiket
        const lockRes = await fetch(`${baseUrl}/api/v1/inventory/lock`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userId: "USR-A",
            items: [
              {
                itemType: "ticket",
                itemId: "TKT-BOROBUDUR",
                date: "2026-12-20",
                quantity: 2,
              },
            ],
          }),
        });
        const lockData = await lockRes.json();
        assert.strictEqual(lockRes.status, 201);
        assert.ok(lockData.data.reservationId);
        const tokenA = lockData.data.locks[0].lockToken;

        // B. User lain mencoba melepas dengan token salah -> harus 403 Forbidden
        const badReleaseRes = await fetch(
          `${baseUrl}/api/v1/inventory/release`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              reservationId: lockData.data.reservationId,
              lockTokens: ["token-palsu"],
            }),
          },
        );
        assert.strictEqual(badReleaseRes.status, 403);

        // C. User A batal -> release sah -> 200 OK
        const goodReleaseRes = await fetch(
          `${baseUrl}/api/v1/inventory/release`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              reservationId: lockData.data.reservationId,
              lockTokens: [tokenA],
            }),
          },
        );
        assert.strictEqual(goodReleaseRes.status, 200);

        // D. User B mengunci lalu konfirmasi bayar -> stok berkurang permanen
        const lockBRes = await fetch(`${baseUrl}/api/v1/inventory/lock`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userId: "USR-B",
            items: [
              {
                itemType: "ticket",
                itemId: "TKT-BOROBUDUR",
                date: "2026-12-20",
                quantity: 2,
              },
            ],
          }),
        });
        const lockBData = await lockBRes.json();
        assert.strictEqual(lockBRes.status, 201);

        const confirmRes = await fetch(`${baseUrl}/api/v1/inventory/confirm`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            reservationId: lockBData.data.reservationId,
            lockTokens: [lockBData.data.locks[0].lockToken],
          }),
        });
        assert.strictEqual(confirmRes.status, 200);

        const invAfter = await fetch(
          `${baseUrl}/api/v1/inventory?itemType=ticket`,
        );
        const invAfterJson = await invAfter.json();
        assert.strictEqual(invAfterJson.data.items[0].remainingQuota, 48); // Awal 50 - 2 = 48
      },
    );

    await runTest(
      "11. Simulasi Race Condition HTTP: 10 request POST /lock serentak ke sisa 1 kamar -> 1 (201) & 9 (409)",
      async () => {
        const requests = Array.from({ length: 10 }, (_, idx) =>
          fetch(`${baseUrl}/api/v1/inventory/lock`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              userId: `USR-RACE-${idx + 1}`,
              items: [
                {
                  itemType: "accommodation",
                  itemId: "HOMESTAY-CANDI-01",
                  date: "2026-12-20",
                  quantity: 1,
                },
              ],
            }),
          }).then(async (res) => ({
            status: res.status,
            body: await res.json(),
          })),
        );

        const responses = await Promise.all(requests);
        const created = responses.filter((r) => r.status === 201);
        const conflicts = responses.filter((r) => r.status === 409);

        assert.strictEqual(created.length, 1);
        assert.strictEqual(conflicts.length, 9);
        assert.ok(
          conflicts.every((c) => typeof c.body.retryAfterSeconds === "number"),
        );
      },
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  console.log(
    "\n==============================================================",
  );
  console.log(`📊 HASIL PENGUJIAN: ${passed} PASS / ${failed} FAIL`);
  console.log("==============================================================");

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error("❌ Kesalahan tak terduga saat pengujian:", err);
  process.exit(1);
});
