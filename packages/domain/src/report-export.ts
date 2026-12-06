import { ADVANCE_STATUS_LABELS } from './advance';
import {
  AGEING_BUCKET_LABELS,
  type AgeingReport,
  type AgeingSection,
} from './ageing';
import type { BalanceSheet, BalanceSheetSection } from './balance-sheet';
import {
  BILL_STATUS_LABELS,
  billNetPayable,
  DEDUCTION_KINDS,
  formatQuantity,
  formatTdsRate,
  tdsSectionLabel,
  type Bill,
} from './bill';
import type { CompanyCashFlowReport, CashFlowSection } from './cash-flow';
import { formatCpRate, type ClientBill } from './client-statement';
import {
  CLAIM_LINE_TYPE_LABELS,
  CLAIM_METHOD_LABELS,
  CLAIM_STATUS_LABELS,
  claimEmployeeLabel,
  claimRouteLabel,
  type ExpenseClaim,
} from './claim';
import type { Company, CompanySummary } from './company';
import {
  parseLogoDataUrl,
  type DocumentTemplate,
  type DocumentTemplateType,
} from './document-template';
import { OFFICE_EXPENSE_STATUS_LABELS } from './expense';
import {
  REIMBURSEMENT_ROW_STATUS_LABELS,
  type ExpenseReport,
} from './expense-report';
import { formatIsoDate, type IsoDate } from './financial-year';
import { resolveStoredGstSplit } from './gst';
import { stateName } from './india';
import { formatRetentionRate, INVOICE_STATUS_LABELS, invoiceNetReceivable, type Invoice } from './invoice';
import { natureLabel, type Ledger, type LedgerStatement } from './ledger';
import { formatPaise } from './money';
import { trialBalanceTotals, type TrialBalance } from './opening-balance';
import { partyLabel, partyTypeLabel, type Party } from './party';
import { describeDue } from './payables';
import {
  buildDocumentPdf,
  buildReportPdf,
  pdfSafeText,
  type DocumentPdfCompany,
  type DocumentPdfMetadataItem,
  type DocumentPdfParty,
  type DocumentPdfSummaryLine,
  type DocumentPdfTemplate,
  type PdfOrientation,
  type PdfReportSection,
  type PdfTableColumn,
} from './pdf';
import { netLabel, type ProfitLoss, type ProfitLossSection } from './profit-loss';
import { formatBillingMarkupRate, PROJECT_COST_CATEGORIES } from './project';
import { PROJECT_COST_SOURCE_LABELS } from './project-cost';
import { INVOICE_BILLING_MODE_LABELS, type ProjectReportPack } from './project-report';
import {
  buildXlsx,
  encodeUtf8,
  serializeCsv,
  type SpreadsheetCell,
  type XlsxSheetInput,
} from './spreadsheet';
import { formatTaxRateBp } from './tax-code';
import { formatBalance, VOUCHER_STATUS_LABELS, voucherTotals, voucherTypeLabel, type Voucher } from './voucher';

export const EXPORTABLE_REPORT_KINDS = [
  'trial-balance',
  'profit-and-loss',
  'balance-sheet',
  'general-ledger',
  'ageing',
  'expense-reports',
  'project-reports',
  'cash-flow',
] as const;

export type ExportableReportKind = (typeof EXPORTABLE_REPORT_KINDS)[number];

export const REPORT_EXPORT_FORMATS = ['csv', 'xlsx', 'pdf'] as const;
export type ReportExportFormat = (typeof REPORT_EXPORT_FORMATS)[number];

export const PRINTABLE_DOCUMENT_TYPES = ['invoice', 'bill', 'voucher', 'claim'] as const;
export type PrintableDocumentType = (typeof PRINTABLE_DOCUMENT_TYPES)[number];

export interface ExportFilePayload {
  filename: string;
  contentType: string;
  bytes: Uint8Array;
}

export interface ReportExportSheet {
  name: string;
  title?: string;
  columns: readonly PdfTableColumn[];
  csvRows: readonly (readonly SpreadsheetCell[])[];
  xlsxRows: readonly (readonly SpreadsheetCell[])[];
  pdfRows: readonly (readonly string[])[];
  pdfSummaryRows?: readonly (readonly string[])[];
  emptyMessage?: string;
}

export interface ReportExportTableModel {
  kind: ExportableReportKind;
  filenameBase: string;
  title: string;
  subtitle: string;
  companyName: string;
  metadataLines: readonly string[];
  orientation?: PdfOrientation;
  sheets: readonly ReportExportSheet[];
}

export type ReportExportPayload =
  | { kind: 'trial-balance'; company: Pick<CompanySummary, 'code' | 'legalName'>; report: TrialBalance }
  | { kind: 'profit-and-loss'; company: Pick<CompanySummary, 'code' | 'legalName'>; report: ProfitLoss }
  | { kind: 'balance-sheet'; company: Pick<CompanySummary, 'code' | 'legalName'>; report: BalanceSheet }
  | {
      kind: 'general-ledger';
      company: Pick<CompanySummary, 'code' | 'legalName'>;
      ledger: Pick<Ledger, 'id' | 'name' | 'nature'>;
      statement: LedgerStatement;
    }
  | { kind: 'ageing'; company: Pick<CompanySummary, 'code' | 'legalName'>; report: AgeingReport }
  | { kind: 'expense-reports'; company: Pick<CompanySummary, 'code' | 'legalName'>; report: ExpenseReport }
  | { kind: 'project-reports'; company: Pick<CompanySummary, 'code' | 'legalName'>; report: ProjectReportPack }
  | { kind: 'cash-flow'; company: Pick<CompanySummary, 'code' | 'legalName'>; report: CompanyCashFlowReport };

const MIME_BY_FORMAT: Record<ReportExportFormat, string> = {
  csv: 'text/csv; charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
};

const safeSegment = (value: string, fallback = 'export'): string =>
  value.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || fallback;

const rupeesCsv = (paise: number): string => (paise / 100).toFixed(2);
const rupeesNum = (paise: number): number => Number((paise / 100).toFixed(2));
const inrPdf = (paise: number): string => pdfSafeText(formatPaise(paise));
const signedInrPdf = (paise: number): string =>
  paise < 0 ? `-${inrPdf(-paise)}` : inrPdf(paise);
const balanceInrPdf = (paise: number): string =>
  pdfSafeText(formatBalance(paise, formatPaise));

const COST_CATEGORY_LABELS = new Map<string, string>(
  PROJECT_COST_CATEGORIES.map((item) => [item.value, item.label]),
);

function createSingleTableSheet(options: {
  name: string;
  title?: string;
  companyName: string;
  reportTitle: string;
  metadataRows: readonly (readonly SpreadsheetCell[])[];
  columns: readonly PdfTableColumn[];
  rows: readonly {
    csv: readonly SpreadsheetCell[];
    xlsx: readonly SpreadsheetCell[];
    pdf: readonly string[];
  }[];
  summaryRows?: readonly {
    csv: readonly SpreadsheetCell[];
    xlsx: readonly SpreadsheetCell[];
    pdf: readonly string[];
  }[];
  emptyMessage?: string;
}): ReportExportSheet {
  const headerCells = options.columns.map((col) => col.header);
  const intro: SpreadsheetCell[][] = [
    ['Company', options.companyName],
    ['Report', options.reportTitle],
    ...options.metadataRows.map((row) => [...row]),
    [],
  ];
  const summaryCsv = options.summaryRows?.length
    ? [[], ...options.summaryRows.map((row) => [...row.csv])]
    : [];
  const summaryXlsx = options.summaryRows?.length
    ? [[], ...options.summaryRows.map((row) => [...row.xlsx])]
    : [];

  return {
    name: options.name,
    title: options.title,
    columns: options.columns,
    csvRows: [...intro, headerCells, ...options.rows.map((r) => [...r.csv]), ...summaryCsv],
    xlsxRows: [...intro, headerCells, ...options.rows.map((r) => [...r.xlsx]), ...summaryXlsx],
    pdfRows: options.rows.map((r) => [...r.pdf]),
    pdfSummaryRows: options.summaryRows?.map((r) => [...r.pdf]),
    emptyMessage: options.emptyMessage,
  };
}

function buildTrialBalanceTable(
  company: Pick<CompanySummary, 'code' | 'legalName'>,
  report: TrialBalance,
): ReportExportTableModel {
  const totals = trialBalanceTotals(report.rows);
  const balanced =
    totals.openingDebit === totals.openingCredit &&
    totals.debit === totals.credit &&
    totals.closingDebit === totals.closingCredit;
  const columns: PdfTableColumn[] = [
    { header: 'Ledger', widthWeight: 2.1 },
    { header: 'Group', widthWeight: 1.4 },
    { header: 'Nature', widthWeight: 0.85 },
    { header: 'Opening (INR)', align: 'right', widthWeight: 1.3 },
    { header: 'Debit (INR)', align: 'right', widthWeight: 1.15 },
    { header: 'Credit (INR)', align: 'right', widthWeight: 1.15 },
    { header: 'Closing (INR)', align: 'right', widthWeight: 1.3 },
  ];
  const metadataLines = [
    `Financial Year: ${report.year.label} | Period: ${report.period?.label ?? 'Whole year'}`,
    `Range: ${formatIsoDate(report.from)} to ${formatIsoDate(report.to)} | Totals check: ${balanced ? 'Debits equal credits' : 'Debits and credits differ'}`,
  ];

  const rows = report.rows.map((row) => ({
    csv: [
      row.ledgerName,
      row.groupName,
      natureLabel(row.nature),
      rupeesCsv(row.openingPaise),
      rupeesCsv(row.debitPaise),
      rupeesCsv(row.creditPaise),
      rupeesCsv(row.closingPaise),
    ],
    xlsx: [
      row.ledgerName,
      row.groupName,
      natureLabel(row.nature),
      rupeesNum(row.openingPaise),
      rupeesNum(row.debitPaise),
      rupeesNum(row.creditPaise),
      rupeesNum(row.closingPaise),
    ],
    pdf: [
      row.ledgerName,
      row.groupName,
      natureLabel(row.nature),
      balanceInrPdf(row.openingPaise),
      row.debitPaise ? inrPdf(row.debitPaise) : '-',
      row.creditPaise ? inrPdf(row.creditPaise) : '-',
      balanceInrPdf(row.closingPaise),
    ],
  }));

  const totalDefs = [
    { label: 'Opening Totals', debit: totals.openingDebit, credit: totals.openingCredit },
    { label: 'Transactions Totals', debit: totals.debit, credit: totals.credit },
    { label: 'Closing Totals', debit: totals.closingDebit, credit: totals.closingCredit },
  ];
  const summaryRows = totalDefs.map((item) => ({
    csv: [item.label, '', '', '', rupeesCsv(item.debit), rupeesCsv(item.credit), ''],
    xlsx: [item.label, '', '', '', rupeesNum(item.debit), rupeesNum(item.credit), ''],
    pdf: [item.label, '', '', '', inrPdf(item.debit), inrPdf(item.credit), ''],
  }));

  return {
    kind: 'trial-balance',
    filenameBase: `trial-balance-${safeSegment(company.code)}-${report.from}-to-${report.to}`,
    title: 'Trial Balance',
    subtitle: `${report.period?.label ?? report.year.label} (${formatIsoDate(report.from)} to ${formatIsoDate(report.to)})`,
    companyName: company.legalName,
    metadataLines,
    orientation: 'landscape',
    sheets: [
      createSingleTableSheet({
        name: 'Trial Balance',
        companyName: company.legalName,
        reportTitle: 'Trial Balance',
        metadataRows: [
          ['Financial Year', report.year.label],
          ['Period', report.period?.label ?? 'Whole year'],
          ['From Date', report.from],
          ['To Date', report.to],
          ['Totals Check', balanced ? 'Debits equal credits' : 'Debits and credits differ'],
        ],
        columns,
        rows,
        summaryRows,
        emptyMessage: 'No balances or transactions in this period.',
      }),
    ],
  };
}

