# BABY-STORE-WEB

Tienda virtual de ropa infantil para niños y niñas, desarrollada con **HTML5**, **CSS3** y **JavaScript puro (Vanilla JS)** conectada a Google Sheets.

## Características
- Catálogo dinámico conectado directamente al CSV público de Google Sheets (`SheetsService.fetchProductsCSV()`).
- Integración con Google Apps Script y Cloudflare Worker desactivada temporalmente (código archivado en el repositorio).
- Arquitectura multipágina Mobile First con URLs limpias: Inicio (`/inicio/`), Catálogo (`/catalogo/`) y Favoritos (`/favoritos/`), con redirección automática desde `/`.
- Gestión directa de productos, precios, ofertas y existencias desde Google Sheets (sin panel administrativo web).
- Filtrado automático de productos con `Estado = Disponible` (los productos con `Estado = Agotado` se ocultan).
- Categorías en catálogo: `Niños`, `Niñas`, `Unisex` y buscador global por nombre.
- Precios en Soles peruanos (`S/`), ofertas, indicadores de disponibilidad y visor de imágenes con zoom.
- Lista de favoritos y carrito de compras compartidos entre páginas (`localStorage`), con calculadora de delivery y envío directo por WhatsApp.

## Estructura
- `index.html` *(redirección relativa automática a `inicio/`)*
- `inicio/index.html` (Inicio)
- `catalogo/index.html` (Catálogo y filtros)
- `favoritos/index.html` (Mis favoritos)
- `css/styles.css`
- `js/config.js`
- `js/sheets.js`
- `js/products.js`
- `js/favorites.js`
- `js/cart.js`
- `js/app.js`
- `js/inventory-api.js` *(archivado, sin llamadas activas)*
- `google-apps-script/Code.gs` *(archivado, sin llamadas activas)*
- `assets/img/`
- `logo/`

## Ejecución local
Inicia un servidor HTTP local en la raíz del proyecto, por ejemplo:

```powershell
python -m http.server 5501
```

Luego abre `http://localhost:5501` en tu navegador.
