# 05 — Estado Actual y Continuidad de BABY-STORE-WEB

> **Metadatos de auditoría**
> - **Fecha de análisis:** 2026-12-11
> - **Rama actual:** `main` (sincronizada con `origin/main`)
> - **Último commit:** `9e3be42` (`9e3be422ff91773a06214b9b8130438e887b2693`) — `2026-12-11 11:44:01 -0500` — mensaje: `adsadsafsafdsafd`
> - **Historial:** 56 commits desde `e3cd0cb` (`2026-11-29 14:55:49 -0500`), sin tags ni stashes.
> - **Estado local actual (sin commit/push):**
  1. Panel administrativo eliminado definitivamente (`admin/`, `js/admin.js`, estilos `.admin-*` y endpoints administrativos en `Code.gs`).
  2. Integración con Google Apps Script y Cloudflare Worker desactivada temporalmente (`USE_APPS_SCRIPT: false`, `inventory-api.js` no cargado, `submitOrder` retirado de `cart.js`); la tienda opera 100% con el CSV público de Google Sheets.
  3. Tienda reorganizada en carpetas con URLs limpias (`inicio/index.html`, `catalogo/index.html`, `favoritos/index.html`) y redirección relativa en `index.html`, con resolución automática de rutas de imágenes desde subdirectorios (`ProductsModule.resolveAssetPath`), encabezado compacto Mobile First, página de inicio comercial (`js/home.js`, estilos `.home-*`, filtro `?categoria=` en catálogo) y sincronización compartida vía `localStorage`.

---

## 1. Verificación: qué fue inspeccionado y qué NO pudo verificarse

### Confirmado mediante inspección estática completa
- Todos los archivos fuente de texto del repositorio (`index.html`, `admin/index.html`, `css/styles.css`, los 9 archivos en `js/`, `google-apps-script/Code.gs`, `README.md`, `.gitignore`, SVGs).
- Estructura de directorios, listado y peso de los 34 archivos en `assets/img/` y `logo/logobabystore1.jpeg`.
- Estado, rama, remoto e historial de Git (solo lectura).

### NO verificado en ejecución (limitaciones obligatorias de esta auditoría)
- Ejecución en navegador real (renderizado visual, responsive, interacciones táctiles, apertura de WhatsApp).
- Respuestas reales del Cloudflare Worker (`APPS_SCRIPT_URL`), del Web App de Google Apps Script ni del CSV público (`SHEETS_CSV_URL`).
- Contenido real de las hojas `"Hoja 1"` y `"Pedidos"` en Google Sheets.
- Configuración de `PropertiesService` en Apps Script (`ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH`) ni coincidencia entre `google-apps-script/Code.gs` y la versión actualmente desplegada.
- Código fuente y cabeceras CORS del Cloudflare Worker externo.

---

## 2. Errores confirmados, deuda técnica y riesgos potenciales

### 2.1 Errores / defectos confirmados en código

| Gravedad | Tipo | Descripción y evidencia | Archivos afectados |
|---|---|---|---|
| **Alta** | **Bug funcional** | **Pérdida silenciosa de pedidos en flujo WhatsApp:** `checkoutWhatsApp()` llama a `InventoryApi.submitOrder()` sin `await` y con `.catch(() => {})`, limpia el carrito al instante y puede redirigir la misma pestaña (`window.location.href = waUrl`), abortando el `fetch` POST antes de llegar al servidor o ignorando errores de `INSUFFICIENT_STOCK`. | `js/cart.js:481-506` |
| **Alta** | **Inconsistencia de negocio** | **Desfase entre Total en WhatsApp y `Total Compra` en Google Sheets:** WhatsApp suma `deliveryCost` (ej. `S/ 5.00`), pero `createPendingOrder_()` solo suma ítems del catálogo y guarda el delivery únicamente como texto en `Observaciones`. | `js/cart.js:400-447,472-492`, `google-apps-script/Code.gs` |
| **Media** | **Bug potencial de bucle** | **Fallback de imagen con comparación relativa vs. absoluta:** En `img.addEventListener("error", ...)`, compara `img.src !== BABY_STORE_CONFIG.PLACEHOLDER_IMAGE`. Como `img.src` devuelve URL absoluta (`http://.../assets/img/product-placeholder.svg`) y la constante es relativa, si falla el placeholder entra en bucle infinito de eventos `error`. | `js/products.js:497-501` |

### 2.2 Código muerto, duplicado y deuda técnica

