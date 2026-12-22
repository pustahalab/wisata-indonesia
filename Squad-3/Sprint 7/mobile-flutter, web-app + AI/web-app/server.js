const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const dataModule = require("./data.js");
const engineModule = require("./recommendation-engine.js");
const aiService = require("./ai-itinerary-service.js");

const PORT = Number(process.env.PORT || 3007);
const ROOT_DIR = __dirname;
const DATA_DIR = path.join(ROOT_DIR, "data");
const STORE_PATH = path.join(DATA_DIR, "store.json");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
};

function createInitialStore() {
  return {
    destinations: structuredClone(dataModule.INITIAL_DESTINATIONS),
    savedTrips: [],
    aiItineraries: [],
  };
}

function readStore() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(STORE_PATH)) {
    const initial = createInitialStore();
    fs.writeFileSync(STORE_PATH, JSON.stringify(initial, null, 2), "utf8");
    return initial;
  }
  try {
    const raw = fs.readFileSync(STORE_PATH, "utf8");
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.destinations)) {
      return createInitialStore();
    }
    if (!Array.isArray(parsed.savedTrips)) {
      parsed.savedTrips = [];
    }
    if (!Array.isArray(parsed.aiItineraries)) {
      parsed.aiItineraries = [];
    }
    return parsed;
  } catch {
    const fallback = createInitialStore();
    fs.writeFileSync(STORE_PATH, JSON.stringify(fallback, null, 2), "utf8");
    return fallback;
  }
}

function writeStore(store) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2), "utf8");
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  });
  res.end(body);
}

function parseJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 1024 * 1024) {
        reject(new Error("Payload melebihi batas 1 MB"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new Error("Format JSON tidak valid"));
      }
    });
    req.on("error", reject);
  });
}

function generateBookingCode() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const suffix = String(Math.floor(100 + Math.random() * 900));
  return `NG-AI-${y}${m}${d}-${suffix}`;
}

