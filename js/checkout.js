/**
 * Módulo de Checkout (Confirmación de compra, validación con servidor y paso a WhatsApp).
 * No descuenta stock en el navegador ni al abrir WhatsApp: todo ocurre en Google Apps Script.
 */
const CheckoutModule = (() => {
  let currentIdempotencyKey = "";
  let lastOperationSignature = "";
  let isSubmitting = false;

  function generateIdempotencyKey() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    return `bs-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }

  function roundMoney(amount) {
    return Math.round((amount + Number.EPSILON) * 100) / 100;
  }

  function getOperationSignature(customer, items) {
    const itemsPart = items
      .map((item) => `${String(item.id).trim()}:${Number(item.quantity)}`)
      .sort()
      .join("|");

    const customerPart = [
      customer.nombre,
      customer.whatsapp,
      customer.direccion,
      customer.referencia,
      customer.metodoEntrega,
      customer.observaciones,
    ]
      .map((val) => String(val || "").trim())
      .join("|");

    return `${customerPart}::${itemsPart}`;
  }

  function getElements() {
    return {
      modal: document.getElementById("checkout-modal"),
      backdrop: document.getElementById("checkout-backdrop"),
      closeBtn: document.getElementById("checkout-close-btn"),
      formView: document.getElementById("checkout-form-view"),
      successView: document.getElementById("checkout-success-view"),
      form: document.getElementById("checkout-form"),
      summaryList: document.getElementById("checkout-summary-list"),
      summaryTotal: document.getElementById("checkout-summary-total"),
      submitBtn: document.getElementById("checkout-submit-btn"),
      errorBox: document.getElementById("checkout-error-box"),
      orderNumberEl: document.getElementById("checkout-order-number"),
      successTotalEl: document.getElementById("checkout-success-total"),
      whatsappBtn: document.getElementById("checkout-whatsapp-btn"),
      doneBtn: document.getElementById("checkout-done-btn"),
    };
  }

  function renderOrderSummary(items) {
    const { summaryList, summaryTotal } = getElements();
    if (!summaryList || !summaryTotal) return;

    summaryList.innerHTML = "";
    let total = 0;

    items.forEach((item) => {
      const subtotal = (item.precioNumerico || 0) * item.quantity;
      total += subtotal;

      const li = document.createElement("li");
      li.className = "checkout-summary-item";

      const nameSpan = document.createElement("span");
      nameSpan.textContent = `${item.quantity} × ${item.nombre}${item.talla ? ` (${item.talla})` : ""}`;

      const priceSpan = document.createElement("strong");
      priceSpan.textContent = ProductsModule.formatCurrency(subtotal);

      li.append(nameSpan, priceSpan);
      summaryList.appendChild(li);
    });

    summaryTotal.textContent = ProductsModule.formatCurrency(total);
  }

  function setError(message) {
    const { errorBox } = getElements();
    if (!errorBox) return;
    if (!message) {
      errorBox.hidden = true;
      errorBox.textContent = "";
      return;
    }
    errorBox.hidden = false;
    errorBox.textContent = message;
  }

  function openModal() {
    const items = CartModule.getItems();
    if (items.length === 0) {
      CartModule.showToast("warning", "Tu carrito está vacío", "Agrega productos antes de confirmar.");
      return;
    }

    const { modal, backdrop, formView, successView } = getElements();
    if (!modal || !backdrop) return;

    setError("");
    if (formView) formView.hidden = false;
    if (successView) successView.hidden = true;

    renderOrderSummary(items);
    CartModule.closeDrawer();

    modal.hidden = false;
    backdrop.hidden = false;
    modal.setAttribute("aria-hidden", "false");
  }

  function closeModal() {
    if (isSubmitting) return;
    const { modal, backdrop } = getElements();
    if (!modal || !backdrop) return;
    modal.hidden = true;
    backdrop.hidden = true;
    modal.setAttribute("aria-hidden", "true");
  }

  /**
   * Construye el mensaje de WhatsApp solo después de que el servidor confirmó el pedido.
   */
  function buildConfirmedWhatsAppUrl(orderId, customer, confirmedItems, confirmedTotal) {
    const lines = [
      `Hola BABY STORE, confirmé mi pedido *${orderId}*:`,
      "",
      `*Cliente:* ${customer.nombre}`,
      `*WhatsApp:* ${customer.whatsapp}`,
      `*Entrega:* ${customer.metodoEntrega}`,
      `*Dirección:* ${customer.direccion}`,
      `*Referencia:* ${customer.referencia}`,
    ];

    if (customer.observaciones) {
      lines.push(`*Observaciones:* ${customer.observaciones}`);
    }

    lines.push("", "*Productos:*");
    confirmedItems.forEach((item) => {
      const tallaInfo = item.talla ? ` (Talla: ${item.talla})` : "";
      const unitInfo = `P.U.: ${ProductsModule.formatCurrency(item.unitPrice)}`;
      const subInfo = `Subtotal: ${ProductsModule.formatCurrency(item.subtotal)}`;
      lines.push(
        `- ${item.quantity} × ${item.nombre}${tallaInfo} (${unitInfo}) — ${subInfo}`
      );
    });

    lines.push("", `*Total:* ${ProductsModule.formatCurrency(confirmedTotal)}`);

    const text = encodeURIComponent(lines.join("\n"));
    return `https://wa.me/${BABY_STORE_CONFIG.WHATSAPP_NUMBER}?text=${text}`;
  }

  /**
   * Valida que la respuesta del servidor contenga todos los datos obligatorios
   * de una compra confirmada.
   * @param {Object} result
   * @returns {boolean}
   */
  function isValidConfirmedResponse(result) {
    if (!result || result.ok !== true) return false;
    if (typeof result.orderId !== "string" || result.orderId.trim() === "") return false;
    if (typeof result.total !== "number" || !Number.isFinite(result.total) || result.total < 0) {
      return false;
    }
    if (!Array.isArray(result.items) || result.items.length === 0) return false;

    const itemsValid = result.items.every((item) => {
      if (!item || typeof item !== "object") return false;
      const hasName = typeof item.nombre === "string" && item.nombre.trim() !== "";
      const hasQty = typeof item.quantity === "number" && Number.isInteger(item.quantity) && item.quantity > 0;
      const hasUnit = typeof item.unitPrice === "number" && Number.isFinite(item.unitPrice) && item.unitPrice >= 0;
      const hasSub = typeof item.subtotal === "number" && Number.isFinite(item.subtotal) && item.subtotal >= 0;
      return hasName && hasQty && hasUnit && hasSub;
    });

    if (!itemsValid) return false;

    const sumSubtotals = roundMoney(
      result.items.reduce((acc, item) => acc + item.subtotal, 0)
    );
    const serverTotal = roundMoney(result.total);

    return sumSubtotals === serverTotal;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (isSubmitting) return;

    const {
      form,
      submitBtn,
      formView,
      successView,
      orderNumberEl,
      successTotalEl,
      whatsappBtn,
    } = getElements();

    const items = CartModule.getItems();
    if (items.length === 0) {
      setError("Tu carrito está vacío.");
      return;
    }

    const formData = new FormData(form);
    const customer = {
      nombre: String(formData.get("nombre") || "").trim(),
      whatsapp: String(formData.get("whatsapp") || "").trim(),
      direccion: String(formData.get("direccion") || "").trim(),
      referencia: String(formData.get("referencia") || "").trim(),
      metodoEntrega: String(formData.get("metodoEntrega") || "").trim(),
      observaciones: String(formData.get("observaciones") || "").trim(),
    };

    if (!customer.nombre || !customer.whatsapp || !customer.direccion || !customer.referencia || !customer.metodoEntrega) {
      setError("Por favor completa todos los campos obligatorios.");
      return;
    }

    if (!InventoryApi.isConfigured()) {
      CartModule.showToast(
        "error",
        "No se pudo procesar tu compra. Inténtalo nuevamente.",
        "Falta configurar la URL de Google Apps Script en js/config.js."
      );
      setError(
        "La conexión de escritura (APPS_SCRIPT_URL) aún no está configurada en js/config.js."
      );
      return;
    }

    // Generar clave nueva si no existe o si cambió cualquier dato de la operación
    const operationSignature = getOperationSignature(customer, items);
    if (!currentIdempotencyKey || operationSignature !== lastOperationSignature) {
      currentIdempotencyKey = generateIdempotencyKey();
      lastOperationSignature = operationSignature;
    }

    isSubmitting = true;
    setError("");
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = "Validando inventario...";
    }

    try {
      const payload = {
        idempotencyKey: currentIdempotencyKey,
        customer,
        // Solo se envían IDs y cantidades; precios y totales se calculan en el servidor
        items: items.map((item) => ({
          id: item.id,
          quantity: item.quantity,
        })),
      };

      const result = await InventoryApi.submitOrder(payload);

      if (!result || !result.ok) {
        if (result && result.code === "INSUFFICIENT_STOCK") {
          CartModule.showToast(
            "warning",
            "Stock insuficiente. Actualiza las cantidades de tu carrito."
          );
          setError(
            "Stock insuficiente para uno o más productos. Revisa las cantidades actualizadas en tu carrito."
          );
          if (window.BabyStoreApp && typeof window.BabyStoreApp.refreshCatalog === "function") {
            await window.BabyStoreApp.refreshCatalog({ silent: true });
            renderOrderSummary(CartModule.getItems());
          }
          return;
        }

        CartModule.showToast(
          "error",
          "No se pudo procesar tu compra. Inténtalo nuevamente.",
          (result && result.message) || ""
        );
        setError((result && result.message) || "No se pudo procesar tu compra.");
        return;
      }

      if (!isValidConfirmedResponse(result)) {
        CartModule.showToast(
          "error",
          "No se pudo procesar tu compra. Inténtalo nuevamente.",
          "La respuesta del servidor es incompleta o inválida."
        );
        setError("El servidor no devolvió una confirmación completa del pedido. Tu carrito no se ha modificado.");
        return;
      }

      // Compra confirmada exclusivamente con datos devueltos por el servidor
      const orderId = result.orderId.trim();
      const confirmedTotal = result.total;
      const confirmedItems = result.items;

      CartModule.showToast(
        "success",
        "¡Compra registrada correctamente!",
        `Número de pedido: ${orderId}`
      );

      if (orderNumberEl) orderNumberEl.textContent = orderId;
      if (successTotalEl) {
        successTotalEl.textContent = ProductsModule.formatCurrency(confirmedTotal);
      }

      if (whatsappBtn) {
        const waUrl = buildConfirmedWhatsAppUrl(
          orderId,
          customer,
          confirmedItems,
          confirmedTotal
        );
        whatsappBtn.onclick = () => {
          window.open(waUrl, "_blank", "noopener,noreferrer");
        };
      }

      // Limpiar clave solo cuando el pedido quedó confirmado; en reintentos se conserva
      currentIdempotencyKey = "";
      lastOperationSignature = "";
      form.reset();
      if (formView) formView.hidden = true;
      if (successView) successView.hidden = false;

      // Limpiar carrito tras confirmación del servidor
      CartModule.clear({ silent: true });

      // Actualizar catálogo en bloque independiente para no afectar la confirmación exitosa
      if (window.BabyStoreApp && typeof window.BabyStoreApp.refreshCatalog === "function") {
        try {
          await window.BabyStoreApp.refreshCatalog({ showUpdatedToast: true });
        } catch (refreshError) {
          console.warn("Pedido confirmado, pero falló la actualización visual del catálogo:", refreshError);
          CartModule.showToast(
            "info",
            "Tu pedido fue confirmado",
            "El inventario no pudo actualizarse visualmente en este momento."
          );
        }
      }
    } catch (error) {
      CartModule.showToast(
        "error",
        "No se pudo procesar tu compra. Inténtalo nuevamente.",
        error.message || ""
      );
      setError(error.message || "Error de conexión con el servidor.");
    } finally {
      isSubmitting = false;
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = "Confirmar pedido";
      }
    }
  }

  function init() {
    const { closeBtn, backdrop, form, doneBtn } = getElements();
    closeBtn?.addEventListener("click", closeModal);
    backdrop?.addEventListener("click", closeModal);
    doneBtn?.addEventListener("click", closeModal);
    form?.addEventListener("submit", handleSubmit);
  }

  return {
    init,
    openModal,
    closeModal,
  };
})();
