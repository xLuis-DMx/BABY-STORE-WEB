# 02 — Arquitectura Técnica de BABY-STORE-WEB

> **Metadatos:** Análisis al `2026-12-11` | Rama `main` | Commit `9e3be42` (`9e3be422ff91773a06214b9b8130438e887b2693`).

---

## 1. Árbol de directorios relevante y responsabilidad de cada archivo

```text
BABY-STORE-WEB/
├── index.html                        # Redirección relativa automática hacia inicio/
├── inicio/
│   └── index.html                    # Página de inicio comercial Mobile First (banner, categorías, nuevos, ofertas, cómo comprar, delivery y contacto)
├── catalogo/
│   └── index.html                    # Página de catálogo completo, filtros, buscador y lightbox
├── favoritos/
│   └── index.html                    # Página de favoritos del cliente y lightbox
├── README.md                         # Documentación del proyecto
├── .gitignore                        # Exclusiones de SO, IDEs, logs y .env
├── css/
│   └── styles.css                    # Hoja de estilos Mobile First compartida (enlazada con ../css/)
├── js/
│   ├── config.js                     # Configuración global inmutable (BABY_STORE_CONFIG, USE_APPS_SCRIPT: false)
│   ├── sheets.js                     # Cliente HTTP y parser CSV RFC 4180 (fuente activa única)
│   ├── products.js                   # Mapeo, resolución de rutas relativas, descuentos, badges, filtros y lightbox
│   ├── favorites.js                  # Lista de favoritos en localStorage y renderizado (FavoritesModule)
│   ├── cart.js                       # Carrito, stock, delivery, toasts y envío directo WhatsApp (CartModule)
│   ├── home.js                       # Lógica exclusiva de inicio/ (Recién llegados, Ofertas, Delivery y WhatsApp)
│   ├── app.js                        # Orquestador multipágina compartido (window.BabyStoreApp; soporta ?q= y ?categoria=)
│   ├── inventory-api.js              # [ARCHIVADO / INACTIVO] Cliente HTTP hacia Worker/Apps Script
│   └── checkout.js                   # [INACTIVO] Modal de checkout con formulario (CheckoutModule)
├── google-apps-script/
│   └── Code.gs                       # [ARCHIVADO / INACTIVO] Backend Google Apps Script sin acciones admin
├── logo/
│   └── logobabystore1.jpeg           # Logo raster usado como marca, favicon y og:image (~117 KB)
└── assets/
    └── img/
        ├── logo.svg                  # [SIN USO] Logo vectorial alternativo
        ├── product-placeholder.svg   # Imagen de respaldo ante errores de carga
        ├── conjunto-lazo-denim.jpg   # Imagen local de producto
        ├── producto-01.jpg ... 30.jpg# 30 imágenes locales de productos (sin 31, 32, 33)
        └── producto-34.jpg           # Imagen local de producto (total carpeta: 34 archivos, ~18.38 MB)
```

---

## 2. Arquitectura general (Frontend, Backend e Integraciones)

La aplicación sigue una arquitectura **estática cliente-servidor sin estado en hosting**, usando **Google Sheets** como base de datos, **Google Apps Script** como capa de negocio y **Cloudflare Workers** como proxy HTTP.

```mermaid
flowchart LR
    R[/ index.html<br/>Redirección/] -->|inicio/| U1[/inicio/<br/>Inicio]
    U1 -->|../catalogo/?q= / Enlaces| U2[/catalogo/<br/>Catálogo + Filtros]
    U1 <-->|localStorage compartido| U3[/favoritos/<br/>Favoritos]
    U2 <-->|localStorage compartido| U3

    U2 -->|GET CSV público| GSCSV[(Google Sheets<br/>Hoja 1 CSV Público)]
    U3 -->|GET CSV sincronización| GSCSV
    U1 -.->|GET CSV si hay carrito/favoritos| GSCSV

    U1 & U2 & U3 -->|Envío directo| WA[WhatsApp<br/>wa.me]
    P[Propietario<br/>Edición Manual] -->|Productos, precios, ofertas y stock| GSCSV
```