function buildProfitLossTable(
  company: Pick<CompanySummary, 'code' | 'legalName'>,
  report: ProfitLoss,
): ReportExportTableModel {
  const hasCompare = report.comparison !== null;
  const columns: PdfTableColumn[] = [
    { header: 'Ledger', widthWeight: 2.2 },
    { header: 'Group', widthWeight: 1.5 },
    { header: `${report.range.label} (INR)`, align: 'right', widthWeight: 1.3 },
    ...(hasCompare
      ? [{ header: `${report.comparison!.label} (INR)`, align: 'right' as const, widthWeight: 1.3 }]
      : []),
  ];

  const sectionSheet = (
    name: string,
    title: string,
    totalTitle: string,
    section: ProfitLossSection,
    includeNetSummary: boolean,
  ) =>
    createSingleTableSheet({
      name,
      title,
      companyName: company.legalName,
      reportTitle: `Profit and Loss - ${title}`,
      metadataRows: [
        ['Financial Year', report.year.label],
        ['Period', report.range.label],
        ['From Date', report.range.from],
        ['To Date', report.range.to],
      ],
      columns,
      rows: section.rows.map((row) => ({
        csv: [
          row.ledgerName,
          row.groupName,
          rupeesCsv(row.amountPaise),
          ...(hasCompare ? [row.comparePaise !== null ? rupeesCsv(row.comparePaise) : ''] : []),
        ],
        xlsx: [
          row.ledgerName,
          row.groupName,
          rupeesNum(row.amountPaise),
          ...(hasCompare ? [row.comparePaise !== null ? rupeesNum(row.comparePaise) : ''] : []),
        ],
        pdf: [
          row.ledgerName,
          row.groupName,
          signedInrPdf(row.amountPaise),
          ...(hasCompare
            ? [row.comparePaise !== null ? signedInrPdf(row.comparePaise) : '-']
            : []),
        ],
      })),
      summaryRows: [
        {
          csv: [
            totalTitle,
            '',
            rupeesCsv(section.totalPaise),
            ...(hasCompare
              ? [section.compareTotalPaise !== null ? rupeesCsv(section.compareTotalPaise) : '']
              : []),
          ],
          xlsx: [
            totalTitle,
            '',
            rupeesNum(section.totalPaise),
            ...(hasCompare
              ? [section.compareTotalPaise !== null ? rupeesNum(section.compareTotalPaise) : '']
              : []),
          ],
          pdf: [
            totalTitle,
            '',
            signedInrPdf(section.totalPaise),
            ...(hasCompare
              ? [section.compareTotalPaise !== null ? signedInrPdf(section.compareTotalPaise) : '-']
              : []),
          ],
        },
        ...(includeNetSummary
          ? [
              {
                csv: [
                  netLabel(report.netPaise),
                  '',
                  rupeesCsv(report.netPaise),
                  ...(hasCompare
                    ? [report.compareNetPaise !== null ? rupeesCsv(report.compareNetPaise) : '']
                    : []),
                ],
                xlsx: [
                  netLabel(report.netPaise),
                  '',
                  rupeesNum(report.netPaise),
                  ...(hasCompare
                    ? [report.compareNetPaise !== null ? rupeesNum(report.compareNetPaise) : '']
                    : []),
                ],
                pdf: [
                  netLabel(report.netPaise),
                  '',
                  signedInrPdf(report.netPaise),
                  ...(hasCompare
                    ? [
                        report.compareNetPaise !== null
                          ? signedInrPdf(report.compareNetPaise)
                          : '-',
                      ]
                    : []),
                ],
              },
            ]
          : []),
      ],
    });

  return {
    kind: 'profit-and-loss',
    filenameBase: `profit-and-loss-${safeSegment(company.code)}-${report.range.from}-to-${report.range.to}`,
    title: 'Profit and Loss Statement',
    subtitle: `${report.range.label} (${formatIsoDate(report.range.from)} to ${formatIsoDate(report.range.to)})`,
    companyName: company.legalName,
    metadataLines: [
      `Financial Year: ${report.year.label} | ${netLabel(report.netPaise)}: ${signedInrPdf(report.netPaise)}`,
    ],
    orientation: 'portrait',
    sheets: [
      sectionSheet('Income', 'Income', 'Total income', report.income, false),
      sectionSheet('Expenses', 'Expenses', 'Total expenses', report.expenses, true),
    ],
  };
}

function buildBalanceSheetTable(
  company: Pick<CompanySummary, 'code' | 'legalName'>,
  report: BalanceSheet,
): ReportExportTableModel {
  const columns: PdfTableColumn[] = [
    { header: 'Ledger', widthWeight: 2.2 },
    { header: 'Group', widthWeight: 1.5 },
    { header: 'Amount (INR)', align: 'right', widthWeight: 1.3 },
  ];

  const sectionSheet = (
    name: string,
    title: string,
    totalTitle: string,
    section: BalanceSheetSection,
    extraSummary?: { label: string; paise: number }[],
  ) =>
    createSingleTableSheet({
      name,
      title,
      companyName: company.legalName,
      reportTitle: `Balance Sheet - ${title}`,
      metadataRows: [
        ['As At', report.asAt],
        ['Financial Year', report.yearLabel ?? '-'],
        ['Balanced', report.balanced ? 'Yes' : 'No'],
      ],
      columns,
      rows: section.rows.map((row) => ({
        csv: [row.name, row.groupName, rupeesCsv(row.amountPaise)],
        xlsx: [row.name, row.groupName, rupeesNum(row.amountPaise)],
        pdf: [row.name, row.groupName, signedInrPdf(row.amountPaise)],
      })),
      summaryRows: [
        {
          csv: [totalTitle, '', rupeesCsv(section.totalPaise)],
          xlsx: [totalTitle, '', rupeesNum(section.totalPaise)],
          pdf: [totalTitle, '', signedInrPdf(section.totalPaise)],
        },
        ...(extraSummary ?? []).map((item) => ({
          csv: [item.label, '', rupeesCsv(item.paise)],
          xlsx: [item.label, '', rupeesNum(item.paise)],
          pdf: [item.label, '', signedInrPdf(item.paise)],
        })),
      ],
    });

  return {
    kind: 'balance-sheet',
    filenameBase: `balance-sheet-${safeSegment(company.code)}-${report.asAt}`,
    title: 'Balance Sheet',
    subtitle: `As at ${formatIsoDate(report.asAt)}${report.yearLabel ? ` (${report.yearLabel})` : ''}`,
    companyName: company.legalName,
    metadataLines: [
      `Balance check: ${report.balanced ? 'Assets equal liabilities and equity' : 'Assets and liabilities plus equity differ'}`,
    ],
    orientation: 'portrait',
    sheets: [
      sectionSheet('Assets', 'Assets', 'Total assets', report.assets),
      sectionSheet('Liabilities', 'Liabilities', 'Total liabilities', report.liabilities),
      sectionSheet('Equity', 'Equity', 'Total equity', report.equity, [
        { label: 'Liabilities and equity', paise: report.liabilitiesAndEquityPaise },
      ]),
    ],
  };
}

