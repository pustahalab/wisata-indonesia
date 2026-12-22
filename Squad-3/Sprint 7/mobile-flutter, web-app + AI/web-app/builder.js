(function () {
  "use strict";

  const {
    TIER_LABELS,
    VEHICLE_LABELS,
    SCHEME_LABELS,
    SPK_PROFILES,
  } = window.NusantaraCustomData;
  const S = window.NusantaraShared;
  const E = window.NusantaraCustomEngine;

  const state = {
    destinations: [],
    savedTrips: [],
    destId: "kawah-ijen",
    accId: "",
    transId: "",
    days: 2,
    pax: 2,
    maxRadiusKm: 8,
    profileKey: "seimbang",
    customWeights: { ...SPK_PROFILES.seimbang.weights },
    lastResult: null,
    lastAiOutput: null,
    aiLoading: false,
  };

  const els = {
    savedCountBadge: document.getElementById("savedCountBadge"),
    openSavedBtn: document.getElementById("openSavedBtn"),
    builderDestSelect: document.getElementById("builderDestSelect"),
    builderDaysSelect: document.getElementById("builderDaysSelect"),
    builderPaxMinus: document.getElementById("builderPaxMinus"),
    builderPaxPlus: document.getElementById("builderPaxPlus"),
    builderPaxVal: document.getElementById("builderPaxVal"),
    builderRadiusInput: document.getElementById("builderRadiusInput"),
    builderRadiusVal: document.getElementById("builderRadiusVal"),
    builderBannerImg: document.getElementById("builderBannerImg"),
    builderBannerTitle: document.getElementById("builderBannerTitle"),
    builderBannerMeta: document.getElementById("builderBannerMeta"),
    routeSavedBadge: document.getElementById("routeSavedBadge"),
    routeNodes: document.getElementById("routeNodes"),
    stayPickerGrid: document.getElementById("stayPickerGrid"),
    transportPickerGrid: document.getElementById("transportPickerGrid"),
    folioRecBadge: document.getElementById("folioRecBadge"),
    folioDestTitle: document.getElementById("folioDestTitle"),
    folioPairMeta: document.getElementById("folioPairMeta"),
    folioTicketSub: document.getElementById("folioTicketSub"),
    folioStayLabel: document.getElementById("folioStayLabel"),
    folioStaySub: document.getElementById("folioStaySub"),
    folioTransLabel: document.getElementById("folioTransLabel"),
    folioTransSub: document.getElementById("folioTransSub"),
    folioComboDisc: document.getElementById("folioComboDisc"),
    folioGroupRow: document.getElementById("folioGroupRow"),
    folioGroupLabel: document.getElementById("folioGroupLabel"),
    folioGroupDisc: document.getElementById("folioGroupDisc"),
    folioSavingsShort: document.getElementById("folioSavingsShort"),
    folioFinalTotal: document.getElementById("folioFinalTotal"),
    folioSavingsBox: document.getElementById("folioSavingsBox"),
    mobileTotalVal: document.getElementById("mobileTotalVal"),
    mobileSaveBtn: document.getElementById("mobileSaveBtn"),
    mobileSpkTriggerBtn: document.getElementById("mobileSpkTriggerBtn"),
    openSpkDrawerBtn: document.getElementById("openSpkDrawerBtn"),
    openTop2CompareBtn: document.getElementById("openTop2CompareBtn"),
    saveCurrentPlanBtn: document.getElementById("saveCurrentPlanBtn"),
    spkDialog: document.getElementById("spkDialog"),
    closeSpkBtn: document.getElementById("closeSpkBtn"),
    spkProfileBtns: document.getElementById("spkProfileBtns"),
    spkSpearmanVal: document.getElementById("spkSpearmanVal"),
    spkSlidersGrid: document.getElementById("spkSlidersGrid"),
    spkMatrixBody: document.getElementById("spkMatrixBody"),
    compareTopDialog: document.getElementById("compareTopDialog"),
    closeCompareTopBtn: document.getElementById("closeCompareTopBtn"),
    compareTopBody: document.getElementById("compareTopBody"),
    savedDialog: document.getElementById("savedDialog"),
    closeSavedBtn: document.getElementById("closeSavedBtn"),
    savedList: document.getElementById("savedList"),
    savedUndoBar: document.getElementById("savedUndoBar"),
    toastBox: document.getElementById("toastBox"),
    aiModeBadge: document.getElementById("aiModeBadge"),
    aiStyleChips: document.getElementById("aiStyleChips"),
    aiTravelStyleInput: document.getElementById("aiTravelStyleInput"),
    generateAiItineraryBtn: document.getElementById("generateAiItineraryBtn"),
    aiItineraryOutput: document.getElementById("aiItineraryOutput"),
  };

  let toastTimer = null;
  function showToast(msg) {
    els.toastBox.textContent = msg;
    els.toastBox.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toastBox.classList.add("hidden"), 2900);
  }

  function currentDest() {
    return (
      state.destinations.find((d) => d.id === state.destId) ||
      state.destinations[0]
    );
  }

  function updateSavedBadge() {
    const count = state.savedTrips.length;
    els.savedCountBadge.textContent = String(count);
    els.savedCountBadge.classList.toggle("empty", count === 0);
  }

  function setAiLoading(isLoading) {
    state.aiLoading = Boolean(isLoading);
    if (els.generateAiItineraryBtn) {
      els.generateAiItineraryBtn.disabled = state.aiLoading;
      els.generateAiItineraryBtn.textContent = state.aiLoading
        ? "Menyusun Jadwal AI..."
        : "Buat Rencana Perjalanan AI";
    }
    if (els.aiModeBadge && state.aiLoading) {
      els.aiModeBadge.textContent = "Memproses...";
      els.aiModeBadge.className = "mini-tag amber";
    }
  }

  function ensureValidSelections() {
    const dest = currentDest();
    const res = E.rankCustomTripCombinations({
      destination: dest,
      days: state.days,
      pax: state.pax,
      maxRadiusKm: state.maxRadiusKm,
      profileKey: state.profileKey,
      customWeights: state.customWeights,
    });
    state.lastResult = res;

    const topEval = res.evaluations[0];
    if (!dest.accommodations.some((a) => a.id === state.accId)) {
      state.accId = topEval ? topEval.accommodation.id : dest.accommodations[0]?.id || "";
    }
    if (!dest.transports.some((t) => t.id === state.transId)) {
      state.transId = topEval ? topEval.transport.id : dest.transports[0]?.id || "";
    }
  }

  function renderTopControls() {
    const dest = currentDest();
    els.builderDestSelect.innerHTML = state.destinations
      .map(
        (d) =>
          `<option value="${S.esc(d.id)}" ${d.id === state.destId ? "selected" : ""}>${S.esc(
            d.name
          )}</option>`
      )
      .join("");
    els.builderDaysSelect.value = String(state.days);
    els.builderPaxVal.textContent = `${state.pax} Orang`;
    els.builderRadiusVal.textContent = S.km(state.maxRadiusKm);
    els.builderRadiusInput.value = String(state.maxRadiusKm);

    els.builderBannerImg.src = dest.photo500;
    els.builderBannerImg.alt = dest.photoAlt;
    els.builderBannerTitle.textContent = dest.name;
    els.builderBannerMeta.textContent = `${dest.region} · Tiket ${S.rp(dest.ticketPrice)}/org · ${
      state.days
    }H ${Math.max(state.days - 1, 1)}M`;
    updateSavedBadge();
  }

  function renderPickersAndRoute() {
    const dest = currentDest();
    const acc = dest.accommodations.find((a) => a.id === state.accId) || dest.accommodations[0];
    const trans = dest.transports.find((t) => t.id === state.transId) || dest.transports[0];
    const accDist = E.haversineKm(dest.lat, dest.lng, acc.lat, acc.lng);
    const transDist = E.haversineKm(dest.lat, dest.lng, trans.lat, trans.lng);
    const route = E.estimateTravelMinutes(accDist, transDist, trans.vehicleType);

    els.routeSavedBadge.textContent = `Hemat ${route.timeSavedMinutes} menit perjalanan`;
    els.routeNodes.innerHTML = `
      <div class="route-node">
        <div class="route-node-kicker">Destinasi</div>
        <strong>${S.esc(dest.name)}</strong>
        <div class="field-hint">${S.esc(dest.region)}</div>
      </div>
      <div class="route-arrow">${accDist.toFixed(2)} km</div>
      <div class="route-node">
        <div class="route-node-kicker">Penginapan</div>
        <strong>${S.esc(acc.name)}</strong>
        <div class="field-hint">${S.esc(acc.roomName)}</div>
      </div>
      <div class="route-arrow">${transDist.toFixed(2)} km</div>
      <div class="route-node">
        <div class="route-node-kicker">Titik Jemput</div>
        <strong>${S.esc(trans.modelName)}</strong>
        <div class="field-hint">${S.esc(trans.hubName)} · ${route.estimatedTravelMinutes} mnt</div>
      </div>`;

    els.stayPickerGrid.innerHTML = dest.accommodations
      .map((a) => {
        const dist = E.haversineKm(dest.lat, dest.lng, a.lat, a.lng);
        const roomsNeeded = Math.ceil(state.pax / Math.max(1, a.capacityPax));
        const enough = a.isActive !== false && a.availableStock >= roomsNeeded;
        const selected = a.id === acc.id;
        return `
        <button type="button" class="option-card ${selected ? "is-selected" : ""}" data-pick-acc="${S.esc(
          a.id
        )}" ${!enough ? "disabled" : ""}>
          <div style="display:flex;gap:10px;align-items:center;">
            <img src="${S.esc(a.photo500)}" alt="${S.esc(a.name)}" style="width:60px;height:52px;border-radius:7px;object-fit:cover;flex-shrink:0;" />
            <div style="min-width:0;flex:1;">
              <div style="font-weight:700;color:var(--ink);">${S.esc(a.name)}</div>
              <div class="field-hint">${S.esc(a.roomName)} · ${S.esc(
          TIER_LABELS[a.tier] || ""
        )}</div>
            </div>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
            <span class="mini-tag teal mono-data">${dist.toFixed(2)} km · ${a.availableStock} stok</span>
            <strong class="mono-data" style="color:var(--pine);">${S.rp(a.pricePerNight)}/mlm</strong>
          </div>
        </button>`;
      })
      .join("");

    els.stayPickerGrid.querySelectorAll("[data-pick-acc]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.accId = btn.getAttribute("data-pick-acc");
        S.runViewTransition(renderBuilderContent);
      });
    });

    els.transportPickerGrid.innerHTML = dest.transports
      .map((t) => {
        const dist = E.haversineKm(dest.lat, dest.lng, t.lat, t.lng);
        const unitsNeeded = Math.ceil(state.pax / Math.max(1, t.capacityPassengers));
        const enough = t.isActive !== false && t.availableUnits >= unitsNeeded;
        const selected = t.id === trans.id;
        return `
        <button type="button" class="option-card ${selected ? "is-selected" : ""}" data-pick-trans="${S.esc(
          t.id
        )}" ${!enough ? "disabled" : ""}>
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
            <div>
              <div style="font-weight:700;color:var(--ink);">${S.esc(t.modelName)}</div>
              <div class="field-hint">${S.esc(
                VEHICLE_LABELS[t.vehicleType] || ""
              )} · ${S.esc(SCHEME_LABELS[t.rentalScheme] || "")} · Kap ${t.capacityPassengers} org</div>
            </div>
            <span class="mini-tag teal mono-data">${dist.toFixed(2)} km</span>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <span class="field-hint">${S.esc(t.hubName)} (${t.availableUnits} unit)</span>
            <strong class="mono-data" style="color:var(--pine);">${S.rp(t.pricePerDay)}/hr</strong>
          </div>
        </button>`;
      })
      .join("");

    els.transportPickerGrid.querySelectorAll("[data-pick-trans]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.transId = btn.getAttribute("data-pick-trans");
        S.runViewTransition(renderBuilderContent);
      });
    });

    const evalMatch = state.lastResult?.evaluations.find(
      (e) => e.accommodation.id === acc.id && e.transport.id === trans.id
    );
    const pricing = E.calculateCustomTripPricing({
      destination: dest,
      accommodation: acc,
      transport: trans,
      days: state.days,
      pax: state.pax,
    });

    els.folioRecBadge.textContent = evalMatch
      ? `#${evalMatch.rank} · ${evalMatch.recommendationLabel}`
      : "Kombinasi Kustom";
    els.folioDestTitle.textContent = dest.name;
    els.folioPairMeta.textContent = `${acc.name} + ${trans.modelName}`;
    els.folioTicketSub.textContent = S.rp(pricing.ticketSubtotal);
    els.folioStayLabel.textContent = `Penginapan (${pricing.nights} mlm x ${pricing.roomsNeeded} kmr)`;
    els.folioStaySub.textContent = S.rp(pricing.accommodationSubtotal);
    els.folioTransLabel.textContent = `Transportasi (${pricing.days} hr x ${pricing.vehiclesNeeded} unit)`;
    els.folioTransSub.textContent = S.rp(pricing.transportSubtotal);
    els.folioComboDisc.textContent = `-${S.rp(pricing.comboDiscount)}`;

    if (pricing.groupDiscount > 0) {
      els.folioGroupRow.classList.remove("hidden");
      els.folioGroupLabel.textContent = `Diskon Rombongan (${Math.round(
        pricing.groupDiscountRate * 100
      )}%)`;
      els.folioGroupDisc.textContent = `-${S.rp(pricing.groupDiscount)}`;
    } else {
      els.folioGroupRow.classList.add("hidden");
    }

    els.folioFinalTotal.textContent = S.rp(pricing.finalTotal);
    els.mobileTotalVal.textContent = S.rp(pricing.finalTotal);
    els.folioSavingsShort.textContent = `Hemat ${S.rp(pricing.costSaved)}`;
    els.folioSavingsBox.textContent = `Hemat ${S.rp(pricing.costSaved)} dan ${route.timeSavedMinutes} menit dibanding memesan komponen secara terpisah.`;
    els.saveCurrentPlanBtn.disabled = !pricing.stockSufficient;
    els.mobileSaveBtn.disabled = !pricing.stockSufficient;
  }

  function renderAiItineraryResult(data) {
    state.lastAiOutput = data;
    const { itinerary, recommendedPackages, source } = data;
    const sourceLabel = source && source.startsWith("gemini:") ? `Gemini AI (${source.replace("gemini:", "")})` : "Mode Lokal SPK";

    if (els.aiModeBadge) {
      els.aiModeBadge.textContent = sourceLabel;
      els.aiModeBadge.className = "mini-tag green";
    }

    const topPkg = recommendedPackages && recommendedPackages[0];

    const packageCardHtml = (pkg) => `
      <div class="ai-pkg-card ${pkg.rank === 1 ? "is-top" : ""}">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
          <span class="mini-tag ${pkg.rank === 1 ? "amber" : "teal"}">#${pkg.rank} · ${S.esc(pkg.matchScorePct)}% Cocok</span>
          <strong class="mono-data" style="color:var(--pine);font-size:14px;">${S.rp(pkg.finalTotal)}</strong>
        </div>
        <div class="ai-pkg-title">${S.esc(pkg.accommodationName)} + ${S.esc(pkg.transportModel)}</div>
        <div class="field-hint">${S.esc(pkg.roomName)} · ${pkg.totalDistanceKm} km · Hemat ${S.rp(pkg.costSaved)} · SAW ${Number(pkg.sawScore).toFixed(3)}</div>
        <div class="ai-pkg-actions">
          <button type="button" class="btn-outline btn-sm"
            data-apply-ai-acc="${S.esc(pkg.accommodationId)}"
            data-apply-ai-trans="${S.esc(pkg.transportId)}">
            Terapkan
          </button>
          <button type="button" class="btn-accent btn-sm"
            data-book-ai-combo="${S.esc(pkg.comboId)}">
            Pesan 1 Klik
          </button>
        </div>
      </div>`;

    const activityHtml = (act) => `
      <li class="ai-act-item">
        <span class="ai-time-badge">${S.esc(act.time)}</span>
        <div style="min-width:0;flex:1;">
          <div><strong>${S.esc(act.activity)}</strong> <span class="field-hint">(${S.esc(act.location)})</span></div>
          ${act.packageNote ? `<div class="ai-pkg-note">${S.esc(act.packageNote)}</div>` : ""}
        </div>
      </li>`;

    const dayHtml = (d) => `
      <div class="ai-day-card">
        <div class="ai-day-head">
          <span class="mini-tag amber">Hari ${d.day}</span>
          <span>${S.esc(d.theme || "")}</span>
        </div>
        <ul class="ai-act-list">${(d.activities || []).map(activityHtml).join("")}</ul>
      </div>`;

    const tipsHtml = Array.isArray(itinerary.tips) && itinerary.tips.length > 0
      ? `<div class="ai-tips-box">
          <strong>Tips Perjalanan:</strong>
          <ul>${itinerary.tips.map((t) => `<li>${S.esc(t)}</li>`).join("")}</ul>
        </div>`
      : "";

    els.aiItineraryOutput.innerHTML = `
      <div class="ai-summary-card">
        <div class="ai-summary-top">
          <div>
            <h3 class="ai-summary-title">${S.esc(itinerary.title || "Rencana Perjalanan AI")}</h3>
            <p style="margin:4px 0 0;font-size:13px;color:var(--muted);line-height:1.45;">${S.esc(itinerary.summary || "")}</p>
          </div>
          ${topPkg ? `<button type="button" class="btn-accent btn-sm" id="quickBookTopAiBtn" data-book-ai-combo="${S.esc(topPkg.comboId)}">Pesan Paket #1 (1 Klik)</button>` : ""}
        </div>
        <div class="ai-reason-box">
          <strong>Alasan Integrasi Paket #1:</strong> ${S.esc(itinerary.recommendedPackageReason || "")}
        </div>
      </div>

      <div class="ai-pkg-grid" style="margin-top:12px;">
        ${(recommendedPackages || []).map(packageCardHtml).join("")}
      </div>

      <div class="ai-day-list" style="margin-top:12px;">
        ${(itinerary.days || []).map(dayHtml).join("")}
      </div>

      <div style="margin-top:10px;">${tipsHtml}</div>`;

    els.aiItineraryOutput.querySelectorAll("[data-apply-ai-acc]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.accId = btn.dataset.applyAiAcc;
        state.transId = btn.dataset.applyAiTrans;
        S.runViewTransition(renderBuilderContent);
        showToast("Paket rekomendasi AI diterapkan ke formulir.");
      });
    });

    els.aiItineraryOutput.querySelectorAll("[data-book-ai-combo]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const comboId = btn.dataset.bookAiCombo;
        const pkg = (recommendedPackages || []).find((p) => p.comboId === comboId);
        if (!pkg) return;
        await bookAiPackageOneClick(pkg, data);
      });
    });
  }

  async function bookAiPackageOneClick(pkg, aiData) {
    const dest = currentDest();
    const acc = dest.accommodations.find((a) => a.id === pkg.accommodationId);
    const trans = dest.transports.find((t) => t.id === pkg.transportId);
    if (!acc || !trans) {
      showToast("Komponen paket tidak ditemukan pada destinasi aktif.");
      return;
    }

    state.accId = acc.id;
    state.transId = trans.id;
    renderBuilderContent();

    const accDist = E.haversineKm(dest.lat, dest.lng, acc.lat, acc.lng);
    const transDist = E.haversineKm(dest.lat, dest.lng, trans.lat, trans.lng);
    const route = E.estimateTravelMinutes(accDist, transDist, trans.vehicleType);
    const pricing = E.calculateCustomTripPricing({
      destination: dest,
      accommodation: acc,
      transport: trans,
      days: state.days,
      pax: state.pax,
    });

    if (!pricing.stockSufficient) {
      showToast("Stok kamar atau armada belum mencukupi jumlah peserta.");
      return;
    }

    const aiMeta = {
      itineraryId: aiData.itineraryId,
      title: aiData.itinerary?.title || `Rencana Perjalanan AI ${dest.name}`,
      source: aiData.source || "fallback-local",
      travelStyle: els.aiTravelStyleInput?.value?.trim() || "",
      matchScorePct: pkg.matchScorePct || 0,
    };

    try {
      const fallbackPlan = S.buildFallbackPlan({
        destination: dest,
        evalItem: {
          accommodation: acc,
          transport: trans,
          accommodationDistanceKm: accDist,
          transportDistanceKm: transDist,
          ...route,
          pricing,
          sawScore: pkg.sawScore,
          topsisScore: pkg.topsisScore,
        },
        days: state.days,
        pax: state.pax,
        profileKey: state.profileKey,
        aiMeta,
      });

      const res = await S.bookAiPackageOneClick(
        {
          destinationId: dest.id,
          accommodationId: acc.id,
          transportId: trans.id,
          days: state.days,
          pax: state.pax,
          profileKey: state.profileKey,
          aiItineraryId: aiMeta.itineraryId,
          aiItineraryTitle: aiMeta.title,
          aiSource: aiMeta.source,
          travelStyle: aiMeta.travelStyle,
          sawScore: pkg.sawScore,
          topsisScore: pkg.topsisScore,
          matchScorePct: aiMeta.matchScorePct,
        },
        fallbackPlan
      );

      state.savedTrips = res.savedTrips;
      updateSavedBadge();
      const code = res.plan?.bookingCode || "NG-AI";
      showToast(`Pemesanan 1 klik berhasil (${code}) untuk ${dest.name}.`);
    } catch (err) {
      showToast(err.message);
    }
  }

  async function requestAiItinerary() {
    if (!els.aiItineraryOutput) return;
    setAiLoading(true);
    els.aiItineraryOutput.innerHTML =
      '<div class="empty-state" style="padding:16px;">Menghitung paket terbaik SPK dan menyusun jadwal perjalanan AI...</div>';

    const dest = currentDest();
    ensureValidSelections();

    try {
      const data = await S.requestAiItinerary(
        {
          destinationId: dest.id,
          days: state.days,
          pax: state.pax,
          maxRadiusKm: state.maxRadiusKm,
          profileKey: state.profileKey,
          customWeights: state.customWeights,
          travelStyle: els.aiTravelStyleInput?.value?.trim() || "",
        },
        {
          destination: dest,
          ranking: state.lastResult,
        }
      );
      renderAiItineraryResult(data);
    } catch (err) {
      if (els.aiModeBadge) {
        els.aiModeBadge.textContent = "Perlu penyesuaian";
        els.aiModeBadge.className = "mini-tag amber";
      }
      els.aiItineraryOutput.innerHTML = `<div class="empty-state" style="padding:16px;color:#b42318;">${S.esc(err.message)}</div>`;
    } finally {
      setAiLoading(false);
    }
  }

  function renderSpkProfilesAndMatrix() {
    els.spkProfileBtns.innerHTML = Object.values(SPK_PROFILES)
      .map(
        (p) =>
          `<button type="button" class="filter-pill ${
            state.profileKey === p.key ? "active" : ""
          }" data-spk-prof="${S.esc(p.key)}">${S.esc(p.label)}</button>`
      )
      .join("");

    els.spkProfileBtns.querySelectorAll("[data-spk-prof]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.getAttribute("data-spk-prof");
        state.profileKey = key;
        state.customWeights = { ...SPK_PROFILES[key].weights };
        syncSlidersFromWeights();
        ensureValidSelections();
        renderBuilderContent();
        renderSpkProfilesAndMatrix();
      });
    });

    renderSpkMatrixOnly();
  }

  function buildWeightSlidersDom() {
    els.spkSlidersGrid.innerHTML = E.CRITERIA_META.map(
      (c) => `
      <div class="slider-box">
        <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;font-weight:700;">
          <span>${S.esc(c.label)} (${c.type === "cost" ? "Cost" : "Benefit"})</span>
          <strong class="mono-data" id="wPct-${S.esc(c.key)}">${Math.round(
        (state.customWeights[c.key] || 0) * 100
      )}%</strong>
        </div>
        <input type="range" min="0.05" max="0.60" step="0.05" id="wRange-${S.esc(
          c.key
        )}" value="${state.customWeights[c.key] || 0.2}" />
      </div>`
    ).join("");

    E.CRITERIA_META.forEach((c) => {
      const slider = document.getElementById(`wRange-${c.key}`);
      slider.addEventListener("input", () => {
        state.customWeights[c.key] = Number(slider.value);
        const norm = E.normalizeWeights(state.customWeights);
        E.CRITERIA_META.forEach((k) => {
          const pctEl = document.getElementById(`wPct-${k.key}`);
          if (pctEl) pctEl.textContent = `${Math.round(norm[k.key] * 100)}%`;
        });
        ensureValidSelections();
        renderPickersAndRoute();
        renderSpkMatrixOnly();
      });
    });
  }

  function syncSlidersFromWeights() {
    const norm = E.normalizeWeights(state.customWeights);
    E.CRITERIA_META.forEach((c) => {
      const slider = document.getElementById(`wRange-${c.key}`);
      const pctEl = document.getElementById(`wPct-${c.key}`);
      if (slider) slider.value = String(state.customWeights[c.key]);
      if (pctEl) pctEl.textContent = `${Math.round(norm[c.key] * 100)}%`;
    });
  }

  function renderSpkMatrixOnly() {
    const res = state.lastResult;
    if (!res) return;
    els.spkSpearmanVal.textContent = `Spearman rho: ${res.spearmanRho.toFixed(2)}`;
    els.spkMatrixBody.innerHTML = res.evaluations
      .map(
        (item) => `
      <tr>
        <td class="mono-data">#${item.rank}</td>
        <td><strong>${S.esc(item.accommodation.name)}</strong> + ${S.esc(item.transport.modelName)}</td>
        <td class="mono-data">${item.totalDistanceKm.toFixed(2)} km</td>
        <td class="mono-data">${item.estimatedTravelMinutes} mnt</td>
        <td class="mono-data">${S.rp(item.pricing.finalTotal)}</td>
        <td class="mono-data">${item.sawScore.toFixed(4)}</td>
        <td class="mono-data">${item.topsisScore.toFixed(4)}</td>
        <td><span class="mini-tag ${
          item.rank === 1 ? "amber" : "green"
        }">${S.esc(item.recommendationLabel)}</span></td>
      </tr>`
      )
      .join("");
  }

  function openTop2CompareModal() {
    const evals = state.lastResult?.evaluations || [];
    if (evals.length < 2) {
      showToast("Perlu minimal 2 kombinasi aktif untuk dibandingkan.");
      return;
    }
    const [first, second] = evals;
    els.compareTopBody.innerHTML = `
      <div class="table-card">
        <table class="data-table">
          <thead>
            <tr>
              <th>Kriteria</th>
              <th>#1 ${S.esc(first.accommodation.name)} + ${S.esc(first.transport.modelName)}</th>
              <th>#2 ${S.esc(second.accommodation.name)} + ${S.esc(second.transport.modelName)}</th>
            </tr>
          </thead>
          <tbody>
            <tr><td><strong>Total Jarak Haversine</strong></td><td class="mono-data">${first.totalDistanceKm.toFixed(2)} km</td><td class="mono-data">${second.totalDistanceKm.toFixed(2)} km</td></tr>
            <tr><td><strong>Waktu Tempuh</strong></td><td class="mono-data">${first.estimatedTravelMinutes} mnt</td><td class="mono-data">${second.estimatedTravelMinutes} mnt</td></tr>
            <tr><td><strong>Total Biaya Paket</strong></td><td class="mono-data">${S.rp(first.pricing.finalTotal)}</td><td class="mono-data">${S.rp(second.pricing.finalTotal)}</td></tr>
            <tr><td><strong>Hemat Biaya</strong></td><td class="mono-data">${S.rp(first.pricing.costSaved)}</td><td class="mono-data">${S.rp(second.pricing.costSaved)}</td></tr>
            <tr><td><strong>Skor SAW / TOPSIS</strong></td><td class="mono-data">${first.sawScore.toFixed(4)} / ${first.topsisScore.toFixed(4)}</td><td class="mono-data">${second.sawScore.toFixed(4)} / ${second.topsisScore.toFixed(4)}</td></tr>
          </tbody>
        </table>
      </div>`;
    els.compareTopDialog.showModal();
  }

  async function saveActivePlan() {
    const dest = currentDest();
    const acc = dest.accommodations.find((a) => a.id === state.accId);
    const trans = dest.transports.find((t) => t.id === state.transId);
    if (!acc || !trans) return;
    const evalItem =
      state.lastResult?.evaluations.find(
        (e) => e.accommodation.id === acc.id && e.transport.id === trans.id
      ) || {
        accommodation: acc,
        transport: trans,
        accommodationDistanceKm: E.haversineKm(dest.lat, dest.lng, acc.lat, acc.lng),
        transportDistanceKm: E.haversineKm(dest.lat, dest.lng, trans.lat, trans.lng),
        ...E.estimateTravelMinutes(
          E.haversineKm(dest.lat, dest.lng, acc.lat, acc.lng),
          E.haversineKm(dest.lat, dest.lng, trans.lat, trans.lng),
          trans.vehicleType
        ),
        pricing: E.calculateCustomTripPricing({
          destination: dest,
          accommodation: acc,
          transport: trans,
          days: state.days,
          pax: state.pax,
        }),
        sawScore: 0.75,
        topsisScore: 0.72,
      };

    try {
      const fallback = S.buildFallbackPlan({
        destination: dest,
        evalItem,
        days: state.days,
        pax: state.pax,
        profileKey: state.profileKey,
      });
      const res = await S.saveCustomTrip(
        {
          destinationId: dest.id,
          accommodationId: acc.id,
          transportId: trans.id,
          days: state.days,
          pax: state.pax,
          profileKey: state.profileKey,
          sawScore: evalItem.sawScore,
          topsisScore: evalItem.topsisScore,
        },
        fallback
      );
      state.savedTrips = res.savedTrips;
      updateSavedBadge();
      showToast(`Paket kustom ${dest.name} disimpan.`);
    } catch (err) {
      showToast(err.message);
    }
  }

  function renderBuilderContent() {
    ensureValidSelections();
    renderTopControls();
    renderPickersAndRoute();
  }

  function renderSavedDialog() {
    S.renderSavedTripsModal({
      dialog: els.savedDialog,
      listEl: els.savedList,
      undoBar: els.savedUndoBar,
      savedTrips: state.savedTrips,
      onUpdateTrips: (next) => {
        state.savedTrips = next;
        updateSavedBadge();
        renderSavedDialog();
      },
    });
  }

  async function init() {
    const catalog = await S.loadCatalogState();
    state.destinations = catalog.destinations;
    state.savedTrips = catalog.savedTrips;

    const params = new URLSearchParams(location.search);
    if (params.get("dest") && state.destinations.some((d) => d.id === params.get("dest"))) {
      state.destId = params.get("dest");
    }
    if (params.get("days")) state.days = Math.max(2, Math.min(4, Number(params.get("days")) || 2));
    if (params.get("pax")) state.pax = Math.max(1, Math.min(12, Number(params.get("pax")) || 2));
    if (params.get("profile") && SPK_PROFILES[params.get("profile")]) {
      state.profileKey = params.get("profile");
      state.customWeights = { ...SPK_PROFILES[state.profileKey].weights };
    }
    if (params.get("acc")) state.accId = params.get("acc");
    if (params.get("trans")) state.transId = params.get("trans");

    renderBuilderContent();
    buildWeightSlidersDom();
    renderSpkProfilesAndMatrix();
    S.initAnchoredPopovers();

    els.builderDestSelect.addEventListener("change", () => {
      state.destId = els.builderDestSelect.value;
      state.accId = "";
      state.transId = "";
      state.days = currentDest().defaultDays || 2;
      renderBuilderContent();
      renderSpkMatrixOnly();
    });

    els.builderDaysSelect.addEventListener("change", () => {
      state.days = Number(els.builderDaysSelect.value);
      renderBuilderContent();
      renderSpkMatrixOnly();
    });

    els.builderPaxMinus.addEventListener("click", () => {
      if (state.pax <= 1) return;
      state.pax--;
      renderBuilderContent();
      renderSpkMatrixOnly();
    });

    els.builderPaxPlus.addEventListener("click", () => {
      if (state.pax >= 12) return;
      state.pax++;
      renderBuilderContent();
      renderSpkMatrixOnly();
    });

    els.builderRadiusInput.addEventListener("input", () => {
      state.maxRadiusKm = Number(els.builderRadiusInput.value);
      els.builderRadiusVal.textContent = S.km(state.maxRadiusKm);
      ensureValidSelections();
      renderPickersAndRoute();
      renderSpkMatrixOnly();
    });

    if (els.aiStyleChips) {
      els.aiStyleChips.querySelectorAll("[data-style]").forEach((chip) => {
        chip.addEventListener("click", () => {
          const style = chip.getAttribute("data-style") || "";
          els.aiTravelStyleInput.value = style;
          els.aiStyleChips.querySelectorAll("[data-style]").forEach((c) => {
            c.classList.toggle("is-active", c === chip);
          });
        });
      });
    }

    if (els.generateAiItineraryBtn) {
      els.generateAiItineraryBtn.addEventListener("click", requestAiItinerary);
    }

    const openSpk = () => {
      renderSpkProfilesAndMatrix();
      els.spkDialog.showModal();
    };
    els.openSpkDrawerBtn.addEventListener("click", openSpk);
    els.mobileSpkTriggerBtn.addEventListener("click", openSpk);
    els.closeSpkBtn.addEventListener("click", () => S.closeTopLayer(els.spkDialog));
    S.attachDialogLightDismiss(els.spkDialog);

    els.openTop2CompareBtn.addEventListener("click", openTop2CompareModal);
    els.closeCompareTopBtn.addEventListener("click", () => S.closeTopLayer(els.compareTopDialog));
    S.attachDialogLightDismiss(els.compareTopDialog);

    els.saveCurrentPlanBtn.addEventListener("click", saveActivePlan);
    els.mobileSaveBtn.addEventListener("click", saveActivePlan);

    els.openSavedBtn.addEventListener("click", async () => {
      els.savedUndoBar.classList.add("hidden");
      const latest = await S.loadCatalogState();
      state.savedTrips = latest.savedTrips;
      updateSavedBadge();
      renderSavedDialog();
      if (!els.savedDialog.open) els.savedDialog.showModal();
    });
    els.closeSavedBtn.addEventListener("click", () => S.closeTopLayer(els.savedDialog));
    S.attachDialogLightDismiss(els.savedDialog);

    if (params.get("autoAi") === "1") {
      requestAiItinerary();
    }
  }

  init();
})();
