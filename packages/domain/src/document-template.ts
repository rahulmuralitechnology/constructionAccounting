export const DOCUMENT_TEMPLATE_TYPES = [
  'invoice',
  'quotation',
  'purchase_order',
  'voucher',
  'expense_claim',
] as const;

export type DocumentTemplateType = (typeof DOCUMENT_TEMPLATE_TYPES)[number];

export const DOCUMENT_TEMPLATE_TYPE_LABELS: Record<DocumentTemplateType, string> = {
  invoice: 'Invoice',
  quotation: 'Quotation',
  purchase_order: 'Purchase order',
  voucher: 'Voucher',
  expense_claim: 'Expense claim',
};

export function isDocumentTemplateType(value: unknown): value is DocumentTemplateType {
  return (
    typeof value === 'string' &&
    (DOCUMENT_TEMPLATE_TYPES as readonly string[]).includes(value)
  );
}

export function documentTemplateLabel(documentType: DocumentTemplateType): string {
  return DOCUMENT_TEMPLATE_TYPE_LABELS[documentType];
}

export interface DocumentTemplateFields {
  showGstin: boolean;
  showPan: boolean;
  showPlaceOfSupply: boolean;
  showProject: boolean;
  showSite: boolean;
  showNarration: boolean;
  showReference: boolean;
  showDueDate: boolean;
  showBankDetails: boolean;
}

export const DOCUMENT_TEMPLATE_FIELD_OPTIONS: readonly {
  key: keyof DocumentTemplateFields;
  label: string;
  description: string;
}[] = [
  {
    key: 'showGstin',
    label: 'Show GSTIN',
    description: 'Company and party GST registration numbers',
  },
  {
    key: 'showPan',
    label: 'Show PAN',
    description: 'Company and party Permanent Account Numbers',
  },
  {
    key: 'showPlaceOfSupply',
    label: 'Show Place of supply',
    description: 'GST place of supply state and supply type',
  },
  {
    key: 'showProject',
    label: 'Show Project',
    description: 'Linked construction project',
  },
  {
    key: 'showSite',
    label: 'Show Site',
    description: 'Project site dimension',
  },
  {
    key: 'showDueDate',
    label: 'Show Due date',
    description: 'Payment or validity due date',
  },
  {
    key: 'showNarration',
    label: 'Show Narration',
    description: 'Document remarks and narration block',
  },
  {
    key: 'showReference',
    label: 'Show Reference',
    description: 'Linked voucher or reference number',
  },
  {
    key: 'showBankDetails',
    label: 'Show Bank details',
    description: 'Company bank account and IFSC for remittance',
  },
];

export interface DocumentTemplate {
  id: string | null;
  companyId: string;
  documentType: DocumentTemplateType;
  label: string;
  configured: boolean;
  title: string;
  headerNote: string;
  logoFileName: string;
  logoContentType: string;
  logoDataUrl: string | null;
  fields: DocumentTemplateFields;
  termsAndConditions: string;
  footerNote: string;
  updatedAt: string | null;
}

export interface DocumentTemplateInput {
  title: string;
  headerNote: string;
  fields: DocumentTemplateFields;
  termsAndConditions: string;
  footerNote: string;
  logoFileName?: string;
  logoContentType?: string;
  logoBase64?: string;
  clearLogo?: boolean;
}

const DEFAULT_TITLES: Record<DocumentTemplateType, string> = {
  invoice: 'Tax Invoice',
  quotation: 'Quotation',
  purchase_order: 'Purchase Order',
  voucher: 'Accounting Voucher',
  expense_claim: 'Expense Claim',
};

const DEFAULT_TERMS: Record<DocumentTemplateType, string> = {
  invoice: 'Payment due as per agreed contract terms.',
  quotation: 'Quotation valid for 30 days from date of issue. GST extra as applicable.',
  purchase_order:
    'Supply strictly as per PO specifications. Quote PO number on all delivery challans and bills.',
  voucher: '',
  expense_claim: 'Certified that expenses claimed were incurred solely on official duty.',
};

