/**
 * Punto de entrada compartido de BABY-STORE-WEB (Inicio, Catálogo y Favoritos).
 * Carga productos directamente desde el CSV público de Google Sheets,
 * sincroniza carrito y favoritos, y activa únicamente los controles presentes en cada página.
 */
(() => {
  const state = {
    allProducts: [],
    activeProducts: [],
    detectedHeaders: [],
    missingHeaders: [],
    selectedCategory: "Todos",
    searchQuery: "",
    isLoading: false,
  };

  const dom = {
    grid: document.getElementById("products-grid"),
    status: document.getElementById("catalog-status"),
    summary: document.getElementById("catalog-summary"),
    searchForm: document.getElementById("header-search-form"),
    searchInput: document.getElementById("search-input"),
    categoryFilters: document.getElementById("category-filters"),
    refreshBtn: document.getElementById("refresh-btn"),
    favoritesStatus: document.getElementById("favorites-status"),
    yearSpan: document.getElementById("current-year"),
  };

  const isCatalogPage = Boolean(dom.grid);
  const isFavoritesPage = Boolean(document.getElementById("favorites-grid"));
  const isHomePage = Boolean(document.getElementById("home-page"));

  /**
   * Normaliza texto para comparar categorías provenientes de URL sin tildes ni mayúsculas.
   * @param {string} value
   * @returns {string}
   */
  function normalizeCategoryParam(value) {
    return String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .toLowerCase();
  }

  /**
   * Lee los filtros iniciales desde ?q= y ?categoria= (solo en catálogo).
   */
  function hydrateFiltersFromUrl() {
    if (!isCatalogPage) return;
    try {
      const params = new URLSearchParams(window.location.search);

      const initialQuery = (params.get("q") || "").trim();
      if (initialQuery && dom.searchInput) {
        state.searchQuery = initialQuery;
        dom.searchInput.value = initialQuery;
      }

      const rawCategory = (params.get("categoria") || "").trim();
      if (rawCategory && Array.isArray(BABY_STORE_CONFIG.CATEGORIES)) {
        const normalizedTarget = normalizeCategoryParam(rawCategory);
        const matched = BABY_STORE_CONFIG.CATEGORIES.find(
          (cat) => normalizeCategoryParam(cat) === normalizedTarget
        );
        if (matched) {
          state.selectedCategory = matched;
          if (dom.categoryFilters) {
            dom.categoryFilters.querySelectorAll(".filter-chip").forEach((btn) => {
              const isActive = (btn.dataset.category || "") === matched;
              btn.classList.toggle("active", isActive);
              btn.setAttribute("aria-selected", String(isActive));
            });
          }
        }
      }
    } catch {
      // Ignorar si URLSearchParams no está disponible
    }
  }

  /**
   * Aplica los filtros de categoría y búsqueda por nombre sobre productos activos.
   */
  function applyFiltersAndRender() {
    if (!isCatalogPage || !dom.grid) return;

    if (state.activeProducts.length === 0) {
      dom.grid.hidden = true;
      return;
    }

    const filtered = ProductsModule.filterProducts(state.activeProducts, {
      category: state.selectedCategory,
      query: state.searchQuery,
    });

    if (filtered.length === 0) {
      dom.grid.hidden = true;
      if (dom.summary) dom.summary.textContent = "0 productos";
      if (dom.status) {
        ProductsModule.showStatus(
          dom.status,
          "empty",
          "No encontramos prendas con ese filtro",
          "Prueba con otro nombre de producto o selecciona otra categoría."
        );
      }
      return;
    }

    if (dom.status) ProductsModule.showStatus(dom.status, "hidden");
    if (dom.summary) {
      dom.summary.textContent =
        filtered.length === 1 ? "1 producto" : `${filtered.length} productos`;
    }
    ProductsModule.renderGrid(filtered, dom.grid, (product, qty) => {
      CartModule.addItem(product, qty);
    });
  }

  /**
   * Carga los productos directamente desde el CSV público de Google Sheets.
   * @param {{ bustCache?: boolean, showUpdatedToast?: boolean }} [options]
   */
  async function loadCatalog(options = {}) {
    if (state.isLoading) return;
    state.isLoading = true;
    if (dom.refreshBtn) dom.refreshBtn.disabled = true;

    if (isCatalogPage) {
      if (dom.grid) dom.grid.hidden = true;
      if (dom.summary) dom.summary.textContent = "Conectando con Google Sheets...";
      if (dom.status) {
        ProductsModule.showStatus(
          dom.status,
          "loading",
          "Cargando catálogo...",
          "Obteniendo los productos actualizados desde Google Sheets."
        );
      }
    } else if (isFavoritesPage && dom.favoritesStatus) {
      ProductsModule.showStatus(
        dom.favoritesStatus,
        "loading",
        "Sincronizando favoritos...",
        "Verificando disponibilidad y precios actuales."
      );
    }

    try {
      const dataResult = await SheetsService.fetchProductsCSV(
        BABY_STORE_CONFIG.SHEETS_CSV_URL,
        options
      );

      const { headers, records, isEmpty } = dataResult;

      state.detectedHeaders = headers;
      const headerCheck = SheetsService.validateHeaders(
        headers,
        BABY_STORE_CONFIG.EXPECTED_HEADERS
      );
      state.missingHeaders = headerCheck.missing;

      if (headers.length > 0 && !headerCheck.valid) {
        console.warn(
          "ABI STORE: Faltan columnas esperadas en Google Sheets:",
          headerCheck.missing
        );
      }

      if (isFavoritesPage && dom.favoritesStatus) {
        ProductsModule.showStatus(dom.favoritesStatus, "hidden");
      }

      if (isEmpty) {
        state.allProducts = [];
        state.activeProducts = [];
        if (typeof FavoritesModule !== "undefined") {
          FavoritesModule.syncWithCatalog([]);
        }
        if (isHomePage && typeof HomeModule !== "undefined" && typeof HomeModule.render === "function") {
          HomeModule.render([]);
        }
        if (isCatalogPage) {
          if (dom.summary) dom.summary.textContent = "0 productos";
          if (dom.status) {
            ProductsModule.showStatus(
              dom.status,
              "empty",
              "No hay productos disponibles en este momento",
              headers.length === 0
                ? "La hoja de cálculo conectada aún no tiene encabezados ni registros publicados."
                : "La hoja de cálculo tiene encabezados configurados, pero aún no contiene productos."
            );
          }
        }
        return;
      }

      const columnMap = ProductsModule.detectColumnMapping(headers);
      state.allProducts = records.map((record, index) =>
        ProductsModule.mapRecordToProduct(record, index, columnMap)
      );
      if (typeof ProductsModule.markBestSellers === "function") {
        ProductsModule.markBestSellers(state.allProducts);
      }
      state.activeProducts = ProductsModule.filterActiveProducts(state.allProducts);

      if (typeof CartModule !== "undefined") {
        CartModule.syncWithCatalog(state.activeProducts);
      }
      if (typeof FavoritesModule !== "undefined") {
        FavoritesModule.syncWithCatalog(state.activeProducts);
      }
      if (isHomePage && typeof HomeModule !== "undefined" && typeof HomeModule.render === "function") {
        HomeModule.render(state.activeProducts);
      }

      if (isCatalogPage) {
        if (state.activeProducts.length === 0) {
          if (dom.summary) dom.summary.textContent = "0 productos";
          if (dom.status) {
            ProductsModule.showStatus(
              dom.status,
              "empty",
              "No hay productos disponibles para mostrar",
              "Verifica que la columna Estado tenga el valor Disponible en los productos que deseas publicar."
            );
          }
          return;
        }

        applyFiltersAndRender();
      }

      if (options.showUpdatedToast && typeof CartModule !== "undefined") {
        CartModule.showToast("info", "Tu inventario se ha actualizado correctamente.");
      }
    } catch (error) {
      state.allProducts = [];
      state.activeProducts = [];
      if (isHomePage && typeof HomeModule !== "undefined" && typeof HomeModule.render === "function") {
        HomeModule.render([]);
      }

      if (isCatalogPage) {
        if (dom.summary) dom.summary.textContent = "Error de conexión";
        if (dom.status) {
          ProductsModule.showStatus(
            dom.status,
            "error",
            "No se pudo cargar el catálogo",
            error.message || "Ocurrió un error inesperado al consultar Google Sheets."
          );
        }
      } else if (isFavoritesPage && dom.favoritesStatus) {
        ProductsModule.showStatus(
          dom.favoritesStatus,
          "error",
          "No se pudieron cargar tus favoritos",
          error.message || "Verifica tu conexión e inténtalo nuevamente."
        );
      }
    } finally {
      state.isLoading = false;
      if (dom.refreshBtn) dom.refreshBtn.disabled = false;
    }
  }

  /**
   * Actualiza el catálogo consultando nuevamente Google Sheets sin caché.
   * @param {Object} [options]
   * @returns {Promise<void>}
   */
  function refreshCatalog(options = {}) {
    return loadCatalog({ bustCache: true, ...options });
  }

  /**
   * Registra los eventos presentes en la página actual.
   */
  function bindEvents() {
    if (dom.categoryFilters && isCatalogPage) {
      dom.categoryFilters.addEventListener("click", (event) => {
        const chip = event.target.closest(".filter-chip");
        if (!chip) return;

        const category = chip.dataset.category || "Todos";
        state.selectedCategory = category;

        dom.categoryFilters.querySelectorAll(".filter-chip").forEach((btn) => {
          const isActive = btn === chip;
          btn.classList.toggle("active", isActive);
          btn.setAttribute("aria-selected", String(isActive));
        });

        applyFiltersAndRender();
      });
    }

    if (dom.searchInput) {
      if (isCatalogPage) {
        dom.searchInput.addEventListener("input", (event) => {
          state.searchQuery = event.target.value || "";
          applyFiltersAndRender();
        });
      }
    }

    if (dom.searchForm) {
      dom.searchForm.addEventListener("submit", (event) => {
        event.preventDefault();
        const term = String(dom.searchInput?.value || "").trim();

        if (isCatalogPage) {
          state.searchQuery = term;
          applyFiltersAndRender();
          dom.grid?.scrollIntoView({ behavior: "smooth", block: "start" });
          return;
        }

        const basePath =
          typeof ProductsModule !== "undefined" &&
          typeof ProductsModule.getSiteBasePath === "function"
            ? ProductsModule.getSiteBasePath()
            : "";
        const targetUrl = term
          ? `${basePath}catalogo/?q=${encodeURIComponent(term)}`
          : `${basePath}catalogo/`;
        window.location.href = targetUrl;
      });
    }

    if (dom.refreshBtn && isCatalogPage) {
      dom.refreshBtn.addEventListener("click", () => {
        refreshCatalog({ showUpdatedToast: true });
      });
    }
  }

  /**
   * Inicializa la aplicación cuando el DOM está listo.
   */
  function init() {
    if (dom.yearSpan) {
      dom.yearSpan.textContent = String(new Date().getFullYear());
    }
    if (typeof CartModule !== "undefined") {
      CartModule.initDrawerControls();
    }
    if (typeof FavoritesModule !== "undefined") {
      FavoritesModule.init();
    }
    hydrateFiltersFromUrl();
    bindEvents();

    // En inicio, catálogo y favoritos cargamos el CSV una sola vez para sincronizar productos, carrito y favoritos
    const shouldLoadCsv =
      isCatalogPage ||
      isFavoritesPage ||
      isHomePage ||
      (typeof CartModule !== "undefined" && CartModule.getItems().length > 0) ||
      (typeof FavoritesModule !== "undefined" && FavoritesModule.getCount() > 0);

    if (shouldLoadCsv) {
      loadCatalog();
    }
  }

  // Exponer API pública para actualización y diagnóstico en navegador
  window.BabyStoreApp = {
    refreshCatalog,
    getState: () => ({ ...state }),
  };

  document.addEventListener("DOMContentLoaded", init);
})();