function buildGeneralLedgerTable(
  company: Pick<CompanySummary, 'code' | 'legalName'>,
  ledger: Pick<Ledger, 'id' | 'name' | 'nature'>,
  statement: LedgerStatement,
): ReportExportTableModel {
  const columns: PdfTableColumn[] = [
    { header: 'Date', widthWeight: 0.9 },
    { header: 'Voucher', widthWeight: 1.1 },
    { header: 'Type', widthWeight: 0.85 },
    { header: 'Narration', widthWeight: 2.0 },
    { header: 'Dimensions', widthWeight: 1.3 },
    { header: 'Debit (INR)', align: 'right', widthWeight: 1.1 },
    { header: 'Credit (INR)', align: 'right', widthWeight: 1.1 },
    { header: 'Balance (INR)', align: 'right', widthWeight: 1.25 },
  ];

  const rows = statement.entries.map((entry) => {
    const dims = entry.tags.map((tag) => `${tag.dimension}:${tag.code}`).join(', ');
    return {
      csv: [
        entry.voucherDate,
        entry.voucherNumber ?? '',
        voucherTypeLabel(entry.voucherType),
        entry.narration,
        dims,
        rupeesCsv(entry.debitPaise),
        rupeesCsv(entry.creditPaise),
        rupeesCsv(entry.balancePaise),
      ],
      xlsx: [
        entry.voucherDate,
        entry.voucherNumber ?? '',
        voucherTypeLabel(entry.voucherType),
        entry.narration,
        dims,
        rupeesNum(entry.debitPaise),
        rupeesNum(entry.creditPaise),
        rupeesNum(entry.balancePaise),
      ],
      pdf: [
        formatIsoDate(entry.voucherDate),
        entry.voucherNumber ?? '-',
        voucherTypeLabel(entry.voucherType),
        entry.narration || '-',
        dims || '-',
        entry.debitPaise ? inrPdf(entry.debitPaise) : '-',
        entry.creditPaise ? inrPdf(entry.creditPaise) : '-',
        balanceInrPdf(entry.balancePaise),
      ],
    };
  });

  const summaryRows = [
    {
      csv: ['Opening Balance', '', '', '', '', '', '', rupeesCsv(statement.openingPaise)],
      xlsx: ['Opening Balance', '', '', '', '', '', '', rupeesNum(statement.openingPaise)],
      pdf: ['Opening Balance', '', '', '', '', '', '', balanceInrPdf(statement.openingPaise)],
    },
    {
      csv: ['Closing Balance', '', '', '', '', '', '', rupeesCsv(statement.closingPaise)],
      xlsx: ['Closing Balance', '', '', '', '', '', '', rupeesNum(statement.closingPaise)],
      pdf: ['Closing Balance', '', '', '', '', '', '', balanceInrPdf(statement.closingPaise)],
    },
  ];

  return {
    kind: 'general-ledger',
    filenameBase: `general-ledger-${safeSegment(company.code)}-${safeSegment(ledger.name, 'ledger')}-${statement.from}-to-${statement.to}`,
    title: `General Ledger - ${ledger.name}`,
    subtitle: `${formatIsoDate(statement.from)} to ${formatIsoDate(statement.to)}`,
    companyName: company.legalName,
    metadataLines: [
      `Ledger: ${ledger.name} (${natureLabel(ledger.nature)})`,
      `Opening Balance: ${balanceInrPdf(statement.openingPaise)} | Closing Balance: ${balanceInrPdf(statement.closingPaise)}`,
    ],
    orientation: 'landscape',
    sheets: [
      createSingleTableSheet({
        name: 'General Ledger',
        companyName: company.legalName,
        reportTitle: `General Ledger - ${ledger.name}`,
        metadataRows: [
          ['Ledger', ledger.name],
          ['Nature', natureLabel(ledger.nature)],
          ['From Date', statement.from],
          ['To Date', statement.to],
        ],
        columns,
        rows,
        summaryRows,
        emptyMessage: 'No posted entries in this period.',
      }),
    ],
  };
}

function buildAgeingTable(
  company: Pick<CompanySummary, 'code' | 'legalName'>,
  report: AgeingReport,
): ReportExportTableModel {
  const partyColumns: PdfTableColumn[] = [
    { header: 'Party', widthWeight: 1.9 },
    { header: 'Type', widthWeight: 1.0 },
    { header: 'Docs', align: 'right', widthWeight: 0.6 },
    { header: AGEING_BUCKET_LABELS.current, align: 'right', widthWeight: 1.1 },
    { header: AGEING_BUCKET_LABELS.days1To30, align: 'right', widthWeight: 1.1 },
    { header: AGEING_BUCKET_LABELS.days31To60, align: 'right', widthWeight: 1.1 },
    { header: AGEING_BUCKET_LABELS.days61To90, align: 'right', widthWeight: 1.1 },
    { header: AGEING_BUCKET_LABELS.daysOver90, align: 'right', widthWeight: 1.1 },
    { header: 'Total (INR)', align: 'right', widthWeight: 1.2 },
  ];

  const docColumns: PdfTableColumn[] = [
    { header: 'Doc #', widthWeight: 1.15 },
    { header: 'Party', widthWeight: 1.7 },
    { header: 'Project', widthWeight: 1.3 },
    { header: 'Invoice Date', widthWeight: 0.95 },
    { header: 'Due Date', widthWeight: 0.95 },
    { header: 'Bucket', widthWeight: 0.9 },
    { header: 'Status', widthWeight: 1.2 },
    { header: 'Outstanding (INR)', align: 'right', widthWeight: 1.25 },
  ];

  const buildPartySheet = (name: string, title: string, section: AgeingSection) =>
    createSingleTableSheet({
      name,
      title,
      companyName: company.legalName,
      reportTitle: title,
      metadataRows: [
        ['As At', report.asAt],
        ['Project', report.projectLabel ?? 'All projects'],
      ],
      columns: partyColumns,
      rows: section.parties.map((row) => ({
        csv: [
          row.partyName,
          partyTypeLabel(row.partyType),
          row.documentCount,
          rupeesCsv(row.currentPaise),
          rupeesCsv(row.days1To30Paise),
          rupeesCsv(row.days31To60Paise),
          rupeesCsv(row.days61To90Paise),
          rupeesCsv(row.daysOver90Paise),
          rupeesCsv(row.totalPaise),
        ],
        xlsx: [
          row.partyName,
          partyTypeLabel(row.partyType),
          row.documentCount,
          rupeesNum(row.currentPaise),
          rupeesNum(row.days1To30Paise),
          rupeesNum(row.days31To60Paise),
          rupeesNum(row.days61To90Paise),
          rupeesNum(row.daysOver90Paise),
          rupeesNum(row.totalPaise),
        ],
        pdf: [
          row.partyName,
          partyTypeLabel(row.partyType),
          String(row.documentCount),
          row.currentPaise ? inrPdf(row.currentPaise) : '-',
          row.days1To30Paise ? inrPdf(row.days1To30Paise) : '-',
          row.days31To60Paise ? inrPdf(row.days31To60Paise) : '-',
          row.days61To90Paise ? inrPdf(row.days61To90Paise) : '-',
          row.daysOver90Paise ? inrPdf(row.daysOver90Paise) : '-',
          inrPdf(row.totalPaise),
        ],
      })),
      summaryRows: [
        {
          csv: [
            'Total',
            '',
            section.documents.length,
            rupeesCsv(section.totals.currentPaise),
            rupeesCsv(section.totals.days1To30Paise),
            rupeesCsv(section.totals.days31To60Paise),
            rupeesCsv(section.totals.days61To90Paise),
            rupeesCsv(section.totals.daysOver90Paise),
            rupeesCsv(section.totals.totalPaise),
          ],
          xlsx: [
            'Total',
            '',
            section.documents.length,
            rupeesNum(section.totals.currentPaise),
            rupeesNum(section.totals.days1To30Paise),
            rupeesNum(section.totals.days31To60Paise),
            rupeesNum(section.totals.days61To90Paise),
            rupeesNum(section.totals.daysOver90Paise),
            rupeesNum(section.totals.totalPaise),
          ],
          pdf: [
            'Total',
            '',
            String(section.documents.length),
            inrPdf(section.totals.currentPaise),
            inrPdf(section.totals.days1To30Paise),
            inrPdf(section.totals.days31To60Paise),
            inrPdf(section.totals.days61To90Paise),
            inrPdf(section.totals.daysOver90Paise),
            inrPdf(section.totals.totalPaise),
          ],
        },
      ],
    });

  const buildDocsSheet = (name: string, title: string, section: AgeingSection) =>
    createSingleTableSheet({
      name,
      title,
      companyName: company.legalName,
      reportTitle: title,
      metadataRows: [
        ['As At', report.asAt],
        ['Project', report.projectLabel ?? 'All projects'],
      ],
      columns: docColumns,
      rows: section.documents.map((doc) => {
        const statusText = describeDue(doc.dueDate, report.asAt);
        return {
          csv: [
            doc.documentNumber,
            doc.partyName,
            doc.projectLabel ?? '',
            doc.invoiceDate,
            doc.dueDate,
            AGEING_BUCKET_LABELS[doc.bucket],
            statusText,
            rupeesCsv(doc.outstandingPaise),
          ],
          xlsx: [
            doc.documentNumber,
            doc.partyName,
            doc.projectLabel ?? '',
            doc.invoiceDate,
            doc.dueDate,
            AGEING_BUCKET_LABELS[doc.bucket],
            statusText,
            rupeesNum(doc.outstandingPaise),
          ],
          pdf: [
            doc.documentNumber,
            doc.partyName,
            doc.projectLabel ?? '-',
            formatIsoDate(doc.invoiceDate),
            formatIsoDate(doc.dueDate),
            AGEING_BUCKET_LABELS[doc.bucket],
            statusText,
            inrPdf(doc.outstandingPaise),
          ],
        };
      }),
    });

  return {
    kind: 'ageing',
    filenameBase: `ageing-${safeSegment(company.code)}-${report.asAt}`,
    title: 'Ageing Report',
    subtitle: `As at ${formatIsoDate(report.asAt)}`,
    companyName: company.legalName,
    metadataLines: [
      `Scope: ${report.projectLabel ?? 'All projects'} | Payables: ${inrPdf(report.payables.totals.totalPaise)} | Receivables: ${inrPdf(report.receivables.totals.totalPaise)}`,
    ],
    orientation: 'landscape',
    sheets: [
      buildPartySheet('Payables Summary', 'Payables Ageing by Party', report.payables),
      buildDocsSheet('Open Bills', 'Open Bills', report.payables),
      buildPartySheet('Receivables Summary', 'Receivables Ageing by Party', report.receivables),
      buildDocsSheet('Open Invoices', 'Open Invoices', report.receivables),
    ],
  };
}

