/**
 * ABI / BABY STORE — API de Inventario, Pedidos y Administración (Google Apps Script)
 *
 * Columnas de productos ("Hoja 1"):
 * ID | Nombre | Categoria | Descripcion | Precio | Talla | Color | Imagen | Stock | Estado
 *
 * Estados de pedido válidos: PENDIENTE | CONFIRMADO | CANCELADO
 *
 * CONFIGURACIÓN INICIAL DE ADMINISTRADOR (ejecutar una vez en el editor de Apps Script):
 *   setupAdminCredentials("admin", "TuContraseñaSegura");
 */

const CONFIG = {
  PRODUCTS_SHEET_NAME: "Hoja 1",
  ORDERS_SHEET_NAME: "Pedidos",
  LOCK_TIMEOUT_MS: 15000,
  SESSION_TTL_SECONDS: 7200, // 2 horas
  REQUIRED_PRODUCT_HEADERS: ["ID", "Nombre", "Precio", "Stock", "Estado"],
  ORDERS_HEADERS: [
    "ID Pedido",
    "Fecha y Hora",
    "Clave Idempotencia",
    "Nombre Cliente",
    "WhatsApp",
    "Direccion",
    "Referencia Ubicacion",
    "Metodo Entrega",
    "Observaciones",
    "IDs Productos",
    "Productos",
    "Cantidades",
    "Precio Unitario",
    "Subtotal",
    "Total Compra",
    "Estado Pedido",
    "Detalle JSON",
    "Fecha Accion",
    "Admin Responsable",
  ],
};

/**
 * Ejecuta esta función UNA VEZ desde el editor de Google Apps Script
 * para guardar el usuario y el hash SHA-256 de la contraseña del administrador
 * en PropertiesService (fuera del código fuente público).
 *
 * @param {string} username
 * @param {string} plainPassword
 */
function setupAdminCredentials(username, plainPassword) {
  const cleanUser = sanitizeText_(username, 60);
  const cleanPass = String(plainPassword || "");
  if (!cleanUser || cleanPass.length < 6) {
    throw new Error("Ingresa un usuario válido y una contraseña de al menos 6 caracteres.");
  }
  const passHash = sha256Hex_(cleanPass);
  const props = PropertiesService.getScriptProperties();
  props.setProperty("ADMIN_USERNAME", cleanUser);
  props.setProperty("ADMIN_PASSWORD_HASH", passHash);
  Logger.log("Credenciales de administrador configuradas para: " + cleanUser);
}

/**
 * Responde peticiones GET (consulta pública de catálogo en tiempo real).
 * Las operaciones administrativas requieren POST con token de sesión válido.
 */
function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) || "products";

    if (action === "products" || action === "stock") {
      const ss = SpreadsheetApp.getActiveSpreadsheet();
      const sheet = getProductsSheet_(ss);
      const { products } = readProductsFromSheet_(sheet);
      const salesByProductId = getConfirmedSalesByProductId_(ss);
      const enrichedProducts = products.map((product) => {
        const soldCount = salesByProductId[product.ID] || 0;
        return Object.assign({}, product, {
          UnidadesVendidas: soldCount,
        });
      });

      return jsonResponse_({
        ok: true,
        action: action,
        products: enrichedProducts,
        timestamp: new Date().toISOString(),
      });
    }

    return jsonResponse_({
      ok: false,
      code: "UNKNOWN_ACTION",
      message: "Acción GET no soportada.",
    });
  } catch (error) {
    return jsonResponse_({
      ok: false,
      code: "SERVER_ERROR",
      message: error.message || "Error interno al consultar el inventario.",
    });
  }
}

/**
 * Responde peticiones POST:
 * - action="createOrder" (o sin action): registra pedido público en estado PENDIENTE (NO descuenta stock).
 * - action="adminLogin": autentica al administrador y emite token en CacheService.
 * - action="adminLogout": invalida el token de sesión.
 * - action="adminListOrders": lista pedidos (requiere token válido).
 * - action="adminConfirmOrder": valida stock, descuenta inventario con LockService y pasa a CONFIRMADO.
 * - action="adminCancelOrder": cambia pedido PENDIENTE a CANCELADO sin tocar inventario.
 */
function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse_({
        ok: false,
        code: "EMPTY_BODY",
        message: "No se recibieron datos en la solicitud.",
      });
    }

    let payload;
    try {
      payload = JSON.parse(e.postData.contents);
    } catch (parseError) {
      return jsonResponse_({
        ok: false,
        code: "INVALID_JSON",
        message: "El formato de los datos enviados no es válido.",
      });
    }

    const action = sanitizeText_(payload && payload.action, 40) || "createOrder";

    // Acciones públicas
    if (action === "createOrder") {
      return withLock_(() => jsonResponse_(createPendingOrder_(payload)));
    }

    // Autenticación de administrador
    if (action === "adminLogin") {
      return jsonResponse_(handleAdminLogin_(payload));
    }

    if (action === "adminLogout") {
      return jsonResponse_(handleAdminLogout_(payload));
    }

    // Acciones administrativas protegidas por token de sesión
    const session = verifyAdminToken_(payload && payload.token);
    if (!session) {
      return jsonResponse_({
        ok: false,
        code: "UNAUTHORIZED",
        message: "Sesión no autorizada o expirada. Inicia sesión como administrador.",
      });
    }

    if (action === "adminListOrders") {
      return jsonResponse_(listAllOrdersForAdmin_());
    }

    if (action === "adminConfirmOrder") {
      return withLock_(() => jsonResponse_(confirmOrderAsAdmin_(payload, session)));
    }

    if (action === "adminCancelOrder") {
      return withLock_(() => jsonResponse_(cancelOrderAsAdmin_(payload, session)));
    }

    return jsonResponse_({
      ok: false,
      code: "UNKNOWN_ACTION",
      message: "Acción no reconocida.",
    });
  } catch (error) {
    return jsonResponse_({
      ok: false,
      code: "SERVER_ERROR",
      message: error.message || "Ocurrió un error interno en el servidor.",
    });
  }
}

