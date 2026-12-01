/**
 * Módulo de conexión y procesamiento CSV desde Google Sheets.
 * Lee la hoja publicada sin modificar ni simular datos.
 */
const SheetsService = (() => {
  /**
   * Parsea texto CSV (RFC 4180) manejando comillas, comas internas,
   * saltos de línea CRLF/LF y BOM UTF-8.
   * @param {string} csvText
   * @returns {{ headers: string[], records: Object[] }}
   */
  function parseCSV(csvText) {
    if (!csvText || typeof csvText !== "string") {
      return { headers: [], records: [] };
    }

    const cleanText = csvText.replace(/^\uFEFF/, "");
    const rows = [];
    let currentRow = [];
    let currentCell = "";
    let insideQuotes = false;

    for (let i = 0; i < cleanText.length; i += 1) {
      const char = cleanText[i];
      const nextChar = cleanText[i + 1];

      if (insideQuotes) {
        if (char === '"' && nextChar === '"') {
          currentCell += '"';
          i += 1;
        } else if (char === '"') {
          insideQuotes = false;
        } else {
          currentCell += char;
        }
      } else if (char === '"') {
        insideQuotes = true;
      } else if (char === ",") {
        currentRow.push(currentCell.trim());
        currentCell = "";
      } else if (char === "\r" && nextChar === "\n") {
        currentRow.push(currentCell.trim());
        rows.push(currentRow);
        currentRow = [];
        currentCell = "";
        i += 1;
      } else if (char === "\n" || char === "\r") {
        currentRow.push(currentCell.trim());
        rows.push(currentRow);
        currentRow = [];
        currentCell = "";
      } else {
        currentCell += char;
      }
    }

    if (currentCell.length > 0 || currentRow.length > 0) {
      currentRow.push(currentCell.trim());
      rows.push(currentRow);
    }

    const nonEmptyRows = rows.filter((row) => row.some((cell) => cell !== ""));
    if (nonEmptyRows.length === 0) {
      return { headers: [], records: [] };
    }

    const headers = nonEmptyRows[0].map((header, index) =>
      header !== "" ? header : `Columna_${index + 1}`
    );

    const records = nonEmptyRows.slice(1).map((row) => {
      const record = {};
      headers.forEach((header, index) => {
        record[header] = row[index] !== undefined ? row[index] : "";
      });
      return record;
    });

    return { headers, records };
  }

  /**
   * Normaliza un encabezado para comparaciones sin tildes, espacios ni mayúsculas.
   * @param {string} value
   * @returns {string}
   */
  function normalizeHeader(value) {
    return String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .toLowerCase();
  }

  /**
   * Verifica qué columnas esperadas están presentes en la hoja.
   * @param {string[]} actualHeaders
   * @param {string[]} expectedHeaders
   * @returns {{ valid: boolean, missing: string[] }}
   */
  function validateHeaders(actualHeaders, expectedHeaders = []) {
    const normalizedActual = new Set(actualHeaders.map(normalizeHeader));

    const missing = expectedHeaders.filter(
      (expected) => !normalizedActual.has(normalizeHeader(expected))
    );

    return {
      valid: missing.length === 0,
      missing,
    };
  }

  /**
   * Construye una URL con parámetro anti-caché opcional para actualizaciones.
   * @param {string} baseUrl
   * @param {boolean} bustCache
   * @returns {string}
   */
  function buildFetchUrl(baseUrl, bustCache) {
    if (!bustCache) return baseUrl;
    const separator = baseUrl.includes("?") ? "&" : "?";
    return `${baseUrl}${separator}_ts=${Date.now()}`;
  }

  /**
   * Obtiene los datos CSV desde Google Sheets mediante fetch.
   * @param {string} csvUrl
   * @param {{ bustCache?: boolean }} [options]
   * @returns {Promise<{ headers: string[], records: Object[], isEmpty: boolean }>}
   */
  async function fetchProductsCSV(csvUrl, options = {}) {
    if (!csvUrl) {
      throw new Error("No se ha configurado la URL CSV de Google Sheets.");
    }

    const targetUrl = buildFetchUrl(csvUrl, Boolean(options.bustCache));

    let response;
    try {
      response = await fetch(targetUrl, {
        method: "GET",
        cache: "no-store",
      });
    } catch (networkError) {
      throw new Error(
        "No fue posible conectar con Google Sheets. Verifica tu conexión a internet o posibles restricciones CORS."
      );
    }

    if (!response.ok) {
      throw new Error(
        `Google Sheets respondió con un error HTTP ${response.status}.`
      );
    }

    const csvText = await response.text();
    if (!csvText || csvText.trim() === "") {
      return { headers: [], records: [], isEmpty: true };
    }

    const { headers, records } = parseCSV(csvText);
    return {
      headers,
      records,
      isEmpty: headers.length === 0 || records.length === 0,
    };
  }

  return {
    parseCSV,
    validateHeaders,
    fetchProductsCSV,
  };
})();