function buildExpenseReportTable(
  company: Pick<CompanySummary, 'code' | 'legalName'>,
  report: ExpenseReport,
): ReportExportTableModel {
  const metaRows: SpreadsheetCell[][] = [
    ['Period', report.periodLabel ?? 'All dates'],
    ['From Date', report.filters.fromDate ?? '-'],
    ['To Date', report.filters.toDate ?? '-'],
  ];

  const summarySheet = createSingleTableSheet({
    name: 'Summary',
    title: 'Expense & Advance Summary',
    companyName: company.legalName,
    reportTitle: 'Expense and Advance Report - Summary',
    metadataRows: metaRows,
    columns: [
      { header: 'Category / Stream', widthWeight: 2.2 },
      { header: 'Count', align: 'right', widthWeight: 0.8 },
      { header: 'Amount (INR)', align: 'right', widthWeight: 1.4 },
    ],
    rows: [
      {
        csv: ['Office Expenses', report.totals.officeExpenseCount, rupeesCsv(report.totals.officeExpenseTotalPaise)],
        xlsx: ['Office Expenses', report.totals.officeExpenseCount, rupeesNum(report.totals.officeExpenseTotalPaise)],
        pdf: ['Office Expenses', String(report.totals.officeExpenseCount), inrPdf(report.totals.officeExpenseTotalPaise)],
      },
      {
        csv: ['TA/DA Claims', report.totals.tadaClaimCount, rupeesCsv(report.totals.tadaClaimTotalPaise)],
        xlsx: ['TA/DA Claims', report.totals.tadaClaimCount, rupeesNum(report.totals.tadaClaimTotalPaise)],
        pdf: ['TA/DA Claims', String(report.totals.tadaClaimCount), inrPdf(report.totals.tadaClaimTotalPaise)],
      },
      {
        csv: ['Employee Advances Issued', report.totals.advanceCount, rupeesCsv(report.totals.advanceIssuedPaise)],
        xlsx: ['Employee Advances Issued', report.totals.advanceCount, rupeesNum(report.totals.advanceIssuedPaise)],
        pdf: ['Employee Advances Issued', String(report.totals.advanceCount), inrPdf(report.totals.advanceIssuedPaise)],
      },
      {
        csv: ['Employee Advances Outstanding', report.totals.advanceCount, rupeesCsv(report.totals.advanceOutstandingPaise)],
        xlsx: ['Employee Advances Outstanding', report.totals.advanceCount, rupeesNum(report.totals.advanceOutstandingPaise)],
        pdf: ['Employee Advances Outstanding', String(report.totals.advanceCount), inrPdf(report.totals.advanceOutstandingPaise)],
      },
      {
        csv: ['Reimbursements Paid', report.totals.reimbursementCount, rupeesCsv(report.totals.reimbursementPaidPaise)],
        xlsx: ['Reimbursements Paid', report.totals.reimbursementCount, rupeesNum(report.totals.reimbursementPaidPaise)],
        pdf: ['Reimbursements Paid', String(report.totals.reimbursementCount), inrPdf(report.totals.reimbursementPaidPaise)],
      },
      {
        csv: ['Reimbursements Payable', report.totals.reimbursementCount, rupeesCsv(report.totals.reimbursementPayablePaise)],
        xlsx: ['Reimbursements Payable', report.totals.reimbursementCount, rupeesNum(report.totals.reimbursementPayablePaise)],
        pdf: ['Reimbursements Payable', String(report.totals.reimbursementCount), inrPdf(report.totals.reimbursementPayablePaise)],
      },
      {
        csv: ['Petty Cash Expenses', report.totals.pettyCashVoucherCount, rupeesCsv(report.totals.pettyCashExpensePaise)],
        xlsx: ['Petty Cash Expenses', report.totals.pettyCashVoucherCount, rupeesNum(report.totals.pettyCashExpensePaise)],
        pdf: ['Petty Cash Expenses', String(report.totals.pettyCashVoucherCount), inrPdf(report.totals.pettyCashExpensePaise)],
      },
    ],
  });

  const officeSheet = createSingleTableSheet({
    name: 'Office Expenses',
    title: 'Office Expenses',
    companyName: company.legalName,
    reportTitle: 'Office Expenses',
    metadataRows: metaRows,
    columns: [
      { header: 'Expense #', widthWeight: 1.0 },
      { header: 'Date', widthWeight: 0.9 },
      { header: 'Category', widthWeight: 1.2 },
      { header: 'Payee', widthWeight: 1.4 },
      { header: 'Project', widthWeight: 1.2 },
      { header: 'Status', widthWeight: 0.9 },
      { header: 'Total (INR)', align: 'right', widthWeight: 1.15 },
    ],
    rows: report.officeExpenses.rows.map((row) => ({
      csv: [
        row.expenseNumber,
        row.expenseDate,
        row.categoryName,
        row.payeeLabel,
        row.projectName ?? '',
        OFFICE_EXPENSE_STATUS_LABELS[row.status],
        rupeesCsv(row.totalPaise),
      ],
      xlsx: [
        row.expenseNumber,
        row.expenseDate,
        row.categoryName,
        row.payeeLabel,
        row.projectName ?? '',
        OFFICE_EXPENSE_STATUS_LABELS[row.status],
        rupeesNum(row.totalPaise),
      ],
      pdf: [
        row.expenseNumber,
        formatIsoDate(row.expenseDate),
        row.categoryName,
        row.payeeLabel,
        row.projectName ?? '-',
        OFFICE_EXPENSE_STATUS_LABELS[row.status],
        inrPdf(row.totalPaise),
      ],
    })),
  });

  const claimsSheet = createSingleTableSheet({
    name: 'TA-DA Claims',
    title: 'TA/DA Claims',
    companyName: company.legalName,
    reportTitle: 'TA/DA Claims',
    metadataRows: metaRows,
    columns: [
      { header: 'Claim #', widthWeight: 1.0 },
      { header: 'From', widthWeight: 0.9 },
      { header: 'To', widthWeight: 0.9 },
      { header: 'Employee', widthWeight: 1.5 },
      { header: 'Method', widthWeight: 1.0 },
      { header: 'Status', widthWeight: 0.9 },
      { header: 'Total (INR)', align: 'right', widthWeight: 1.15 },
    ],
    rows: report.tadaClaims.rows.map((row) => {
      const emp = partyLabel({ code: row.employeeCode, name: row.employeeName });
      return {
        csv: [
          row.claimNumber,
          row.fromDate,
          row.toDate,
          emp,
          CLAIM_METHOD_LABELS[row.method],
          CLAIM_STATUS_LABELS[row.status],
          rupeesCsv(row.totalPaise),
        ],
        xlsx: [
          row.claimNumber,
          row.fromDate,
          row.toDate,
          emp,
          CLAIM_METHOD_LABELS[row.method],
          CLAIM_STATUS_LABELS[row.status],
          rupeesNum(row.totalPaise),
        ],
        pdf: [
          row.claimNumber,
          formatIsoDate(row.fromDate),
          formatIsoDate(row.toDate),
          emp,
          CLAIM_METHOD_LABELS[row.method],
          CLAIM_STATUS_LABELS[row.status],
          inrPdf(row.totalPaise),
        ],
      };
    }),
  });

  const advancesSheet = createSingleTableSheet({
    name: 'Advances',
    title: 'Employee Advances',
    companyName: company.legalName,
    reportTitle: 'Employee Advances',
    metadataRows: metaRows,
    columns: [
      { header: 'Advance #', widthWeight: 1.0 },
      { header: 'Date', widthWeight: 0.9 },
      { header: 'Employee', widthWeight: 1.5 },
      { header: 'Status', widthWeight: 0.9 },
      { header: 'Issued (INR)', align: 'right', widthWeight: 1.1 },
      { header: 'Settled (INR)', align: 'right', widthWeight: 1.1 },
      { header: 'Outstanding (INR)', align: 'right', widthWeight: 1.15 },
    ],
    rows: report.advances.rows.map((row) => {
      const emp = partyLabel({ code: row.employeeCode, name: row.employeeName });
      return {
        csv: [
          row.advanceNumber,
          row.advanceDate,
          emp,
          ADVANCE_STATUS_LABELS[row.status],
          rupeesCsv(row.amountPaise),
          rupeesCsv(row.settledPaise),
          rupeesCsv(row.outstandingPaise),
        ],
        xlsx: [
          row.advanceNumber,
          row.advanceDate,
          emp,
          ADVANCE_STATUS_LABELS[row.status],
          rupeesNum(row.amountPaise),
          rupeesNum(row.settledPaise),
          rupeesNum(row.outstandingPaise),
        ],
        pdf: [
          row.advanceNumber,
          formatIsoDate(row.advanceDate),
          emp,
          ADVANCE_STATUS_LABELS[row.status],
          inrPdf(row.amountPaise),
          inrPdf(row.settledPaise),
          inrPdf(row.outstandingPaise),
        ],
      };
    }),
  });

  const reimbursementsSheet = createSingleTableSheet({
    name: 'Reimbursements',
    title: 'Reimbursements',
    companyName: company.legalName,
    reportTitle: 'Reimbursements',
    metadataRows: metaRows,
    columns: [
      { header: 'Reference', widthWeight: 1.0 },
      { header: 'Date', widthWeight: 0.9 },
      { header: 'Employee', widthWeight: 1.5 },
      { header: 'Details', widthWeight: 1.8 },
      { header: 'Status', widthWeight: 0.9 },
      { header: 'Amount (INR)', align: 'right', widthWeight: 1.15 },
    ],
    rows: report.reimbursements.rows.map((row) => {
      const emp = partyLabel({ code: row.employeeCode, name: row.employeeName });
      return {
        csv: [
          row.reference,
          row.date,
          emp,
          row.details,
          REIMBURSEMENT_ROW_STATUS_LABELS[row.status],
          rupeesCsv(row.amountPaise),
        ],
        xlsx: [
          row.reference,
          row.date,
          emp,
          row.details,
          REIMBURSEMENT_ROW_STATUS_LABELS[row.status],
          rupeesNum(row.amountPaise),
        ],
        pdf: [
          row.reference,
          formatIsoDate(row.date),
          emp,
          row.details || '-',
          REIMBURSEMENT_ROW_STATUS_LABELS[row.status],
          inrPdf(row.amountPaise),
        ],
      };
    }),
  });

  const pettyCashSheet = createSingleTableSheet({
    name: 'Petty Cash',
    title: 'Petty Cash Expenses',
    companyName: company.legalName,
    reportTitle: 'Petty Cash Expenses',
    metadataRows: metaRows,
    columns: [
      { header: 'Entry #', widthWeight: 1.0 },
      { header: 'Date', widthWeight: 0.9 },
      { header: 'Fund', widthWeight: 1.3 },
      { header: 'Payee', widthWeight: 1.3 },
      { header: 'Description', widthWeight: 1.7 },
      { header: 'Amount (INR)', align: 'right', widthWeight: 1.15 },
    ],
    rows: report.pettyCash.rows.map((row) => ({
      csv: [
        row.entryNumber,
        row.entryDate,
        row.fundName,
        row.payeeName,
        row.description,
        rupeesCsv(row.amountPaise),
      ],
      xlsx: [
        row.entryNumber,
        row.entryDate,
        row.fundName,
        row.payeeName,
        row.description,
        rupeesNum(row.amountPaise),
      ],
      pdf: [
        row.entryNumber,
        formatIsoDate(row.entryDate),
        row.fundName,
        row.payeeName || '-',
        row.description || '-',
        inrPdf(row.amountPaise),
      ],
    })),
  });

  return {
    kind: 'expense-reports',
    filenameBase: `expense-report-${safeSegment(company.code)}-${report.filters.fromDate ?? 'all'}-to-${report.filters.toDate ?? 'all'}`,
    title: 'Expense and Advance Report',
    subtitle: report.periodLabel ?? 'All dates',
    companyName: company.legalName,
    metadataLines: [
      `Office Expenses: ${inrPdf(report.totals.officeExpenseTotalPaise)} | TA/DA Claims: ${inrPdf(report.totals.tadaClaimTotalPaise)} | Petty Cash: ${inrPdf(report.totals.pettyCashExpensePaise)}`,
    ],
    orientation: 'landscape',
    sheets: [
      summarySheet,
      officeSheet,
      claimsSheet,
      advancesSheet,
      reimbursementsSheet,
      pettyCashSheet,
    ],
  };
}