| Gravedad | Categoría | Descripción y evidencia | Archivos afectados |
|---|---|---|---|
| **Media** | **Código muerto** | `js/checkout.js` (374 líneas) y sus estilos `.checkout-*` (~200 líneas en `css/styles.css:1533-1736`) están desconectados de `index.html`. | `js/checkout.js`, `css/styles.css`, `index.html` |
| **Media** | **Lógica duplicada** | Parsing de precios, porcentajes, descuentos y normalización de texto están duplicados entre frontend (`js/products.js:32-227`) y backend (`google-apps-script/Code.gs`). Cualquier cambio en reglas de descuento debe replicarse en ambos lados. | `js/products.js`, `google-apps-script/Code.gs` |
| **Media** | **Rendimiento** | `doGet` ejecuta `getConfirmedSalesByProductId_(ss)` leyendo toda la hoja `"Pedidos"` en cada carga pública del catálogo. A medida que crezcan los pedidos, aumentará la latencia del catálogo. | `google-apps-script/Code.gs` |
| **Media** | **Peso de assets** | 32 JPGs en `assets/img/` suman **18.38 MB** (hasta ~933 KB por imagen, promedio ~600 KB). Impacta consumo de datos y velocidad en móviles. | `assets/img/*.jpg` |
| **Baja** | **Assets / Historial** | `assets/img/logo.svg` no se utiliza; muchos commits previos tienen mensajes de prueba (`adsadsafsafdsafd`, etc.). | `assets/img/logo.svg`, historial Git |

### 2.3 Riesgos potenciales (no confirmados como fallo activo)
- **Colisión de `ID Pedido`:** `generateOrderId_()` usa 4 dígitos aleatorios (`1000..9999`) por día sin verificar unicidad en `"Pedidos"`.
- **IDs de producto duplicados en `"Hoja 1"`:** `rowsById[idStr]` sobrescribe silenciosamente la fila anterior con la última.
- **Despliegue pendiente en Google Apps Script y Worker externo:** Hasta desplegar la versión limpia de `Code.gs`, el Web App remoto mantiene los antiguos endpoints administrativos; además, el código del Cloudflare Worker sigue fuera de control de versiones.

---

## 3. Dependencias críticas y comportamientos que NO deben romperse

1. **Orden de carga de `<script>`** en `index.html` (ver `02_ARQUITECTURA_TECNICA.md`, sección 3).
2. **Contratos de funciones compartidas:** `ProductsModule.formatCurrency` (usado por `cart.js` y `checkout.js`) y `CartModule.showToast` (usado por `favorites.js`, `app.js` y `checkout.js`).
3. **Encabezados de Google Sheets:** `REQUIRED_PRODUCT_HEADERS` (`ID`, `Nombre`, `Precio`, `Stock`, `Estado`) y `ORDERS_HEADERS` en `Code.gs`.
4. **`Content-Type: text/plain;charset=utf-8`** en `InventoryApi.postAction()` para compatibilidad CORS con Apps Script.
5. **Regla de inventario:** Nunca descontar stock automáticamente desde el frontend ni desde `createOrder`; el propietario gestiona el inventario manualmente en Google Sheets.

---

## 4. Matriz de impacto para cambios frecuentes

| Tipo de cambio frecuente | Archivos afectados | Dependencias / Riesgos | Pruebas mínimas necesarias |
|---|---|---|---|
| **Cambiar tarifas o zonas de delivery** | `js/config.js` (`DELIVERY.LOCATIONS`) + subir `?v=` en `index.html` | `cart.js` depende de literales `"Otro departamento"`, `"Otra provincia"`, `"Otro distrito"` (`cart.js:66-68,724-726`). | Probar cascada de selects, campos custom, recarga (`localStorage`) y mensaje WhatsApp. |
| **Cambiar número de WhatsApp o URLs** | `js/config.js` + subir `?v=` en `index.html` | Caché del navegador si no se actualiza `?v=`. | Probar carga de catálogo y generación de mensaje WhatsApp. |
| **Modificar reglas de descuento o badges** | `js/products.js` y `google-apps-script/Code.gs` + redespliegue GAS | Mantener paridad entre precio mostrado en tienda y precio calculado al guardar pedido. | Probar producto con `Precio/oferta`, con `Porcentaje`, con `Descuento activo = NO` y verificar total en `"Pedidos"`. |
| **Agregar/editar imágenes de productos** | `assets/img/` + columna `Imagen` en Google Sheets | Rutas relativas sensibles a mayúsculas en servidores Linux/GitHub Pages. | Verificar carga de imagen, lightbox con zoom y fallback si falta archivo. |
| **Modificar API pública** | `google-apps-script/Code.gs`, `js/inventory-api.js`, `js/cart.js` | Requiere **nueva versión** en implementación de Apps Script. | Probar `doGet` (`products`, `stock`), fallback CSV y `createOrder` con datos simulados. |
| **Ajustes visuales / CSS** | `css/styles.css` + subir `?v=` en `index.html` | Preservar breakpoints responsive y componentes del drawer/lightbox. | Revisar vista desktop (>1024px), tablet (900px), móvil (360-600px), drawer del carrito y lightbox. |

