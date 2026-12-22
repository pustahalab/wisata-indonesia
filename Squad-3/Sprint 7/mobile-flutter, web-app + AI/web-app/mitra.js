(function () {
  "use strict";

  const { TIER_LABELS, VEHICLE_LABELS, SCHEME_LABELS } = window.NusantaraCustomData;
  const S = window.NusantaraShared;
  const E = window.NusantaraCustomEngine;

  const state = {
    destinations: [],
    savedTrips: [],
    aiItineraries: [],
    destFilter: "all",
    activeTab: "accommodation",
    addPanelOpen: false,
  };

  const els = {
    savedCountBadge: document.getElementById("savedCountBadge"),
    openSavedBtn: document.getElementById("openSavedBtn"),
    mitraKpiGrid: document.getElementById("mitraKpiGrid"),
    toggleAddPanelBtn: document.getElementById("toggleAddPanelBtn"),
    addItemPanel: document.getElementById("addItemPanel"),
    addItemForm: document.getElementById("addItemForm"),
    addKindSelect: document.getElementById("addKindSelect"),
    addDestSelect: document.getElementById("addDestSelect"),
    addNameLabel: document.getElementById("addNameLabel"),
    addNameInput: document.getElementById("addNameInput"),
    addSubLabel: document.getElementById("addSubLabel"),
    addSubSelect: document.getElementById("addSubSelect"),
    addCapInput: document.getElementById("addCapInput"),
    addPriceInput: document.getElementById("addPriceInput"),
    addDistInput: document.getElementById("addDistInput"),
    resetInventoryBtn: document.getElementById("resetInventoryBtn"),
    mitraDestFilter: document.getElementById("mitraDestFilter"),
    inventoryTabGroup: document.getElementById("inventoryTabGroup"),
    inventoryGrid: document.getElementById("inventoryGrid"),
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
    toastTimer = setTimeout(() => els.toastBox.classList.add("hidden"), 2500);
  }

  function updateSavedBadge() {
    const count = state.savedTrips.length;
    els.savedCountBadge.textContent = String(count);
    els.savedCountBadge.classList.toggle("empty", count === 0);
  }

  function renderKpis() {
    let activeStays = 0;
    let activeTrans = 0;
    let distSum = 0;
    let distCount = 0;

    for (const d of state.destinations) {
      for (const a of d.accommodations) {
        if (a.isActive !== false) activeStays++;
        distSum += E.haversineKm(d.lat, d.lng, a.lat, a.lng);
        distCount++;
      }
      for (const t of d.transports) {
        if (t.isActive !== false) activeTrans++;
        distSum += E.haversineKm(d.lat, d.lng, t.lat, t.lng);
        distCount++;
      }
    }
    const avgDist = distCount ? (distSum / distCount).toFixed(2) : "0.00";
    const aiBookingsCount = state.savedTrips.filter((t) => t.isFromAi).length;

    els.mitraKpiGrid.innerHTML = `
      <div class="kpi-tile">
        <div class="kpi-label">Penginapan Aktif</div>
        <div class="kpi-val mono-data">${activeStays} Properti</div>
        <div class="kpi-sub">Di seluruh destinasi</div>
      </div>
      <div class="kpi-tile">
        <div class="kpi-label">Armada Aktif</div>
        <div class="kpi-val mono-data">${activeTrans} Layanan</div>
        <div class="kpi-sub">Rata-rata ${avgDist.replace(".", ",")} km</div>
      </div>
      <div class="kpi-tile">
        <div class="kpi-label">Jadwal AI Dibuat</div>
        <div class="kpi-val mono-data">${state.aiItineraries.length} Rencana</div>
        <div class="kpi-sub">Gemini &amp; fallback lokal</div>
      </div>
      <div class="kpi-tile highlight">
        <div class="kpi-label">Pesanan 1-Klik AI</div>
        <div class="kpi-val mono-data">${aiBookingsCount} Pesanan</div>
        <div class="kpi-sub">Dari ${state.savedTrips.length} total riwayat</div>
      </div>`;
    updateSavedBadge();
  }

  function renderSelectors() {
    els.mitraDestFilter.innerHTML = [
      `<option value="all">Semua Destinasi (${state.destinations.length})</option>`,
      ...state.destinations.map(
        (d) =>
          `<option value="${S.esc(d.id)}" ${
            state.destFilter === d.id ? "selected" : ""
          }>${S.esc(d.name)}</option>`
      ),
    ].join("");

    els.addDestSelect.innerHTML = state.destinations
      .map((d) => `<option value="${S.esc(d.id)}">${S.esc(d.name)}</option>`)
      .join("");
  }

  function syncAddFormFields() {
    const kind = els.addKindSelect.value;
    if (kind === "accommodation") {
      els.addNameLabel.textContent = "Nama Properti";
      els.addNameInput.placeholder = "Contoh: Homestay Paltuding Asri";
      els.addSubLabel.textContent = "Tier Properti";
      els.addSubSelect.innerHTML = Object.entries(TIER_LABELS)
        .map(([k, v]) => `<option value="${S.esc(k)}">${S.esc(v)}</option>`)
        .join("");
    } else {
      els.addNameLabel.textContent = "Model Armada";
      els.addNameInput.placeholder = "Contoh: Daihatsu Terios Wisata";
      els.addSubLabel.textContent = "Tipe Kendaraan";
      els.addSubSelect.innerHTML = Object.entries(VEHICLE_LABELS)
        .map(([k, v]) => `<option value="${S.esc(k)}">${S.esc(v)}</option>`)
        .join("");
    }
  }

  function renderInventoryGrid() {
    const filteredDests =
      state.destFilter === "all"
        ? state.destinations
        : state.destinations.filter((d) => d.id === state.destFilter);

    const cards = [];
    for (const dest of filteredDests) {
      if (state.activeTab === "accommodation") {
        for (const a of dest.accommodations) {
          const dist = E.haversineKm(dest.lat, dest.lng, a.lat, a.lng);
          cards.push(`
          <article class="inv-card ${a.isActive === false ? "is-inactive" : ""}">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">
              <div>
                <span class="mini-tag teal">${S.esc(dest.name)} · ${dist.toFixed(2)} km</span>
                <h3 style="margin:6px 0 2px;font-family:var(--font-display);font-size:16px;">${S.esc(a.name)}</h3>
                <div class="field-hint">${S.esc(a.roomName)} · ${S.esc(
            TIER_LABELS[a.tier] || ""
          )} · Kap ${a.capacityPax} org</div>
              </div>
              <button type="button" class="btn-outline btn-sm" data-toggle-acc="${S.esc(
                dest.id
              )}|${S.esc(a.id)}">${a.isActive === false ? "Nonaktif" : "Aktif"}</button>
            </div>
            <div class="inv-controls-row">
              <div class="field-group">
                <label class="field-label">Tarif per Malam (Rp)</label>
                <div style="display:flex;gap:6px;min-width:0;">
                  <input class="field-input mono-data" style="min-width:0;flex:1;" type="number" min="50000" step="5000" value="${a.pricePerNight}" id="price-acc-${S.esc(
            a.id
          )}" />
                  <button type="button" class="btn-primary btn-sm" data-save-acc-price="${S.esc(
                    dest.id
                  )}|${S.esc(a.id)}">Simpan</button>
                </div>
              </div>
              <div class="field-group">
                <span class="field-label">Stok Kamar</span>
                <div class="stepper-inline" style="justify-content:space-between;width:100%;">
                  <button type="button" class="step-btn" data-step-acc="${S.esc(dest.id)}|${S.esc(a.id)}|-1">-</button>
                  <span class="mono-data" style="font-weight:700;">${a.availableStock} kamar</span>
                  <button type="button" class="step-btn" data-step-acc="${S.esc(dest.id)}|${S.esc(a.id)}|1">+</button>
                </div>
              </div>
            </div>
          </article>`);
        }
      } else {
        for (const t of dest.transports) {
          const dist = E.haversineKm(dest.lat, dest.lng, t.lat, t.lng);
          cards.push(`
          <article class="inv-card ${t.isActive === false ? "is-inactive" : ""}">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">
              <div>
                <span class="mini-tag teal">${S.esc(dest.name)} · ${dist.toFixed(2)} km</span>
                <h3 style="margin:6px 0 2px;font-family:var(--font-display);font-size:16px;">${S.esc(t.modelName)}</h3>
                <div class="field-hint">${S.esc(
            VEHICLE_LABELS[t.vehicleType] || ""
          )} · ${S.esc(SCHEME_LABELS[t.rentalScheme] || "")} · ${S.esc(t.hubName)}</div>
              </div>
              <button type="button" class="btn-outline btn-sm" data-toggle-trans="${S.esc(
                dest.id
              )}|${S.esc(t.id)}">${t.isActive === false ? "Nonaktif" : "Aktif"}</button>
            </div>
            <div class="inv-controls-row">
              <div class="field-group">
                <label class="field-label">Tarif per Hari (Rp)</label>
                <div style="display:flex;gap:6px;min-width:0;">
                  <input class="field-input mono-data" style="min-width:0;flex:1;" type="number" min="50000" step="5000" value="${t.pricePerDay}" id="price-trans-${S.esc(
            t.id
          )}" />
                  <button type="button" class="btn-primary btn-sm" data-save-trans-price="${S.esc(
                    dest.id
                  )}|${S.esc(t.id)}">Simpan</button>
                </div>
              </div>
              <div class="field-group">
                <span class="field-label">Unit Armada</span>
                <div class="stepper-inline" style="justify-content:space-between;width:100%;">
                  <button type="button" class="step-btn" data-step-trans="${S.esc(dest.id)}|${S.esc(t.id)}|-1">-</button>
                  <span class="mono-data" style="font-weight:700;">${t.availableUnits} unit</span>
                  <button type="button" class="step-btn" data-step-trans="${S.esc(dest.id)}|${S.esc(t.id)}|1">+</button>
                </div>
              </div>
            </div>
          </article>`);
        }
      }
    }

    els.inventoryGrid.innerHTML = cards.join("");
    bindCardActions();
  }

  function bindCardActions() {
    els.inventoryGrid.querySelectorAll("[data-step-acc]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const [destId, accId, deltaStr] = btn.getAttribute("data-step-acc").split("|");
        const dest = state.destinations.find((d) => d.id === destId);
        const acc = dest?.accommodations.find((a) => a.id === accId);
        if (!acc) return;
        const nextStock = Math.max(0, acc.availableStock + Number(deltaStr));
        acc.availableStock = nextStock;
        const updated = await S.updateAccommodationInventory(destId, accId, {
          availableStock: nextStock,
        });
        if (updated) state.destinations = updated;
        renderKpis();
        renderInventoryGrid();
      });
    });

    els.inventoryGrid.querySelectorAll("[data-save-acc-price]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const [destId, accId] = btn.getAttribute("data-save-acc-price").split("|");
        const input = document.getElementById(`price-acc-${accId}`);
        const price = Math.max(50000, Number(input?.value) || 0);
        const dest = state.destinations.find((d) => d.id === destId);
        const acc = dest?.accommodations.find((a) => a.id === accId);
        if (acc) acc.pricePerNight = price;
        const updated = await S.updateAccommodationInventory(destId, accId, {
          pricePerNight: price,
        });
        if (updated) state.destinations = updated;
        showToast("Tarif penginapan diperbarui.");
      });
    });

    els.inventoryGrid.querySelectorAll("[data-toggle-acc]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const [destId, accId] = btn.getAttribute("data-toggle-acc").split("|");
        const dest = state.destinations.find((d) => d.id === destId);
        const acc = dest?.accommodations.find((a) => a.id === accId);
        if (!acc) return;
        acc.isActive = acc.isActive === false;
        const updated = await S.updateAccommodationInventory(destId, accId, {
          isActive: acc.isActive,
        });
        if (updated) state.destinations = updated;
        renderKpis();
        renderInventoryGrid();
      });
    });

    els.inventoryGrid.querySelectorAll("[data-step-trans]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const [destId, transId, deltaStr] = btn.getAttribute("data-step-trans").split("|");
        const dest = state.destinations.find((d) => d.id === destId);
        const trans = dest?.transports.find((t) => t.id === transId);
        if (!trans) return;
        const nextUnits = Math.max(0, trans.availableUnits + Number(deltaStr));
        trans.availableUnits = nextUnits;
        const updated = await S.updateTransportInventory(destId, transId, {
          availableUnits: nextUnits,
        });
        if (updated) state.destinations = updated;
        renderKpis();
        renderInventoryGrid();
      });
    });

    els.inventoryGrid.querySelectorAll("[data-save-trans-price]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const [destId, transId] = btn.getAttribute("data-save-trans-price").split("|");
        const input = document.getElementById(`price-trans-${transId}`);
        const price = Math.max(50000, Number(input?.value) || 0);
        const dest = state.destinations.find((d) => d.id === destId);
        const trans = dest?.transports.find((t) => t.id === transId);
        if (trans) trans.pricePerDay = price;
        const updated = await S.updateTransportInventory(destId, transId, {
          pricePerDay: price,
        });
        if (updated) state.destinations = updated;
        showToast("Tarif armada diperbarui.");
      });
    });

    els.inventoryGrid.querySelectorAll("[data-toggle-trans]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const [destId, transId] = btn.getAttribute("data-toggle-trans").split("|");
        const dest = state.destinations.find((d) => d.id === destId);
        const trans = dest?.transports.find((t) => t.id === transId);
        if (!trans) return;
        trans.isActive = trans.isActive === false;
        const updated = await S.updateTransportInventory(destId, transId, {
          isActive: trans.isActive,
        });
        if (updated) state.destinations = updated;
        renderKpis();
        renderInventoryGrid();
      });
    });
  }

  function renderSavedDialog() {
    S.renderSavedTripsModal({
      dialog: els.savedDialog,
      listEl: els.savedList,
      undoBar: els.savedUndoBar,
      savedTrips: state.savedTrips,
      onUpdateTrips: (next) => {
        state.savedTrips = next;
        renderKpis();
        renderSavedDialog();
      },
    });
  }

  async function init() {
    const catalog = await S.loadCatalogState();
    state.destinations = catalog.destinations;
    state.savedTrips = catalog.savedTrips;
    state.aiItineraries = catalog.aiItineraries || [];

    renderKpis();
    renderSelectors();
    syncAddFormFields();
    renderInventoryGrid();

    els.mitraDestFilter.addEventListener("change", () => {
      state.destFilter = els.mitraDestFilter.value;
      renderInventoryGrid();
    });

    els.inventoryTabGroup.querySelectorAll("[data-inv-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeTab = btn.getAttribute("data-inv-tab");
        els.inventoryTabGroup.querySelectorAll("[data-inv-tab]").forEach((b) => {
          b.classList.toggle("active", b === btn);
        });
        renderInventoryGrid();
      });
    });

    els.toggleAddPanelBtn.addEventListener("click", () => {
      state.addPanelOpen = !state.addPanelOpen;
      S.setCollapsibleState(els.addItemPanel, state.addPanelOpen, els.toggleAddPanelBtn);
    });

    els.addKindSelect.addEventListener("change", syncAddFormFields);

    els.addItemForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const kind = els.addKindSelect.value;
      const destId = els.addDestSelect.value;
      const nameVal = els.addNameInput.value.trim();
      const subVal = els.addSubSelect.value;
      const capVal = Number(els.addCapInput.value) || 2;
      const priceVal = Number(els.addPriceInput.value) || 480000;
      const distVal = Number(els.addDistInput.value) || 1.1;

      const payload =
        kind === "accommodation"
          ? {
              name: nameVal,
              roomName: "Kamar Mitra Baru",
              tier: subVal,
              capacityPax: capVal,
              pricePerNight: priceVal,
              distanceOffsetKm: distVal,
            }
          : {
              modelName: nameVal,
              vehicleType: subVal,
              hubName: "Titik Jemput Mitra",
              capacityPassengers: capVal,
              pricePerDay: priceVal,
              distanceOffsetKm: distVal,
            };

      try {
        const nextDests = await S.createInventoryItem(kind, destId, payload);
        if (Array.isArray(nextDests)) state.destinations = nextDests;
        state.activeTab = kind;
        els.inventoryTabGroup.querySelectorAll("[data-inv-tab]").forEach((b) => {
          b.classList.toggle("active", b.getAttribute("data-inv-tab") === kind);
        });
        els.addNameInput.value = "";
        state.addPanelOpen = false;
        S.setCollapsibleState(els.addItemPanel, false, els.toggleAddPanelBtn);
        renderKpis();
        renderInventoryGrid();
        showToast("Komponen baru berhasil ditambahkan ke katalog.");
      } catch (err) {
        showToast(err.message);
      }
    });

    els.resetInventoryBtn.addEventListener("click", async () => {
      state.destinations = await S.resetInventory();
      renderKpis();
      renderSelectors();
      renderInventoryGrid();
      showToast("Katalog inventori dikembalikan ke set awal.");
    });

    els.openSavedBtn.addEventListener("click", async () => {
      els.savedUndoBar.classList.add("hidden");
      const latest = await S.loadCatalogState();
      state.savedTrips = latest.savedTrips;
      state.aiItineraries = latest.aiItineraries || [];
      renderKpis();
      renderSavedDialog();
      if (!els.savedDialog.open) els.savedDialog.showModal();
    });
    els.closeSavedBtn.addEventListener("click", () => S.closeTopLayer(els.savedDialog));
    S.attachDialogLightDismiss(els.savedDialog);
  }

  init();
})();