function buildProjectReportTable(
  company: Pick<CompanySummary, 'code' | 'legalName'>,
  report: ProjectReportPack,
): ReportExportTableModel {
  const projectLabel = report.project
    ? `${report.project.code} - ${report.project.name}`
    : 'No project';
  const metaRows: SpreadsheetCell[][] = [
    ['Project', projectLabel],
    ['Period', report.periodLabel ?? 'All dates'],
  ];

  const kpiPairs: { label: string; paise: number }[] = [
    { label: 'Effective Contract Value', paise: report.summary.effectiveContractValuePaise },
    { label: 'Net Billed Revenue', paise: report.summary.billedRevenuePaise },
    { label: 'Direct Project Costs', paise: report.summary.directCostsPaise },
    { label: 'Allocated Overheads', paise: report.summary.allocatedOverheadsPaise },
    { label: 'Total Project Costs', paise: report.summary.totalCostsPaise },
    { label: 'Net Margin', paise: report.summary.netMarginPaise },
    { label: 'Contractor Net Payable', paise: report.summary.contractorNetPayablePaise },
    { label: 'Contractor Outstanding', paise: report.summary.contractorOutstandingPaise },
    { label: 'Unbilled Backlog', paise: report.summary.unbilledBacklogPaise },
  ];

  const summarySheet = createSingleTableSheet({
    name: 'Summary',
    title: 'Project Summary & Profitability',
    companyName: company.legalName,
    reportTitle: `Project Report - ${projectLabel}`,
    metadataRows: metaRows,
    columns: [
      { header: 'Metric', widthWeight: 2.2 },
      { header: 'Amount (INR)', align: 'right', widthWeight: 1.4 },
    ],
    rows: kpiPairs.map((item) => ({
      csv: [item.label, rupeesCsv(item.paise)],
      xlsx: [item.label, rupeesNum(item.paise)],
      pdf: [item.label, signedInrPdf(item.paise)],
    })),
  });

  const varianceSheet = createSingleTableSheet({
    name: 'Budget Variance',
    title: 'Budget vs Actual & Committed',
    companyName: company.legalName,
    reportTitle: 'Budget Variance',
    metadataRows: metaRows,
    columns: [
      { header: 'Category', widthWeight: 1.5 },
      { header: 'Budget (INR)', align: 'right', widthWeight: 1.15 },
      { header: 'Actual (INR)', align: 'right', widthWeight: 1.15 },
      { header: 'Committed (INR)', align: 'right', widthWeight: 1.15 },
      { header: 'Variance (INR)', align: 'right', widthWeight: 1.15 },
      { header: 'Status', widthWeight: 1.0 },
    ],
    rows: report.budgetVariance.rows.map((row) => ({
      csv: [
        COST_CATEGORY_LABELS.get(row.category) ?? row.category,
        rupeesCsv(row.budgetPaise),
        rupeesCsv(row.actualPaise),
        rupeesCsv(row.committedPaise),
        rupeesCsv(row.variancePaise),
        row.status,
      ],
      xlsx: [
        COST_CATEGORY_LABELS.get(row.category) ?? row.category,
        rupeesNum(row.budgetPaise),
        rupeesNum(row.actualPaise),
        rupeesNum(row.committedPaise),
        rupeesNum(row.variancePaise),
        row.status,
      ],
      pdf: [
        COST_CATEGORY_LABELS.get(row.category) ?? row.category,
        inrPdf(row.budgetPaise),
        inrPdf(row.actualPaise),
        inrPdf(row.committedPaise),
        signedInrPdf(row.variancePaise),
        row.status,
      ],
    })),
  });

  const billingSheet = createSingleTableSheet({
    name: 'Client Billing',
    title: 'Client Invoices',
    companyName: company.legalName,
    reportTitle: 'Client Billing',
    metadataRows: metaRows,
    columns: [
      { header: 'Invoice #', widthWeight: 1.1 },
      { header: 'Date', widthWeight: 0.9 },
      { header: 'Mode', widthWeight: 1.0 },
      { header: 'Customer', widthWeight: 1.6 },
      { header: 'Total (INR)', align: 'right', widthWeight: 1.15 },
      { header: 'Received (INR)', align: 'right', widthWeight: 1.15 },
      { header: 'Outstanding (INR)', align: 'right', widthWeight: 1.15 },
    ],
    rows: report.billing.invoices.map((inv) => ({
      csv: [
        inv.invoiceNumber,
        inv.invoiceDate,
        INVOICE_BILLING_MODE_LABELS[inv.billingMode] ?? inv.billingMode,
        inv.partyName,
        rupeesCsv(inv.totalPaise),
        rupeesCsv(inv.receivedPaise),
        rupeesCsv(inv.outstandingPaise),
      ],
      xlsx: [
        inv.invoiceNumber,
        inv.invoiceDate,
        INVOICE_BILLING_MODE_LABELS[inv.billingMode] ?? inv.billingMode,
        inv.partyName,
        rupeesNum(inv.totalPaise),
        rupeesNum(inv.receivedPaise),
        rupeesNum(inv.outstandingPaise),
      ],
      pdf: [
        inv.invoiceNumber,
        formatIsoDate(inv.invoiceDate),
        INVOICE_BILLING_MODE_LABELS[inv.billingMode] ?? inv.billingMode,
        inv.partyName,
        inrPdf(inv.totalPaise),
        inrPdf(inv.receivedPaise),
        inrPdf(inv.outstandingPaise),
      ],
    })),
  });

  const costsSheet = createSingleTableSheet({
    name: 'Project Costs',
    title: 'Project Cost Register',
    companyName: company.legalName,
    reportTitle: 'Project Costs',
    metadataRows: metaRows,
    columns: [
      { header: 'Date', widthWeight: 0.9 },
      { header: 'Source', widthWeight: 1.1 },
      { header: 'Doc #', widthWeight: 1.1 },
      { header: 'Category', widthWeight: 1.1 },
      { header: 'Description', widthWeight: 1.8 },
      { header: 'Amount (INR)', align: 'right', widthWeight: 1.15 },
    ],
    rows: report.costs.entries.map((entry) => ({
      csv: [
        entry.date,
        PROJECT_COST_SOURCE_LABELS[entry.sourceType],
        entry.documentNumber,
        COST_CATEGORY_LABELS.get(entry.category) ?? entry.category,
        entry.description,
        rupeesCsv(entry.amountPaise),
      ],
      xlsx: [
        entry.date,
        PROJECT_COST_SOURCE_LABELS[entry.sourceType],
        entry.documentNumber,
        COST_CATEGORY_LABELS.get(entry.category) ?? entry.category,
        entry.description,
        rupeesNum(entry.amountPaise),
      ],
      pdf: [
        formatIsoDate(entry.date),
        PROJECT_COST_SOURCE_LABELS[entry.sourceType],
        entry.documentNumber,
        COST_CATEGORY_LABELS.get(entry.category) ?? entry.category,
        entry.description || '-',
        inrPdf(entry.amountPaise),
      ],
    })),
  });

  return {
    kind: 'project-reports',
    filenameBase: `project-report-${safeSegment(company.code)}-${safeSegment(report.project?.code ?? 'all')}`,
    title: `Project Report - ${projectLabel}`,
    subtitle: report.periodLabel ?? 'All dates',
    companyName: company.legalName,
    metadataLines: [
      `Contract Value: ${inrPdf(report.summary.effectiveContractValuePaise)} | Total Costs: ${inrPdf(report.summary.totalCostsPaise)} | Net Margin: ${signedInrPdf(report.summary.netMarginPaise)}`,
    ],
    orientation: 'landscape',
    sheets: [summarySheet, varianceSheet, billingSheet, costsSheet],
  };
}

