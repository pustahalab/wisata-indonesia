"use strict";

/**
 * File: backend/data/inventory.mock.js
 * Tanggung Jawab: Rafael Elano Prasetya
 * Deskripsi: Data simulasi stok item wisata untuk pengujian lock 15 menit & race condition.
 */

const inventoryMock = [
  {
    itemType: "accommodation",
    itemId: "HOMESTAY-CANDI-01",
    itemName: "Homestay Griya Borobudur (Kamar Terakhir)",
    date: "2026-12-20",
    totalQuota: 5,
    soldQuota: 4, // Sisa 1 kamar! Ideal untuk uji race condition 2+ user bersamaan
  },
  // TODO (Rafael):
  // Tambahkan minimal 2-3 item simulasi lagi (misal: "ticket" dan "transport")
  // agar bisa menguji skenario Custom Trip Bundling multi-item (tiket + penginapan + transport)
];

module.exports = inventoryMock;
