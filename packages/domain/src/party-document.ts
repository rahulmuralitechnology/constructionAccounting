export const DOCUMENT_CATEGORIES = [
  { value: 'contract', label: 'Contract' },
  { value: 'tax_certificate', label: 'Tax certificate' },
  { value: 'bank_details', label: 'Bank details' },
  { value: 'invoice', label: 'Invoice copy' },
  { value: 'other', label: 'Other' },
] as const;

export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number]['value'];

export const documentCategoryLabel = (category: DocumentCategory) =>
  DOCUMENT_CATEGORIES.find((option) => option.value === category)?.label ?? category;

export const isDocumentCategory = (value: unknown): value is DocumentCategory =>
  DOCUMENT_CATEGORIES.some((option) => option.value === value);

export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;

/** File types accepted for supporting documents, by extension. */
export const DOCUMENT_EXTENSIONS = [
  'pdf',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'csv',
  'txt',
] as const;

export interface DocumentUpload {
  category: DocumentCategory;
  fileName: string;
  contentType: string;
  /** File contents, base64 encoded. */
  dataBase64: string;
}

export interface StoredDocument {
  id: string;
  category: DocumentCategory;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uploadedBy: string;
  uploadedAt: string;
}

export interface DocumentContent {
  fileName: string;
  contentType: string;
  dataBase64: string;
}

/** Problems with an upload, keyed by field; `file` covers the name, type and size. */
export function validateDocumentUpload(input: {
  category: string;
  fileName: string;
  sizeBytes: number;
}): Partial<Record<'category' | 'file', string>> {
  const errors: Partial<Record<'category' | 'file', string>> = {};
  if (!isDocumentCategory(input.category))
    errors.category = 'Choose what kind of document this is.';
  const extension = input.fileName.split('.').pop()?.toLowerCase() ?? '';
  if (!input.fileName.trim() || input.sizeBytes <= 0) {
    errors.file = 'Choose a file to upload.';
  } else if (input.fileName.length > 200) {
    errors.file = 'The file name is too long. Rename it to at most 200 characters.';
  } else if (!(DOCUMENT_EXTENSIONS as readonly string[]).includes(extension)) {
    errors.file = 'Upload a PDF, image, Word, Excel, CSV or text file.';
  } else if (input.sizeBytes > MAX_DOCUMENT_BYTES) {
    errors.file = 'The file is larger than 10 MB.';
  }
  return errors;
}

/** "2.4 MB", "830 KB", "120 bytes". */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
