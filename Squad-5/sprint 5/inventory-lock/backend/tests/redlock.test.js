"use strict";

/**
 * File: backend/tests/redlock.test.js
 * Tanggung Jawab: George Blaciano Kunemara Putra
 * Deskripsi: Uji otomatis Redlock 15 menit, rollback multi-item, & simulasi race condition.
 */

const assert = require("assert");
const { RedlockService, buildInventoryLockKey } = require("../services/redlock.service");

async function runTests() {
  console.log("=========================================================");
  console.log("🧪 PENGUJIAN INVENTORY LOCKING (ISSUE #30 - SQUAD 5)");
  console.log("=========================================================\n");

  const redlock = new RedlockService();

  // Contoh test dasar untuk RedlockService (sudah bisa langsung jalan!)
  const key = buildInventoryLockKey("accommodation", "HOMESTAY-CANDI-01", "2026-12-20");
  assert.strictEqual(key, "lock:inventory:accommodation:HOMESTAY-CANDI-01:2026-12-20");
  console.log("✅ PASS: Format lock key sesuai arsitektur:", key);

  const lock1 = await redlock.acquireLock(key, 15 * 60 * 1000, { userId: "USER-A" });
  assert.strictEqual(lock1.acquired, true);
  console.log("✅ PASS: User A berhasil mengunci stok selama 15 menit");

  const lock2 = await redlock.acquireLock(key, 15 * 60 * 1000, { userId: "USER-B" });
  assert.strictEqual(lock2.acquired, false);
  console.log("✅ PASS: User B ditolak karena item masih dikunci User A");

  // TODO (George):
  // Tambahkan pengujian lanjutan setelah inventory.service.js selesai dikerjakan oleh Rafael:
  // 1. Uji pelepasan lock dengan token salah (harus ditolak) vs token benar (harus berhasil)
  // 2. Uji TTL expired otomatis (simulasi TTL pendek misal 50ms -> tunggu -> kunci bisa diambil lagi)
  // 3. Uji Multi-Item Bundling + Atomic Rollback (jika item ke-2 gagal dikunci, item ke-1 harus lepas)
  // 4. Uji Simulasi Race Condition: jalankan 10 request bersamaan via Promise.all() berebut 1 stok terakhir,
  //    lalu pastikan tepat 1 yang sukses dan 9 ditolak!

  await redlock.releaseLock(key, lock1.lockToken);
  console.log("\n🎉 Tes dasar Redlock selesai!");
}

runTests().catch((err) => {
  console.error("❌ Tes gagal:", err);
  process.exit(1);
});
