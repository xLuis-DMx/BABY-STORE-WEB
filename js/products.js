/**
 * Módulo de mapeo, filtrado y renderizado de productos.
 * Reconoce exactamente los encabezados definidos en Google Sheets:
 * ID, Nombre, Categoria, Descripcion, Precio, Talla, Color, Imagen, Stock, Estado.
 */
const ProductsModule = (() => {
  const EXACT_FIELDS = {
    id: "ID",
    nombre: "Nombre",
    categoria: "Categoria",
    descripcion: "Descripcion",
    precio: "Precio",
    talla: "Talla",
    color: "Color",
    imagen: "Imagen",
    stock: "Stock",
    estado: "Estado",
    producto: "Producto",
    precioOferta: "Precio/oferta",
    descuentoActivo: "Descuento activo",
    porcentaje: "Porcentaje",
    precioFinal: "PrecioFinal",
    fechaRegistro: "Fecha registro",
    unidadesVendidas: "UnidadesVendidas",
  };

  /**
   * Normaliza texto para comparaciones sin tildes ni mayúsculas.
   * @param {string} value
   * @returns {string}
   */
  function normalizeText(value) {
    return String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .toLowerCase();
  }

  function normalizeHeaderKey(value) {
    return normalizeText(value).replace(/[^a-z0-9]/g, "");
  }

  /**
   * Construye el mapa entre los campos internos y los encabezados reales de la hoja.
   * @param {string[]} headers
   * @returns {Object<string, string>}
   */
  function detectColumnMapping(headers) {
    const mapping = {};

    Object.entries(EXACT_FIELDS).forEach(([field, expectedHeader]) => {
      const exactMatch = headers.find((h) => h === expectedHeader);
      if (exactMatch) {
        mapping[field] = exactMatch;
        return;
      }

      const normalizedExpected = normalizeText(expectedHeader);
      const fuzzyMatch = headers.find(
        (h) => normalizeText(h) === normalizedExpected
      );
      if (fuzzyMatch) {
        mapping[field] = fuzzyMatch;
        return;
      }

      const compactExpected = normalizeHeaderKey(expectedHeader);
      const compactMatch = headers.find(
        (h) => normalizeHeaderKey(h) === compactExpected
      );
      if (compactMatch) {
        mapping[field] = compactMatch;
      }
    });

    return mapping;
  }

  /**
   * Extrae el valor numérico de un precio en texto o número,
   * interpretando correctamente coma decimal (35,50) y punto decimal (35.50).
   * @param {string|number} rawPrice
   * @returns {number}
   */
  function parseNumericPrice(rawPrice) {
    if (typeof rawPrice === "number") {
      return Number.isFinite(rawPrice) ? rawPrice : 0;
    }
    if (rawPrice === undefined || rawPrice === null) return 0;

    const cleaned = String(rawPrice).replace(/[^\d.,-]/g, "").trim();
    if (!cleaned) return 0;

    const lastComma = cleaned.lastIndexOf(",");
    const lastDot = cleaned.lastIndexOf(".");
    let normalized = cleaned;

    if (lastComma !== -1 && lastDot !== -1) {
      // El último separador indica el decimal
      if (lastComma > lastDot) {
        normalized = cleaned.replace(/\./g, "").replace(",", ".");
      } else {
        normalized = cleaned.replace(/,/g, "");
      }
    } else if (lastComma !== -1) {
      const parts = cleaned.split(",");
      if (parts.length === 2 && parts[1].length !== 3) {
        normalized = `${parts[0]}.${parts[1]}`;
      } else {
        normalized = cleaned.replace(/,/g, "");
      }
    } else if (lastDot !== -1) {
      const parts = cleaned.split(".");
      if (parts.length > 2) {
        normalized = cleaned.replace(/\./g, "");
      }
    }

    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  /**
   * Formatea un monto numérico en Soles peruanos (S/).
   * @param {number} amount
   * @returns {string}
   */
  function formatCurrency(amount) {
    return new Intl.NumberFormat(BABY_STORE_CONFIG.CURRENCY_LOCALE, {
      style: "currency",
      currency: BABY_STORE_CONFIG.CURRENCY_CODE,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount || 0);
  }

  /**
   * Extrae el valor numérico del stock.
   * @param {string} rawStock
   * @returns {number|null}
   */
  function parseStock(rawStock) {
    if (rawStock === undefined || rawStock === null || String(rawStock).trim() === "") {
      return null;
    }
    const cleaned = String(rawStock).replace(/[^\d.-]/g, "");
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function isDiscountActive(rawValue) {
    const normalized = normalizeText(rawValue);
    return (
      normalized === "si" ||
      normalized === "true" ||
      normalized === "1" ||
      normalized === "activo"
    );
  }

  function parseDiscountPercentage(rawPercent) {
    if (rawPercent === undefined || rawPercent === null) return null;
    if (typeof rawPercent === "number") {
      if (!Number.isFinite(rawPercent) || rawPercent < 0) return null;
      if (rawPercent > 0 && rawPercent < 1) {
        return Math.round(rawPercent * 10000) / 100;
      }
      return Math.min(100, Math.round(rawPercent * 100) / 100);
    }

    const raw = String(rawPercent).trim();
    if (!raw) return null;
    const hasPercentSign = raw.includes("%");
    const cleaned = raw.replace(/%/g, "").replace(/\s+/g, "").replace(",", ".");
    const parsed = Number(cleaned);
    if (!Number.isFinite(parsed) || parsed < 0) return null;
    if (!hasPercentSign && parsed > 0 && parsed < 1) {
      return Math.round(parsed * 10000) / 100;
    }
    return Math.min(100, Math.round(parsed * 100) / 100);
  }

  function resolveDiscountPricing(
    originalPrice,
    rawOfferPrice,
    rawDiscountActive,
    rawPercent
  ) {
    const active = isDiscountActive(rawDiscountActive);
    let porcentaje = parseDiscountPercentage(rawPercent);
    const hasRawOffer =
      rawOfferPrice !== undefined &&
      rawOfferPrice !== null &&
      String(rawOfferPrice).trim() !== "";
    const parsedOffer = hasRawOffer ? parseNumericPrice(rawOfferPrice) : null;

    if (!active || !Number.isFinite(originalPrice) || originalPrice <= 0) {
      return {
        hasDiscount: false,
        precioOriginal: originalPrice,
        precioFinal: originalPrice,
        descuentoPorcentaje: 0,
      };
    }

    let finalPrice = originalPrice;
    if (hasRawOffer && Number.isFinite(parsedOffer) && parsedOffer >= 0) {
      finalPrice = Math.round(parsedOffer * 100) / 100;
    } else if (porcentaje !== null && porcentaje > 0 && porcentaje <= 100) {
      finalPrice = Math.round(originalPrice * (1 - porcentaje / 100) * 100) / 100;
    }

    if ((porcentaje === null || porcentaje <= 0) && finalPrice < originalPrice) {
      porcentaje = Math.round(((originalPrice - finalPrice) / originalPrice) * 100);
    }

    const hasDiscount =
      (porcentaje !== null && porcentaje > 0) || finalPrice < originalPrice;

    return {
      hasDiscount,
      precioOriginal: originalPrice,
      precioFinal: finalPrice,
      descuentoPorcentaje: hasDiscount && porcentaje ? porcentaje : 0,
    };
  }

  /**
   * Convierte un registro crudo de Google Sheets en un objeto producto.
   * Estado = "Disponible" -> visible en catálogo.
   * Estado = "Agotado" (o distinto de Disponible) -> oculto del catálogo.
   * @param {Object} record
   * @param {number} index
   * @param {Object<string, string>} columnMap
   * @returns {Object}
   */
  function mapRecordToProduct(record, index, columnMap) {
    const getRawField = (field) => {
      const header = columnMap[field];
      if (header && record[header] !== undefined && record[header] !== null) {
        return record[header];
      }
      const expectedHeader = EXACT_FIELDS[field];
      if (
        expectedHeader &&
        record[expectedHeader] !== undefined &&
        record[expectedHeader] !== null
      ) {
        return record[expectedHeader];
      }
      const targetNorm = normalizeHeaderKey(expectedHeader || field);
      const matchedKey = Object.keys(record || {}).find(
        (key) => normalizeHeaderKey(key) === targetNorm
      );
      if (
        matchedKey &&
        record[matchedKey] !== undefined &&
        record[matchedKey] !== null
      ) {
        return record[matchedKey];
      }
      return null;
    };

    const getField = (field) => {
      const raw = getRawField(field);
      return raw === null || raw === undefined ? "" : String(raw).trim();
    };

    const rawPrice = getField("precio");
    const originalPrice = parseNumericPrice(getRawField("precio"));
    const rawOfferVal = getRawField("precioOferta");
    const rawPercentVal = getRawField("porcentaje");
    const pricing = resolveDiscountPricing(
      originalPrice,
      rawOfferVal === null ? "" : rawOfferVal,
      getField("descuentoActivo"),
      rawPercentVal === null ? "" : rawPercentVal
    );
    const stockNumber = parseStock(getField("stock"));
    const estadoTexto = getField("estado");
    const isOutOfStock = stockNumber !== null && stockNumber <= 0;
    const fechaRegistro = parseRegistrationDate(
      getField("fechaRegistro") || getOptionalRawDate(record)
    );
    const isNew = isProductNew(fechaRegistro);
    const rawSold = Number(getRawField("unidadesVendidas"));
    const unidadesVendidas =
      Number.isFinite(rawSold) && rawSold > 0 ? Math.floor(rawSold) : 0;
    const lowStockThreshold =
      (BABY_STORE_CONFIG.BADGES && BABY_STORE_CONFIG.BADGES.LOW_STOCK_THRESHOLD) || 3;
    const isLowStock =
      !isOutOfStock && stockNumber !== null && stockNumber > 0 && stockNumber <= lowStockThreshold;

    return {
      id: getField("id") || `prod-${index + 1}`,
      nombre: getField("nombre") || `Producto ${index + 1}`,
      categoria: getField("categoria") || "Sin categoría",
      descripcion: getField("descripcion"),
      precioTexto: rawPrice,
      precioOriginal: pricing.precioOriginal,
      precioNumerico: pricing.precioFinal,
      precioOferta: pricing.hasDiscount ? pricing.precioFinal : null,
      hasDiscount: pricing.hasDiscount,
      descuentoActivo: pricing.hasDiscount,
      descuentoPorcentaje: pricing.descuentoPorcentaje,
      fechaRegistro: fechaRegistro ? fechaRegistro.toISOString().slice(0, 10) : "",
      isNew,
      unidadesVendidas,
      isBestSeller: false,
      isLowStock,
      talla: getField("talla"),
      color: getField("color"),
      imagen: getField("imagen"),
      stock: stockNumber,
      stockTexto: getField("stock"),
      estado: estadoTexto,
      isActive: normalizeText(estadoTexto) === "disponible",
      isOutOfStock,
      raw: record,
    };
  }

  function getOptionalRawDate(record) {
    if (!record || typeof record !== "object") return "";
    const candidates = ["Fecha registro", "Fecha de registro", "FechaRegistro", "Fecha"];
    for (let i = 0; i < candidates.length; i += 1) {
      const target = normalizeHeaderKey(candidates[i]);
      const match = Object.keys(record).find((k) => normalizeHeaderKey(k) === target);
      if (match && record[match] !== undefined && record[match] !== null) {
        return String(record[match]).trim();
      }
    }
    return "";
  }

  function parseRegistrationDate(rawDate) {
    const str = String(rawDate || "").trim();
    if (!str) return null;

    const isoMatch = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (isoMatch) {
      const d = new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
      return Number.isNaN(d.getTime()) ? null : d;
    }

    const dmyMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (dmyMatch) {
      const d = new Date(Number(dmyMatch[3]), Number(dmyMatch[2]) - 1, Number(dmyMatch[1]));
      return Number.isNaN(d.getTime()) ? null : d;
    }

    const parsed = new Date(str);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  function isProductNew(regDate) {
    if (!(regDate instanceof Date) || Number.isNaN(regDate.getTime())) return false;
    const maxDays =
      (BABY_STORE_CONFIG.BADGES && BABY_STORE_CONFIG.BADGES.NEW_PRODUCT_DAYS) || 15;
    const diffMs = Date.now() - regDate.getTime();
    const diffDays = diffMs / (1000 * 60 * 60 * 24);
    return diffDays >= -1 && diffDays <= maxDays;
  }

  function markBestSellers(products) {
    if (!Array.isArray(products) || products.length === 0) return;
    products.forEach((p) => {
      p.isBestSeller = false;
    });

    const withSales = products
      .filter((p) => p.isActive && Number(p.unidadesVendidas) > 0)
      .sort((a, b) => b.unidadesVendidas - a.unidadesVendidas);

    if (withSales.length === 0) return;

    const limit =
      (BABY_STORE_CONFIG.BADGES && BABY_STORE_CONFIG.BADGES.BEST_SELLER_LIMIT) || 3;
    const cutoffIndex = Math.min(limit, withSales.length) - 1;
    const minSalesToQualify = withSales[cutoffIndex].unidadesVendidas;

    withSales.forEach((p) => {
      if (p.unidadesVendidas >= minSalesToQualify) {
        p.isBestSeller = true;
      }
    });
  }

  /**
   * Filtra únicamente productos cuyo Estado sea "Disponible".
   * @param {Object[]} products
   * @returns {Object[]}
   */
  function filterActiveProducts(products) {
    return products.filter((product) => product.isActive);
  }

  /**
   * Formatea el precio del producto en Soles (PEN).
   * @param {Object} product
   * @returns {string}
   */
  function formatPrice(product) {
    if (product.precioNumerico > 0) {
      return formatCurrency(product.precioNumerico);
    }
    return product.precioTexto || "Consultar precio";
  }

  /**
   * Filtra productos disponibles por categoría y búsqueda por nombre.
   * @param {Object[]} products
   * @param {{ category: string, query: string }} filters
   * @returns {Object[]}
   */
  function filterProducts(products, { category, query }) {
    const normalizedCategory = normalizeText(category);
    const normalizedQuery = normalizeText(query);

    return products.filter((product) => {
      if (!product.isActive) return false;

      const productCategory = normalizeText(product.categoria);
      const matchesCategory =
        normalizedCategory === "todos" || productCategory === normalizedCategory;

      if (!matchesCategory) return false;
      if (!normalizedQuery) return true;

      return normalizeText(product.nombre).includes(normalizedQuery);
    });
  }

  /**
   * Muestra un mensaje de estado en el catálogo (carga, vacío o error).
   * @param {HTMLElement} statusEl
   * @param {"loading"|"empty"|"error"|"hidden"} type
   * @param {string} title
   * @param {string} message
   */
  function showStatus(statusEl, type, title = "", message = "") {
    statusEl.className = "status-box";
    statusEl.innerHTML = "";

    if (type === "hidden") {
      statusEl.hidden = true;
      return;
    }

    statusEl.hidden = false;
    statusEl.classList.add(`is-${type}`);

    const h3 = document.createElement("h3");
    h3.textContent = title;

    const p = document.createElement("p");
    p.textContent = message;

    statusEl.append(h3, p);
  }

  /**
   * Renderiza las tarjetas de productos en el DOM de forma segura.
   * @param {Object[]} products
   * @param {HTMLElement} gridEl
   * @param {Function} onAddToCart
   */
  function renderGrid(products, gridEl, onAddToCart) {
    gridEl.innerHTML = "";

    if (products.length === 0) {
      gridEl.hidden = true;
      return;
    }

    const fragment = document.createDocumentFragment();

    products.forEach((product) => {
      const card = document.createElement("article");
      card.className = "product-card";
      if (product.isOutOfStock) {
        card.classList.add("is-out-of-stock");
      }

      // Imagen
      const media = document.createElement("div");
      media.className = "product-media";

      const img = document.createElement("img");
      img.className = "product-image";
      img.src = product.imagen || BABY_STORE_CONFIG.PLACEHOLDER_IMAGE;
      img.alt = product.nombre;
      img.title = "Clic para ampliar imagen";
      img.loading = "lazy";
      img.addEventListener("error", () => {
        if (img.src !== BABY_STORE_CONFIG.PLACEHOLDER_IMAGE) {
          img.src = BABY_STORE_CONFIG.PLACEHOLDER_IMAGE;
        }
      });
      img.addEventListener("click", (event) => {
        event.stopPropagation();
        openImageLightbox(img.currentSrc || img.src, product.nombre);
      });

      const categoryTag = document.createElement("span");
      categoryTag.className = "product-category-tag";
      categoryTag.textContent = product.categoria;

      const isFav =
        typeof FavoritesModule !== "undefined" &&
        FavoritesModule.isFavorite(product.id);
      const favBtn = document.createElement("button");
      favBtn.type = "button";
      favBtn.className = `favorite-btn${isFav ? " is-active" : ""}`;
      favBtn.dataset.productId = product.id;
      favBtn.setAttribute("aria-pressed", String(isFav));
      favBtn.setAttribute(
        "aria-label",
        isFav ? "Quitar de favoritos" : "Agregar a favoritos"
      );
      if (typeof FavoritesModule !== "undefined") {
        favBtn.appendChild(FavoritesModule.createHeartSvg(isFav));
      } else {
        favBtn.textContent = isFav ? "♥" : "♡";
      }
      favBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        if (typeof FavoritesModule !== "undefined") {
          FavoritesModule.toggle(product);
        }
      });

      media.append(img, categoryTag, favBtn);

      const hasOfferBadge = product.hasDiscount && product.descuentoPorcentaje > 0;
      if (hasOfferBadge || product.isNew || product.isBestSeller) {
        const badgesWrap = document.createElement("div");
        badgesWrap.className = "product-badges-bottom";

        if (hasOfferBadge) {
          const offerTag = document.createElement("span");
          offerTag.className = "product-offer-tag";
          offerTag.textContent = `OFERTA -${Math.round(product.descuentoPorcentaje)}%`;
          badgesWrap.appendChild(offerTag);
        }

        if (product.isNew) {
          const newTag = document.createElement("span");
          newTag.className = "product-badge-new";
          newTag.textContent = "NUEVO";
          badgesWrap.appendChild(newTag);
        }

        if (product.isBestSeller) {
          const bestTag = document.createElement("span");
          bestTag.className = "product-badge-best";
          bestTag.textContent = "MÁS VENDIDO";
          badgesWrap.appendChild(bestTag);
        }

        media.appendChild(badgesWrap);
      }

      // Cuerpo
      const body = document.createElement("div");
      body.className = "product-body";

      const title = document.createElement("h3");
      title.className = "product-title";
      title.textContent = product.nombre;
      body.appendChild(title);

      const description = document.createElement("p");
      description.className = "product-description";
      description.textContent =
        product.descripcion || "Prenda infantil disponible en nuestro catálogo.";
      body.appendChild(description);

      const meta = document.createElement("div");
      meta.className = "product-meta";

      if (product.talla) {
        const tallaPill = document.createElement("span");
        tallaPill.className = "meta-pill";
        tallaPill.textContent = `Tallas: ${product.talla}`;
        meta.appendChild(tallaPill);
      }

      if (product.color) {
        const colorPill = document.createElement("span");
        colorPill.className = "meta-pill";
        colorPill.textContent = `Color: ${product.color}`;
        meta.appendChild(colorPill);
      }

      const stockPill = document.createElement("span");
      if (product.isOutOfStock) {
        stockPill.className = "meta-pill stock-out";
        stockPill.textContent = "Agotado";
      } else if (product.stock !== null) {
        stockPill.className = "meta-pill stock-ok";
        stockPill.textContent = `Disponible (${product.stock})`;
      } else {
        stockPill.className = "meta-pill stock-ok";
        stockPill.textContent = "Disponible";
      }
      meta.appendChild(stockPill);

      if (product.isLowStock) {
        const lowStockPill = document.createElement("span");
        lowStockPill.className = "meta-pill stock-low";
        lowStockPill.textContent = "Últimas unidades";
        meta.appendChild(lowStockPill);
      }

      body.appendChild(meta);

      // Aviso explícito si el stock numérico es 0
      if (product.isOutOfStock) {
        const outNotice = document.createElement("p");
        outNotice.className = "stock-notice-out";
        outNotice.textContent = "Aviso: Producto sin stock disponible en este momento.";
        body.appendChild(outNotice);
      }

      const footer = document.createElement("div");
      footer.className = "product-footer";

      let priceDisplay;
      if (product.hasDiscount && product.precioOriginal > 0) {
        const priceGroup = document.createElement("div");
        priceGroup.className = "product-price-group";

        const originalPriceEl = document.createElement("span");
        originalPriceEl.className = "product-price-original";
        originalPriceEl.textContent = formatCurrency(product.precioOriginal);

        const offerPriceEl = document.createElement("span");
        offerPriceEl.className = "product-price product-price-offer";
        offerPriceEl.textContent = formatPrice(product);

        priceGroup.append(originalPriceEl, offerPriceEl);
        priceDisplay = priceGroup;
      } else {
        const price = document.createElement("span");
        price.className = "product-price";
        price.textContent = formatPrice(product);
        priceDisplay = price;
      }

      const addBtn = document.createElement("button");
      addBtn.type = "button";
      addBtn.className = "btn btn-primary btn-sm";
      addBtn.textContent = product.isOutOfStock ? "Agotado" : "Agregar al carrito";
      addBtn.disabled = product.isOutOfStock;
      addBtn.addEventListener("click", () => onAddToCart(product));

      footer.append(priceDisplay, addBtn);
      body.appendChild(footer);
      card.append(media, body);
      fragment.appendChild(card);
    });

    gridEl.appendChild(fragment);
    gridEl.hidden = false;
  }

  let lightboxInitialized = false;
  let lightboxCloseTimer = null;
  const LIGHTBOX_MIN_ZOOM = 1;
  const LIGHTBOX_MAX_ZOOM = 4;
  const LIGHTBOX_ZOOM_STEP = 0.5;
  const lightboxState = {
    scale: 1,
    panX: 0,
    panY: 0,
    isDragging: false,
    dragMoved: false,
    startX: 0,
    startY: 0,
    basePanX: 0,
    basePanY: 0,
    pinchStartDist: 0,
    pinchStartScale: 1,
  };

  function clampLightboxPan() {
    const lightboxImg = document.getElementById("lightbox-img");
    if (!lightboxImg || lightboxState.scale <= LIGHTBOX_MIN_ZOOM) {
      lightboxState.panX = 0;
      lightboxState.panY = 0;
      return;
    }
    const maxX = Math.max(0, (lightboxImg.offsetWidth * (lightboxState.scale - 1)) / 2);
    const maxY = Math.max(0, (lightboxImg.offsetHeight * (lightboxState.scale - 1)) / 2);
    lightboxState.panX = Math.max(-maxX, Math.min(maxX, lightboxState.panX));
    lightboxState.panY = Math.max(-maxY, Math.min(maxY, lightboxState.panY));
  }

  function applyLightboxTransform() {
    const lightboxImg = document.getElementById("lightbox-img");
    const stage = document.getElementById("lightbox-stage");
    const zoomLabel = document.getElementById("lightbox-zoom-level");
    const zoomInBtn = document.getElementById("lightbox-zoom-in-btn");
    const zoomOutBtn = document.getElementById("lightbox-zoom-out-btn");
    const zoomResetBtn = document.getElementById("lightbox-zoom-reset-btn");

    clampLightboxPan();

    if (lightboxImg) {
      lightboxImg.style.transform = `translate3d(${lightboxState.panX}px, ${lightboxState.panY}px, 0) scale(${lightboxState.scale})`;
    }
    if (stage) {
      stage.classList.toggle("is-zoomed", lightboxState.scale > LIGHTBOX_MIN_ZOOM);
      stage.classList.toggle("is-dragging", lightboxState.isDragging);
    }
    if (zoomLabel) {
      zoomLabel.textContent = `${Math.round(lightboxState.scale * 100)}%`;
    }
    if (zoomOutBtn) {
      zoomOutBtn.disabled = lightboxState.scale <= LIGHTBOX_MIN_ZOOM;
    }
    if (zoomResetBtn) {
      zoomResetBtn.disabled = lightboxState.scale <= LIGHTBOX_MIN_ZOOM;
    }
    if (zoomInBtn) {
      zoomInBtn.disabled = lightboxState.scale >= LIGHTBOX_MAX_ZOOM;
    }
  }

  function setLightboxZoom(nextScale) {
    const clamped = Math.max(
      LIGHTBOX_MIN_ZOOM,
      Math.min(LIGHTBOX_MAX_ZOOM, Math.round(nextScale * 100) / 100)
    );
    lightboxState.scale = clamped;
    applyLightboxTransform();
  }

  function resetLightboxZoom() {
    lightboxState.scale = LIGHTBOX_MIN_ZOOM;
    lightboxState.panX = 0;
    lightboxState.panY = 0;
    lightboxState.isDragging = false;
    lightboxState.dragMoved = false;
    lightboxState.pinchStartDist = 0;
    applyLightboxTransform();
  }

  function initImageLightbox() {
    if (lightboxInitialized) return;
    const lightbox = document.getElementById("image-lightbox");
    const closeBtn = document.getElementById("lightbox-close-btn");
    const stage = document.getElementById("lightbox-stage");
    const zoomInBtn = document.getElementById("lightbox-zoom-in-btn");
    const zoomOutBtn = document.getElementById("lightbox-zoom-out-btn");
    const zoomResetBtn = document.getElementById("lightbox-zoom-reset-btn");
    if (!lightbox) return;

    if (lightbox.parentElement !== document.body) {
      document.body.appendChild(lightbox);
    }

    lightboxInitialized = true;

    if (closeBtn) {
      closeBtn.addEventListener("click", closeImageLightbox);
    }
    if (zoomInBtn) {
      zoomInBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        setLightboxZoom(lightboxState.scale + LIGHTBOX_ZOOM_STEP);
      });
    }
    if (zoomOutBtn) {
      zoomOutBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        setLightboxZoom(lightboxState.scale - LIGHTBOX_ZOOM_STEP);
      });
    }
    if (zoomResetBtn) {
      zoomResetBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        resetLightboxZoom();
      });
    }

    lightbox.addEventListener(
      "wheel",
      (event) => {
        if (lightbox.hidden) return;
        event.preventDefault();
        const delta = event.deltaY < 0 ? 0.25 : -0.25;
        setLightboxZoom(lightboxState.scale + delta);
      },
      { passive: false }
    );

    if (stage) {
      stage.addEventListener("mousedown", (event) => {
        if (lightboxState.scale <= LIGHTBOX_MIN_ZOOM || event.button !== 0) return;
        event.preventDefault();
        lightboxState.isDragging = true;
        lightboxState.dragMoved = false;
        lightboxState.startX = event.clientX;
        lightboxState.startY = event.clientY;
        lightboxState.basePanX = lightboxState.panX;
        lightboxState.basePanY = lightboxState.panY;
        applyLightboxTransform();
      });

      window.addEventListener("mousemove", (event) => {
        if (!lightboxState.isDragging) return;
        const dx = event.clientX - lightboxState.startX;
        const dy = event.clientY - lightboxState.startY;
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
          lightboxState.dragMoved = true;
        }
        lightboxState.panX = lightboxState.basePanX + dx;
        lightboxState.panY = lightboxState.basePanY + dy;
        applyLightboxTransform();
      });

      window.addEventListener("mouseup", () => {
        if (!lightboxState.isDragging) return;
        lightboxState.isDragging = false;
        applyLightboxTransform();
      });

      stage.addEventListener(
        "touchstart",
        (event) => {
          if (event.touches.length === 2) {
            event.preventDefault();
            const t1 = event.touches[0];
            const t2 = event.touches[1];
            lightboxState.pinchStartDist = Math.hypot(
              t2.clientX - t1.clientX,
              t2.clientY - t1.clientY
            );
            lightboxState.pinchStartScale = lightboxState.scale;
            lightboxState.isDragging = false;
          } else if (
            event.touches.length === 1 &&
            lightboxState.scale > LIGHTBOX_MIN_ZOOM
          ) {
            lightboxState.isDragging = true;
            lightboxState.dragMoved = false;
            lightboxState.startX = event.touches[0].clientX;
            lightboxState.startY = event.touches[0].clientY;
            lightboxState.basePanX = lightboxState.panX;
            lightboxState.basePanY = lightboxState.panY;
          }
        },
        { passive: false }
      );

      stage.addEventListener(
        "touchmove",
        (event) => {
          if (event.touches.length === 2 && lightboxState.pinchStartDist > 0) {
            event.preventDefault();
            const t1 = event.touches[0];
            const t2 = event.touches[1];
            const currentDist = Math.hypot(
              t2.clientX - t1.clientX,
              t2.clientY - t1.clientY
            );
            const ratio = currentDist / lightboxState.pinchStartDist;
            setLightboxZoom(lightboxState.pinchStartScale * ratio);
          } else if (
            event.touches.length === 1 &&
            lightboxState.isDragging &&
            lightboxState.scale > LIGHTBOX_MIN_ZOOM
          ) {
            event.preventDefault();
            const dx = event.touches[0].clientX - lightboxState.startX;
            const dy = event.touches[0].clientY - lightboxState.startY;
            if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
              lightboxState.dragMoved = true;
            }
            lightboxState.panX = lightboxState.basePanX + dx;
            lightboxState.panY = lightboxState.basePanY + dy;
            applyLightboxTransform();
          }
        },
        { passive: false }
      );

      stage.addEventListener("touchend", () => {
        lightboxState.isDragging = false;
        if (lightboxState.pinchStartDist > 0) {
          lightboxState.pinchStartDist = 0;
        }
      });
    }

    lightbox.addEventListener("click", (event) => {
      if (lightboxState.dragMoved) {
        lightboxState.dragMoved = false;
        return;
      }
      if (
        !event.target.closest(".image-lightbox-img") &&
        !event.target.closest(".image-lightbox-toolbar") &&
        !event.target.closest(".image-lightbox-caption")
      ) {
        closeImageLightbox();
      }
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !lightbox.hidden) {
        closeImageLightbox();
      }
    });
  }

  function openImageLightbox(src, title) {
    const lightbox = document.getElementById("image-lightbox");
    const lightboxImg = document.getElementById("lightbox-img");
    const lightboxCaption = document.getElementById("lightbox-caption");
    const closeBtn = document.getElementById("lightbox-close-btn");
    if (!lightbox || !lightboxImg) return;

    initImageLightbox();
    resetLightboxZoom();

    if (lightboxCloseTimer) {
      clearTimeout(lightboxCloseTimer);
      lightboxCloseTimer = null;
    }

    lightboxImg.src = src || BABY_STORE_CONFIG.PLACEHOLDER_IMAGE;
    lightboxImg.alt = title || "Vista ampliada del producto";
    if (lightboxCaption) {
      lightboxCaption.textContent = title || "";
      lightboxCaption.hidden = !title;
    }

    lightbox.hidden = false;
    lightbox.setAttribute("aria-hidden", "false");
    document.body.classList.add("lightbox-open");

    requestAnimationFrame(() => {
      lightbox.classList.add("is-open");
    });

    if (closeBtn) {
      closeBtn.focus();
    }
  }

  function closeImageLightbox() {
    const lightbox = document.getElementById("image-lightbox");
    const lightboxImg = document.getElementById("lightbox-img");
    if (!lightbox || lightbox.hidden) return;

    resetLightboxZoom();
    lightbox.classList.remove("is-open");
    lightbox.setAttribute("aria-hidden", "true");
    document.body.classList.remove("lightbox-open");

    lightboxCloseTimer = setTimeout(() => {
      lightbox.hidden = true;
      if (lightboxImg) {
        lightboxImg.src = "";
      }
      lightboxCloseTimer = null;
    }, 220);
  }

  return {
    detectColumnMapping,
    mapRecordToProduct,
    markBestSellers,
    filterActiveProducts,
    filterProducts,
    formatCurrency,
    formatPrice,
    showStatus,
    renderGrid,
    openImageLightbox,
    closeImageLightbox,
  };
})();
