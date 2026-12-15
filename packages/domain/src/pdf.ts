import { parseJpegDimensions, parsePngDimensions } from './document-template';
import { encodeUtf8 } from './spreadsheet';

export type PdfAlign = 'left' | 'right' | 'center';
export type PdfOrientation = 'portrait' | 'landscape' | 'auto';
export type PdfFontKey = 'F1' | 'F2';

export interface PdfTableColumn {
  header: string;
  align?: PdfAlign;
  /** Relative column width weight (default 1). */
  widthWeight?: number;
}

export interface PdfReportSection {
  title?: string;
  columns: readonly PdfTableColumn[];
  rows: readonly (readonly string[])[];
  summaryRows?: readonly (readonly string[])[];
  emptyMessage?: string;
}

export interface BuildReportPdfInput {
  title: string;
  subtitle?: string;
  companyName: string;
  metadataLines?: readonly string[];
  columns?: readonly PdfTableColumn[];
  rows?: readonly (readonly string[])[];
  summaryRows?: readonly (readonly string[])[];
  sections?: readonly PdfReportSection[];
  orientation?: PdfOrientation;
  footerNote?: string;
}

export interface DocumentPdfCompany {
  legalName: string;
  code?: string;
  addressLines?: readonly string[];
  gstin?: string | null;
  pan?: string | null;
  stateName?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  bankDetails?: readonly string[];
}

export interface DocumentPdfParty {
  label?: string;
  name: string;
  gstin?: string | null;
  pan?: string | null;
  addressLines?: readonly string[];
  stateName?: string | null;
}

export interface DocumentPdfMetadataItem {
  label: string;
  value: string;
}

export interface DocumentPdfSummaryLine {
  label: string;
  value: string;
  bold?: boolean;
}

/** Layout and branding hook shared with F7.07 Document templates. */
export interface DocumentPdfTemplate {
  title?: string;
  headerNote?: string;
  termsAndConditions?: string;
  footerNote?: string;
  showGstin?: boolean;
  showPan?: boolean;
  showPlaceOfSupply?: boolean;
  showProject?: boolean;
  showSite?: boolean;
  showNarration?: boolean;
  showReference?: boolean;
  showDueDate?: boolean;
  showBankDetails?: boolean;
  logoName?: string;
  logoContentType?: string;
  logoBytes?: Uint8Array;
  logoJpegBytes?: Uint8Array;
  logoWidth?: number;
  logoHeight?: number;
  inflateZlib?: (bytes: Uint8Array) => Uint8Array;
  deflateZlib?: (bytes: Uint8Array) => Uint8Array;
}

export interface BuildDocumentPdfInput {
  documentType: string;
  documentNumber: string;
  company: DocumentPdfCompany;
  party?: DocumentPdfParty | null;
  documentDate: string;
  dueDate?: string | null;
  statusLabel?: string | null;
  reference?: string | null;
  projectLabel?: string | null;
  siteLabel?: string | null;
  placeOfSupplyLabel?: string | null;
  supplyTypeLabel?: string | null;
  narration?: string | null;
  metadataLines?: readonly DocumentPdfMetadataItem[];
  tableTitle?: string;
  columns: readonly PdfTableColumn[];
  rows: readonly (readonly string[])[];
  tableSummaryRows?: readonly (readonly string[])[];
  summaryLines: readonly DocumentPdfSummaryLine[];
  extraSections?: readonly PdfReportSection[];
  template?: DocumentPdfTemplate;
}

/** Standard Adobe AFM character widths (1/1000 em) for Type1 Helvetica (ASCII 32..126). */
const HELVETICA_WIDTHS: readonly number[] = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
  556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];

/** Standard Adobe AFM character widths (1/1000 em) for Type1 Helvetica-Bold (ASCII 32..126). */
const HELVETICA_BOLD_WIDTHS: readonly number[] = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
  975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
  333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611,
  611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
];

/**
 * Normalizes text for PDF Type1 WinAnsi fonts (`Helvetica` / `Helvetica-Bold`), converting
 * unsupported Unicode symbols such as `₹` (`INR `), `→` (`->`), `·` (`-`), and dashes (`-`)
 * into clean printable ASCII.
 */
export function pdfSafeText(text: string): string {
  const normalized = text
    .replaceAll('\u20B9', 'INR ')
    .replaceAll('\u2192', '->')
    .replaceAll('\u00B7', '-')
    .replaceAll('\u2014', '-')
    .replaceAll('\u2013', '-')
    .replaceAll('\u2212', '-')
    .replaceAll('\u2018', "'")
    .replaceAll('\u2019', "'")
    .replaceAll('\u201C', '"')
    .replaceAll('\u201D', '"')
    .replaceAll('\u2026', '...')
    .replaceAll('\u00A0', ' ')
    .replaceAll('\r\n', ' ')
    .replaceAll('\r', ' ')
    .replaceAll('\n', ' ')
    .replaceAll('\t', ' ');

  let out = '';
  for (let i = 0; i < normalized.length; i += 1) {
    const code = normalized.charCodeAt(i);
    if (code >= 0x20 && code <= 0x7e) {
      out += normalized[i]!;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      out += '?';
      if (i + 1 < normalized.length) {
        const next = normalized.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) i += 1;
      }
    } else {
      out += '?';
    }
  }
  return out;
}

function escapePdfString(safeAscii: string): string {
  return safeAscii.replaceAll('\\', '\\\\').replaceAll('(', '\\(').replaceAll(')', '\\)');
}

function measureTextWidth(safeText: string, font: PdfFontKey, fontSize: number): number {
  const table = font === 'F2' ? HELVETICA_BOLD_WIDTHS : HELVETICA_WIDTHS;
  let units = 0;
  for (let i = 0; i < safeText.length; i += 1) {
    const code = safeText.charCodeAt(i);
    const width = code >= 32 && code <= 126 ? table[code - 32]! : 556;
    units += width;
  }
  return (units * fontSize) / 1000;
}

