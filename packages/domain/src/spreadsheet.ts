/**
 * Zero-dependency CSV (RFC-4180) and OOXML (.xlsx) parser and writer.
 * Uses only pure TypeScript and standard ES2023 typed arrays so it runs identically
 * in browsers, Electron renderers, and Node without bundling `node:zlib`.
 */

export type SpreadsheetCell = string | number | boolean | Date | null | undefined;

export class SpreadsheetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SpreadsheetError';
  }
}

export interface CsvParseOptions {
  delimiter?: string;
  trimEmptyRows?: boolean;
}

export interface CsvSerializeOptions {
  delimiter?: string;
  lineEnding?: '\r\n' | '\n';
  bom?: boolean;
}

export interface XlsxSheetInput {
  name: string;
  rows: readonly (readonly SpreadsheetCell[])[];
}

export interface ParseXlsxOptions {
  /** Optional raw DEFLATE decompressor (e.g. `inflateRawSync` from `node:zlib` on the server). */
  inflateRaw?: (bytes: Uint8Array) => Uint8Array;
}

export interface ParsedXlsxSheet {
  name: string;
  rows: string[][];
}

export interface ParsedXlsxWorkbook {
  sheets: ParsedXlsxSheet[];
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let crc = i;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 1) !== 0 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
    table[i] = crc >>> 0;
  }
  return table;
})();

/** Computes standard IEEE 802.3 CRC-32 for a byte buffer. */
export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    const byte = bytes[i]!;
    crc = (crc >>> 8) ^ CRC32_TABLE[(crc ^ byte) & 0xff]!;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Encodes a JavaScript string to UTF-8 bytes without requiring DOM or Node globals. */
export function encodeUtf8(text: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    let code = text.charCodeAt(i);
    if (code < 0x80) {
      out.push(code);
    } else if (code < 0x800) {
      out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code >= 0xd800 && code <= 0xdbff) {
      const low = i + 1 < text.length ? text.charCodeAt(i + 1) : 0;
      if (low >= 0xdc00 && low <= 0xdfff) {
        i += 1;
        code = 0x10000 + (((code - 0xd800) << 10) | (low - 0xdc00));
        out.push(
          0xf0 | (code >> 18),
          0x80 | ((code >> 12) & 0x3f),
          0x80 | ((code >> 6) & 0x3f),
          0x80 | (code & 0x3f),
        );
      } else {
        out.push(0xef, 0xbf, 0xbd);
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      out.push(0xef, 0xbf, 0xbd);
    } else {
      out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
  }
  return Uint8Array.from(out);
}

/** Decodes UTF-8 (or UTF-16 with BOM) bytes into a string, stripping any leading BOM. */
export function decodeUtf8(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return decodeUtf16(bytes.subarray(2), true);
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return decodeUtf16(bytes.subarray(2), false);
  }

  let offset = 0;
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    offset = 3;
  }

  const chunks: string[] = [];
  let current = '';
  const flush = () => {
    if (current) {
      chunks.push(current);
      current = '';
    }
  };

  for (let i = offset; i < bytes.length; i += 1) {
    const b0 = bytes[i]!;
    if (b0 < 0x80) {
      current += String.fromCharCode(b0);
    } else if ((b0 & 0xe0) === 0xc0 && i + 1 < bytes.length) {
      const b1 = bytes[i + 1]!;
      if ((b1 & 0xc0) === 0x80) {
        const cp = ((b0 & 0x1f) << 6) | (b1 & 0x3f);
        current += cp >= 0x80 ? String.fromCharCode(cp) : '\uFFFD';
        i += 1;
      } else {
        current += '\uFFFD';
      }
    } else if ((b0 & 0xf0) === 0xe0 && i + 2 < bytes.length) {
      const b1 = bytes[i + 1]!;
      const b2 = bytes[i + 2]!;
      if ((b1 & 0xc0) === 0x80 && (b2 & 0xc0) === 0x80) {
        const cp = ((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f);
        current += cp >= 0x800 ? String.fromCharCode(cp) : '\uFFFD';
        i += 2;
      } else {
        current += '\uFFFD';
      }
    } else if ((b0 & 0xf8) === 0xf0 && i + 3 < bytes.length) {
      const b1 = bytes[i + 1]!;
      const b2 = bytes[i + 2]!;
      const b3 = bytes[i + 3]!;
      if ((b1 & 0xc0) === 0x80 && (b2 & 0xc0) === 0x80 && (b3 & 0xc0) === 0x80) {
        const cp =
          ((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f);
        if (cp >= 0x10000 && cp <= 0x10ffff) {
          const adj = cp - 0x10000;
          current += String.fromCharCode(0xd800 | (adj >> 10), 0xdc00 | (adj & 0x3ff));
        } else {
          current += '\uFFFD';
        }
        i += 3;
      } else {
        current += '\uFFFD';
      }
    } else {
      current += '\uFFFD';
    }
    if (current.length >= 8192) flush();
  }
  flush();
  const result = chunks.join('');
  return result.startsWith('\uFEFF') ? result.slice(1) : result;
}

function decodeUtf16(bytes: Uint8Array, littleEndian: boolean): string {
  const units: number[] = [];
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const unit = littleEndian
      ? bytes[i]! | (bytes[i + 1]! << 8)
      : (bytes[i]! << 8) | bytes[i + 1]!;
    units.push(unit);
  }
  const result = String.fromCharCode(...units);
  return result.startsWith('\uFEFF') ? result.slice(1) : result;
}

