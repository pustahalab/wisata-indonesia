"use strict";

/**
  File: backend/routes/inventoryLock.routes.js
  Tanggung Jawab: George Blaciano Kunemara Putra
  Deskripsi: Daftar endpoint API untuk Inventory Locking 15 menit.
 */

const express = require("express");
const {
  createInventoryLockController,
} = require("../controllers/inventoryLock.controller");

function createInventoryLockRouter(inventoryService) {
  const router = express.Router();
  const controller = createInventoryLockController(inventoryService);

  router.get("/", controller.getInventory);
  router.get("/locks", controller.getActiveLocks);
  router.post("/lock", controller.acquireInventoryLock);
  router.post("/confirm", controller.confirmInventory);
  router.post("/release", controller.releaseInventory);

  return router;
}

const defaultRouter = createInventoryLockRouter();
defaultRouter.createInventoryLockRouter = createInventoryLockRouter;

module.exports = defaultRouter;
