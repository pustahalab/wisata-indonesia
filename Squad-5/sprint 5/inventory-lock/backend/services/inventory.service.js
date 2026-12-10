"use strict";

/**
 * File: backend/services/inventory.service.js
 * Tanggung Jawab: Rafael Elano Prasetya
 * Deskripsi: Logika bisnis reservasi kuota, multi-item bundling lock, rollback atomik, & konfirmasi.
 */

const { RedlockService, buildInventoryLockKey, DEFAULT_LOCK_TTL_MS } = require("./redlock.service");
const inventoryDb = require("../data/inventory.mock");

const redlockService = new RedlockService();
const activeReservations = new Map();

function listInventory() {
  // TODO (Rafael):
  // Kembalikan seluruh item dari inventoryDb beserta hitungan remainingQuota (totalQuota - soldQuota)
  // dan informasi lock aktif dari redlockService.getActiveMemoryLocks()
  return {
    items: inventoryDb,
    activeLocks: redlockService.getActiveMemoryLocks(),
  };
}

async function lockInventoryItems({ userId, items, ttlMs = DEFAULT_LOCK_TTL_MS }) {
  // TODO (Rafael):
  // 1. Validasi userId dan array items tidak kosong
  // 2. Untuk setiap item di `items`:
  //    a. Cari item di inventoryDb berdasarkan itemType, itemId, date
  //    b. Cek sisa kuota (totalQuota - soldQuota >= item.quantity)
  //    c. Bentuk key lewat buildInventoryLockKey(item.itemType, item.itemId, item.date)
  //    d. Panggil await redlockService.acquireLock(key, ttlMs, { userId, quantity: item.quantity })
  // 3. PENTING (Atomic Rollback untuk Multi-Item Bundling):
  //    Jika ada SATU item saja yang gagal dikunci atau kuotanya kurang,
  //    segera lepas semua lock lain yang sudah sempat berhasil di-acquire pada transaksi ini!
  // 4. Simpan data reservasi sementara ke activeReservations dan kembalikan detailnya
  throw new Error("TODO: Implementasi lockInventoryItems oleh Rafael");
}

async function confirmReservation({ reservationId, lockTokens }) {
  // TODO (Rafael):
  // 1. Cari reservationId di activeReservations
  // 2. Pastikan seluruh lock masih berlaku dan lockToken cocok (cegah expired / pembajakan)
  // 3. Potong stok permanen secara atomik (soldQuota += quantity) di inventoryDb
  // 4. Lepas seluruh lock melalui redlockService.releaseLock(key, lockToken)
  // 5. Tandai reservasi sebagai CONFIRMED dan kembalikan hasilnya
  throw new Error("TODO: Implementasi confirmReservation oleh Rafael");
}

async function releaseReservation({ reservationId, lockTokens }) {
  // TODO (Rafael):
  // 1. Cari reservationId di activeReservations
  // 2. Validasi lockTokens lalu panggil redlockService.releaseLock() untuk semua item
  // 3. Ubah status reservasi menjadi RELEASED (stok tetap utuh karena batal checkout)
  throw new Error("TODO: Implementasi releaseReservation oleh Rafael");
}

module.exports = {
  redlockService,
  listInventory,
  lockInventoryItems,
  confirmReservation,
  releaseReservation,
};
