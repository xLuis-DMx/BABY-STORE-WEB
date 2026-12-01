/**
 * Módulo de comunicación con la API de Google Apps Script
 * para lectura en tiempo real, validación de stock y registro de compras.
 */
const InventoryApi = (() => {
  /**
   * Indica si la URL del Web App de Google Apps Script está configurada.
   * @returns {boolean}
   */
  function isConfigured() {
    const url = BABY_STORE_CONFIG.APPS_SCRIPT_URL;

    return (
      typeof url === "string" &&
      url.trim() === "https://baby-store-api.luisfernandodelgadomedina.workers.dev"
    );
  }
  /**
   * Consulta productos y stock en tiempo real desde Google Apps Script.
   * @returns {Promise<{ headers: string[], records: Object[], isEmpty: boolean }>}
   */
  async function fetchLiveProducts() {
    if (!isConfigured()) {
      throw new Error("La URL de la API de Google Apps Script aún no está configurada.");
    }

    const baseUrl = BABY_STORE_CONFIG.APPS_SCRIPT_URL.trim();
    const separator = baseUrl.includes("?") ? "&" : "?";
    const url = `${baseUrl}${separator}action=products&_ts=${Date.now()}`;

    let response;
    try {
      response = await fetch(url, { method: "GET", cache: "no-store" });
    } catch {
      throw new Error("Error de conexión al consultar el inventario en Google Apps Script.");
    }

    if (!response.ok) {
      throw new Error(`La API de inventario respondió con HTTP ${response.status}.`);
    }

    const data = await response.json();
    if (!data || !data.ok || !Array.isArray(data.products)) {
      throw new Error((data && data.message) || "Respuesta inválida del servidor de inventario.");
    }

    return {
      headers: BABY_STORE_CONFIG.EXPECTED_HEADERS.slice(),
      records: data.products,
      isEmpty: data.products.length === 0,
    };
  }

  /**
   * Envía la solicitud de compra a Google Apps Script para validar stock,
   * descontar unidades con LockService y registrar el pedido.
   * @param {{ idempotencyKey: string, customer: Object, items: Array<{ id: string, quantity: number }> }} orderPayload
   * @returns {Promise<Object>}
   */
  async function submitOrder(orderPayload) {
    if (!isConfigured()) {
      throw new Error("Falta configurar APPS_SCRIPT_URL en js/config.js.");
    }

    let response;
    try {
      // Se usa text/plain para evitar preflight CORS OPTIONS en Google Apps Script
      response = await fetch(BABY_STORE_CONFIG.APPS_SCRIPT_URL.trim(), {
        method: "POST",
        headers: {
          "Content-Type": "text/plain;charset=utf-8",
        },
        body: JSON.stringify(orderPayload),
      });
    } catch {
      throw new Error("No se pudo conectar con el servidor de pedidos. Verifica tu conexión.");
    }

    if (!response.ok) {
      throw new Error(`Error HTTP ${response.status} al procesar el pedido.`);
    }

    let data;
    try {
      data = await response.json();
    } catch {
      throw new Error("El servidor devolvió una respuesta no válida.");
    }

    return data;
  }

  /**
   * Consulta el estado de un pedido por su número de pedido mediante el Worker.
   * Devuelve únicamente información no sensible del pedido.
   * @param {string} orderId
   * @returns {Promise<Object>}
   */
  async function trackOrder(orderId) {
    if (!isConfigured()) {
      throw new Error("Falta configurar la URL del servicio en js/config.js.");
    }

    const baseUrl = BABY_STORE_CONFIG.APPS_SCRIPT_URL.trim();
    const separator = baseUrl.includes("?") ? "&" : "?";
    const url = `${baseUrl}${separator}action=trackOrder&orderId=${encodeURIComponent(
      String(orderId || "").trim()
    )}&_ts=${Date.now()}`;

    let response;
    try {
      response = await fetch(url, { method: "GET", cache: "no-store" });
    } catch {
      throw new Error("No se pudo conectar con el servicio de seguimiento. Verifica tu conexión.");
    }

    if (!response.ok) {
      throw new Error(`El servidor respondió con HTTP ${response.status}.`);
    }

    let data;
    try {
      data = await response.json();
    } catch {
      throw new Error("El servidor devolvió una respuesta no válida.");
    }

    return data;
  }

  return {
    isConfigured,
    fetchLiveProducts,
    submitOrder,
    trackOrder,
  };
})();
