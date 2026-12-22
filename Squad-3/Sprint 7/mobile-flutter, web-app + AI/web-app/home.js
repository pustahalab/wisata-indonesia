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
    selectedDestId: "kawah-ijen",
    days: 2,
    pax: 2,
    maxRadiusKm: 5,
    profileKey: "seimbang",
    searchQuery: "",
    compareIds: [],
    lastResult: null,
  };

  const els = {
    savedCountBadge: document.getElementById("savedCountBadge"),
    openSavedBtn: document.getElementById("openSavedBtn"),
    searchInput: document.getElementById("search-input"),
    clearSearchBtn: document.getElementById("btn-clear-search"),
    heroTagline: document.getElementById("heroTagline"),
    heroProfilePills: document.getElementById("heroProfilePills"),
    destPills: document.getElementById("destPills"),
    heroPhoto: document.getElementById("heroPhoto"),
    heroStamp: document.getElementById("heroStamp"),
    heroDestName: document.getElementById("heroDestName"),
    heroDestRegion: document.getElementById("heroDestRegion"),
    heroTicketBadge: document.getElementById("heroTicketBadge"),
    spotlightPairPreview: document.getElementById("spotlightPairPreview"),
    spotlightTotal: document.getElementById("spotlightTotal"),
    spotlightSavings: document.getElementById("spotlightSavings"),
    openBuilderLink: document.getElementById("openBuilderLink"),
    durationGroup: document.getElementById("durationGroup"),
    paxMinus: document.getElementById("paxMinus"),
    paxPlus: document.getElementById("paxPlus"),
    paxValue: document.getElementById("paxValue"),
    groupDiscountHint: document.getElementById("groupDiscountHint"),
    radiusSlider: document.getElementById("radiusSlider"),
    radiusLabel: document.getElementById("radiusLabel"),
    spearmanBadge: document.getElementById("spearmanBadge"),
    resultsHeading: document.getElementById("resultsHeading"),
    resultsSummary: document.getElementById("resultsSummary"),
    comboGrid: document.getElementById("comboGrid"),
    compareBar: document.getElementById("compareBar"),
    compareBarText: document.getElementById("compareBarText"),
    clearCompareBtn: document.getElementById("clearCompareBtn"),
    openCompareBtn: document.getElementById("openCompareBtn"),
    compareDialog: document.getElementById("compareDialog"),
    closeCompareBtn: document.getElementById("closeCompareBtn"),
    compareBody: document.getElementById("compareBody"),
    savedDialog: document.getElementById("savedDialog"),
    closeSavedBtn: document.getElementById("closeSavedBtn"),
    savedList: document.getElementById("savedList"),
    savedUndoBar: document.getElementById("savedUndoBar"),
    toastBox: document.getElementById("toastBox"),
  };

  let toastTimer = null;
  function showToast(msg) {
    els.toastBox.textContent = msg;
    els.toastBox.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toastBox.classList.add("hidden"), 2600);
  }

  function currentDest() {
    return (
      state.destinations.find((d) => d.id === state.selectedDestId) ||
      state.destinations[0]
    );
  }

  function updateSavedBadge() {
    const count = state.savedTrips.length;
    els.savedCountBadge.textContent = String(count);
    els.savedCountBadge.classList.toggle("empty", count === 0);
  }

  function renderProfilePills() {
    els.heroProfilePills.innerHTML = Object.values(SPK_PROFILES)
      .map(
        (p) =>
          `<button type="button" class="hero-tier-pill ${
            p.key === state.profileKey ? "active" : ""
          }" data-hero-profile="${S.esc(p.key)}">${S.esc(p.label)}</button>`
      )
      .join("");

    els.heroProfilePills.querySelectorAll("[data-hero-profile]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.profileKey = btn.getAttribute("data-hero-profile");
        S.runViewTransition(() => {
          renderProfilePills();
          renderCombinationsAndSpotlight();
        });
      });
    });
  }

  function renderDestTabs() {
    els.destPills.innerHTML = state.destinations
      .map(
        (d) => `
      <button type="button" role="tab" aria-selected="${
        d.id === state.selectedDestId ? "true" : "false"
      }" class="spotlight-tab ${
          d.id === state.selectedDestId ? "active" : ""
        }" data-dest-id="${S.esc(d.id)}">${S.esc(d.name)}</button>`
      )
      .join("");

    els.destPills.querySelectorAll("[data-dest-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextId = btn.getAttribute("data-dest-id");
        if (nextId === state.selectedDestId) return;
        state.selectedDestId = nextId;
        state.days = currentDest().defaultDays || 2;
        state.compareIds = [];
        S.runViewTransition(renderAll);
      });
    });
  }

  function renderControls() {
    const dest = currentDest();
    els.heroTagline.textContent = dest.tagline;
    els.heroPhoto.src = dest.photo960;
    els.heroPhoto.alt = dest.photoAlt;
    els.heroStamp.textContent = `${state.days}H${Math.max(
      state.days - 1,
      1
    )}M · ${dest.region.split(",")[0]}`;
    els.heroDestName.textContent = dest.name;
    els.heroDestRegion.textContent = dest.region;
    els.heroTicketBadge.textContent = `Tiket ${S.rp(dest.ticketPrice)}`;

    els.durationGroup.querySelectorAll("[data-days]").forEach((btn) => {
      const d = Number(btn.getAttribute("data-days"));
      btn.classList.toggle("active", d === state.days);
    });

    els.paxValue.textContent = `${state.pax} Orang`;
    if (state.pax >= 6) {
      els.groupDiscountHint.textContent = "Diskon Rombongan 10%";
      els.groupDiscountHint.className = "mini-tag green";
    } else if (state.pax >= 4) {
      els.groupDiscountHint.textContent = "Diskon Rombongan 5%";
      els.groupDiscountHint.className = "mini-tag green";
    } else {
      els.groupDiscountHint.textContent = "Potongan Paket 5%";
      els.groupDiscountHint.className = "mini-tag amber";
    }

    els.radiusLabel.textContent = S.km(state.maxRadiusKm);
    updateSavedBadge();
  }

  function renderCombinationsAndSpotlight() {
    const dest = currentDest();
    const res = E.rankCustomTripCombinations({
      destination: dest,
      days: state.days,
      pax: state.pax,
      maxRadiusKm: state.maxRadiusKm,
      profileKey: state.profileKey,
    });
    state.lastResult = res;

    const topEval = res.evaluations[0];
    if (topEval) {
      els.spotlightPairPreview.innerHTML = `
        <div><strong>#1 ${S.esc(topEval.recommendationLabel)}:</strong> ${S.esc(
        topEval.accommodation.name
      )} (${topEval.accommodationDistanceKm.toFixed(2)} km)</div>
        <div class="field-hint">${S.esc(
          topEval.transport.modelName
        )} (${topEval.transportDistanceKm.toFixed(2)} km) · ${
        topEval.estimatedTravelMinutes
      } mnt tempuh · SAW ${topEval.sawScore.toFixed(3)}</div>`;
      els.spotlightTotal.textContent = S.rp(topEval.pricing.finalTotal);
      els.spotlightSavings.textContent = `Hemat ${S.rp(
        topEval.pricing.costSaved
      )} · ${topEval.timeSavedMinutes} menit lebih cepat`;
      els.openBuilderLink.href = `builder.html?dest=${encodeURIComponent(
        dest.id
      )}&acc=${encodeURIComponent(
        topEval.accommodation.id
      )}&trans=${encodeURIComponent(topEval.transport.id)}&days=${
        state.days
      }&pax=${state.pax}&profile=${encodeURIComponent(state.profileKey)}&autoAi=1`;
    } else {
      els.spotlightPairPreview.innerHTML =
        '<div class="field-hint">Tidak ada kombinasi dalam radius saat ini.</div>';
      els.spotlightTotal.textContent = "-";
      els.spotlightSavings.textContent = "Perlebar radius pencarian";
      els.openBuilderLink.href = `builder.html?dest=${encodeURIComponent(dest.id)}&autoAi=1`;
    }

    const q = state.searchQuery.trim().toLowerCase();
    const filtered = q
      ? res.evaluations.filter((item) => {
          const hay =
            `${item.accommodation.name} ${item.accommodation.roomName} ${item.transport.modelName} ${item.transport.hubName}`.toLowerCase();
          return hay.includes(q);
        })
      : res.evaluations;

    els.resultsHeading.textContent = `Rekomendasi Terdekat untuk ${dest.name}`;
    els.resultsSummary.textContent = `${filtered.length} kombinasi dalam radius ${S.km(
      state.maxRadiusKm
    )} (${res.filteredOutByRadius} di luar radius, ${res.filteredOutByStock} stok penuh).`;
    els.spearmanBadge.textContent = `Spearman SAW/TOPSIS: ${res.spearmanRho.toFixed(2)}`;

    if (!filtered.length) {
      els.comboGrid.innerHTML =
        '<div class="empty-state" style="grid-column:1/-1;">Tidak ada kombinasi sesuai filter radius atau kata kunci. Perlebar radius jarak atau ubah kata kunci pencarian.</div>';
      renderCompareBar();
      return;
    }

    const shown = filtered.slice(0, 6);
    els.comboGrid.innerHTML = shown
      .map((item) => {
        const isTop = item.rank === 1;
        const isCompared = state.compareIds.includes(item.comboId);
        const builderUrl = `builder.html?dest=${encodeURIComponent(
          dest.id
        )}&acc=${encodeURIComponent(item.accommodation.id)}&trans=${encodeURIComponent(
          item.transport.id
        )}&days=${state.days}&pax=${state.pax}&profile=${encodeURIComponent(
          state.profileKey
        )}&autoAi=1`;

        return `
        <article class="pkg-card" style="view-transition-name:card-${S.esc(
          item.comboId
        )};${isTop ? "border-color:var(--pine);" : ""}">
          <div class="pkg-thumb">
            <img src="${S.esc(item.accommodation.photo500)}" alt="${S.esc(
          item.accommodation.name
        )}" />
            <div class="pkg-badges-overlay">
              <span class="badge-dark">#${item.rank} · ${S.esc(
          item.recommendationLabel
        )}</span>
              <span class="badge-rating num-tabular">SAW ${item.sawScore.toFixed(3)}</span>
            </div>
          </div>
          <div class="pkg-body" style="gap:10px;">
            <div class="combo-pair-box">
              <div class="pair-line">
                <div>
                  <strong>${S.esc(item.accommodation.name)}</strong>
                  <div class="field-hint">${S.esc(
                    item.accommodation.roomName
                  )} · ${S.esc(TIER_LABELS[item.accommodation.tier] || "")}</div>
                </div>
                <span class="pair-dist">${item.accommodationDistanceKm.toFixed(2)} km</span>
              </div>
              <div class="pair-line" style="border-top:1px dashed var(--border);padding-top:6px;">
                <div>
                  <strong>${S.esc(item.transport.modelName)}</strong>
                  <div class="field-hint">${S.esc(
                    VEHICLE_LABELS[item.transport.vehicleType] || ""
                  )} · ${S.esc(SCHEME_LABELS[item.transport.rentalScheme] || "")}</div>
                </div>
                <span class="pair-dist">${item.transportDistanceKm.toFixed(2)} km</span>
              </div>
            </div>

            <div class="card-tier-strip">
              <span class="mini-tag green">${item.estimatedTravelMinutes} mnt · Hemat ${item.timeSavedMinutes} mnt</span>
              <span class="mini-tag">${item.pricing.roomsNeeded} kmr · ${item.pricing.vehiclesNeeded} unit</span>
            </div>

            <div class="pkg-foot">
              <div class="price-block">
                <strong class="num-tabular">${S.rp(item.pricing.finalTotal)}</strong>
                <span class="num-tabular">Hemat ${S.rp(item.pricing.costSaved)} vs terpisah</span>
              </div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <a class="btn-outline btn-sm" href="${builderUrl}">Jadwal AI</a>
                <button type="button" class="btn-accent btn-sm" data-save-combo="${S.esc(
                  item.comboId
                )}">Simpan</button>
              </div>
            </div>

            <button type="button" class="btn-outline btn-sm" aria-pressed="${
              isCompared ? "true" : "false"
            }" data-cmp-combo="${S.esc(item.comboId)}" style="${
          isCompared
            ? "background:var(--pine);color:#fff;border-color:var(--pine);"
            : ""
        }">
              ${isCompared ? "Dipilih untuk Bandingkan" : "Bandingkan Kombinasi"}
            </button>
          </div>
        </article>`;
      })
      .join("");

    els.comboGrid.querySelectorAll("[data-save-combo]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const comboId = btn.getAttribute("data-save-combo");
        const evalItem = res.evaluations.find((x) => x.comboId === comboId);
        if (!evalItem) return;
        try {
          const fallbackPlan = S.buildFallbackPlan({
            destination: dest,
            evalItem,
            days: state.days,
            pax: state.pax,
            profileKey: state.profileKey,
          });
          const saved = await S.saveCustomTrip(
            {
              destinationId: dest.id,
              accommodationId: evalItem.accommodation.id,
              transportId: evalItem.transport.id,
              days: state.days,
              pax: state.pax,
              profileKey: state.profileKey,
              sawScore: evalItem.sawScore,
              topsisScore: evalItem.topsisScore,
            },
            fallbackPlan
          );
          state.savedTrips = saved.savedTrips;
          updateSavedBadge();
          showToast(
            `Paket ${dest.name} (${evalItem.accommodation.name} + ${evalItem.transport.modelName}) disimpan.`
          );
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    els.comboGrid.querySelectorAll("[data-cmp-combo]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const comboId = btn.getAttribute("data-cmp-combo");
        if (state.compareIds.includes(comboId)) {
          state.compareIds = state.compareIds.filter((id) => id !== comboId);
        } else {
          if (state.compareIds.length >= 2) state.compareIds.shift();
          state.compareIds.push(comboId);
        }
        renderCombinationsAndSpotlight();
      });
    });

    renderCompareBar();
  }

  function renderCompareBar() {
    if (!state.compareIds.length) {
      els.compareBar.classList.add("hidden");
      return;
    }
    els.compareBar.classList.remove("hidden");
    els.compareBarText.textContent =
      state.compareIds.length === 1
        ? "1 kombinasi dipilih. Pilih 1 kombinasi lagi untuk membandingkan sisi-ke-sisi."
        : "2 kombinasi siap dibandingkan berdasarkan jarak, waktu, dan biaya.";
    els.openCompareBtn.disabled = state.compareIds.length < 2;
  }

  function openCompareModal() {
    if (!state.lastResult || state.compareIds.length < 2) return;
    const items = state.compareIds
      .map((id) => state.lastResult.evaluations.find((e) => e.comboId === id))
      .filter(Boolean);
    if (items.length < 2) return;

    els.compareBody.innerHTML = `
      <div class="table-card">
        <table class="data-table">
          <thead>
            <tr>
              <th>Aspek Perbandingan</th>
              <th>#${items[0].rank} ${S.esc(items[0].accommodation.name)} + ${S.esc(
      items[0].transport.modelName
    )}</th>
              <th>#${items[1].rank} ${S.esc(items[1].accommodation.name)} + ${S.esc(
      items[1].transport.modelName
    )}</th>
            </tr>
          </thead>
          <tbody>
            <tr><td><strong>Jarak Penginapan</strong></td><td class="mono-data">${items[0].accommodationDistanceKm.toFixed(2)} km</td><td class="mono-data">${items[1].accommodationDistanceKm.toFixed(2)} km</td></tr>
            <tr><td><strong>Jarak Hub Transportasi</strong></td><td class="mono-data">${items[0].transportDistanceKm.toFixed(2)} km</td><td class="mono-data">${items[1].transportDistanceKm.toFixed(2)} km</td></tr>
            <tr><td><strong>Estimasi Waktu Tempuh</strong></td><td class="mono-data">${items[0].estimatedTravelMinutes} mnt (hemat ${items[0].timeSavedMinutes} mnt)</td><td class="mono-data">${items[1].estimatedTravelMinutes} mnt (hemat ${items[1].timeSavedMinutes} mnt)</td></tr>
            <tr><td><strong>Total Biaya Paket</strong></td><td class="mono-data">${S.rp(items[0].pricing.finalTotal)}</td><td class="mono-data">${S.rp(items[1].pricing.finalTotal)}</td></tr>
            <tr><td><strong>Hemat vs Terpisah</strong></td><td class="mono-data">${S.rp(items[0].pricing.costSaved)}</td><td class="mono-data">${S.rp(items[1].pricing.costSaved)}</td></tr>
            <tr><td><strong>Skor SAW / TOPSIS</strong></td><td class="mono-data">${items[0].sawScore.toFixed(4)} / ${items[0].topsisScore.toFixed(4)}</td><td class="mono-data">${items[1].sawScore.toFixed(4)} / ${items[1].topsisScore.toFixed(4)}</td></tr>
          </tbody>
        </table>
      </div>`;
    els.compareDialog.showModal();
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

  function renderAll() {
    renderProfilePills();
    renderDestTabs();
    renderControls();
    renderCombinationsAndSpotlight();
  }

  async function init() {
    const catalog = await S.loadCatalogState();
    state.destinations = catalog.destinations;
    state.savedTrips = catalog.savedTrips;

    renderAll();

    els.searchInput.addEventListener("input", () => {
      state.searchQuery = els.searchInput.value;
      els.clearSearchBtn.classList.toggle("hidden", !state.searchQuery.trim());
      renderCombinationsAndSpotlight();
    });
    els.clearSearchBtn.addEventListener("click", () => {
      els.searchInput.value = "";
      state.searchQuery = "";
      els.clearSearchBtn.classList.add("hidden");
      renderCombinationsAndSpotlight();
    });

    els.durationGroup.querySelectorAll("[data-days]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.days = Number(btn.getAttribute("data-days"));
        S.runViewTransition(() => {
          renderControls();
          renderCombinationsAndSpotlight();
        });
      });
    });

    els.paxMinus.addEventListener("click", () => {
      if (state.pax <= 1) return;
      state.pax--;
      renderControls();
      renderCombinationsAndSpotlight();
    });
    els.paxPlus.addEventListener("click", () => {
      if (state.pax >= 12) return;
      state.pax++;
      renderControls();
      renderCombinationsAndSpotlight();
    });

    els.radiusSlider.addEventListener("input", () => {
      state.maxRadiusKm = Number(els.radiusSlider.value);
      els.radiusLabel.textContent = S.km(state.maxRadiusKm);
      renderCombinationsAndSpotlight();
    });

    els.clearCompareBtn.addEventListener("click", () => {
      state.compareIds = [];
      renderCombinationsAndSpotlight();
    });
    els.openCompareBtn.addEventListener("click", openCompareModal);
    els.closeCompareBtn.addEventListener("click", () => S.closeTopLayer(els.compareDialog));
    S.attachDialogLightDismiss(els.compareDialog);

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

    if (location.hash === "#riwayat") {
      renderSavedDialog();
    }
  }

  init();
})();