### Notas sobre integraciones y resolución de rutas
- **Fuente única activa (Google Sheets CSV):** `js/app.js` llama directamente a `SheetsService.fetchProductsCSV(BABY_STORE_CONFIG.SHEETS_CSV_URL)`.
- **Resolución de rutas desde subdirectorios:** Cada página en `inicio/`, `catalogo/` y `favoritos/` declara `<html lang="es" data-base-path="../">`. `ProductsModule.resolveAssetPath()` prefija automáticamente rutas relativas provenientes del CSV (ej. `assets/img/producto-01.jpg` → `../assets/img/producto-01.jpg`) sin alterar URLs externas (`https://...`) ni modificar Google Sheets. Compatible tanto con subrutas de GitHub Pages como con un dominio personalizado.
- **Google Apps Script y Cloudflare Worker (desactivados temporalmente):** `js/inventory-api.js` no se carga en ninguna página HTML, `BABY_STORE_CONFIG.USE_APPS_SCRIPT` está en `false` y `CartModule.checkoutWhatsApp()` no invoca `InventoryApi.submitOrder()`.
- **Sin bundler ni ES Modules:** Todos los scripts se cargan con `<script src="../js/...">` clásicos y comparten el ámbito global `window`.

---

## 3. Orden de carga de scripts, estilos y dependencias

El orden de carga es **idéntico** en `inicio/index.html`, `catalogo/index.html` y `favoritos/index.html`:

1. **Head:** Google Fonts (`Nunito`, `Quicksand`) → `../css/styles.css?v=20261211b`.
2. **Body (al final, secuencial):**
   1. `../js/config.js?v=20261211b` → Define `BABY_STORE_CONFIG`.
   2. `../js/sheets.js?v=20261211b` → Define `SheetsService`.
   3. `../js/products.js?v=20261211b` → Define `ProductsModule` (incluye `getSiteBasePath` y `resolveAssetPath`).
   4. `../js/favorites.js?v=20261211b` → Define `FavoritesModule`.
   5. `../js/cart.js?v=20261211c` → Define `CartModule`.
   6. `../js/home.js?v=20261211c` *(solo en `inicio/index.html`)* → Define `HomeModule` (recibe `activeProducts` desde `app.js` sin duplicar fetch CSV).
   7. `../js/app.js?v=20261211c` → Orquestador multipágina; detecta `isCatalogPage`, `isFavoritesPage` e `isHomePage` y activa solo los controles presentes.
   - *Nota:* `js/inventory-api.js` y `js/checkout.js` **NO se cargan** en ninguna página.

---

## 4. Inventario de módulos, funciones, variables globales y relaciones

| Símbolo global | Archivo | API pública / Responsabilidad | Depende de |
|---|---|---|---|
| `BABY_STORE_CONFIG` | `js/config.js` | Objeto `Object.freeze` con URLs, encabezados esperados, categorías, moneda, WhatsApp, umbrales de badges y matriz de delivery | Ninguno |
| `SheetsService` | `js/sheets.js` | `parseCSV`, `validateHeaders`, `fetchProductsCSV` | Ninguno |
| `InventoryApi` | `js/inventory-api.js` | `isConfigured`, `fetchLiveProducts`, `postAction`, `submitOrder` | `BABY_STORE_CONFIG` |
| `ProductsModule` | `js/products.js` | `detectColumnMapping`, `mapRecordToProduct`, `markBestSellers`, `filterActiveProducts`, `filterProducts`, `formatCurrency`, `formatPrice`, `showStatus`, `renderGrid`, `openImageLightbox`, `closeImageLightbox` | `BABY_STORE_CONFIG`, `FavoritesModule` (opcional) |
| `FavoritesModule` | `js/favorites.js` | `init`, `isFavorite`, `getCount`, `toggle`, `remove`, `syncWithCatalog`, `syncHeartButtons`, `createHeartSvg`, `renderSection` | `ProductsModule`, `CartModule` |
| `CartModule` | `js/cart.js` | `addItem`, `increaseQuantity`, `decreaseQuantity`, `removeItem`, `clear`, `getItems`, `openDrawer`, `closeDrawer`, `buildWhatsAppUrl`, `checkoutWhatsApp`, `syncWithCatalog`, `showToast`, `render`, `initDrawerControls` | `BABY_STORE_CONFIG`, `ProductsModule`, `InventoryApi` |
| `window.BabyStoreApp` | `js/app.js` | `refreshCatalog(options)`, `getState()` | Todos los módulos públicos |
| `CheckoutModule` *(inactivo)* | `js/checkout.js` | `init`, `openModal`, `closeModal` | `BABY_STORE_CONFIG`, `CartModule`, `ProductsModule`, `InventoryApi`, `window.BabyStoreApp` |
| Backend GAS (`doGet`, `doPost`) | `google-apps-script/Code.gs` | Endpoints HTTP públicos (`products`, `stock`, `createOrder`), locks, validación de stock/precios y lectura histórica de ventas confirmadas | Servicios nativos de Google Apps Script |

