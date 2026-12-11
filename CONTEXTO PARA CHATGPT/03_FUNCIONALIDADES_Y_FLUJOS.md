# 03 — Funcionalidades y Flujos de BABY-STORE-WEB

> **Metadatos:** Análisis al `2026-12-11` | Rama `main` | Commit `9e3be42` (`9e3be422ff91773a06214b9b8130438e887b2693`).
> *Nota: Solo se documentan funcionalidades realmente existentes en el código. Donde existe código inactivo (`js/checkout.js`), se marca expresamente.*

---

## 1. Catálogo dinámico y carga de inventario (CSV directo)

### Flujo paso a paso
1. Al dispararse `DOMContentLoaded`, `app.js:init()` inicializa `CartModule.initDrawerControls()` y `FavoritesModule.init()`, lee `?q=` si está en `catalogo/`, enlaza eventos según la página actual y llama a `loadCatalog()` en `catalogo/`, en `favoritos/` o en `inicio/` cuando existen ítems guardados en carrito/favoritos.
2. `loadCatalog()` (`js/app.js`) deshabilita `#refresh-btn` (si existe) y consulta **directamente** `SheetsService.fetchProductsCSV(BABY_STORE_CONFIG.SHEETS_CSV_URL, options)`. No se realizan llamadas a Google Apps Script ni al Cloudflare Worker.
3. **Validación y mapeo:**
   - `SheetsService.validateHeaders()` verifica los 14 encabezados esperados (`BABY_STORE_CONFIG.EXPECTED_HEADERS`).
   - `ProductsModule.detectColumnMapping(headers)` y `mapRecordToProduct()` normalizan precios, descuentos, stock, fechas y disponibilidad.
   - `ProductsModule.markBestSellers()` marca `MÁS VENDIDO` únicamente si el CSV contiene una columna válida `UnidadesVendidas` con valores > 0.
   - `ProductsModule.filterActiveProducts()` conserva solo registros con `Estado = Disponible`.
4. **Sincronización entre páginas:** `CartModule.syncWithCatalog()` y `FavoritesModule.syncWithCatalog()` actualizan precios, stock y contadores (`#cart-count`, `#favorites-count`) en `localStorage` para las tres páginas.
5. **Renderizado:** En `catalogo/` dibuja `#products-grid`; en `favoritos/` dibuja `#favorites-grid`. Las rutas de imágenes relativas del CSV se resuelven automáticamente con `ProductsModule.resolveAssetPath()`. El botón `#refresh-btn` ejecuta `refreshCatalog({ showUpdatedToast: true })`.

### Reglas de negocio y casos límite
- **Producto con `Estado = Disponible` y `Stock = 0`:** Permanece visible en el catálogo con clase `.is-out-of-stock`, pill rojo `"Agotado"`, aviso `"Aviso: Producto sin stock disponible en este momento."` y botón `"Agotado"` deshabilitado (`js/products.js:483-485,599-626,656-657`).
- **Producto con `Stock` entre 1 y 3:** Muestra pill adicional `"Últimas unidades"` (`.stock-low`, umbral configurable en `BADGES.LOW_STOCK_THRESHOLD`).
- **Producto nuevo:** Si `Fecha registro` (en formato `YYYY-MM-DD`, `DD/MM/YYYY` o parseable por `Date`) tiene diferencia entre `-1` y `15` días respecto a hoy (`BADGES.NEW_PRODUCT_DAYS`), muestra badge `"NUEVO"` (`js/products.js:358-365`).
- **Cálculo de descuentos (`resolveDiscountPricing`, `js/products.js:184-227`):**
  - Se activa si `Descuento activo` normalizado es `"si"`, `"true"`, `"1"` o `"activo"` y `Precio > 0`.
  - Prioridad de precio final: si `Precio/oferta` es válido (>= 0), se usa ese valor; si no, se calcula `originalPrice * (1 - porcentaje / 100)`.
  - Si no se informó `Porcentaje` pero `finalPrice < originalPrice`, calcula el porcentaje redondeado automáticamente.
  - Muestra badge `OFERTA -X%`, precio original tachado y precio final en rojo (`#dc2626`).
- **Variantes (Talla / Color):** No existe selector interactivo de variantes dentro de la tarjeta. `Talla` y `Color` se muestran como pills informativos (`Tallas: ...`, `Color: ...`); cada variante distinta debe existir como una fila/ID propio en Google Sheets.
- **Error de imagen:** El evento `error` del `<img>` reemplaza `src` por `BABY_STORE_CONFIG.PLACEHOLDER_IMAGE` (`js/products.js:497-501`). *(Ver riesgo de bucle infinito en `05_ESTADO_ACTUAL_Y_CONTINUIDAD.md`.)*

---

