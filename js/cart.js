/**
 * Módulo del carrito de compras y envío de pedido por WhatsApp.
 */
const CartModule = (() => {
  const STORAGE_KEY = "baby_store_cart_v1";
  let items = loadFromStorage();

  function loadFromStorage() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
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

  function addItem(product) {
    if (product.isOutOfStock) return;
    const existing = items.find((item) => item.id === product.id);
    if (existing) {
      existing.quantity += 1;
    } else {
      items.push({
        id: product.id,
        nombre: product.nombre,
        precioNumerico: product.precioNumerico || 0,
        precioTexto: ProductsModule.formatPrice(product),
        fotografia: product.imagen || BABY_STORE_CONFIG.PLACEHOLDER_IMAGE,
        talla: product.talla || "",
        quantity: 1,
      });
    }
    saveToStorage();
    render();
  }

  function removeItem(productId) {
    items = items.filter((item) => item.id !== productId);
    saveToStorage();
    render();
  }

  function clear() {
    items = [];
    saveToStorage();
    render();
  }

  function getTotalCount() {
    return items.reduce((acc, item) => acc + item.quantity, 0);
  }

  function getTotalAmount() {
    return items.reduce((acc, item) => acc + item.precioNumerico * item.quantity, 0);
  }

  /**
   * Genera el enlace de WhatsApp con el resumen del pedido en Soles.
   * @returns {string}
   */
  function buildWhatsAppUrl() {
    const lines = [
      "Hola BABY-STORE, quiero realizar la siguiente compra:",
      "",
      ...items.map((item) => {
        const tallaInfo = item.talla ? ` (Talla: ${item.talla})` : "";
        return `- ${item.quantity} x ${item.nombre}${tallaInfo} — ${item.precioTexto}`;
      }),
      "",
      `Total estimado: ${ProductsModule.formatCurrency(getTotalAmount())}`,
    ];

    const message = encodeURIComponent(lines.join("\n"));
    return `https://wa.me/${BABY_STORE_CONFIG.WHATSAPP_NUMBER}?text=${message}`;
  }

  function checkoutWhatsApp() {
    if (items.length === 0) return;
    window.open(buildWhatsAppUrl(), "_blank", "noopener,noreferrer");
  }

  function render() {
    const countEl = document.getElementById("cart-count");
    const itemsEl = document.getElementById("cart-items");
    const totalEl = document.getElementById("cart-total");
    const clearBtn = document.getElementById("cart-clear-btn");
    const whatsappBtn = document.getElementById("cart-whatsapp-btn");

    if (!countEl || !itemsEl || !totalEl || !clearBtn) return;

    countEl.textContent = String(getTotalCount());
    clearBtn.disabled = items.length === 0;
    if (whatsappBtn) {
      whatsappBtn.disabled = items.length === 0;
    }

    totalEl.textContent = ProductsModule.formatCurrency(getTotalAmount());

    itemsEl.innerHTML = "";
    if (items.length === 0) {
      const empty = document.createElement("p");
      empty.className = "cart-empty";
      empty.textContent = "Tu carrito está vacío.";
      itemsEl.appendChild(empty);
      return;
    }

    items.forEach((item) => {
      const row = document.createElement("div");
      row.className = "cart-item";

      const img = document.createElement("img");
      img.src = item.fotografia || BABY_STORE_CONFIG.PLACEHOLDER_IMAGE;
      img.alt = item.nombre;

      const info = document.createElement("div");
      const title = document.createElement("p");
      title.className = "cart-item-title";
      title.textContent = item.nombre;

      const meta = document.createElement("p");
      meta.className = "cart-item-meta";
      meta.textContent = `${item.quantity} × ${item.precioTexto}${item.talla ? ` · Talla ${item.talla}` : ""}`;

      info.append(title, meta);

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "icon-btn";
      removeBtn.setAttribute("aria-label", `Eliminar ${item.nombre}`);
      removeBtn.textContent = "×";
      removeBtn.addEventListener("click", () => removeItem(item.id));

      row.append(img, info, removeBtn);
      itemsEl.appendChild(row);
    });
  }

  function initDrawerControls() {
    const toggleBtn = document.getElementById("cart-toggle-btn");
    const closeBtn = document.getElementById("cart-close-btn");
    const clearBtn = document.getElementById("cart-clear-btn");
    const whatsappBtn = document.getElementById("cart-whatsapp-btn");
    const drawer = document.getElementById("cart-drawer");
    const backdrop = document.getElementById("cart-backdrop");

    const openDrawer = () => {
      drawer.classList.add("is-open");
      drawer.setAttribute("aria-hidden", "false");
      toggleBtn.setAttribute("aria-expanded", "true");
      backdrop.hidden = false;
    };

    const closeDrawer = () => {
      drawer.classList.remove("is-open");
      drawer.setAttribute("aria-hidden", "true");
      toggleBtn.setAttribute("aria-expanded", "false");
      backdrop.hidden = true;
    };

    toggleBtn?.addEventListener("click", openDrawer);
    closeBtn?.addEventListener("click", closeDrawer);
    backdrop?.addEventListener("click", closeDrawer);
    clearBtn?.addEventListener("click", clear);
    whatsappBtn?.addEventListener("click", checkoutWhatsApp);

    render();
  }

  return {
    addItem,
    clear,
    render,
    initDrawerControls,
  };
})();
