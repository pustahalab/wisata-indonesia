"use strict";

/**
 * File: backend/app.js
 * Tanggung Jawab: George Blaciano Kunemara Putra
 * Deskripsi: Konfigurasi aplikasi Express untuk layanan Inventory Locking (Issue #30).
 */

const express = require("express");
const cors = require("cors");
const inventoryLockRoutes = require("./routes/inventoryLock.routes");

const app = express();

app.use(cors());
app.use(express.json());

// Health check endpoint (cek status server & mode Redlock)
app.get("/health", (_req, res) => {
  res.json({
    status: "ok",
    service: "inventory-lock-backend",
    issue: "#30",
  });
});

// Daftarkan rute inventory locking
app.use("/api/v1/inventory", inventoryLockRoutes);

module.exports = app;