## 2. Navegación multipágina, filtros y búsqueda global

- **Redirección raíz (`index.html`):** Al entrar a `/`, redirige automáticamente a `inicio/` preservando query string y hash.
- **Navegación (`.main-nav`):** 3 enlaces relativos en una sola fila (`Inicio` → `../inicio/`, `Catálogo` → `../catalogo/`, `Favoritos` → `../favoritos/` con `#favorites-count`), resaltando la página activa con `.is-active` y `aria-current="page"`.
- **Categorías (`#category-filters` en `catalogo/` y tarjetas en `inicio/`):** Chips `Todos`, `Niños`, `Niñas`, `Unisex`. Las tarjetas de `inicio/` enlazan a `../catalogo/?categoria=<Nombre>` y `app.js:hydrateFiltersFromUrl()` aplica el filtro automáticamente al cargar el catálogo.
- **Página de inicio comercial (`inicio/` + `js/home.js`):** Reutiliza la única carga CSV de `app.js` para mostrar hasta 4 productos en **Recién llegados** (ordenados por `fechaRegistro` descendente) y hasta 4 en **Ofertas especiales** (descuentos activos reales); si alguna no tiene productos válidos, se oculta automáticamente. Además muestra **Cómo comprar**, **Servicio de delivery** (leído desde `BABY_STORE_CONFIG.DELIVERY.LOCATIONS`) y contacto directo por WhatsApp.
- **Buscador global (`#header-search-form` + `#search-input`):**
  - En `catalogo/`: filtra en tiempo real (`input`) por `product.nombre` normalizado y al enviar (`submit`) desplaza suavemente hacia la grilla.
  - En `inicio/` y `favoritos/`: al enviar (`submit`), redirige a `../catalogo/?q=<término>` (o `../catalogo/` si está vacío), donde `hydrateSearchFromUrl()` precarga y aplica el filtro automáticamente.

---

## 3. Visor de imágenes (Lightbox con zoom)

- **Disparador:** Clic en cualquier `.product-image` de `#products-grid` o `#favorites-grid` llama a `ProductsModule.openImageLightbox(src, nombre)` (`js/products.js:502-505`).
- **Controles:**
  - Zoom in (`+`) / Zoom out (`−`) en pasos de `0.5` (rango `1x` a `4x` = `100%` a `400%`), y botón `Restablecer`.
  - Rueda del ratón (`wheel`) con incrementos de `±0.25`.
  - Gesto táctil de 2 dedos (*pinch-to-zoom*).
  - Arrastre (pan) con ratón o 1 dedo cuando `scale > 1`, acotado a los bordes de la imagen (`clampLightboxPan`).
  - Cierre por botón `×`, tecla `Escape` o clic fuera de la imagen/barra/caption.
- **Estado del body:** Añade `body.lightbox-open` (`overflow: hidden`) mientras está abierto.

---

## 4. Lista de favoritos ("Mis favoritos")

- **Persistencia:** Array de IDs únicos en `localStorage["baby_store_favorites_v1"]` (`js/favorites.js:6-29`).
- **Flujo de usuario:**
  1. Al pulsar el botón de corazón (`.favorite-btn`) en una tarjeta, `FavoritesModule.toggle(product)` agrega o quita el ID, guarda en `localStorage`, actualiza el contador `#favorites-count`, sincroniza todos los corazones del DOM (`syncHeartButtons`), re-renderiza `#favorites-grid` y lanza un Toast (`success` o `info`).
  2. La sección `#favoritos` reutiliza `ProductsModule.renderGrid()` con el mismo callback de `CartModule.addItem`, por lo que las tarjetas de favoritos permiten ampliar imagen, quitar de favoritos y agregar al carrito.
  3. Al actualizarse el catálogo (`syncWithCatalog`), cualquier favorito cuyo ID ya no esté activo en Google Sheets se purga silenciosamente de `localStorage`.

---

## 5. Carrito de compras y calculadora de delivery

### Gestión de ítems (`js/cart.js`)
- **Persistencia:** Array de objetos en `localStorage["baby_store_cart_v1"]`.
- **Agregar producto (`addItem`, líneas 189-249):**
  - Valida que `product.stock` sea número finito >= 0 (`getValidStock`). Si es `null` → Toast de error `"Error al agregar el producto"`. Si es `0` o `isOutOfStock` → Toast de error `"Producto agotado"`.
  - Si el producto ya existe en el carrito, actualiza su `stock` y `precioNumerico`; si `quantity >= validStock` muestra Toast `warning` `"Has alcanzado el stock máximo disponible"` y no incrementa.
  - En caso contrario incrementa en 1 (o agrega con `quantity: 1`), guarda, re-renderiza y muestra Toast `success`.