function wrapLines(
  rawText: string,
  font: PdfFontKey,
  fontSize: number,
  maxWidth: number,
): string[] {
  const paragraphs = rawText.replaceAll('\r\n', '\n').replaceAll('\r', '\n').split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const safe = pdfSafeText(para).trim();
    if (!safe) {
      lines.push('');
      continue;
    }

    const words = safe.split(/\s+/);
    let current = '';

    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (measureTextWidth(candidate, font, fontSize) <= maxWidth) {
        current = candidate;
        continue;
      }

      if (current) {
        lines.push(current);
      }

      if (measureTextWidth(word, font, fontSize) <= maxWidth) {
        current = word;
      } else {
        // Hard-break an extra-long token so it never overflows into adjacent columns.
        let chunk = '';
        for (const ch of word) {
          const nextChunk = chunk + ch;
          if (chunk && measureTextWidth(nextChunk, font, fontSize) > maxWidth) {
            lines.push(chunk);
            chunk = ch;
          } else {
            chunk = nextChunk;
          }
        }
        current = chunk;
      }
    }
    if (current) {
      lines.push(current);
    }
  }

  return lines.length > 0 ? lines : [''];
}

interface PdfPageCanvas {
  width: number;
  height: number;
  commands: string[];
}

class PdfDocumentBuilder {
  readonly pageWidth: number;
  readonly pageHeight: number;
  readonly marginX: number;
  readonly marginTop: number;
  readonly marginBottom: number;
  readonly contentWidth: number;
  readonly pages: PdfPageCanvas[] = [];
  private activeCommands: string[] = [];
  y = 0;

  constructor(options: {
    pageWidth: number;
    pageHeight: number;
    marginX?: number;
    marginTop?: number;
    marginBottom?: number;
  }) {
    this.pageWidth = options.pageWidth;
    this.pageHeight = options.pageHeight;
    this.marginX = options.marginX ?? 36;
    this.marginTop = options.marginTop ?? 36;
    this.marginBottom = options.marginBottom ?? 42;
    this.contentWidth = this.pageWidth - this.marginX * 2;
    this.startPage();
  }

  startPage(): void {
    this.activeCommands = [];
    this.pages.push({
      width: this.pageWidth,
      height: this.pageHeight,
      commands: this.activeCommands,
    });
    this.y = this.pageHeight - this.marginTop;
  }

  get minY(): number {
    return this.marginBottom;
  }

  ensureSpace(neededHeight: number, onNewPage?: () => void): boolean {
    if (this.y - neededHeight >= this.minY) return false;
    this.startPage();
    onNewPage?.();
    return true;
  }

  setFillRgb(r: number, g: number, b: number): void {
    this.activeCommands.push(`${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg`);
  }

  setStrokeRgb(r: number, g: number, b: number): void {
    this.activeCommands.push(`${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} RG`);
  }

  fillRect(x: number, bottomY: number, width: number, height: number): void {
    this.activeCommands.push(
      `${x.toFixed(2)} ${bottomY.toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)} re f`,
    );
  }

  strokeRect(
    x: number,
    bottomY: number,
    width: number,
    height: number,
    lineWidth = 0.6,
  ): void {
    this.activeCommands.push(
      `${lineWidth.toFixed(2)} w ${x.toFixed(2)} ${bottomY.toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)} re S`,
    );
  }

  drawLine(x1: number, y1: number, x2: number, y2: number, lineWidth = 0.6): void {
    this.activeCommands.push(
      `${lineWidth.toFixed(2)} w ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`,
    );
  }

  drawText(
    text: string,
    x: number,
    baselineY: number,
    options: {
      font?: PdfFontKey;
      fontSize?: number;
      align?: PdfAlign;
      maxWidth?: number;
      colorRgb?: readonly [number, number, number];
    } = {},
  ): void {
    const safe = pdfSafeText(text);
    if (!safe) return;
    const font = options.font ?? 'F1';
    const fontSize = options.fontSize ?? 9;
    const align = options.align ?? 'left';
    const [r, g, b] = options.colorRgb ?? [0.06, 0.09, 0.16];

    let drawX = x;
    if (align === 'right' && options.maxWidth !== undefined) {
      const textWidth = measureTextWidth(safe, font, fontSize);
      drawX = x + Math.max(0, options.maxWidth - textWidth);
    } else if (align === 'center' && options.maxWidth !== undefined) {
      const textWidth = measureTextWidth(safe, font, fontSize);
      drawX = x + Math.max(0, (options.maxWidth - textWidth) / 2);
    }

    this.activeCommands.push(
      `BT /${font} ${fontSize.toFixed(1)} Tf ${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg ` +
        `1 0 0 1 ${drawX.toFixed(2)} ${baselineY.toFixed(2)} Tm (${escapePdfString(safe)}) Tj ET`,
    );
  }

  addComment(comment: string): void {
    const safe = pdfSafeText(comment);
    if (safe) {
      this.activeCommands.push(`% ${safe}`);
    }
  }

  drawImageXObject(
    resourceName: string,
    x: number,
    bottomY: number,
    width: number,
    height: number,
  ): void {
    this.activeCommands.push(
      `q ${width.toFixed(2)} 0 0 ${height.toFixed(2)} ${x.toFixed(2)} ${bottomY.toFixed(2)} cm /${resourceName} Do Q`,
    );
  }

  drawFooter(footerText: string): void {
    const totalPages = this.pages.length;
    const lineY = 30;
    const textY = 18;
    for (let i = 0; i < totalPages; i += 1) {
      const cmds = this.pages[i]!.commands;
      cmds.push(
        `0.850 0.880 0.920 RG 0.50 w ${this.marginX.toFixed(2)} ${lineY.toFixed(2)} m ` +
          `${(this.pageWidth - this.marginX).toFixed(2)} ${lineY.toFixed(2)} l S`,
      );
      const safeLeft = pdfSafeText(footerText);
      if (safeLeft) {
        cmds.push(
          `BT /F1 8.0 Tf 0.400 0.450 0.520 rg 1 0 0 1 ${this.marginX.toFixed(2)} ${textY.toFixed(2)} Tm ` +
            `(${escapePdfString(safeLeft)}) Tj ET`,
        );
      }
      const pageLabel = `Page ${i + 1} of ${totalPages}`;
      const labelWidth = measureTextWidth(pageLabel, 'F1', 8);
      const rightX = this.pageWidth - this.marginX - labelWidth;
      cmds.push(
        `BT /F1 8.0 Tf 0.400 0.450 0.520 rg 1 0 0 1 ${rightX.toFixed(2)} ${textY.toFixed(2)} Tm ` +
          `(${escapePdfString(pageLabel)}) Tj ET`,
      );
    }
  }
}

