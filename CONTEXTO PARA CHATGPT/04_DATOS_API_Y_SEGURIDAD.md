# 04 — Datos, API y Seguridad de BABY-STORE-WEB

> **Metadatos:** Análisis al `2026-12-11` | Rama `main` | Commit `9e3be42` (`9e3be422ff91773a06214b9b8130438e887b2693`).
> **Redacción de secretos:** Todos los identificadores publicados, subdominios personales, números telefónicos y credenciales están redactados mediante marcadores `[...]`.

---

## 1. Fuentes de datos y almacenamiento

| Capa / Medio | Propósito | Alcance / Persistencia | Evidencia |
|---|---|---|---|
| **Google Sheets — `"Hoja 1"` (CSV público)** | Catálogo de productos e inventario (fuente única activa, editada manualmente por el propietario) | Remoto (leído directamente vía `SheetsService.fetchProductsCSV`; sin llamadas a GAS ni Worker) | `config.js:6-7`, `sheets.js`, `app.js` |
| **Google Sheets — `"Pedidos"` *(sin escrituras activas)*** | Historial preservado de pedidos previos | Remoto (conservado intacto; `createOrder` está desactivado en el frontend) | `Code.gs:13` |
| **Navegador `localStorage`** | Carrito (`baby_store_cart_v1`), delivery (`baby_store_delivery_v1`), favoritos (`baby_store_favorites_v1`) compartidos entre `/inicio/`, `/catalogo/` y `/favoritos/` | Local por origen, persistente | `cart.js:6-7`, `favorites.js:6` |

---

## 2. Esquema verificado de Google Sheets

### 2.1 Hoja de productos (`"Hoja 1"` o primera hoja con columnas requeridas)
`getProductsSheet_()` (`Code.gs:835-849`) busca primero `"Hoja 1"` y, si no cumple `REQUIRED_PRODUCT_HEADERS`, escanea el resto de hojas (excluyendo `"Pedidos"`).

| Columna | Requerida en GAS | Esperada en Frontend | Tipo / Valores verificados | Notas |
|---|---|---|---|---|
| `ID` | **Sí** | Sí | String (clave única lógica) | Si falta en frontend, genera `prod-<index+1>` |
| `Nombre` | **Sí** | Sí | String | Usado en búsqueda y tarjetas |
| `Categoria` | No | Sí | `"Niños"`, `"Niñas"`, `"Unisex"` | Default `"Sin categoría"` |
| `Descripcion` | No | Sí | String | Default genérico en UI si vacío |
| `Precio` | **Sí** | Sí | Número >= 0 (acepta `,` o `.` decimal) | Precio base/original |
| `Talla` | No | Sí | String | Informativo (no selector de variantes) |
| `Color` | No | Sí | String | Informativo |
| `Imagen` | No | Sí | URL o ruta relativa (ej. `assets/img/producto-01.jpg`) | Fallback a `product-placeholder.svg` |
| `Stock` | **Sí** | Sí | Entero >= 0 (o vacío/`null`) | En `createOrder`/`adminConfirmOrder` exige entero (`Number.isInteger`) |
| `Estado` | **Sí** | Sí | `"Disponible"` / `"Agotado"` | Solo `"Disponible"` se muestra en tienda |
| `Producto` | No | Sí | String | Mapeado por GAS (`Code.gs:1065`), no renderizado en UI |
| `Precio/oferta` | No | Sí | Número >= 0 | Tiene prioridad sobre `Porcentaje` si `Descuento activo` es verdadero |
| `Descuento activo` | No | Sí | `"SI"`, `"true"`, `"1"`, `"activo"` | Normalizado sin tildes ni mayúsculas |
| `Porcentaje` | No | Sí | Número o texto con `%` (ej. `0.2`, `20`, `20%`) | Soporta formato decimal de porcentaje de Google Sheets (`0 < v < 1` → ×100) |
| `Fecha registro` *(opcional)* | No | Opcional | `Date`, `YYYY-MM-DD`, `DD/MM/YYYY` | Alias aceptados: `Fecha de registro`, `FechaRegistro`, `Fecha`. Alimenta badge `NUEVO` |
| `PrecioFinal` *(calculada)* | Calculada en `doGet` | Mapeada | Número | Retornada por `Code.gs:1069` |
| `UnidadesVendidas` *(calculada)* | Calculada en `doGet` | Mapeada | Entero >= 0 | Suma de cantidades en pedidos `CONFIRMADO`; solo disponible vía API (no vía fallback CSV) |