/**
 * Ejecuta una operación crítica protegida por LockService.
 */
function withLock_(fn) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(CONFIG.LOCK_TIMEOUT_MS);
  } catch (lockError) {
    return jsonResponse_({
      ok: false,
      code: "LOCK_TIMEOUT",
      message: "El sistema está procesando otra operación. Inténtalo nuevamente en unos segundos.",
    });
  }

  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

/* ============================================================================
 * 1. REGISTRO PÚBLICO DE PEDIDO EN ESTADO "PENDIENTE" (SIN DESCONTAR STOCK)
 * ============================================================================ */

function createPendingOrder_(payload) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const productsSheet = getProductsSheet_(ss);
  const ordersSheet = getOrCreateOrdersSheet_(ss);

  // 1. Idempotencia para evitar pedidos duplicados
  const idempotencyKey = sanitizeText_(payload.idempotencyKey, 100);
  if (!idempotencyKey) {
    return {
      ok: false,
      code: "MISSING_IDEMPOTENCY_KEY",
      message: "Falta el identificador de operación.",
    };
  }

  const existingOrder = findOrderByIdempotencyKey_(ordersSheet, idempotencyKey);
  if (existingOrder) {
    return {
      ok: true,
      duplicate: true,
      orderId: existingOrder.orderId,
      fechaHora: existingOrder.fechaHora,
      estado: existingOrder.estado,
      total: existingOrder.total,
      items: existingOrder.items,
      message: "Este pedido ya había sido registrado.",
    };
  }

  // 2. Validar datos del cliente
  const customer = validateCustomer_(payload.customer);
  if (!customer.valid) {
    return {
      ok: false,
      code: "INVALID_CUSTOMER",
      message: customer.message,
    };
  }

  // 3. Validar ítems (ID y cantidad entera positiva)
  const requestedItems = validateRequestedItems_(payload.items);
  if (!requestedItems.valid) {
    return {
      ok: false,
      code: "INVALID_ITEMS",
      message: requestedItems.message,
    };
  }

  // 4. Leer precios y disponibilidad desde Google Sheets (sin descontar stock)
  const { rowsById } = readProductsFromSheet_(productsSheet);
  const unavailableList = [];
  const invalidPriceList = [];
  const verifiedLines = [];
  let serverTotal = 0;

  for (let i = 0; i < requestedItems.items.length; i += 1) {
    const reqItem = requestedItems.items[i];
    const sheetProduct = rowsById[reqItem.id];

    if (!sheetProduct) {
      unavailableList.push({
        id: reqItem.id,
        reason: "Producto no encontrado en el catálogo.",
      });
      continue;
    }

    if (normalizeText_(sheetProduct.Estado) !== "disponible") {
      unavailableList.push({
        id: reqItem.id,
        nombre: sheetProduct.Nombre,
        available: 0,
        requested: reqItem.quantity,
        reason: "Producto no disponible.",
      });
      continue;
    }

    const rawStock = sheetProduct.Stock;
    const currentStock =
      rawStock === "" || rawStock === null || rawStock === undefined
        ? NaN
        : Number(rawStock);
    if (!Number.isInteger(currentStock) || currentStock < reqItem.quantity) {
      unavailableList.push({
        id: reqItem.id,
        nombre: sheetProduct.Nombre,
        available: Number.isFinite(currentStock) ? Math.max(0, currentStock) : 0,
        requested: reqItem.quantity,
        reason: "Stock insuficiente.",
      });
      continue;
    }

    const pricing = resolveSheetProductPricing_(sheetProduct);
    const unitPrice = pricing.finalPrice;
    if (unitPrice === null) {
      invalidPriceList.push({
        id: reqItem.id,
        nombre: String(sheetProduct.Nombre || "").trim(),
      });
      continue;
    }

    const lineSubtotal = roundMoney_(unitPrice * reqItem.quantity);
    serverTotal = roundMoney_(serverTotal + lineSubtotal);

    verifiedLines.push({
      id: String(sheetProduct.ID || "").trim(),
      nombre: String(sheetProduct.Nombre || "").trim(),
      talla: String(sheetProduct.Talla || "").trim(),
      quantity: reqItem.quantity,
      unitPrice: unitPrice,
      originalPrice: pricing.originalPrice,
      discountActive: pricing.discountActive,
      discountPercent: pricing.discountPercent,
      subtotal: lineSubtotal,
    });
  }

  if (invalidPriceList.length > 0) {
    return {
      ok: false,
      code: "INVALID_PRICE",
      message: "Uno o más productos tienen un precio inválido en el catálogo.",
      details: invalidPriceList,
    };
  }

  if (unavailableList.length > 0) {
    return {
      ok: false,
      code: "INSUFFICIENT_STOCK",
      message: "Stock insuficiente. Actualiza las cantidades de tu carrito.",
      details: unavailableList,
    };
  }

  // 5. Guardar pedido con estado inicial PENDIENTE (sin descontar inventario)
  const orderId = generateOrderId_();
  const nowFormatted = formatNow_();

  const orderDataByHeader = {
    "ID Pedido": orderId,
    "Fecha y Hora": nowFormatted,
    "Clave Idempotencia": idempotencyKey,
    "Nombre Cliente": preventFormulaInjection_(customer.data.nombre),
    "WhatsApp": preventFormulaInjection_(customer.data.whatsapp),
    "Direccion": preventFormulaInjection_(customer.data.direccion),
    "Referencia Ubicacion": preventFormulaInjection_(customer.data.referencia),
    "Metodo Entrega": preventFormulaInjection_(customer.data.metodoEntrega),
    "Observaciones": preventFormulaInjection_(customer.data.observaciones),
    "IDs Productos": verifiedLines.map((l) => l.id).join(" | "),
    "Productos": preventFormulaInjection_(
      verifiedLines.map((l) => `${l.nombre}${l.talla ? ` (${l.talla})` : ""}`).join(" | ")
    ),
    "Cantidades": verifiedLines.map((l) => l.quantity).join(" | "),
    "Precio Unitario": verifiedLines.map((l) => l.unitPrice.toFixed(2)).join(" | "),
    "Subtotal": verifiedLines.map((l) => l.subtotal.toFixed(2)).join(" | "),
    "Total Compra": serverTotal.toFixed(2),
    "Estado Pedido": "PENDIENTE",
    "Detalle JSON": JSON.stringify(verifiedLines),
    "Fecha Accion": "",
    "Admin Responsable": "",
  };

  const ordersLastCol = ordersSheet.getLastColumn();
  const orderHeaders = ordersSheet
    .getRange(1, 1, 1, ordersLastCol)
    .getValues()[0]
    .map((h) => String(h).trim());

  const orderRow = orderHeaders.map((header) =>
    Object.prototype.hasOwnProperty.call(orderDataByHeader, header)
      ? orderDataByHeader[header]
      : ""
  );

  ordersSheet.appendRow(orderRow);
  SpreadsheetApp.flush();

  const persistedOrder = findOrderByIdempotencyKey_(ordersSheet, idempotencyKey);
  if (!persistedOrder) {
    throw new Error("No se pudo verificar el registro del pedido en Google Sheets.");
  }

  return {
    ok: true,
    duplicate: false,
    orderId: persistedOrder.orderId,
    fechaHora: persistedOrder.fechaHora || nowFormatted,
    estado: "PENDIENTE",
    total: persistedOrder.total,
    items: persistedOrder.items,
    message: "¡Pedido registrado! Redirigiendo a WhatsApp...",
  };
}

