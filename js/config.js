/**
 * Configuración general de BABY-STORE-WEB.
 * No incluye credenciales ni datos privados.
 */
const BABY_STORE_CONFIG = Object.freeze({
  SHEETS_CSV_URL:
    "https://docs.google.com/spreadsheets/d/e/2PACX-1vSh_7QVGq59QHYcZYm9ITD7N52MTJzLgKE8ak9a9YH9NMz-r8Mqk-uywcLi1j1TWP6Q-OW6QJTctmTb/pub?gid=0&single=true&output=csv",
  // Integración con Google Apps Script / Cloudflare Worker desactivada temporalmente.
  // La tienda opera directamente con el CSV público de Google Sheets (SHEETS_CSV_URL).
  USE_APPS_SCRIPT: false,
  APPS_SCRIPT_URL: "https://baby-store-api.luisfernandodelgadomedina.workers.dev",
  EXPECTED_HEADERS: [
    "ID",
    "Nombre",
    "Categoria",
    "Descripcion",
    "Precio",
    "Talla",
    "Color",
    "Imagen",
    "Stock",
    "Estado",
    "Producto",
    "Precio/oferta",
    "Descuento activo",
    "Porcentaje",
  ],
  CATEGORIES: ["Todos", "Niños", "Niñas", "Unisex"],
  PLACEHOLDER_IMAGE: "assets/img/product-placeholder.svg",
  CURRENCY_LOCALE: "es-PE",
  CURRENCY_CODE: "PEN",
  WHATSAPP_NUMBER: "51939212324",
  BADGES: {
    NEW_PRODUCT_DAYS: 15,
    LOW_STOCK_THRESHOLD: 3,
    BEST_SELLER_LIMIT: 3,
  },
  DELIVERY: {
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
  },
});
