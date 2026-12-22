(function (root) {
  "use strict";

  const { INITIAL_DESTINATIONS, SPK_PROFILES } = root.NusantaraCustomData;
  const engine = root.NusantaraCustomEngine;
  const aiService = root.NusantaraAiService;

  const LS_DEST_KEY = "ng_s7_destinations_v1";
  const LS_TRIPS_KEY = "ng_s7_custom_trips_v1";
  const LS_AI_KEY = "ng_s7_ai_itineraries_v1";

  function rp(num) {
    return "Rp " + Math.round(Number(num) || 0).toLocaleString("id-ID");
  }

  function km(val) {
    return (Number(val) || 0).toFixed(2).replace(".", ",") + " km";
  }

  function esc(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function clone(obj) {
    return structuredClone(obj);
  }

  let supportsDisplayTransition;
  function canTransitionDisplay() {
    if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
    if (!window.CSS?.supports?.("transition-behavior", "allow-discrete") || !document.body) {
      return false;
    }
    const probe = document.createElement("div");
    probe.style.cssText = "transition: display 1s allow-discrete !important; display: block;";
    document.body.appendChild(probe);
    getComputedStyle(probe).display;
    probe.style.display = "none";
    supportsDisplayTransition = getComputedStyle(probe).display === "block";
    probe.remove();
    return supportsDisplayTransition;
  }

  function supportsTopLayerExit() {
    return Boolean(window.CSS?.supports?.("overlay", "auto") && canTransitionDisplay());
  }

  async function closeTopLayer(element) {
    if (!element) return;
    if (typeof element.close === "function" && !element.open) return;

    if (!supportsTopLayerExit()) {
      element.setAttribute("data-closing", "");
      const animations = element.getAnimations ? element.getAnimations({ subtree: true }) : [];
      if (animations.length > 0) {
        await Promise.race([
          Promise.allSettled(animations.map((a) => a.finished)),
          new Promise((r) => setTimeout(r, 420)),
        ]);
      }
      if (!element.hasAttribute("data-closing")) return;
      element.removeAttribute("data-closing");
    }

    if (typeof element.close === "function" && element.open) {
      element.close();
    } else if (typeof element.hidePopover === "function") {
      element.hidePopover();
    }
  }

  function runViewTransition(updateFn) {
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    if (!document.startViewTransition || reduceMotion) {
      updateFn();
      return;
    }
    document.documentElement.classList.add("vt-list-only");
    const vt = document.startViewTransition(() => {
      updateFn();
    });
    vt.updateCallbackDone?.catch(() => {});
    vt.ready?.catch(() => {});
    vt.finished
      ?.catch(() => {})
      .finally(() => {
        document.documentElement.classList.remove("vt-list-only");
      });
  }

  window.addEventListener("pageswap", (event) => {
    event.viewTransition?.updateCallbackDone?.catch(() => {});
    event.viewTransition?.ready?.catch(() => {});
    event.viewTransition?.finished?.catch(() => {});
  });

  window.addEventListener("pagereveal", (event) => {
    event.viewTransition?.updateCallbackDone?.catch(() => {});
    event.viewTransition?.ready?.catch(() => {});
    event.viewTransition?.finished?.catch(() => {});
  });

  function setCollapsibleState(el, isOpen, triggerBtn) {
    if (!el) return;
    if (triggerBtn) {
      triggerBtn.setAttribute("aria-expanded", String(isOpen));
    }
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    if (isOpen) {
      el.classList.remove("hidden");
      el.setAttribute("aria-hidden", "false");
      if (!reduceMotion) void el.offsetHeight;
      el.classList.add("is-open");
    } else {
      el.classList.remove("is-open");
      el.setAttribute("aria-hidden", "true");
      if (reduceMotion) {
        el.classList.add("hidden");
        return;
      }
      const transitions = el.getAnimations
        ? el.getAnimations().filter((anim) => anim instanceof CSSTransition)
        : [];
      if (!transitions.length) {
        el.classList.add("hidden");
        return;
      }
      Promise.allSettled(transitions.map((t) => t.finished)).then(() => {
        if (!el.classList.contains("is-open")) {
          el.classList.add("hidden");
        }
      });
    }
  }

  function attachDialogLightDismiss(dialog) {
    if (!dialog) return;

    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      closeTopLayer(dialog);
    });

    const outside = (e) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    dialog.addEventListener("pointerdown", (e) => {
      pressedOutside = outside(e);
    });
    dialog.addEventListener("pointerup", (e) => {
      if (pressedOutside && outside(e)) {
        closeTopLayer(dialog);
      }
    });
  }

  function positionPopoverNearTrigger(popover, trigger) {
    if (!popover || !trigger) return;
    const rect = trigger.getBoundingClientRect();
    const popWidth = Math.min(310, window.innerWidth - 24);
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - popWidth - 12));
    const top = Math.min(rect.bottom + 8, window.innerHeight - 170);
    popover.style.position = "fixed";
    popover.style.top = `${Math.round(top)}px`;
    popover.style.left = `${Math.round(left)}px`;
    popover.style.margin = "0";
  }

  function initAnchoredPopovers() {
    const supportsPopover = Object.hasOwn(HTMLElement.prototype, "popover");
    const supportsAnchorArea = Boolean(window.CSS?.supports?.("position-area: bottom"));

    document.querySelectorAll("[popover]").forEach((popover) => {
      const id = popover.id;
      const trigger = id ? document.querySelector(`[popovertarget="${CSS.escape(id)}"]`) : null;

      if (supportsPopover) {
        if (!supportsAnchorArea && trigger) {
          popover.addEventListener("beforetoggle", (e) => {
            if (e.newState === "open") {
              requestAnimationFrame(() => positionPopoverNearTrigger(popover, trigger));
            }
          });
        }
      } else if (trigger) {
        trigger.addEventListener("click", () => {
          const isOpen = popover.classList.toggle(":popover-open");
          if (isOpen) positionPopoverNearTrigger(popover, trigger);
        });
        document.addEventListener("keydown", (e) => {
          if (e.key === "Escape") popover.classList.remove(":popover-open");
        });
      }
    });
  }

  async function loadCatalogState() {
    let destinations = clone(INITIAL_DESTINATIONS);
    let savedTrips = [];
    let aiItineraries = [];
    try {
      const cachedDest = localStorage.getItem(LS_DEST_KEY);
      if (cachedDest) destinations = JSON.parse(cachedDest);
      const cachedTrips = localStorage.getItem(LS_TRIPS_KEY);
      if (cachedTrips) savedTrips = JSON.parse(cachedTrips);
      const cachedAi = localStorage.getItem(LS_AI_KEY);
      if (cachedAi) aiItineraries = JSON.parse(cachedAi);
    } catch {
      destinations = clone(INITIAL_DESTINATIONS);
      savedTrips = [];
      aiItineraries = [];
    }

    if (location.protocol.startsWith("http")) {
      try {
        const res = await fetch("/api/catalog");
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.destinations) && data.destinations.length) {
            destinations = data.destinations;
            localStorage.setItem(LS_DEST_KEY, JSON.stringify(destinations));
          }
          if (Array.isArray(data.savedTrips)) {
            savedTrips = data.savedTrips;
            localStorage.setItem(LS_TRIPS_KEY, JSON.stringify(savedTrips));
          }
          if (Array.isArray(data.aiItineraries)) {
            aiItineraries = data.aiItineraries;
            localStorage.setItem(LS_AI_KEY, JSON.stringify(aiItineraries));
          }
        }
      } catch {
        // Fallback offline localStorage
      }
    }
    return { destinations, savedTrips, aiItineraries, profiles: SPK_PROFILES };
  }

  async function requestAiItinerary(payload, localContext) {
    if (location.protocol.startsWith("http")) {
      try {
        const res = await fetch("/api/ai-itinerary", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Gagal menyusun rencana perjalanan AI");
        return data;
      } catch (err) {
        if (!(err instanceof TypeError)) {
          throw err;
        }
      }
    }

    // Fallback offline murni di browser memakai UMD service
    const dest = localContext.destination;
    const ranking = localContext.ranking;
    if (!ranking || !ranking.evaluations || !ranking.evaluations.length) {
      throw new Error("Tidak ada kombinasi paket tur yang memenuhi filter radius atau stok.");
    }
    const topPackages = ranking.evaluations.slice(0, 3).map(aiService.summarizePackageForAi);
    const plan = aiService.buildFallbackItinerary({
      dest,
      days: payload.days,
      pax: payload.pax,
      topPackages,
      travelStyle: payload.travelStyle || "",
    });
    return {
      itineraryId: "local-ai-" + Date.now(),
      source: "fallback-local",
      destination: { id: dest.id, name: dest.name, region: dest.region },
      profileLabel: ranking.profileLabel,
      spearmanRho: ranking.spearmanRho,
      itinerary: plan,
      recommendedPackages: topPackages,
    };
  }

  async function saveCustomTrip(payload, fallbackPlan) {
    let savedTrips;
    let plan = fallbackPlan;
    if (location.protocol.startsWith("http")) {
      try {
        const res = await fetch("/api/custom-trips", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Gagal menyimpan paket kustom");
        }
        plan = data.trip || plan;
        savedTrips = data.savedTrips;
      } catch (err) {
        if (!(err instanceof TypeError)) {
          throw err;
        }
      }
    }

    if (!Array.isArray(savedTrips)) {
      let current = [];
      try {
        current = JSON.parse(localStorage.getItem(LS_TRIPS_KEY) || "[]");
      } catch {
        current = [];
      }
      savedTrips = [plan, ...current.filter((t) => t.id !== plan.id)];
    }
    localStorage.setItem(LS_TRIPS_KEY, JSON.stringify(savedTrips));
    return { plan, savedTrips };
  }

  async function bookAiPackageOneClick(payload, fallbackPlan) {
    let savedTrips;
    let plan = fallbackPlan;
    if (location.protocol.startsWith("http")) {
      try {
        const res = await fetch("/api/ai-one-click-booking", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Gagal memproses pemesanan 1 klik");
        }
        plan = data.trip || plan;
        savedTrips = data.savedTrips;
      } catch (err) {
        if (!(err instanceof TypeError)) {
          throw err;
        }
      }
    }

    if (!Array.isArray(savedTrips)) {
      let current = [];
      try {
        current = JSON.parse(localStorage.getItem(LS_TRIPS_KEY) || "[]");
      } catch {
        current = [];
      }
      savedTrips = [plan, ...current.filter((t) => t.id !== plan.id)];
    }
    localStorage.setItem(LS_TRIPS_KEY, JSON.stringify(savedTrips));
    return { plan, savedTrips };
  }

  async function deleteCustomTrip(id) {
    let current = [];
    try {
      current = JSON.parse(localStorage.getItem(LS_TRIPS_KEY) || "[]");
    } catch {
      current = [];
    }
    let next = current.filter((t) => t.id !== id);

    if (location.protocol.startsWith("http")) {
      try {
        const res = await fetch(`/api/custom-trips/${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.savedTrips)) next = data.savedTrips;
        }
      } catch {
        // Fallback offline
      }
    }
    localStorage.setItem(LS_TRIPS_KEY, JSON.stringify(next));
    return next;
  }

  async function updateAccommodationInventory(_destId, accId, patch) {
    if (location.protocol.startsWith("http")) {
      const res = await fetch(`/api/inventory/accommodations/${encodeURIComponent(accId)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.destinations)) {
          localStorage.setItem(LS_DEST_KEY, JSON.stringify(data.destinations));
          return data.destinations;
        }
      }
    }
    return null;
  }

  async function updateTransportInventory(_destId, transId, patch) {
    if (location.protocol.startsWith("http")) {
      const res = await fetch(`/api/inventory/transports/${encodeURIComponent(transId)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.destinations)) {
          localStorage.setItem(LS_DEST_KEY, JSON.stringify(data.destinations));
          return data.destinations;
        }
      }
    }
    return null;
  }

  async function createInventoryItem(kind, destId, payload) {
    const endpoint =
      kind === "accommodation"
        ? `/api/inventory/accommodation/${encodeURIComponent(destId)}`
        : `/api/inventory/transport/${encodeURIComponent(destId)}`;
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Gagal menambah item inventori");
    if (Array.isArray(data.destinations)) {
      localStorage.setItem(LS_DEST_KEY, JSON.stringify(data.destinations));
    }
    return data.destinations;
  }

  async function resetInventory() {
    const fresh = clone(INITIAL_DESTINATIONS);
    localStorage.setItem(LS_DEST_KEY, JSON.stringify(fresh));
    if (location.protocol.startsWith("http")) {
      try {
        const res = await fetch("/api/inventory/reset", { method: "POST" });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.destinations)) {
            localStorage.setItem(LS_DEST_KEY, JSON.stringify(data.destinations));
            return data.destinations;
          }
        }
      } catch {
        // Fallback offline
      }
    }
    return fresh;
  }

  function buildFallbackPlan({ destination, evalItem, days, pax, profileKey, aiMeta }) {
    const nowCode = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    return {
      id: "local-" + Date.now(),
      bookingCode: aiMeta ? `NG-AI-${nowCode}-${Math.floor(100 + Math.random() * 900)}` : undefined,
      isFromAi: Boolean(aiMeta),
      aiItineraryId: aiMeta?.itineraryId || null,
      aiItineraryTitle: aiMeta?.title || null,
      aiSource: aiMeta?.source || null,
      travelStyle: aiMeta?.travelStyle || "",
      destinationId: destination.id,
      destinationName: destination.name,
      accommodationId: evalItem.accommodation.id,
      accommodationName: evalItem.accommodation.name,
      roomName: evalItem.accommodation.roomName,
      transportId: evalItem.transport.id,
      transportModel: evalItem.transport.modelName,
      hubName: evalItem.transport.hubName,
      accommodationDistanceKm: evalItem.accommodationDistanceKm,
      transportDistanceKm: evalItem.transportDistanceKm,
      totalDistanceKm: evalItem.totalDistanceKm,
      estimatedTravelMinutes: evalItem.estimatedTravelMinutes,
      timeSavedMinutes: evalItem.timeSavedMinutes,
      pricing: evalItem.pricing,
      profileKey,
      sawScore: evalItem.sawScore,
      topsisScore: evalItem.topsisScore,
      matchScorePct: aiMeta?.matchScorePct || 0,
      createdAt: new Date().toISOString(),
    };
  }

  function renderSavedTripsModal({ dialog, listEl, undoBar, savedTrips, onUpdateTrips }) {
    if (!listEl) return;
    if (!savedTrips.length) {
      listEl.innerHTML =
        '<div class="empty-state">Belum ada paket atau pesanan 1 klik AI yang disimpan. Pilih rekomendasi lalu tekan <strong>Pesan 1 Klik</strong> atau <strong>Simpan</strong>.</div>';
      return;
    }

    listEl.innerHTML = savedTrips
      .map(
        (t) => `
      <article class="history-card">
        <div class="saved-head">
          <div>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <strong>${esc(t.destinationName)}</strong>
              ${t.isFromAi ? `<span class="mini-tag green mono-data">1-Klik AI${t.bookingCode ? " · " + esc(t.bookingCode) : ""}</span>` : ""}
            </div>
            ${t.aiItineraryTitle ? `<div class="saved-meta" style="color:var(--pine);font-weight:600;">${esc(t.aiItineraryTitle)}</div>` : ""}
            <div class="saved-meta">${t.pricing.days} Hari ${t.pricing.nights} Malam · ${t.pricing.pax} Wisatawan · Hemat ${rp(t.pricing.costSaved)}</div>
          </div>
          <span class="badge-score mono-data">${t.totalDistanceKm.toFixed(2)} km · ${t.estimatedTravelMinutes} mnt</span>
        </div>
        <div class="saved-parts">
          <div><strong>Menginap:</strong> ${esc(t.accommodationName)} (${esc(t.roomName)}, ${t.pricing.roomsNeeded} kamar)</div>
          <div><strong>Transportasi:</strong> ${esc(t.transportModel)} (${esc(t.hubName)}, ${t.pricing.vehiclesNeeded} unit)</div>
        </div>
        <div class="saved-foot">
          <div>
            <span class="saved-total mono-data">${rp(t.pricing.finalTotal)}</span>
            <span class="saved-save">Hemat ${t.timeSavedMinutes} menit perjalanan</span>
          </div>
          <div class="saved-actions">
            <a class="btn-outline btn-sm" href="builder.html?dest=${encodeURIComponent(t.destinationId)}&acc=${encodeURIComponent(t.accommodationId)}&trans=${encodeURIComponent(t.transportId)}&days=${t.pricing.days}&pax=${t.pricing.pax}${t.isFromAi ? "&autoAi=1" : ""}">Buka di Kustomisasi</a>
            <button type="button" class="btn-danger-outline" data-del-trip="${esc(t.id)}">Hapus</button>
          </div>
        </div>
      </article>`
      )
      .join("");

    let lastDeleted = null;
    listEl.querySelectorAll("[data-del-trip]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.getAttribute("data-del-trip");
        lastDeleted = savedTrips.find((x) => x.id === id) || null;
        const next = await deleteCustomTrip(id);
        onUpdateTrips(next);
        if (undoBar && lastDeleted) {
          undoBar.classList.remove("hidden");
          const msgEl = undoBar.querySelector("[data-undo-msg]");
          if (msgEl) msgEl.textContent = `Paket ${lastDeleted.destinationName} dihapus.`;
          const undoBtn = undoBar.querySelector("[data-undo-btn]");
          if (undoBtn) {
            undoBtn.onclick = async () => {
              undoBar.classList.add("hidden");
              const restored = lastDeleted.isFromAi
                ? await bookAiPackageOneClick(
                    {
                      id: lastDeleted.id,
                      bookingCode: lastDeleted.bookingCode,
                      destinationId: lastDeleted.destinationId,
                      accommodationId: lastDeleted.accommodationId,
                      transportId: lastDeleted.transportId,
                      days: lastDeleted.pricing.days,
                      pax: lastDeleted.pricing.pax,
                      profileKey: lastDeleted.profileKey,
                      aiItineraryId: lastDeleted.aiItineraryId,
                      aiItineraryTitle: lastDeleted.aiItineraryTitle,
                      aiSource: lastDeleted.aiSource,
                      travelStyle: lastDeleted.travelStyle,
                      sawScore: lastDeleted.sawScore,
                      topsisScore: lastDeleted.topsisScore,
                      matchScorePct: lastDeleted.matchScorePct,
                      createdAt: lastDeleted.createdAt,
                    },
                    lastDeleted
                  )
                : await saveCustomTrip(
                    {
                      id: lastDeleted.id,
                      destinationId: lastDeleted.destinationId,
                      accommodationId: lastDeleted.accommodationId,
                      transportId: lastDeleted.transportId,
                      days: lastDeleted.pricing.days,
                      pax: lastDeleted.pricing.pax,
                      profileKey: lastDeleted.profileKey,
                      sawScore: lastDeleted.sawScore,
                      topsisScore: lastDeleted.topsisScore,
                      createdAt: lastDeleted.createdAt,
                    },
                    lastDeleted
                  );
              onUpdateTrips(restored.savedTrips);
            };
          }
        }
      });
    });

    if (dialog && !dialog.open) {
      dialog.showModal();
    }
  }

  root.NusantaraShared = {
    rp,
    km,
    esc,
    clone,
    engine,
    aiService,
    closeTopLayer,
    runViewTransition,
    setCollapsibleState,
    attachDialogLightDismiss,
    initAnchoredPopovers,
    loadCatalogState,
    requestAiItinerary,
    saveCustomTrip,
    bookAiPackageOneClick,
    deleteCustomTrip,
    updateAccommodationInventory,
    updateTransportInventory,
    createInventoryItem,
    resetInventory,
    buildFallbackPlan,
    renderSavedTripsModal,
  };
})(window);