---

## 5. Contratos DOM: IDs, selectores, clases CSS y eventos críticos

### Tienda pública (`index.html`)

| Elemento / ID | Módulo consumidor | Evento / Uso |
|---|---|---|
| `#search-input` | `app.js` | `input` → filtra por nombre en tiempo real |
| `#category-filters` + `.filter-chip[data-category]` | `app.js` | `click` delegado → filtra por categoría, actualiza `.active` y `aria-selected` |
| `#refresh-btn` | `app.js` | `click` → `refreshCatalog()` (`bustCache: true`) |
| `#catalog-summary`, `#catalog-status`, `#products-grid` | `app.js`, `products.js` | Resumen numérico, estados (`is-loading`, `is-empty`, `is-error`) y grilla de `.product-card` |
| `#favorites-count`, `#favorites-summary`, `#favorites-empty`, `#favorites-grid` | `favorites.js` | Badge en nav, resumen, estado vacío y grilla de favoritos |
| `.favorite-btn[data-product-id]` | `products.js`, `favorites.js` | `click` → `FavoritesModule.toggle(product)`; sincronización de clase `.is-active` |
| `#image-lightbox`, `#lightbox-stage`, `#lightbox-img`, `#lightbox-caption`, `#lightbox-close-btn`, `#lightbox-zoom-in-btn`, `#lightbox-zoom-out-btn`, `#lightbox-zoom-reset-btn`, `#lightbox-zoom-level` | `products.js` | Modal de zoom (`wheel`, `mousedown`/`mousemove`/`mouseup`, `touchstart`/`touchmove`/`touchend`, `Escape`, clic en backdrop) |
| `#cart-toggle-btn`, `#cart-close-btn`, `#cart-backdrop`, `#cart-drawer` | `cart.js` | Apertura/cierre del drawer (clase `.is-open`, `aria-hidden`, `aria-expanded`) |
| `#cart-count`, `#cart-units-summary`, `#cart-items`, `#cart-subtotal`, `#cart-delivery`, `#cart-total`, `#cart-checkout-btn`, `#cart-clear-btn` | `cart.js` | Renderizado del carrito, totales y acciones (`checkoutWhatsApp`, `clear`) |
| `#delivery-department`, `#delivery-province`, `#delivery-district`, `#delivery-custom-fields`, `#delivery-department-custom`, `#delivery-province-custom`, `#delivery-district-custom` | `cart.js` | Selectores dependientes (`change`) e inputs libres (`input`) de la calculadora de delivery |
| `#toast-container` | `cart.js` | Inserción dinámica de `.toast.toast-{success\|warning\|error\|info}` con salida `.is-leaving` |
| `#current-year` | `app.js` | Inyección del año actual en el footer |

---

## 6. Flujo de inicialización

```mermaid
sequenceDiagram
    participant DOM as DOMContentLoaded
    participant App as app.js
    participant Cart as CartModule
    participant Fav as FavoritesModule
    participant API as InventoryApi / SheetsService
    participant Prod as ProductsModule

    DOM->>App: init()
    App->>App: Actualiza #current-year
    App->>Cart: initDrawerControls() + initDeliveryControls() + render()
    App->>Fav: init() (contador + render vacío inicial)
    App->>App: bindEvents() (filtros, búsqueda, refresh)
    App->>API: loadCatalog() -> fetchLiveProducts()
    alt Apps Script OK
        API-->>App: { headers, records, isEmpty }
    else Fallback CSV
        App->>API: fetchProductsCSV(SHEETS_CSV_URL)
        API-->>App: { headers, records, isEmpty }
    end
    App->>Prod: detectColumnMapping() + mapRecordToProduct() + markBestSellers() + filterActiveProducts()
    App->>Cart: syncWithCatalog(activeProducts)
    App->>Fav: syncWithCatalog(activeProducts)
    App->>Prod: filterProducts() + renderGrid()
```

