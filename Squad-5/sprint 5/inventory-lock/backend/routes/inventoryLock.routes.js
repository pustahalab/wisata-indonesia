"use strict";

/**
 * File: backend/routes/inventoryLock.routes.js
 * Tanggung Jawab: George Blaciano Kunemara Putra
 * Deskripsi: Daftar endpoint API untuk Inventory Locking 15 menit.
 */

const express = require("express");
const {
  getInventory,
  acquireInventoryLock,
  confirmInventory,
  releaseInventory,
} = require("../controllers/inventoryLock.controller");

const router = express.Router();

// TODO (George): Lengkapi / sesuaikan endpoint jika ada tambahan parameter monitoring
router.get("/", getInventory);
router.post("/lock", acquireInventoryLock);
router.post("/confirm", confirmInventory);
router.post("/release", releaseInventory);

module.exports = router;