### 2.2 Hoja de pedidos (`"Pedidos"`)
Creada o completada automáticamente con 19 columnas (`CONFIG.ORDERS_HEADERS`, `Code.gs:19-39`):

`ID Pedido` | `Fecha y Hora` | `Clave Idempotencia` | `Nombre Cliente` | `WhatsApp` | `Direccion` | `Referencia Ubicacion` | `Metodo Entrega` | `Observaciones` | `IDs Productos` | `Productos` | `Cantidades` | `Precio Unitario` | `Subtotal` | `Total Compra` | `Estado Pedido` | `Detalle JSON` | `Fecha Accion` | `Admin Responsable`

- **Relación con `"Hoja 1"`:** Referencia lógica por `ID` de producto dentro de `Detalle JSON` (array JSON con `{ id, nombre, talla, quantity, unitPrice, originalPrice, discountActive, discountPercent, subtotal }`) y respaldo separado por `" | "` en `IDs Productos`, `Productos`, `Cantidades`, `Precio Unitario`, `Subtotal` (`Code.gs:366-375, 1136-1180`).
- **Formato de `ID Pedido`:** `BS-yyyyMMdd-XXXX` (4 dígitos aleatorios `1000..9999`, `Code.gs:1320-1324`).
- **Estados válidos:** `PENDIENTE` (inicial) → `CONFIRMADO` o `CANCELADO` (terminales).

---

## 3. Contratos de lectura activos y API archivada

### 3.1 Fuente única activa (solo lectura)
- `GET [SHEETS_CSV_URL]` (con `&_ts=<ms>` cuando `bustCache: true`, `cache: "no-store"`). Devuelve texto CSV plano parseado por `SheetsService.parseCSV()`.
- Verificado en lectura real (sin escrituras): 14 columnas, 98 filas activas.

### 3.2 API Cloudflare Worker → Google Apps Script *(DESACTIVADA TEMPORALMENTE)*
`BABY_STORE_CONFIG.USE_APPS_SCRIPT = false` y `js/inventory-api.js` no se carga en ninguna página HTML. El archivo `google-apps-script/Code.gs` permanece archivado localmente con los endpoints `GET` (`products`/`stock`) y `POST` (`createOrder`) sin acciones administrativas, pero la tienda no realiza ninguna petición hacia ellos.

---

## 4. Autenticación, sesiones, CORS y caché

- **Autenticación y sesiones:** Ya **no existe** autenticación ni sesiones administrativas en el frontend ni en el código local de `google-apps-script/Code.gs`. *(Nota operativa: al desplegar la nueva versión de `Code.gs` en Apps Script, se recomienda eliminar manualmente `ADMIN_USERNAME` y `ADMIN_PASSWORD_HASH` de `ScriptProperties` si existían.)*
- **CORS:**
  - En el cliente, `InventoryApi.postAction()` usa `Content-Type: text/plain;charset=utf-8` para evitar `OPTIONS` preflight.
  - **No verificable en repo:** La política real de cabeceras `Access-Control-Allow-Origin` configurada en el Cloudflare Worker externo.
- **Caché:**
  - Las peticiones `fetch` usan `cache: "no-store"` y query string `_ts=Date.now()`.
  - Los activos estáticos (`styles.css`, `js/*.js`) usan versionado manual por query string (`?v=20261204c`, etc.) en `index.html`.

---

## 5. Consistencia, sincronización y riesgos de pérdida de datos

1. **Concurrencia en servidor:** `createOrder` utiliza `LockService.getScriptLock()` con timeout de 15 segundos para evitar pedidos duplicados concurrentes.
2. **Riesgo de pérdida silenciosa de pedidos en el flujo activo de WhatsApp (`js/cart.js:481-506`):**
   - `checkoutWhatsApp()` dispara `InventoryApi.submitOrder(...)` sin `await` y descarta cualquier error (`.catch(() => {})`), limpiando el carrito inmediatamente.
   - Si el navegador bloquea el popup y ejecuta `window.location.href = waUrl`, la navegación puede cancelar el `fetch` POST en curso antes de completarse.
   - Resultado: el cliente envía el mensaje por WhatsApp, pero el pedido **nunca queda registrado** en `"Pedidos"`.