/* ============================================================================
 * 2. AUTENTICACIÓN Y AUTORIZACIÓN DE ADMINISTRADOR
 * ============================================================================ */

function handleAdminLogin_(payload) {
  const props = PropertiesService.getScriptProperties();
  const storedUser = props.getProperty("ADMIN_USERNAME");
  const storedHash = props.getProperty("ADMIN_PASSWORD_HASH");

  if (!storedUser || !storedHash) {
    return {
      ok: false,
      code: "ADMIN_NOT_CONFIGURED",
      message:
        "El administrador aún no está configurado. Ejecuta setupAdminCredentials() en Apps Script.",
    };
  }

  const username = sanitizeText_(payload && payload.username, 60);
  const password = String((payload && payload.password) || "");
  if (!username || !password) {
    return {
      ok: false,
      code: "INVALID_CREDENTIALS",
      message: "Ingresa usuario y contraseña.",
    };
  }

  const inputHash = sha256Hex_(password);
  if (username !== storedUser || inputHash !== storedHash) {
    return {
      ok: false,
      code: "INVALID_CREDENTIALS",
      message: "Usuario o contraseña incorrectos.",
    };
  }

  const token = Utilities.getUuid();
  const expiresAt = Date.now() + CONFIG.SESSION_TTL_SECONDS * 1000;
  const sessionData = { username: storedUser, expiresAt: expiresAt };

  CacheService.getScriptCache().put(
    `admin_session_${token}`,
    JSON.stringify(sessionData),
    CONFIG.SESSION_TTL_SECONDS
  );

  return {
    ok: true,
    token: token,
    username: storedUser,
    expiresAt: expiresAt,
  };
}

function handleAdminLogout_(payload) {
  const token = sanitizeText_(payload && payload.token, 120);
  if (token) {
    CacheService.getScriptCache().remove(`admin_session_${token}`);
  }
  return { ok: true };
}

function verifyAdminToken_(rawToken) {
  const token = sanitizeText_(rawToken, 120);
  if (!token) return null;

  const cached = CacheService.getScriptCache().get(`admin_session_${token}`);
  if (!cached) return null;

  try {
    const session = JSON.parse(cached);
    if (!session || !session.username || Date.now() > Number(session.expiresAt || 0)) {
      return null;
    }
    return session;
  } catch {
    return null;
  }
}

/* ============================================================================
 * 3. GESTIÓN DE PEDIDOS (EXCLUSIVO PARA ADMINISTRADOR AUTENTICADO)
 * ============================================================================ */

function listAllOrdersForAdmin_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const ordersSheet = getOrCreateOrdersSheet_(ss);
  const lastRow = ordersSheet.getLastRow();

  if (lastRow <= 1) {
    return { ok: true, orders: [] };
  }

  const lastCol = ordersSheet.getLastColumn();
  const headers = ordersSheet
    .getRange(1, 1, 1, lastCol)
    .getValues()[0]
    .map((h) => String(h).trim());

  const colIndex = {};
  headers.forEach((h, idx) => {
    colIndex[h] = idx;
  });

  const values = ordersSheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
  const orders = [];

  for (let i = 0; i < values.length; i += 1) {
    const row = values[i];
    const orderId = String(row[colIndex["ID Pedido"]] || "").trim();
    if (!orderId) continue;

    const rawStatus =
      colIndex["Estado Pedido"] !== undefined
        ? String(row[colIndex["Estado Pedido"]] || "").trim()
        : "PENDIENTE";

    const items = extractOrderItemsFromRow_(row, colIndex);
    const parsedTotal =
      colIndex["Total Compra"] !== undefined
        ? parseStrictPrice_(row[colIndex["Total Compra"]])
        : 0;

    orders.push({
      orderId: orderId,
      fechaHora:
        colIndex["Fecha y Hora"] !== undefined
          ? String(row[colIndex["Fecha y Hora"]] || "").trim()
          : "",
      estado: normalizeAdminStatus_(rawStatus),
      cliente: {
        nombre:
          colIndex["Nombre Cliente"] !== undefined
            ? String(row[colIndex["Nombre Cliente"]] || "").trim()
            : "",
        whatsapp:
          colIndex["WhatsApp"] !== undefined
            ? String(row[colIndex["WhatsApp"]] || "").trim()
            : "",
        direccion:
          colIndex["Direccion"] !== undefined
            ? String(row[colIndex["Direccion"]] || "").trim()
            : "",
        referencia:
          colIndex["Referencia Ubicacion"] !== undefined
            ? String(row[colIndex["Referencia Ubicacion"]] || "").trim()
            : "",
        metodoEntrega:
          colIndex["Metodo Entrega"] !== undefined
            ? String(row[colIndex["Metodo Entrega"]] || "").trim()
            : "",
        observaciones:
          colIndex["Observaciones"] !== undefined
            ? String(row[colIndex["Observaciones"]] || "").trim()
            : "",
      },
      items: items,
      total: parsedTotal !== null ? parsedTotal : 0,
      fechaAccion:
        colIndex["Fecha Accion"] !== undefined
          ? String(row[colIndex["Fecha Accion"]] || "").trim()
          : "",
      adminResponsable:
        colIndex["Admin Responsable"] !== undefined
          ? String(row[colIndex["Admin Responsable"]] || "").trim()
          : "",
    });
  }

  // Mostrar primero los más recientes
  orders.reverse();
  return { ok: true, orders: orders };
}