function computeColumnWidths(columns: readonly PdfTableColumn[], totalWidth: number): number[] {
  const weights = columns.map((col) => Math.max(0.25, col.widthWeight ?? 1));
  const sum = weights.reduce((acc, w) => acc + w, 0) || 1;
  return weights.map((w) => (w / sum) * totalWidth);
}

function renderTableSection(
  doc: PdfDocumentBuilder,
  section: PdfReportSection,
  options: {
    fontSize?: number;
    headerFontSize?: number;
    onRepeatPageHeader: () => void;
  },
): void {
  const fontSize = options.fontSize ?? 8.5;
  const headerFontSize = options.headerFontSize ?? 8.5;
  const lineHeight = fontSize + 3;
  const padX = 5;
  const padY = 4.5;
  const colWidths = computeColumnWidths(section.columns, doc.contentWidth);

  const drawSectionTitle = () => {
    if (!section.title) return;
    doc.drawText(section.title, doc.marginX, doc.y - 10, {
      font: 'F2',
      fontSize: 10.5,
      colorRgb: [0.06, 0.09, 0.16],
    });
    doc.y -= 17;
  };

  const measureRow = (
    cells: readonly string[],
    font: PdfFontKey,
    cellFontSize: number,
  ): { wrapped: string[][]; height: number } => {
    const wrapped = section.columns.map((_, idx) => {
      const value = cells[idx] ?? '';
      const usable = Math.max(16, colWidths[idx]! - padX * 2);
      return wrapLines(value, font, cellFontSize, usable);
    });
    const maxLines = Math.max(1, ...wrapped.map((lines) => lines.length));
    return { wrapped, height: maxLines * lineHeight + padY * 2 };
  };

  const drawRow = (
    wrapped: string[][],
    height: number,
    optionsRow: {
      font: PdfFontKey;
      cellFontSize: number;
      fillRgb?: readonly [number, number, number];
      textRgb?: readonly [number, number, number];
      borderBottom?: boolean;
      borderTop?: boolean;
    },
  ) => {
    const topY = doc.y;
    const bottomY = topY - height;
    if (optionsRow.fillRgb) {
      doc.setFillRgb(optionsRow.fillRgb[0], optionsRow.fillRgb[1], optionsRow.fillRgb[2]);
      doc.fillRect(doc.marginX, bottomY, doc.contentWidth, height);
    }

    let x = doc.marginX;
    for (let colIdx = 0; colIdx < section.columns.length; colIdx += 1) {
      const col = section.columns[colIdx]!;
      const colW = colWidths[colIdx]!;
      const lines = wrapped[colIdx]!;
      for (let lineIdx = 0; lineIdx < lines.length; lineIdx += 1) {
        const baselineY = topY - padY - optionsRow.cellFontSize - lineIdx * lineHeight;
        doc.drawText(lines[lineIdx]!, x + padX, baselineY, {
          font: optionsRow.font,
          fontSize: optionsRow.cellFontSize,
          align: col.align ?? 'left',
          maxWidth: Math.max(12, colW - padX * 2),
          colorRgb: optionsRow.textRgb ?? [0.06, 0.09, 0.16],
        });
      }
      x += colW;
    }

    doc.setStrokeRgb(0.84, 0.87, 0.91);
    if (optionsRow.borderTop) {
      doc.drawLine(doc.marginX, topY, doc.marginX + doc.contentWidth, topY, 0.7);
    }
    if (optionsRow.borderBottom !== false) {
      doc.drawLine(doc.marginX, bottomY, doc.marginX + doc.contentWidth, bottomY, 0.45);
    }
    doc.y = bottomY;
  };

  const headerMeasured = measureRow(
    section.columns.map((c) => c.header),
    'F2',
    headerFontSize,
  );

  const drawTableHeader = () => {
    drawRow(headerMeasured.wrapped, headerMeasured.height, {
      font: 'F2',
      cellFontSize: headerFontSize,
      fillRgb: [0.93, 0.95, 0.97],
      textRgb: [0.06, 0.09, 0.16],
      borderTop: true,
      borderBottom: true,
    });
  };

  const titleHeight = section.title ? 17 : 0;
  doc.ensureSpace(titleHeight + headerMeasured.height + 24, () => {
    options.onRepeatPageHeader();
  });
  drawSectionTitle();
  drawTableHeader();

  if (section.rows.length === 0) {
    const emptyMsg = section.emptyMessage ?? 'No records for the selected filters.';
    const emptyH = 22;
    doc.ensureSpace(emptyH, () => {
      options.onRepeatPageHeader();
      drawSectionTitle();
      drawTableHeader();
    });
    const bottomY = doc.y - emptyH;
    doc.drawText(emptyMsg, doc.marginX + padX, doc.y - 14, {
      font: 'F1',
      fontSize,
      colorRgb: [0.42, 0.46, 0.53],
    });
    doc.setStrokeRgb(0.84, 0.87, 0.91);
    doc.drawLine(doc.marginX, bottomY, doc.marginX + doc.contentWidth, bottomY, 0.45);
    doc.y = bottomY;
  } else {
    for (let r = 0; r < section.rows.length; r += 1) {
      const measured = measureRow(section.rows[r]!, 'F1', fontSize);
      doc.ensureSpace(measured.height, () => {
        options.onRepeatPageHeader();
        drawTableHeader();
      });
      drawRow(measured.wrapped, measured.height, {
        font: 'F1',
        cellFontSize: fontSize,
        fillRgb: r % 2 === 1 ? [0.985, 0.99, 0.995] : undefined,
        borderBottom: true,
      });
    }
  }

  if (section.summaryRows && section.summaryRows.length > 0) {
    for (const summaryRow of section.summaryRows) {
      const measured = measureRow(summaryRow, 'F2', fontSize);
      doc.ensureSpace(measured.height, () => {
        options.onRepeatPageHeader();
        drawTableHeader();
      });
      drawRow(measured.wrapped, measured.height, {
        font: 'F2',
        cellFontSize: fontSize,
        fillRgb: [0.95, 0.96, 0.98],
        borderTop: true,
        borderBottom: true,
      });
    }
  }

  doc.y -= 12;
}

interface PdfImageInfo {
  width: number;
  height: number;
  colorSpace: '/DeviceGray' | '/DeviceRGB' | '/DeviceCMYK';
  filter: '/DCTDecode' | '/FlateDecode' | null;
}

interface PdfImageData {
  bytes: Uint8Array;
  info: PdfImageInfo;
}

