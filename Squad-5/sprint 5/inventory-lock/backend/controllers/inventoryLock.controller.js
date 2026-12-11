"use strict";

/**
 * File: backend/controllers/inventoryLock.controller.js
 * Tanggung Jawab: George Blaciano Kunemara Putra
 * Deskripsi: Handler endpoint HTTP REST API untuk Inventory Locking 15 menit (Issue #30).
 */

const defaultInventoryService = require("../services/inventory.service");

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function validateLockPayload(body) {
  if (!body || typeof body !== "object") {
    return { valid: false, message: "Body JSON wajib disertakan" };
  }

  const { userId, items, ttlMs } = body;

  if (!isNonEmptyString(userId)) {
    return { valid: false, message: "userId wajib diisi berupa string non-kosong" };
  }

  if (!Array.isArray(items) || items.length === 0) {
    return { valid: false, message: "items wajib berupa array dengan minimal 1 item" };
  }

  const normalizedItems = [];
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (!item || typeof item !== "object") {
      return { valid: false, message: `items[${i}] harus berupa objek` };
    }
    if (!isNonEmptyString(item.itemType) || !isNonEmptyString(item.itemId) || !isNonEmptyString(item.date)) {
      return {
        valid: false,
        message: `items[${i}] wajib memiliki itemType, itemId, dan date yang valid`,
      };
    }

    const quantity = item.quantity === undefined ? 1 : Number(item.quantity);
    if (!Number.isInteger(quantity) || quantity < 1) {
      return {
        valid: false,
        message: `items[${i}].quantity harus berupa bilangan bulat positif (>= 1)`,
      };
    }

    normalizedItems.push({
      itemType: item.itemType.trim(),
      itemId: item.itemId.trim(),
      date: item.date.trim(),
      quantity,
    });
  }

  let normalizedTtlMs;
  if (ttlMs !== undefined) {
    normalizedTtlMs = Number(ttlMs);
    if (!Number.isFinite(normalizedTtlMs) || normalizedTtlMs <= 0) {
      return { valid: false, message: "ttlMs harus berupa angka positif dalam milidetik" };
    }
  }

  return {
    valid: true,
    value: {
      userId: userId.trim(),
      items: normalizedItems,
      ttlMs: normalizedTtlMs,
    },
  };
}

function validateReservationPayload(body) {
  if (!body || typeof body !== "object") {
    return { valid: false, message: "Body JSON wajib disertakan" };
  }

  const { reservationId, lockTokens } = body;

  if (!isNonEmptyString(reservationId)) {
    return { valid: false, message: "reservationId wajib diisi" };
  }

  const hasValidArray =
    Array.isArray(lockTokens) &&
    lockTokens.length > 0 &&
    lockTokens.every(
      (entry) =>
        isNonEmptyString(entry) ||
        (entry && typeof entry === "object" && isNonEmptyString(entry.lockToken))
    );

  const hasValidMap =
    lockTokens &&
    typeof lockTokens === "object" &&
    !Array.isArray(lockTokens) &&
    Object.keys(lockTokens).length > 0 &&
    Object.values(lockTokens).every((val) => isNonEmptyString(val));

  const hasValidString = isNonEmptyString(lockTokens);

  if (!hasValidArray && !hasValidMap && !hasValidString) {
    return {
      valid: false,
      message: "lockTokens wajib diisi dengan minimal satu token yang valid",
    };
  }

  return {
    valid: true,
    value: {
      reservationId: reservationId.trim(),
      lockTokens,
    },
  };
}

function enrichInventoryItem(item) {
  const totalQuota = Number(item.totalQuota || 0);
  const soldQuota = Number(item.soldQuota || 0);
  const remainingQuota =
    typeof item.remainingQuota === "number"
      ? item.remainingQuota
      : Math.max(0, totalQuota - soldQuota);

  return {
    ...item,
    remainingQuota,
  };
}

