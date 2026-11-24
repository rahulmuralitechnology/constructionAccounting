import { describe, expect, it } from 'vitest';
import {
  documentCategoryLabel,
  formatFileSize,
  inspectPdfBytes,
  isPdfDocument,
  isPreviewableDocument,
  isPreviewableImage,
  MAX_DOCUMENT_BYTES,
  resolveDocumentMimeType,
  resolveImageMimeType,
  validateDocumentUpload,
} from './party-document';

describe('validateDocumentUpload', () => {
  const valid = { category: 'contract', fileName: 'Work order.pdf', sizeBytes: 2048 };

  it('accepts a supported file including receipt category', () => {
    expect(validateDocumentUpload(valid)).toEqual({});
    expect(
      validateDocumentUpload({ category: 'receipt', fileName: 'taxi-receipt.jpg', sizeBytes: 512 }),
    ).toEqual({});
    expect(documentCategoryLabel('receipt')).toBe('Receipt');
  });

  it('rejects missing, unsupported and oversized files', () => {
    expect(validateDocumentUpload({ ...valid, sizeBytes: 0 }).file).toBe(
      'Choose a file to upload.',
    );
    expect(validateDocumentUpload({ ...valid, fileName: 'setup.exe' }).file).toMatch(/PDF/);
    expect(validateDocumentUpload({ ...valid, sizeBytes: MAX_DOCUMENT_BYTES + 1 }).file).toBe(
      'The file is larger than 10 MB.',
    );
    expect(validateDocumentUpload({ ...valid, category: 'x' }).category).toBeDefined();
  });
});

describe('formatFileSize', () => {
  it('uses bytes, KB and MB', () => {
    expect(formatFileSize(120)).toBe('120 bytes');
    expect(formatFileSize(850_000)).toBe('830 KB');
    expect(formatFileSize(2_500_000)).toBe('2.4 MB');
  });
});

describe('image and PDF preview helpers', () => {
  it('detects previewable PNG, JPEG and WebP attachments from MIME type or extension', () => {
    expect(resolveImageMimeType({ contentType: 'image/png', fileName: 'receipt.png' })).toBe(
      'image/png',
    );
    expect(
      resolveImageMimeType({ contentType: 'application/octet-stream', fileName: 'site-photo.JPG' }),
    ).toBe('image/jpeg');
    expect(resolveImageMimeType({ contentType: 'image/webp', fileName: 'scan.webp' })).toBe(
      'image/webp',
    );
    expect(isPreviewableImage({ contentType: 'image/png', fileName: 'receipt.png' })).toBe(true);
    expect(isPreviewableImage({ contentType: 'application/pdf', fileName: 'invoice.pdf' })).toBe(
      false,
    );
  });

  it('detects previewable PDFs alongside images via resolveDocumentMimeType and isPreviewableDocument', () => {
    expect(
      resolveDocumentMimeType({ contentType: 'application/pdf', fileName: 'hotel-invoice.pdf' }),
    ).toBe('application/pdf');
    expect(resolveDocumentMimeType({ contentType: '', fileName: 'BILL-OCT.PDF' })).toBe(
      'application/pdf',
    );
    expect(resolveDocumentMimeType({ contentType: 'image/png', fileName: 'taxi.png' })).toBe(
      'image/png',
    );
    expect(
      resolveDocumentMimeType({ contentType: 'text/plain', fileName: 'notes.txt' }),
    ).toBeNull();

    expect(isPdfDocument({ contentType: 'application/pdf', fileName: 'hotel.pdf' })).toBe(true);
    expect(isPdfDocument({ contentType: 'image/jpeg', fileName: 'taxi.jpg' })).toBe(false);

    expect(isPreviewableDocument({ contentType: 'image/webp', fileName: 'meal.webp' })).toBe(true);
    expect(isPreviewableDocument({ contentType: 'application/pdf', fileName: 'hotel.pdf' })).toBe(
      true,
    );
    expect(isPreviewableDocument({ contentType: 'text/csv', fileName: 'export.csv' })).toBe(false);
  });

  it('inspects PDF header and page count', () => {
    const raw =
      '%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R >> endobj\n4 0 obj << /Type /Page /Parent 2 0 R >> endobj\n%%EOF';
    const samplePdf = Uint8Array.from(Array.from(raw, (ch) => ch.charCodeAt(0)));
    expect(inspectPdfBytes(samplePdf)).toEqual({ validPdf: true, pageCount: 2 });
    expect(inspectPdfBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]))).toEqual({
      validPdf: false,
      pageCount: null,
    });
  });
});
