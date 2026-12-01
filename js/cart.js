/**
 * Módulo del carrito interactivo de compras, control de stock real,
 * notificaciones Toast, persistencia en localStorage y envío por WhatsApp.
 */
const CartModule = (() => {
  const STORAGE_KEY = "baby_store_cart_v1";
  const TOAST_DURATION_MS = 3000;
  let items = loadFromStorage();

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

  /**
   * Valida si el stock recibido de Google Sheets es un número válido (>= 0).
   * @param {unknown} stock
   * @returns {number|null}
   */
  function getValidStock(stock) {
    if (typeof stock !== "number" || !Number.isFinite(stock) || stock < 0) {
      return null;
    }
    return Math.floor(stock);
  }

  /**
   * Muestra una notificación visual tipo Toast en la esquina superior derecha.
   * @param {"success"|"warning"|"error"|"info"} type
   * @param {string} title
   * @param {string} message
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
   */
  function addItem(product) {
    const validStock = getValidStock(product?.stock);

    if (validStock === null) {
      showToast(
        "error",
        "Error al agregar el producto",
        `No se pudo verificar el stock disponible para "${product?.nombre || "este producto"}".`
      );
      return;
    }

    if (validStock === 0 || product.isOutOfStock) {
      showToast(
        "error",
        "Producto agotado",
        `"${product.nombre}" tiene stock 0 y no se puede agregar al carrito.`
      );
      return;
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
        return;
      }

      existing.quantity += 1;
    } else {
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
        quantity: 1,
      });
    }

    saveToStorage();
    render();
    showToast(
      "success",
      "¡Producto agregado correctamente al carrito!",
      product.nombre
    );
  }

  /**
   * Aumenta en 1 la cantidad de un producto respetando el stock disponible.
   * @param {string} productId
   */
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

  /**
   * Disminuye en 1 la cantidad de un producto (mínimo 1).
   * @param {string} productId
   */
  function decreaseQuantity(productId) {
    const item = items.find((entry) => entry.id === productId);
    if (!item || item.quantity <= 1) return;

    item.quantity -= 1;
    saveToStorage();
    render();
  }

  /**
   * Elimina un producto del carrito y notifica al cliente.
   * @param {string} productId
   */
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

  /**
   * Sincroniza las cantidades guardadas en localStorage contra el stock real de Google Sheets.
   * @param {Object[]} activeProducts
   */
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
   * Genera el enlace de WhatsApp con nombre, cantidad, precio y total en Soles.
   * @returns {string}
   */
  function buildWhatsAppUrl() {
    const totalAmount = getSubtotalAmount();
    const lines = [
      "Hola ABI STORE, quiero realizar el siguiente pedido:",
      "",
      ...items.map((item) => {
        const tallaInfo = item.talla ? ` (Talla: ${item.talla})` : "";
        const unitPrice = ProductsModule.formatCurrency(item.precioNumerico);
        const itemSubtotal = ProductsModule.formatCurrency(
          item.precioNumerico * item.quantity
        );
        if (item.hasDiscount && item.precioOriginal > item.precioNumerico) {
          const originalFormatted = ProductsModule.formatCurrency(
            item.precioOriginal
          );
          const pctLabel =
            item.descuentoPorcentaje > 0
              ? ` (-${Math.round(item.descuentoPorcentaje)}%)`
              : "";
          return `- ${item.quantity} × ${item.nombre}${tallaInfo} — Antes: ${originalFormatted}${pctLabel} | Oferta: ${unitPrice} | Subtotal: ${itemSubtotal}`;
        }
        return `- ${item.quantity} × ${item.nombre}${tallaInfo} — Precio: ${unitPrice} | Subtotal: ${itemSubtotal}`;
      }),
      "",
      `Total de unidades: ${getTotalCount()}`,
      `Total de la compra: ${ProductsModule.formatCurrency(totalAmount)}`,
    ];

    const message = encodeURIComponent(lines.join("\n"));
    return `https://wa.me/${BABY_STORE_CONFIG.WHATSAPP_NUMBER}?text=${message}`;
  }

  function generateQuickOrderKey() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    return `wa-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }

  function checkoutWhatsApp() {
    if (!Array.isArray(items) || items.length === 0) {
      showToast("warning", "Tu carrito está vacío", "Agrega productos antes de enviar tu pedido.");
      return;
    }

    const waUrl = buildWhatsAppUrl();
    const orderItems = items.map((item) => ({
      id: item.id,
      quantity: item.quantity,
    }));

    // Registrar pedido como PENDIENTE en segundo plano si la API está disponible (sin descontar stock)
    if (typeof InventoryApi !== "undefined" && InventoryApi.isConfigured()) {
      InventoryApi.submitOrder({
        idempotencyKey: generateQuickOrderKey(),
        customer: {
          nombre: "Pedido vía WhatsApp",
          whatsapp: "-",
          direccion: "Por coordinar en WhatsApp",
          referencia: "-",
          metodoEntrega: "WhatsApp",
          observaciones: "",
        },
        items: orderItems,
      }).catch(() => {
        // No interrumpir el envío por WhatsApp si falla el registro en segundo plano
      });
    }

    clear({ silent: true });
    closeDrawer();
    showToast("success", "¡Pedido enviado por WhatsApp!", "Abriendo WhatsApp con tu resumen...");

    // Abrir WhatsApp directamente; si el navegador bloquea ventanas emergentes, redirigir en la misma pestaña
    const popup = window.open(waUrl, "_blank", "noopener,noreferrer");
    if (!popup) {
      window.location.href = waUrl;
    }
  }

  function render() {
    const countEl = document.getElementById("cart-count");
    const unitsEl = document.getElementById("cart-units-summary");
    const itemsEl = document.getElementById("cart-items");
    const subtotalEl = document.getElementById("cart-subtotal");
    const totalEl = document.getElementById("cart-total");
    const clearBtn = document.getElementById("cart-clear-btn");
    const checkoutBtn = document.getElementById("cart-checkout-btn");

    if (!countEl || !itemsEl || !totalEl || !clearBtn) return;

    const totalUnits = getTotalCount();
    const totalAmount = getSubtotalAmount();
    const formattedTotal = ProductsModule.formatCurrency(totalAmount);

    countEl.textContent = String(totalUnits);
    if (unitsEl) {
      unitsEl.textContent =
        totalUnits === 1 ? "1 unidad" : `${totalUnits} unidades`;
    }
    if (subtotalEl) {
      subtotalEl.textContent = formattedTotal;
    }
    totalEl.textContent = formattedTotal;

    clearBtn.disabled = items.length === 0;
    if (checkoutBtn) {
      checkoutBtn.disabled = items.length === 0;
    }

    itemsEl.innerHTML = "";
    if (items.length === 0) {
      const empty = document.createElement("p");
      empty.className = "cart-empty";
      empty.textContent = "Tu carrito está vacío.";
      itemsEl.appendChild(empty);
      return;
    }

    items.forEach((item) => {
      const validStock = getValidStock(item.stock);
      const reachedMax = validStock !== null && item.quantity >= validStock;
      const unitPriceFormatted = ProductsModule.formatCurrency(item.precioNumerico);
      const itemSubtotalFormatted = ProductsModule.formatCurrency(
        item.precioNumerico * item.quantity
      );

      const row = document.createElement("div");
      row.className = "cart-item";

      const img = document.createElement("img");
      img.src = item.imagen || item.fotografia || BABY_STORE_CONFIG.PLACEHOLDER_IMAGE;
      img.alt = item.nombre;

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
      removeBtn.textContent = "Eliminar";
      removeBtn.addEventListener("click", () => removeItem(item.id));

      topRow.append(title, removeBtn);

      const meta = document.createElement("p");
      meta.className = "cart-item-meta";
      if (item.hasDiscount && item.precioOriginal > item.precioNumerico) {
        meta.append("Precio: ");
        const origSpan = document.createElement("span");
        origSpan.className = "cart-item-original-price";
        origSpan.textContent = ProductsModule.formatCurrency(item.precioOriginal);
        const offerSpan = document.createElement("span");
        offerSpan.className = "cart-item-offer-price";
        offerSpan.textContent = ` ${unitPriceFormatted}`;
        meta.append(origSpan, offerSpan);
        if (item.descuentoPorcentaje > 0) {
          const badgeSpan = document.createElement("span");
          badgeSpan.className = "cart-item-discount";
          badgeSpan.textContent = `-${Math.round(item.descuentoPorcentaje)}%`;
          meta.append(" ", badgeSpan);
        }
        if (item.talla) {
          meta.append(` · Talla ${item.talla}`);
        }
      } else {
        meta.textContent = `Precio unitario: ${unitPriceFormatted}${item.talla ? ` · Talla ${item.talla}` : ""}`;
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
      subtotalLabel.textContent = `Subtotal: ${itemSubtotalFormatted}`;

      controlsRow.append(qtyControl, subtotalLabel);
      info.append(topRow, meta, controlsRow);

      if (validStock === null) {
        const invalidMsg = document.createElement("p");
        invalidMsg.className = "cart-item-max-msg";
        invalidMsg.textContent = "Stock no válido; no es posible aumentar la cantidad.";
        info.appendChild(invalidMsg);
      } else if (reachedMax) {
        const maxMsg = document.createElement("p");
        maxMsg.className = "cart-item-max-msg";
        maxMsg.textContent = "Has alcanzado el stock máximo disponible";
        info.appendChild(maxMsg);
      }

      row.append(img, info);
      itemsEl.appendChild(row);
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
    clearBtn?.addEventListener("click", () => clear());
    checkoutBtn?.addEventListener("click", checkoutWhatsApp);

    render();
  }

  return {
    addItem,
    increaseQuantity,
    decreaseQuantity,
    removeItem,
    clear,
    getItems,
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