function parseJpegInfo(
  bytes: Uint8Array,
  fallbackWidth?: number,
  fallbackHeight?: number,
): PdfImageInfo {
  const parsed = parseJpegDimensions(bytes);
  return {
    width: fallbackWidth && fallbackWidth > 0 ? fallbackWidth : parsed?.width || 120,
    height: fallbackHeight && fallbackHeight > 0 ? fallbackHeight : parsed?.height || 48,
    colorSpace: parsed?.colorSpace ?? '/DeviceRGB',
    filter: '/DCTDecode',
  };
}

/** Fallback decoder for zlib streams using uncompressed DEFLATE stored blocks (`BTYPE = 00`). */
function inflateZlibStoredOnly(zlibBytes: Uint8Array): Uint8Array | null {
  if (zlibBytes.length < 6) return null;
  let pos = 2; // Skip 2-byte zlib header (CMF + FLG); skip FDICT if bit 5 set
  if ((zlibBytes[1]! & 0x20) !== 0) pos += 4;
  const out: number[] = [];
  let isFinal = false;
  while (!isFinal && pos < zlibBytes.length - 4) {
    const header = zlibBytes[pos++]!;
    isFinal = (header & 0x01) !== 0;
    const btype = (header >> 1) & 0x03;
    if (btype !== 0) return null; // Compressed deflate block requires `inflateZlib` callback
    if (pos + 4 > zlibBytes.length) return null;
    const len = zlibBytes[pos]! | (zlibBytes[pos + 1]! << 8);
    const nlen = zlibBytes[pos + 2]! | (zlibBytes[pos + 3]! << 8);
    pos += 4;
    if ((len ^ 0xffff) !== nlen || pos + len > zlibBytes.length) return null;
    for (let i = 0; i < len; i += 1) {
      out.push(zlibBytes[pos + i]!);
    }
    pos += len;
  }
  return isFinal ? Uint8Array.from(out) : null;
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePngToPdfImage(
  bytes: Uint8Array,
  template?: Pick<DocumentPdfTemplate, 'logoWidth' | 'logoHeight' | 'inflateZlib' | 'deflateZlib'>,
): PdfImageData | null {
  const ihdr = parsePngDimensions(bytes);
  if (!ihdr || ihdr.bitDepth !== 8 || ihdr.interlace !== 0) return null;
  const bppByColorType: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
  const bpp = bppByColorType[ihdr.colorType];
  if (!bpp) return null;

  let plte: Uint8Array | null = null;
  let trns: Uint8Array | null = null;
  const idatChunks: Uint8Array[] = [];
  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const len =
      ((bytes[offset]! << 24) |
        (bytes[offset + 1]! << 16) |
        (bytes[offset + 2]! << 8) |
        bytes[offset + 3]!) >>>
      0;
    const type = String.fromCharCode(
      bytes[offset + 4]!,
      bytes[offset + 5]!,
      bytes[offset + 6]!,
      bytes[offset + 7]!,
    );
    const dataStart = offset + 8;
    const dataEnd = dataStart + len;
    if (dataEnd + 4 > bytes.length) return null;
    const chunkData = bytes.subarray(dataStart, dataEnd);
    if (type === 'PLTE') plte = chunkData;
    else if (type === 'tRNS') trns = chunkData;
    else if (type === 'IDAT') idatChunks.push(chunkData);
    else if (type === 'IEND') break;
    offset = dataEnd + 4;
  }

  if (idatChunks.length === 0) return null;
  if (ihdr.colorType === 3 && !plte) return null;

  const totalIdatLen = idatChunks.reduce((sum, c) => sum + c.length, 0);
  const idatAll = new Uint8Array(totalIdatLen);
  let idatPos = 0;
  for (const chunk of idatChunks) {
    idatAll.set(chunk, idatPos);
    idatPos += chunk.length;
  }

  let rawScanlines: Uint8Array | null;
  try {
    rawScanlines = template?.inflateZlib
      ? template.inflateZlib(idatAll)
      : inflateZlibStoredOnly(idatAll);
  } catch {
    return null;
  }
  if (!rawScanlines) return null;

  const stride = ihdr.width * bpp;
  const expectedLen = ihdr.height * (1 + stride);
  if (rawScanlines.length < expectedLen) return null;

  const rgb = new Uint8Array(ihdr.width * ihdr.height * 3);
  let prevRow = new Uint8Array(stride);
  let reconRow = new Uint8Array(stride);

  for (let y = 0; y < ihdr.height; y += 1) {
    const rowStart = y * (1 + stride);
    const filterType = rawScanlines[rowStart]!;
    for (let x = 0; x < stride; x += 1) {
      const rawByte = rawScanlines[rowStart + 1 + x]!;
      const left = x >= bpp ? reconRow[x - bpp]! : 0;
      const up = prevRow[x]!;
      const upLeft = x >= bpp ? prevRow[x - bpp]! : 0;
      let val = rawByte;
      if (filterType === 1) val = (rawByte + left) & 0xff;
      else if (filterType === 2) val = (rawByte + up) & 0xff;
      else if (filterType === 3) val = (rawByte + ((left + up) >> 1)) & 0xff;
      else if (filterType === 4) val = (rawByte + paethPredictor(left, up, upLeft)) & 0xff;
      else if (filterType !== 0) return null;
      reconRow[x] = val;
    }

    const dstRow = y * ihdr.width * 3;
    for (let x = 0; x < ihdr.width; x += 1) {
      const dst = dstRow + x * 3;
      if (ihdr.colorType === 2) {
        const src = x * 3;
        rgb[dst] = reconRow[src]!;
        rgb[dst + 1] = reconRow[src + 1]!;
        rgb[dst + 2] = reconRow[src + 2]!;
      } else if (ihdr.colorType === 6) {
        const src = x * 4;
        const a = reconRow[src + 3]!;
        rgb[dst] = Math.round((reconRow[src]! * a + 255 * (255 - a)) / 255);
        rgb[dst + 1] = Math.round((reconRow[src + 1]! * a + 255 * (255 - a)) / 255);
        rgb[dst + 2] = Math.round((reconRow[src + 2]! * a + 255 * (255 - a)) / 255);
      } else if (ihdr.colorType === 0) {
        const g = reconRow[x]!;
        rgb[dst] = g;
        rgb[dst + 1] = g;
        rgb[dst + 2] = g;
      } else if (ihdr.colorType === 4) {
        const src = x * 2;
        const a = reconRow[src + 1]!;
        const v = Math.round((reconRow[src]! * a + 255 * (255 - a)) / 255);
        rgb[dst] = v;
        rgb[dst + 1] = v;
        rgb[dst + 2] = v;
      } else if (ihdr.colorType === 3 && plte) {
        const idx = reconRow[x]!;
        const pIdx = idx * 3;
        const r = pIdx + 2 < plte.length ? plte[pIdx]! : 255;
        const g = pIdx + 2 < plte.length ? plte[pIdx + 1]! : 255;
        const b = pIdx + 2 < plte.length ? plte[pIdx + 2]! : 255;
        const a = trns && idx < trns.length ? trns[idx]! : 255;
        rgb[dst] = Math.round((r * a + 255 * (255 - a)) / 255);
        rgb[dst + 1] = Math.round((g * a + 255 * (255 - a)) / 255);
        rgb[dst + 2] = Math.round((b * a + 255 * (255 - a)) / 255);
      }
    }

    const tmp = prevRow;
    prevRow = reconRow;
    reconRow = tmp;
  }

  const width =
    template?.logoWidth && template.logoWidth > 0 ? template.logoWidth : ihdr.width;
  const height =
    template?.logoHeight && template.logoHeight > 0 ? template.logoHeight : ihdr.height;

  if (template?.deflateZlib) {
    try {
      const compressed = template.deflateZlib(rgb);
      return {
        bytes: compressed,
        info: { width, height, colorSpace: '/DeviceRGB', filter: '/FlateDecode' },
      };
    } catch {
      // Fall through to raw uncompressed RGB stream
    }
  }
  return {
    bytes: rgb,
    info: { width, height, colorSpace: '/DeviceRGB', filter: null },
  };
}