/** Parses RFC-4180 CSV text or bytes, handling BOM, CRLF/LF, quoted fields, and escaped quotes. */
export function parseCsv(input: string | Uint8Array, options?: CsvParseOptions): string[][] {
  const delimiter = options?.delimiter ?? ',';
  if (delimiter.length !== 1) {
    throw new SpreadsheetError('CSV delimiter must be a single character.');
  }
  const rawText = typeof input === 'string' ? input : decodeUtf8(input);
  const text = rawText.startsWith('\uFEFF') ? rawText.slice(1) : rawText;
  if (text.length === 0) return [];

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let fieldStarted = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < text.length && text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"' && !fieldStarted) {
      inQuotes = true;
      fieldStarted = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
      fieldStarted = false;
    } else if (ch === '\r') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      fieldStarted = false;
      if (i + 1 < text.length && text[i + 1] === '\n') {
        i += 1;
      }
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      fieldStarted = false;
    } else {
      field += ch;
      fieldStarted = true;
    }
  }

  if (inQuotes) {
    throw new SpreadsheetError('Malformed CSV: unterminated quoted field.');
  }

  // Only push the trailing row if the file didn't end right after a row terminator.
  if (fieldStarted || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  if (options?.trimEmptyRows) {
    return rows.filter((cells) => cells.some((cell) => cell.trim() !== ''));
  }
  return rows;
}