function buildCashFlowTable(
  company: Pick<CompanySummary, 'code' | 'legalName'>,
  report: CompanyCashFlowReport,
): ReportExportTableModel {
  const columns: PdfTableColumn[] = [
    { header: 'Activity / Particulars', widthWeight: 2.3 },
    { header: 'Group', widthWeight: 1.4 },
    { header: 'Amount (INR)', align: 'right', widthWeight: 1.3 },
  ];

  const sectionRows = (prefix: string, section: CashFlowSection, totalLabel: string) => [
    ...section.lines.map((line) => ({
      csv: [`${prefix}. ${line.label}`, line.groupName, rupeesCsv(line.amountPaise)],
      xlsx: [`${prefix}. ${line.label}`, line.groupName, rupeesNum(line.amountPaise)],
      pdf: [`${prefix}. ${line.label}`, line.groupName || '-', signedInrPdf(line.amountPaise)],
    })),
    {
      csv: [totalLabel, '', rupeesCsv(section.totalPaise)],
      xlsx: [totalLabel, '', rupeesNum(section.totalPaise)],
      pdf: [totalLabel, '', signedInrPdf(section.totalPaise)],
    },
  ];

  const statementSheet = createSingleTableSheet({
    name: 'Cash Flow',
    title: 'Indirect Method Statement',
    companyName: company.legalName,
    reportTitle: 'Cash Flow Statement',
    metadataRows: [
      ['From Date', report.fromDate],
      ['To Date', report.toDate],
      ['Reconciled', report.reconciled ? 'Yes' : 'No'],
    ],
    columns,
    rows: [
      ...sectionRows('A', report.operating, 'Net cash from operating activities'),
      ...sectionRows('B', report.investing, 'Net cash from investing activities'),
      ...sectionRows('C', report.financing, 'Net cash from financing activities'),
    ],
    summaryRows: [
      {
        csv: ['Net increase / (decrease) in cash & bank', '', rupeesCsv(report.netCashMovementPaise)],
        xlsx: ['Net increase / (decrease) in cash & bank', '', rupeesNum(report.netCashMovementPaise)],
        pdf: ['Net increase / (decrease) in cash & bank', '', signedInrPdf(report.netCashMovementPaise)],
      },
      {
        csv: ['Opening cash & bank balance', '', rupeesCsv(report.openingCashAndBankPaise)],
        xlsx: ['Opening cash & bank balance', '', rupeesNum(report.openingCashAndBankPaise)],
        pdf: ['Opening cash & bank balance', '', signedInrPdf(report.openingCashAndBankPaise)],
      },
      {
        csv: ['Closing cash & bank balance', '', rupeesCsv(report.closingCashAndBankPaise)],
        xlsx: ['Closing cash & bank balance', '', rupeesNum(report.closingCashAndBankPaise)],
        pdf: ['Closing cash & bank balance', '', signedInrPdf(report.closingCashAndBankPaise)],
      },
    ],
  });

  const accountsSheet = createSingleTableSheet({
    name: 'Cash Accounts',
    title: 'Cash & Bank Balances Breakdown',
    companyName: company.legalName,
    reportTitle: 'Cash & Bank Balances',
    metadataRows: [
      ['From Date', report.fromDate],
      ['To Date', report.toDate],
    ],
    columns: [
      { header: 'Ledger', widthWeight: 2.0 },
      { header: 'Group', widthWeight: 1.4 },
      { header: 'Opening (INR)', align: 'right', widthWeight: 1.15 },
      { header: 'Movement (INR)', align: 'right', widthWeight: 1.15 },
      { header: 'Closing (INR)', align: 'right', widthWeight: 1.15 },
    ],
    rows: report.cashAccounts.map((acct) => ({
      csv: [
        acct.ledgerName,
        acct.groupName,
        rupeesCsv(acct.openingPaise),
        rupeesCsv(acct.periodMovementPaise),
        rupeesCsv(acct.closingPaise),
      ],
      xlsx: [
        acct.ledgerName,
        acct.groupName,
        rupeesNum(acct.openingPaise),
        rupeesNum(acct.periodMovementPaise),
        rupeesNum(acct.closingPaise),
      ],
      pdf: [
        acct.ledgerName,
        acct.groupName,
        signedInrPdf(acct.openingPaise),
        signedInrPdf(acct.periodMovementPaise),
        signedInrPdf(acct.closingPaise),
      ],
    })),
  });

  return {
    kind: 'cash-flow',
    filenameBase: `cash-flow-${safeSegment(company.code)}-${report.fromDate}-to-${report.toDate}`,
    title: 'Cash Flow Statement',
    subtitle: `${formatIsoDate(report.fromDate)} to ${formatIsoDate(report.toDate)}`,
    companyName: company.legalName,
    metadataLines: [
      `Net Movement: ${signedInrPdf(report.netCashMovementPaise)} | Closing Cash & Bank: ${signedInrPdf(report.closingCashAndBankPaise)} | Reconciled: ${report.reconciled ? 'Yes' : 'No'}`,
    ],
    orientation: 'portrait',
    sheets: [statementSheet, accountsSheet],
  };
}

/** Builds a normalized tabular export model for any supported accounting or project report. */
export function reportExportTable(payload: ReportExportPayload): ReportExportTableModel {
  switch (payload.kind) {
    case 'trial-balance':
      return buildTrialBalanceTable(payload.company, payload.report);
    case 'profit-and-loss':
      return buildProfitLossTable(payload.company, payload.report);
    case 'balance-sheet':
      return buildBalanceSheetTable(payload.company, payload.report);
    case 'general-ledger':
      return buildGeneralLedgerTable(payload.company, payload.ledger, payload.statement);
    case 'ageing':
      return buildAgeingTable(payload.company, payload.report);
    case 'expense-reports':
      return buildExpenseReportTable(payload.company, payload.report);
    case 'project-reports':
      return buildProjectReportTable(payload.company, payload.report);
    case 'cash-flow':
      return buildCashFlowTable(payload.company, payload.report);
  }
}

/** Serializes any report export model into CSV, `.xlsx`, or `%PDF-1.4` bytes. */
export function serializeReportExport(
  payload: ReportExportPayload,
  format: ReportExportFormat,
): ExportFilePayload {
  const model = reportExportTable(payload);
  const filename = `${model.filenameBase}.${format}`;
  const contentType = MIME_BY_FORMAT[format];

  if (format === 'csv') {
    const combinedRows: SpreadsheetCell[][] = [];
    model.sheets.forEach((sheet, idx) => {
      if (idx > 0) combinedRows.push([], [sheet.title ?? sheet.name]);
      for (const row of sheet.csvRows) {
        combinedRows.push([...row]);
      }
    });
    return {
      filename,
      contentType,
      bytes: encodeUtf8(serializeCsv(combinedRows, { bom: true })),
    };
  }

  if (format === 'xlsx') {
    const xlsxSheets: XlsxSheetInput[] = model.sheets.map((sheet) => ({
      name: sheet.name,
      rows: sheet.xlsxRows,
    }));
    return {
      filename,
      contentType,
      bytes: buildXlsx(xlsxSheets),
    };
  }

  const pdfSections: PdfReportSection[] = model.sheets.map((sheet) => ({
    title: model.sheets.length > 1 ? (sheet.title ?? sheet.name) : undefined,
    columns: sheet.columns,
    rows: sheet.pdfRows,
    summaryRows: sheet.pdfSummaryRows,
    emptyMessage: sheet.emptyMessage,
  }));

  return {
    filename,
    contentType,
    bytes: buildReportPdf({
      title: model.title,
      subtitle: model.subtitle,
      companyName: model.companyName,
      metadataLines: model.metadataLines,
      sections: pdfSections,
      orientation: model.orientation,
    }),
  };
}

function toDocumentCompany(
  company: Pick<Company, 'legalName' | 'code'> &
    Partial<
      Pick<
        Company,
        | 'addressLine1'
        | 'addressLine2'
        | 'city'
        | 'stateCode'
        | 'pincode'
        | 'gstin'
        | 'pan'
        | 'contactEmail'
        | 'contactPhone'
      >
    > & { bankDetails?: readonly string[] },
  fallbackGstin?: string | null,
): DocumentPdfCompany {
  const cityPin = [company.city, company.pincode].filter(Boolean).join(' - ');
  const addressLines = [company.addressLine1, company.addressLine2, cityPin].filter(
    (part): part is string => Boolean(part && part.trim()),
  );
  const st = company.stateCode ? stateName(company.stateCode) ?? company.stateCode : null;
  return {
    legalName: company.legalName,
    code: company.code,
    addressLines,
    gstin: company.gstin || fallbackGstin || null,
    pan: company.pan || null,
    stateName: st ? `${st}${company.stateCode ? ` (${company.stateCode})` : ''}` : null,
    contactEmail: company.contactEmail || null,
    contactPhone: company.contactPhone || null,
    bankDetails: company.bankDetails,
  };
}

/** Converts a saved/default `DocumentTemplate` into `DocumentPdfTemplate` options for PDF generation. */
export function documentTemplateToPdfTemplate(
  template: DocumentTemplate,
  options: {
    preserveDefaultTitle?: boolean;
    inflateZlib?: (bytes: Uint8Array) => Uint8Array;
    deflateZlib?: (bytes: Uint8Array) => Uint8Array;
  } = {},
): DocumentPdfTemplate {
  const parsedLogo = parseLogoDataUrl(template.logoDataUrl);
  return {
    title:
      options.preserveDefaultTitle && !template.configured ? undefined : template.title,
    headerNote: template.headerNote,
    termsAndConditions: template.termsAndConditions,
    footerNote: template.footerNote,
    ...template.fields,
    logoName: template.logoFileName || undefined,
    logoContentType: parsedLogo?.contentType,
    logoBytes: parsedLogo?.bytes,
    inflateZlib: options.inflateZlib,
    deflateZlib: options.deflateZlib,
  };
}

function toDocumentParty(
  label: string,
  name: string,
  gstin: string | null | undefined,
  party?: Pick<Party, 'address' | 'stateCode' | 'pincode' | 'pan' | 'gstin'> | null,
): DocumentPdfParty {
  const addressLines: string[] = [];
  if (party?.address) addressLines.push(party.address);
  if (party?.pincode) addressLines.push(`PIN: ${party.pincode}`);
  const st = party?.stateCode ? stateName(party.stateCode) ?? party.stateCode : null;
  return {
    label,
    name,
    addressLines,
    stateName: st ? `${st} (${party!.stateCode})` : null,
    gstin: gstin || party?.gstin || null,
    pan: party?.pan || null,
  };
}

function taxLabel(rate: number, rateBp?: number | null): string {
  return rateBp !== undefined && rateBp !== null ? formatTaxRateBp(rateBp) : `${rate}%`;
}

