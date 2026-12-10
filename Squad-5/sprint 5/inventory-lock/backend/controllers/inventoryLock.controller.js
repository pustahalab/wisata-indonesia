"use strict";

/**
 * File: backend/controllers/inventoryLock.controller.js
 * Tanggung Jawab: George Blaciano Kunemara Putra
 * Deskripsi: Handler endpoint HTTP REST API untuk Inventory Locking 15 menit (Issue #30).
 */

const inventoryService = require("../services/inventory.service");

function getInventory(_req, res) {
  // TODO (George):
  // Panggil inventoryService.listInventory() dan kembalikan JSON status 200
  return res.json({ message: "TODO: Implementasi getInventory oleh George" });
}

async function acquireInventoryLock(req, res) {
  // TODO (George):
  // 1. Ambil userId, items, dan opsional ttlMs dari req.body
  // 2. Validasi input wajib (kembalikan 400 Bad Request jika tidak lengkap)
  // 3. Panggil await inventoryService.lockInventoryItems({ userId, items, ttlMs })
  // 4. Jika berhasil -> kembalikan 201 Created dengan reservationId, expiresAt, dan locks
  // 5. Jika bentrok/terkunci/stok habis -> kembalikan 409 Conflict dengan pesan jelas & retryAfterSeconds
  return res.status(501).json({ message: "TODO: Implementasi acquireInventoryLock oleh George" });
}

async function confirmInventory(req, res) {
  // TODO (George):
  // 1. Ambil reservationId dan lockTokens dari req.body
  // 2. Panggil await inventoryService.confirmReservation({ reservationId, lockTokens })
  // 3. Kembalikan 200 OK jika sukses, 403 jika token salah, atau 409 jika sudah expired
  return res.status(501).json({ message: "TODO: Implementasi confirmInventory oleh George" });
}

async function releaseInventory(req, res) {
  // TODO (George):
  // 1. Ambil reservationId dan lockTokens dari req.body
  // 2. Panggil await inventoryService.releaseReservation({ reservationId, lockTokens })
  // 3. Kembalikan 200 OK jika lock berhasil dilepas
  return res.status(501).json({ message: "TODO: Implementasi releaseInventory oleh George" });
}

module.exports = {
  getInventory,
  acquireInventoryLock,
  confirmInventory,
  releaseInventory,
};
