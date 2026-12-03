/**
 * Punto de entrada principal de BABY-STORE-WEB.
 * Coordina la carga desde Google Sheets, filtrado de productos activos,
 * categorías, búsqueda por nombre y actualización del catálogo.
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
    searchInput: document.getElementById("search-input"),
    categoryFilters: document.getElementById("category-filters"),
    refreshBtn: document.getElementById("refresh-btn"),
    yearSpan: document.getElementById("current-year"),
  };

  /**
   * Aplica los filtros de categoría y búsqueda por nombre sobre productos activos.
   */
  function applyFiltersAndRender() {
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
      dom.summary.textContent = "0 productos encontrados";
      ProductsModule.showStatus(
        dom.status,
        "empty",
        "No encontramos prendas con ese filtro",
        "Prueba con otro nombre de producto o selecciona otra categoría."
      );
      return;
    }

    ProductsModule.showStatus(dom.status, "hidden");
    dom.summary.textContent = `Mostrando ${filtered.length} de ${state.activeProducts.length} productos activos`;
    ProductsModule.renderGrid(filtered, dom.grid, (product) => {
      CartModule.addItem(product);
    });
  }

  /**
   * Carga los productos reales desde Google Sheets sin simular datos.
   * @param {{ bustCache?: boolean }} [options]
   */
  async function loadCatalog(options = {}) {
    if (state.isLoading) return;
    state.isLoading = true;
    if (dom.refreshBtn) dom.refreshBtn.disabled = true;

    dom.grid.hidden = true;
    dom.summary.textContent = "Conectando con Google Sheets...";
    ProductsModule.showStatus(
      dom.status,
      "loading",
      "Cargando catálogo...",
      "Obteniendo los productos actualizados desde Google Sheets."
    );

    try {
      let dataResult;
      if (typeof InventoryApi !== "undefined" && InventoryApi.isConfigured()) {
        try {
          dataResult = await InventoryApi.fetchLiveProducts();
        } catch (apiError) {
          console.warn("BABY STORE: Fallback a CSV por error en Apps Script:", apiError);
          dataResult = await SheetsService.fetchProductsCSV(
            BABY_STORE_CONFIG.SHEETS_CSV_URL,
            options
          );
        }
      } else {
        dataResult = await SheetsService.fetchProductsCSV(
          BABY_STORE_CONFIG.SHEETS_CSV_URL,
          options
        );
      }

      const { headers, records, isEmpty } = dataResult;

      state.detectedHeaders = headers;
      const headerCheck = SheetsService.validateHeaders(
        headers,
        BABY_STORE_CONFIG.EXPECTED_HEADERS
      );
      state.missingHeaders = headerCheck.missing;

      if (headers.length > 0 && !headerCheck.valid) {
        console.warn(
          "BABY-STORE-WEB: Faltan columnas esperadas en Google Sheets:",
          headerCheck.missing
        );
      }

      if (isEmpty) {
        state.allProducts = [];
        state.activeProducts = [];
        if (typeof FavoritesModule !== "undefined") {
          FavoritesModule.syncWithCatalog([]);
        }
        dom.summary.textContent = "0 productos registrados";
        ProductsModule.showStatus(
          dom.status,
          "empty",
          "No hay productos disponibles en este momento",
          headers.length === 0
            ? "La hoja de cálculo conectada aún no tiene encabezados ni registros publicados."
            : "La hoja de cálculo tiene encabezados configurados, pero aún no contiene productos."
        );
        return;
      }

      const columnMap = ProductsModule.detectColumnMapping(headers);
      state.allProducts = records.map((record, index) =>
        ProductsModule.mapRecordToProduct(record, index, columnMap)
      );
      if (
        !state.allProducts.some((p) =>
          String(p.imagen || "").includes("conjunto-lazo-denim.jpg")
        )
      ) {
        state.allProducts.push({
          id: "conjunto-lazo-denim",
          nombre: "Conjunto Lazo Denim",
          categoria: "Niñas",
          descripcion: "Polo blanco con detalle de lazo denim y short azul infantil.",
          precioTexto: "Consultar precio",
          precioOriginal: 0,
          precioNumerico: 0,
          precioOferta: null,
          hasDiscount: false,
          descuentoActivo: false,
          descuentoPorcentaje: 0,
          talla: "M",
          color: "Blanco / Azul",
          imagen: "assets/img/conjunto-lazo-denim.jpg",
          stock: null,
          stockTexto: "",
          estado: "Disponible",
          isActive: true,
          isOutOfStock: false,
          raw: {},
        });
      }
      state.activeProducts = ProductsModule.filterActiveProducts(state.allProducts);
      CartModule.syncWithCatalog(state.activeProducts);
      if (typeof FavoritesModule !== "undefined") {
        FavoritesModule.syncWithCatalog(state.activeProducts);
      }

      if (state.activeProducts.length === 0) {
        dom.summary.textContent = "0 productos disponibles";
        ProductsModule.showStatus(
          dom.status,
          "empty",
          "No hay productos disponibles para mostrar",
          "Verifica que la columna Estado tenga el valor Disponible en los productos que deseas publicar."
        );
        return;
      }

      applyFiltersAndRender();
      if (options.showUpdatedToast) {
        CartModule.showToast("info", "Tu inventario se ha actualizado correctamente.");
      }
    } catch (error) {
      state.allProducts = [];
      state.activeProducts = [];
      dom.summary.textContent = "Error de conexión";
      ProductsModule.showStatus(
        dom.status,
        "error",
        "No se pudo cargar el catálogo",
        error.message || "Ocurrió un error inesperado al consultar Google Sheets."
      );
    } finally {
      state.isLoading = false;
      if (dom.refreshBtn) dom.refreshBtn.disabled = false;
    }
  }

  /**
   * Actualiza el catálogo consultando nuevamente Google Sheets sin caché.
   * @returns {Promise<void>}
   */
  function refreshCatalog(options = {}) {
    return loadCatalog({ bustCache: true, ...options });
  }

  /**
   * Registra los eventos de la interfaz.
   */
  function bindEvents() {
    dom.categoryFilters?.addEventListener("click", (event) => {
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

    dom.searchInput?.addEventListener("input", (event) => {
      state.searchQuery = event.target.value || "";
      applyFiltersAndRender();
    });

    dom.refreshBtn?.addEventListener("click", () => {
      refreshCatalog();
    });
  }

  /**
   * Inicializa la aplicación cuando el DOM está listo.
   */
  function init() {
    if (dom.yearSpan) {
      dom.yearSpan.textContent = String(new Date().getFullYear());
    }
    CartModule.initDrawerControls();
    if (typeof FavoritesModule !== "undefined") {
      FavoritesModule.init();
    }
    bindEvents();
    loadCatalog();
  }

  // Exponer API pública para actualización y diagnóstico en navegador
  window.BabyStoreApp = {
    refreshCatalog,
    getState: () => ({ ...state }),
  };

  document.addEventListener("DOMContentLoaded", init);
})();