/** Generates a printable `%PDF-1.4` document for a Client Invoice. */
export function invoiceToDocumentPdf(
  invoice: Invoice,
  company: Parameters<typeof toDocumentCompany>[0],
  options: {
    party?: Pick<Party, 'address' | 'stateCode' | 'pincode' | 'pan' | 'gstin'> | null;
    template?: DocumentPdfTemplate;
  } = {},
): ExportFilePayload {
  const pos = invoice.placeOfSupply
    ? `${stateName(invoice.placeOfSupply) ?? invoice.placeOfSupply} (${invoice.placeOfSupply})`
    : 'Not recorded';

  const metadataLines: DocumentPdfMetadataItem[] = [
    ...(invoice.retentionRateBp > 0
      ? [{ label: 'Retention rate', value: formatRetentionRate(invoice.retentionRateBp) }]
      : []),
    ...((invoice.markupPaise ?? 0) > 0
      ? [
          {
            label: 'Cost-plus markup',
            value:
              invoice.billingMarkupType === 'percent'
                ? `${formatBillingMarkupRate(invoice.billingMarkupRateBp ?? 0)} (${inrPdf(invoice.markupPaise!)})`
                : `Fixed (${inrPdf(invoice.markupPaise!)})`,
          },
        ]
      : []),
  ];

  const summaryLines: DocumentPdfSummaryLine[] = [
    { label: 'Amount before GST', value: inrPdf(invoice.subtotalPaise) },
    ...(invoice.interState
      ? [{ label: 'IGST', value: inrPdf(invoice.igstPaise) }]
      : [
          { label: 'CGST', value: inrPdf(invoice.cgstPaise) },
          { label: 'SGST', value: inrPdf(invoice.sgstPaise) },
        ]),
    { label: 'Total GST', value: inrPdf(invoice.taxPaise) },
    { label: 'Invoice total', value: inrPdf(invoice.totalPaise), bold: invoice.retentionPaise <= 0 },
    ...(invoice.retentionPaise > 0
      ? [
          { label: 'Retention holdback', value: inrPdf(invoice.retentionPaise) },
          { label: 'Net due now', value: inrPdf(invoiceNetReceivable(invoice)), bold: true },
        ]
      : []),
  ];

  const bytes = buildDocumentPdf({
    documentType: 'Tax Invoice',
    documentNumber: invoice.invoiceNumber,
    company: toDocumentCompany(company, invoice.companyGstin),
    party: toDocumentParty('Bill To', invoice.partyName, invoice.customerGstin, options.party),
    documentDate: formatIsoDate(invoice.invoiceDate),
    dueDate: formatIsoDate(invoice.dueDate),
    statusLabel: INVOICE_STATUS_LABELS[invoice.status],
    reference: invoice.voucher?.number ?? null,
    projectLabel: invoice.projectName,
    siteLabel: invoice.siteName,
    placeOfSupplyLabel: pos,
    supplyTypeLabel: invoice.interState
      ? 'Inter-state (IGST)'
      : 'Intra-state (CGST + SGST)',
    narration: invoice.narration,
    metadataLines,
    columns: [
      { header: '#', widthWeight: 0.4 },
      { header: 'Work or item', widthWeight: 2.3 },
      { header: 'Income ledger', widthWeight: 1.5 },
      { header: 'Qty', align: 'right', widthWeight: 0.8 },
      { header: 'Rate', align: 'right', widthWeight: 1.1 },
      { header: 'Amount', align: 'right', widthWeight: 1.15 },
      { header: 'GST', align: 'right', widthWeight: 1.2 },
    ],
    rows: invoice.lines.map((line) => [
      String(line.lineNo),
      line.description,
      line.ledgerName,
      formatQuantity(line.quantityMilli),
      inrPdf(line.ratePaise),
      inrPdf(line.amountPaise),
      `${inrPdf(line.taxPaise)} (${taxLabel(line.taxRate, line.taxRateBp)})`,
    ]),
    summaryLines,
    template: options.template,
  });

  return {
    filename: `invoice-${safeSegment(invoice.invoiceNumber, invoice.id)}.pdf`,
    contentType: 'application/pdf',
    bytes,
  };
}

/** Generates a printable `%PDF-1.4` document for a Supplier Bill. */
export function billToDocumentPdf(
  bill: Bill,
  company: Parameters<typeof toDocumentCompany>[0],
  options: {
    party?: Pick<Party, 'address' | 'stateCode' | 'pincode' | 'pan' | 'gstin'> | null;
    tdsSectionDisplay?: string | null;
    template?: DocumentPdfTemplate;
  } = {},
): ExportFilePayload {
  const split = resolveStoredGstSplit(bill.taxPaise, Boolean(bill.interState), bill);
  const metadataLines: DocumentPdfMetadataItem[] = [
    {
      label: 'ITC status',
      value: bill.inputTaxEligible === false ? 'Ineligible ITC' : 'Eligible ITC',
    },
    ...(bill.tdsSection
      ? [
          {
            label: 'TDS',
            value: `${options.tdsSectionDisplay ?? tdsSectionLabel(bill.tdsSection)} at ${formatTdsRate(bill.tdsRateBp)}`,
          },
        ]
      : []),
  ];

  const deductionLines: DocumentPdfSummaryLine[] = DEDUCTION_KINDS.filter(
    (kind) => (bill.deductions?.[kind.key] ?? 0) > 0,
  ).map((kind) => ({
    label: kind.label,
    value: inrPdf(bill.deductions![kind.key]),
  }));
  const hasDeductions = bill.tdsPaise > 0 || deductionLines.length > 0;

  const summaryLines: DocumentPdfSummaryLine[] = [
    { label: 'Amount before GST', value: inrPdf(bill.subtotalPaise) },
    ...(bill.interState
      ? [{ label: 'IGST', value: inrPdf(split.igstPaise) }]
      : [
          { label: 'CGST', value: inrPdf(split.cgstPaise) },
          { label: 'SGST', value: inrPdf(split.sgstPaise) },
        ]),
    { label: 'Total GST', value: inrPdf(bill.taxPaise) },
    {
      label: deductionLines.length > 0 ? 'Gross bill total' : 'Bill total',
      value: inrPdf(bill.totalPaise),
      bold: !hasDeductions,
    },
    ...(bill.tdsPaise > 0 ? [{ label: 'TDS deducted', value: inrPdf(bill.tdsPaise) }] : []),
    ...deductionLines,
    ...(hasDeductions
      ? [{ label: 'Net payable', value: inrPdf(billNetPayable(bill)), bold: true }]
      : []),
  ];

  const bytes = buildDocumentPdf({
    documentType: 'Supplier Bill',
    documentNumber: bill.supplierInvoiceNumber,
    company: toDocumentCompany(company, bill.companyGstin),
    party: toDocumentParty('Supplier', bill.partyName, bill.supplierGstin, options.party),
    documentDate: formatIsoDate(bill.invoiceDate),
    dueDate: formatIsoDate(bill.dueDate),
    statusLabel: BILL_STATUS_LABELS[bill.status],
    reference: bill.voucher?.number ?? null,
    placeOfSupplyLabel: bill.placeOfSupply
      ? `${stateName(bill.placeOfSupply) ?? bill.placeOfSupply} (${bill.placeOfSupply})`
      : null,
    supplyTypeLabel: bill.interState ? 'Inter-state (IGST)' : 'Intra-state (CGST + SGST)',
    narration: bill.narration,
    metadataLines,
    columns: [
      { header: '#', widthWeight: 0.4 },
      { header: 'Item', widthWeight: 2.3 },
      { header: 'Ledger', widthWeight: 1.5 },
      { header: 'Qty', align: 'right', widthWeight: 0.8 },
      { header: 'Rate', align: 'right', widthWeight: 1.1 },
      { header: 'Amount', align: 'right', widthWeight: 1.15 },
      { header: 'GST', align: 'right', widthWeight: 1.2 },
    ],
    rows: bill.lines.map((line) => [
      String(line.lineNo),
      line.description,
      line.ledgerName,
      formatQuantity(line.quantityMilli),
      inrPdf(line.ratePaise),
      inrPdf(line.amountPaise),
      `${inrPdf(line.taxPaise)} (${taxLabel(line.taxRate, line.taxRateBp)})`,
    ]),
    summaryLines,
    template: options.template,
  });

  return {
    filename: `bill-${safeSegment(bill.supplierInvoiceNumber, bill.id)}.pdf`,
    contentType: 'application/pdf',
    bytes,
  };
}

/** Generates a printable `%PDF-1.4` document for a Voucher. */
export function voucherToDocumentPdf(
  voucher: Voucher,
  company: Parameters<typeof toDocumentCompany>[0],
  options: { template?: DocumentPdfTemplate } = {},
): ExportFilePayload {
  const totals = voucherTotals(voucher.lines);
  const typeLabel = voucherTypeLabel(voucher.type);
  const docNum = voucher.number ?? `DRAFT-${voucher.id.slice(0, 8)}`;

  const metadataLines: DocumentPdfMetadataItem[] = [
    { label: 'Voucher type', value: `${typeLabel} voucher` },
    ...(voucher.postedAt
      ? [{ label: 'Posted at', value: formatIsoDate(voucher.postedAt.slice(0, 10)) }]
      : []),
    ...(voucher.reversalOf?.number
      ? [{ label: 'Reverses', value: voucher.reversalOf.number }]
      : []),
    ...(voucher.reversedBy?.number
      ? [{ label: 'Reversed by', value: voucher.reversedBy.number }]
      : []),
  ];

  const summaryLines: DocumentPdfSummaryLine[] = [
    { label: 'Total debit', value: inrPdf(totals.debit), bold: true },
    { label: 'Total credit', value: inrPdf(totals.credit), bold: true },
    {
      label: 'Balance check',
      value: totals.balanced ? 'Balanced' : `Difference ${inrPdf(totals.difference)}`,
    },
  ];

  const bytes = buildDocumentPdf({
    documentType: `${typeLabel} Voucher`,
    documentNumber: docNum,
    company: toDocumentCompany(company),
    party: null,
    documentDate: formatIsoDate(voucher.voucherDate),
    statusLabel: VOUCHER_STATUS_LABELS[voucher.status],
    narration: voucher.narration,
    metadataLines,
    columns: [
      { header: '#', widthWeight: 0.45 },
      { header: 'Ledger', widthWeight: 2.1 },
      { header: 'Party', widthWeight: 1.5 },
      { header: 'Dimensions', widthWeight: 1.6 },
      { header: 'Debit', align: 'right', widthWeight: 1.2 },
      { header: 'Credit', align: 'right', widthWeight: 1.2 },
    ],
    rows: voucher.lines.map((line) => [
      String(line.lineNo),
      line.ledgerName,
      line.partyName ?? '-',
      line.tags.map((tag) => `${tag.dimension}: ${tag.code}`).join(', ') || '-',
      line.debitPaise ? inrPdf(line.debitPaise) : '-',
      line.creditPaise ? inrPdf(line.creditPaise) : '-',
    ]),
    summaryLines,
    template: options.template,
  });

  return {
    filename: `voucher-${safeSegment(voucher.number ?? voucher.id, voucher.id)}.pdf`,
    contentType: 'application/pdf',
    bytes,
  };
}

