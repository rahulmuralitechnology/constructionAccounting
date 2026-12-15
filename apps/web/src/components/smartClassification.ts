import type {
  DimensionValue,
  Ledger,
  Material,
  ProjectCostCategory,
  TaxCode,
  TdsSectionCode,
  TdsSectionConfig,
} from '@ledgerworks/domain';

export interface SinglePickPurchaseOption {
  id: string;
  label: string;
  costCategory: ProjectCostCategory;
  preferredLedgerNames: readonly string[];
  defaultTaxCode: string;
  defaultTdsSection: TdsSectionCode | null;
}

export const PURCHASE_CLASSIFICATIONS: readonly SinglePickPurchaseOption[] = [
  {
    id: 'materials',
    label: 'Materials & Supplies',
    costCategory: 'material',
    preferredLedgerNames: ['Material Purchases', 'Materials Consumed'],
    defaultTaxCode: 'GST18',
    defaultTdsSection: null,
  },
  {
    id: 'subcontractor',
    label: 'Subcontractor Works',
    costCategory: 'subcontractor',
    preferredLedgerNames: ['Subcontract Charges', 'Subcontractor Charges'],
    defaultTaxCode: 'GST18',
    defaultTdsSection: '194C',
  },
  {
    id: 'labour',
    label: 'Site Labour',
    costCategory: 'labour',
    preferredLedgerNames: ['Site Labour Charges', 'Labour Charges'],
    defaultTaxCode: 'GST0',
    defaultTdsSection: '194C',
  },
  {
    id: 'equipment',
    label: 'Equipment & Machinery Hire',
    costCategory: 'equipment',
    preferredLedgerNames: ['Equipment Hire Charges', 'Equipment Hire'],
    defaultTaxCode: 'GST18',
    defaultTdsSection: '194I',
  },
  {
    id: 'professional',
    label: 'Professional & Consultancy Fees',
    costCategory: 'other',
    preferredLedgerNames: ['Office & Admin Expenses', 'Administrative Expenses'],
    defaultTaxCode: 'GST18',
    defaultTdsSection: '194J',
  },
  {
    id: 'site_expense',
    label: 'Site Expenses',
    costCategory: 'other',
    preferredLedgerNames: ['General Site Expenses', 'Site Expenses'],
    defaultTaxCode: 'GST18',
    defaultTdsSection: null,
  },
  {
    id: 'office_admin',
    label: 'Office & Admin',
    costCategory: 'other',
    preferredLedgerNames: ['Office & Admin Expenses', 'Administrative Expenses'],
    defaultTaxCode: 'GST18',
    defaultTdsSection: null,
  },
  {
    id: 'travel',
    label: 'Travel & Conveyance',
    costCategory: 'travel',
    preferredLedgerNames: ['Staff Travel & Conveyance', 'Employee Costs'],
    defaultTaxCode: 'GST5',
    defaultTdsSection: null,
  },
];

export interface SinglePickInvoiceOption {
  id: string;
  label: string;
  preferredLedgerNames: readonly string[];
  defaultTaxCode: string;
}

export const INVOICE_CLASSIFICATIONS: readonly SinglePickInvoiceOption[] = [
  {
    id: 'contract',
    label: 'Contract / Progress Billing',
    preferredLedgerNames: ['Contract Billing', 'Contract Revenue'],
    defaultTaxCode: 'GST18',
  },
  {
    id: 'other_income',
    label: 'Other Income / Misc',
    preferredLedgerNames: ['Other Income'],
    defaultTaxCode: 'GST18',
  },
];

// function findTaxCodeByCode(taxCodes: readonly TaxCode[], code: string): TaxCode | undefined {
//   const upper = code.toUpperCase();
//   return taxCodes.find((tc) => tc.active && tc.code.toUpperCase() === upper);
// }

