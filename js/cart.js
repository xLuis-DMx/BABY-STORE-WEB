/**
 * Módulo del carrito interactivo de compras, control de stock real,
 * notificaciones Toast, persistencia en localStorage, modalidades de entrega
 * (Delivery local S/ 5.00 / Envío nacional) y envío directo por WhatsApp.
 */
const CartModule = (() => {
  const STORAGE_KEY = "baby_store_cart_v1";
  const DELIVERY_STORAGE_KEY = "baby_store_delivery_v1";
  const TOAST_DURATION_MS = 3000;

  let items = loadFromStorage();
  let deliverySelection = loadDeliveryFromStorage();

  function getDeliveryConfig() {
    const fallback = {
      LOCAL: {
        ID: "local",
        LABEL: "Delivery local",
        FEE: 5.0,
        DISTRICTS: ["Cacatachi", "La Banda de Shilcayo", "Morales", "Tarapoto"],
        NOTE: "Tarifa fija de S/ 5.00 por pedido",
      },
      NATIONAL: {
        ID: "national",
        LABEL: "Envío nacional",
        FEE: null,
        NOTE: "Envíos a todo el Perú. Coordinaremos el destino, costo y condiciones del envío directamente por WhatsApp.",
      },
    };
    return (
      (typeof BABY_STORE_CONFIG !== "undefined" && BABY_STORE_CONFIG.DELIVERY) ||
      fallback
    );
  }

  function getLocalDistricts() {
    const cfg = getDeliveryConfig();
    return Array.isArray(cfg.LOCAL?.DISTRICTS) ? cfg.LOCAL.DISTRICTS : [];
  }

  function getLocalFee() {
    const cfg = getDeliveryConfig();
    const fee = Number(cfg.LOCAL?.FEE);
    return Number.isFinite(fee) && fee >= 0 ? fee : 5.0;
  }

  /**
   * Carga y migra de forma segura las preferencias de entrega desde localStorage.
   * Descarta formatos antiguos (departamento/provincia), distritos obsoletos y tarifas viejas
   * sin afectar productos ni favoritos guardados.
   */
  function loadDeliveryFromStorage() {
    const allowedDistricts = getLocalDistricts();
    try {
      const saved = localStorage.getItem(DELIVERY_STORAGE_KEY);
      const parsed = saved ? JSON.parse(saved) : null;
      if (parsed && typeof parsed === "object") {
        const mode = String(parsed.mode || "").trim();
        if (mode === "local") {
          const district = String(parsed.district || "").trim();
          const validDistrict = allowedDistricts.includes(district) ? district : "";
          const migrated = { mode: "local", district: validDistrict };
          if (parsed.department !== undefined || parsed.cost !== undefined || district !== validDistrict) {
            saveDeliveryObject(migrated);
          }
          return migrated;
        }
        if (mode === "national") {
          const migrated = { mode: "national", district: "" };
          if (parsed.district || parsed.department !== undefined || parsed.cost !== undefined) {
            saveDeliveryObject(migrated);
          }
          return migrated;
        }
        // Formato legado sin `mode`: limpiar preferencia antigua sin tocar el carrito
        if (parsed.department !== undefined || parsed.province !== undefined || parsed.district !== undefined) {
          const reset = { mode: "", district: "" };
          saveDeliveryObject(reset);
          return reset;
        }
      }
    } catch {
      // Ignorar si localStorage no está disponible
    }
    return { mode: "", district: "" };
  }

  function saveDeliveryObject(obj) {
    try {
      localStorage.setItem(DELIVERY_STORAGE_KEY, JSON.stringify(obj));
    } catch {
      // Ignorar si localStorage no está disponible
    }
  }

  function saveDeliveryToStorage() {
    saveDeliveryObject(deliverySelection);
  }

  function getSelectedDeliveryInfo() {
    const mode = deliverySelection.mode;
    const allowedDistricts = getLocalDistricts();
    const localFee = getLocalFee();

    if (mode === "local") {
      const district = allowedDistricts.includes(deliverySelection.district)
        ? deliverySelection.district
        : "";
      return {
        mode: "local",
        district,
        isReady: Boolean(district),
        fee: localFee,
        hasFee: true,
        label: ProductsModule.formatCurrency(localFee),
      };
    }

    if (mode === "national") {
      return {
        mode: "national",
        district: "",
        isReady: true,
        fee: 0,
        hasFee: false,
        label: "Sujeto a coordinación",
      };
    }

    return {
      mode: "",
      district: "",
      isReady: false,
      fee: 0,
      hasFee: false,
      label: "Selecciona modalidad",
    };
  }

  function loadFromStorage() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      const parsed = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveToStorage() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      // Ignorar si el almacenamiento local no está disponible
    }
  }

  function getValidStock(stock) {
    if (typeof stock !== "number" || !Number.isFinite(stock) || stock < 0) {
      return null;
    }
    return Math.floor(stock);
  }

  function hasStockViolation() {
    return items.some((item) => {
      const validStock = getValidStock(item.stock);
      return validStock === null || validStock === 0 || item.quantity > validStock;
    });
  }

  function getCheckoutValidationState() {
    if (items.length === 0) {
      return { canCheckout: false, reason: "" };
    }
    if (hasStockViolation()) {
      return {
        canCheckout: false,
        reason: "Ajusta las cantidades que superan el stock disponible.",
      };
    }
    const delivery = getSelectedDeliveryInfo();
    if (!delivery.mode) {
      return {
        canCheckout: false,
        reason: "Elige una modalidad de entrega para continuar.",
      };
    }
    if (delivery.mode === "local" && !delivery.district) {
      return {
        canCheckout: false,
        reason: "Selecciona tu distrito para el delivery local.",
      };
    }
    return { canCheckout: true, reason: "" };
  }

  /**
   * Muestra una notificación visual tipo Toast en la esquina superior derecha.
   */
  function showToast(type, title, message = "") {
    const container = document.getElementById("toast-container");
    if (!container) return;

    const toast = document.createElement("div");
    toast.className = `toast toast-${type}`;
    toast.setAttribute("role", "status");

    const titleEl = document.createElement("span");
    titleEl.className = "toast-title";
    titleEl.textContent = title;
    toast.appendChild(titleEl);

    if (message) {
      const msgEl = document.createElement("span");
      msgEl.className = "toast-message";
      msgEl.textContent = message;
      toast.appendChild(msgEl);
    }

    container.appendChild(toast);

    setTimeout(() => {
      toast.classList.add("is-leaving");
      setTimeout(() => {
        toast.remove();
      }, 250);
    }, TOAST_DURATION_MS);
  }

  /**
   * Agrega un producto al carrito validando su stock real desde Google Sheets.
   * @param {Object} product
   * @param {number} [quantity=1]
   */
  function addItem(product, quantity = 1) {
    const validStock = getValidStock(product?.stock);
    const qtyToAdd = Math.max(1, Math.floor(Number(quantity) || 1));

    if (validStock === null) {
      showToast(
        "error",
        "Error al agregar el producto",
        `No se pudo verificar el stock disponible para "${product?.nombre || "este producto"}".`
      );
      return false;
    }

    if (validStock === 0 || product.isOutOfStock) {
      showToast(
        "error",
        "Producto agotado",
        `"${product.nombre}" tiene stock 0 y no se puede agregar al carrito.`
      );
      return false;
    }

    const existing = items.find((item) => item.id === product.id);
    if (existing) {
      existing.stock = validStock;
      existing.precioNumerico = product.precioNumerico || 0;

      if (existing.quantity >= validStock) {
        saveToStorage();
        render();
        showToast(
          "warning",
          "Has alcanzado el stock máximo disponible",
          `${product.nombre} (Stock máximo: ${validStock}).`
        );
        return false;
      }

      const nextQty = Math.min(validStock, existing.quantity + qtyToAdd);
      const reachedLimit = existing.quantity + qtyToAdd > validStock;
      existing.quantity = nextQty;
      saveToStorage();
      render();
      if (reachedLimit) {
        showToast(
          "warning",
          "Cantidad ajustada al stock disponible",
          `${product.nombre} (Máximo: ${validStock}).`
        );
      } else {
        showToast(
          "success",
          "¡Producto agregado correctamente al carrito!",
          product.nombre
        );
      }
      return true;
    }

    const initialQty = Math.min(validStock, qtyToAdd);
    items.push({
      id: product.id,
      nombre: product.nombre,
      precioNumerico: product.precioNumerico || 0,
      precioOriginal: product.precioOriginal || product.precioNumerico || 0,
      hasDiscount: Boolean(product.hasDiscount),
      descuentoPorcentaje: product.descuentoPorcentaje || 0,
      imagen: product.imagen || BABY_STORE_CONFIG.PLACEHOLDER_IMAGE,
      talla: product.talla || "",
      stock: validStock,
      quantity: initialQty,
    });

    saveToStorage();
    render();
    showToast(
      "success",
      "¡Producto agregado correctamente al carrito!",
      product.nombre
    );
    return true;
  }

  function increaseQuantity(productId) {
    const item = items.find((entry) => entry.id === productId);
    if (!item) return;

    const validStock = getValidStock(item.stock);
    if (validStock === null) {
      showToast(
        "error",
        "Stock no disponible",
        `No se pudo validar el stock actual de "${item.nombre}".`
      );
      return;
    }

    if (item.quantity >= validStock) {
      showToast(
        "warning",
        "Has alcanzado el stock máximo disponible",
        `${item.nombre} (Máximo: ${validStock}).`
      );
      return;
    }

    item.quantity += 1;
    saveToStorage();
    render();
  }

  function decreaseQuantity(productId) {
    const item = items.find((entry) => entry.id === productId);
    if (!item || item.quantity <= 1) return;

    item.quantity -= 1;
    saveToStorage();
    render();
  }

  function removeItem(productId) {
    const item = items.find((entry) => entry.id === productId);
    if (!item) return;

    items = items.filter((entry) => entry.id !== productId);
    saveToStorage();
    render();
    showToast("info", "Producto eliminado del carrito", item.nombre);
  }

  function clear(options = {}) {
    if (items.length === 0) return;
    if (options.confirm) {
      const accepted =
        typeof window !== "undefined" && typeof window.confirm === "function"
          ? window.confirm("¿Seguro que deseas vaciar todos los productos de tu carrito?")
          : true;
      if (!accepted) return;
    }

    items = [];
    saveToStorage();
    render();
    if (!options.silent) {
      showToast("info", "Carrito vaciado", "Se eliminaron todos los productos.");
    }
  }

  function getItems() {
    return items.map((item) => ({ ...item }));
  }

  function setDeliveryMode(mode) {
    if (mode !== "local" && mode !== "national") return;
    deliverySelection.mode = mode;
    if (mode === "national") {
      deliverySelection.district = "";
    } else if (!getLocalDistricts().includes(deliverySelection.district)) {
      deliverySelection.district = "";
    }
    saveDeliveryToStorage();
    render();
  }

  function setLocalDistrict(district) {
    const clean = String(district || "").trim();
    deliverySelection.district = getLocalDistricts().includes(clean) ? clean : "";
    saveDeliveryToStorage();
    render();
  }

  function syncWithCatalog(activeProducts) {
    if (items.length === 0) return;

    const productById = new Map(activeProducts.map((p) => [p.id, p]));
    const updatedItems = [];
    const notices = [];

    items.forEach((item) => {
      const currentProduct = productById.get(item.id);
      if (!currentProduct) {
        notices.push({
          type: "warning",
          title: "Producto retirado del carrito",
          message: `"${item.nombre}" ya no está disponible en el catálogo.`,
        });
        return;
      }

      const validStock = getValidStock(currentProduct.stock);
      if (validStock === 0) {
        notices.push({
          type: "warning",
          title: "Producto sin stock",
          message: `"${currentProduct.nombre}" se agotó y fue retirado del carrito.`,
        });
        return;
      }

      let nextQty = Math.max(1, Number(item.quantity) || 1);
      if (validStock !== null && nextQty > validStock) {
        nextQty = validStock;
        notices.push({
          type: "warning",
          title: "Cantidad ajustada por stock",
          message: `"${currentProduct.nombre}" se ajustó a ${validStock} unidad(es) disponibles.`,
        });
      }

      updatedItems.push({
        id: currentProduct.id,
        nombre: currentProduct.nombre,
        precioNumerico: currentProduct.precioNumerico || 0,
        precioOriginal:
          currentProduct.precioOriginal || currentProduct.precioNumerico || 0,
        hasDiscount: Boolean(currentProduct.hasDiscount),
        descuentoPorcentaje: currentProduct.descuentoPorcentaje || 0,
        imagen: currentProduct.imagen || BABY_STORE_CONFIG.PLACEHOLDER_IMAGE,
        talla: currentProduct.talla || "",
        stock: validStock,
        quantity: nextQty,
      });
    });

    items = updatedItems;
    saveToStorage();
    render();

    notices.forEach((notice) => showToast(notice.type, notice.title, notice.message));
  }

  function getTotalCount() {
    return items.reduce((acc, item) => acc + item.quantity, 0);
  }

  function getSubtotalAmount() {
    return items.reduce((acc, item) => acc + item.precioNumerico * item.quantity, 0);
  }

  /**
   * Genera el enlace de WhatsApp con formato legible y profesional
   * diferenciado entre Delivery local (S/ 5.00) y Envío nacional (sujeto a coordinación).
   * @returns {string}
   */
  function buildWhatsAppUrl() {
    const subtotalAmount = getSubtotalAmount();
    const delivery = getSelectedDeliveryInfo();
    const lines = [
      "Hola ABI STORE, deseo realizar un pedido.",
      "",
      "*MI PEDIDO*",
    ];

    items.forEach((item) => {
      const unitFormatted = ProductsModule.formatCurrency(item.precioNumerico);
      const itemSubtotalFormatted = ProductsModule.formatCurrency(
        item.precioNumerico * item.quantity
      );
      lines.push("", `${item.quantity} × ${item.nombre}`);
      if (item.talla) {
        lines.push(`Talla: ${item.talla}`);
      }
      if (item.hasDiscount && item.precioOriginal > item.precioNumerico) {
        const origFormatted = ProductsModule.formatCurrency(item.precioOriginal);
        const pct =
          item.descuentoPorcentaje > 0
            ? ` (-${Math.round(item.descuentoPorcentaje)}%)`
            : "";
        lines.push(`Precio unitario: ${unitFormatted} (Antes: ${origFormatted}${pct})`);
      } else {
        lines.push(`Precio unitario: ${unitFormatted}`);
      }
      lines.push(`Importe: ${itemSubtotalFormatted}`);
    });

    lines.push("", "*MODALIDAD DE ENTREGA*");

    if (delivery.mode === "local") {
      const totalToPay = subtotalAmount + delivery.fee;
      lines.push("Delivery local");
      if (delivery.district) {
        lines.push(`Distrito: ${delivery.district}`);
      }
      lines.push(
        "",
        "*RESUMEN DEL PEDIDO*",
        `Subtotal: ${ProductsModule.formatCurrency(subtotalAmount)}`,
        `Delivery: ${ProductsModule.formatCurrency(delivery.fee)}`,
        "",
        `*TOTAL A PAGAR: ${ProductsModule.formatCurrency(totalToPay)}*`
      );
    } else {
      lines.push(
        "Envío nacional",
        "",
        "*RESUMEN DEL PEDIDO*",
        `Total de productos: ${ProductsModule.formatCurrency(subtotalAmount)}`,
        "Costo de envío: Sujeto a coordinación",
        "",
        "Deseo coordinar el destino y costo del envío."
      );
    }

    const message = encodeURIComponent(lines.join("\n"));
    return `https://wa.me/${BABY_STORE_CONFIG.WHATSAPP_NUMBER}?text=${message}`;
  }

  /**
   * Abre WhatsApp con el resumen del pedido SIN vaciar el carrito automáticamente.
   */
  function checkoutWhatsApp() {
    const validation = getCheckoutValidationState();
    if (!validation.canCheckout) {
      showToast(
        "warning",
        "Completa tu pedido",
        validation.reason || "Revisa tu carrito antes de continuar."
      );
      return;
    }

    const waUrl = buildWhatsAppUrl();
    showToast("info", "Abriendo WhatsApp...", "Tu carrito se conservará guardado.");

    const popup = window.open(waUrl, "_blank", "noopener,noreferrer");
    if (!popup) {
      window.location.href = waUrl;
    }
  }

  function createTrashIconSvg() {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", "16");
    svg.setAttribute("height", "16");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");

    const p1 = document.createElementNS(ns, "polyline");
    p1.setAttribute("points", "3 6 5 6 21 6");
    const p2 = document.createElementNS(ns, "path");
    p2.setAttribute("d", "M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2");
    svg.append(p1, p2);
    return svg;
  }

  function createBagEmptyIconSvg() {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", "40");
    svg.setAttribute("height", "40");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.6");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");

    const p1 = document.createElementNS(ns, "path");
    p1.setAttribute("d", "M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z");
    const l1 = document.createElementNS(ns, "line");
    l1.setAttribute("x1", "3");
    l1.setAttribute("y1", "6");
    l1.setAttribute("x2", "21");
    l1.setAttribute("y2", "6");
    const p2 = document.createElementNS(ns, "path");
    p2.setAttribute("d", "M16 10a4 4 0 0 1-8 0");
    svg.append(p1, l1, p2);
    return svg;
  }

  function syncDeliveryUI() {
    const modeButtons = document.querySelectorAll(".cart-mode-card[data-delivery-mode]");
    const localBox = document.getElementById("cart-local-district-box");
    const districtSelect = document.getElementById("cart-local-district");
    const nationalBox = document.getElementById("cart-national-info-box");

    modeButtons.forEach((btn) => {
      const isSelected = btn.dataset.deliveryMode === deliverySelection.mode;
      btn.classList.toggle("is-selected", isSelected);
      btn.setAttribute("aria-pressed", String(isSelected));
    });

    if (localBox) {
      localBox.hidden = deliverySelection.mode !== "local";
    }
    if (districtSelect && districtSelect.value !== deliverySelection.district) {
      districtSelect.value = deliverySelection.district;
    }
    if (nationalBox) {
      nationalBox.hidden = deliverySelection.mode !== "national";
    }
  }

  function render() {
    const countEl = document.getElementById("cart-count");
    const unitsEl = document.getElementById("cart-units-summary");
    const itemsEl = document.getElementById("cart-items");
    const bodyDetailsEl = document.getElementById("cart-body-details");
    const footerEl = document.getElementById("cart-drawer-footer");
    const subtotalEl = document.getElementById("cart-subtotal");
    const deliveryLabelEl = document.getElementById("cart-delivery-label");
    const deliveryEl = document.getElementById("cart-delivery");
    const totalLabelEl = document.getElementById("cart-total-label");
    const totalEl = document.getElementById("cart-total");
    const totalNoteEl = document.getElementById("cart-total-note");
    const hintEl = document.getElementById("cart-validation-hint");
    const clearBtn = document.getElementById("cart-clear-btn");
    const checkoutBtn = document.getElementById("cart-checkout-btn");

    if (!countEl || !itemsEl || !totalEl || !clearBtn) return;

    const totalUnits = getTotalCount();
    const subtotalAmount = getSubtotalAmount();
    const delivery = getSelectedDeliveryInfo();
    const validation = getCheckoutValidationState();
    const subtotalFormatted = ProductsModule.formatCurrency(subtotalAmount);

    countEl.textContent = String(totalUnits);
    if (unitsEl) {
      unitsEl.textContent =
        totalUnits === 1 ? "1 unidad" : `${totalUnits} unidades`;
    }

    syncDeliveryUI();

    if (subtotalEl) {
      subtotalEl.textContent = subtotalFormatted;
    }

    if (delivery.mode === "local") {
      const totalToPay = subtotalAmount + delivery.fee;
      if (deliveryLabelEl) deliveryLabelEl.textContent = "Delivery";
      if (deliveryEl) deliveryEl.textContent = ProductsModule.formatCurrency(delivery.fee);
      if (totalLabelEl) totalLabelEl.textContent = "Total a pagar";
      totalEl.textContent = ProductsModule.formatCurrency(totalToPay);
      if (totalNoteEl) totalNoteEl.hidden = true;
    } else if (delivery.mode === "national") {
      if (deliveryLabelEl) deliveryLabelEl.textContent = "Envío";
      if (deliveryEl) deliveryEl.textContent = "Sujeto a coordinación";
      if (totalLabelEl) totalLabelEl.textContent = "Total de productos";
      totalEl.textContent = subtotalFormatted;
      if (totalNoteEl) {
        totalNoteEl.textContent = "+ Costo de envío por coordinar";
        totalNoteEl.hidden = false;
      }
    } else {
      if (deliveryLabelEl) deliveryLabelEl.textContent = "Envío";
      if (deliveryEl) deliveryEl.textContent = "Selecciona modalidad";
      if (totalLabelEl) totalLabelEl.textContent = "Total de productos";
      totalEl.textContent = subtotalFormatted;
      if (totalNoteEl) totalNoteEl.hidden = true;
    }

    clearBtn.disabled = items.length === 0;
    if (checkoutBtn) {
      checkoutBtn.disabled = !validation.canCheckout;
    }
    if (hintEl) {
      if (items.length > 0 && !validation.canCheckout && validation.reason) {
        hintEl.textContent = validation.reason;
        hintEl.hidden = false;
      } else {
        hintEl.textContent = "";
        hintEl.hidden = true;
      }
    }

    if (bodyDetailsEl) {
      bodyDetailsEl.hidden = items.length === 0;
    }
    if (footerEl) {
      footerEl.hidden = items.length === 0;
    }

    itemsEl.innerHTML = "";
    if (items.length === 0) {
      const emptyBox = document.createElement("div");
      emptyBox.className = "cart-empty-state";

      const iconWrap = document.createElement("span");
      iconWrap.className = "cart-empty-icon";
      iconWrap.appendChild(createBagEmptyIconSvg());

      const emptyTitle = document.createElement("h3");
      emptyTitle.textContent = "Tu carrito está vacío";

      const emptyDesc = document.createElement("p");
      emptyDesc.textContent = "Agrega tus prendas favoritas para preparar tu pedido.";

      const basePath =
        typeof ProductsModule !== "undefined" &&
        typeof ProductsModule.getSiteBasePath === "function"
          ? ProductsModule.getSiteBasePath()
          : "";
      const exploreLink = document.createElement("a");
      exploreLink.href = `${basePath}catalogo/`;
      exploreLink.className = "btn btn-primary btn-sm cart-empty-cta";
      exploreLink.textContent = "Explorar catálogo";
      exploreLink.addEventListener("click", closeDrawer);

      emptyBox.append(iconWrap, emptyTitle, emptyDesc, exploreLink);
      itemsEl.appendChild(emptyBox);
      return;
    }

    items.forEach((item) => {
      const validStock = getValidStock(item.stock);
      const reachedMax = validStock !== null && item.quantity >= validStock;
      const exceedsStock = validStock !== null && item.quantity > validStock;
      const unitPriceFormatted = ProductsModule.formatCurrency(item.precioNumerico);
      const itemSubtotalFormatted = ProductsModule.formatCurrency(
        item.precioNumerico * item.quantity
      );

      const card = document.createElement("article");
      card.className = "cart-item";

      const img = document.createElement("img");
      const placeholderSrc =
        typeof ProductsModule !== "undefined" &&
        typeof ProductsModule.resolveAssetPath === "function"
          ? ProductsModule.resolveAssetPath(BABY_STORE_CONFIG.PLACEHOLDER_IMAGE)
          : BABY_STORE_CONFIG.PLACEHOLDER_IMAGE;
      const rawCartImg = item.imagen || item.fotografia || "";
      img.src =
        rawCartImg &&
        typeof ProductsModule !== "undefined" &&
        typeof ProductsModule.resolveAssetPath === "function"
          ? ProductsModule.resolveAssetPath(rawCartImg)
          : rawCartImg || placeholderSrc;
      img.alt = item.nombre;
      img.addEventListener("error", () => {
        if (img.dataset.fallbackApplied !== "1") {
          img.dataset.fallbackApplied = "1";
          img.src = placeholderSrc;
        }
      });

      const info = document.createElement("div");
      info.className = "cart-item-info";

      const topRow = document.createElement("div");
      topRow.className = "cart-item-top";

      const title = document.createElement("p");
      title.className = "cart-item-title";
      title.textContent = item.nombre;

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "cart-remove-btn";
      removeBtn.setAttribute("aria-label", `Eliminar ${item.nombre}`);
      removeBtn.title = "Eliminar producto";
      removeBtn.appendChild(createTrashIconSvg());
      removeBtn.addEventListener("click", () => removeItem(item.id));

      topRow.append(title, removeBtn);

      const metaRow = document.createElement("div");
      metaRow.className = "cart-item-meta";
      if (item.talla) {
        const tallaEl = document.createElement("span");
        tallaEl.className = "cart-item-size";
        tallaEl.textContent = `Talla: ${item.talla}`;
        metaRow.appendChild(tallaEl);
      }

      const priceRow = document.createElement("div");
      priceRow.className = "cart-item-unit-row";
      if (item.hasDiscount && item.precioOriginal > item.precioNumerico) {
        const offerSpan = document.createElement("span");
        offerSpan.className = "cart-item-offer-price";
        offerSpan.textContent = unitPriceFormatted;

        const origSpan = document.createElement("span");
        origSpan.className = "cart-item-original-price";
        origSpan.textContent = ProductsModule.formatCurrency(item.precioOriginal);

        priceRow.append(offerSpan, origSpan);
        if (item.descuentoPorcentaje > 0) {
          const badgeSpan = document.createElement("span");
          badgeSpan.className = "cart-item-discount";
          badgeSpan.textContent = `-${Math.round(item.descuentoPorcentaje)}%`;
          priceRow.appendChild(badgeSpan);
        }
      } else {
        const unitSpan = document.createElement("span");
        unitSpan.className = "cart-item-unit-price";
        unitSpan.textContent = unitPriceFormatted;
        priceRow.appendChild(unitSpan);
      }

      const controlsRow = document.createElement("div");
      controlsRow.className = "cart-item-controls-row";

      const qtyControl = document.createElement("div");
      qtyControl.className = "qty-control";

      const minusBtn = document.createElement("button");
      minusBtn.type = "button";
      minusBtn.className = "qty-btn";
      minusBtn.setAttribute("aria-label", `Disminuir cantidad de ${item.nombre}`);
      minusBtn.textContent = "−";
      minusBtn.disabled = item.quantity <= 1;
      minusBtn.addEventListener("click", () => decreaseQuantity(item.id));

      const qtyValue = document.createElement("span");
      qtyValue.className = "qty-value";
      qtyValue.textContent = String(item.quantity);

      const plusBtn = document.createElement("button");
      plusBtn.type = "button";
      plusBtn.className = "qty-btn";
      plusBtn.setAttribute("aria-label", `Aumentar cantidad de ${item.nombre}`);
      plusBtn.textContent = "+";
      plusBtn.disabled = validStock === null || reachedMax;
      plusBtn.addEventListener("click", () => increaseQuantity(item.id));

      qtyControl.append(minusBtn, qtyValue, plusBtn);

      const subtotalLabel = document.createElement("span");
      subtotalLabel.className = "cart-item-subtotal";
      subtotalLabel.textContent = itemSubtotalFormatted;

      controlsRow.append(qtyControl, subtotalLabel);
      info.append(topRow);
      if (item.talla) info.append(metaRow);
      info.append(priceRow, controlsRow);

      if (validStock === null) {
        const invalidMsg = document.createElement("p");
        invalidMsg.className = "cart-item-max-msg";
        invalidMsg.textContent = "Stock no disponible para validar.";
        info.appendChild(invalidMsg);
      } else if (exceedsStock) {
        const overMsg = document.createElement("p");
        overMsg.className = "cart-item-max-msg is-error";
        overMsg.textContent = `Supera el stock disponible (máx. ${validStock}).`;
        info.appendChild(overMsg);
      } else if (reachedMax) {
        const maxMsg = document.createElement("p");
        maxMsg.className = "cart-item-max-msg";
        maxMsg.textContent = "Stock máximo alcanzado";
        info.appendChild(maxMsg);
      }

      card.append(img, info);
      itemsEl.appendChild(card);
    });
  }

  function openDrawer() {
    const toggleBtn = document.getElementById("cart-toggle-btn");
    const drawer = document.getElementById("cart-drawer");
    const backdrop = document.getElementById("cart-backdrop");
    if (!drawer || !backdrop) return;
    drawer.classList.add("is-open");
    drawer.setAttribute("aria-hidden", "false");
    toggleBtn?.setAttribute("aria-expanded", "true");
    backdrop.hidden = false;
    document.body.classList.add("cart-open");
  }

  function closeDrawer() {
    const toggleBtn = document.getElementById("cart-toggle-btn");
    const drawer = document.getElementById("cart-drawer");
    const backdrop = document.getElementById("cart-backdrop");
    if (!drawer || !backdrop) return;
    drawer.classList.remove("is-open");
    drawer.setAttribute("aria-hidden", "true");
    toggleBtn?.setAttribute("aria-expanded", "false");
    backdrop.hidden = true;
    document.body.classList.remove("cart-open");
  }

  function initDeliveryControls() {
    const districtSelect = document.getElementById("cart-local-district");
    const modeButtons = document.querySelectorAll(".cart-mode-card[data-delivery-mode]");

    if (districtSelect) {
      districtSelect.innerHTML = "";
      const placeholder = document.createElement("option");
      placeholder.value = "";
      placeholder.textContent = "Selecciona tu distrito";
      districtSelect.appendChild(placeholder);

      getLocalDistricts().forEach((district) => {
        const opt = document.createElement("option");
        opt.value = district;
        opt.textContent = district;
        districtSelect.appendChild(opt);
      });

      districtSelect.value = deliverySelection.district;
      districtSelect.addEventListener("change", () => {
        setLocalDistrict(districtSelect.value);
      });
    }

    modeButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        const mode = btn.dataset.deliveryMode;
        if (mode) setDeliveryMode(mode);
      });
    });
  }

  function initDrawerControls() {
    const toggleBtn = document.getElementById("cart-toggle-btn");
    const closeBtn = document.getElementById("cart-close-btn");
    const clearBtn = document.getElementById("cart-clear-btn");
    const checkoutBtn = document.getElementById("cart-checkout-btn");
    const backdrop = document.getElementById("cart-backdrop");

    toggleBtn?.addEventListener("click", openDrawer);
    closeBtn?.addEventListener("click", closeDrawer);
    backdrop?.addEventListener("click", closeDrawer);
    clearBtn?.addEventListener("click", () => clear({ confirm: true }));
    checkoutBtn?.addEventListener("click", checkoutWhatsApp);

    initDeliveryControls();
    render();
  }

  return {
    addItem,
    increaseQuantity,
    decreaseQuantity,
    removeItem,
    clear,
    getItems,
    setDeliveryMode,
    setLocalDistrict,
    getSelectedDeliveryInfo,
    getCheckoutValidationState,
    openDrawer,
    closeDrawer,
    buildWhatsAppUrl,
    checkoutWhatsApp,
    syncWithCatalog,
    showToast,
    render,
    initDrawerControls,
  };
})();