/**
 * Confirma un pedido PENDIENTE:
 * 1. Verifica que siga en estado PENDIENTE (impide confirmar dos veces o un cancelado).
 * 2. Verifica stock disponible en "Hoja 1" para TODOS los productos.
 * 3. Si falta stock de alguno, devuelve detalle exacto (faltante) sin descontar nada y mantiene PENDIENTE.
 * 4. Si hay stock suficiente, descuenta unidades y cambia estado a CONFIRMADO con fecha y admin.
 */
function confirmOrderAsAdmin_(payload, session) {
  const orderId = sanitizeText_(payload && payload.orderId, 40).toUpperCase();
  if (!orderId) {
    return { ok: false, code: "MISSING_ORDER_ID", message: "Falta el código del pedido." };
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const ordersSheet = getOrCreateOrdersSheet_(ss);
  const productsSheet = getProductsSheet_(ss);

  const orderRowInfo = findOrderRowById_(ordersSheet, orderId);
  if (!orderRowInfo) {
    return { ok: false, code: "ORDER_NOT_FOUND", message: "Pedido no encontrado." };
  }

  const currentStatus = normalizeAdminStatus_(orderRowInfo.estado);
  if (currentStatus !== "PENDIENTE") {
    return {
      ok: false,
      code: "INVALID_ORDER_STATE",
      message: `Este pedido ya se encuentra en estado ${currentStatus} y no puede confirmarse nuevamente.`,
    };
  }

  const orderItems = orderRowInfo.items;
  if (!Array.isArray(orderItems) || orderItems.length === 0) {
    return {
      ok: false,
      code: "EMPTY_ORDER_ITEMS",
      message: "El pedido no contiene productos válidos para descontar.",
    };
  }

  // Leer inventario actual desde Google Sheets
  const { headers, rowsById } = readProductsFromSheet_(productsSheet);
  const stockColIndex = headers.indexOf("Stock") + 1;
  if (stockColIndex <= 0) {
    throw new Error("No se encontró la columna Stock en la hoja de productos.");
  }

  const shortages = [];
  const updates = [];

  for (let i = 0; i < orderItems.length; i += 1) {
    const item = orderItems[i];
    const itemId = String(item.id || "").trim();
    const qty = Number(item.quantity);

    if (!itemId || !Number.isInteger(qty) || qty <= 0) {
      shortages.push({
        id: itemId || "-",
        nombre: item.nombre || "Producto",
        requested: qty || 0,
        available: 0,
        missing: qty || 0,
        reason: "ID o cantidad inválida en el pedido.",
      });
      continue;
    }

    const sheetProduct = rowsById[itemId];
    if (!sheetProduct) {
      shortages.push({
        id: itemId,
        nombre: item.nombre || "Producto",
        requested: qty,
        available: 0,
        missing: qty,
        reason: "Producto no encontrado en el inventario.",
      });
      continue;
    }

    const rawStock = sheetProduct.Stock;
    const currentStock =
      rawStock === "" || rawStock === null || rawStock === undefined
        ? NaN
        : Number(rawStock);

    if (!Number.isInteger(currentStock) || currentStock < 0) {
      shortages.push({
        id: itemId,
        nombre: sheetProduct.Nombre,
        requested: qty,
        available: 0,
        missing: qty,
        reason: "Stock inválido en la hoja de cálculo.",
      });
      continue;
    }

    if (currentStock < qty) {
      shortages.push({
        id: itemId,
        nombre: sheetProduct.Nombre,
        requested: qty,
        available: currentStock,
        missing: qty - currentStock,
        reason: `Faltan ${qty - currentStock} unidad(es).`,
      });
      continue;
    }

    updates.push({
      id: itemId,
      rowNumber: sheetProduct._rowNumber,
      previousStock: currentStock,
      newStock: currentStock - qty,
    });
  }

  if (shortages.length > 0) {
    return {
      ok: false,
      code: "INSUFFICIENT_STOCK",
      message:
        "Stock insuficiente para confirmar el pedido. El inventario no se modificó y el pedido sigue PENDIENTE.",
      shortages: shortages,
    };
  }

  // Transacción con compensación si falla la actualización del pedido
  const appliedStock = [];
  let orderUpdated = false;
  const actionDate = formatNow_();

  try {
    for (let i = 0; i < updates.length; i += 1) {
      const upd = updates[i];
      productsSheet.getRange(upd.rowNumber, stockColIndex).setValue(upd.newStock);
      appliedStock.push(upd);
    }

    ordersSheet
      .getRange(orderRowInfo.rowNumber, orderRowInfo.statusColIndex)
      .setValue("CONFIRMADO");
    if (orderRowInfo.actionDateColIndex > 0) {
      ordersSheet
        .getRange(orderRowInfo.rowNumber, orderRowInfo.actionDateColIndex)
        .setValue(actionDate);
    }
    if (orderRowInfo.adminColIndex > 0) {
      ordersSheet
        .getRange(orderRowInfo.rowNumber, orderRowInfo.adminColIndex)
        .setValue(session.username);
    }
    orderUpdated = true;
    SpreadsheetApp.flush();

    return {
      ok: true,
      orderId: orderId,
      estado: "CONFIRMADO",
      fechaAccion: actionDate,
      adminResponsable: session.username,
      message: `Pedido ${orderId} confirmado y stock descontado correctamente.`,
    };
  } catch (err) {
    if (!orderUpdated) {
      for (let i = 0; i < appliedStock.length; i += 1) {
        try {
          productsSheet
            .getRange(appliedStock[i].rowNumber, stockColIndex)
            .setValue(appliedStock[i].previousStock);
        } catch (rollbackErr) {
          console.error("Error en rollback de stock:", rollbackErr);
        }
      }
      SpreadsheetApp.flush();
    }
    throw new Error("No se pudo confirmar el pedido. Inténtalo nuevamente.");
  }
}

/**
 * Cancela un pedido PENDIENTE sin descontar inventario.
 */
function cancelOrderAsAdmin_(payload, session) {
  const orderId = sanitizeText_(payload && payload.orderId, 40).toUpperCase();
  if (!orderId) {
    return { ok: false, code: "MISSING_ORDER_ID", message: "Falta el código del pedido." };
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const ordersSheet = getOrCreateOrdersSheet_(ss);
  const orderRowInfo = findOrderRowById_(ordersSheet, orderId);

  if (!orderRowInfo) {
    return { ok: false, code: "ORDER_NOT_FOUND", message: "Pedido no encontrado." };
  }

  const currentStatus = normalizeAdminStatus_(orderRowInfo.estado);
  if (currentStatus !== "PENDIENTE") {
    return {
      ok: false,
      code: "INVALID_ORDER_STATE",
      message: `Este pedido ya se encuentra en estado ${currentStatus} y no puede cancelarse.`,
    };
  }

  const actionDate = formatNow_();
  ordersSheet
    .getRange(orderRowInfo.rowNumber, orderRowInfo.statusColIndex)
    .setValue("CANCELADO");
  if (orderRowInfo.actionDateColIndex > 0) {
    ordersSheet
      .getRange(orderRowInfo.rowNumber, orderRowInfo.actionDateColIndex)
      .setValue(actionDate);
  }
  if (orderRowInfo.adminColIndex > 0) {
    ordersSheet
      .getRange(orderRowInfo.rowNumber, orderRowInfo.adminColIndex)
      .setValue(session.username);
  }
  SpreadsheetApp.flush();

  return {
    ok: true,
    orderId: orderId,
    estado: "CANCELADO",
    fechaAccion: actionDate,
    adminResponsable: session.username,
    message: `Pedido ${orderId} cancelado correctamente (sin descuento de stock).`,
  };
}

/* ============================================================================
 * 4. FUNCIONES AUXILIARES DE HOJAS Y VALIDACIÓN
 * ============================================================================ */

function hasRequiredProductHeaders_(sheet) {
  if (!sheet) return false;
  const lastCol = sheet.getLastColumn();
  if (lastCol === 0) return false;
  const headers = sheet
    .getRange(1, 1, 1, lastCol)
    .getValues()[0]
    .map((h) => String(h).trim());
  return CONFIG.REQUIRED_PRODUCT_HEADERS.every((req) => headers.indexOf(req) !== -1);
}

function getProductsSheet_(ss) {
  const byName = ss.getSheetByName(CONFIG.PRODUCTS_SHEET_NAME);
  if (byName && hasRequiredProductHeaders_(byName)) {
    return byName;
  }

  const sheets = ss.getSheets();
  for (let i = 0; i < sheets.length; i += 1) {
    const sheet = sheets[i];
    if (sheet.getName() === CONFIG.ORDERS_SHEET_NAME) continue;
    if (hasRequiredProductHeaders_(sheet)) return sheet;
  }

  throw new Error("No se encontró la hoja de productos con las columnas requeridas.");
}

function getOrCreateOrdersSheet_(ss) {
  let sheet = ss.getSheetByName(CONFIG.ORDERS_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(CONFIG.ORDERS_SHEET_NAME);
  }

  if (sheet.getLastRow() === 0) {
    sheet.appendRow(CONFIG.ORDERS_HEADERS);
    sheet.getRange(1, 1, 1, CONFIG.ORDERS_HEADERS.length).setFontWeight("bold");
    sheet.setFrozenRows(1);
    return sheet;
  }

  const lastCol = sheet.getLastColumn();
  const currentHeaders =
    lastCol > 0
      ? sheet
          .getRange(1, 1, 1, lastCol)
          .getValues()[0]
          .map((h) => String(h).trim())
      : [];

  const missingHeaders = CONFIG.ORDERS_HEADERS.filter(
    (expected) => currentHeaders.indexOf(expected) === -1
  );

  if (missingHeaders.length > 0) {
    let nextCol = lastCol + 1;
    for (let i = 0; i < missingHeaders.length; i += 1) {
      const cell = sheet.getRange(1, nextCol);
      cell.setValue(missingHeaders[i]);
      cell.setFontWeight("bold");
      nextCol += 1;
    }
  }

  return sheet;
}

function normalizeSheetHeaderKey_(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function getOptionalSheetField_(obj, candidateNames) {
  if (!obj || typeof obj !== "object") return "";
  for (let i = 0; i < candidateNames.length; i += 1) {
    const exact = candidateNames[i];
    if (obj[exact] !== undefined && obj[exact] !== null && String(obj[exact]).trim() !== "") {
      return obj[exact];
    }
  }
  const normalizedMap = {};
  Object.keys(obj).forEach((key) => {
    normalizedMap[normalizeSheetHeaderKey_(key)] = obj[key];
  });
  for (let i = 0; i < candidateNames.length; i += 1) {
    const norm = normalizeSheetHeaderKey_(candidateNames[i]);
    if (
      normalizedMap[norm] !== undefined &&
      normalizedMap[norm] !== null &&
      String(normalizedMap[norm]).trim() !== ""
    ) {
      return normalizedMap[norm];
    }
  }
  return "";
}

function isDiscountActiveValue_(value) {
  const normalized = String(value !== undefined && value !== null ? value : "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
  return normalized === "si" || normalized === "true" || normalized === "1" || normalized === "activo";
}

function parseDiscountPercentage_(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0) return null;
    if (value > 0 && value < 1) {
      return Math.round(value * 10000) / 100;
    }
    return Math.min(100, Math.round(value * 100) / 100);
  }
  const raw = String(value).trim();
  if (!raw) return null;
  const hasPercentSign = raw.indexOf("%") !== -1;
  const cleaned = raw.replace(/%/g, "").replace(/\s+/g, "").replace(",", ".");
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  if (!hasPercentSign && parsed > 0 && parsed < 1) {
    return Math.round(parsed * 10000) / 100;
  }
  return Math.min(100, Math.round(parsed * 100) / 100);
}

function resolveSheetProductPricing_(obj, displayObj) {
  const effDisplayObj = displayObj || (obj && obj._display) || null;
  const originalPrice = parseStrictPrice_(obj.Precio);
  const rawOfferPrice = getOptionalSheetField_(obj, ["Precio/oferta", "Precio oferta", "PrecioOferta"]);
  const offerPrice = parseStrictPrice_(rawOfferPrice);
  const rawDiscountActive = getOptionalSheetField_(obj, ["Descuento activo", "DescuentoActivo"]);
  const discountActive = isDiscountActiveValue_(rawDiscountActive);
  const rawPercentDisplay = effDisplayObj ? getOptionalSheetField_(effDisplayObj, ["Porcentaje"]) : "";
  const rawPercentValue = getOptionalSheetField_(obj, ["Porcentaje"]);
  let discountPercent = parseDiscountPercentage_(
    rawPercentDisplay !== "" ? rawPercentDisplay : rawPercentValue
  );

  let finalPrice = originalPrice;
  if (discountActive && originalPrice !== null) {
    if (offerPrice !== null && offerPrice >= 0) {
      finalPrice = roundMoney_(offerPrice);
    } else if (discountPercent !== null && discountPercent > 0 && discountPercent <= 100) {
      finalPrice = roundMoney_(originalPrice * (1 - discountPercent / 100));
    }

    if (
      (discountPercent === null || discountPercent <= 0) &&
      finalPrice !== null &&
      originalPrice > 0 &&
      finalPrice < originalPrice
    ) {
      discountPercent = Math.round(((originalPrice - finalPrice) / originalPrice) * 100);
    }
  }

  return {
    originalPrice: originalPrice,
    offerPrice: offerPrice,
    discountActive: discountActive,
    rawDiscountActive: String(rawDiscountActive || "").trim(),
    discountPercent: discountPercent,
    finalPrice: finalPrice,
  };
}

function readProductsFromSheet_(sheet) {
  const dataRange = sheet.getDataRange();
  const data = dataRange.getValues();
  if (!data || data.length === 0) {
    return { headers: [], products: [], rowsById: {} };
  }
  const displayData = dataRange.getDisplayValues();

  const headers = data[0].map((h) => String(h).trim());
  const missingHeaders = CONFIG.REQUIRED_PRODUCT_HEADERS.filter(
    (req) => headers.indexOf(req) === -1
  );
  if (missingHeaders.length > 0) {
    throw new Error(
      "Faltan encabezados requeridos en la hoja de productos: " + missingHeaders.join(", ")
    );
  }

  const products = [];
  const rowsById = {};

  for (let r = 1; r < data.length; r += 1) {
    const row = data[r];
    const displayRow = displayData[r] || [];
    if (row.every((cell) => String(cell).trim() === "")) continue;

    const obj = { _rowNumber: r + 1 };
    const displayObj = {};
    headers.forEach((header, idx) => {
      if (header) {
        obj[header] = row[idx];
        displayObj[header] = displayRow[idx];
      }
    });
    obj._display = displayObj;

    const idStr = String(obj.ID !== undefined ? obj.ID : "").trim();
    if (idStr) {
      rowsById[idStr] = obj;
    }

    const rawStock = String(obj.Stock !== undefined ? obj.Stock : "").trim();
    const parsedStock = rawStock === "" ? null : Number(rawStock);
    const pricing = resolveSheetProductPricing_(obj, displayObj);
    const rawRegistrationDate = getOptionalSheetField_(obj, [
      "Fecha registro",
      "Fecha de registro",
      "FechaRegistro",
      "Fecha",
    ]);
    const formattedRegistrationDate = formatOptionalSheetDate_(
      rawRegistrationDate,
      getOptionalSheetField_(displayObj, [
        "Fecha registro",
        "Fecha de registro",
        "FechaRegistro",
        "Fecha",
      ])
    );

    products.push({
      ID: idStr,
      Nombre: String(obj.Nombre !== undefined ? obj.Nombre : "").trim(),
      Categoria: String(obj.Categoria !== undefined ? obj.Categoria : "").trim(),
      Descripcion: String(obj.Descripcion !== undefined ? obj.Descripcion : "").trim(),
      Precio: pricing.originalPrice,
      Talla: String(obj.Talla !== undefined ? obj.Talla : "").trim(),
      Color: String(obj.Color !== undefined ? obj.Color : "").trim(),
      Imagen: String(obj.Imagen !== undefined ? obj.Imagen : "").trim(),
      Stock: Number.isFinite(parsedStock) ? parsedStock : null,
      Estado: String(obj.Estado !== undefined ? obj.Estado : "").trim(),
      Producto: String(getOptionalSheetField_(obj, ["Producto"]) || "").trim(),
      "Precio/oferta": pricing.offerPrice,
      "Descuento activo": pricing.discountActive ? "SI" : pricing.rawDiscountActive,
      Porcentaje: pricing.discountPercent !== null ? pricing.discountPercent : "",
      PrecioFinal: pricing.finalPrice,
      "Fecha registro": formattedRegistrationDate,
    });
  }

  return { headers, products, rowsById };
}

function formatOptionalSheetDate_(rawValue, displayValue) {
  if (rawValue instanceof Date && !isNaN(rawValue.getTime())) {
    return Utilities.formatDate(
      rawValue,
      Session.getScriptTimeZone() || "America/Lima",
      "yyyy-MM-dd"
    );
  }
  const str = String(
    displayValue !== undefined && displayValue !== null && String(displayValue).trim() !== ""
      ? displayValue
      : rawValue !== undefined && rawValue !== null
        ? rawValue
        : ""
  ).trim();
  return str;
}

function getConfirmedSalesByProductId_(ss) {
  const salesMap = {};
  const ordersSheet = ss.getSheetByName(CONFIG.ORDERS_SHEET_NAME);
  if (!ordersSheet) return salesMap;

  const lastRow = ordersSheet.getLastRow();
  const lastCol = ordersSheet.getLastColumn();
  if (lastRow <= 1 || lastCol === 0) return salesMap;

  const headers = ordersSheet
    .getRange(1, 1, 1, lastCol)
    .getValues()[0]
    .map((h) => String(h).trim());

  const colIndex = {};
  headers.forEach((h, idx) => {
    colIndex[h] = idx;
  });

  if (colIndex["Estado Pedido"] === undefined) return salesMap;

  const values = ordersSheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
  for (let i = 0; i < values.length; i += 1) {
    const row = values[i];
    const status = normalizeAdminStatus_(String(row[colIndex["Estado Pedido"]] || ""));
    if (status !== "CONFIRMADO") continue;

    const items = extractOrderItemsFromRow_(row, colIndex);
    for (let j = 0; j < items.length; j += 1) {
      const item = items[j];
      const itemId = String(item && item.id ? item.id : "").trim();
      const qty = Number(item && item.quantity);
      if (itemId && Number.isFinite(qty) && qty > 0) {
        salesMap[itemId] = (salesMap[itemId] || 0) + qty;
      }
    }
  }

  return salesMap;
}

function extractOrderItemsFromRow_(row, colIndex) {
  if (colIndex["Detalle JSON"] !== undefined) {
    const rawJson = String(row[colIndex["Detalle JSON"]] || "").trim();
    if (rawJson) {
      try {
        const parsedItems = JSON.parse(rawJson);
        if (Array.isArray(parsedItems)) {
          return parsedItems.map((entry) => ({
            id: String(entry && entry.id !== undefined ? entry.id : "").trim(),
            nombre: String(entry && entry.nombre !== undefined ? entry.nombre : "").trim(),
            talla: String(entry && entry.talla !== undefined ? entry.talla : "").trim(),
            quantity: Number(entry && entry.quantity) || 1,
            unitPrice: parseStrictPrice_(entry && entry.unitPrice) || 0,
            subtotal: parseStrictPrice_(entry && entry.subtotal) || 0,
          }));
        }
      } catch (jsonError) {
        console.warn("No se pudo parsear Detalle JSON:", jsonError);
      }
    }
  }

  const idsRaw =
    colIndex["IDs Productos"] !== undefined
      ? splitPipeField_(row[colIndex["IDs Productos"]])
      : [];
  const productsRaw = splitPipeField_(row[colIndex["Productos"]]);
  const quantitiesRaw = splitPipeField_(row[colIndex["Cantidades"]]);
  const unitPricesRaw = splitPipeField_(row[colIndex["Precio Unitario"]]);
  const subtotalsRaw = splitPipeField_(row[colIndex["Subtotal"]]);

  return productsRaw.map((label, idx) => {
    const match = label.match(/^(.*)\s+\(([^)]+)\)$/);
    const parsedUnitPrice = parseStrictPrice_(unitPricesRaw[idx]);
    const parsedSubtotal = parseStrictPrice_(subtotalsRaw[idx]);
    return {
      id: idsRaw[idx] || "",
      nombre: match ? match[1].trim() : label,
      talla: match ? match[2].trim() : "",
      quantity: Number(quantitiesRaw[idx]) || 1,
      unitPrice: parsedUnitPrice !== null ? parsedUnitPrice : 0,
      subtotal: parsedSubtotal !== null ? parsedSubtotal : 0,
    };
  });
}

function findOrderByIdempotencyKey_(ordersSheet, key) {
  const lastRow = ordersSheet.getLastRow();
  if (lastRow <= 1) return null;

  const lastCol = ordersSheet.getLastColumn();
  const headers = ordersSheet.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
  const colIndex = {};
  headers.forEach((h, idx) => {
    colIndex[h.trim()] = idx;
  });

  const keyIdx = colIndex["Clave Idempotencia"];
  const idIdx = colIndex["ID Pedido"];
  if (keyIdx === undefined || idIdx === undefined) return null;

  const values = ordersSheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
  for (let i = 0; i < values.length; i += 1) {
    const row = values[i];
    if (String(row[keyIdx]).trim() === key) {
      const items = extractOrderItemsFromRow_(row, colIndex);
      const parsedTotal =
        colIndex["Total Compra"] !== undefined
          ? parseStrictPrice_(row[colIndex["Total Compra"]])
          : 0;
      const rawStatus =
        colIndex["Estado Pedido"] !== undefined
          ? String(row[colIndex["Estado Pedido"]] || "").trim()
          : "PENDIENTE";

      return {
        orderId: String(row[idIdx]).trim(),
        fechaHora:
          colIndex["Fecha y Hora"] !== undefined
            ? String(row[colIndex["Fecha y Hora"]]).trim()
            : "",
        estado: normalizeAdminStatus_(rawStatus),
        total: parsedTotal !== null ? parsedTotal : 0,
        items: items,
      };
    }
  }
  return null;
}

function findOrderRowById_(ordersSheet, orderId) {
  const lastRow = ordersSheet.getLastRow();
  if (lastRow <= 1) return null;

  const lastCol = ordersSheet.getLastColumn();
  const headers = ordersSheet.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
  const colIndex = {};
  headers.forEach((h, idx) => {
    colIndex[h.trim()] = idx;
  });

  const idIdx = colIndex["ID Pedido"];
  const statusIdx = colIndex["Estado Pedido"];
  if (idIdx === undefined || statusIdx === undefined) return null;

  const values = ordersSheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
  for (let i = 0; i < values.length; i += 1) {
    const row = values[i];
    if (String(row[idIdx]).trim().toUpperCase() === orderId) {
      return {
        rowNumber: i + 2,
        statusColIndex: statusIdx + 1,
        actionDateColIndex:
          colIndex["Fecha Accion"] !== undefined ? colIndex["Fecha Accion"] + 1 : 0,
        adminColIndex:
          colIndex["Admin Responsable"] !== undefined
            ? colIndex["Admin Responsable"] + 1
            : 0,
        estado: String(row[statusIdx] || "").trim(),
        items: extractOrderItemsFromRow_(row, colIndex),
      };
    }
  }
  return null;
}

function normalizeAdminStatus_(raw) {
  const norm = normalizeText_(raw);
  if (norm === "confirmado") return "CONFIRMADO";
  if (norm === "cancelado") return "CANCELADO";
  return "PENDIENTE";
}

function splitPipeField_(value) {
  const str = String(value || "").trim();
  if (!str) return [];
  return str.split(" | ").map((part) => part.trim());
}

function validateCustomer_(customer) {
  const safe = customer && typeof customer === "object" ? customer : {};

  const nombre = sanitizeText_(safe.nombre, 120) || "Pedido vía WhatsApp";
  const whatsapp = sanitizeText_(safe.whatsapp, 30) || "-";
  const direccion = sanitizeText_(safe.direccion, 200) || "Por coordinar en WhatsApp";
  const referencia = sanitizeText_(safe.referencia, 200) || "-";
  const metodoEntrega = sanitizeText_(safe.metodoEntrega, 60) || "WhatsApp";
  const observaciones = sanitizeText_(safe.observaciones || "", 300);

  return {
    valid: true,
    data: { nombre, whatsapp, direccion, referencia, metodoEntrega, observaciones },
  };
}

function validateRequestedItems_(items) {
  if (!Array.isArray(items) || items.length === 0) {
    return { valid: false, message: "El carrito está vacío." };
  }

  const grouped = {};
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const id = sanitizeText_(item && item.id, 60);
    const qty = Number(item && item.quantity);

    if (!id || !Number.isInteger(qty) || qty <= 0) {
      return {
        valid: false,
        message: "Las cantidades del pedido deben ser números enteros positivos.",
      };
    }

    grouped[id] = (grouped[id] || 0) + qty;
  }

  const normalized = Object.keys(grouped).map((id) => ({
    id: id,
    quantity: grouped[id],
  }));

  return { valid: true, items: normalized };
}

