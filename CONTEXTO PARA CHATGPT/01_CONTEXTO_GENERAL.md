# 01 — Contexto General de BABY-STORE-WEB

> **Metadatos de auditoría**
> - **Fecha de análisis:** 2026-12-11
> - **Repositorio:** `BABY-STORE-WEB`
> - **Rama analizada:** `main` (sincronizada con `origin/main`, árbol de trabajo limpio al iniciar la auditoría)
> - **Último commit verificado:** `9e3be42` (`9e3be422ff91773a06214b9b8130438e887b2693`, fecha `2026-12-11 11:44:01 -0500`)
> - **Alcance de la inspección:** Análisis y actualización tras la eliminación del panel administrativo, la desactivación temporal de Google Apps Script / Cloudflare Worker (operando 100% con CSV público de Google Sheets) y la reorganización Mobile First en carpetas con URLs limpias (`inicio/`, `catalogo/`, `favoritos/` y redirección desde `index.html`).

---

## 1. Propósito de la web, público objetivo y alcance real

### Hechos verificados en el código
- **Nombre técnico del proyecto:** `BABY-STORE-WEB` (`README.md:1`, `js/config.js:2`).
- **Marca comercial visible en la interfaz:** **ABI STORE — Moda Infantil** (`index.html:7,27-28`).
- **Propósito:** Tienda virtual pública de ropa infantil (conjuntos y prendas para niños, niñas y unisex) con catálogo dinámico sincronizado desde Google Sheets y carrito de compras con cierre por WhatsApp. **La gestión de productos, precios, ofertas y existencias se realiza directamente desde Google Sheets** (el panel administrativo web fue eliminado definitivamente).
- **Público objetivo y ubicación geográfica:**
  - **Moneda y configuración regional:** Soles peruanos (`PEN`, `S/`, locale `es-PE` en `js/config.js:28-29`).
  - **Zona horaria del backend:** `America/Lima` (`google-apps-script/Code.gs:1081,1321,1329`).
  - **Cobertura de delivery preconfigurada:** Departamento y provincia de **San Martín** (Perú), distritos `Cacatachi`, `Tarapoto`, `La Banda de Shilcayo`, `Morales` y `Lamas` con tarifa fija de `S/ 5.00`, además de opciones abiertas (`Otro distrito`, `Otra provincia`, `Otro departamento`) marcadas como `"Pendiente de confirmación"` (`js/config.js:36-59`).
- **Canales de contacto y presencia:**
  - Pedidos enviados por **WhatsApp** (`https://wa.me/[NUMERO_WHATSAPP_REDACTADO]?text=...`, `js/config.js:30`, `js/cart.js:450`).
  - Enlaces en el encabezado hacia perfiles oficiales de **Facebook** (`[URL_FACEBOOK_REDACTADA]`) y **TikTok** (`[URL_TIKTOK_REDACTADA]`) (`index.html:32-64`).

### Inferencias
- El negocio opera como comercio electrónico ligero sin pasarela de pago en línea: el cliente arma su carrito, selecciona su ubicación de envío y envía el resumen por WhatsApp para coordinar pago y entrega manualmente, mientras el propietario gestiona catálogo, precios, ofertas e inventario directamente desde Google Sheets.

---

## 2. Tecnologías utilizadas y versiones verificadas

El proyecto **no utiliza** `package.json`, gestores de paquetes (`npm`/`yarn`), bundlers, preprocesadores CSS ni frameworks JS. Todo es código estático puro.

| Capa | Tecnología | Versión / Detalle verificado | Evidencia |
|---|---|---|---|
| **Estructura** | HTML5 | Estándar (`<!DOCTYPE html>`, `lang="es"`) | `index.html:1-2` |
| **Estilos** | CSS3 puro | Custom Properties (`:root`), Grid, Flexbox, Media Queries; 1,876 líneas | `css/styles.css` |
| **Tipografías** | Google Fonts | `Nunito` (400, 600, 700, 800) y `Quicksand` (600, 700) vía CDN | `index.html:14-16` |
| **Lógica Frontend** | Vanilla JavaScript (ES6+) | Patrón de módulos IIFE globales (`const Module = (() => {...})()`), `fetch`, `localStorage`, `Intl.NumberFormat`, `crypto.randomUUID` | `js/*.js` |
| **Backend / API (archivado)** | Google Apps Script (V8) + Cloudflare Worker | Desactivado temporalmente (`USE_APPS_SCRIPT: false`); sin llamadas activas desde la tienda | `js/config.js`, `js/inventory-api.js`, `google-apps-script/Code.gs` |
| **Fuente de datos activa** | Google Sheets CSV público | Endpoint `pub?gid=0&single=true&output=csv` parseado manualmente (RFC 4180) — **fuente única activa** | `js/config.js:6-7`, `js/sheets.js`, `js/app.js` |
| **Control de versiones** | Git / GitHub | Rama `main`, 56 commits | Inspección de Git |