function formatCsvCell(cell: SpreadsheetCell, delimiter: string): string {
  if (cell === null || cell === undefined) return '';
  let str: string;
  if (cell instanceof Date) {
    str = Number.isNaN(cell.getTime()) ? '' : cell.toISOString().slice(0, 10);
  } else if (typeof cell === 'boolean') {
    str = cell ? 'TRUE' : 'FALSE';
  } else {
    str = String(cell);
  }
  if (
    str.includes(delimiter) ||
    str.includes('"') ||
    str.includes('\n') ||
    str.includes('\r')
  ) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

/** Serializes rows into RFC-4180 CSV text. */
export function serializeCsv(
  rows: readonly (readonly SpreadsheetCell[])[],
  options?: CsvSerializeOptions,
): string {
  const delimiter = options?.delimiter ?? ',';
  const lineEnding = options?.lineEnding ?? '\r\n';
  const body = rows
    .map((row) => row.map((cell) => formatCsvCell(cell, delimiter)).join(delimiter))
    .join(lineEnding);
  return options?.bom ? `\uFEFF${body}` : body;
}

interface ZipWriteEntry {
  name: string;
  data: Uint8Array;
}

function buildZip(entries: readonly ZipWriteEntry[]): Uint8Array {
  const prepared = entries.map((entry) => ({
    nameBytes: encodeUtf8(entry.name),
    data: entry.data,
    crc: crc32(entry.data),
    offset: 0,
  }));

  let totalSize = 22; // End of Central Directory
  for (const item of prepared) {
    totalSize += 30 + item.nameBytes.length + item.data.length; // Local file header + data
    totalSize += 46 + item.nameBytes.length; // Central directory entry
  }

  const out = new Uint8Array(totalSize);
  const view = new DataView(out.buffer);
  let pos = 0;

  // Local file headers + STORED (method 0) file payloads
  for (const item of prepared) {
    item.offset = pos;
    view.setUint32(pos, 0x04034b50, true);
    view.setUint16(pos + 4, 20, true); // version needed to extract (2.0)
    view.setUint16(pos + 6, 0x0800, true); // UTF-8 filename flag
    view.setUint16(pos + 8, 0, true); // compression method: STORED (0)
    view.setUint16(pos + 10, 0, true); // mod time
    view.setUint16(pos + 12, 0x5421, true); // mod date
    view.setUint32(pos + 14, item.crc, true);
    view.setUint32(pos + 18, item.data.length, true);
    view.setUint32(pos + 22, item.data.length, true);
    view.setUint16(pos + 26, item.nameBytes.length, true);
    view.setUint16(pos + 28, 0, true); // extra field length
    out.set(item.nameBytes, pos + 30);
    pos += 30 + item.nameBytes.length;
    out.set(item.data, pos);
    pos += item.data.length;
  }

  // Central directory
  const cdOffset = pos;
  for (const item of prepared) {
    view.setUint32(pos, 0x02014b50, true);
    view.setUint16(pos + 4, 20, true); // version made by
    view.setUint16(pos + 6, 20, true); // version needed
    view.setUint16(pos + 8, 0x0800, true); // UTF-8 flag
    view.setUint16(pos + 10, 0, true); // method: STORED (0)
    view.setUint16(pos + 12, 0, true);
    view.setUint16(pos + 14, 0x5421, true);
    view.setUint32(pos + 16, item.crc, true);
    view.setUint32(pos + 20, item.data.length, true);
    view.setUint32(pos + 24, item.data.length, true);
    view.setUint16(pos + 28, item.nameBytes.length, true);
    view.setUint16(pos + 30, 0, true); // extra length
    view.setUint16(pos + 32, 0, true); // comment length
    view.setUint16(pos + 34, 0, true); // disk number start
    view.setUint16(pos + 36, 0, true); // internal attrs
    view.setUint32(pos + 38, 0, true); // external attrs
    view.setUint32(pos + 42, item.offset, true);
    out.set(item.nameBytes, pos + 46);
    pos += 46 + item.nameBytes.length;
  }
  const cdSize = pos - cdOffset;

  // End of Central Directory
  view.setUint32(pos, 0x06054b50, true);
  view.setUint16(pos + 4, 0, true);
  view.setUint16(pos + 6, 0, true);
  view.setUint16(pos + 8, prepared.length, true);
  view.setUint16(pos + 10, prepared.length, true);
  view.setUint32(pos + 12, cdSize, true);
  view.setUint32(pos + 16, cdOffset, true);
  view.setUint16(pos + 20, 0, true);

  return out;
}

function readZip(
  bytes: Uint8Array,
  inflateRaw?: (compressed: Uint8Array) => Uint8Array,
): Map<string, Uint8Array> {
  if (bytes.length < 22) {
    throw new SpreadsheetError('Invalid .xlsx file: archive is too short.');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // Locate End of Central Directory signature 0x06054b50 scanning backward.
  const minOffset = Math.max(0, bytes.length - 65557);
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= minOffset; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new SpreadsheetError('Invalid .xlsx file: ZIP directory not found.');
  }

  const entryCount = view.getUint16(eocdOffset + 10, true);
  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  if (cdOffset + cdSize > eocdOffset) {
    throw new SpreadsheetError('Invalid .xlsx file: corrupted ZIP directory.');
  }

  const files = new Map<string, Uint8Array>();
  let ptr = cdOffset;
  for (let index = 0; index < entryCount; index += 1) {
    if (ptr + 46 > bytes.length || view.getUint32(ptr, true) !== 0x02014b50) {
      throw new SpreadsheetError('Invalid .xlsx file: malformed ZIP central directory.');
    }
    const method = view.getUint16(ptr + 10, true);
    const compressedSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localOffset = view.getUint32(ptr + 42, true);

    const fileName = decodeUtf8(bytes.subarray(ptr + 46, ptr + 46 + nameLen)).replace(/^\/+/, '');
    ptr += 46 + nameLen + extraLen + commentLen;

    if (fileName.endsWith('/')) continue;
    if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== 0x04034b50) {
      throw new SpreadsheetError(`Invalid .xlsx file: malformed entry header for ${fileName}.`);
    }
    const localNameLen = view.getUint16(localOffset + 26, true);
    const localExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > bytes.length) {
      throw new SpreadsheetError(`Invalid .xlsx file: truncated entry ${fileName}.`);
    }
    const payload = bytes.subarray(dataStart, dataEnd);
    if (method === 0) {
      files.set(fileName, payload.slice());
    } else if (method === 8) {
      if (!inflateRaw) {
        throw new SpreadsheetError(
          'This .xlsx file uses DEFLATE compression and requires a decompressor.',
        );
      }
      files.set(fileName, inflateRaw(payload));
    } else {
      throw new SpreadsheetError(`Unsupported .xlsx compression method (${method}) for ${fileName}.`);
    }
  }
  return files;
}

