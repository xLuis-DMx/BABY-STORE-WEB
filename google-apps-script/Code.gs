/**
 * BABY STORE — API de Inventario y Pedidos (Google Apps Script)
 *
 * Columnas reales esperadas en la hoja de productos ("Hoja 1"):
 * ID | Nombre | Categoria | Descripcion | Precio | Talla | Color | Imagen | Stock | Estado
 *
 * La hoja "Pedidos" se crea automáticamente si aún no existe.
 */

const CONFIG = {
  PRODUCTS_SHEET_NAME: "Hoja 1",
  ORDERS_SHEET_NAME: "Pedidos",
  LOCK_TIMEOUT_MS: 15000,
  TRACK_RATE_LIMIT_MAX: 20,
  TRACK_RATE_LIMIT_WINDOW_SEC: 60,
  VALID_ORDER_STATUSES: [
    "Pendiente",
    "Confirmado",
    "En preparación",
    "Enviado",
    "Entregado",
    "Cancelado",
  ],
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
    "Estado",
    "Detalle JSON",
  ],
};

/**
 * Responde peticiones GET (consulta de productos y stock en tiempo real).
 */
function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) || "products";

    if (action === "products" || action === "stock") {
      const ss = SpreadsheetApp.getActiveSpreadsheet();
      const sheet = getProductsSheet_(ss);
      const { products } = readProductsFromSheet_(sheet);

      return jsonResponse_({
        ok: true,
        action: action,
        products: products,
        timestamp: new Date().toISOString(),
      });
    }

    if (action === "trackOrder") {
      if (!checkTrackingRateLimit_()) {
        return jsonResponse_({
          ok: false,
          code: "RATE_LIMITED",
          message: "Demasiadas consultas en poco tiempo. Espera unos segundos antes de intentar nuevamente.",
        });
      }

      const rawOrderId = e && e.parameter ? e.parameter.orderId : "";
      const orderId = sanitizeText_(rawOrderId, 40).toUpperCase();

      if (!/^BS-\d{8}-\d{4}$/.test(orderId)) {
        return jsonResponse_({
          ok: false,
          code: "INVALID_ORDER_ID",
          message: "Ingresa un número de pedido válido (ejemplo: BS-20261201-9758).",
        });
      }

      const ss = SpreadsheetApp.getActiveSpreadsheet();
      const ordersSheet = ss.getSheetByName(CONFIG.ORDERS_SHEET_NAME);
      if (!ordersSheet) {
        return jsonResponse_({
          ok: false,
          code: "ORDER_NOT_FOUND",
          message: "No encontramos un pedido con ese número.",
        });
      }

      const trackedOrder = trackOrderById_(ordersSheet, orderId);
      if (!trackedOrder) {
        return jsonResponse_({
          ok: false,
          code: "ORDER_NOT_FOUND",
          message: "No encontramos un pedido con ese número. Verifica e inténtalo nuevamente.",
        });
      }

      return jsonResponse_({
        ok: true,
        action: "trackOrder",
        order: trackedOrder,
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
 * Responde peticiones POST (validación de stock, descuento atómico y registro de pedido).
 * Recibe JSON en e.postData.contents (enviado como text/plain para evitar preflight CORS).
 */
function doPost(e) {
  const lock = LockService.getScriptLock();

  try {
    lock.waitLock(CONFIG.LOCK_TIMEOUT_MS);
  } catch (lockError) {
    return jsonResponse_({
      ok: false,
      code: "LOCK_TIMEOUT",
      message: "El sistema está procesando otro pedido. Inténtalo nuevamente en unos segundos.",
    });
  }

  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse_({
        ok: false,
        code: "EMPTY_BODY",
        message: "No se recibieron datos de la compra.",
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

    const result = processOrder_(payload);
    return jsonResponse_(result);
  } catch (error) {
    return jsonResponse_({
      ok: false,
      code: "SERVER_ERROR",
      message: error.message || "No se pudo procesar tu compra. Inténtalo nuevamente.",
    });
  } finally {
    lock.releaseLock();
  }
}

/**
 * Procesa el pedido dentro de la sección protegida por LockService.
 * @param {Object} payload
 * @returns {Object}
 */
function processOrder_(payload) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const productsSheet = getProductsSheet_(ss);
  const ordersSheet = getOrCreateOrdersSheet_(ss);

  // 1. Validar clave de idempotencia para evitar pedidos duplicados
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
      total: existingOrder.total,
      items: existingOrder.items,
      message: "Este pedido ya había sido registrado previamente.",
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

  // 3. Validar estructura de ítems solicitados (solo ID y cantidad entera positiva)
  const requestedItems = validateRequestedItems_(payload.items);
  if (!requestedItems.valid) {
    return {
      ok: false,
      code: "INVALID_ITEMS",
      message: requestedItems.message,
    };
  }

  // 4. Leer inventario actual directamente desde Google Sheets
  const { headers, rowsById } = readProductsFromSheet_(productsSheet);
  const stockColIndex = headers.indexOf("Stock") + 1;
  if (stockColIndex <= 0) {
    throw new Error("No se encontró la columna Stock en la hoja de productos.");
  }

  // 5. Validar existencia, estado Disponible, precio válido (>= 0) y stock suficiente
  const insufficientList = [];
  const invalidPriceList = [];
  const verifiedLines = [];
  let serverTotal = 0;

  for (let i = 0; i < requestedItems.items.length; i += 1) {
    const reqItem = requestedItems.items[i];
    const sheetProduct = rowsById[reqItem.id];

    if (!sheetProduct) {
      insufficientList.push({
        id: reqItem.id,
        reason: "Producto no encontrado en el catálogo.",
      });
      continue;
    }

    if (normalizeText_(sheetProduct.Estado) !== "disponible") {
      insufficientList.push({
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
      insufficientList.push({
        id: reqItem.id,
        nombre: sheetProduct.Nombre,
        available: Number.isFinite(currentStock) ? Math.max(0, currentStock) : 0,
        requested: reqItem.quantity,
        reason: "Stock insuficiente.",
      });
      continue;
    }

    const unitPrice = parseStrictPrice_(sheetProduct.Precio);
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
      rowNumber: sheetProduct._rowNumber,
      previousStock: currentStock,
      newStock: currentStock - reqItem.quantity,
      quantity: reqItem.quantity,
      unitPrice: unitPrice,
      subtotal: lineSubtotal,
    });
  }

  if (invalidPriceList.length > 0) {
    return {
      ok: false,
      code: "INVALID_PRICE",
      message: "Uno o más productos tienen un precio inválido en Google Sheets.",
      details: invalidPriceList,
    };
  }

  // Si cualquier producto falla o no tiene stock, cancelar toda la operación
  if (insufficientList.length > 0) {
    return {
      ok: false,
      code: "INSUFFICIENT_STOCK",
      message: "Stock insuficiente. Actualiza las cantidades de tu carrito.",
      details: insufficientList,
    };
  }

  // 6. Descontar stock y registrar el pedido evitando desincronización
  const appliedStockUpdates = [];
  let orderAppended = false;
  const orderId = generateOrderId_();
  const nowFormatted = Utilities.formatDate(
    new Date(),
    Session.getScriptTimeZone() || "America/Lima",
    "yyyy-MM-dd HH:mm:ss"
  );

  try {
    for (let i = 0; i < verifiedLines.length; i += 1) {
      const line = verifiedLines[i];
      productsSheet.getRange(line.rowNumber, stockColIndex).setValue(line.newStock);
      appliedStockUpdates.push({
        id: line.id,
        rowNumber: line.rowNumber,
        previousStock: line.previousStock,
      });
    }

    // 7. Registrar pedido en la hoja "Pedidos" alineado por encabezados reales
    const structuredItems = verifiedLines.map((l) => ({
      id: l.id,
      nombre: l.nombre,
      talla: l.talla,
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      subtotal: l.subtotal,
    }));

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
      "Estado Pedido": "Confirmado",
      "Estado": "Confirmado",
      "Detalle JSON": JSON.stringify(structuredItems),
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
    orderAppended = true;
    SpreadsheetApp.flush();

    // Confirmar que el pedido quedó efectivamente registrado antes de responder éxito
    const persistedOrder = findOrderByIdempotencyKey_(ordersSheet, idempotencyKey);
    if (!persistedOrder) {
      throw new Error("No se pudo verificar el registro del pedido en la hoja Pedidos.");
    }

    return {
      ok: true,
      duplicate: false,
      orderId: persistedOrder.orderId,
      fechaHora: persistedOrder.fechaHora || nowFormatted,
      total: persistedOrder.total,
      items: verifiedLines.map((l) => ({
        id: l.id,
        nombre: l.nombre,
        talla: l.talla,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        subtotal: l.subtotal,
        remainingStock: l.newStock,
      })),
      message: "¡Compra registrada correctamente!",
    };
  } catch (writeError) {
    console.error("Error durante processOrder_:", writeError);

    // Antes de informar error o revertir stock, comprobar si la clave ya quedó registrada en Pedidos
    let registeredOrder = null;
    try {
      registeredOrder = findOrderByIdempotencyKey_(ordersSheet, idempotencyKey);
    } catch (lookupError) {
      console.error("Error al verificar idempotencia tras fallo:", lookupError);
    }

    if (orderAppended || registeredOrder) {
      try {
        SpreadsheetApp.flush();
        registeredOrder = registeredOrder || findOrderByIdempotencyKey_(ordersSheet, idempotencyKey);
        if (registeredOrder) {
          return {
            ok: true,
            duplicate: false,
            orderId: registeredOrder.orderId,
            fechaHora: registeredOrder.fechaHora || nowFormatted,
            total: registeredOrder.total,
            items: registeredOrder.items,
            message: "¡Compra registrada correctamente!",
          };
        }
      } catch (retryFlushError) {
        console.error(
          "El pedido " + orderId + " quedó registrado en Pedidos, pero falló SpreadsheetApp.flush():",
          retryFlushError
        );
      }

      throw new Error(
        "El pedido " +
          ((registeredOrder && registeredOrder.orderId) || orderId) +
          " ya fue registrado en Pedidos, pero no se pudo completar la sincronización de Google Sheets. No se revirtió el stock; verifica la hoja antes de reintentar."
      );
    }

    // Solo si el pedido NO se registró en "Pedidos", intentar compensar el stock modificado
    const rollbackFailures = [];
    for (let i = 0; i < appliedStockUpdates.length; i += 1) {
      const item = appliedStockUpdates[i];
      try {
        productsSheet.getRange(item.rowNumber, stockColIndex).setValue(item.previousStock);
      } catch (rollbackError) {
        rollbackFailures.push({
          id: item.id,
          rowNumber: item.rowNumber,
          expectedStock: item.previousStock,
          error: rollbackError.message || String(rollbackError),
        });
      }
    }

    try {
      SpreadsheetApp.flush();
    } catch (flushRollbackError) {
      console.error("Error al sincronizar compensación de inventario:", flushRollbackError);
    }

    if (rollbackFailures.length > 0) {
      console.error(
        "Fallo parcial al restaurar inventario. Filas afectadas:",
        JSON.stringify(rollbackFailures)
      );
      throw new Error(
        "Error al registrar el pedido y no se pudo restaurar completamente el inventario en las filas: " +
          rollbackFailures.map((f) => `${f.id} (fila ${f.rowNumber})`).join(", ")
      );
    }

    throw new Error(
      appliedStockUpdates.length > 0
        ? "Error al registrar el pedido. El inventario fue restaurado correctamente."
        : "Error al actualizar el inventario. No se realizaron cambios."
    );
  }
}

/**
 * Verifica si una hoja contiene todos los encabezados obligatorios de productos.
 */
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

/**
 * Obtiene la hoja de productos verificando encabezados reales
 * incluso cuando exista una pestaña llamada "Hoja 1".
 */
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

/**
 * Obtiene o crea la hoja "Pedidos" y verifica todos los encabezados de CONFIG.ORDERS_HEADERS.
 * Si faltan encabezados, agrega únicamente las columnas faltantes al final sin alterar datos existentes.
 */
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

/**
 * Lee todos los productos desde la hoja preservando el número de fila real
 * y los encabezados exactos en español.
 */
function readProductsFromSheet_(sheet) {
  const data = sheet.getDataRange().getValues();
  if (!data || data.length === 0) {
    return { headers: [], products: [], rowsById: {} };
  }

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
    if (row.every((cell) => String(cell).trim() === "")) continue;

    const obj = { _rowNumber: r + 1 };
    headers.forEach((header, idx) => {
      if (header) obj[header] = row[idx];
    });

    const idStr = String(obj.ID !== undefined ? obj.ID : "").trim();
    if (idStr) {
      rowsById[idStr] = obj;
    }

    const rawStock = String(obj.Stock !== undefined ? obj.Stock : "").trim();
    const parsedStock = rawStock === "" ? null : Number(rawStock);

    products.push({
      ID: idStr,
      Nombre: String(obj.Nombre !== undefined ? obj.Nombre : "").trim(),
      Categoria: String(obj.Categoria !== undefined ? obj.Categoria : "").trim(),
      Descripcion: String(obj.Descripcion !== undefined ? obj.Descripcion : "").trim(),
      Precio: parseStrictPrice_(obj.Precio),
      Talla: String(obj.Talla !== undefined ? obj.Talla : "").trim(),
      Color: String(obj.Color !== undefined ? obj.Color : "").trim(),
      Imagen: String(obj.Imagen !== undefined ? obj.Imagen : "").trim(),
      Stock: Number.isFinite(parsedStock) ? parsedStock : null,
      Estado: String(obj.Estado !== undefined ? obj.Estado : "").trim(),
    });
  }

  return { headers, products, rowsById };
}

/**
 * Extrae el arreglo de ítems de una fila de "Pedidos" usando Detalle JSON
 * con respaldo en las columnas separadas por " | ".
 */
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
        console.warn("No se pudo parsear Detalle JSON; usando respaldo por columnas:", jsonError);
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

/**
 * Busca si una clave de idempotencia ya fue registrada en "Pedidos"
 * y devuelve orderId, total e items compatibles con checkout.js.
 */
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

      return {
        orderId: String(row[idIdx]).trim(),
        fechaHora:
          colIndex["Fecha y Hora"] !== undefined
            ? String(row[colIndex["Fecha y Hora"]]).trim()
            : "",
        total: parsedTotal !== null ? parsedTotal : 0,
        items: items,
      };
    }
  }
  return null;
}