---

## 3. Funcionalidades públicas y administrativas existentes

*(El detalle paso a paso se documenta en `03_FUNCIONALIDADES_Y_FLUJOS.md`.)*

### Tienda pública multipágina (`inicio/`, `catalogo/`, `favoritos/`)
1. **URLs limpias y redirección raíz:** `index.html` en la raíz redirige automáticamente mediante ruta relativa a `inicio/`. Cada sección vive en su propia carpeta (`inicio/index.html`, `catalogo/index.html`, `favoritos/index.html`) compartiendo CSS y JS con rutas relativas (`../`).
2. **Encabezado compacto Mobile First compartido:** Fila 1 (marca + iconos compactos de Facebook y TikTok sin etiquetas de texto), Fila 2 (buscador global + carrito con contador), Fila 3 (navegación en una sola fila: `Inicio`, `Catálogo`, `Favoritos` con contador y estado activo resaltado).
3. **Catálogo dinámico directo desde CSV (`catalogo/`):** Consulta exclusivamente `SheetsService.fetchProductsCSV()`, resuelve rutas de imágenes relativas del CSV automáticamente desde subdirectorios (`ProductsModule.resolveAssetPath()`), soporta búsqueda inicial por URL (`?q=...`), filtro por categorías (`Todos`, `Niños`, `Niñas`, `Unisex`), buscador por nombre en tiempo real y botón manual `"Actualizar catálogo"` sin caché.
4. **Etiquetas comerciales y ofertas:**
   - Precios con descuento (`OFERTA -X%`, precio original tachado y precio final).
   - Badge `NUEVO` (productos con `Fecha registro` dentro de los últimos 15 días).
   - Badge `MÁS VENDIDO` (se muestra únicamente si la fuente CSV incluye una columna válida `UnidadesVendidas` con valores > 0; no se generan datos artificiales).
   - Indicador `Últimas unidades` (stock entre 1 y 3) y estado visual `Agotado` si stock = 0.
5. **Visor de imágenes (Lightbox):** Disponible en `catalogo/` y `favoritos/` con zoom de 100% a 400%, rueda de ratón, arrastre (pan) y gesto táctil *pinch-to-zoom*.
6. **Lista de favoritos (`favoritos/`):** Guardada en `localStorage` (`baby_store_favorites_v1`), compartida entre páginas, con contador sincronizado y sincronización automática con el CSV.
7. **Carrito de compras lateral (Drawer compartido):** Persistente en `localStorage` (`baby_store_cart_v1`), calculadora de delivery (`baby_store_delivery_v1`), control de cantidades contra stock real y **envío directo por WhatsApp** sin llamadas a `InventoryApi.submitOrder()`.

### Administración e inventario (sin panel web)
- El panel administrativo (`/admin/`) fue **eliminado definitivamente** del proyecto.
- La gestión de productos, precios, ofertas, estados (`Disponible`/`Agotado`) y stock se realiza **manual y directamente en Google Sheets** (`"Hoja 1"`). La hoja `"Pedidos"` y sus registros históricos se conservan intactos para trazabilidad y para el cálculo del indicador `MÁS VENDIDO`.

---

## 4. Estado de implementación, entornos y despliegue conocido

### Qué está implementado (verificado en código)
- Tienda pública completa en `index.html` + `css/styles.css` + `js/{config,sheets,inventory-api,products,favorites,cart,app}.js`.
- Backend público limpio en `google-apps-script/Code.gs` (lectura de productos con ventas históricas confirmadas y creación de pedidos `PENDIENTE` con idempotencia, sin acciones administrativas).
- 31 fotografías locales de productos en `assets/img/` (`producto-01.jpg` a `producto-30.jpg`, `producto-34.jpg`, `conjunto-lazo-denim.jpg`) más 2 SVGs (`logo.svg`, `product-placeholder.svg`) y el logo raster `logo/logobabystore1.jpeg`.

### Qué es parcial o está desacoplado (verificado en código)
- **Módulo `js/checkout.js` (Checkout modal con formulario de cliente):** Está completamente codificado (374 líneas) y tiene sus estilos en `css/styles.css:1533-1736`, pero **no está enlazado en `index.html`** ni existen en el HTML los elementos del modal (`#checkout-modal`, `#checkout-form`, etc.). El botón de compra del carrito llama directamente a `CartModule.checkoutWhatsApp()` en lugar de `CheckoutModule.openModal()`.
- **Asset `assets/img/logo.svg` sin uso:** Existe en disco, pero `index.html` usa `logo/logobabystore1.jpeg`.

