import { deflateSync, inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  buildLogoDataUrl,
  crc32,
  defaultDocumentTemplate,
  documentTemplateToPdfTemplate,
  encodeBase64Bytes,
  invoiceToDocumentPdf,
  type Invoice,
} from '@ledgerworks/domain';

function buildRealCompressedPng(width = 12, height = 8): Uint8Array {
  const stride = width * 4;
  const raw = new Uint8Array(height * (1 + stride));
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (1 + stride);
    raw[rowStart] = 1; // Sub filter to exercise unfiltering on real PNGs
    for (let x = 0; x < width; x += 1) {
      const px = rowStart + 1 + x * 4;
      raw[px] = x === 0 ? 30 : 0;
      raw[px + 1] = x === 0 ? 120 : 0;
      raw[px + 2] = x === 0 ? 200 : 0;
      raw[px + 3] = x === 0 ? 255 : 0;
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
    const crc = crc32(out.subarray(4, 8 + data.length));
    const tail = 8 + data.length;
    out[tail] = (crc >>> 24) & 0xff;
    out[tail + 1] = (crc >>> 16) & 0xff;
    out[tail + 2] = (crc >>> 8) & 0xff;
    out[tail + 3] = crc & 0xff;
    return out;
  };
  const ihdr = new Uint8Array(13);
  ihdr[3] = width;
  ihdr[7] = height;
  ihdr[8] = 8;
  ihdr[9] = 6;
  const sig = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrChunk = chunk('IHDR', ihdr);
  const idatChunk = chunk('IDAT', new Uint8Array(deflateSync(raw)));
  const iendChunk = chunk('IEND', new Uint8Array(0));
  const out = new Uint8Array(sig.length + ihdrChunk.length + idatChunk.length + iendChunk.length);
  let pos = 0;
  for (const part of [sig, ihdrChunk, idatChunk, iendChunk]) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

describe('server document template PDF integration', () => {
  it('[NFR-002] [evidence:unit_test] embeds real zlib-compressed filtered PNG logos using node:zlib', () => {
    const png = buildRealCompressedPng(16, 10);
    const base = defaultDocumentTemplate('invoice', 'co-1');
    const template = {
      ...base,
      configured: true,
      title: 'TAX INVOICE · SAHYADRI',
      logoFileName: 'sahyadri.png',
      logoContentType: 'image/png',
      logoDataUrl: buildLogoDataUrl('image/png', encodeBase64Bytes(png)),
      fields: { ...base.fields, showNarration: false },
      termsAndConditions: 'Payment due within 15 days.',
      footerNote: 'Authorised Signatory',
    };

    const invoice: Invoice = {
      id: 'inv-1',
      invoiceNumber: 'INV-00001',
      partyId: 'party-1',
      partyName: 'CUS-01 · Metro Rail',
      customerGstin: '27AAACM9876E1Z2',
      companyGstin: '27AAACS1234F1Z5',
      placeOfSupply: '27',
      interState: false,
      invoiceDate: '2026-10-15',
      dueDate: '2026-11-14',
      projectId: 'p-1',
      projectName: 'PRJ-01 · Metro Pier',
      siteId: null,
      siteName: null,
      status: 'posted',
      narration: 'Should be hidden by template',
      retentionRateBp: 0,
      retentionReleaseDate: null,
      retentionLedgerId: null,
      retentionLedgerName: null,
      subtotalPaise: 10_000_000,
      cgstPaise: 900_000,
      sgstPaise: 900_000,
      igstPaise: 0,
      taxPaise: 1_800_000,
      totalPaise: 11_800_000,
      retentionPaise: 0,
      retentionReleasedPaise: 0,
      receivedPaise: 0,
      creditNotePaise: 0,
      nettedPaise: 0,
      lines: [
        {
          lineNo: 1,
          description: 'Pier cap casting',
          ledgerId: 'l-1',
          ledgerName: 'Contract Revenue',
          quantityMilli: 1000,
          ratePaise: 10_000_000,
          taxRate: 18,
          amountPaise: 10_000_000,
          taxPaise: 1_800_000,
        },
      ],
      createdAt: '2026-10-15T00:00:00Z',
      voucher: { id: 'v-1', number: 'JV/26-27/0001' },
      receipts: [],
      creditNotes: [],
      retentionReleases: [],
      nettings: [],
    };

    const file = invoiceToDocumentPdf(
      invoice,
      {
        code: 'SAHYADRI',
        legalName: 'Sahyadri Infra Pvt Ltd',
        gstin: '27AAACS1234F1Z5',
        bankDetails: ['HDFC Bank | A/C: 502000123456 | IFSC: HDFC0000123'],
      },
      {
        template: documentTemplateToPdfTemplate(template, {
          inflateZlib: inflateSync,
          deflateZlib: deflateSync,
        }),
      },
    );

    const text = Buffer.from(file.bytes).toString('latin1');
    expect(text.startsWith('%PDF-1.4\n')).toBe(true);
    expect(text).toContain('TAX INVOICE - SAHYADRI');
    expect(text).toContain('/Subtype /Image');
    expect(text).toContain('/Filter /FlateDecode');
    expect(text).toContain('/Width 16 /Height 10');
    expect(text).toContain('/Im1 Do');
    expect(text).toContain('% Logo: sahyadri.png');
    expect(text).toContain('Payment due within 15 days.');
    expect(text).toContain('Authorised Signatory');
    expect(text).not.toContain('Should be hidden by template');
  });
});
