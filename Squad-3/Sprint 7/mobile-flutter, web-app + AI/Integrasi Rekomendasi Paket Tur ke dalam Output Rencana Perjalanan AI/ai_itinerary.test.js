// Tes alur Issue #33: rencana AI -> rekomendasi paket -> pesan 1 klik
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

// Jalankan dari salinan sementara agar data/store.json asli tidak berubah
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ng-s7-"));
for (const f of ["server.js", "data.js", "recommendation-engine.js", "ai-itinerary-service.js"]) {
  fs.copyFileSync(path.join(__dirname, "..", f), path.join(tmp, f));
}
delete process.env.GEMINI_API_KEY; // selalu pakai mode fallback lokal
const { server } = require(path.join(tmp, "server.js"));
const { INITIAL_DESTINATIONS } = require(path.join(tmp, "data.js"));

let base;
test.before(() => new Promise((ok) => server.listen(0, "127.0.0.1", () => {
  base = `http://127.0.0.1:${server.address().port}`;
  ok();
})));
test.after(() => {
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function post(url, body) {
  const res = await fetch(base + url, { method: "POST", body: JSON.stringify(body) });
  return { status: res.status, data: await res.json() };
}
const request = { destinationId: INITIAL_DESTINATIONS[0].id, days: 2, pax: 2 };

test("rencana AI memuat paket tur terurut dan jadwal sesuai durasi", async () => {
  const { status, data } = await post("/api/ai-itinerary", request);
  assert.strictEqual(status, 200);
  assert.strictEqual(data.source, "fallback-local");
  assert.strictEqual(data.itinerary.days.length, 2);
  assert.ok(data.recommendedPackages.length >= 1 && data.recommendedPackages.length <= 3);
  data.recommendedPackages.forEach((p, i) => assert.strictEqual(p.rank, i + 1));
  const top = data.recommendedPackages[0];
  assert.ok(JSON.stringify(data.itinerary.days).includes(top.accommodationName));
});

test("pesan 1 klik menyimpan pesanan dengan kode booking", async () => {
  const ai = await post("/api/ai-itinerary", request);
  const { status, data } = await post("/api/ai-one-click-booking", {
    ...request,
    ...ai.data.recommendedPackages[0],
  });
  assert.strictEqual(status, 201);
  assert.match(data.trip.bookingCode, /^NG-AI-\d{8}-\d{3}$/);
  assert.strictEqual(data.trip.isFromAi, true);
});

test("pesan 1 klik menolak penginapan yang tidak ada", async () => {
  const { status } = await post("/api/ai-one-click-booking", {
    ...request,
    accommodationId: "tidak-ada",
    transportId: "tidak-ada",
  });
  assert.strictEqual(status, 404);
});
