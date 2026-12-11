/**
 * Módulo de Lista de Favoritos (persistencia en localStorage,
 * sincronización con Google Sheets y sección "Mis favoritos").
 */
const FavoritesModule = (() => {
  const STORAGE_KEY = "baby_store_favorites_v1";
  let favoriteIds = loadFromStorage();
  let latestActiveProducts = [];
  let hasCatalogSynced = false;

  function loadFromStorage() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      const parsed = saved ? JSON.parse(saved) : [];
      if (!Array.isArray(parsed)) return [];
      return Array.from(
        new Set(parsed.map((id) => String(id || "").trim()).filter(Boolean))
      );
    } catch {
      return [];
    }
  }

  function saveToStorage() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(favoriteIds));
    } catch {
      // Ignorar si localStorage no está disponible
    }
  }

  function isFavorite(productId) {
    return favoriteIds.includes(String(productId || "").trim());
  }

  function getCount() {
    return favoriteIds.length;
  }

  function updateCounter() {
    const countEl = document.getElementById("favorites-count");
    if (countEl) {
      countEl.textContent = String(favoriteIds.length);
    }
  }

  function createHeartSvg(filled) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", "18");
    svg.setAttribute("height", "18");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("fill", filled ? "currentColor" : "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");

    const path = document.createElementNS(ns, "path");
    path.setAttribute(
      "d",
      "M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"
    );
    svg.appendChild(path);
    return svg;
  }

  /**
   * Sincroniza el estado visual de todos los botones de corazón en el catálogo.
   */
  function syncHeartButtons() {
    document.querySelectorAll(".favorite-btn[data-product-id]").forEach((btn) => {
      const id = btn.dataset.productId;
      const active = isFavorite(id);
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
      btn.setAttribute(
        "aria-label",
        active ? "Quitar de favoritos" : "Agregar a favoritos"
      );
      btn.innerHTML = "";
      btn.appendChild(createHeartSvg(active));
    });
  }

  function toggle(product) {
    if (!product || !product.id) return;
    const id = String(product.id).trim();
    if (!id) return;

    if (isFavorite(id)) {
      favoriteIds = favoriteIds.filter((entry) => entry !== id);
      saveToStorage();
      updateCounter();
      syncHeartButtons();
      renderSection();
      CartModule.showToast("info", "Eliminado de favoritos", product.nombre);
    } else {
      favoriteIds.push(id);
      saveToStorage();
      updateCounter();
      syncHeartButtons();
      renderSection();
      CartModule.showToast("success", "Agregado a favoritos", product.nombre);
    }
  }

  function remove(productId) {
    const id = String(productId || "").trim();
    const product = latestActiveProducts.find((p) => p.id === id);
    favoriteIds = favoriteIds.filter((entry) => entry !== id);
    saveToStorage();
    updateCounter();
    syncHeartButtons();
    renderSection();
    CartModule.showToast(
      "info",
      "Eliminado de favoritos",
      (product && product.nombre) || ""
    );
  }

  /**
   * Sincroniza los favoritos guardados con los productos vigentes de Google Sheets.
   * Si un producto dejó de existir o ya no está disponible, se elimina automáticamente.
   * @param {Object[]} activeProducts
   */
  function syncWithCatalog(activeProducts) {
    hasCatalogSynced = true;
    latestActiveProducts = Array.isArray(activeProducts) ? activeProducts : [];
    const activeIds = new Set(latestActiveProducts.map((p) => p.id));

    const previousLength = favoriteIds.length;
    favoriteIds = favoriteIds.filter((id) => activeIds.has(id));
    if (favoriteIds.length !== previousLength) {
      saveToStorage();
    }

    updateCounter();
    syncHeartButtons();
    renderSection();
  }

  /**
   * Renderiza la sección independiente "Mis favoritos".
   */
  function renderSection() {
    const gridEl = document.getElementById("favorites-grid");
    const emptyEl = document.getElementById("favorites-empty");
    const summaryEl = document.getElementById("favorites-summary");
    if (!gridEl || !emptyEl) return;

    if (!hasCatalogSynced && favoriteIds.length > 0) {
      if (summaryEl) {
        summaryEl.textContent = "Cargando tus favoritos...";
      }
      gridEl.hidden = true;
      emptyEl.hidden = true;
      return;
    }

    const favoriteProducts = latestActiveProducts.filter((p) => isFavorite(p.id));

    if (summaryEl) {
      summaryEl.textContent =
        favoriteProducts.length === 1
          ? "1 producto guardado"
          : `${favoriteProducts.length} productos guardados`;
    }

    gridEl.innerHTML = "";
    if (favoriteProducts.length === 0) {
      gridEl.hidden = true;
      emptyEl.hidden = false;
      return;
    }

    emptyEl.hidden = true;
    ProductsModule.renderGrid(favoriteProducts, gridEl, (product, qty) => {
      CartModule.addItem(product, qty);
    });
  }

  function init() {
    updateCounter();
    renderSection();
  }

  return {
    init,
    isFavorite,
    getCount,
    toggle,
    remove,
    syncWithCatalog,
    syncHeartButtons,
    createHeartSvg,
    renderSection,
  };
})();
