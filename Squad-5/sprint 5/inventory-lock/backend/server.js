"use strict";

/**
 * File: backend/server.js
 * Tanggung Jawab: George Blaciano Kunemara Putra
 * Deskripsi: Entry point server Express (PORT 3003).
 */

require("dotenv").config();
const app = require("./app");

const PORT = process.env.PORT || 3003;

app.listen(PORT, () => {
  console.log(`[Sprint 5 - Issue #30] Inventory Lock Server berjalan di http://localhost:${PORT}`);
});