const DEFAULT_FIELDS_BY_TYPE: Record<DocumentTemplateType, DocumentTemplateFields> = {
  invoice: {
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
  quotation: {
    showGstin: true,
    showPan: false,
    showPlaceOfSupply: true,
    showProject: true,
    showSite: true,
    showNarration: true,
    showReference: true,
    showDueDate: true,
    showBankDetails: false,
  },
  purchase_order: {
    showGstin: true,
    showPan: true,
    showPlaceOfSupply: true,
    showProject: true,
    showSite: true,
    showNarration: true,
    showReference: true,
    showDueDate: true,
    showBankDetails: false,
  },
  voucher: {
    showGstin: false,
    showPan: false,
    showPlaceOfSupply: false,
    showProject: true,
    showSite: true,
    showNarration: true,
    showReference: true,
    showDueDate: false,
    showBankDetails: false,
  },
  expense_claim: {
    showGstin: false,
    showPan: false,
    showPlaceOfSupply: false,
    showProject: true,
    showSite: true,
    showNarration: true,
    showReference: true,
    showDueDate: false,
    showBankDetails: false,
  },
};

export function defaultDocumentTemplateFields(
  documentType: DocumentTemplateType,
): DocumentTemplateFields {
  return { ...DEFAULT_FIELDS_BY_TYPE[documentType] };
}

export function mergeDocumentTemplateFields(
  documentType: DocumentTemplateType,
  partial?: Partial<DocumentTemplateFields> | null,
): DocumentTemplateFields {
  const base = defaultDocumentTemplateFields(documentType);
  if (!partial) return base;
  return {
    showGstin: typeof partial.showGstin === 'boolean' ? partial.showGstin : base.showGstin,
    showPan: typeof partial.showPan === 'boolean' ? partial.showPan : base.showPan,
    showPlaceOfSupply:
      typeof partial.showPlaceOfSupply === 'boolean'
        ? partial.showPlaceOfSupply
        : base.showPlaceOfSupply,
    showProject: typeof partial.showProject === 'boolean' ? partial.showProject : base.showProject,
    showSite: typeof partial.showSite === 'boolean' ? partial.showSite : base.showSite,
    showNarration:
      typeof partial.showNarration === 'boolean' ? partial.showNarration : base.showNarration,
    showReference:
      typeof partial.showReference === 'boolean' ? partial.showReference : base.showReference,
    showDueDate: typeof partial.showDueDate === 'boolean' ? partial.showDueDate : base.showDueDate,
    showBankDetails:
      typeof partial.showBankDetails === 'boolean'
        ? partial.showBankDetails
        : base.showBankDetails,
  };
}

export function defaultDocumentTemplate(
  documentType: DocumentTemplateType,
  companyId = '',
): DocumentTemplate {
  return {
    id: null,
    companyId,
    documentType,
    label: documentTemplateLabel(documentType),
    configured: false,
    title: DEFAULT_TITLES[documentType],
    headerNote: '',
    logoFileName: '',
    logoContentType: '',
    logoDataUrl: null,
    fields: defaultDocumentTemplateFields(documentType),
    termsAndConditions: DEFAULT_TERMS[documentType],
    footerNote: 'Generated by LedgerWorks',
    updatedAt: null,
  };
}

export const MAX_LOGO_BYTES = 512 * 1024; // 512 KB
export const ALLOWED_LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export type LogoContentType = (typeof ALLOWED_LOGO_TYPES)[number];
export const LOGO_ACCEPT = 'image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp';

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_LOOKUP = (() => {
  const table = new Int16Array(128).fill(-1);
  for (let i = 0; i < BASE64_CHARS.length; i += 1) {
    table[BASE64_CHARS.charCodeAt(i)] = i;
  }
  return table;
})();

/** Decodes standard RFC-4648 base64 into raw bytes, returning null on invalid input. */
export function decodeBase64Bytes(rawBase64: string): Uint8Array | null {
  const cleaned = rawBase64.replace(/\s+/g, '');
  if (cleaned.length === 0 || cleaned.length % 4 !== 0) return null;
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(cleaned)) return null;

  let padding = 0;
  if (cleaned.endsWith('==')) padding = 2;
  else if (cleaned.endsWith('=')) padding = 1;

  const byteLen = (cleaned.length / 4) * 3 - padding;
  const out = new Uint8Array(byteLen);
  let outPos = 0;

  for (let i = 0; i < cleaned.length; i += 4) {
    const c0 = BASE64_LOOKUP[cleaned.charCodeAt(i)] ?? -1;
    const c1 = BASE64_LOOKUP[cleaned.charCodeAt(i + 1)] ?? -1;
    const c2Char = cleaned[i + 2]!;
    const c3Char = cleaned[i + 3]!;
    const c2 = c2Char === '=' ? 0 : (BASE64_LOOKUP[cleaned.charCodeAt(i + 2)] ?? -1);
    const c3 = c3Char === '=' ? 0 : (BASE64_LOOKUP[cleaned.charCodeAt(i + 3)] ?? -1);
    if (c0 < 0 || c1 < 0 || c2 < 0 || c3 < 0) return null;

    const triple = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    if (outPos < byteLen) out[outPos++] = (triple >> 16) & 0xff;
    if (outPos < byteLen) out[outPos++] = (triple >> 8) & 0xff;
    if (outPos < byteLen) out[outPos++] = triple & 0xff;
  }
  return out;
}