/** Generates a printable `%PDF-1.4` document for a TA/DA Expense Claim. */
export function claimToDocumentPdf(
  claim: ExpenseClaim,
  company: Parameters<typeof toDocumentCompany>[0],
  options: { template?: DocumentPdfTemplate } = {},
): ExportFilePayload {
  const metadataLines: DocumentPdfMetadataItem[] = [
    { label: 'Method', value: CLAIM_METHOD_LABELS[claim.method] },
    {
      label: 'Travel dates',
      value: `${formatIsoDate(claim.fromDate)} to ${formatIsoDate(claim.toDate)}`,
    },
    { label: 'Route', value: claimRouteLabel(claim) },
    { label: 'Purpose', value: claim.purpose },
    ...(claim.departmentName ? [{ label: 'Department', value: claim.departmentName }] : []),
    ...(claim.clientName ? [{ label: 'Client', value: claim.clientName }] : []),
    ...(claim.employeeGradeCode && claim.employeeGradeName
      ? [{ label: 'Grade', value: `${claim.employeeGradeCode} - ${claim.employeeGradeName}` }]
      : []),
  ];

  const netPayable = Math.max(0, claim.totalPaise - claim.advanceAppliedPaise);
  const summaryLines: DocumentPdfSummaryLine[] = [
    {
      label: 'Claim total',
      value: inrPdf(claim.totalPaise),
      bold: claim.advanceAppliedPaise <= 0,
    },
    ...(claim.advanceAppliedPaise > 0
      ? [
          { label: 'Advance applied', value: inrPdf(claim.advanceAppliedPaise) },
          { label: 'Net payable', value: inrPdf(netPayable), bold: true },
        ]
      : []),
  ];

  const bytes = buildDocumentPdf({
    documentType: 'Expense Claim',
    documentNumber: claim.claimNumber,
    company: toDocumentCompany(company),
    party: {
      label: 'Employee',
      name: claimEmployeeLabel(claim),
    },
    documentDate: formatIsoDate(claim.fromDate),
    statusLabel: CLAIM_STATUS_LABELS[claim.status],
    reference: claim.voucher?.number ?? null,
    projectLabel: claim.projectName,
    siteLabel: claim.siteName,
    narration: claim.narration,
    metadataLines,
    columns: [
      { header: '#', widthWeight: 0.4 },
      { header: 'Date', widthWeight: 0.95 },
      { header: 'Type', widthWeight: 1.15 },
      { header: 'Description', widthWeight: 2.2 },
      { header: 'Expense ledger', widthWeight: 1.5 },
      { header: 'Amount', align: 'right', widthWeight: 1.2 },
    ],
    rows: claim.lines.map((line) => [
      String(line.lineNo),
      formatIsoDate(line.expenseDate),
      CLAIM_LINE_TYPE_LABELS[line.lineType],
      line.description,
      line.ledgerName ?? '-',
      inrPdf(line.amountPaise),
    ]),
    summaryLines,
    template: options.template,
  });

  return {
    filename: `claim-${safeSegment(claim.claimNumber, claim.id)}.pdf`,
    contentType: 'application/pdf',
    bytes,
  };
}

/** Generates a sample `%PDF-1.4` preview for any configurable template type. */
export function sampleDocumentPdf(
  documentType: DocumentTemplateType,
  company: Parameters<typeof toDocumentCompany>[0],
  template: DocumentTemplate,
  options: {
    inflateZlib?: (bytes: Uint8Array) => Uint8Array;
    deflateZlib?: (bytes: Uint8Array) => Uint8Array;
  } = {},
): ExportFilePayload {
  const pdfTemplate = documentTemplateToPdfTemplate(template, options);
  const companyInfo = toDocumentCompany({
    ...company,
    bankDetails:
      company.bankDetails && company.bankDetails.length > 0
        ? company.bankDetails
        : ['State Bank of India | A/C: 000123456789 | IFSC: SBIN0000123'],
  });
  const sampleParty: DocumentPdfParty = {
    label:
      documentType === 'purchase_order'
        ? 'Vendor'
        : documentType === 'expense_claim'
          ? 'Employee'
          : 'Bill To',
    name:
      documentType === 'purchase_order'
        ? 'Apex Concrete & Steel Suppliers'
        : documentType === 'expense_claim'
          ? 'EMP-014 · Rajesh Kulkarni'
          : 'Metro Infrastructure Authority',
    addressLines: ['108 Industrial Estate, Phase II'],
    stateName: 'Maharashtra (27)',
    gstin: documentType === 'expense_claim' ? null : '27AAACM9876E1Z2',
    pan: documentType === 'expense_claim' ? null : 'AAACM9876E',
  };

  const docNumbers: Record<DocumentTemplateType, string> = {
    invoice: 'INV-00001',
    quotation: 'QTN-00001',
    purchase_order: 'PO-00001',
    voucher: 'JV/26-27/0001',
    expense_claim: 'CLM-00001',
  };

  const bytes = buildDocumentPdf({
    documentType: template.title,
    documentNumber: docNumbers[documentType],
    company: companyInfo,
    party: documentType === 'voucher' ? null : sampleParty,
    documentDate: '15 Oct 2026',
    dueDate:
      documentType === 'voucher' || documentType === 'expense_claim' ? null : '14 Nov 2026',
    statusLabel: documentType === 'quotation' ? 'Draft' : 'Posted',
    reference: 'JV/26-27/0001',
    projectLabel: 'PRJ-01 · Elevated Metro Corridor',
    siteLabel: 'Sector 4 Pier Yard',
    placeOfSupplyLabel:
      documentType === 'voucher' || documentType === 'expense_claim'
        ? null
        : 'Maharashtra (27)',
    supplyTypeLabel:
      documentType === 'voucher' || documentType === 'expense_claim'
        ? null
        : 'Intra-state (CGST + SGST)',
    narration: 'Sample narration for layout verification.',
    columns: [
      { header: '#', widthWeight: 0.4 },
      { header: 'Description', widthWeight: 2.6 },
      { header: 'Qty / Units', align: 'right', widthWeight: 0.9 },
      { header: 'Amount', align: 'right', widthWeight: 1.3 },
    ],
    rows: [
      ['1', 'RCC M40 Structural Pour & Finishing', '10.000', inrPdf(10_000_000)],
      ['2', 'Site Mobilisation & Testing', '1.000', inrPdf(2_500_000)],
    ],
    summaryLines: [
      { label: 'Subtotal', value: inrPdf(12_500_000) },
      ...(documentType === 'voucher' || documentType === 'expense_claim'
        ? []
        : [{ label: 'GST (18%)', value: inrPdf(2_250_000) }]),
      {
        label: 'Grand total',
        value: inrPdf(
          documentType === 'voucher' || documentType === 'expense_claim'
            ? 12_500_000
            : 14_750_000,
        ),
        bold: true,
      },
    ],
    template: pdfTemplate,
  });

  return {
    filename: `template-${documentType}-preview.pdf`,
    contentType: 'application/pdf',
    bytes,
  };
}

/** Generates the client period bill PDF: statement rows, CP and closing balance. */
export function clientBillToDocumentPdf(
  bill: ClientBill,
  company: Parameters<typeof toDocumentCompany>[0],
  options: {
    party?: Pick<Party, 'address' | 'stateCode' | 'pincode' | 'pan' | 'gstin'> | null;
    template?: DocumentPdfTemplate;
  } = {},
): ExportFilePayload {
  const s = bill.statement;
  const balance = (paise: number) =>
    paise < 0 ? `${inrPdf(-paise)} Cr` : `${inrPdf(paise)} Dr`;
  const bytes = buildDocumentPdf({
    documentType: 'Client Bill',
    documentNumber: bill.number,
    company: toDocumentCompany(company),
    party: toDocumentParty('Bill To', bill.partyName, options.party?.gstin, options.party),
    documentDate: formatIsoDate(bill.to as IsoDate),
    projectLabel: bill.projectLabel ?? 'All projects',
    metadataLines: [
      {
        label: 'Period',
        value: `${formatIsoDate(s.from as IsoDate)} to ${formatIsoDate(s.to as IsoDate)}`,
      },
    ],
    columns: [
      { header: 'Date', widthWeight: 0.9 },
      { header: 'Particulars', widthWeight: 3.2 },
      { header: 'Debit', align: 'right', widthWeight: 1.1 },
      { header: 'Credit', align: 'right', widthWeight: 1.1 },
      { header: 'Balance', align: 'right', widthWeight: 1.3 },
    ],
    rows: s.rows.map((row) => [
      formatIsoDate(row.date as IsoDate),
      pdfSafeText(row.particulars),
      row.debitPaise ? inrPdf(row.debitPaise) : '',
      row.creditPaise ? inrPdf(row.creditPaise) : '',
      balance(row.balancePaise),
    ]),
    summaryLines: [
      { label: 'Opening balance', value: balance(s.openingPaise) },
      { label: 'Work done this period', value: inrPdf(s.workPaise) },
      {
        label: s.cpOverridden ? 'CP' : `CP @ ${formatCpRate(s.cpRateBp)} (excl. opening balance)`,
        value: inrPdf(s.cpPaise),
      },
      { label: 'Total debit', value: inrPdf(s.totalDebitPaise) },
      { label: 'Received (credit)', value: inrPdf(s.receivedPaise) },
      { label: 'Closing balance', value: balance(s.closingPaise), bold: true },
    ],
    // Reuses the invoice template's branding, but this is a statement, never a "Tax Invoice".
    template: { ...options.template, title: 'Client Bill' },
  });
  return {
    filename: `client-bill-${safeSegment(bill.number, bill.id)}.pdf`,
    contentType: 'application/pdf',
    bytes,
  };
}
