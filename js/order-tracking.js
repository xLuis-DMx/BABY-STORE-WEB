/**
 * Módulo de Seguimiento de Pedidos.
 * Consulta únicamente el pedido solicitado mediante el Cloudflare Worker / Apps Script
 * sin exponer datos personales del comprador.
 */
const OrderTrackingModule = (() => {
  const TIMELINE_STEPS = [
    { key: "Pendiente", label: "Pedido recibido" },
    { key: "Confirmado", label: "Confirmado" },
    { key: "En preparación", label: "En preparación" },
    { key: "Enviado", label: "Enviado" },
    { key: "Entregado", label: "Entregado" },
  ];

  const STATUS_CLASS_MAP = {
    "pendiente": "status-pendiente",
    "confirmado": "status-confirmado",
    "en preparacion": "status-preparacion",
    "enviado": "status-enviado",
    "entregado": "status-entregado",
    "cancelado": "status-cancelado",
  };

  function normalizeText(value) {
    return String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .toLowerCase();
  }

  function getElements() {
    return {
      form: document.getElementById("order-tracking-form"),
      input: document.getElementById("tracking-order-id"),
      submitBtn: document.getElementById("tracking-submit-btn"),
      statusBox: document.getElementById("tracking-status-box"),
      resultCard: document.getElementById("tracking-result"),
      orderIdEl: document.getElementById("tracking-result-id"),
      dateEl: document.getElementById("tracking-result-date"),
      badgeEl: document.getElementById("tracking-result-badge"),
      cancelledAlert: document.getElementById("tracking-cancelled-alert"),
      timelineEl: document.getElementById("tracking-timeline"),
      itemsEl: document.getElementById("tracking-items-list"),
      totalEl: document.getElementById("tracking-result-total"),
    };
  }

  function showStatus(type, title, message) {
    const { statusBox, resultCard } = getElements();
    if (!statusBox) return;

    if (resultCard) resultCard.hidden = true;
    statusBox.className = "status-box";
    statusBox.innerHTML = "";

    if (type === "hidden") {
      statusBox.hidden = true;
      return;
    }

    statusBox.hidden = false;
    statusBox.classList.add(`is-${type}`);

    const h3 = document.createElement("h3");
    h3.textContent = title;

    const p = document.createElement("p");
    p.textContent = message;

    statusBox.append(h3, p);
  }

  function renderTimeline(currentStatus) {
    const { timelineEl, cancelledAlert } = getElements();
    if (!timelineEl) return;

    const normalizedCurrent = normalizeText(currentStatus);
    const isCancelled = normalizedCurrent === "cancelado";

    if (cancelledAlert) {
      cancelledAlert.hidden = !isCancelled;
    }

    timelineEl.innerHTML = "";

    if (isCancelled) {
      timelineEl.hidden = true;
      return;
    }

    timelineEl.hidden = false;
    const currentIndex = TIMELINE_STEPS.findIndex(
      (step) => normalizeText(step.key) === normalizedCurrent
    );
    const activeIndex = currentIndex >= 0 ? currentIndex : 1;

    TIMELINE_STEPS.forEach((step, idx) => {
      const li = document.createElement("li");
      li.className = "timeline-step";

      if (idx < activeIndex) {
        li.classList.add("is-completed");
      } else if (idx === activeIndex) {
        li.classList.add("is-current");
      }

      const dot = document.createElement("span");
      dot.className = "timeline-dot";
      dot.textContent = idx <= activeIndex ? "✓" : String(idx + 1);

      const label = document.createElement("span");
      label.className = "timeline-label";
      label.textContent = step.label;

      li.append(dot, label);
      timelineEl.appendChild(li);
    });
  }

  function renderOrderResult(order) {
    const {
      statusBox,
      resultCard,
      orderIdEl,
      dateEl,
      badgeEl,
      itemsEl,
      totalEl,
    } = getElements();

    if (!resultCard) return;

    if (statusBox) statusBox.hidden = true;
    resultCard.hidden = false;

    if (orderIdEl) orderIdEl.textContent = order.orderId || "-";
    if (dateEl) dateEl.textContent = order.fechaHora || "Fecha no disponible";

    const statusText = order.estado || "Confirmado";
    if (badgeEl) {
      badgeEl.textContent = statusText;
      badgeEl.className = "order-status-badge";
      const statusClass = STATUS_CLASS_MAP[normalizeText(statusText)] || "status-confirmado";
      badgeEl.classList.add(statusClass);
    }

    renderTimeline(statusText);

    if (itemsEl) {
      itemsEl.innerHTML = "";
      const items = Array.isArray(order.items) ? order.items : [];
      items.forEach((item) => {
        const li = document.createElement("li");
        li.className = "tracking-item-row";

        const nameSpan = document.createElement("span");
        const tallaInfo = item.talla ? ` (Talla: ${item.talla})` : "";
        nameSpan.textContent = `${item.quantity} × ${item.nombre}${tallaInfo}`;

        const subSpan = document.createElement("strong");
        subSpan.textContent = ProductsModule.formatCurrency(item.subtotal || 0);

        li.append(nameSpan, subSpan);
        itemsEl.appendChild(li);
      });
    }

    if (totalEl) {
      totalEl.textContent = ProductsModule.formatCurrency(order.total || 0);
    }
  }

  async function handleSearch(event) {
    event.preventDefault();
    const { input, submitBtn } = getElements();
    if (!input) return;

    const orderId = String(input.value || "").trim().toUpperCase();
    input.value = orderId;

    if (!/^BS-\d{8}-\d{4}$/.test(orderId)) {
      showStatus(
        "error",
        "Número de pedido inválido",
        "Ingresa un formato válido como BS-20261201-9758."
      );
      return;
    }

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = "Consultando...";
    }

    showStatus(
      "loading",
      "Consultando pedido...",
      "Verificando el estado actual en nuestro sistema."
    );

    try {
      const response = await InventoryApi.trackOrder(orderId);
      if (!response || !response.ok || !response.order) {
        showStatus(
          "empty",
          "Pedido no encontrado",
          (response && response.message) ||
            "No encontramos un pedido con ese número."
        );
        return;
      }

      renderOrderResult(response.order);
    } catch (error) {
      showStatus(
        "error",
        "No se pudo consultar el pedido",
        error.message || "Error de conexión al consultar el seguimiento."
      );
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = "Consultar pedido";
      }
    }
  }

  function init() {
    const { form } = getElements();
    form?.addEventListener("submit", handleSearch);
  }

  return {
    init,
  };
})();
