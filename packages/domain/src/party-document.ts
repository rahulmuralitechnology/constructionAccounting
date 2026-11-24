export const DOCUMENT_CATEGORIES = [
  { value: 'contract', label: 'Contract' },
  { value: 'tax_certificate', label: 'Tax certificate' },
  { value: 'bank_details', label: 'Bank details' },
  { value: 'invoice', label: 'Invoice copy' },
  { value: 'receipt', label: 'Receipt' },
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

export type DocumentUploadState = 'queued' | 'uploading' | 'failed' | 'synced';

export interface StoredDocument {
  id: string;
  category: DocumentCategory;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uploadedBy: string;
  uploadedAt: string;
  uploadState?: DocumentUploadState;
  uploadError?: string | null;
}

export const PREVIEWABLE_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export type PreviewableImageType = (typeof PREVIEWABLE_IMAGE_TYPES)[number];

export const PREVIEWABLE_DOCUMENT_TYPES = [...PREVIEWABLE_IMAGE_TYPES, 'application/pdf'] as const;
export type PreviewableDocumentType = (typeof PREVIEWABLE_DOCUMENT_TYPES)[number];

/** Extensions accepted for receipt photo/PDF pickers. */
export const RECEIPT_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'pdf'] as const;

/** HTML file-input `accept` value for receipt photos and PDFs. */
export const RECEIPT_ACCEPT =
  'image/png,image/jpeg,image/webp,application/pdf,.png,.jpg,.jpeg,.webp,.pdf';

/** Resolves the image MIME type when a stored document is a previewable photo/image, or null. */
export function resolveImageMimeType(
  doc: Pick<StoredDocument, 'contentType' | 'fileName'>,
): PreviewableImageType | null {
  const normalized = doc.contentType.trim().toLowerCase();
  if (normalized === 'image/png') return 'image/png';
  if (normalized === 'image/jpeg' || normalized === 'image/jpg') return 'image/jpeg';
  if (normalized === 'image/webp') return 'image/webp';
  const ext = doc.fileName.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'png') return 'image/png';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'webp') return 'image/webp';
  return null;
}

export function isPreviewableImage(doc: Pick<StoredDocument, 'contentType' | 'fileName'>): boolean {
  return resolveImageMimeType(doc) !== null;
}

/** Resolves the canonical MIME type when a document is a previewable image or PDF, or null. */
export function resolveDocumentMimeType(
  doc: Pick<StoredDocument, 'contentType' | 'fileName'>,
): PreviewableDocumentType | null {
  const imageMime = resolveImageMimeType(doc);
  if (imageMime) return imageMime;
  const normalized = doc.contentType.trim().toLowerCase();
  if (normalized === 'application/pdf') return 'application/pdf';
  const ext = doc.fileName.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'pdf') return 'application/pdf';
  return null;
}

export function isPdfDocument(doc: Pick<StoredDocument, 'contentType' | 'fileName'>): boolean {
  return resolveDocumentMimeType(doc) === 'application/pdf';
}

export function isPreviewableDocument(
  doc: Pick<StoredDocument, 'contentType' | 'fileName'>,
): boolean {
  return resolveDocumentMimeType(doc) !== null;
}

export interface PdfInspection {
  validPdf: boolean;
  pageCount: number | null;
}

function decodeLatin1(bytes: Uint8Array, maxBytes?: number): string {
  const limit = maxBytes !== undefined ? Math.min(bytes.length, maxBytes) : bytes.length;
  const chunkSize = 8192;
  let out = '';
  for (let offset = 0; offset < limit; offset += chunkSize) {
    const slice = bytes.subarray(offset, Math.min(offset + chunkSize, limit));
    let part = '';
    for (let i = 0; i < slice.length; i += 1) {
      part += String.fromCharCode(slice[i]!);
    }
    out += part;
  }
  return out;
}

/** Inspects raw PDF bytes for the `%PDF-` signature and approximate page count. */
export function inspectPdfBytes(bytes: Uint8Array): PdfInspection {
  if (bytes.length < 5) {
    return { validPdf: false, pageCount: null };
  }
  const head = decodeLatin1(bytes, 1024);
  if (!head.includes('%PDF-')) {
    return { validPdf: false, pageCount: null };
  }
  const text = decodeLatin1(bytes);
  const pageMatches = text.match(/\/Type\s*\/Page\b(?!s)/g);
  if (pageMatches && pageMatches.length > 0) {
    return { validPdf: true, pageCount: pageMatches.length };
  }
  const countMatches = [...text.matchAll(/\/Type\s*\/Pages\b[\s\S]{0,200}?\/Count\s+(\d+)/g)];
  if (countMatches.length > 0) {
    const maxCount = Math.max(...countMatches.map((match) => Number.parseInt(match[1]!, 10)));
    if (Number.isFinite(maxCount) && maxCount > 0) {
      return { validPdf: true, pageCount: maxCount };
    }
  }
  return { validPdf: true, pageCount: null };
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