/** Encodes raw bytes as RFC-4648 base64 without Node or DOM dependencies. */
export function encodeBase64Bytes(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i]!;
    const hasB1 = i + 1 < bytes.length;
    const hasB2 = i + 2 < bytes.length;
    const b1 = hasB1 ? bytes[i + 1]! : 0;
    const b2 = hasB2 ? bytes[i + 2]! : 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    out += BASE64_CHARS[(triple >> 18) & 0x3f]!;
    out += BASE64_CHARS[(triple >> 12) & 0x3f]!;
    out += hasB1 ? BASE64_CHARS[(triple >> 6) & 0x3f]! : '=';
    out += hasB2 ? BASE64_CHARS[triple & 0x3f]! : '=';
  }
  return out;
}

export function buildLogoDataUrl(contentType: string, base64: string): string | null {
  const ct = contentType.trim();
  const b64 = base64.trim();
  if (!ct || !b64) return null;
  return `data:${ct};base64,${b64}`;
}

export function parseLogoDataUrl(
  dataUrl: string | null | undefined,
): { contentType: string; bytes: Uint8Array } | null {
  if (!dataUrl) return null;
  const match = /^data:([^;,]+);base64,(.+)$/.exec(dataUrl.trim());
  if (!match) return null;
  const bytes = decodeBase64Bytes(match[2]!);
  if (!bytes || bytes.length === 0) return null;
  return { contentType: match[1]!.toLowerCase(), bytes };
}

export interface PngDimensions {
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
  interlace: number;
}

export function parsePngDimensions(bytes: Uint8Array): PngDimensions | null {
  if (bytes.length < 33) return null;
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < sig.length; i += 1) {
    if (bytes[i] !== sig[i]) return null;
  }
  const chunkLen =
    ((bytes[8]! << 24) | (bytes[9]! << 16) | (bytes[10]! << 8) | bytes[11]!) >>> 0;
  const isIhdr =
    bytes[12] === 0x49 && bytes[13] === 0x48 && bytes[14] === 0x44 && bytes[15] === 0x52;
  if (chunkLen !== 13 || !isIhdr) return null;

  const width =
    ((bytes[16]! << 24) | (bytes[17]! << 16) | (bytes[18]! << 8) | bytes[19]!) >>> 0;
  const height =
    ((bytes[20]! << 24) | (bytes[21]! << 16) | (bytes[22]! << 8) | bytes[23]!) >>> 0;
  const bitDepth = bytes[24]!;
  const colorType = bytes[25]!;
  const compression = bytes[26]!;
  const filter = bytes[27]!;
  const interlace = bytes[28]!;

  if (width === 0 || height === 0 || width > 10_000 || height > 10_000) return null;
  if (compression !== 0 || filter !== 0 || (interlace !== 0 && interlace !== 1)) return null;
  if (![1, 2, 4, 8, 16].includes(bitDepth)) return null;
  if (![0, 2, 3, 4, 6].includes(colorType)) return null;

  return { width, height, bitDepth, colorType, interlace };
}

export interface JpegDimensions {
  width: number;
  height: number;
  colorSpace: '/DeviceGray' | '/DeviceRGB' | '/DeviceCMYK';
}

