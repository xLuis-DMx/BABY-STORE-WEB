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

    const actualHeaders =
      Array.isArray(data.headers) && data.headers.length > 0
        ? data.headers.slice()
        : data.products.length > 0 && data.products[0] && typeof data.products[0] === "object"
          ? Object.keys(data.products[0])
          : BABY_STORE_CONFIG.EXPECTED_HEADERS.slice();

    return {
      headers: actualHeaders,
      records: data.products,
      isEmpty: data.products.length === 0,
    };
  }

  /**
   * Envía una petición POST JSON al Worker / Google Apps Script.
   * @param {string} action
   * @param {Object} [payload]
   * @returns {Promise<Object>}
   */
  async function postAction(action, payload = {}) {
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
        body: JSON.stringify({ action, ...payload }),
      });
    } catch (networkError) {
      console.error(`[InventoryApi] Error en POST (${action}):`, networkError);
      throw new Error("No se pudo conectar con el servidor. Verifica tu conexión.");
    }

    if (!response.ok) {
      throw new Error(`Error HTTP ${response.status} al comunicarse con el servidor.`);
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
   * Registra un pedido del cliente en estado PENDIENTE.
   * @param {{ idempotencyKey: string, customer: Object, items: Array<{ id: string, quantity: number }> }} orderPayload
   * @returns {Promise<Object>}
   */
  function submitOrder(orderPayload) {
    return postAction("createOrder", orderPayload);
  }

  return {
    isConfigured,
    fetchLiveProducts,
    postAction,
    submitOrder,
  };
})();