function escapeXml(value: string): string {
  let cleaned = '';
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code === 0x09 || code === 0x0a || code === 0x0d || code >= 0x20) {
      cleaned += value[i]!;
    }
  }
  return cleaned
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function unescapeXml(value: string): string {
  return value.replace(
    /&(amp|lt|gt|quot|apos|#x[0-9a-fA-F]+|#[0-9]+);/g,
    (full, entity: string) => {
      switch (entity) {
        case 'amp':
          return '&';
        case 'lt':
          return '<';
        case 'gt':
          return '>';
        case 'quot':
          return '"';
        case 'apos':
          return "'";
        default: {
          const codePoint = entity.startsWith('#x')
            ? Number.parseInt(entity.slice(2), 16)
            : Number.parseInt(entity.slice(1), 10);
          return Number.isFinite(codePoint) && codePoint > 0
            ? String.fromCodePoint(codePoint)
            : full;
        }
      }
    },
  );
}

/** Converts a 0-based column index to Excel column letters (0 -> A, 26 -> AA). */
export function columnIndexToLetters(index: number): string {
  let n = index + 1;
  let letters = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

/** Converts Excel column letters to a 0-based column index (A -> 0, AA -> 26). */
export function columnLettersToIndex(letters: string): number {
  let index = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i += 1) {
    index = index * 26 + (upper.charCodeAt(i) - 64);
  }
  return index - 1;
}

const EXCEL_EPOCH_MS = Date.UTC(1899, 11, 30);
const EXCEL_1904_EPOCH_MS = Date.UTC(1904, 0, 1);
const MS_PER_DAY = 86_400_000;

/** Converts a JS Date (in UTC calendar date) into an Excel 1900-system serial number. */
export function isoDateToExcelSerial(date: Date): number {
  const utcMid = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  const days = Math.round((utcMid - EXCEL_EPOCH_MS) / MS_PER_DAY);
  return days < 60 ? days - 1 : days;
}

/** Converts an Excel serial date number into an ISO calendar date (`YYYY-MM-DD`). */
export function excelSerialToIsoDate(serial: number, date1904 = false): string {
  const wholeDays = Math.floor(serial);
  if (date1904) {
    const dt = new Date(EXCEL_1904_EPOCH_MS + wholeDays * MS_PER_DAY);
    return dt.toISOString().slice(0, 10);
  }
  const adjusted = wholeDays < 60 ? wholeDays + 1 : wholeDays;
  const dt = new Date(EXCEL_EPOCH_MS + adjusted * MS_PER_DAY);
  return dt.toISOString().slice(0, 10);
}

function sanitizeSheetName(name: string, used: Set<string>, index: number): string {
  const stripped = name
    .replace(/[\\/?*[\]:]/g, ' ')
    .trim()
    .slice(0, 31)
    .trim();
  const base = stripped || `Sheet${index + 1}`;
  let candidate = base;
  let suffix = 2;
  while (used.has(candidate.toLowerCase())) {
    const tag = ` (${suffix})`;
    candidate = `${base.slice(0, 31 - tag.length)}${tag}`;
    suffix += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function isSheetInputArray(
  input: readonly XlsxSheetInput[] | readonly (readonly SpreadsheetCell[])[],
): input is readonly XlsxSheetInput[] {
  return (
    input.length > 0 &&
    !Array.isArray(input[0]) &&
    typeof input[0] === 'object' &&
    input[0] !== null &&
    'rows' in input[0]
  );
}

/**
 * Builds an OOXML `.xlsx` archive using ZIP STORED (method 0) + CRC32.
 * Requires zero `node:zlib` imports so it works identically in browsers and Node.
 */
export function buildXlsx(
  sheetsOrRows: readonly XlsxSheetInput[] | readonly (readonly SpreadsheetCell[])[],
  sheetName = 'Sheet1',
): Uint8Array {
  const rawSheets: readonly XlsxSheetInput[] = isSheetInputArray(sheetsOrRows)
    ? sheetsOrRows
    : [{ name: sheetName, rows: sheetsOrRows }];
  const normalizedSheets =
    rawSheets.length > 0 ? rawSheets : [{ name: sheetName, rows: [] as SpreadsheetCell[][] }];

  const usedNames = new Set<string>();
  const sharedStrings: string[] = [];
  const sharedIndex = new Map<string, number>();
  let stringRefs = 0;

  const internString = (text: string): number => {
    stringRefs += 1;
    const existing = sharedIndex.get(text);
    if (existing !== undefined) return existing;
    const idx = sharedStrings.length;
    sharedStrings.push(text);
    sharedIndex.set(text, idx);
    return idx;
  };

  const sheetMeta = normalizedSheets.map((sheet, index) => ({
    name: sanitizeSheetName(sheet.name, usedNames, index),
    sheetId: index + 1,
    path: `xl/worksheets/sheet${index + 1}.xml`,
    relTarget: `worksheets/sheet${index + 1}.xml`,
    rId: `rId${index + 1}`,
    rows: sheet.rows,
  }));

  const sheetXmlFiles = sheetMeta.map((sheet) => {
    const rowXml: string[] = [];
    for (let r = 0; r < sheet.rows.length; r += 1) {
      const cells = sheet.rows[r]!;
      const cellXml: string[] = [];
      for (let c = 0; c < cells.length; c += 1) {
        const value = cells[c];
        if (value === null || value === undefined || value === '') continue;
        const ref = `${columnIndexToLetters(c)}${r + 1}`;
        if (typeof value === 'number' && Number.isFinite(value)) {
          cellXml.push(`<c r="${ref}"><v>${value}</v></c>`);
        } else if (typeof value === 'boolean') {
          cellXml.push(`<c r="${ref}" t="b"><v>${value ? 1 : 0}</v></c>`);
        } else if (value instanceof Date && !Number.isNaN(value.getTime())) {
          cellXml.push(`<c r="${ref}" s="1"><v>${isoDateToExcelSerial(value)}</v></c>`);
        } else {
          const sst = internString(String(value));
          cellXml.push(`<c r="${ref}" t="s"><v>${sst}</v></c>`);
        }
      }
      if (cellXml.length > 0) {
        rowXml.push(`<row r="${r + 1}">${cellXml.join('')}</row>`);
      }
    }
    const xml =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
      `<sheetData>${rowXml.join('')}</sheetData>` +
      `</worksheet>`;
    return { name: sheet.path, data: encodeUtf8(xml) };
  });

  const stylesRelId = `rId${sheetMeta.length + 1}`;
  const stringsRelId = `rId${sheetMeta.length + 2}`;

  const contentTypesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
    `<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>` +
    sheetMeta
      .map(
        (s) =>
          `<Override PartName="/${s.path}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
      )
      .join('') +
    `</Types>`;

  const rootRelsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
    `</Relationships>`;

  const workbookXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheets>` +
    sheetMeta
      .map(
        (s) =>
          `<sheet name="${escapeXml(s.name)}" sheetId="${s.sheetId}" r:id="${s.rId}"/>`,
      )
      .join('') +
    `</sheets>` +
    `</workbook>`;

  const workbookRelsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    sheetMeta
      .map(
        (s) =>
          `<Relationship Id="${s.rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="${s.relTarget}"/>`,
      )
      .join('') +
    `<Relationship Id="${stylesRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    `<Relationship Id="${stringsRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>` +
    `</Relationships>`;

  const stylesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/></numFmts>` +
    `<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>` +
    `<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>` +
    `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
    `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
    `<cellXfs count="2">` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
    `<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
    `</cellXfs>` +
    `</styleSheet>`;

  const sharedStringsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${stringRefs}" uniqueCount="${sharedStrings.length}">` +
    sharedStrings
      .map((str) => `<si><t xml:space="preserve">${escapeXml(str)}</t></si>`)
      .join('') +
    `</sst>`;

  return buildZip([
    { name: '[Content_Types].xml', data: encodeUtf8(contentTypesXml) },
    { name: '_rels/.rels', data: encodeUtf8(rootRelsXml) },
    { name: 'xl/workbook.xml', data: encodeUtf8(workbookXml) },
    { name: 'xl/_rels/workbook.xml.rels', data: encodeUtf8(workbookRelsXml) },
    { name: 'xl/styles.xml', data: encodeUtf8(stylesXml) },
    { name: 'xl/sharedStrings.xml', data: encodeUtf8(sharedStringsXml) },
    ...sheetXmlFiles,
  ]);
}

function parseAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(raw)) !== null) {
    const key = match[1]!;
    const localKey = key.includes(':') ? key.slice(key.indexOf(':') + 1) : key;
    const val = unescapeXml(match[2] ?? match[3] ?? '');
    attrs[key] = val;
    if (!(localKey in attrs)) attrs[localKey] = val;
  }
  return attrs;
}

function findEntry(files: Map<string, Uint8Array>, targetPath: string): Uint8Array | undefined {
  const exact = files.get(targetPath);
  if (exact) return exact;
  const lower = targetPath.toLowerCase();
  for (const [key, val] of files) {
    if (key.toLowerCase() === lower) return val;
  }
  return undefined;
}

function resolveWorkbookTarget(target: string): string {
  const cleaned = target.replace(/^\/+/, '');
  if (cleaned.startsWith('xl/')) return cleaned;
  return `xl/${cleaned}`;
}

function extractTextRuns(xmlFragment: string): string {
  // Remove phonetic hints <rPh>...</rPh> so Japanese/phonetic ruby text isn't appended.
  const withoutPhonetic = xmlFragment.replace(/<(?:[A-Za-z_][\w.-]*:)?rPh\b[\s\S]*?<\/(?:[A-Za-z_][\w.-]*:)?rPh>/g, '');
  const parts: string[] = [];
  const tRegex = /<(?:[A-Za-z_][\w.-]*:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?t>/g;
  let match: RegExpExecArray | null;
  while ((match = tRegex.exec(withoutPhonetic)) !== null) {
    parts.push(unescapeXml(match[1]!));
  }
  return parts.join('');
}

function parseSharedStringsXml(xml: string): string[] {
  const strings: string[] = [];
  const siRegex = /<(?:[A-Za-z_][\w.-]*:)?si\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?si>/g;
  let match: RegExpExecArray | null;
  while ((match = siRegex.exec(xml)) !== null) {
    strings.push(extractTextRuns(match[1]!));
  }
  return strings;
}

const BUILTIN_DATE_NUM_FMT_IDS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);

function isDateFormatCode(formatCode: string): boolean {
  // Strip quoted strings "..." and bracketed metadata [Red], [$-409], etc., plus escaped chars.
  const stripped = formatCode
    .replace(/"[^"]*"/g, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\\./g, '');
  return /[dy]/i.test(stripped) || (/[m]/i.test(stripped) && /[-/:]/.test(stripped));
}

function parseDateStyleIndices(stylesXml: string | undefined): Set<number> {
  const dateStyleIndices = new Set<number>();
  if (!stylesXml) return dateStyleIndices;

  const customDateFmtIds = new Set<number>();
  const numFmtRe = /<(?:[A-Za-z_][\w.-]*:)?numFmt\b([^>]*)\/?\s*>/g;
  let match: RegExpExecArray | null;
  while ((match = numFmtRe.exec(stylesXml)) !== null) {
    const attrs = parseAttributes(match[1]!);
    const id = Number(attrs.numFmtId);
    const code = attrs.formatCode ?? '';
    if (Number.isInteger(id) && isDateFormatCode(code)) {
      customDateFmtIds.add(id);
    }
  }

  const cellXfsMatch = /<(?:[A-Za-z_][\w.-]*:)?cellXfs\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?cellXfs>/.exec(
    stylesXml,
  );
  if (!cellXfsMatch) return dateStyleIndices;

  const xfRe = /<(?:[A-Za-z_][\w.-]*:)?xf\b([^>]*)(?:\/>|>[\s\S]*?<\/(?:[A-Za-z_][\w.-]*:)?xf>)/g;
  let xfIndex = 0;
  while ((match = xfRe.exec(cellXfsMatch[1]!)) !== null) {
    const attrs = parseAttributes(match[1]!);
    const numFmtId = Number(attrs.numFmtId);
    if (
      Number.isInteger(numFmtId) &&
      (BUILTIN_DATE_NUM_FMT_IDS.has(numFmtId) || customDateFmtIds.has(numFmtId))
    ) {
      dateStyleIndices.add(xfIndex);
    }
    xfIndex += 1;
  }
  return dateStyleIndices;
}

function parseWorksheetXml(
  xml: string,
  sharedStrings: readonly string[],
  dateStyleIndices: ReadonlySet<number>,
  date1904: boolean,
): string[][] {
  const rowMap = new Map<number, string[]>();
  let maxRowSeen = -1;
  let seqRow = 0;

  const rowRe =
    /<(?:[A-Za-z_][\w.-]*:)?row\b([^>]*)(?:\/>|>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?row>)/g;
  let rowMatch: RegExpExecArray | null;

  while ((rowMatch = rowRe.exec(xml)) !== null) {
    const rowAttrs = parseAttributes(rowMatch[1]!);
    const rowContent = rowMatch[2] ?? '';
    const parsedRowNo = rowAttrs.r ? Number.parseInt(rowAttrs.r, 10) - 1 : seqRow;
    const rowIdx = Number.isInteger(parsedRowNo) && parsedRowNo >= 0 ? parsedRowNo : seqRow;
    seqRow = rowIdx + 1;

    if (!rowContent) continue;

    let cells = rowMap.get(rowIdx);
    if (!cells) {
      cells = [];
      rowMap.set(rowIdx, cells);
    }

    let seqCol = 0;
    const cellRe =
      /<(?:[A-Za-z_][\w.-]*:)?c\b([^>]*)(?:\/>|>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?c>)/g;
    let cellMatch: RegExpExecArray | null;

    while ((cellMatch = cellRe.exec(rowContent)) !== null) {
      const attrs = parseAttributes(cellMatch[1]!);
      const body = cellMatch[2] ?? '';
      let colIdx = seqCol;
      if (attrs.r) {
        const coord = /^([A-Za-z]+)(\d+)$/.exec(attrs.r.trim());
        if (coord) {
          colIdx = columnLettersToIndex(coord[1]!);
        }
      }
      seqCol = colIdx + 1;

      const cellType = attrs.t ?? '';
      let value = '';

      if (cellType === 'inlineStr') {
        const isMatch =
          /<(?:[A-Za-z_][\w.-]*:)?is\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?is>/.exec(body);
        value = extractTextRuns(isMatch ? isMatch[1]! : body);
      } else {
        const vMatch =
          /<(?:[A-Za-z_][\w.-]*:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?v>/.exec(
            body,
          );
        const rawVal = vMatch ? unescapeXml(vMatch[1]!) : '';

        if (cellType === 's') {
          const idx = Number.parseInt(rawVal, 10);
          value = Number.isInteger(idx) && idx >= 0 ? (sharedStrings[idx] ?? '') : '';
        } else if (cellType === 'b') {
          value = rawVal === '1' || rawVal.toLowerCase() === 'true' ? 'TRUE' : rawVal ? 'FALSE' : '';
        } else if (cellType === 'str' || cellType === 'e') {
          value = rawVal;
        } else if (rawVal !== '') {
          const styleIdx = attrs.s ? Number.parseInt(attrs.s, 10) : -1;
          const numVal = Number(rawVal);
          if (
            Number.isFinite(numVal) &&
            Number.isInteger(styleIdx) &&
            dateStyleIndices.has(styleIdx)
          ) {
            value = excelSerialToIsoDate(numVal, date1904);
          } else {
            value = rawVal;
          }
        }
      }

      while (cells.length <= colIdx) cells.push('');
      cells[colIdx] = value;
      if (value !== '' && rowIdx > maxRowSeen) {
        maxRowSeen = rowIdx;
      }
    }
  }

  if (maxRowSeen < 0) return [];

  const result: string[][] = [];
  for (let r = 0; r <= maxRowSeen; r += 1) {
    const row = rowMap.get(r);
    result.push(row ? row.map((cell) => cell ?? '') : []);
  }
  return result;
}

/**
 * Parses an OOXML `.xlsx` archive into sheets and string cell matrices.
 * Supports both ZIP STORED (method 0) and DEFLATE (method 8, via `options.inflateRaw`),
 * `xl/sharedStrings.xml`, `<is><t>` inline strings, and Excel numeric date styles.
 */
export function parseXlsx(bytes: Uint8Array, options?: ParseXlsxOptions): ParsedXlsxWorkbook {
  const files = readZip(bytes, options?.inflateRaw);
  const workbookBytes = findEntry(files, 'xl/workbook.xml');
  if (!workbookBytes) {
    throw new SpreadsheetError('Invalid .xlsx file: xl/workbook.xml is missing.');
  }

  const workbookXml = decodeUtf8(workbookBytes);
  const date1904 = /date1904\s*=\s*["'](?:1|true)["']/i.test(workbookXml);

  const relsBytes = findEntry(files, 'xl/_rels/workbook.xml.rels');
  const relTargets = new Map<string, string>();
  let sharedStringsPath = 'xl/sharedStrings.xml';
  let stylesPath = 'xl/styles.xml';

  if (relsBytes) {
    const relsXml = decodeUtf8(relsBytes);
    const relRe = /<(?:[A-Za-z_][\w.-]*:)?Relationship\b([^>]*)\/?\s*>/g;
    let relMatch: RegExpExecArray | null;
    while ((relMatch = relRe.exec(relsXml)) !== null) {
      const attrs = parseAttributes(relMatch[1]!);
      if (attrs.Id && attrs.Target) {
        const resolved = resolveWorkbookTarget(attrs.Target);
        relTargets.set(attrs.Id, resolved);
        if (attrs.Type?.endsWith('/sharedStrings')) sharedStringsPath = resolved;
        if (attrs.Type?.endsWith('/styles')) stylesPath = resolved;
      }
    }
  }

  const sharedBytes = findEntry(files, sharedStringsPath);
  const sharedStrings = sharedBytes ? parseSharedStringsXml(decodeUtf8(sharedBytes)) : [];

  const stylesBytes = findEntry(files, stylesPath);
  const dateStyleIndices = parseDateStyleIndices(stylesBytes ? decodeUtf8(stylesBytes) : undefined);

  const sheets: ParsedXlsxSheet[] = [];
  const sheetRe = /<(?:[A-Za-z_][\w.-]*:)?sheet\b([^>]*)\/?\s*>/g;
  let sheetMatch: RegExpExecArray | null;
  let fallbackIndex = 1;

  while ((sheetMatch = sheetRe.exec(workbookXml)) !== null) {
    const attrs = parseAttributes(sheetMatch[1]!);
    const name = attrs.name || `Sheet${fallbackIndex}`;
    const rId = attrs['r:id'] ?? attrs.id;
    const sheetPath =
      (rId ? relTargets.get(rId) : undefined) ?? `xl/worksheets/sheet${fallbackIndex}.xml`;
    fallbackIndex += 1;

    const sheetBytes = findEntry(files, sheetPath);
    if (!sheetBytes) continue;

    const rows = parseWorksheetXml(
      decodeUtf8(sheetBytes),
      sharedStrings,
      dateStyleIndices,
      date1904,
    );
    sheets.push({ name, rows });
  }

  if (sheets.length === 0) {
    const fallbackSheet = findEntry(files, 'xl/worksheets/sheet1.xml');
    if (!fallbackSheet) {
      throw new SpreadsheetError('No worksheets found inside the .xlsx file.');
    }
    sheets.push({
      name: 'Sheet1',
      rows: parseWorksheetXml(
        decodeUtf8(fallbackSheet),
        sharedStrings,
        dateStyleIndices,
        date1904,
      ),
    });
  }

  return { sheets };
}

/** Detects ZIP PK signature (`PK\x03\x04` or `PK\x05\x06`). */
export function isZipBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    ((bytes[2] === 0x03 && bytes[3] === 0x04) || (bytes[2] === 0x05 && bytes[3] === 0x06))
  );
}

/**
 * Parses either a CSV or `.xlsx` spreadsheet into a matrix of cell strings.
 * Rejects legacy `.xls` BIFF files with an actionable error message.
 */
export function parseSpreadsheet(params: {
  fileName?: string;
  text?: string;
  bytes?: Uint8Array;
  inflateRaw?: (bytes: Uint8Array) => Uint8Array;
}): { kind: 'csv' | 'xlsx'; sheetName: string; rows: string[][] } {
  const lowerName = (params.fileName ?? '').trim().toLowerCase();
  const bytes = params.bytes;

  if (
    bytes &&
    bytes.length >= 8 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0
  ) {
    throw new SpreadsheetError(
      'Legacy .xls files are not supported. Save the file as .xlsx or .csv and upload again.',
    );
  }

  if (bytes && (isZipBytes(bytes) || lowerName.endsWith('.xlsx'))) {
    const workbook = parseXlsx(bytes, { inflateRaw: params.inflateRaw });
    const first = workbook.sheets[0];
    return {
      kind: 'xlsx',
      sheetName: first?.name ?? 'Sheet1',
      rows: first?.rows ?? [],
    };
  }

  if (lowerName.endsWith('.xls')) {
    throw new SpreadsheetError(
      'Legacy .xls files are not supported. Save the file as .xlsx or .csv and upload again.',
    );
  }

  const csvSource = params.text ?? bytes;
  if (csvSource === undefined) {
    throw new SpreadsheetError('Upload a CSV or Excel (.xlsx) file.');
  }

  return {
    kind: 'csv',
    sheetName: 'CSV',
    rows: parseCsv(csvSource),
  };
}