export function parseJpegDimensions(bytes: Uint8Array): JpegDimensions | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let pos = 2;
  while (pos + 4 < bytes.length) {
    if (bytes[pos] !== 0xff) {
      pos += 1;
      continue;
    }
    while (pos < bytes.length && bytes[pos] === 0xff) pos += 1;
    if (pos >= bytes.length) break;
    const marker = bytes[pos]!;
    pos += 1;
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (pos + 2 > bytes.length) break;
    const segLen = (bytes[pos]! << 8) | bytes[pos + 1]!;
    if (segLen < 2 || pos + segLen > bytes.length) break;

    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof && segLen >= 8) {
      const height = (bytes[pos + 3]! << 8) | bytes[pos + 4]!;
      const width = (bytes[pos + 5]! << 8) | bytes[pos + 6]!;
      const components = bytes[pos + 7]!;
      if (width === 0 || height === 0 || width > 10_000 || height > 10_000) return null;
      if (![1, 3, 4].includes(components)) return null;
      const colorSpace =
        components === 1
          ? '/DeviceGray'
          : components === 4
            ? '/DeviceCMYK'
            : '/DeviceRGB';
      return { width, height, colorSpace };
    }
    pos += segLen;
  }
  return null;
}

export function parseWebpDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 30) return null;
  const isRiff =
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46;
  const isWebp =
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
  if (!isRiff || !isWebp) return null;

  const chunk = String.fromCharCode(bytes[12]!, bytes[13]!, bytes[14]!, bytes[15]!);
  if (chunk === 'VP8 ' && bytes.length >= 30) {
    if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null;
    const width = (bytes[26]! | (bytes[27]! << 8)) & 0x3fff;
    const height = (bytes[28]! | (bytes[29]! << 8)) & 0x3fff;
    if (width > 0 && height > 0 && width <= 10_000 && height <= 10_000) return { width, height };
    return null;
  }
  if (chunk === 'VP8L' && bytes.length >= 25 && bytes[20] === 0x2f) {
    const bits =
      (bytes[21]! | (bytes[22]! << 8) | (bytes[23]! << 16) | (bytes[24]! << 24)) >>> 0;
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    if (width > 0 && height > 0 && width <= 10_000 && height <= 10_000) return { width, height };
    return null;
  }
  if (chunk === 'VP8X' && bytes.length >= 30) {
    const width = (bytes[24]! | (bytes[25]! << 8) | (bytes[26]! << 16)) + 1;
    const height = (bytes[27]! | (bytes[28]! << 8) | (bytes[29]! << 16)) + 1;
    if (width > 0 && height > 0 && width <= 10_000 && height <= 10_000) return { width, height };
    return null;
  }
  return null;
}

export interface ParsedLogoImage {
  contentType: LogoContentType;
  width: number;
  height: number;
  bytes: Uint8Array;
  base64: string;
}

export function parseLogoImage(bytes: Uint8Array): Omit<ParsedLogoImage, 'base64'> | null {
  const png = parsePngDimensions(bytes);
  if (png) {
    return { contentType: 'image/png', width: png.width, height: png.height, bytes };
  }
  const jpeg = parseJpegDimensions(bytes);
  if (jpeg) {
    return { contentType: 'image/jpeg', width: jpeg.width, height: jpeg.height, bytes };
  }
  const webp = parseWebpDimensions(bytes);
  if (webp) {
    return { contentType: 'image/webp', width: webp.width, height: webp.height, bytes };
  }
  return null;
}

export function validateLogoUpload(input: {
  fileName: string;
  contentType?: string;
  dataBase64: string;
}): { ok: true; fileName: string; image: ParsedLogoImage } | { ok: false; error: string } {
  const fileName = input.fileName.trim();
  if (!fileName) {
    return { ok: false, error: 'Choose a logo image file.' };
  }
  if (fileName.length > 200) {
    return { ok: false, error: 'Logo file name must be at most 200 characters.' };
  }

  const bytes = decodeBase64Bytes(input.dataBase64);
  if (!bytes || bytes.length === 0) {
    return { ok: false, error: 'The logo file could not be read.' };
  }
  if (bytes.length > MAX_LOGO_BYTES) {
    return { ok: false, error: 'Logo image must be 512 KB or smaller.' };
  }

  const parsed = parseLogoImage(bytes);
  if (!parsed) {
    return { ok: false, error: 'Upload a valid PNG, JPEG, or WebP logo image.' };
  }

  const declared = (input.contentType ?? '').trim().toLowerCase();
  const normalizedDeclared = declared === 'image/jpg' ? 'image/jpeg' : declared;
  if (
    normalizedDeclared &&
    normalizedDeclared !== 'application/octet-stream' &&
    normalizedDeclared !== parsed.contentType
  ) {
    return {
      ok: false,
      error: `Logo file content (${parsed.contentType}) does not match declared type (${declared}).`,
    };
  }

  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  if (ext) {
    const validExts: Record<LogoContentType, readonly string[]> = {
      'image/png': ['png'],
      'image/jpeg': ['jpg', 'jpeg'],
      'image/webp': ['webp'],
    };
    if (!validExts[parsed.contentType].includes(ext)) {
      return {
        ok: false,
        error: `Logo file extension (.${ext}) does not match image format (${parsed.contentType}).`,
      };
    }
  }

  return {
    ok: true,
    fileName,
    image: {
      ...parsed,
      base64: encodeBase64Bytes(bytes),
    },
  };
}