function resolvePdfLogoImage(template?: DocumentPdfTemplate): PdfImageData | null {
  if (!template) return null;
  if (template.logoJpegBytes && template.logoJpegBytes.length > 0) {
    return {
      bytes: template.logoJpegBytes,
      info: parseJpegInfo(template.logoJpegBytes, template.logoWidth, template.logoHeight),
    };
  }
  const rawBytes = template.logoBytes;
  if (!rawBytes || rawBytes.length === 0) return null;
  if (rawBytes.length >= 2 && rawBytes[0] === 0xff && rawBytes[1] === 0xd8) {
    return {
      bytes: rawBytes,
      info: parseJpegInfo(rawBytes, template.logoWidth, template.logoHeight),
    };
  }
  if (
    rawBytes.length >= 8 &&
    rawBytes[0] === 0x89 &&
    rawBytes[1] === 0x50 &&
    rawBytes[2] === 0x4e &&
    rawBytes[3] === 0x47
  ) {
    return decodePngToPdfImage(rawBytes, template);
  }
  return null;
}

function assemblePdf(
  doc: PdfDocumentBuilder,
  image?: PdfImageData | null,
): Uint8Array {
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let cursor = 0;

  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes);
    cursor += bytes.length;
  };
  const pushAscii = (text: string) => pushBytes(encodeUtf8(text));

  pushAscii('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  const catalogObjId = 1;
  const pagesObjId = 2;
  const fontRegularId = 3;
  const fontBoldId = 4;
  const imageObjId = image ? 5 : null;
  let nextId = imageObjId ? 6 : 5;

  const pageEntries = doc.pages.map((page) => {
    const contentId = nextId++;
    const pageId = nextId++;
    return { page, contentId, pageId };
  });

  const beginObj = (id: number) => {
    offsets[id] = cursor;
    pushAscii(`${id} 0 obj\n`);
  };
  const endObj = () => {
    pushAscii('\nendobj\n');
  };

  // 1: Catalog
  beginObj(catalogObjId);
  pushAscii(`<< /Type /Catalog /Pages ${pagesObjId} 0 R >>`);
  endObj();

  // 2: Pages
  beginObj(pagesObjId);
  pushAscii(
    `<< /Type /Pages /Kids [${pageEntries.map((p) => `${p.pageId} 0 R`).join(' ')}] /Count ${pageEntries.length} >>`,
  );
  endObj();

  // 3: Helvetica
  beginObj(fontRegularId);
  pushAscii('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  endObj();

  // 4: Helvetica-Bold
  beginObj(fontBoldId);
  pushAscii(
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  );
  endObj();

  // 5: Optional Image XObject (JPEG /DCTDecode or PNG /FlateDecode / raw RGB)
  if (image && imageObjId !== null) {
    beginObj(imageObjId);
    const filterPart = image.info.filter ? ` /Filter ${image.info.filter}` : '';
    pushAscii(
      `<< /Type /XObject /Subtype /Image /Width ${image.info.width} /Height ${image.info.height} ` +
        `/ColorSpace ${image.info.colorSpace} /BitsPerComponent 8${filterPart} /Length ${image.bytes.length} >>\nstream\n`,
    );
    pushBytes(image.bytes);
    pushAscii('\nendstream');
    endObj();
  }

  // Page content streams and page dictionaries
  for (const entry of pageEntries) {
    const streamText = `${entry.page.commands.join('\n')}\n`;
    const streamBytes = encodeUtf8(streamText);

    beginObj(entry.contentId);
    pushAscii(`<< /Length ${streamBytes.length} >>\nstream\n`);
    pushBytes(streamBytes);
    pushAscii('endstream');
    endObj();

    const xObjectDict = imageObjId !== null ? ` /XObject << /Im1 ${imageObjId} 0 R >>` : '';
    beginObj(entry.pageId);
    pushAscii(
      `<< /Type /Page /Parent ${pagesObjId} 0 R ` +
        `/MediaBox [0 0 ${entry.page.width.toFixed(2)} ${entry.page.height.toFixed(2)}] ` +
        `/Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >>${xObjectDict} >> ` +
        `/Contents ${entry.contentId} 0 R >>`,
    );
    endObj();
  }

  const totalObjects = nextId;
  const xrefOffset = cursor;
  pushAscii(`xref\n0 ${totalObjects}\n`);
  pushAscii('0000000000 65535 f \n');
  for (let id = 1; id < totalObjects; id += 1) {
    const off = offsets[id] ?? 0;
    pushAscii(`${String(off).padStart(10, '0')} 00000 n \n`);
  }

  pushAscii(
    `trailer\n<< /Size ${totalObjects} /Root ${catalogObjId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  );

  const output = new Uint8Array(cursor);
  let pos = 0;
  for (const chunk of chunks) {
    output.set(chunk, pos);
    pos += chunk.length;
  }
  return output;
}

/**
 * Generates a `%PDF-1.4` tabular report document with multi-page pagination, repeated headers,
 * wrapped labels, right-aligned numeric/money columns, and clean uncompressed ASCII streams.
 */
export function buildReportPdf(input: BuildReportPdfInput): Uint8Array {
  const sections: PdfReportSection[] = [
    ...(input.columns
      ? [
          {
            columns: input.columns,
            rows: input.rows ?? [],
            summaryRows: input.summaryRows,
          },
        ]
      : []),
    ...(input.sections ?? []),
  ];

  const maxColumns = Math.max(0, ...sections.map((section) => section.columns.length));
  const useLandscape =
    input.orientation === 'landscape' ||
    (input.orientation !== 'portrait' && maxColumns >= 6);

  // A4 dimensions in points (72 dpi).
  const pageWidth = useLandscape ? 841.89 : 595.28;
  const pageHeight = useLandscape ? 595.28 : 841.89;
  const doc = new PdfDocumentBuilder({ pageWidth, pageHeight });

  const drawFirstHeader = () => {
    doc.drawText(input.companyName, doc.marginX, doc.y - 9, {
      font: 'F2',
      fontSize: 9.5,
      colorRgb: [0.85, 0.47, 0.02],
    });
    doc.y -= 15;

    doc.drawText(input.title, doc.marginX, doc.y - 14, {
      font: 'F2',
      fontSize: 16,
      colorRgb: [0.06, 0.09, 0.16],
    });
    doc.y -= 21;

    if (input.subtitle) {
      doc.drawText(input.subtitle, doc.marginX, doc.y - 9, {
        font: 'F1',
        fontSize: 10,
        colorRgb: [0.32, 0.37, 0.45],
      });
      doc.y -= 15;
    }

    if (input.metadataLines && input.metadataLines.length > 0) {
      for (const metaLine of input.metadataLines) {
        const wrapped = wrapLines(metaLine, 'F1', 8.5, doc.contentWidth);
        for (const line of wrapped) {
          doc.drawText(line, doc.marginX, doc.y - 8.5, {
            font: 'F1',
            fontSize: 8.5,
            colorRgb: [0.35, 0.4, 0.48],
          });
          doc.y -= 12;
        }
      }
    }

    doc.setStrokeRgb(0.06, 0.09, 0.16);
    doc.drawLine(doc.marginX, doc.y - 2, doc.marginX + doc.contentWidth, doc.y - 2, 1.0);
    doc.y -= 14;
  };

  const drawContinuationHeader = () => {
    doc.drawText(`${input.companyName} - ${input.title}`, doc.marginX, doc.y - 9, {
      font: 'F2',
      fontSize: 9.5,
      colorRgb: [0.06, 0.09, 0.16],
    });
    if (input.subtitle) {
      doc.drawText(input.subtitle, doc.marginX, doc.y - 9, {
        font: 'F1',
        fontSize: 8.5,
        align: 'right',
        maxWidth: doc.contentWidth,
        colorRgb: [0.4, 0.45, 0.52],
      });
    }
    doc.y -= 14;
    doc.setStrokeRgb(0.8, 0.84, 0.89);
    doc.drawLine(doc.marginX, doc.y, doc.marginX + doc.contentWidth, doc.y, 0.7);
    doc.y -= 10;
  };

  drawFirstHeader();

  for (const section of sections) {
    renderTableSection(doc, section, {
      onRepeatPageHeader: drawContinuationHeader,
    });
  }

  doc.drawFooter(input.footerNote ?? 'Generated by LedgerWorks');
  return assemblePdf(doc);
}

/**
 * Generates a `%PDF-1.4` printable business document (Tax Invoice, Supplier Bill, Voucher, or
 * Expense Claim) honoring F7.07 Document template overrides, field visibility toggles, and logos.
 */
export function buildDocumentPdf(input: BuildDocumentPdfInput): Uint8Array {
  const template = input.template;
  const showGstin = template?.showGstin ?? true;
  const showPan = template?.showPan ?? true;
  const showPlaceOfSupply = template?.showPlaceOfSupply ?? true;
  const showProject = template?.showProject ?? true;
  const showSite = template?.showSite ?? true;
  const showNarration = template?.showNarration ?? true;
  const showReference = template?.showReference ?? true;
  const showDueDate = template?.showDueDate ?? true;
  const showBankDetails = template?.showBankDetails ?? true;
  const documentTitle = template?.title?.trim() || input.documentType;

  const pdfImage = resolvePdfLogoImage(template);

  const doc = new PdfDocumentBuilder({
    pageWidth: 595.28,
    pageHeight: 841.89,
  });

  const drawContinuationHeader = () => {
    doc.drawText(
      `${input.company.legalName} - ${documentTitle} ${input.documentNumber}`,
      doc.marginX,
      doc.y - 9,
      {
        font: 'F2',
        fontSize: 9.5,
        colorRgb: [0.06, 0.09, 0.16],
      },
    );
    doc.y -= 14;
    doc.setStrokeRgb(0.8, 0.84, 0.89);
    doc.drawLine(doc.marginX, doc.y, doc.marginX + doc.contentWidth, doc.y, 0.7);
    doc.y -= 10;
  };

  // Top header: Company details (left) + Document title/meta (right)
  const headerTopY = doc.y;
  let leftY = headerTopY;

  if (pdfImage) {
    if (template?.logoName?.trim()) {
      doc.addComment(`Logo: ${template.logoName.trim()}`);
    }
    const maxLogoW = 110;
    const maxLogoH = 38;
    const scale = Math.min(maxLogoW / pdfImage.info.width, maxLogoH / pdfImage.info.height, 1);
    const drawW = Math.max(18, pdfImage.info.width * scale);
    const drawH = Math.max(12, pdfImage.info.height * scale);
    doc.drawImageXObject('Im1', doc.marginX, leftY - drawH, drawW, drawH);
    leftY -= drawH + 8;
  } else if (template?.logoName?.trim()) {
    const badgeText = pdfSafeText(template.logoName.trim());
    const badgeW = Math.min(200, Math.max(72, measureTextWidth(badgeText, 'F2', 9) + 16));
    doc.setFillRgb(0.06, 0.09, 0.16);
    doc.fillRect(doc.marginX, leftY - 20, badgeW, 20);
    doc.drawText(badgeText, doc.marginX + 8, leftY - 13, {
      font: 'F2',
      fontSize: 9,
      colorRgb: [1, 1, 1],
    });
    leftY -= 26;
  }

  const leftColWidth = doc.contentWidth * 0.56;
  const rightColX = doc.marginX + leftColWidth + 16;
  const rightColWidth = doc.contentWidth - leftColWidth - 16;

  doc.drawText(input.company.legalName, doc.marginX, leftY - 11, {
    font: 'F2',
    fontSize: 12,
    colorRgb: [0.06, 0.09, 0.16],
  });
  leftY -= 16;

  const companyDetails: string[] = [];
  if (input.company.addressLines) {
    companyDetails.push(...input.company.addressLines.filter((line) => line.trim() !== ''));
  }
  if (input.company.stateName) {
    companyDetails.push(`State: ${input.company.stateName}`);
  }
  if (showGstin && input.company.gstin) {
    companyDetails.push(`GSTIN: ${input.company.gstin}`);
  }
  if (showPan && input.company.pan) {
    companyDetails.push(`PAN: ${input.company.pan}`);
  }
  const contactParts = [input.company.contactPhone, input.company.contactEmail].filter(Boolean);
  if (contactParts.length > 0) {
    companyDetails.push(contactParts.join(' | '));
  }

  for (const line of companyDetails) {
    for (const wrapped of wrapLines(line, 'F1', 8.5, leftColWidth)) {
      doc.drawText(wrapped, doc.marginX, leftY - 8.5, {
        font: 'F1',
        fontSize: 8.5,
        colorRgb: [0.3, 0.35, 0.43],
      });
      leftY -= 11.5;
    }
  }

  let rightY = headerTopY;
  doc.drawText(documentTitle, rightColX, rightY - 12, {
    font: 'F2',
    fontSize: 14,
    align: 'right',
    maxWidth: rightColWidth,
    colorRgb: [0.06, 0.09, 0.16],
  });
  rightY -= 18;

  doc.drawText(input.documentNumber, rightColX, rightY - 10, {
    font: 'F2',
    fontSize: 11,
    align: 'right',
    maxWidth: rightColWidth,
    colorRgb: [0.85, 0.47, 0.02],
  });
  rightY -= 16;

  const rightMeta: string[] = [
    `Date: ${input.documentDate}`,
    ...(showDueDate && input.dueDate ? [`Due date: ${input.dueDate}`] : []),
    ...(input.statusLabel ? [`Status: ${input.statusLabel}`] : []),
    ...(showReference && input.reference ? [`Ref: ${input.reference}`] : []),
  ];
  for (const line of rightMeta) {
    doc.drawText(line, rightColX, rightY - 8.5, {
      font: 'F1',
      fontSize: 8.5,
      align: 'right',
      maxWidth: rightColWidth,
      colorRgb: [0.3, 0.35, 0.43],
    });
    rightY -= 12;
  }

  doc.y = Math.min(leftY, rightY) - 8;
  doc.setStrokeRgb(0.06, 0.09, 0.16);
  doc.drawLine(doc.marginX, doc.y, doc.marginX + doc.contentWidth, doc.y, 1.0);
  doc.y -= 12;

  // Party and metadata two-column box
  const hasParty = Boolean(input.party);
  const filteredMeta: DocumentPdfMetadataItem[] = [
    ...(showProject && input.projectLabel
      ? [{ label: 'Project', value: input.projectLabel }]
      : []),
    ...(showSite && input.siteLabel ? [{ label: 'Site', value: input.siteLabel }] : []),
    ...(showPlaceOfSupply && input.placeOfSupplyLabel
      ? [{ label: 'Place of supply', value: input.placeOfSupplyLabel }]
      : []),
    ...(showPlaceOfSupply && input.supplyTypeLabel
      ? [{ label: 'Supply type', value: input.supplyTypeLabel }]
      : []),
    ...(input.metadataLines ?? []),
  ];

  if (hasParty || filteredMeta.length > 0) {
    const boxTopY = doc.y;
    let pY = boxTopY - 6;
    let mY = boxTopY - 6;

    if (input.party) {
      doc.drawText(input.party.label ?? 'Party', doc.marginX + 8, pY - 8, {
        font: 'F2',
        fontSize: 8,
        colorRgb: [0.42, 0.47, 0.54],
      });
      pY -= 12;
      for (const wrapped of wrapLines(input.party.name, 'F2', 9.5, leftColWidth - 16)) {
        doc.drawText(wrapped, doc.marginX + 8, pY - 9.5, {
          font: 'F2',
          fontSize: 9.5,
          colorRgb: [0.06, 0.09, 0.16],
        });
        pY -= 12.5;
      }
      const partyLines = [
        ...(input.party.addressLines ?? []).filter((l) => l.trim() !== ''),
        ...(input.party.stateName ? [`State: ${input.party.stateName}`] : []),
        ...(showGstin && input.party.gstin ? [`GSTIN: ${input.party.gstin}`] : []),
        ...(showPan && input.party.pan ? [`PAN: ${input.party.pan}`] : []),
      ];
      for (const line of partyLines) {
        for (const wrapped of wrapLines(line, 'F1', 8.5, leftColWidth - 16)) {
          doc.drawText(wrapped, doc.marginX + 8, pY - 8.5, {
            font: 'F1',
            fontSize: 8.5,
            colorRgb: [0.3, 0.35, 0.43],
          });
          pY -= 11.5;
        }
      }
    }

    const metaX = hasParty ? rightColX : doc.marginX + 8;
    const metaW = hasParty ? rightColWidth - 8 : doc.contentWidth - 16;
    for (const item of filteredMeta) {
      const lineText = `${item.label}: ${item.value}`;
      for (const wrapped of wrapLines(lineText, 'F1', 8.5, metaW)) {
        doc.drawText(wrapped, metaX, mY - 8.5, {
          font: 'F1',
          fontSize: 8.5,
          colorRgb: [0.22, 0.27, 0.35],
        });
        mY -= 12;
      }
    }

    const boxBottomY = Math.min(pY, mY) - 6;
    doc.setStrokeRgb(0.85, 0.88, 0.92);
    doc.strokeRect(doc.marginX, boxBottomY, doc.contentWidth, boxTopY - boxBottomY, 0.6);
    doc.y = boxBottomY - 12;
  }

  if (template?.headerNote?.trim()) {
    for (const line of wrapLines(template.headerNote.trim(), 'F1', 8.5, doc.contentWidth)) {
      doc.ensureSpace(14, drawContinuationHeader);
      doc.drawText(line, doc.marginX, doc.y - 8.5, {
        font: 'F1',
        fontSize: 8.5,
        colorRgb: [0.25, 0.3, 0.38],
      });
      doc.y -= 12;
    }
    doc.y -= 4;
  }

  // Line items table
  renderTableSection(
    doc,
    {
      title: input.tableTitle,
      columns: input.columns,
      rows: input.rows,
      summaryRows: input.tableSummaryRows,
      emptyMessage: 'No line items.',
    },
    {
      fontSize: 8.5,
      headerFontSize: 8.5,
      onRepeatPageHeader: drawContinuationHeader,
    },
  );

  // Summary totals block aligned to the right
  if (input.summaryLines.length > 0) {
    const summaryWidth = Math.min(360, doc.contentWidth);
    const summaryX = doc.marginX + doc.contentWidth - summaryWidth;
    const measuredSummary = input.summaryLines.map((item) => {
      const font: PdfFontKey = item.bold ? 'F2' : 'F1';
      const fontSize = item.bold ? 9 : 8.5;
      const valueWidth = measureTextWidth(pdfSafeText(item.value), font, fontSize);
      const labelColMaxW = Math.max(140, summaryWidth - 28 - valueWidth);
      const wrappedLabel = wrapLines(item.label, font, fontSize, labelColMaxW);
      const lineH = fontSize + 3;
      const height = Math.max(17, wrappedLabel.length * lineH + 6);
      return { item, font, fontSize, wrappedLabel, lineH, height };
    });
    const needed = measuredSummary.reduce((sum, m) => sum + m.height, 0) + 8;
    doc.ensureSpace(needed, drawContinuationHeader);

    const boxTopY = doc.y;
    for (const m of measuredSummary) {
      const rowBottomY = doc.y - m.height;
      if (m.item.bold) {
        doc.setFillRgb(0.94, 0.96, 0.98);
        doc.fillRect(summaryX, rowBottomY, summaryWidth, m.height);
      }
      for (let li = 0; li < m.wrappedLabel.length; li += 1) {
        const baseline = doc.y - 12 - li * m.lineH;
        doc.drawText(m.wrappedLabel[li]!, summaryX + 8, baseline, {
          font: m.font,
          fontSize: m.fontSize,
          colorRgb: [0.06, 0.09, 0.16],
        });
      }
      doc.drawText(m.item.value, summaryX + 8, doc.y - 12, {
        font: m.font,
        fontSize: m.fontSize,
        align: 'right',
        maxWidth: summaryWidth - 16,
        colorRgb: [0.06, 0.09, 0.16],
      });
      doc.setStrokeRgb(0.86, 0.89, 0.93);
      doc.drawLine(summaryX, rowBottomY, summaryX + summaryWidth, rowBottomY, 0.5);
      doc.y = rowBottomY;
    }
    doc.setStrokeRgb(0.8, 0.84, 0.89);
    doc.strokeRect(summaryX, doc.y, summaryWidth, boxTopY - doc.y, 0.7);
    doc.y -= 14;
  }

  for (const extraSection of input.extraSections ?? []) {
    renderTableSection(doc, extraSection, {
      fontSize: 8,
      headerFontSize: 8,
      onRepeatPageHeader: drawContinuationHeader,
    });
  }

  if (showBankDetails && input.company.bankDetails && input.company.bankDetails.length > 0) {
    const bankLines = input.company.bankDetails.flatMap((line) =>
      wrapLines(line, 'F1', 8.5, doc.contentWidth),
    );
    doc.ensureSpace(16 + bankLines.length * 12, drawContinuationHeader);
    doc.drawText('Bank details', doc.marginX, doc.y - 9, {
      font: 'F2',
      fontSize: 8.5,
      colorRgb: [0.35, 0.4, 0.48],
    });
    doc.y -= 13;
    for (const line of bankLines) {
      doc.ensureSpace(12, drawContinuationHeader);
      doc.drawText(line, doc.marginX, doc.y - 8.5, {
        font: 'F1',
        fontSize: 8.5,
        colorRgb: [0.18, 0.22, 0.29],
      });
      doc.y -= 11.5;
    }
    doc.y -= 6;
  }

  if (showNarration && input.narration?.trim()) {
    const lines = wrapLines(input.narration.trim(), 'F1', 8.5, doc.contentWidth);
    doc.ensureSpace(16 + lines.length * 12, drawContinuationHeader);
    doc.drawText('Narration', doc.marginX, doc.y - 9, {
      font: 'F2',
      fontSize: 8.5,
      colorRgb: [0.35, 0.4, 0.48],
    });
    doc.y -= 13;
    for (const line of lines) {
      doc.ensureSpace(12, drawContinuationHeader);
      doc.drawText(line, doc.marginX, doc.y - 8.5, {
        font: 'F1',
        fontSize: 8.5,
        colorRgb: [0.18, 0.22, 0.29],
      });
      doc.y -= 11.5;
    }
    doc.y -= 6;
  }

  if (template?.termsAndConditions?.trim()) {
    const lines = wrapLines(template.termsAndConditions.trim(), 'F1', 8.5, doc.contentWidth);
    doc.ensureSpace(16 + lines.length * 12, drawContinuationHeader);
    doc.drawText('Terms and conditions', doc.marginX, doc.y - 9, {
      font: 'F2',
      fontSize: 8.5,
      colorRgb: [0.35, 0.4, 0.48],
    });
    doc.y -= 13;
    for (const line of lines) {
      doc.ensureSpace(12, drawContinuationHeader);
      doc.drawText(line, doc.marginX, doc.y - 8.5, {
        font: 'F1',
        fontSize: 8.5,
        colorRgb: [0.22, 0.26, 0.33],
      });
      doc.y -= 11.5;
    }
    doc.y -= 6;
  }

  doc.drawFooter(template?.footerNote?.trim() || 'Generated by LedgerWorks');
  return assemblePdf(doc, pdfImage);
}
