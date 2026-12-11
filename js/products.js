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
   * Obtiene el prefijo relativo hacia la raíz del sitio (ej. "../" desde subdirectorios).
   * @returns {string}
   */
  function getSiteBasePath() {
    if (typeof document !== "undefined" && document.documentElement?.dataset?.basePath) {
      return document.documentElement.dataset.basePath;
    }
    return "";
  }

  /**
   * Resuelve una ruta de recurso/imagen relativa desde cualquier subdirectorio,
   * preservando URLs absolutas (http/https/data/blob) y rutas ya prefijadas.
   * @param {string} rawPath
   * @returns {string}
   */
  function resolveAssetPath(rawPath) {
    const trimmed = String(rawPath || "").trim();
    if (!trimmed) {
      return resolveAssetPath(BABY_STORE_CONFIG.PLACEHOLDER_IMAGE);
    }
    if (/^(https?:)?\/\/|^(data|blob):|^\//i.test(trimmed)) {
      return trimmed;
    }
    if (trimmed.startsWith("../")) {
      return trimmed;
    }
    const cleanRelative = trimmed.replace(/^\.\//, "");
    return `${getSiteBasePath()}${cleanRelative}`;
  }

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

  function createCartIconSvg() {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", "16");
    svg.setAttribute("height", "16");
    svg.setAttribute("fill", "none");
    svg.setAttribute("aria-hidden", "true");

    const p1 = document.createElementNS(ns, "path");
    p1.setAttribute("d", "M6 6H21L19 14H8L6 6Z");
    p1.setAttribute("stroke", "currentColor");
    p1.setAttribute("stroke-width", "1.9");
    p1.setAttribute("stroke-linejoin", "round");

    const p2 = document.createElementNS(ns, "path");
    p2.setAttribute("d", "M6 6L5 3H2");
    p2.setAttribute("stroke", "currentColor");
    p2.setAttribute("stroke-width", "1.9");
    p2.setAttribute("stroke-linecap", "round");
    p2.setAttribute("stroke-linejoin", "round");

    const c1 = document.createElementNS(ns, "circle");
    c1.setAttribute("cx", "9.5");
    c1.setAttribute("cy", "18.5");
    c1.setAttribute("r", "1.5");
    c1.setAttribute("fill", "currentColor");

    const c2 = document.createElementNS(ns, "circle");
    c2.setAttribute("cx", "17.5");
    c2.setAttribute("cy", "18.5");
    c2.setAttribute("r", "1.5");
    c2.setAttribute("fill", "currentColor");

    svg.append(p1, p2, c1, c2);
    return svg;
  }

  /**
   * Renderiza las tarjetas minimalistas de productos en el DOM de forma segura.
   * Muestra únicamente: foto 4:5, oferta (si aplica), favorito, categoría discreta,
   * nombre (2 líneas), talla, precio y botón compacto de carrito.
   * Pulsar la foto o el nombre abre el modal de detalle del producto.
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

      // Fotografía 4:5
      const media = document.createElement("div");
      media.className = "product-media";

      const img = document.createElement("img");
      img.className = "product-image";
      const placeholderSrc = resolveAssetPath(BABY_STORE_CONFIG.PLACEHOLDER_IMAGE);
      img.src = product.imagen ? resolveAssetPath(product.imagen) : placeholderSrc;
      img.alt = product.nombre;
      img.title = "Ver detalle del producto";
      img.loading = "lazy";
      img.addEventListener("error", () => {
        if (img.dataset.fallbackApplied !== "1") {
          img.dataset.fallbackApplied = "1";
          img.src = placeholderSrc;
        }
      });
      img.addEventListener("click", (event) => {
        event.stopPropagation();
        openProductDetail(product, onAddToCart);
      });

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

      media.append(img, favBtn);

      if (product.isOutOfStock) {
        const outBadge = document.createElement("span");
        outBadge.className = "product-status-badge is-out";
        outBadge.textContent = "Agotado";
        media.appendChild(outBadge);
      } else if (product.hasDiscount && product.descuentoPorcentaje > 0) {
        const offerTag = document.createElement("span");
        offerTag.className = "product-offer-tag";
        offerTag.textContent = `-${Math.round(product.descuentoPorcentaje)}%`;
        media.appendChild(offerTag);
      }

      // Cuerpo minimalista
      const body = document.createElement("div");
      body.className = "product-body";

      const categoryLabel = document.createElement("span");
      categoryLabel.className = "product-category-label";
      categoryLabel.textContent = product.categoria;
      body.appendChild(categoryLabel);

      const title = document.createElement("h3");
      title.className = "product-title";
      title.textContent = product.nombre;
      title.tabIndex = 0;
      title.setAttribute("role", "button");
      title.addEventListener("click", (event) => {
        event.stopPropagation();
        openProductDetail(product, onAddToCart);
      });
      title.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          openProductDetail(product, onAddToCart);
        }
      });
      body.appendChild(title);

      if (product.talla) {
        const sizeEl = document.createElement("p");
        sizeEl.className = "product-size";
        sizeEl.textContent = `Talla: ${product.talla}`;
        body.appendChild(sizeEl);
      }

      const footer = document.createElement("div");
      footer.className = "product-footer";

      let priceDisplay;
      if (product.hasDiscount && product.precioOriginal > 0 && product.precioNumerico < product.precioOriginal) {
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
      addBtn.className = "product-add-btn";
      addBtn.disabled = product.isOutOfStock;
      addBtn.setAttribute(
        "aria-label",
        product.isOutOfStock
          ? `${product.nombre} agotado`
          : `Agregar ${product.nombre} al carrito`
      );
      if (product.isOutOfStock) {
        addBtn.textContent = "Agotado";
      } else {
        addBtn.append(createCartIconSvg());
        const btnText = document.createElement("span");
        btnText.textContent = "Agregar al carrito";
        addBtn.appendChild(btnText);
      }
      addBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        if (typeof onAddToCart === "function") {
          onAddToCart(product, 1);
        }
      });

      footer.append(priceDisplay, addBtn);
      body.appendChild(footer);
      card.append(media, body);
      fragment.appendChild(card);
    });

    gridEl.appendChild(fragment);
    gridEl.hidden = false;
  }

  /* ==========================================================================
     Ficha / Modal de Detalle del Producto (reutilizable en Inicio, Catálogo y Favoritos)
     ========================================================================== */
  const detailState = {
    isOpen: false,
    savedScrollY: 0,
    product: null,
    quantity: 1,
    onAddToCart: null,
    initialized: false,
    closeTimer: null,
  };

  function createBackArrowSvg() {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", "20");
    svg.setAttribute("height", "20");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2.2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");

    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", "M19 12H5M12 19l-7-7 7-7");
    svg.appendChild(path);
    return svg;
  }

  function createZoomIconSvg() {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", "15");
    svg.setAttribute("height", "15");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2.1");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");

    const c = document.createElementNS(ns, "circle");
    c.setAttribute("cx", "11");
    c.setAttribute("cy", "11");
    c.setAttribute("r", "7");
    const p1 = document.createElementNS(ns, "path");
    p1.setAttribute("d", "m21 21-4.35-4.35M11 8v6M8 11h6");
    svg.append(c, p1);
    return svg;
  }

  function getCartQuantityForProduct(productId) {
    if (typeof CartModule === "undefined" || typeof CartModule.getItems !== "function") {
      return 0;
    }
    const found = CartModule.getItems().find((item) => item.id === productId);
    return found ? Math.max(0, Number(found.quantity) || 0) : 0;
  }

  function ensureProductDetailModal() {
    let modal = document.getElementById("product-detail-modal");
    if (modal) return modal;

    modal = document.createElement("div");
    modal.id = "product-detail-modal";
    modal.className = "product-detail-modal";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-labelledby", "product-detail-title");
    modal.setAttribute("aria-hidden", "true");
    modal.hidden = true;

    const backdrop = document.createElement("div");
    backdrop.className = "product-detail-backdrop";
    backdrop.addEventListener("click", closeProductDetail);

    const dialog = document.createElement("div");
    dialog.className = "product-detail-dialog";

    const content = document.createElement("div");
    content.id = "product-detail-content";
    content.className = "product-detail-shell";

    dialog.appendChild(content);
    modal.append(backdrop, dialog);
    document.body.appendChild(modal);

    if (!detailState.initialized) {
      detailState.initialized = true;
      document.addEventListener("keydown", (event) => {
        if (event.key !== "Escape" || !detailState.isOpen) return;
        const lightbox = document.getElementById("image-lightbox");
        if (lightbox && !lightbox.hidden) return;
        closeProductDetail();
      });
    }

    return modal;
  }

  function openProductDetail(product, onAddToCart) {
    if (!product) return;
    const modal = ensureProductDetailModal();
    const shell = document.getElementById("product-detail-content");
    if (!modal || !shell) return;

    if (detailState.closeTimer) {
      clearTimeout(detailState.closeTimer);
      detailState.closeTimer = null;
    }

    detailState.product = product;
    detailState.quantity = 1;
    detailState.onAddToCart = onAddToCart;

    if (!detailState.isOpen) {
      detailState.savedScrollY = window.scrollY || window.pageYOffset || 0;
    }

    shell.innerHTML = "";

    // 1. Barra superior (Regresar | Detalle del producto | Favoritos)
    const topbar = document.createElement("div");
    topbar.className = "product-detail-topbar";

    const backBtn = document.createElement("button");
    backBtn.type = "button";
    backBtn.id = "product-detail-close-btn";
    backBtn.className = "product-detail-back-btn";
    backBtn.setAttribute("aria-label", "Regresar al catálogo");
    backBtn.appendChild(createBackArrowSvg());
    backBtn.addEventListener("click", closeProductDetail);

    const topbarTitle = document.createElement("span");
    topbarTitle.className = "product-detail-topbar-title";
    topbarTitle.textContent = "Detalle del producto";

    const isFav =
      typeof FavoritesModule !== "undefined" &&
      FavoritesModule.isFavorite(product.id);
    const favBtn = document.createElement("button");
    favBtn.type = "button";
    favBtn.className = `favorite-btn product-detail-fav-btn${isFav ? " is-active" : ""}`;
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
    favBtn.addEventListener("click", () => {
      if (typeof FavoritesModule !== "undefined") {
        FavoritesModule.toggle(product);
      }
    });

    topbar.append(backBtn, topbarTitle, favBtn);

    // 2. Cuerpo desplazable (Fotografía + Información)
    const bodyGrid = document.createElement("div");
    bodyGrid.className = "product-detail-body";

    // Columna de Fotografía
    const mediaCol = document.createElement("div");
    mediaCol.className = "product-detail-media-col";

    const mediaFrame = document.createElement("div");
    mediaFrame.className = "product-detail-media";

    const placeholderSrc = resolveAssetPath(BABY_STORE_CONFIG.PLACEHOLDER_IMAGE);
    const imgSrc = product.imagen ? resolveAssetPath(product.imagen) : placeholderSrc;

    const img = document.createElement("img");
    img.className = "product-detail-image";
    img.src = imgSrc;
    img.alt = product.nombre;
    img.addEventListener("error", () => {
      if (img.dataset.fallbackApplied !== "1") {
        img.dataset.fallbackApplied = "1";
        img.src = placeholderSrc;
      }
    });
    img.addEventListener("click", () => {
      openImageLightbox(img.currentSrc || img.src, product.nombre);
    });

    mediaFrame.appendChild(img);

    const zoomBtn = document.createElement("button");
    zoomBtn.type = "button";
    zoomBtn.className = "product-detail-zoom-btn";
    zoomBtn.setAttribute("aria-label", "Ampliar fotografía");
    zoomBtn.append(createZoomIconSvg());
    const zoomText = document.createElement("span");
    zoomText.textContent = "Ampliar imagen";
    zoomBtn.appendChild(zoomText);
    zoomBtn.addEventListener("click", () => {
      openImageLightbox(img.currentSrc || img.src, product.nombre);
    });

    mediaCol.append(mediaFrame, zoomBtn);

    // Columna de Información del producto
    const infoCol = document.createElement("div");
    infoCol.className = "product-detail-info";

    // 2.1 Categoría discreta e indicador de disponibilidad
    const topMeta = document.createElement("div");
    topMeta.className = "product-detail-top-meta";

    if (product.categoria) {
      const catSpan = document.createElement("span");
      catSpan.className = "product-detail-category";
      catSpan.textContent = product.categoria;
      topMeta.appendChild(catSpan);
    }

    const availBadge = document.createElement("span");
    if (product.isOutOfStock) {
      availBadge.className = "product-detail-stock is-out";
      availBadge.textContent = "Agotado";
    } else if (product.stock !== null) {
      availBadge.className = "product-detail-stock is-ok";
      availBadge.textContent = `Disponible (${product.stock})`;
    } else {
      availBadge.className = "product-detail-stock is-ok";
      availBadge.textContent = "Disponible";
    }
    topMeta.appendChild(availBadge);
    infoCol.appendChild(topMeta);

    // 2.2 Nombre completo
    const titleEl = document.createElement("h2");
    titleEl.id = "product-detail-title";
    titleEl.className = "product-detail-title";
    titleEl.textContent = product.nombre;
    infoCol.appendChild(titleEl);

    // 2.3 Precio destacado (28-32px) + precio anterior y % real de descuento
    const priceWrap = document.createElement("div");
    priceWrap.className = "product-detail-pricing";
    const hasRealOffer =
      product.hasDiscount &&
      product.precioOriginal > 0 &&
      product.precioNumerico < product.precioOriginal;

    if (hasRealOffer) {
      const offerPrice = document.createElement("span");
      offerPrice.className = "product-detail-price is-offer";
      offerPrice.textContent = formatPrice(product);

      const origPrice = document.createElement("span");
      origPrice.className = "product-detail-original";
      origPrice.textContent = formatCurrency(product.precioOriginal);

      priceWrap.append(offerPrice, origPrice);

      if (product.descuentoPorcentaje > 0) {
        const pct = document.createElement("span");
        pct.className = "product-detail-discount";
        pct.textContent = `-${Math.round(product.descuentoPorcentaje)}%`;
        priceWrap.appendChild(pct);
      }
    } else {
      const regularPrice = document.createElement("span");
      regularPrice.className = "product-detail-price";
      regularPrice.textContent = formatPrice(product);
      priceWrap.appendChild(regularPrice);
    }
    infoCol.appendChild(priceWrap);

    // 2.4 Sección "Detalles de la prenda" (solo si existe descripción real)
    if (product.descripcion) {
      const descSection = document.createElement("div");
      descSection.className = "product-detail-section";

      const descHeading = document.createElement("h3");
      descHeading.className = "product-detail-section-title";
      descHeading.textContent = "Detalles de la prenda";

      const descEl = document.createElement("p");
      descEl.className = "product-detail-description";
      descEl.textContent = product.descripcion;

      descSection.append(descHeading, descEl);
      infoCol.appendChild(descSection);
    }

    // 2.5 Bloque organizado de tallas, colores y disponibilidad (oculta vacíos)
    const attrsList = document.createElement("dl");
    attrsList.className = "product-detail-attrs";

    const addAttr = (label, value) => {
      if (!value) return;
      const row = document.createElement("div");
      row.className = "product-detail-attr-row";
      const dt = document.createElement("dt");
      dt.textContent = label;
      const dd = document.createElement("dd");
      dd.textContent = value;
      row.append(dt, dd);
      attrsList.appendChild(row);
    };

    addAttr("Tallas", product.talla);
    addAttr("Colores", product.color);
    const stockText = product.isOutOfStock
      ? "Sin stock disponible"
      : product.stock !== null
        ? `${product.stock} ${product.stock === 1 ? "unidad disponible" : "unidades disponibles"}`
        : "Disponible";
    addAttr("Disponibilidad", stockText);
    infoCol.appendChild(attrsList);

    // 2.6 Información de modalidades de entrega (desde BABY_STORE_CONFIG.DELIVERY)
    const deliveryBox = document.createElement("div");
    deliveryBox.className = "product-detail-delivery";

    const localCfg = BABY_STORE_CONFIG.DELIVERY?.LOCAL;
    const natCfg = BABY_STORE_CONFIG.DELIVERY?.NATIONAL;

    const localLine = document.createElement("div");
    localLine.className = "product-detail-delivery-row";
    const localLabel = document.createElement("span");
    localLabel.className = "product-detail-delivery-label";
    localLabel.textContent = localCfg ? localCfg.LABEL : "Delivery local";
    const localVal = document.createElement("span");
    localVal.className = "product-detail-delivery-value";
    localVal.textContent = localCfg
      ? `${formatCurrency(localCfg.FEE)} (${localCfg.DISTRICTS.join(", ")})`
      : "S/ 5.00";
    localLine.append(localLabel, localVal);

    const natLine = document.createElement("div");
    natLine.className = "product-detail-delivery-row";
    const natLabel = document.createElement("span");
    natLabel.className = "product-detail-delivery-label";
    natLabel.textContent = natCfg ? natCfg.LABEL : "Envío nacional";
    const natVal = document.createElement("span");
    natVal.className = "product-detail-delivery-value";
    natVal.textContent = "Resto del Perú · Sujeto a coordinación";
    natLine.append(natLabel, natVal);

    deliveryBox.append(localLine, natLine);
    infoCol.appendChild(deliveryBox);

    bodyGrid.append(mediaCol, infoCol);

    // 3. Barra inferior fija de compra
    const actionsBar = document.createElement("div");
    actionsBar.className = "product-detail-actions";

    const maxStock =
      typeof product.stock === "number" && Number.isFinite(product.stock) && product.stock > 0
        ? Math.floor(product.stock)
        : 0;

    const unitPrice = Number(product.precioNumerico) || 0;

    const purchaseRow = document.createElement("div");
    purchaseRow.className = "product-detail-purchase-row";

    const totalWrap = document.createElement("div");
    totalWrap.className = "product-detail-total-wrap";
    const totalLabel = document.createElement("span");
    totalLabel.className = "product-detail-total-label";
    totalLabel.textContent = "Total de productos";
    const totalValueEl = document.createElement("strong");
    totalValueEl.id = "product-detail-total";
    totalValueEl.className = "product-detail-total-value";
    totalWrap.append(totalLabel, totalValueEl);

    const qtyWrap = document.createElement("div");
    qtyWrap.className = "product-detail-qty";

    const minusBtn = document.createElement("button");
    minusBtn.type = "button";
    minusBtn.className = "qty-btn";
    minusBtn.setAttribute("aria-label", "Disminuir cantidad");
    minusBtn.textContent = "−";

    const qtyVal = document.createElement("span");
    qtyVal.id = "product-detail-qty-value";
    qtyVal.className = "qty-value";

    const plusBtn = document.createElement("button");
    plusBtn.type = "button";
    plusBtn.className = "qty-btn";
    plusBtn.setAttribute("aria-label", "Aumentar cantidad");
    plusBtn.textContent = "+";

    qtyWrap.append(minusBtn, qtyVal, plusBtn);
    purchaseRow.append(totalWrap, qtyWrap);

    const stockHintEl = document.createElement("p");
    stockHintEl.id = "product-detail-stock-hint";
    stockHintEl.className = "product-detail-stock-hint";
    stockHintEl.hidden = true;

    const addCartBtn = document.createElement("button");
    addCartBtn.type = "button";
    addCartBtn.id = "product-detail-add-btn";
    addCartBtn.className = "btn btn-primary product-detail-add-btn";

    const syncPurchaseState = () => {
      const inCart = getCartQuantityForProduct(product.id);
      const remaining = product.isOutOfStock ? 0 : Math.max(0, maxStock - inCart);
      const canBuy = !product.isOutOfStock && remaining > 0;

      if (canBuy) {
        if (detailState.quantity > remaining) detailState.quantity = remaining;
        if (detailState.quantity < 1) detailState.quantity = 1;
      } else {
        detailState.quantity = 0;
      }

      qtyVal.textContent = String(canBuy ? detailState.quantity : 0);
      totalValueEl.textContent = formatCurrency(unitPrice * (canBuy ? detailState.quantity : 0));

      minusBtn.disabled = !canBuy || detailState.quantity <= 1;
      plusBtn.disabled = !canBuy || detailState.quantity >= remaining;
      addCartBtn.disabled = !canBuy;

      if (product.isOutOfStock) {
        addCartBtn.textContent = "Producto agotado";
        stockHintEl.hidden = true;
      } else if (remaining === 0 && maxStock > 0) {
        addCartBtn.textContent = "Stock máximo en carrito";
        stockHintEl.textContent = `Ya tienes las ${inCart} unidad(es) disponibles en tu carrito.`;
        stockHintEl.hidden = false;
      } else if (maxStock === 0) {
        addCartBtn.textContent = "No disponible";
        stockHintEl.hidden = true;
      } else {
        addCartBtn.textContent = "Agregar al carrito";
        if (inCart > 0) {
          stockHintEl.textContent = `Tienes ${inCart} en tu carrito · Puedes agregar hasta ${remaining} más.`;
          stockHintEl.hidden = false;
        } else {
          stockHintEl.hidden = true;
        }
      }
    };

    minusBtn.addEventListener("click", () => {
      if (detailState.quantity > 1) {
        detailState.quantity -= 1;
        syncPurchaseState();
      }
    });

    plusBtn.addEventListener("click", () => {
      const inCart = getCartQuantityForProduct(product.id);
      const remaining = Math.max(0, maxStock - inCart);
      if (detailState.quantity < remaining) {
        detailState.quantity += 1;
        syncPurchaseState();
      }
    });

    addCartBtn.addEventListener("click", () => {
      if (detailState.quantity < 1) return;
      if (typeof detailState.onAddToCart === "function") {
        detailState.onAddToCart(product, detailState.quantity);
      } else if (typeof CartModule !== "undefined") {
        CartModule.addItem(product, detailState.quantity);
      }
      syncPurchaseState();
    });

    syncPurchaseState();

    actionsBar.append(purchaseRow, stockHintEl, addCartBtn);
    shell.append(topbar, bodyGrid, actionsBar);

    modal.hidden = false;
    modal.setAttribute("aria-hidden", "false");
    document.body.classList.add("detail-modal-open");
    detailState.isOpen = true;

    requestAnimationFrame(() => {
      modal.classList.add("is-open");
    });

    backBtn.focus();
  }

  function closeProductDetail() {
    const modal = document.getElementById("product-detail-modal");
    if (!modal || !detailState.isOpen) return;

    modal.classList.remove("is-open");
    modal.setAttribute("aria-hidden", "true");
    document.body.classList.remove("detail-modal-open");
    detailState.isOpen = false;
    detailState.product = null;

    if (typeof window !== "undefined" && typeof window.scrollTo === "function") {
      window.scrollTo(0, detailState.savedScrollY);
    }

    detailState.closeTimer = setTimeout(() => {
      modal.hidden = true;
      detailState.closeTimer = null;
    }, 220);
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

    lightboxImg.src = src ? resolveAssetPath(src) : resolveAssetPath(BABY_STORE_CONFIG.PLACEHOLDER_IMAGE);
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
    getSiteBasePath,
    resolveAssetPath,
    detectColumnMapping,
    mapRecordToProduct,
    markBestSellers,
    filterActiveProducts,
    filterProducts,
    formatCurrency,
    formatPrice,
    showStatus,
    renderGrid,
    openProductDetail,
    closeProductDetail,
    openImageLightbox,
    closeImageLightbox,
  };
})();