export type RawDocumentTemplateInput = Partial<Omit<DocumentTemplateInput, 'fields'>> & {
  fields?: Partial<DocumentTemplateFields> | null;
};

export function normalizeDocumentTemplateInput(
  documentType: DocumentTemplateType,
  raw: RawDocumentTemplateInput,
): DocumentTemplateInput {
  return {
    title: (raw.title ?? '').trim(),
    headerNote: (raw.headerNote ?? '').trim(),
    fields: mergeDocumentTemplateFields(documentType, raw.fields),
    termsAndConditions: (raw.termsAndConditions ?? '').trim(),
    footerNote: (raw.footerNote ?? '').trim(),
    logoFileName: raw.logoFileName?.trim(),
    logoContentType: raw.logoContentType?.trim().toLowerCase(),
    logoBase64: raw.logoBase64?.trim(),
    clearLogo: Boolean(raw.clearLogo),
  };
}

export function validateDocumentTemplateInput(
  documentType: DocumentTemplateType,
  rawInput: RawDocumentTemplateInput,
): Record<string, string> {
  const input = normalizeDocumentTemplateInput(documentType, rawInput);
  const errors: Record<string, string> = {};

  if (!input.title) {
    errors.title = 'Enter a document title.';
  } else if (input.title.length > 150) {
    errors.title = 'Document title must be 150 characters or fewer.';
  }

  if (input.headerNote.length > 500) {
    errors.headerNote = 'Header note must be 500 characters or fewer.';
  }

  if (input.termsAndConditions.length > 2500) {
    errors.termsAndConditions = 'Terms and conditions must be 2,500 characters or fewer.';
  }

  if (input.footerNote.length > 250) {
    errors.footerNote = 'Footer note must be 250 characters or fewer.';
  }

  if (!input.clearLogo && input.logoBase64) {
    const logoCheck = validateLogoUpload({
      fileName: input.logoFileName ?? '',
      contentType: input.logoContentType,
      dataBase64: input.logoBase64,
    });
    if (!logoCheck.ok) {
      errors.logo = logoCheck.error;
    }
  }

  return errors;
}

export const DOCUMENT_TEMPLATE_AUDIT_FIELDS = {
  title: 'Document title',
  headerNote: 'Header note',
  logoFileName: 'Logo',
  showGstin: 'Show GSTIN',
  showPan: 'Show PAN',
  showPlaceOfSupply: 'Show Place of supply',
  showProject: 'Show Project',
  showSite: 'Show Site',
  showDueDate: 'Show Due date',
  showNarration: 'Show Narration',
  showReference: 'Show Reference',
  showBankDetails: 'Show Bank details',
  termsAndConditions: 'Terms and conditions',
  footerNote: 'Footer note',
} as const;

export function documentTemplateAuditView(template: DocumentTemplate) {
  const flag = (value: boolean) => (value ? 'Shown' : 'Hidden');
  return {
    title: template.title,
    headerNote: template.headerNote,
    logoFileName: template.logoFileName,
    showGstin: flag(template.fields.showGstin),
    showPan: flag(template.fields.showPan),
    showPlaceOfSupply: flag(template.fields.showPlaceOfSupply),
    showProject: flag(template.fields.showProject),
    showSite: flag(template.fields.showSite),
    showDueDate: flag(template.fields.showDueDate),
    showNarration: flag(template.fields.showNarration),
    showReference: flag(template.fields.showReference),
    showBankDetails: flag(template.fields.showBankDetails),
    termsAndConditions: template.termsAndConditions,
    footerNote: template.footerNote,
  };
}