- **Controles dentro del drawer (`#cart-drawer`):**
  - Botones `−` (mínimo 1, deshabilitado si `quantity <= 1`), `+` (deshabilitado si `validStock === null` o `quantity >= validStock`), `Eliminar` (por ítem) y `Vaciar carrito` (`#cart-clear-btn`).
  - Si el producto alcanzó el stock máximo, muestra aviso inline `.cart-item-max-msg`.

### Calculadora de delivery (`js/cart.js:56-117, 710-848`)
- **Persistencia:** Objeto en `localStorage["baby_store_delivery_v1"]`.
- **Selectores en cascada:** `#delivery-department` → `#delivery-province` → `#delivery-district`, poblados desde `BABY_STORE_CONFIG.DELIVERY.LOCATIONS`.
- **Tarifas verificadas (`js/config.js:39-58`):**
  - `San Martín > San Martín > {Cacatachi, Tarapoto, La Banda de Shilcayo, Morales, Lamas}` → `S/ 5.00` (se suma al total cuando hay al menos 1 producto en el carrito).
  - Si el usuario elige `"Otro departamento"`, `"Otra provincia"` u `"Otro distrito"`, se muestran los inputs de texto libre correspondientes (`#delivery-custom-fields`, `maxlength="80"`). Cuando los 3 campos efectivos están completos, la tarifa queda como `"Pendiente de confirmación"` (`cost: 0`, `hasTariff: false`).
  - Si falta algún campo, muestra `"Selecciona ubicación"`.

---

## 6. Flujo de compra por WhatsApp (Flujo activo actual)

1. El usuario pulsa `#cart-checkout-btn` (`ENVIAR PEDIDO POR WHATSAPP`), enlazado a `CartModule.checkoutWhatsApp()` (`js/cart.js:460-507, 861`).
2. Si el carrito está vacío, muestra Toast `warning` y aborta.
3. `buildWhatsAppUrl()` arma un mensaje con:
   - Saludo `"Hola ABI STORE, quiero realizar el siguiente pedido:"`
   - Lista de ítems (cantidad, nombre, talla si existe, precio original y % si tiene descuento, precio unitario y subtotal).
   - Total de unidades, subtotal de productos, ubicación y costo de delivery (o `"Por confirmar ubicación"`), y total final (con sufijo `"(+ envío por confirmar)"` si no hay tarifa fija).
4. **Sin llamadas al servidor:** El registro automático mediante `InventoryApi.submitOrder()` está desactivado temporalmente.
5. Inmediatamente:
   - Vacía el carrito (`clear({ silent: true })`), cierra el drawer y muestra Toast `success`.
   - Abre `https://wa.me/[NUMERO_WHATSAPP_REDACTADO]?text=...` con `window.open(..., "_blank", "noopener,noreferrer")`; si el navegador bloquea el popup, redirige en la misma pestaña (`window.location.href = waUrl`).

> **Comportamiento inactivo (`js/checkout.js`):** Existe un flujo alternativo completo (`CheckoutModule`) con modal de datos del cliente (`nombre`, `whatsapp`, `direccion`, `referencia`, `metodoEntrega`, `observaciones`), espera síncrona de confirmación `PENDIENTE` del servidor, reintento con la misma `idempotencyKey` y manejo explícito de `INSUFFICIENT_STOCK` antes de abrir WhatsApp. **Actualmente NO está conectado en `index.html`.**

---

## 7. Gestión operativa de inventario y pedidos (Google Sheets)

- El panel administrativo (`/admin/`) fue **eliminado definitivamente**.
- La administración de productos, precios, ofertas, estados (`Disponible`/`Agotado`) y stock se realiza **directamente en la hoja `"Hoja 1"` de Google Sheets**.
- Los pedidos registrados desde la tienda pública siguen guardándose temporalmente en la hoja `"Pedidos"` en estado `PENDIENTE` (sin descuento automático de stock). Los registros históricos en estado `CONFIRMADO` continúan alimentando el indicador `MÁS VENDIDO` vía `getConfirmedSalesByProductId_()`.

---

## 8. Comportamientos críticos que deben preservarse

1. **Nunca descontar stock automáticamente** desde la tienda pública ni al crear un pedido en `createOrder`; el ajuste de stock es manual en Google Sheets.
2. **Fallback silencioso a CSV** si falla el Worker/Apps Script en la carga inicial del catálogo.
3. **Sincronización automática de carrito y favoritos** tras cada carga/recarga de catálogo para no vender productos eliminados o con stock reducido.
4. **Lectura histórica de ventas confirmadas** en `"Pedidos"` para el badge `MÁS VENDIDO`, sin alterar ni borrar el historial.
5. **Envío de `POST` con `Content-Type: text/plain;charset=utf-8`** para evitar bloqueos por preflight CORS con Google Apps Script.
