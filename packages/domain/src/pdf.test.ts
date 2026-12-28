import { describe, expect, it } from 'vitest';
import { buildTestPng, unwrapZlibStored, wrapZlibStored } from './document-template.test';
import { buildDocumentPdf, buildReportPdf, pdfSafeText } from './pdf';

function bytesToLatin1(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += String.fromCharCode(bytes[i]!);
  }
  return out;
}

/** Validates PDF-1.4 header, EOF marker, object count, and exact xref byte offsets. */
function assertValidPdfStructure(bytes: Uint8Array): { text: string; pageCount: number } {
  const text = bytesToLatin1(bytes);
  expect(text.startsWith('%PDF-1.4\n')).toBe(true);
  expect(text.trimEnd().endsWith('%%EOF')).toBe(true);

  const startxrefMatch = text.match(/startxref\n(\d+)\n%%EOF\s*$/);
  expect(startxrefMatch).not.toBeNull();
  const xrefOffset = Number(startxrefMatch![1]);
  expect(text.slice(xrefOffset, xrefOffset + 5)).toBe('xref\n');

  const xrefSection = text.slice(xrefOffset);
  const headerMatch = xrefSection.match(/^xref\n0 (\d+)\n/);
  expect(headerMatch).not.toBeNull();
  const objCount = Number(headerMatch![1]);

  const lines = xrefSection.split('\n').slice(2, 2 + objCount);
  expect(lines).toHaveLength(objCount);
  expect(lines[0]).toBe('0000000000 65535 f ');

  for (let id = 1; id < objCount; id += 1) {
    const line = lines[id]!;
    expect(line).toMatch(/^\d{10} 00000 n $/);
    const offset = Number(line.slice(0, 10));
    expect(text.slice(offset, offset + `${id} 0 obj\n`.length)).toBe(`${id} 0 obj\n`);
  }

  const pageMatches = text.match(/\/Type \/Page\b/g) ?? [];
  expect(pageMatches.length).toBeGreaterThanOrEqual(1);
  return { text, pageCount: pageMatches.length };
}

/** Minimal valid JPEG byte buffer containing SOI + SOF0 (width=64, height=32, RGB) + EOI. */
function minimalValidJpegBytes(width = 64, height = 32): Uint8Array {
  return Uint8Array.from([
    0xff,
    0xd8, // SOI
    0xff,
    0xc0, // SOF0
    0x00,
    0x11, // length = 17
    0x08, // bits per sample = 8
    (height >> 8) & 0xff,
    height & 0xff,
    (width >> 8) & 0xff,
    width & 0xff,
    0x03, // components = 3 (RGB)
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
    0xd9, // EOI
  ]);
}

