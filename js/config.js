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
      Lima: {
        Lima: {
          "Lima (Cercado)": 5.0,
          "San Juan de Lurigancho": 5.0,
          "San Martín de Porres": 5.0,
          "Los Olivos": 5.0,
          "Comas": 5.0,
          "Independencia": 5.0,
          "Rímac": 5.0,
          "Breña": 5.0,
          "La Victoria": 5.0,
          "Jesús María": 5.0,
          "Lince": 5.0,
          "Magdalena del Mar": 5.0,
          "Pueblo Libre": 5.0,
          "San Miguel": 5.0,
          "Miraflores": 5.0,
          "San Isidro": 5.0,
          "San Borja": 5.0,
          "Surquillo": 5.0,
          "Santiago de Surco": 5.0,
          "Barranco": 5.0,
          "Chorrillos": 5.0,
          "Santa Anita": 5.0,
          "Ate": 5.0,
          "El Agustino": 5.0,
          "Villa El Salvador": 5.0,
          "Villa María del Triunfo": 5.0,
          "San Juan de Miraflores": 5.0,
          "Otro distrito de Lima": null,
        },
        "Otras provincias de Lima": {
          "Por confirmar": null,
        },
      },
      Callao: {
        Callao: {
          "Callao": 5.0,
          "Bellavista": 5.0,
          "La Perla": 5.0,
          "La Punta": 5.0,
          "Carmen de la Legua": 5.0,
          "Ventanilla": null,
        },
      },
      Arequipa: {
        Arequipa: {
          "Arequipa": null,
          "Cayma": null,
          "Yanahuara": null,
          "Otro distrito": null,
        },
      },
      "La Libertad": {
        Trujillo: {
          "Trujillo": null,
          "Víctor Larco": null,
          "Otro distrito": null,
        },
      },
      Cusco: {
        Cusco: {
          "Cusco": null,
          "Wanchaq": null,
          "Otro distrito": null,
        },
      },
      Piura: {
        Piura: {
          "Piura": null,
          "Castilla": null,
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