### Entornos y despliegue (verificado vs. no confirmado)
- **Entorno local (verificado):** `README.md:23-30` indica ejecutar `python -m http.server 5500` y abrir `http://localhost:5500`.
- **Repositorio remoto (verificado):** GitHub (`https://github.com/xLuis-DMx/BABY-STORE-WEB`), rama `main`.
- **Proxy API (verificado por URL en `js/config.js:9`):** Desplegado en Cloudflare Workers (`https://baby-store-api.[REDACTADO].workers.dev`).
- **Pendiente de confirmar:**
  - Plataforma de hosting del sitio estático en producción (posiblemente GitHub Pages, Cloudflare Pages, Netlify o Vercel — **no hay archivos de configuración de despliegue en el repo**).
  - Si la versión desplegada actualmente en Google Apps Script coincide exactamente con `google-apps-script/Code.gs` del repositorio.
  - Código y reglas CORS del Cloudflare Worker intermediario.
  - Si el propietario ha ejecutado `setupAdminCredentials()` en el proyecto de Apps Script.

---

## 5. Reglas y decisiones de diseño o negocio identificables

1. **Separación entre pedido y descuento de inventario:** Crear un pedido público **nunca** descuenta stock; siempre nace en estado `PENDIENTE`. El inventario se ajusta manualmente desde Google Sheets (`"Hoja 1"`).
2. **Cálculo de precios en servidor para pedidos:** Al enviar `createOrder`, el frontend solo envía `{ id, quantity }`; el servidor consulta los precios y descuentos vigentes directamente en Google Sheets (`js/cart.js:467-470`, `google-apps-script/Code.gs:262-332`).
3. **Visibilidad controlada por columna `Estado`:** Solo se muestran productos con `Estado = Disponible` (comparación insensible a mayúsculas y tildes). Sin embargo, si `Estado = Disponible` y `Stock = 0`, el producto **sí se muestra** con etiqueta `"Agotado"`, aviso rojo y botón deshabilitado (`js/products.js:283,319,599-626`).
4. **Cero dependencias de build:** Todo corre directamente en el navegador sin compilación; las versiones de caché se gestionan manualmente con query strings (`?v=YYYYMMDDx`) en `index.html`.
5. **Renderizado seguro contra XSS en el DOM:** Tanto el catálogo como el carrito construyen nodos con `document.createElement` y `textContent` en lugar de inyectar datos de usuario o de la hoja vía `innerHTML`.
6. **Prevención de inyección de fórmulas en Sheets:** `preventFormulaInjection_()` antepone una comilla simple `'` a textos que inicien con `=`, `+`, `-` o `@` antes de escribir en `"Pedidos"` (`google-apps-script/Code.gs:1355-1361`).

---

## 6. Resumen de estado: Implementado vs. Parcial vs. No confirmado

| Aspecto | Estado | Notas |
|---|---|---|
| Catálogo público (CSV directo) | **Implementado** | Fuente única activa (`SheetsService.fetchProductsCSV`) |
| Separación multipágina Mobile First (URLs limpias) | **Implementado** | `inicio/`, `catalogo/`, `favoritos/` + redirección relativa desde `index.html` |
| Rediseño comercial Mobile First de `inicio/` | **Implementado** | Banner con collage real, compra por categoría (`?categoria=`), secciones dinámicas Recién llegados/Ofertas (ocultas si vacías), Cómo comprar, Delivery desde `config.js` y contacto WhatsApp |
| Integración GAS / Cloudflare Worker | **Desactivada temporalmente** | `USE_APPS_SCRIPT: false`; `inventory-api.js` y `Code.gs` archivados sin llamadas |
| Filtros, búsqueda, badges, ofertas, lightbox | **Implementado** | Verificado en `app.js`, `products.js`, `css/styles.css` |
| Favoritos persistentes (`localStorage`) | **Implementado** | Verificado en `favorites.js` |
| Carrito + calculadora de delivery + WhatsApp | **Implementado** | Verificado en `cart.js`, `config.js` |
| Panel administrativo (`/admin/`) | **Eliminado** | Retirado definitivamente; gestión directa desde Google Sheets |
| Modal de checkout con formulario de cliente | **Parcial / Inactivo** | Existe `js/checkout.js` y CSS, pero no está montado en `index.html` |
| Integración de costo de delivery en hoja `Pedidos` | **Parcial** | Solo se guarda en texto dentro de `Observaciones`, no suma a `Total Compra` |
| Cloudflare Worker intermediario | **No confirmado** | URL configurada en `js/config.js`, código ausente del repositorio |
| Hosting de producción y dominio | **No confirmado** | Sin `CNAME`, `netlify.toml`, `vercel.json` ni workflows en el repo |
| Estado real de la hoja Google Sheets en vivo | **No confirmado** | No se consultó la hoja remota por restricción de auditoría |
