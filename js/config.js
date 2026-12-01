/**
 * Configuración general de BABY-STORE-WEB.
 * No incluye credenciales ni datos privados.
 */
const BABY_STORE_CONFIG = Object.freeze({
  SHEETS_CSV_URL:
    "https://docs.google.com/spreadsheets/d/e/2PACX-1vQFXE4_aR6aR1p7BBDLz_OunTQ2P4G6nW6Z-EA6-8hFLTCH6QheSMDgeQLz-uTF3lO-eCJ2ELdMu62j/pub?output=csv",
  // Pega aquí la URL de tu Web App desplegada en Google Apps Script (/exec)
  APPS_SCRIPT_URL: "https://script.google.com/macros/s/AKfycbytfk3-s13HVuKn8tM6acJSEBT-OGVmq_XcqIUsh95Rnvq9wicunsbjj7AG2uCZy8s/exec",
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
  ],
  CATEGORIES: ["Todos", "Niños", "Niñas", "Unisex"],
  PLACEHOLDER_IMAGE: "assets/img/product-placeholder.svg",
  CURRENCY_LOCALE: "es-PE",
  CURRENCY_CODE: "PEN",
  WHATSAPP_NUMBER: "51939212324",
});
