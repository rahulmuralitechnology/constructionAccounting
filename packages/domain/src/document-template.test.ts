import { describe, expect, it } from 'vitest';
import { diffRecords } from './audit';
import {
  ALLOWED_LOGO_TYPES,
  DOCUMENT_TEMPLATE_AUDIT_FIELDS,
  DOCUMENT_TEMPLATE_TYPES,
  MAX_LOGO_BYTES,
  buildLogoDataUrl,
  decodeBase64Bytes,
  defaultDocumentTemplate,
  documentTemplateAuditView,
  encodeBase64Bytes,
  isDocumentTemplateType,
  mergeDocumentTemplateFields,
  parseJpegDimensions,
  parseLogoDataUrl,
  parsePngDimensions,
  parseWebpDimensions,
  validateDocumentTemplateInput,
  validateLogoUpload,
} from './document-template';
import { crc32, encodeUtf8 } from './spreadsheet';

/** Pure-TS RFC 1950 zlib stored-block wrapper for unit testing PNG chunks without Node imports. */
export function wrapZlibStored(raw: Uint8Array): Uint8Array {
  // Adler-32
  let a = 1;
  let b = 0;
  for (let i = 0; i < raw.length; i += 1) {
    a = (a + raw[i]!) % 65521;
    b = (b + a) % 65521;
  }
  const adler = ((b << 16) | a) >>> 0;

  const len = raw.length;
  const nlen = ~len & 0xffff;
  const out = new Uint8Array(2 + 5 + len + 4);
  out[0] = 0x78; // CMF
  out[1] = 0x01; // FLG
  out[2] = 0x01; // BFINAL=1, BTYPE=00 (stored)
  out[3] = len & 0xff;
  out[4] = (len >>> 8) & 0xff;
  out[5] = nlen & 0xff;
  out[6] = (nlen >>> 8) & 0xff;
  out.set(raw, 7);
  const tail = 7 + len;
  out[tail] = (adler >>> 24) & 0xff;
  out[tail + 1] = (adler >>> 16) & 0xff;
  out[tail + 2] = (adler >>> 8) & 0xff;
  out[tail + 3] = adler & 0xff;
  return out;
}

export function unwrapZlibStored(zlibBytes: Uint8Array): Uint8Array {
  const len = zlibBytes[3]! | (zlibBytes[4]! << 8);
  return zlibBytes.subarray(7, 7 + len);
}

/** Builds a valid PNG image buffer with real CRC-32 and zlib-wrapped IDAT. */
export function buildTestPng(width = 4, height = 4, rgba = true): Uint8Array {
  const bpp = rgba ? 4 : 3;
  const stride = width * bpp;
  const raw = new Uint8Array(height * (1 + stride));
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (1 + stride);
    raw[rowStart] = 0; // filter None
    for (let x = 0; x < width; x += 1) {
      const px = rowStart + 1 + x * bpp;
      raw[px] = 245;
      raw[px + 1] = 158;
      raw[px + 2] = 11;
      if (rgba) raw[px + 3] = 255;
    }
  }

  const chunk = (type: string, data: Uint8Array): Uint8Array => {
    const out = new Uint8Array(12 + data.length);
    const len = data.length;
    out[0] = (len >>> 24) & 0xff;
    out[1] = (len >>> 16) & 0xff;
    out[2] = (len >>> 8) & 0xff;
    out[3] = len & 0xff;
    for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    const crcInput = out.subarray(4, 8 + data.length);
    const crc = crc32(crcInput);
    const crcPos = 8 + data.length;
    out[crcPos] = (crc >>> 24) & 0xff;
    out[crcPos + 1] = (crc >>> 16) & 0xff;
    out[crcPos + 2] = (crc >>> 8) & 0xff;
    out[crcPos + 3] = crc & 0xff;
    return out;
  };

  const ihdr = new Uint8Array(13);
  ihdr[0] = (width >>> 24) & 0xff;
  ihdr[1] = (width >>> 16) & 0xff;
  ihdr[2] = (width >>> 8) & 0xff;
  ihdr[3] = width & 0xff;
  ihdr[4] = (height >>> 24) & 0xff;
  ihdr[5] = (height >>> 16) & 0xff;
  ihdr[6] = (height >>> 8) & 0xff;
  ihdr[7] = height & 0xff;
  ihdr[8] = 8; // bit depth
  ihdr[9] = rgba ? 6 : 2; // RGBA or RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idatData = wrapZlibStored(raw);
  const sig = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrChunk = chunk('IHDR', ihdr);
  const idatChunk = chunk('IDAT', idatData);
  const iendChunk = chunk('IEND', new Uint8Array(0));

  const out = new Uint8Array(sig.length + ihdrChunk.length + idatChunk.length + iendChunk.length);
  let pos = 0;
  for (const part of [sig, ihdrChunk, idatChunk, iendChunk]) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