function generateOrderId_() {
  const datePart = Utilities.formatDate(new Date(), "America/Lima", "yyyyMMdd");
  const randomPart = Math.floor(1000 + Math.random() * 9000);
  return `BS-${datePart}-${randomPart}`;
}

function formatNow_() {
  return Utilities.formatDate(
    new Date(),
    Session.getScriptTimeZone() || "America/Lima",
    "yyyy-MM-dd HH:mm:ss"
  );
}

function sha256Hex_(input) {
  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(input),
    Utilities.Charset.UTF_8
  );
  return digest
    .map((byte) => {
      const v = byte < 0 ? byte + 256 : byte;
      return ("0" + v.toString(16)).slice(-2);
    })
    .join("");
}

function sanitizeText_(value, maxLength) {
  return String(value || "")
    .replace(/[\r\n\t]+/g, " ")
    .trim()
    .slice(0, maxLength || 200);
}

function preventFormulaInjection_(value) {
  const str = String(value || "");
  if (/^[=+\-@]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

function normalizeText_(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

function parseStrictPrice_(value) {
  if (typeof value === "number") {
    return Number.isFinite(value) && value >= 0 ? value : null;
  }

  const raw = String(value !== undefined && value !== null ? value : "").trim();
  if (!raw) return null;

  const cleaned = raw.replace(/[^\d.,-]/g, "").trim();
  if (!cleaned) return null;

  const lastComma = cleaned.lastIndexOf(",");
  const lastDot = cleaned.lastIndexOf(".");
  let normalized = cleaned;

  if (lastComma !== -1 && lastDot !== -1) {
    normalized =
      lastComma > lastDot
        ? cleaned.replace(/\./g, "").replace(",", ".")
        : cleaned.replace(/,/g, "");
  } else if (lastComma !== -1) {
    const parts = cleaned.split(",");
    normalized =
      parts.length === 2 && parts[1].length !== 3
        ? `${parts[0]}.${parts[1]}`
        : cleaned.replace(/,/g, "");
  } else if (lastDot !== -1) {
    const parts = cleaned.split(".");
    if (parts.length > 2) {
      normalized = cleaned.replace(/\./g, "");
    }
  }

  if (!/^-?\d+(\.\d+)?$/.test(normalized)) {
    return null;
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return null;
  }

  return parsed;
}

function roundMoney_(amount) {
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

function jsonResponse_(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(
    ContentService.MimeType.JSON
  );
}