/**
 * Consulta únicamente el pedido solicitado por su número de pedido,
 * devolviendo solo datos no sensibles para el seguimiento público.
 */
function trackOrderById_(ordersSheet, orderId) {
  const lastRow = ordersSheet.getLastRow();
  if (lastRow <= 1) return null;

  const lastCol = ordersSheet.getLastColumn();
  const headers = ordersSheet.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
  const colIndex = {};
  headers.forEach((h, idx) => {
    colIndex[h.trim()] = idx;
  });

  const idIdx = colIndex["ID Pedido"];
  if (idIdx === undefined) return null;

  const values = ordersSheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
  for (let i = 0; i < values.length; i += 1) {
    const row = values[i];
    if (String(row[idIdx]).trim().toUpperCase() === orderId) {
      const items = extractOrderItemsFromRow_(row, colIndex).map((item) => ({
        nombre: item.nombre,
        talla: item.talla,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        subtotal: item.subtotal,
      }));

      const parsedTotal =
        colIndex["Total Compra"] !== undefined
          ? parseStrictPrice_(row[colIndex["Total Compra"]])
          : 0;

      const rawStatus =
        colIndex["Estado"] !== undefined && String(row[colIndex["Estado"]]).trim() !== ""
          ? row[colIndex["Estado"]]
          : colIndex["Estado Pedido"] !== undefined
          ? row[colIndex["Estado Pedido"]]
          : "Confirmado";

      return {
        orderId: String(row[idIdx]).trim(),
        fechaHora:
          colIndex["Fecha y Hora"] !== undefined
            ? String(row[colIndex["Fecha y Hora"]]).trim()
            : "",
        estado: normalizeOrderStatus_(rawStatus),
        total: parsedTotal !== null ? parsedTotal : 0,
        items: items,
      };
    }
  }

  return null;
}

