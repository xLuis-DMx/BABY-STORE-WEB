/**
 * BABY STORE — API de Inventario y Pedidos (Google Apps Script)
 *
 * Columnas reales esperadas en la hoja de productos:
 * ID | Nombre | Categoria | Descripcion | Precio | Talla | Color | Imagen | Stock | Estado
 *
 * La hoja "Pedidos" se crea automáticamente si aún no existe.
 */

const CONFIG = {
  PRODUCTS_SHEET_NAME: "Hoja 1",
  ORDERS_SHEET_NAME: "Pedidos",
  LOCK_TIMEOUT_MS: 15000,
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
    "Productos",
    "Cantidades",
    "Precio Unitario",
    "Subtotal",
    "Total Compra",
    "Estado Pedido",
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

  // 5. Validar existencia, estado Disponible y stock suficiente para TODOS los productos
  const insufficientList = [];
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

    const unitPrice = parseNumeric_(sheetProduct.Precio);
    const lineSubtotal = roundMoney_(unitPrice * reqItem.quantity);
    serverTotal = roundMoney_(serverTotal + lineSubtotal);

    verifiedLines.push({
      id: sheetProduct.ID,
      nombre: sheetProduct.Nombre,
      talla: sheetProduct.Talla || "",
      rowNumber: sheetProduct._rowNumber,
      previousStock: currentStock,
      newStock: currentStock - reqItem.quantity,
      quantity: reqItem.quantity,
      unitPrice: unitPrice,
      subtotal: lineSubtotal,
    });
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

  // 6. Descontar stock con mecanismo de compensación (rollback) ante fallo de escritura
  const appliedStockUpdates = [];
  try {
    for (let i = 0; i < verifiedLines.length; i += 1) {
      const line = verifiedLines[i];
      productsSheet.getRange(line.rowNumber, stockColIndex).setValue(line.newStock);
      appliedStockUpdates.push({
        rowNumber: line.rowNumber,
        previousStock: line.previousStock,
      });
    }

    // 7. Registrar pedido en la hoja "Pedidos"
    const orderId = generateOrderId_();
    const nowFormatted = Utilities.formatDate(
      new Date(),
      Session.getScriptTimeZone() || "America/Lima",
      "yyyy-MM-dd HH:mm:ss"
    );

    const orderRow = [
      orderId,
      nowFormatted,
      idempotencyKey,
      preventFormulaInjection_(customer.data.nombre),
      preventFormulaInjection_(customer.data.whatsapp),
      preventFormulaInjection_(customer.data.direccion),
      preventFormulaInjection_(customer.data.referencia),
      preventFormulaInjection_(customer.data.metodoEntrega),
      preventFormulaInjection_(customer.data.observaciones),
      preventFormulaInjection_(
        verifiedLines.map((l) => `${l.nombre}${l.talla ? ` (${l.talla})` : ""}`).join(" | ")
      ),
      verifiedLines.map((l) => l.quantity).join(" | "),
      verifiedLines.map((l) => l.unitPrice.toFixed(2)).join(" | "),
      verifiedLines.map((l) => l.subtotal.toFixed(2)).join(" | "),
      serverTotal.toFixed(2),
      "Confirmado",
    ];

    ordersSheet.appendRow(orderRow);
    SpreadsheetApp.flush();

    return {
      ok: true,
      duplicate: false,
      orderId: orderId,
      fechaHora: nowFormatted,
      total: serverTotal,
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
    // Compensación: restaurar el stock original si falló la actualización o el registro
    for (let i = 0; i < appliedStockUpdates.length; i += 1) {
      const item = appliedStockUpdates[i];
      try {
        productsSheet.getRange(item.rowNumber, stockColIndex).setValue(item.previousStock);
      } catch (rollbackError) {
        // Continuar restaurando el resto de filas afectadas
      }
    }
    SpreadsheetApp.flush();
    throw new Error("Error al registrar el pedido. El inventario fue restaurado.");
  }
}

/**
 * Obtiene la hoja de productos verificando encabezados reales.
 */
function getProductsSheet_(ss) {
  const byName = ss.getSheetByName(CONFIG.PRODUCTS_SHEET_NAME);
  if (byName) return byName;

  const sheets = ss.getSheets();
  for (let i = 0; i < sheets.length; i += 1) {
    const sheet = sheets[i];
    if (sheet.getName() === CONFIG.ORDERS_SHEET_NAME) continue;
    const lastCol = sheet.getLastColumn();
    if (lastCol === 0) continue;
    const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
    const hasRequired = CONFIG.REQUIRED_PRODUCT_HEADERS.every((req) => headers.includes(req));
    if (hasRequired) return sheet;
  }

  throw new Error("No se encontró la hoja de productos con las columnas requeridas.");
}

/**
 * Obtiene o crea la hoja "Pedidos".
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
      Precio: parseNumeric_(obj.Precio),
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
 * Busca si una clave de idempotencia ya fue registrada en "Pedidos"
 * y devuelve orderId, total e items para que checkout.js muestre la confirmación.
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
      const productsRaw = splitPipeField_(row[colIndex["Productos"]]);
      const quantitiesRaw = splitPipeField_(row[colIndex["Cantidades"]]);
      const unitPricesRaw = splitPipeField_(row[colIndex["Precio Unitario"]]);
      const subtotalsRaw = splitPipeField_(row[colIndex["Subtotal"]]);

      const items = productsRaw.map((label, idx) => {
        const match = label.match(/^(.*)\s+\(([^)]+)\)$/);
        return {
          nombre: match ? match[1].trim() : label,
          talla: match ? match[2].trim() : "",
          quantity: Number(quantitiesRaw[idx]) || 1,
          unitPrice: parseNumeric_(unitPricesRaw[idx]),
          subtotal: parseNumeric_(subtotalsRaw[idx]),
        };
      });

      return {
        orderId: String(row[idIdx]).trim(),
        fechaHora:
          colIndex["Fecha y Hora"] !== undefined
            ? String(row[colIndex["Fecha y Hora"]]).trim()
            : "",
        total:
          colIndex["Total Compra"] !== undefined
            ? parseNumeric_(row[colIndex["Total Compra"]])
            : 0,
        items: items,
      };
    }
  }
  return null;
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

function parseNumeric_(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  const cleaned = String(value || "").replace(/[^\d.,-]/g, "").replace(/,/g, "");
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

function roundMoney_(amount) {
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

function jsonResponse_(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(
    ContentService.MimeType.JSON
  );
}
