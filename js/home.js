/**
 * Módulo exclusivo de la página de inicio (inicio/index.html).
 * Reutiliza los productos cargados una sola vez por app.js desde el CSV público
 * para alimentar Recién llegados, Ofertas especiales e imágenes de categorías,
 * además de renderizar la cobertura de delivery desde BABY_STORE_CONFIG.
 */
const HomeModule = (() => {
  const MAX_HOME_PRODUCTS = 4;

  function normalizeCategory(value) {
    return String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .toLowerCase();
  }

  /**
   * Hidrata las miniaturas de las 3 categorías usando imágenes reales de productos activos
   * si están disponibles, conservando la imagen local de respaldo ante cualquier error.
   * @param {Object[]} activeProducts
   */
  function updateCategoryImages(activeProducts) {
    if (!Array.isArray(activeProducts) || activeProducts.length === 0) return;

    const categoryMap = [
      { key: "ninos", imgId: "home-cat-ninos-img" },
      { key: "ninas", imgId: "home-cat-ninas-img" },
      { key: "unisex", imgId: "home-cat-unisex-img" },
    ];

    categoryMap.forEach(({ key, imgId }) => {
      const imgEl = document.getElementById(imgId);
      if (!imgEl) return;

      const match = activeProducts.find(
        (p) => normalizeCategory(p.categoria) === key && p.imagen
      );
      if (!match) return;

      const fallbackSrc = imgEl.getAttribute("src") || "";
      const resolvedSrc =
        typeof ProductsModule !== "undefined" &&
        typeof ProductsModule.resolveAssetPath === "function"
          ? ProductsModule.resolveAssetPath(match.imagen)
          : match.imagen;

      if (!resolvedSrc || resolvedSrc === fallbackSrc) return;

      imgEl.addEventListener(
        "error",
        () => {
          if (fallbackSrc && imgEl.dataset.catFallback !== "1") {
            imgEl.dataset.catFallback = "1";
            imgEl.src = fallbackSrc;
          }
        },
        { once: true }
      );
      imgEl.src = resolvedSrc;
    });
  }

  /**
   * Renderiza la sección dinámica "Recién llegados" (máximo 4, ordenados del más reciente al más antiguo).
   * Si no existen productos nuevos válidos, mantiene la sección oculta.
   * @param {Object[]} activeProducts
   */
  function renderNewArrivals(activeProducts) {
    const sectionEl = document.getElementById("home-new-section");
    const gridEl = document.getElementById("home-new-grid");
    if (!sectionEl || !gridEl) return;

    const newProducts = (Array.isArray(activeProducts) ? activeProducts : [])
      .filter((p) => p && p.isActive && p.isNew && p.fechaRegistro)
      .sort((a, b) => String(b.fechaRegistro).localeCompare(String(a.fechaRegistro)))
      .slice(0, MAX_HOME_PRODUCTS);

    if (newProducts.length === 0) {
      gridEl.innerHTML = "";
      gridEl.hidden = true;
      sectionEl.hidden = true;
      return;
    }

    sectionEl.hidden = false;
    ProductsModule.renderGrid(newProducts, gridEl, (product, qty) => {
      CartModule.addItem(product, qty);
    });
  }

  /**
   * Renderiza la sección dinámica "Ofertas especiales" (máximo 4 con descuento activo real).
   * Si no existen ofertas activas, mantiene la sección oculta.
   * @param {Object[]} activeProducts
   */
  function renderSpecialOffers(activeProducts) {
    const sectionEl = document.getElementById("home-offers-section");
    const gridEl = document.getElementById("home-offers-grid");
    if (!sectionEl || !gridEl) return;

    const offerProducts = (Array.isArray(activeProducts) ? activeProducts : [])
      .filter(
        (p) =>
          p &&
          p.isActive &&
          p.hasDiscount &&
          p.precioOriginal > 0 &&
          p.precioNumerico < p.precioOriginal
      )
      .slice(0, MAX_HOME_PRODUCTS);

    if (offerProducts.length === 0) {
      gridEl.innerHTML = "";
      gridEl.hidden = true;
      sectionEl.hidden = true;
      return;
    }

    sectionEl.hidden = false;
    ProductsModule.renderGrid(offerProducts, gridEl, (product, qty) => {
      CartModule.addItem(product, qty);
    });
  }

  /**
   * Construye la información de modalidades de entrega leyendo exclusivamente BABY_STORE_CONFIG.DELIVERY.
   */
  function renderDeliveryInfo() {
    const listEl = document.getElementById("home-delivery-zones");
    if (!listEl || typeof BABY_STORE_CONFIG === "undefined" || !BABY_STORE_CONFIG.DELIVERY) {
      return;
    }

    const { LOCAL, NATIONAL } = BABY_STORE_CONFIG.DELIVERY;
    listEl.innerHTML = "";
    const fragment = document.createDocumentFragment();

    if (LOCAL) {
      const localCard = document.createElement("div");
      localCard.className = "home-delivery-zone";

      const head = document.createElement("div");
      head.className = "home-delivery-zone-head";

      const title = document.createElement("strong");
      title.textContent = LOCAL.LABEL;

      const price = document.createElement("span");
      price.className = "home-delivery-price";
      price.textContent =
        typeof ProductsModule !== "undefined"
          ? ProductsModule.formatCurrency(LOCAL.FEE)
          : `S/ ${Number(LOCAL.FEE).toFixed(2)}`;

      head.append(title, price);

      const districtsP = document.createElement("p");
      districtsP.className = "home-delivery-districts";
      districtsP.textContent = `${LOCAL.DISTRICTS.join(" · ")}. ${LOCAL.NOTE}.`;

      localCard.append(head, districtsP);
      fragment.appendChild(localCard);
    }

    if (NATIONAL) {
      const natCard = document.createElement("div");
      natCard.className = "home-delivery-zone is-other";

      const head = document.createElement("div");
      head.className = "home-delivery-zone-head";

      const title = document.createElement("strong");
      title.textContent = NATIONAL.LABEL;

      const badge = document.createElement("span");
      badge.className = "home-delivery-pending";
      badge.textContent = "Sujeto a coordinación";

      head.append(title, badge);

      const desc = document.createElement("p");
      desc.className = "home-delivery-districts";
      desc.textContent = NATIONAL.NOTE;

      natCard.append(head, desc);
      fragment.appendChild(natCard);
    }

    listEl.appendChild(fragment);
  }

  /**
   * Configura los enlaces directos al WhatsApp comercial usando BABY_STORE_CONFIG.WHATSAPP_NUMBER.
   */
  function initContactLinks() {
    if (typeof BABY_STORE_CONFIG === "undefined" || !BABY_STORE_CONFIG.WHATSAPP_NUMBER) {
      return;
    }

    const message = encodeURIComponent(
      "Hola ABI STORE, quiero consultar sobre sus prendas infantiles."
    );
    const waHref = `https://wa.me/${BABY_STORE_CONFIG.WHATSAPP_NUMBER}?text=${message}`;

    document.querySelectorAll("[data-home-whatsapp]").forEach((link) => {
      link.setAttribute("href", waHref);
    });
  }

  /**
   * Renderiza los bloques dinámicos de inicio con los productos activos del CSV.
   * @param {Object[]} activeProducts
   */
  function render(activeProducts) {
    updateCategoryImages(activeProducts);
    renderNewArrivals(activeProducts);
    renderSpecialOffers(activeProducts);
  }

  function init() {
    renderDeliveryInfo();
    initContactLinks();
  }

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", init);
    } else {
      init();
    }
  }

  return {
    init,
    render,
  };
})();