function normalizeOrderStatus_(rawStatus) {
  const normalizedInput = normalizeText_(rawStatus);
  const match = CONFIG.VALID_ORDER_STATUSES.find(
    (status) => normalizeText_(status) === normalizedInput
  );
  return match || "Confirmado";
}

/**
 * Protección básica contra consultas masivas en seguimiento de pedidos.
 */
function checkTrackingRateLimit_() {
  try {
    const cache = CacheService.getScriptCache();
    const key = "bs_track_rate_count";
    const current = Number(cache.get(key) || "0");
    if (current >= CONFIG.TRACK_RATE_LIMIT_MAX) {
      return false;
    }
    cache.put(key, String(current + 1), CONFIG.TRACK_RATE_LIMIT_WINDOW_SEC);
    return true;
  } catch (cacheError) {
    return true;
  }
}

function splitPipeField_(value) {
  const str = String(value || "").trim();
  if (!str) return [];
  return str.split(" | ").map((part) => part.trim());
}

function validateCustomer_(customer) {
  if (!customer || typeof customer !== "object") {
    return { valid: false, message: "Faltan los datos del cliente." };
  }

  const nombre = sanitizeText_(customer.nombre, 120);
  const whatsapp = sanitizeText_(customer.whatsapp, 30);
  const direccion = sanitizeText_(customer.direccion, 200);
  const referencia = sanitizeText_(customer.referencia, 200);
  const metodoEntrega = sanitizeText_(customer.metodoEntrega, 60);
  const observaciones = sanitizeText_(customer.observaciones || "", 300);

  if (!nombre || !whatsapp || !direccion || !referencia || !metodoEntrega) {
    return {
      valid: false,
      message: "Completa todos los campos obligatorios del cliente.",
    };
  }

  return {
    valid: true,
    data: { nombre, whatsapp, direccion, referencia, metodoEntrega, observaciones },
  };
}

function validateRequestedItems_(items) {
  if (!Array.isArray(items) || items.length === 0) {
    return { valid: false, message: "El carrito está vacío." };
  }

  // Agrupar cantidades por ID para evitar duplicados en el mismo pedido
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

/**
 * Valida estrictamente que el precio sea numérico, finito y >= 0.
 * Devuelve null si el valor es vacío, inválido o negativo.
 * @param {*} value
 * @returns {number|null}
 */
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