function buildMinimalJpeg(width = 80, height = 32): Uint8Array {
  return Uint8Array.from([
    0xff,
    0xd8,
    0xff,
    0xc0,
    0x00,
    0x11,
    0x08,
    (height >> 8) & 0xff,
    height & 0xff,
    (width >> 8) & 0xff,
    width & 0xff,
    0x03,
    0x01,
    0x11,
    0x00,
    0x02,
    0x11,
    0x00,
    0x03,
    0x11,
    0x00,
    0xff,
    0xd9,
  ]);
}

function buildMinimalWebp(width = 48, height = 24): Uint8Array {
  const bytes = new Uint8Array(30);
  bytes.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  bytes.set([22, 0, 0, 0], 4);
  bytes.set([0x57, 0x45, 0x42, 0x50], 8); // WEBP
  bytes.set([0x56, 0x50, 0x38, 0x20], 12); // 'VP8 '
  bytes.set([10, 0, 0, 0], 16);
  bytes[23] = 0x9d;
  bytes[24] = 0x01;
  bytes[25] = 0x2a;
  bytes[26] = width & 0xff;
  bytes[27] = (width >> 8) & 0x3f;
  bytes[28] = height & 0xff;
  bytes[29] = (height >> 8) & 0x3f;
  return bytes;
}