3. **Inconsistencia de totales con delivery:** El mensaje de WhatsApp suma el costo de delivery (`S/ 5.00`), pero `createPendingOrder_()` calcula `Total Compra` únicamente con los productos. El delivery solo queda como texto libre en `Observaciones`.
4. **Desfase entre CSV público y API en vivo:** Google Sheets CSV publicado suele tener un retraso de propagación de varios minutos; si se activa el fallback CSV, el cliente podría ver stock o precios ligeramente desactualizados (aunque el servidor siempre valida contra la hoja viva).

---

## 6. Configuración y variables necesarias (valores redactados)

| Ubicación | Clave / Propiedad | Valor / Formato | Sensibilidad |
|---|---|---|---|
| `js/config.js:6-7` | `SHEETS_CSV_URL` | `https://docs.google.com/spreadsheets/d/e/[ID_PUBLICACION_REDACTADO]/pub?gid=0&single=true&output=csv` | Baja (público en frontend, solo lectura de catálogo) |
| `js/config.js:9` | `APPS_SCRIPT_URL` | `https://baby-store-api.[REDACTADO].workers.dev` | Baja (endpoint público, contiene nombre personal en subdominio) |
| `js/config.js:30` | `WHATSAPP_NUMBER` | `[NUMERO_WHATSAPP_REDACTADO]` (Perú `51` + 9 dígitos) | Media (teléfono comercial/personal) |
| `index.html:35,50` | Enlaces Facebook / TikTok | `[URL_FACEBOOK_REDACTADA]`, `[URL_TIKTOK_REDACTADA]` | Media (perfiles personales) |
| Cloudflare Worker *(externo)* | URL `/exec` de GAS y CORS | `[NO_PRESENTE_EN_REPO]` | **Media/Alta** (por verificar) |

---

## 7. Riesgos de seguridad identificados y medidas recomendadas (solo documentación)

| Gravedad | Riesgo verificado en código | Evidencia | Medida recomendada (sin implementar) |
|---|---|---|---|
| **Alta** | **Ausencia de rate limiting en `createOrder`:** Un atacante puede inundar la hoja `"Pedidos"` con registros falsos (DoS/cuota GAS) mientras el endpoint siga activo. | `Code.gs:79-82` | Aplicar rate limiting por IP en el Cloudflare Worker o evaluar si `createOrder` se mantiene en futuras fases. |
| **Media** | **Despliegue pendiente en Google Apps Script:** Mientras no se publique la nueva versión limpia de `Code.gs`, el Web App remoto podría seguir exponiendo los antiguos endpoints `admin*`. | `google-apps-script/Code.gs` (local) | Desplegar una nueva versión del Web App en Apps Script y limpiar `ADMIN_USERNAME`/`ADMIN_PASSWORD_HASH` de `ScriptProperties`. |
| **Media** | **Exposición de datos personales en código público:** El subdominio del Worker (`js/config.js:9`) y los enlaces sociales (`index.html:35,50`) incluyen nombres personales completos; el teléfono está embebido en `js/config.js:30`. | `js/config.js:9,30`, `index.html:35,50` | Usar un subdominio/ruta de marca (`api.abistore...`) y perfiles comerciales dedicados de la tienda. |
| **Media** | **Política CORS del Cloudflare Worker no auditable en el repo:** Si el Worker responde `Access-Control-Allow-Origin: *`, cualquier sitio externo puede invocar `createOrder`. | `js/config.js:9` | Restringir `Access-Control-Allow-Origin` en el Worker únicamente al dominio de producción (y `localhost` en desarrollo) y versionar el código del Worker en el repositorio. |
| **Media** | **Falta de validación de longitud/formato estricto en `validateCustomer_`:** Acepta campos vacíos asignando defaults genéricos. | `Code.gs:776-790` | Limitar tamaño del payload y cantidad máxima de ítems por pedido. |
