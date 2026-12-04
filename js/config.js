/**
 * Configuración general de BABY-STORE-WEB.
 * No incluye credenciales ni datos privados.
 */
const BABY_STORE_CONFIG = Object.freeze({
  SHEETS_CSV_URL:
    "https://docs.google.com/spreadsheets/d/e/2PACX-1vSh_7QVGq59QHYcZYm9ITD7N52MTJzLgKE8ak9a9YH9NMz-r8Mqk-uywcLi1j1TWP6Q-OW6QJTctmTb/pub?gid=0&single=true&output=csv",
  // URL del Cloudflare Worker conectado al Web App de Google Apps Script (/exec)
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
    // Configura las tarifas por Departamento -> Provincia -> Distrito (en Soles).
    // Usa null cuando el costo quede pendiente de confirmación.
    LOCATIONS: {
      "San Martín": {
        "San Martín": {
          "Cacatachi": 5.0,
          "Tarapoto": 5.0,
          "La Banda de Shilcayo": 5.0,
          "Morales": 5.0,
          "Lamas": 5.0,
          "Otro distrito": null,
        },
        "Otra provincia": {
          "Otro distrito": null,
        },
      },
      "Otro departamento": {
        "Otra provincia": {
          "Otro distrito": null,
        },
      },
    },
  },
});