function handleApi(req, res, urlPath) {
  const method = req.method || "GET";

  if (method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    });
    return res.end();
  }

  if (method === "GET" && urlPath === "/api/catalog") {
    const store = readStore();
    return sendJson(res, 200, {
      destinations: store.destinations,
      savedTrips: store.savedTrips,
      aiItineraries: store.aiItineraries,
      profiles: dataModule.SPK_PROFILES,
    });
  }

  if (method === "POST" && urlPath === "/api/recommendations") {
    return parseJsonBody(req)
      .then((body) => {
        const store = readStore();
        const dest = store.destinations.find((d) => d.id === body.destinationId) || store.destinations[0];
        const result = engineModule.rankCustomTripCombinations({
          destination: dest,
          days: body.days || dest.defaultDays,
          pax: body.pax || 2,
          maxRadiusKm: body.maxRadiusKm || 10,
          maxBudget: body.maxBudget || 0,
          profileKey: body.profileKey || "seimbang",
          customWeights: body.customWeights || null,
        });
        return sendJson(res, 200, result);
      })
      .catch((err) => sendJson(res, 400, { error: err.message }));
  }

  if (method === "GET" && urlPath === "/api/ai-itineraries") {
    const store = readStore();
    return sendJson(res, 200, { aiItineraries: store.aiItineraries });
  }

  if (method === "POST" && urlPath === "/api/ai-itinerary") {
    return parseJsonBody(req)
      .then(async (body) => {
        const store = readStore();
        const dest = store.destinations.find((d) => d.id === body.destinationId) || store.destinations[0];
        const days = Math.max(1, Math.min(7, Number(body.days) || dest.defaultDays || 2));
        const pax = Math.max(1, Math.min(20, Number(body.pax) || 2));
        const travelStyle = String(body.travelStyle || "").trim();

        const ranking = engineModule.rankCustomTripCombinations({
          destination: dest,
          days,
          pax,
          maxRadiusKm: body.maxRadiusKm || 10,
          maxBudget: body.maxBudget || 0,
          profileKey: body.profileKey || "seimbang",
          customWeights: body.customWeights || null,
        });

        if (!ranking.evaluations || ranking.evaluations.length === 0) {
          return sendJson(res, 404, {
            error: "Tidak ada kombinasi paket tur yang memenuhi filter radius atau stok saat ini.",
          });
        }

        const topPackages = ranking.evaluations.slice(0, 3).map(aiService.summarizePackageForAi);

        let aiOutput;
        try {
          aiOutput = await aiService.generateAiItineraryWithGemini({
            dest,
            days,
            pax,
            profileLabel: ranking.profileLabel,
            travelStyle,
            topPackages,
          });
        } catch (aiErr) {
          console.warn("Gagal memanggil Gemini API, beralih ke fallback lokal:", aiErr.message);
          aiOutput = {
            source: "fallback-error",
            plan: aiService.buildFallbackItinerary({
              dest,
              days,
              pax,
              topPackages,
              travelStyle,
            }),
          };
        }

        const itineraryId = `ai-${Date.now()}`;
        const savedRecord = {
          itineraryId,
          destinationId: dest.id,
          destinationName: dest.name,
          days,
          pax,
          travelStyle,
          profileKey: body.profileKey || "seimbang",
          source: aiOutput.source,
          title: aiOutput.plan.title,
          topPackageLabel: `${topPackages[0].accommodationName} + ${topPackages[0].transportModel}`,
          matchScorePct: topPackages[0].matchScorePct,
          spearmanRho: ranking.spearmanRho,
          createdAt: new Date().toISOString(),
        };
        store.aiItineraries.unshift(savedRecord);
        store.aiItineraries = store.aiItineraries.slice(0, 20);
        writeStore(store);

        return sendJson(res, 200, {
          itineraryId,
          source: aiOutput.source,
          destination: { id: dest.id, name: dest.name, region: dest.region },
          profileLabel: ranking.profileLabel,
          spearmanRho: ranking.spearmanRho,
          itinerary: aiOutput.plan,
          recommendedPackages: topPackages,
        });
      })
      .catch((err) => sendJson(res, 400, { error: err.message }));
  }

  if (method === "POST" && urlPath === "/api/ai-one-click-booking") {
    return parseJsonBody(req)
      .then((body) => {
        const store = readStore();
        const dest = store.destinations.find((d) => d.id === body.destinationId);
        if (!dest) return sendJson(res, 404, { error: "Destinasi tidak ditemukan" });
        const acc = dest.accommodations.find((a) => a.id === body.accommodationId);
        const trans = dest.transports.find((t) => t.id === body.transportId);
        if (!acc || !trans) {
          return sendJson(res, 404, { error: "Penginapan atau transportasi tidak ditemukan" });
        }

        const pricing = engineModule.calculateCustomTripPricing({
          destination: dest,
          accommodation: acc,
          transport: trans,
          days: body.days || dest.defaultDays,
          pax: body.pax || 2,
        });
        if (!pricing.stockSufficient) {
          return sendJson(res, 409, {
            error: "Stok kamar atau unit armada tersisa tidak mencukupi jumlah peserta.",
          });
        }

        const accDist = engineModule.haversineKm(dest.lat, dest.lng, acc.lat, acc.lng);
        const transDist = engineModule.haversineKm(dest.lat, dest.lng, trans.lat, trans.lng);
        const route = engineModule.estimateTravelMinutes(accDist, transDist, trans.vehicleType);
        const bookingCode = typeof body.bookingCode === "string" && body.bookingCode.trim()
          ? body.bookingCode.trim()
          : generateBookingCode();

        const plan = {
          id: body.id || crypto.randomUUID(),
          bookingCode,
          isFromAi: true,
          aiItineraryId: body.aiItineraryId || null,
          aiItineraryTitle: String(body.aiItineraryTitle || `Rencana Perjalanan AI ${dest.name}`),
          aiSource: String(body.aiSource || "fallback-local"),
          travelStyle: String(body.travelStyle || "").trim(),
          destinationId: dest.id,
          destinationName: dest.name,
          accommodationId: acc.id,
          accommodationName: acc.name,
          roomName: acc.roomName,
          transportId: trans.id,
          transportModel: trans.modelName,
          hubName: trans.hubName,
          accommodationDistanceKm: accDist,
          transportDistanceKm: transDist,
          totalDistanceKm: route.totalDistanceKm,
          estimatedTravelMinutes: route.estimatedTravelMinutes,
          timeSavedMinutes: route.timeSavedMinutes,
          pricing,
          profileKey: body.profileKey || "seimbang",
          sawScore: Number(body.sawScore || 0),
          topsisScore: Number(body.topsisScore || 0),
          matchScorePct: Number(body.matchScorePct || 0),
          status: "confirmed",
          createdAt: body.createdAt || new Date().toISOString(),
        };

        store.savedTrips.unshift(plan);
        writeStore(store);
        return sendJson(res, 201, { trip: plan, savedTrips: store.savedTrips });
      })
      .catch((err) => sendJson(res, 400, { error: err.message }));
  }

  if (method === "GET" && urlPath === "/api/custom-trips") {
    const store = readStore();
    return sendJson(res, 200, { savedTrips: store.savedTrips });
  }

  if (method === "POST" && urlPath === "/api/custom-trips") {
    return parseJsonBody(req)
      .then((body) => {
        const store = readStore();
        const dest = store.destinations.find((d) => d.id === body.destinationId);
        if (!dest) return sendJson(res, 404, { error: "Destinasi tidak ditemukan" });
        const acc = dest.accommodations.find((a) => a.id === body.accommodationId);
        const trans = dest.transports.find((t) => t.id === body.transportId);
        if (!acc || !trans) {
          return sendJson(res, 404, { error: "Penginapan atau transportasi tidak ditemukan" });
        }

        const pricing = engineModule.calculateCustomTripPricing({
          destination: dest,
          accommodation: acc,
          transport: trans,
          days: body.days || dest.defaultDays,
          pax: body.pax || 2,
        });
        if (!pricing.stockSufficient) {
          return sendJson(res, 409, {
            error: "Stok kamar atau unit armada tersisa tidak mencukupi jumlah peserta.",
          });
        }

        const accDist = engineModule.haversineKm(dest.lat, dest.lng, acc.lat, acc.lng);
        const transDist = engineModule.haversineKm(dest.lat, dest.lng, trans.lat, trans.lng);
        const route = engineModule.estimateTravelMinutes(accDist, transDist, trans.vehicleType);

        const plan = {
          id: body.id || crypto.randomUUID(),
          isFromAi: false,
          destinationId: dest.id,
          destinationName: dest.name,
          accommodationId: acc.id,
          accommodationName: acc.name,
          roomName: acc.roomName,
          transportId: trans.id,
          transportModel: trans.modelName,
          hubName: trans.hubName,
          accommodationDistanceKm: accDist,
          transportDistanceKm: transDist,
          totalDistanceKm: route.totalDistanceKm,
          estimatedTravelMinutes: route.estimatedTravelMinutes,
          timeSavedMinutes: route.timeSavedMinutes,
          pricing,
          profileKey: body.profileKey || "seimbang",
          sawScore: Number(body.sawScore || 0),
          topsisScore: Number(body.topsisScore || 0),
          createdAt: body.createdAt || new Date().toISOString(),
        };

        store.savedTrips.unshift(plan);
        writeStore(store);
        return sendJson(res, 201, { trip: plan, savedTrips: store.savedTrips });
      })
      .catch((err) => sendJson(res, 400, { error: err.message }));
  }

  if (method === "DELETE" && urlPath.startsWith("/api/custom-trips/")) {
    const id = decodeURIComponent(urlPath.replace("/api/custom-trips/", ""));
    const store = readStore();
    const idx = store.savedTrips.findIndex((t) => t.id === id);
    if (idx === -1) return sendJson(res, 404, { error: "Paket tersimpan tidak ditemukan" });
    const [removed] = store.savedTrips.splice(idx, 1);
    writeStore(store);
    return sendJson(res, 200, { removed, savedTrips: store.savedTrips });
  }

  if (method === "PUT" && urlPath.startsWith("/api/inventory/accommodations/")) {
    const id = decodeURIComponent(urlPath.replace("/api/inventory/accommodations/", ""));
    return parseJsonBody(req)
      .then((body) => {
        const store = readStore();
        let found = null;
        for (const d of store.destinations) {
          const item = d.accommodations.find((a) => a.id === id);
          if (item) {
            found = item;
            break;
          }
        }
        if (!found) return sendJson(res, 404, { error: "Penginapan tidak ditemukan" });
        if (body.pricePerNight !== undefined) {
          found.pricePerNight = Math.max(50000, Number(body.pricePerNight) || found.pricePerNight);
        }
        if (body.availableStock !== undefined) {
          found.availableStock = Math.max(0, Math.min(50, Number(body.availableStock)));
        }
        if (typeof body.isActive === "boolean") found.isActive = body.isActive;
        writeStore(store);
        return sendJson(res, 200, { accommodation: found, destinations: store.destinations });
      })
      .catch((err) => sendJson(res, 400, { error: err.message }));
  }

  if (method === "PUT" && urlPath.startsWith("/api/inventory/transports/")) {
    const id = decodeURIComponent(urlPath.replace("/api/inventory/transports/", ""));
    return parseJsonBody(req)
      .then((body) => {
        const store = readStore();
        let found = null;
        for (const d of store.destinations) {
          const item = d.transports.find((t) => t.id === id);
          if (item) {
            found = item;
            break;
          }
        }
        if (!found) return sendJson(res, 404, { error: "Armada transportasi tidak ditemukan" });
        if (body.pricePerDay !== undefined) {
          found.pricePerDay = Math.max(50000, Number(body.pricePerDay) || found.pricePerDay);
        }
        if (body.availableUnits !== undefined) {
          found.availableUnits = Math.max(0, Math.min(50, Number(body.availableUnits)));
        }
        if (typeof body.isActive === "boolean") found.isActive = body.isActive;
        writeStore(store);
        return sendJson(res, 200, { transport: found, destinations: store.destinations });
      })
      .catch((err) => sendJson(res, 400, { error: err.message }));
  }

  if (method === "POST" && urlPath.startsWith("/api/inventory/accommodation/")) {
    const destId = decodeURIComponent(urlPath.replace("/api/inventory/accommodation/", ""));
    return parseJsonBody(req)
      .then((body) => {
        const store = readStore();
        const dest = store.destinations.find((d) => d.id === destId);
        if (!dest) return sendJson(res, 404, { error: "Destinasi tidak ditemukan" });

        const offsetKm = Math.max(0.2, Math.min(10, Number(body.distanceOffsetKm) || 1.2));
        const newAcc = {
          id: `${destId}-acc-${Date.now()}`,
          name: String(body.name || "Homestay Mitra Baru").trim(),
          roomName: String(body.roomName || "Kamar Standar").trim(),
          tier: dataModule.TIER_LABELS[body.tier] ? body.tier : "standard_homestay",
          address: dest.region,
          lat: dest.lat + offsetKm * 0.007,
          lng: dest.lng + offsetKm * 0.0055,
          capacityPax: Math.max(1, Number(body.capacityPax) || 2),
          pricePerNight: Math.max(50000, Number(body.pricePerNight) || 450000),
          comfortScore: Math.max(5, Math.min(10, Number(body.comfortScore) || 8.0)),
          ratingAvg: Math.max(3.5, Math.min(5, Number(body.ratingAvg) || 4.6)),
          availableStock: Math.max(1, Number(body.availableStock) || 4),
          facilities: ["WiFi", "Sarapan", "Dekat Destinasi"],
          photo500: "assets/img/photo-f99550429-500.jpg",
          photo960: "assets/img/photo-f99550429-960.jpg",
          isActive: true,
        };
        dest.accommodations.push(newAcc);
        writeStore(store);
        return sendJson(res, 201, { accommodation: newAcc, destinations: store.destinations });
      })
      .catch((err) => sendJson(res, 400, { error: err.message }));
  }

  if (method === "POST" && urlPath.startsWith("/api/inventory/transport/")) {
    const destId = decodeURIComponent(urlPath.replace("/api/inventory/transport/", ""));
    return parseJsonBody(req)
      .then((body) => {
        const store = readStore();
        const dest = store.destinations.find((d) => d.id === destId);
        if (!dest) return sendJson(res, 404, { error: "Destinasi tidak ditemukan" });

        const offsetKm = Math.max(0.2, Math.min(10, Number(body.distanceOffsetKm) || 1.0));
        const vType = dataModule.VEHICLE_LABELS[body.vehicleType] ? body.vehicleType : "car";
        const rScheme = dataModule.SCHEME_LABELS[body.rentalScheme]
          ? body.rentalScheme
          : vType === "motorbike"
          ? "self_drive"
          : "with_driver";

        const newTrans = {
          id: `${destId}-trans-${Date.now()}`,
          vehicleType: vType,
          modelName: String(body.modelName || "Armada Mitra Baru").trim(),
          rentalScheme: rScheme,
          hubName: String(body.hubName || "Titik Jemput Lokal").trim(),
          lat: dest.lat - offsetKm * 0.0065,
          lng: dest.lng + offsetKm * 0.005,
          capacityPassengers: Math.max(1, Number(body.capacityPassengers) || 4),
          pricePerDay: Math.max(50000, Number(body.pricePerDay) || 420000),
          comfortScore: Math.max(5, Math.min(10, Number(body.comfortScore) || 8.0)),
          ratingAvg: Math.max(3.5, Math.min(5, Number(body.ratingAvg) || 4.65)),
          availableUnits: Math.max(1, Number(body.availableUnits) || 3),
          features: ["Jemput Langsung", "Kondisi Prima"],
          isActive: true,
        };
        dest.transports.push(newTrans);
        writeStore(store);
        return sendJson(res, 201, { transport: newTrans, destinations: store.destinations });
      })
      .catch((err) => sendJson(res, 400, { error: err.message }));
  }

  if (method === "POST" && urlPath === "/api/inventory/reset") {
    const store = readStore();
    store.destinations = structuredClone(dataModule.INITIAL_DESTINATIONS);
    writeStore(store);
    return sendJson(res, 200, { destinations: store.destinations });
  }

  return sendJson(res, 404, { error: "Endpoint API tidak ditemukan" });
}

function serveStatic(res, urlPath) {
  let cleanPath = decodeURIComponent(urlPath.split("?")[0]);
  if (cleanPath === "/") cleanPath = "/index.html";

  const safePath = path.normalize(cleanPath).replace(/^(\.\.[/\\])+/, "");
  const fullPath = path.join(ROOT_DIR, safePath);

  if (!fullPath.startsWith(ROOT_DIR)) {
    res.writeHead(403);
    res.end("Akses ditolak");
    return;
  }

  fs.stat(fullPath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Berkas tidak ditemukan");
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    const mime = MIME_TYPES[ext] || "application/octet-stream";
    res.writeHead(200, { "Content-Type": mime });
    fs.createReadStream(fullPath).pipe(res);
  });
}

const server = http.createServer((req, res) => {
  const urlPath = (req.url || "/").split("?")[0];
  if (urlPath.startsWith("/api/")) {
    return handleApi(req, res, urlPath);
  }
  return serveStatic(res, urlPath);
});

if (require.main === module) {
  server.listen(PORT, "127.0.0.1", () => {
    console.log(`NusantaraGo Sprint 7 server aktif di http://127.0.0.1:${PORT}/`);
  });
}

module.exports = { server, handleApi, readStore, createInitialStore };