export function resolvePurchaseClassification(
  option: SinglePickPurchaseOption,
  ledgers: readonly Ledger[],
  taxCodes: readonly TaxCode[],
  tdsSections: readonly TdsSectionConfig[],
): {
  ledger: Ledger | null;
  costCategory: ProjectCostCategory;
  taxCodeId: string;
  tdsSection: string;
} {
  void taxCodes;
  void tdsSections;
  const expenseLedgers = ledgers.filter((l) => l.nature === 'expense' || l.nature === 'asset');
  let ledger: Ledger | undefined;
  for (const preferred of option.preferredLedgerNames) {
    ledger = expenseLedgers.find(
      (candidate) => candidate.name.toLowerCase() === preferred.toLowerCase(),
    );
    if (ledger) break;
  }
  if (!ledger) {
    ledger = expenseLedgers.find((candidate) => candidate.costCategory === option.costCategory);
  }
  // Tax auto-fill disabled
  // const taxCode =
  //   (ledger?.defaultTaxCodeId
  //     ? taxCodes.find((tc) => tc.active && tc.id === ledger.defaultTaxCodeId)
  //     : undefined) ?? findTaxCodeByCode(taxCodes, option.defaultTaxCode);
  //
  // let tdsSection = '';
  // if (option.defaultTdsSection) {
  //   const activeConfigured = tdsSections.find(
  //     (s) => s.active && s.section.toUpperCase() === option.defaultTdsSection,
  //   );
  //   tdsSection = activeConfigured ? activeConfigured.section : option.defaultTdsSection;
  // }

  return {
    ledger: ledger ?? null,
    costCategory: option.costCategory,
    taxCodeId: '',
    tdsSection: '',
  };
}

export function resolveMaterialClassification(
  material: Material,
  ledgers: readonly Ledger[],
  taxCodes: readonly TaxCode[],
): {
  ledger: Ledger | null;
  costCategory: ProjectCostCategory;
  taxCodeId: string;
} {
  void material;
  void taxCodes;
  const expenseLedgers = ledgers.filter((l) => l.nature === 'expense' || l.nature === 'asset');
  const ledger =
    expenseLedgers.find((l) => l.name.toLowerCase() === 'material purchases') ??
    expenseLedgers.find((l) => l.costCategory === 'material') ??
    null;
  // Tax auto-fill disabled
  // const taxCodeId =
  //   material.defaultTaxCodeId ||
  //   ledger?.defaultTaxCodeId ||
  //   findTaxCodeByCode(taxCodes, 'GST18')?.id ||
  //   '';
  return {
    ledger,
    costCategory: 'material',
    taxCodeId: '',
  };
}

export function resolveInvoiceClassification(
  option: SinglePickInvoiceOption,
  incomeLedgers: readonly Ledger[],
  taxCodes: readonly TaxCode[],
): {
  ledger: Ledger | null;
  taxCodeId: string;
} {
  void taxCodes;
  let ledger: Ledger | undefined;
  for (const preferred of option.preferredLedgerNames) {
    ledger = incomeLedgers.find(
      (candidate) => candidate.name.toLowerCase() === preferred.toLowerCase(),
    );
    if (ledger) break;
  }
  if (!ledger) ledger = incomeLedgers[0];
  // Tax auto-fill disabled
  // const taxCode =
  //   (ledger?.defaultTaxCodeId
  //     ? taxCodes.find((tc) => tc.active && tc.id === ledger.defaultTaxCodeId)
  //     : undefined) ?? findTaxCodeByCode(taxCodes, option.defaultTaxCode);
  return {
    ledger: ledger ?? null,
    taxCodeId: '',
  };
}

export function sitesForProject(
  projectId: string | null | undefined,
  sites: readonly DimensionValue[],
): DimensionValue[] {
  if (!projectId) return [];
  return sites.filter((site) => site.projectId === projectId);
}

/** Hide Site whenever a project has 0 or 1 site; show only when 2+ sites exist or a line already holds one. */
export function shouldShowSiteSelector(
  projectId: string | null | undefined,
  sites: readonly DimensionValue[],
  currentSiteId?: string | null,
): boolean {
  if (currentSiteId) return true;
  if (!projectId) return false;
  return sitesForProject(projectId, sites).length >= 2;
}

export function rememberSupplierDefaults(
  companyId: string,
  supplierId: string,
  defaults: { classificationId?: string; ledgerId?: string },
): void {
  if (!supplierId) return;
  try {
    window.localStorage.setItem(
      `ledgerworks.supplierDefault.${companyId}.${supplierId}`,
      JSON.stringify(defaults),
    );
  } catch {
    // Ignore storage write errors.
  }
}

export function readSupplierDefaults(
  companyId: string,
  supplierId: string,
): { classificationId?: string; ledgerId?: string } | null {
  if (!supplierId) return null;
  try {
    const raw = window.localStorage.getItem(
      `ledgerworks.supplierDefault.${companyId}.${supplierId}`,
    );
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object') {
      return parsed as { classificationId?: string; ledgerId?: string };
    }
  } catch {
    // Ignore storage read errors.
  }
  return null;
}