---

## 5. Instrucciones verificables de ejecución local y despliegue (solo referencia)

### Ejecución local (verificado en `README.md`)
```powershell
python -m http.server 5501
```
- Raíz (redirige a `/inicio/`): `http://localhost:5501/`
- Inicio: `http://localhost:5501/inicio/`
- Catálogo: `http://localhost:5501/catalogo/`
- Favoritos: `http://localhost:5501/favoritos/`

### Actualización de backend Google Apps Script (cuando el propietario decida desplegar)
1. Copiar `google-apps-script/Code.gs` en el editor de Apps Script vinculado al Google Sheet.
2. Opcional (limpieza de credenciales obsoletas): eliminar manualmente `ADMIN_USERNAME` y `ADMIN_PASSWORD_HASH` desde *Configuración del proyecto → Propiedades de la secuencia de comandos*.
3. Implementar → Administrar implementaciones → editar y crear **nueva versión** del Web App (`/exec`).
4. Si cambió la URL `/exec`, actualizar la variable correspondiente en el Cloudflare Worker externo.

### Actualización de frontend (pendiente confirmar plataforma de hosting)
- Actualizar los parámetros `?v=` en `index.html` tras modificar CSS/JS, hacer commit y push a `origin/main` (cuando el propietario lo autorice).

---

## 6. Checklist de pruebas de regresión

- **Funcionales (tienda):** Carga inicial vía API; fallback a CSV (simulando fallo de `APPS_SCRIPT_URL`); filtros `Todos`/`Niños`/`Niñas`/`Unisex`; búsqueda con/sin tildes; botón `Actualizar catálogo`; lightbox (zoom `+`/`−`, rueda, drag, `Escape`); favoritos (agregar, quitar, recargar página, depuración si producto sale de catálogo).
- **Carrito y WhatsApp:** Agregar producto con stock, tope de stock máximo, rechazo de stock 0, botones `−`/`+`/`Eliminar`/`Vaciar`, calculadora de delivery (San Martín S/ 5.00 vs. ubicación custom), texto generado en WhatsApp (sin enviar pedidos reales en pruebas).
- **Backend local (`Code.gs`):** Verificar que `products`, `stock` y `createOrder` conservan sus contratos y que `adminLogin`, `adminLogout`, `adminListOrders`, `adminConfirmOrder` y `adminCancelOrder` devuelven `UNKNOWN_ACTION`.
- **Responsive:** Verificar en anchos `1280px`, `1024px`, `900px`, `600px`, `480px` y `360px` en `index.html`.
- **Seguridad:** Confirmar que no aparecen credenciales ni referencias al panel admin eliminado, y que fórmulas `=SUM(1,1)` en campos de cliente se prefijan con `'` en `"Pedidos"`.

---

## 7. Protocolo recomendado para futuras modificaciones

1. **Analizar:** Consultar estos 5 documentos y leer los archivos exactos antes de proponer cambios.
2. **Delimitar alcance:** Definir si el cambio toca solo frontend, solo GAS o ambos (y si implica actualizar `?v=`).
3. **Revisar dependencias:** Comprobar la Matriz de Impacto (sección 4) y los contratos globales (`02_ARQUITECTURA_TECNICA.md`).
4. **Aplicar cambio mínimo:** Evitar refactors no solicitados; preservar el patrón IIFE y el renderizado seguro sin `innerHTML` dinámico.
5. **Validar:** Ejecutar el checklist de regresión correspondiente en `localhost:5500`.
6. **Revisar diff:** Verificar `git status` y `git diff` asegurando que no se filtren credenciales ni datos personales.
7. **Reversión segura:** Mantener commits pequeños y descriptivos; en GAS, conservar el número de versión anterior de la implementación para poder revertir en un clic si falla en producción.

---

## 8. Roadmap priorizado de mejoras sugeridas (NO implementadas)

