/**
 * Panel privado de administración — GESTIÓN DE PEDIDOS.
 * Exclusivo para el propietario autenticado mediante token en el servidor.
 */
(() => {
  const TOKEN_KEY = "baby_store_admin_token";
  const USER_KEY = "baby_store_admin_user";

  const state = {
    token: sessionStorage.getItem(TOKEN_KEY) || "",
    username: sessionStorage.getItem(USER_KEY) || "",
    orders: [],
    selectedStatus: "TODOS",
    searchQuery: "",
    isBusy: false,
  };

  const dom = {
    loginSection: document.getElementById("admin-login-section"),
    loginForm: document.getElementById("admin-login-form"),
    loginError: document.getElementById("admin-login-error"),
    loginBtn: document.getElementById("admin-login-btn"),
    dashboardSection: document.getElementById("admin-dashboard-section"),
    sessionBar: document.getElementById("admin-session-bar"),
    userLabel: document.getElementById("admin-user-label"),
    refreshBtn: document.getElementById("admin-refresh-btn"),
    logoutBtn: document.getElementById("admin-logout-btn"),
    statusFilters: document.getElementById("admin-status-filters"),
    searchInput: document.getElementById("admin-search-input"),
    statusBox: document.getElementById("admin-status-box"),
    ordersList: document.getElementById("admin-orders-list"),
    statTotal: document.getElementById("stat-total"),
    statPending: document.getElementById("stat-pending"),
    statConfirmed: document.getElementById("stat-confirmed"),
    statCancelled: document.getElementById("stat-cancelled"),
  };

  function setSession(token, username) {
    state.token = token || "";
    state.username = username || "";
    if (state.token) {
      sessionStorage.setItem(TOKEN_KEY, state.token);
      sessionStorage.setItem(USER_KEY, state.username);
    } else {
      sessionStorage.removeItem(TOKEN_KEY);
      sessionStorage.removeItem(USER_KEY);
    }
  }

  function showLoginView(message = "") {
    if (dom.loginSection) dom.loginSection.hidden = false;
    if (dom.dashboardSection) dom.dashboardSection.hidden = true;
    if (dom.sessionBar) dom.sessionBar.hidden = true;
    if (dom.loginError) {
      dom.loginError.hidden = !message;
      dom.loginError.textContent = message;
    }
  }

  function showDashboardView() {
    if (dom.loginSection) dom.loginSection.hidden = true;
    if (dom.dashboardSection) dom.dashboardSection.hidden = false;
    if (dom.sessionBar) dom.sessionBar.hidden = false;
    if (dom.userLabel) dom.userLabel.textContent = `Admin: ${state.username}`;
  }

  function showOrdersStatus(type, title = "", message = "") {
    if (!dom.statusBox) return;
    dom.statusBox.className = "status-box";
    dom.statusBox.innerHTML = "";
    if (type === "hidden") {
      dom.statusBox.hidden = true;
      return;
    }
    dom.statusBox.hidden = false;
    dom.statusBox.classList.add(`is-${type}`);
    const h3 = document.createElement("h3");
    h3.textContent = title;
    const p = document.createElement("p");
    p.textContent = message;
    dom.statusBox.append(h3, p);
  }

  function updateStats() {
    const counts = { total: state.orders.length, PENDIENTE: 0, CONFIRMADO: 0, CANCELADO: 0 };
    state.orders.forEach((o) => {
      if (counts[o.estado] !== undefined) counts[o.estado] += 1;
    });
    if (dom.statTotal) dom.statTotal.textContent = String(counts.total);
    if (dom.statPending) dom.statPending.textContent = String(counts.PENDIENTE);
    if (dom.statConfirmed) dom.statConfirmed.textContent = String(counts.CONFIRMADO);
    if (dom.statCancelled) dom.statCancelled.textContent = String(counts.CANCELADO);
  }

  function getFilteredOrders() {
    const q = state.searchQuery.trim().toLowerCase();
    return state.orders.filter((order) => {
      if (state.selectedStatus !== "TODOS" && order.estado !== state.selectedStatus) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        order.orderId,
        order.fechaHora,
        order.cliente?.nombre,
        order.cliente?.whatsapp,
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }

  function renderOrders() {
    updateStats();
    const filtered = getFilteredOrders();
    if (!dom.ordersList) return;
    dom.ordersList.innerHTML = "";

    if (filtered.length === 0) {
      showOrdersStatus(
        "empty",
        "No hay pedidos para mostrar",
        state.orders.length === 0
          ? "Aún no se han registrado pedidos en la base de datos."
          : "Prueba cambiando el filtro de estado o el texto de búsqueda."
      );
      return;
    }

    showOrdersStatus("hidden");
    const fragment = document.createDocumentFragment();

    filtered.forEach((order) => {
      const card = document.createElement("article");
      card.className = "admin-order-card";

      // Encabezado del pedido
      const header = document.createElement("div");
      header.className = "admin-order-header";

      const titleGroup = document.createElement("div");
      const codeEl = document.createElement("strong");
      codeEl.className = "admin-order-id";
      codeEl.textContent = order.orderId;

      const dateEl = document.createElement("span");
      dateEl.className = "admin-order-date";
      dateEl.textContent = order.fechaHora || "-";
      titleGroup.append(codeEl, dateEl);

      const badge = document.createElement("span");
      badge.className = `admin-status-badge status-${order.estado.toLowerCase()}`;
      badge.textContent = order.estado;

      header.append(titleGroup, badge);

      // Datos del cliente
      const customerBox = document.createElement("div");
      customerBox.className = "admin-order-customer";
      const c = order.cliente || {};
      const lines = [
        `Cliente: ${c.nombre || "-"}`,
        `WhatsApp: ${c.whatsapp || "-"}`,
        `Entrega: ${c.metodoEntrega || "-"}`,
        `Dirección: ${c.direccion || "-"}`,
        `Referencia: ${c.referencia || "-"}`,
      ];
      if (c.observaciones) lines.push(`Observaciones: ${c.observaciones}`);
      lines.forEach((txt) => {
        const p = document.createElement("p");
        p.textContent = txt;
        customerBox.appendChild(p);
      });

      // Productos
      const itemsList = document.createElement("ul");
      itemsList.className = "admin-order-items";
      (order.items || []).forEach((item) => {
        const li = document.createElement("li");
        const nameSpan = document.createElement("span");
        const tallaInfo = item.talla ? ` (Talla: ${item.talla})` : "";
        nameSpan.textContent = `${item.quantity} × ${item.nombre}${tallaInfo} — P.U. ${ProductsModule.formatCurrency(item.unitPrice)}`;

        const subSpan = document.createElement("strong");
        subSpan.textContent = ProductsModule.formatCurrency(item.subtotal);

        li.append(nameSpan, subSpan);
        itemsList.appendChild(li);
      });

      // Total y auditoría
      const footer = document.createElement("div");
      footer.className = "admin-order-footer";

      const totalEl = document.createElement("div");
      totalEl.className = "admin-order-total";
      totalEl.innerHTML = "<span>Total: </span>";
      const totalStrong = document.createElement("strong");
      totalStrong.textContent = ProductsModule.formatCurrency(order.total);
      totalEl.appendChild(totalStrong);

      footer.appendChild(totalEl);

      if (order.estado !== "PENDIENTE" && (order.fechaAccion || order.adminResponsable)) {
        const audit = document.createElement("p");
        audit.className = "admin-order-audit";
        audit.textContent = `${order.estado} el ${order.fechaAccion || "-"} por ${order.adminResponsable || "Admin"}`;
        footer.appendChild(audit);
      }

      // Contenedor de error de stock por pedido
      const alertBox = document.createElement("div");
      alertBox.className = "checkout-error-box";
      alertBox.hidden = true;

      // Botones EXCLUSIVOS para pedidos PENDIENTES
      if (order.estado === "PENDIENTE") {
        const actions = document.createElement("div");
        actions.className = "admin-order-actions";

        const confirmBtn = document.createElement("button");
        confirmBtn.type = "button";
        confirmBtn.className = "btn btn-primary btn-sm";
        confirmBtn.textContent = "CONFIRMAR PEDIDO";
        confirmBtn.addEventListener("click", () =>
          handleConfirmOrder(order.orderId, confirmBtn, cancelBtn, alertBox)
        );

        const cancelBtn = document.createElement("button");
        cancelBtn.type = "button";
        cancelBtn.className = "btn btn-outline btn-sm btn-cancel-admin";
        cancelBtn.textContent = "CANCELAR PEDIDO";
        cancelBtn.addEventListener("click", () =>
          handleCancelOrder(order.orderId, confirmBtn, cancelBtn, alertBox)
        );

        actions.append(confirmBtn, cancelBtn);
        footer.appendChild(actions);
      }

      card.append(header, customerBox, itemsList, alertBox, footer);
      fragment.appendChild(card);
    });

    dom.ordersList.appendChild(fragment);
  }

  async function loadOrders() {
    if (!state.token) {
      showLoginView();
      return;
    }

    showDashboardView();
    showOrdersStatus("loading", "Cargando pedidos...", "Consultando la base de datos.");
    if (dom.ordersList) dom.ordersList.innerHTML = "";

    try {
      const res = await InventoryApi.postAction("adminListOrders", { token: state.token });
      if (!res || !res.ok) {
        if (res && res.code === "UNAUTHORIZED") {
          setSession("", "");
          showLoginView("Tu sesión expiró. Inicia sesión nuevamente.");
          return;
        }
        showOrdersStatus("error", "Error al cargar pedidos", (res && res.message) || "");
        return;
      }

      state.orders = Array.isArray(res.orders) ? res.orders : [];
      renderOrders();
    } catch (error) {
      showOrdersStatus("error", "Error de conexión", error.message || "");
    }
  }

  async function handleConfirmOrder(orderId, confirmBtn, cancelBtn, alertBox) {
    if (state.isBusy) return;
    state.isBusy = true;
    confirmBtn.disabled = true;
    cancelBtn.disabled = true;
    confirmBtn.textContent = "Verificando stock...";
    alertBox.hidden = true;

    try {
      const res = await InventoryApi.postAction("adminConfirmOrder", {
        token: state.token,
        orderId,
      });

      if (!res || !res.ok) {
        if (res && res.code === "UNAUTHORIZED") {
          setSession("", "");
          showLoginView("Sesión expirada. Inicia sesión nuevamente.");
          return;
        }

        if (res && res.code === "INSUFFICIENT_STOCK" && Array.isArray(res.shortages)) {
          const detailText = res.shortages
            .map(
              (s) =>
                `${s.nombre} (solicitado: ${s.requested}, disponible: ${s.available}, faltan: ${s.missing})`
            )
            .join(" · ");
          alertBox.hidden = false;
          alertBox.textContent = `Stock insuficiente — ${detailText}`;
          CartModule.showToast("warning", "Stock insuficiente", "El pedido sigue PENDIENTE.");
          return;
        }

        alertBox.hidden = false;
        alertBox.textContent = (res && res.message) || "No se pudo confirmar el pedido.";
        CartModule.showToast("error", "No se pudo confirmar", (res && res.message) || "");
        return;
      }

      CartModule.showToast("success", "Pedido confirmado", `${orderId} · Stock descontado.`);
      await loadOrders();
    } catch (error) {
      alertBox.hidden = false;
      alertBox.textContent = error.message || "Error de conexión.";
      CartModule.showToast("error", "Error", error.message || "");
    } finally {
      state.isBusy = false;
      confirmBtn.disabled = false;
      cancelBtn.disabled = false;
      confirmBtn.textContent = "CONFIRMAR PEDIDO";
    }
  }

  async function handleCancelOrder(orderId, confirmBtn, cancelBtn, alertBox) {
    if (state.isBusy) return;
    if (!window.confirm(`¿Cancelar el pedido ${orderId}? El inventario no se modificará.`)) {
      return;
    }

    state.isBusy = true;
    confirmBtn.disabled = true;
    cancelBtn.disabled = true;
    cancelBtn.textContent = "Cancelando...";
    alertBox.hidden = true;

    try {
      const res = await InventoryApi.postAction("adminCancelOrder", {
        token: state.token,
        orderId,
      });

      if (!res || !res.ok) {
        if (res && res.code === "UNAUTHORIZED") {
          setSession("", "");
          showLoginView("Sesión expirada. Inicia sesión nuevamente.");
          return;
        }
        alertBox.hidden = false;
        alertBox.textContent = (res && res.message) || "No se pudo cancelar el pedido.";
        CartModule.showToast("error", "No se pudo cancelar", (res && res.message) || "");
        return;
      }

      CartModule.showToast("info", "Pedido cancelado", `${orderId} · Sin descuento de stock.`);
      await loadOrders();
    } catch (error) {
      alertBox.hidden = false;
      alertBox.textContent = error.message || "Error de conexión.";
    } finally {
      state.isBusy = false;
      confirmBtn.disabled = false;
      cancelBtn.disabled = false;
      cancelBtn.textContent = "CANCELAR PEDIDO";
    }
  }

  async function handleLogin(event) {
    event.preventDefault();
    if (!dom.loginForm || state.isBusy) return;

    const formData = new FormData(dom.loginForm);
    const username = String(formData.get("username") || "").trim();
    const password = String(formData.get("password") || "");

    if (!username || !password) {
      showLoginView("Ingresa tu usuario y contraseña.");
      return;
    }

    state.isBusy = true;
    if (dom.loginBtn) {
      dom.loginBtn.disabled = true;
      dom.loginBtn.textContent = "Verificando...";
    }

    try {
      const res = await InventoryApi.postAction("adminLogin", { username, password });
      if (!res || !res.ok || !res.token) {
        console.error("[Admin] Fallo en adminLogin:", res);
        showLoginView((res && res.message) || "Credenciales inválidas.");
        return;
      }

      setSession(res.token, res.username);
      dom.loginForm.reset();
      await loadOrders();
    } catch (error) {
      console.error("[Admin] Error en handleLogin:", error);
      showLoginView(error.message || "Error de conexión al iniciar sesión.");
    } finally {
      state.isBusy = false;
      if (dom.loginBtn) {
        dom.loginBtn.disabled = false;
        dom.loginBtn.textContent = "Iniciar sesión";
      }
    }
  }

  async function handleLogout() {
    const currentToken = state.token;
    setSession("", "");
    state.orders = [];
    showLoginView();
    if (currentToken) {
      try {
        await InventoryApi.postAction("adminLogout", { token: currentToken });
      } catch {
        // Ignorar error de red al cerrar sesión
      }
    }
  }

  function bindEvents() {
    dom.loginForm?.addEventListener("submit", handleLogin);
    dom.refreshBtn?.addEventListener("click", loadOrders);
    dom.logoutBtn?.addEventListener("click", handleLogout);

    dom.statusFilters?.addEventListener("click", (event) => {
      const chip = event.target.closest(".filter-chip");
      if (!chip) return;
      state.selectedStatus = chip.dataset.status || "TODOS";
      dom.statusFilters.querySelectorAll(".filter-chip").forEach((btn) => {
        const active = btn === chip;
        btn.classList.toggle("active", active);
        btn.setAttribute("aria-selected", String(active));
      });
      renderOrders();
    });

    dom.searchInput?.addEventListener("input", (event) => {
      state.searchQuery = event.target.value || "";
      renderOrders();
    });
  }

  function init() {
    bindEvents();
    if (state.token) {
      loadOrders();
    } else {
      showLoginView();
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