function sendServiceError(res, err) {
  const message = err && err.message ? err.message : "Terjadi kesalahan internal server";

  if (err instanceof TypeError || err instanceof ReferenceError || err instanceof RangeError) {
    return res.status(500).json({
      success: false,
      code: "INTERNAL_SERVER_ERROR",
      message,
    });
  }

  if (message.startsWith("TODO:")) {
    return res.status(501).json({
      success: false,
      code: "SERVICE_NOT_IMPLEMENTED",
      message,
    });
  }

  const retryAfterSeconds =
    typeof err.retryAfterSeconds === "number"
      ? err.retryAfterSeconds
      : typeof err.remainingTtlMs === "number"
        ? Math.max(1, Math.ceil(err.remainingTtlMs / 1000))
        : undefined;

  if (typeof err.statusCode === "number") {
    return res.status(err.statusCode).json({
      success: false,
      code: err.code || "REQUEST_FAILED",
      message,
      ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
    });
  }

  const code = String(err.code || "").toUpperCase();

  // Periksa kesalahan token/otorisasi lebih dulu agar frasa "lockToken salah" mengembalikan 403, bukan 409
  if (
    code === "TOKEN_MISMATCH" ||
    code === "FORBIDDEN" ||
    code === "UNAUTHORIZED" ||
    /token|pemilik|akses ditolak|forbidden|unauthorized|tidak cocok/i.test(message)
  ) {
    return res.status(403).json({
      success: false,
      code: code || "TOKEN_MISMATCH",
      message,
    });
  }

  if (code === "NOT_FOUND" || /tidak ditemukan|not found/i.test(message)) {
    return res.status(404).json({
      success: false,
      code: code || "NOT_FOUND",
      message,
    });
  }

  if (
    code === "INVENTORY_LOCKED" ||
    code === "OUT_OF_STOCK" ||
    code === "LOCK_EXPIRED" ||
    code === "ALREADY_CONFIRMED" ||
    code === "ALREADY_RELEASED" ||
    code === "CONFLICT" ||
    /kunci|lock|habis|kuota|stok|bentrok|conflict|expired|kedaluwarsa|sudah dikonfirmasi|sudah dilepas/i.test(
      message
    )
  ) {
    return res.status(409).json({
      success: false,
      code: code || "INVENTORY_LOCKED",
      message,
      ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
    });
  }

  if (code === "VALIDATION_ERROR" || /wajib|tidak valid|invalid/i.test(message)) {
    return res.status(400).json({
      success: false,
      code: code || "VALIDATION_ERROR",
      message,
    });
  }

  return res.status(500).json({
    success: false,
    code: "INTERNAL_SERVER_ERROR",
    message,
  });
}

function createInventoryLockController(inventoryService = defaultInventoryService) {
  async function getInventory(req, res) {
    try {
      const raw = await Promise.resolve(inventoryService.listInventory());
      const rawItems = Array.isArray(raw) ? raw : raw?.items || [];
      const rawLocks = Array.isArray(raw?.activeLocks) ? raw.activeLocks : [];

      const { itemType, date } = req.query || {};

      let items = rawItems.map(enrichInventoryItem);
      let activeLocks = rawLocks;

      if (isNonEmptyString(itemType)) {
        const filterType = itemType.trim().toLowerCase();
        items = items.filter((item) => String(item.itemType || "").toLowerCase() === filterType);
        activeLocks = activeLocks.filter((lock) =>
          String(lock.key || "").toLowerCase().includes(`:${filterType}:`)
        );
      }

      if (isNonEmptyString(date)) {
        const filterDate = date.trim();
        items = items.filter((item) => String(item.date || "") === filterDate);
        activeLocks = activeLocks.filter((lock) =>
          String(lock.key || "").endsWith(`:${filterDate}`)
        );
      }

      return res.status(200).json({
        success: true,
        data: {
          items,
          activeLocks,
          totalItems: items.length,
        },
      });
    } catch (err) {
      return sendServiceError(res, err);
    }
  }

  async function getActiveLocks(_req, res) {
    try {
      let activeLocks = [];
      if (
        inventoryService.redlockService &&
        typeof inventoryService.redlockService.getActiveMemoryLocks === "function"
      ) {
        activeLocks = inventoryService.redlockService.getActiveMemoryLocks();
      } else {
        const raw = await Promise.resolve(inventoryService.listInventory());
        activeLocks = Array.isArray(raw?.activeLocks) ? raw.activeLocks : [];
      }

      return res.status(200).json({
        success: true,
        data: {
          activeLocks,
          totalActiveLocks: activeLocks.length,
        },
      });
    } catch (err) {
      return sendServiceError(res, err);
    }
  }

  async function acquireInventoryLock(req, res) {
    const validation = validateLockPayload(req.body);
    if (!validation.valid) {
      return res.status(400).json({
        success: false,
        code: "VALIDATION_ERROR",
        message: validation.message,
      });
    }

    try {
      const result = await inventoryService.lockInventoryItems(validation.value);
      return res.status(201).json({
        success: true,
        message: "Inventory berhasil dikunci selama 15 menit",
        data: result,
      });
    } catch (err) {
      return sendServiceError(res, err);
    }
  }

  async function confirmInventory(req, res) {
    const validation = validateReservationPayload(req.body);
    if (!validation.valid) {
      return res.status(400).json({
        success: false,
        code: "VALIDATION_ERROR",
        message: validation.message,
      });
    }

    try {
      const result = await inventoryService.confirmReservation(validation.value);
      return res.status(200).json({
        success: true,
        message: "Reservasi berhasil dikonfirmasi dan stok telah diperbarui",
        data: result,
      });
    } catch (err) {
      return sendServiceError(res, err);
    }
  }

  async function releaseInventory(req, res) {
    const validation = validateReservationPayload(req.body);
    if (!validation.valid) {
      return res.status(400).json({
        success: false,
        code: "VALIDATION_ERROR",
        message: validation.message,
      });
    }

    try {
      const result = await inventoryService.releaseReservation(validation.value);
      return res.status(200).json({
        success: true,
        message: "Lock inventory berhasil dilepas",
        data: result,
      });
    } catch (err) {
      return sendServiceError(res, err);
    }
  }

  return {
    getInventory,
    getActiveLocks,
    acquireInventoryLock,
    confirmInventory,
    releaseInventory,
  };
}

const defaultController = createInventoryLockController();

module.exports = {
  ...defaultController,
  createInventoryLockController,
};