- **P0 (Crítico — integridad de pedidos y seguridad):**
  1. Resolver el registro *fire-and-forget* de `checkoutWhatsApp()` (o definir en una fase futura si se conserva `createOrder`).
  2. Definir y unificar el tratamiento del costo de delivery entre WhatsApp y la columna `Total Compra` en `"Pedidos"`.
  3. Desplegar la nueva versión limpia de `Code.gs` en Google Apps Script, limpiar `ScriptProperties` obsoletas y aplicar rate limiting en el Cloudflare Worker.
  4. Versionar el código del Cloudflare Worker y auditar su política CORS.
- **P1 (Alto — estabilidad y mantenibilidad):**
  5. Corregir la guarda del evento `error` en imágenes (`js/products.js:498`, ej. con `img.dataset.fallbackApplied = "1"`).
  6. Decidir si se activa `js/checkout.js` o se elimina el código muerto (JS + ~200 líneas de CSS).
  7. Cachear `getConfirmedSalesByProductId_` en `CacheService` (ej. 5-10 min) para evitar leer toda la hoja `"Pedidos"` en cada visita pública.
- **P2 (Medio — rendimiento y UX):**
  8. Optimizar las 32 imágenes de `assets/img/` (18.38 MB → WebP/JPEG comprimido <150 KB por imagen).
  9. Verificar unicidad en `generateOrderId_()` y detectar IDs duplicados en `"Hoja 1"`.
- **P3 (Bajo — higiene del proyecto):**
  10. Limpiar `assets/img/logo.svg` si no se usará y adoptar mensajes de commit descriptivos (Conventional Commits).

---

## 9. Información faltante y preguntas para el propietario

1. **Hosting de producción:** ¿Dónde está publicado actualmente el frontend (GitHub Pages, Cloudflare Pages, Netlify, otro) y cuál es la URL oficial?
2. **Cloudflare Worker:** ¿Podemos incluir el código del Worker y su configuración CORS en el repositorio? ¿Qué versión de `Code.gs` está desplegada hoy en Google Apps Script?
3. **Flujo de checkout:** ¿Deseas mantener el envío directo por WhatsApp (`CartModule.checkoutWhatsApp`) o reactivar el modal con formulario de datos del cliente (`js/checkout.js`)?
4. **Costo de delivery en pedidos:** ¿El costo de delivery (`S/ 5.00`) debe guardarse en una columna propia en `"Pedidos"` y sumarse a `Total Compra` en el panel admin?
5. **Productos con stock 0:** Cuando un pedido confirmado deja `Stock = 0`, ¿prefieres que el producto siga visible como `"Agotado"` o que cambie automáticamente `Estado` a `"Agotado"` para ocultarse?
6. **Imágenes faltantes:** `assets/img/` salta de `producto-30.jpg` a `producto-34.jpg`. ¿Las imágenes 31-33 están alojadas externamente o fueron retiradas intencionalmente?

---

## 10. Resumen de transferencia de contexto para ChatGPT

Este paquete de 5 documentos describe el estado verificado de **BABY-STORE-WEB (ABI STORE)** al `2026-12-11` (rama `main`, commit `9e3be42`):

- **`01_CONTEXTO_GENERAL.md`:** Propósito comercial (ropa infantil en Perú, `S/`), stack sin frameworks, alcance implementado vs. parcial y decisiones de negocio.
- **`02_ARQUITECTURA_TECNICA.md`:** Árbol de archivos, diagrama de arquitectura (Frontend → Cloudflare Worker → Google Apps Script → Google Sheets), orden de carga de scripts, módulos globales, contratos DOM y sistema visual/responsive.
- **`03_FUNCIONALIDADES_Y_FLUJOS.md`:** Flujos paso a paso de tienda pública (catálogo, filtros, descuentos, badges, lightbox, favoritos, carrito, delivery, WhatsApp) y panel `/admin/` (login, confirmación con stock, cancelación).
- **`04_DATOS_API_Y_SEGURIDAD.md`:** Esquema de hojas `"Hoja 1"` y `"Pedidos"`, contratos HTTP `GET`/`POST`, sesiones, consistencia/locks, configuración redactada y riesgos de seguridad.
- **`05_ESTADO_ACTUAL_Y_CONTINUIDAD.md`:** Estado de Git, bugs confirmados, deuda técnica, matriz de impacto, guía local/despliegue, pruebas de regresión, protocolo de cambios, roadmap P0–P3 y preguntas abiertas.

**Regla clave para futuras sesiones:** Antes de sugerir cambios, revisar siempre el acoplamiento entre `js/products.js` y `google-apps-script/Code.gs`, actualizar los `?v=` en `index.html` y nunca descontar stock automáticamente desde el cliente público (la gestión de catálogo e inventario se realiza manualmente en Google Sheets).