*(El panel administrativo `admin/index.html` fue eliminado.)*

---

## 7. Puntos de entrada y archivos sensibles a modificaciones

- **Puntos de entrada:** `index.html` (tienda pública), `google-apps-script/Code.gs` (`doGet`, `doPost`).
- **Archivos de alto impacto / sensibles:**
  1. `js/config.js`: Cambiar claves o estructura rompe `inventory-api.js`, `products.js` y `cart.js`.
  2. `google-apps-script/Code.gs`: Cualquier cambio requiere **redespliegue manual** como nueva versión del Web App en Google Apps Script; si cambia el contrato de acciones o nombres de encabezados, rompe la tienda pública.
  3. `js/products.js`: Centraliza `formatCurrency` (usado por `cart.js` y `checkout.js`) y el esquema interno del objeto producto (`id`, `nombre`, `precioNumerico`, `stock`, `isActive`, `isOutOfStock`, etc.).
  4. `js/cart.js`: Provee `showToast` (usado también por `favorites.js` y `app.js`).

---

## 8. Sistema visual, responsive y recursos

### Paleta de colores (`css/styles.css:5-36`)
- **Fondos:** `--bg-page: #fcefeb` (rosa crema con gradientes radiales pastel fijos), `--bg-surface: #ffffff`, `--bg-soft: #fdf5f9`, `--bg-accent-soft: #e9f8f8`.
- **Textos:** `--text-main: #493b50` (ciruela oscuro), `--text-muted: #75657d`, `--text-light: #ffffff`.
- **Acentos de marca:** `--primary: #24bfc0` (turquesa), `--primary-hover: #1ca7a8`, `--secondary: #b99bd9` (lila), `--pink: #f49bbe`, `--celeste: #a8dde0`, `--yellow: #f6c65b`, `--border-color: #efe0e6`.
- **Semánticos:** Éxito (`#e7f8f0` / `#1b6b46`), Advertencia (`#fff6dc` / `#855a00`), Error (`#fdebf0` / `#a22745`), WhatsApp (`#25d366` / hover `#1ebe5d`), Oferta (`#dc2626`), Nuevo (`#0d9488`), Más vendido (`#d97706`).

### Tipografía y radios
- **Cuerpo:** `"Nunito", system-ui, ...` (`line-height: 1.6`).
- **Títulos y marca:** `"Quicksand", sans-serif` (`.brand-name`, `.hero-title` con `clamp(1.9rem, 3.6vw, 2.9rem)`, `.section-title`, `.product-title`).
- **Radios:** `--radius-sm: 12px`, `--radius-md: 20px`, `--radius-lg: 28px`, botones y pills `999px`.

### Breakpoints responsive verificados (`css/styles.css`)
- **Desktop (> 1024px):** `.products-grid` de 4 columnas; `.hero-grid` de 2 columnas (`1.3fr 0.9fr`).
- **`<= 1024px` (line 1739):** `.products-grid` pasa a 3 columnas.
- **`<= 900px` (line 1746):** `.hero-grid` pasa a 1 columna; `.main-nav` baja a segunda fila completa (`order: 3; width: 100%`).
- **`<= 600px` (lines 1100, 1136, 1732, 1768):** `.products-grid` pasa a **2 columnas** compactas (`gap: 10px`), `.cart-label` se oculta, `.header-brand-block` y `.header-actions` ocupan 100% del ancho, `.footer-inner` se apila centrado, `.product-footer` se apila en columna.
- **`<= 480px` (line 1415):** `.cart-delivery-fields` pasa de 3 columnas a 1 columna.
- **`<= 360px` (line 1864):** Ajuste compacto final de `.products-grid` (`gap: 8px`, padding reducido).

### Recursos gráficos
- **Logo activo:** `logo/logobabystore1.jpeg` (42×42 px en header, favicon y `og:image`).
- **Placeholder:** `assets/img/product-placeholder.svg` (400×400 SVG ligero).
- **Fotografías de catálogo:** 32 archivos `.jpg` en `assets/img/` (~18.38 MB en total; pesos entre 121 KB y 933 KB por imagen, sin formato WebP ni variantes responsive).