describe('document-template domain helpers', () => {
  it('exposes all five configurable document types with sensible defaults', () => {
    expect(DOCUMENT_TEMPLATE_TYPES).toEqual([
      'invoice',
      'quotation',
      'purchase_order',
      'voucher',
      'expense_claim',
    ]);
    expect(isDocumentTemplateType('invoice')).toBe(true);
    expect(isDocumentTemplateType('bill')).toBe(false);

    const inv = defaultDocumentTemplate('invoice', 'co-1');
    expect(inv.title).toBe('Invoice');
    expect(inv.fields.showGstin).toBe(false);
    expect(inv.fields.showProject).toBe(true);
    expect(inv.fields.showNarration).toBe(true);
    expect(inv.fields.showDueDate).toBe(true);
    expect(inv.termsAndConditions.length).toBeGreaterThan(0);

    const voucher = defaultDocumentTemplate('voucher', 'co-1');
    expect(voucher.title).toBe('Accounting Voucher');
    expect(voucher.fields.showGstin).toBe(false);
    expect(voucher.fields.showNarration).toBe(true);

    const po = defaultDocumentTemplate('purchase_order', 'co-1');
    expect(po.title).toBe('Purchase Order');

    const quote = defaultDocumentTemplate('quotation', 'co-1');
    expect(quote.title).toBe('Quotation');

    const claim = defaultDocumentTemplate('expense_claim', 'co-1');
    expect(claim.title).toBe('Expense Claim');
  });

  it('merges partial field toggles onto type defaults', () => {
    const merged = mergeDocumentTemplateFields('invoice', {
      showNarration: false,
      showBankDetails: false,
    });
    expect(merged.showGstin).toBe(false);
    expect(merged.showNarration).toBe(false);
    expect(merged.showBankDetails).toBe(false);
  });

  it('round-trips base64 and data URL helpers', () => {
    const sample = Uint8Array.from([0, 1, 2, 127, 128, 254, 255]);
    const b64 = encodeBase64Bytes(sample);
    expect(decodeBase64Bytes(b64)).toEqual(sample);
    expect(decodeBase64Bytes('not*valid!base64')).toBeNull();

    const url = buildLogoDataUrl('image/png', b64);
    expect(url).toBe(`data:image/png;base64,${b64}`);
    const parsed = parseLogoDataUrl(url);
    expect(parsed?.contentType).toBe('image/png');
    expect(parsed?.bytes).toEqual(sample);
  });

  it('parses PNG, JPEG, and WebP dimensions accurately', () => {
    const png = buildTestPng(120, 48, true);
    expect(parsePngDimensions(png)).toEqual({
      width: 120,
      height: 48,
      bitDepth: 8,
      colorType: 6,
      interlace: 0,
    });

    const jpeg = buildMinimalJpeg(96, 40);
    expect(parseJpegDimensions(jpeg)).toEqual({
      width: 96,
      height: 40,
      colorSpace: '/DeviceRGB',
    });

    const webp = buildMinimalWebp(64, 30);
    expect(parseWebpDimensions(webp)).toEqual({ width: 64, height: 30 });
  });

  it('validates uploaded logos and rejects spoofed or oversized files', () => {
    expect(ALLOWED_LOGO_TYPES).toEqual(['image/png', 'image/jpeg', 'image/webp']);
    const png = buildTestPng(64, 32, true);
    const okPng = validateLogoUpload({
      fileName: 'company-logo.png',
      contentType: 'image/png',
      dataBase64: encodeBase64Bytes(png),
    });
    expect(okPng.ok).toBe(true);
    if (okPng.ok) {
      expect(okPng.image.contentType).toBe('image/png');
      expect(okPng.image.width).toBe(64);
      expect(okPng.image.height).toBe(32);
    }

    const jpeg = buildMinimalJpeg(80, 32);
    const okJpeg = validateLogoUpload({
      fileName: 'brand.jpg',
      contentType: 'image/jpeg',
      dataBase64: encodeBase64Bytes(jpeg),
    });
    expect(okJpeg.ok).toBe(true);

    // Extension mismatch
    const mismatch = validateLogoUpload({
      fileName: 'brand.png',
      contentType: 'image/jpeg',
      dataBase64: encodeBase64Bytes(jpeg),
    });
    expect(mismatch.ok).toBe(false);

    // Spoofed non-image bytes
    const spoofed = validateLogoUpload({
      fileName: 'evil.png',
      contentType: 'image/png',
      dataBase64: encodeBase64Bytes(encodeUtf8('<script>alert(1)</script>')),
    });
    expect(spoofed.ok).toBe(false);

    // Oversized > 512 KB
    const oversized = new Uint8Array(MAX_LOGO_BYTES + 64);
    oversized.set(png, 0);
    const tooBig = validateLogoUpload({
      fileName: 'huge.png',
      contentType: 'image/png',
      dataBase64: encodeBase64Bytes(oversized),
    });
    expect(tooBig.ok).toBe(false);
  });

  it('validates template inputs and produces readable audit diffs', () => {
    const bad = validateDocumentTemplateInput('invoice', {
      title: '   ',
      headerNote: '',
      termsAndConditions: '',
      footerNote: '',
      fields: mergeDocumentTemplateFields('invoice'),
    });
    expect(bad.title).toBeDefined();

    const before = defaultDocumentTemplate('invoice', 'co-1');
    const after = {
      ...before,
      title: 'TAX INVOICE · SAHYADRI',
      logoFileName: 'sahyadri.png',
      fields: { ...before.fields, showNarration: false },
      termsAndConditions: 'Payment due within 15 days.',
    };
    const changes = diffRecords(
      documentTemplateAuditView(before),
      documentTemplateAuditView(after),
      DOCUMENT_TEMPLATE_AUDIT_FIELDS,
    );
    expect(changes.map((c) => c.field)).toEqual([
      'title',
      'logoFileName',
      'showNarration',
      'termsAndConditions',
    ]);
  });
});