describe('pdf generator', () => {
  it('converts unsupported Unicode symbols to clean PDF-safe ASCII', () => {
    expect(pdfSafeText('₹1,00,000.00')).toBe('INR 1,00,000.00');
    expect(pdfSafeText('−₹25,500.00')).toBe('-INR 25,500.00');
    expect(pdfSafeText('Site A → Site B · Phase 1 — Civil — “RCC”')).toBe(
      'Site A -> Site B - Phase 1 - Civil - "RCC"',
    );
  });

  it('builds a valid single-page report PDF with Trial Balance data and exact xref offsets', () => {
    const pdf = buildReportPdf({
      title: 'Trial Balance',
      subtitle: 'FY 2026-27 (01 Apr 2026 to 31 Mar 2027)',
      companyName: 'Sahyadri Infra Private Limited',
      metadataLines: ['Posted vouchers only | Currency: INR'],
      columns: [
        { header: 'Ledger', widthWeight: 2 },
        { header: 'Group', widthWeight: 1.5 },
        { header: 'Opening', align: 'right', widthWeight: 1.2 },
        { header: 'Debit', align: 'right', widthWeight: 1.2 },
        { header: 'Credit', align: 'right', widthWeight: 1.2 },
        { header: 'Closing', align: 'right', widthWeight: 1.2 },
      ],
      rows: [
        [
          'Head Office Cash',
          'Cash-in-Hand',
          '₹1,00,000.00 Dr',
          '₹50,000.00',
          '-',
          '₹1,50,000.00 Dr',
        ],
        [
          'Owner Capital',
          'Capital Account',
          '₹1,00,000.00 Cr',
          '-',
          '₹50,000.00',
          '₹1,50,000.00 Cr',
        ],
      ],
      summaryRows: [
        ['Opening Totals', '', '', '₹1,00,000.00', '₹1,00,000.00', ''],
        ['Transactions Totals', '', '', '₹50,000.00', '₹50,000.00', ''],
      ],
    });

    const { text, pageCount } = assertValidPdfStructure(pdf);
    expect(pageCount).toBe(1);
    expect(text).toContain('Trial Balance');
    expect(text).toContain('Sahyadri Infra Private Limited');
    expect(text).toContain('Head Office Cash');
    expect(text).toContain('INR 1,00,000.00 Dr');
    expect(text).toContain('INR 1,50,000.00 Dr');
    expect(text).toContain('Page 1 of 1');
    expect(text).not.toContain('₹');
  });

  it('paginates long tables across multiple pages, wraps long labels, and repeats headers', () => {
    const manyRows = Array.from({ length: 75 }, (_, i) => [
      `Ledger ${i + 1} with a very long construction project description that wraps across multiple lines in the column`,
      'Indirect Expenses',
      '₹10,000.00',
      '₹10,000.00 Dr',
    ]);

    const pdf = buildReportPdf({
      title: 'Multi-page Ledger Listing',
      companyName: 'Apex Builders Ltd',
      columns: [
        { header: 'Ledger Account', widthWeight: 2.2 },
        { header: 'Group', widthWeight: 1.4 },
        { header: 'Debit', align: 'right', widthWeight: 1.1 },
        { header: 'Closing', align: 'right', widthWeight: 1.1 },
      ],
      rows: manyRows,
      orientation: 'portrait',
    });

    const { text, pageCount } = assertValidPdfStructure(pdf);
    expect(pageCount).toBeGreaterThanOrEqual(2);
    expect(text).toContain(`Page 1 of ${pageCount}`);
    expect(text).toContain(`Page ${pageCount} of ${pageCount}`);
    // Header repeated on continuation pages
    const headerOccurrences = text.match(/\(Ledger Account\) Tj/g) ?? [];
    expect(headerOccurrences.length).toBe(pageCount);
  });

  it('builds a printable document PDF with optional F7.07 template overrides and JPEG logo XObject', () => {
    const jpegBytes = minimalValidJpegBytes(96, 40);
    const pdf = buildDocumentPdf({
      documentType: 'Tax Invoice',
      documentNumber: 'INV-00042',
      company: {
        legalName: 'Deccan Infrastructure Pvt Ltd',
        addressLines: ['42 MG Road', 'Pune - 411001'],
        gstin: '27AAACD1234F1Z5',
        stateName: 'Maharashtra (27)',
      },
      party: {
        label: 'Bill To',
        name: 'Metro Rail Corporation',
        addressLines: ['Station Plaza, Mumbai'],
        gstin: '27AAACM9876E1Z2',
      },
      documentDate: '15 Oct 2026',
      dueDate: '14 Nov 2026',
      statusLabel: 'Posted',
      reference: 'JV/26-27/0012',
      projectLabel: 'PRJ-01 · Elevated Viaduct',
      narration: 'RA Bill #2 for pier foundation works',
      columns: [
        { header: '#', widthWeight: 0.4 },
        { header: 'Description', widthWeight: 2.4 },
        { header: 'Amount', align: 'right', widthWeight: 1.2 },
      ],
      rows: [['1', 'RCC Pile Foundation (M40)', '₹2,50,000.00']],
      summaryLines: [
        { label: 'Amount before GST', value: '₹2,50,000.00' },
        { label: 'CGST (9%)', value: '₹22,500.00' },
        { label: 'SGST (9%)', value: '₹22,500.00' },
        { label: 'Invoice total', value: '₹2,95,000.00', bold: true },
      ],
      template: {
        title: 'Running Account Tax Invoice',
        headerNote: 'Subject to Pune jurisdiction.',
        termsAndConditions: 'Payment within 30 days via RTGS/NEFT.',
        footerNote: 'Deccan Infrastructure - Authorised Signatory',
        showGstin: true,
        showProject: true,
        showNarration: true,
        logoJpegBytes: jpegBytes,
      },
    });

    const { text } = assertValidPdfStructure(pdf);
    expect(text).toContain('Running Account Tax Invoice');
    expect(text).toContain('INV-00042');
    expect(text).toContain('INR 2,50,000.00');
    expect(text).toContain('INR 2,95,000.00');
    expect(text).toContain('Subject to Pune jurisdiction.');
    expect(text).toContain('Payment within 30 days via RTGS/NEFT.');
    expect(text).toContain('Deccan Infrastructure - Authorised Signatory');
    expect(text).toContain('/Subtype /Image');
    expect(text).toContain('/Filter /DCTDecode');
    expect(text).toContain('/Width 96 /Height 40');
    expect(text).toContain('/Im1 Do');
  });

  it('respects template visibility flags showGstin/showProject/showNarration and structured logoName', () => {
    const pdf = buildDocumentPdf({
      documentType: 'Tax Invoice',
      documentNumber: 'INV-00001',
      company: {
        legalName: 'Minimal Co',
        gstin: '27AAACM1234F1Z5',
      },
      party: {
        name: 'Client A',
        gstin: '27AAACC1234F1Z5',
      },
      documentDate: '01 Oct 2026',
      projectLabel: 'Secret Project Name',
      narration: 'Hidden internal narration',
      columns: [
        { header: 'Item', widthWeight: 2 },
        { header: 'Amount', align: 'right', widthWeight: 1 },
      ],
      rows: [['Consulting', '₹10,000.00']],
      summaryLines: [{ label: 'Total', value: '₹10,000.00', bold: true }],
      template: {
        logoName: 'MINIMAL LOGO',
        showGstin: false,
        showProject: false,
        showNarration: false,
      },
    });

    const { text } = assertValidPdfStructure(pdf);
    expect(text).toContain('MINIMAL LOGO');
    expect(text).not.toContain('27AAACM1234F1Z5');
    expect(text).not.toContain('27AAACC1234F1Z5');
    expect(text).not.toContain('Secret Project Name');
    expect(text).not.toContain('Hidden internal narration');
  });

  it('embeds PNG logos as /FlateDecode RGB XObjects and toggles all nine visibility flags', () => {
    const pngBytes = buildTestPng(48, 24, true);
    const pdfShown = buildDocumentPdf({
      documentType: 'Tax Invoice',
      documentNumber: 'INV-00077',
      company: {
        legalName: 'Sahyadri Infra',
        gstin: '27AAACS1234F1Z5',
        pan: 'AAACS1234F',
        bankDetails: ['HDFC Bank | A/C: 502000123456 | IFSC: HDFC0000123'],
      },
      party: {
        name: 'Client Beta',
        gstin: '27AAACB1234F1Z5',
        pan: 'AAACB1234F',
      },
      documentDate: '01 Nov 2026',
      dueDate: '16 Nov 2026',
      reference: 'JV/26-27/0099',
      projectLabel: 'PRJ-02 · Bridge',
      siteLabel: 'North Abutment',
      placeOfSupplyLabel: 'Maharashtra (27)',
      supplyTypeLabel: 'Intra-state (CGST + SGST)',
      narration: 'Detailed engineering narration',
      columns: [
        { header: 'Item', widthWeight: 2 },
        { header: 'Amount', align: 'right', widthWeight: 1 },
      ],
      rows: [['Bridge Piers', '₹1,00,000.00']],
      summaryLines: [{ label: 'Total', value: '₹1,00,000.00', bold: true }],
      template: {
        title: 'CUSTOM INVOICE TITLE',
        logoName: 'sahyadri-logo.png',
        logoContentType: 'image/png',
        logoBytes: pngBytes,
        inflateZlib: unwrapZlibStored,
        deflateZlib: wrapZlibStored,
        termsAndConditions: 'Payment due within 15 days.',
        footerNote: 'Authorised Signatory',
        showGstin: true,
        showPan: true,
        showPlaceOfSupply: true,
        showProject: true,
        showSite: true,
        showNarration: true,
        showReference: true,
        showDueDate: true,
        showBankDetails: true,
      },
    });

    const shown = assertValidPdfStructure(pdfShown);
    expect(shown.text).toContain('CUSTOM INVOICE TITLE');
    expect(shown.text).toContain('/Subtype /Image');
    expect(shown.text).toContain('/Filter /FlateDecode');
    expect(shown.text).toContain('/Width 48 /Height 24');
    expect(shown.text).toContain('/Im1 Do');
    expect(shown.text).toContain('% Logo: sahyadri-logo.png');
    expect(shown.text).toContain('27AAACS1234F1Z5');
    expect(shown.text).toContain('AAACS1234F');
    expect(shown.text).toContain('Maharashtra \\(27\\)');
    expect(shown.text).toContain('PRJ-02 - Bridge');
    expect(shown.text).toContain('North Abutment');
    expect(shown.text).toContain('Detailed engineering narration');
    expect(shown.text).toContain('JV/26-27/0099');
    expect(shown.text).toContain('16 Nov 2026');
    expect(shown.text).toContain('HDFC0000123');
    expect(shown.text).toContain('Payment due within 15 days.');
    expect(shown.text).toContain('Authorised Signatory');

    const pdfHidden = buildDocumentPdf({
      documentType: 'Tax Invoice',
      documentNumber: 'INV-00077',
      company: {
        legalName: 'Sahyadri Infra',
        gstin: '27AAACS1234F1Z5',
        pan: 'AAACS1234F',
        bankDetails: ['HDFC Bank | A/C: 502000123456 | IFSC: HDFC0000123'],
      },
      party: {
        name: 'Client Beta',
        gstin: '27AAACB1234F1Z5',
        pan: 'AAACB1234F',
      },
      documentDate: '01 Nov 2026',
      dueDate: '16 Nov 2026',
      reference: 'JV/26-27/0099',
      projectLabel: 'PRJ-02 · Bridge',
      siteLabel: 'North Abutment',
      placeOfSupplyLabel: 'Maharashtra (27)',
      supplyTypeLabel: 'Intra-state (CGST + SGST)',
      narration: 'Detailed engineering narration',
      columns: [
        { header: 'Item', widthWeight: 2 },
        { header: 'Amount', align: 'right', widthWeight: 1 },
      ],
      rows: [['Bridge Piers', '₹1,00,000.00']],
      summaryLines: [{ label: 'Total', value: '₹1,00,000.00', bold: true }],
      template: {
        showGstin: false,
        showPan: false,
        showPlaceOfSupply: false,
        showProject: false,
        showSite: false,
        showNarration: false,
        showReference: false,
        showDueDate: false,
        showBankDetails: false,
      },
    });

    const hidden = assertValidPdfStructure(pdfHidden);
    expect(hidden.text).not.toContain('27AAACS1234F1Z5');
    expect(hidden.text).not.toContain('27AAACB1234F1Z5');
    expect(hidden.text).not.toContain('AAACS1234F');
    expect(hidden.text).not.toContain('AAACB1234F');
    expect(hidden.text).not.toContain('Place of supply');
    expect(hidden.text).not.toContain('PRJ-02');
    expect(hidden.text).not.toContain('North Abutment');
    expect(hidden.text).not.toContain('Detailed engineering narration');
    expect(hidden.text).not.toContain('JV/26-27/0099');
    expect(hidden.text).not.toContain('16 Nov 2026');
    expect(hidden.text).not.toContain('HDFC0000123');
  });
});
