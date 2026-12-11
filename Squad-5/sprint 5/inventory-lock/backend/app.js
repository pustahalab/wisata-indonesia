"use strict";

/**
  File: backend/app.js
  Tanggung Jawab: George Blaciano Kunemara Putra
  Deskripsi: Konfigurasi aplikasi Express untuk layanan Inventory Locking (Issue #30).
 */

const express = require("express");
const cors = require("cors");
const defaultInventoryService = require("./services/inventory.service");
const { DEFAULT_LOCK_TTL_MS } = require("./services/redlock.service");
const { createInventoryLockRouter } = require("./routes/inventoryLock.routes");

function createApp(inventoryService = defaultInventoryService) {
  const app = express();

  app.use(cors());
  app.use(express.json());

  // Health check endpoint (cek status server & mode Redlock)
  app.get("/health", (_req, res) => {
    const redlock = inventoryService && inventoryService.redlockService;
    const isRedisReady =
      redlock && typeof redlock.isRedisReady === "function"
        ? redlock.isRedisReady()
        : false;

    res.json({
      status: "ok",
      service: "inventory-lock-backend",
      issue: "#30",
      redlockMode: isRedisReady ? "redis" : "memory",
      lockTtlMs: DEFAULT_LOCK_TTL_MS,
    });
  });

  // Daftarkan rute inventory locking
  app.use("/api/v1/inventory", createInventoryLockRouter(inventoryService));

  // Tangani JSON body yang rusak agar tetap mengembalikan respons JSON terstruktur
  app.use((err, _req, res, next) => {
    if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
      return res.status(400).json({
        success: false,
        code: "INVALID_JSON",
        message: "Format JSON pada body request tidak valid",
      });
    }
    return next(err);
  });

  // 404 handler untuk rute yang tidak tersedia
  app.use((_req, res) => {
    res.status(404).json({
      success: false,
      code: "ENDPOINT_NOT_FOUND",
      message: "Endpoint tidak ditemukan",
    });
  });

  // Global error fallback
  app.use((err, _req, res, _next) => {
    res.status(500).json({
      success: false,
      code: "INTERNAL_SERVER_ERROR",
      message:
        err && err.message ? err.message : "Terjadi kesalahan internal server",
    });
  });

  return app;
}

const defaultApp = createApp();
defaultApp.createApp = createApp;

module.exports = defaultApp;
