(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  root.NusantaraAiService = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const GEMINI_DEFAULT_MODEL = "gemini-2.5-flash";

  function formatRupiah(num) {
    return "Rp " + Math.round(Number(num) || 0).toLocaleString("id-ID");
  }

  function makeActivity(time, activity, location, packageNote) {
    return {
      time: String(time || "08:00"),
      activity: String(activity || ""),
      location: String(location || ""),
      packageNote: String(packageNote || ""),
    };
  }

  function computeMatchScorePct(sawScore, topsisScore, rank) {
    const saw = Math.max(0, Math.min(1, Number(sawScore) || 0));
    const topsis = Math.max(0, Math.min(1, Number(topsisScore) || 0));
    const blended = (saw * 0.72 + topsis * 0.28) * 100;
    const rankAnchor = rank === 1 ? 94 : rank === 2 ? 87 : 80;
    const adjusted = blended * 0.45 + rankAnchor * 0.55;
    const cap = rank === 1 ? 99 : rank === 2 ? 91 : 84;
    const floor = rank === 1 ? 88 : rank === 2 ? 79 : 70;
    return Number(Math.max(floor, Math.min(cap, adjusted)).toFixed(1));
  }

  function summarizePackageForAi(evaluation) {
    const {
      rank,
      comboId,
      recommendationLabel,
      accommodation: acc,
      transport: tr,
      pricing: pr,
      totalDistanceKm,
      estimatedTravelMinutes,
      timeSavedMinutes,
      sawScore,
      topsisScore,
    } = evaluation;

    return {
      rank,
      comboId,
      label: recommendationLabel,
      matchScorePct: computeMatchScorePct(sawScore, topsisScore, rank),
      accommodationId: acc.id,
      accommodationName: acc.name,
      roomName: acc.roomName,
      facilities: Array.isArray(acc.facilities) ? acc.facilities : [],
      transportId: tr.id,
      transportModel: tr.modelName,
      hubName: tr.hubName,
      totalDistanceKm,
      estimatedTravelMinutes,
      timeSavedMinutes,
      finalTotal: pr.finalTotal,
      costSaved: pr.costSaved,
      roomsNeeded: pr.roomsNeeded,
      vehiclesNeeded: pr.vehiclesNeeded,
      sawScore,
      topsisScore,
    };
  }

  function pickStyleFlavor(travelStyle) {
    const s = String(travelStyle || "").toLowerCase();
    if (s.includes("sunrise") || s.includes("foto")) {
      return {
        label: "Foto Sunrise & Pemandangan",
        morningTime: "04:00",
        morningPrefix: "Sesi golden hour dan foto sunrise di",
        afternoonNote: "Singgah di titik pandang terbaik untuk dokumentasi panorama.",
      };
    }
    if (s.includes("kuliner") || s.includes("makan")) {
      return {
        label: "Wisata Kuliner Lokal",
        morningTime: "07:30",
        morningPrefix: "Kunjungan pagi sekaligus sarapan khas sekitar",
        afternoonNote: "Lanjut mencicipi kuliner lokal rekomendasi warga sekitar.",
      };
    }
    if (s.includes("hemat") || s.includes("backpacker")) {
      return {
        label: "Hemat & Efisien",
        morningTime: "07:00",
        morningPrefix: "Rute ringkas hemat waktu menuju",
        afternoonNote: "Maksimalkan destinasi gratis dan warung lokal ramah anggaran.",
      };
    }
    if (s.includes("santai") || s.includes("keluarga")) {
      return {
        label: "Santai Keluarga",
        morningTime: "08:30",
        morningPrefix: "Perjalanan santai bersama keluarga menuju",
        afternoonNote: "Jeda istirahat cukup panjang agar tetap nyaman untuk semua peserta.",
      };
    }
    return {
      label: travelStyle ? String(travelStyle).trim() : "Seimbang Alam & Budaya",
      morningTime: "06:30",
      morningPrefix: "Perjalanan pagi menuju",
      afternoonNote: "Eksplorasi santai kawasan sekitar dan cicipi hidangan lokal.",
    };
  }

  function buildFallbackItinerary({ dest, days, pax, topPackages, travelStyle }) {
    const p = topPackages[0];
    const highlights = Array.isArray(dest.highlights) && dest.highlights.length > 0
      ? dest.highlights
      : [dest.name];
    const flavor = pickStyleFlavor(travelStyle);

    const itineraryDays = Array.from({ length: days }, (_, i) => {
      const day = i + 1;
      const spot = highlights[i % highlights.length];

      if (day === 1) {
        return {
          day,
          theme: `Kedatangan & Eksplorasi ${spot}`,
          activities: [
            makeActivity(
              "08:30",
              `Penjemputan peserta (${pax} orang) menggunakan ${p.transportModel}`,
              p.hubName,
              `Armada paket #1 (${p.transportModel}), estimasi tempuh ${p.estimatedTravelMinutes} menit.`
            ),
            makeActivity(
              "11:00",
              `Check-in dan istirahat singkat di ${p.accommodationName} (${p.roomName})`,
              p.accommodationName,
              `Kebutuhan ${p.roomsNeeded} kamar. Fasilitas: ${p.facilities.join(", ") || "Standar lengkap"}.`
            ),
            makeActivity(
              "14:30",
              `Eksplorasi utama: ${spot}`,
              dest.name,
              `${flavor.afternoonNote} Total jarak kombinasi ${p.totalDistanceKm} km.`
            ),
          ],
        };
      }

      if (day === days) {
        return {
          day,
          theme: "Penutup & Kepulangan",
          activities: [
            makeActivity(
              flavor.morningTime,
              `${flavor.morningPrefix} ${spot} dan sarapan di ${p.accommodationName}`,
              dest.name,
              `Hemat waktu tempuh sekitar ${p.timeSavedMinutes} menit dari rute terintegrasi.`
            ),
            makeActivity(
              "12:00",
              `Check-out penginapan dan pengantaran pulang bersama ${p.transportModel}`,
              p.hubName,
              `Total paket 1 klik ${formatRupiah(p.finalTotal)} (hemat ${formatRupiah(p.costSaved)}).`
            ),
          ],
        };
      }

      return {
        day,
        theme: `Eksplorasi Penuh ${spot}`,
        activities: [
          makeActivity(
            flavor.morningTime,
            `${flavor.morningPrefix} ${spot} bersama ${p.transportModel}`,
            dest.name,
            `Didukung ${p.vehiclesNeeded} unit armada dari ${p.hubName}.`
          ),
          makeActivity(
            "13:00",
            `Aktivitas santai (${flavor.label}) di sekitar ${dest.region}`,
            dest.region,
            `Kembali beristirahat di ${p.accommodationName} (${p.roomName}).`
          ),
        ],
      };
    });

    return {
      title: `Rencana Perjalanan ${days}H${Math.max(days - 1, 1)}M di ${dest.name}`,
      summary: `Itinerary gaya ${flavor.label} untuk ${pax} orang di ${dest.name} (${dest.region}), langsung terhubung ke paket rekomendasi #1: ${p.accommodationName} + ${p.transportModel}.`,
      recommendedPackageReason: `Peringkat #1 dengan kecocokan ${p.matchScorePct}% (SAW ${p.sawScore}, TOPSIS ${p.topsisScore}), total biaya ${formatRupiah(p.finalTotal)}, hemat ${formatRupiah(p.costSaved)}, dan jarak gabungan ${p.totalDistanceKm} km.`,
      days: itineraryDays,
      tips: [
        `Gunakan tombol Pesan 1 Klik pada paket ${p.accommodationName} + ${p.transportModel} untuk langsung mengunci diskon paket 5%.`,
        `Titik temu di ${p.hubName} memangkas waktu perjalanan sekitar ${p.timeSavedMinutes} menit.`,
      ],
    };
  }

  function buildItineraryPrompt({ dest, days, pax, profileLabel, travelStyle, topPackages }) {
    return [
      "Kamu adalah asisten perencana perjalanan NusantaraGo di Indonesia.",
      `Susun rencana perjalanan selama ${days} hari untuk ${pax} orang ke destinasi berikut:`,
      `- Destinasi: ${dest.name} (${dest.region})`,
      `- Kategori: ${dest.category}`,
      `- Highlight wisata: ${(dest.highlights || []).join(", ")}`,
      `- Prioritas SPK pengguna: ${profileLabel}`,
      `- Gaya perjalanan: ${travelStyle || "Seimbang antara alam, budaya, dan istirahat"}`,
      "",
      "ATURAN WAJIB INTEGRASI PAKET TUR:",
      "1. Gunakan data paket tur resmi dari engine SPK (SAW/TOPSIS) di bawah ini. Dilarang mengarang nama penginapan, armada, atau harga di luar data tersebut.",
      "2. Jadikan paket peringkat #1 sebagai tulang punggung itinerary (sebutkan nama penginapan, kamar, kendaraan, dan titik jemput di aktivitas harian).",
      "3. Jelaskan secara singkat keunggulan paket #1 berdasarkan skor SAW, TOPSIS, jarak, dan penghematan harga.",
      "4. Jangan gunakan karakter em dash.",
      "",
      "DATA PAKET TUR HASIL ENGINE SPK:",
      JSON.stringify(topPackages, null, 2),
      "",
      "Kembalikan HANYA JSON valid dengan skema berikut:",
      "{",
      '  "title": "string",',
      '  "summary": "string",',
      '  "recommendedPackageReason": "string",',
      '  "days": [',
      "    {",
      '      "day": 1,',
      '      "theme": "string",',
      '      "activities": [',
      '        { "time": "08:00", "activity": "string", "location": "string", "packageNote": "string" }',
      "      ]",
      "    }",
      "  ],",
      '  "tips": ["string"]',
      "}",
    ].join("\n");
  }

  function sanitizeText(val) {
    return String(val || "").replace(/—/g, "-").trim();
  }

  function validateAndNormalizeAiPlan(rawPlan, fallbackPlan) {
    if (!rawPlan || typeof rawPlan !== "object" || !Array.isArray(rawPlan.days) || rawPlan.days.length === 0) {
      return fallbackPlan;
    }

    const days = rawPlan.days.map((d, idx) => ({
      day: Number(d && d.day) || idx + 1,
      theme: sanitizeText(d && d.theme) || `Hari ${idx + 1}`,
      activities: Array.isArray(d && d.activities) && d.activities.length > 0
        ? d.activities.map((a) => ({
            time: sanitizeText(a && a.time) || "08:00",
            activity: sanitizeText(a && a.activity) || "Aktivitas wisata",
            location: sanitizeText(a && a.location) || "-",
            packageNote: sanitizeText(a && a.packageNote),
          }))
        : fallbackPlan.days[idx % fallbackPlan.days.length].activities,
    }));

    return {
      title: sanitizeText(rawPlan.title) || fallbackPlan.title,
      summary: sanitizeText(rawPlan.summary) || fallbackPlan.summary,
      recommendedPackageReason: sanitizeText(rawPlan.recommendedPackageReason) || fallbackPlan.recommendedPackageReason,
      days,
      tips: Array.isArray(rawPlan.tips) && rawPlan.tips.length > 0
        ? rawPlan.tips.map(sanitizeText).filter(Boolean)
        : fallbackPlan.tips,
    };
  }

  async function generateAiItineraryWithGemini(params) {
    const apiKey = params.apiKey !== undefined
      ? params.apiKey
      : (typeof process !== "undefined" && process.env ? process.env.GEMINI_API_KEY || "" : "");
    const model = params.model
      || (typeof process !== "undefined" && process.env && process.env.GEMINI_MODEL
        ? process.env.GEMINI_MODEL
        : GEMINI_DEFAULT_MODEL);

    const fallbackPlan = buildFallbackItinerary(params);
    if (!apiKey) {
      return { source: "fallback-local", plan: fallbackPlan };
    }

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: buildItineraryPrompt(params) }] }],
        generationConfig: { temperature: 0.45, responseMimeType: "application/json" },
      }),
    });

    if (!response.ok) {
      throw new Error(`Gemini API HTTP ${response.status}`);
    }

    const data = await response.json();
    const rawText = data && data.candidates && data.candidates[0] && data.candidates[0].content
      && data.candidates[0].content.parts && data.candidates[0].content.parts[0]
      ? data.candidates[0].content.parts[0].text
      : "";
    const parsed = JSON.parse(rawText);
    return {
      source: `gemini:${model}`,
      plan: validateAndNormalizeAiPlan(parsed, fallbackPlan),
    };
  }

  return {
    GEMINI_DEFAULT_MODEL,
    formatRupiah,
    computeMatchScorePct,
    summarizePackageForAi,
    buildFallbackItinerary,
    buildItineraryPrompt,
    validateAndNormalizeAiPlan,
    generateAiItineraryWithGemini,
  };
});
