import { describe, expect, it } from 'vitest';
import { formatFileSize, MAX_DOCUMENT_BYTES, validateDocumentUpload } from './party-document';

describe('validateDocumentUpload', () => {
  const valid = { category: 'contract', fileName: 'Work order.pdf', sizeBytes: 2048 };

  it('accepts a supported file', () => {
    expect(validateDocumentUpload(valid)).toEqual({});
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
