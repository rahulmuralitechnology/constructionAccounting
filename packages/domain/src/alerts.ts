import {
  approvalBlocker,
  approvalDocumentLabel,
  type ApprovalRequest,
} from './approval';
import { type EditRequest } from './edit-request';
import { totalDeductions, type BillDeductions, type BillStatus } from './bill';
import { buildBudgetVsActual } from './budget-vs-actual';
import { billOutstanding } from './debit-note';
import { formatIsoDate, type IsoDate } from './financial-year';
import { invoiceOutstanding, type InvoiceStatus } from './invoice';
import { formatPaise } from './money';
import { daysBetween } from './payables';
import { can, isProjectScoped } from './permissions';
import {
  isPettyCashFundInProjectScope,
  type PettyCashFundSummary,
} from './petty-cash';
import { type ProjectCategoryBudgets, type ProjectStatus } from './project';
import { type ProjectCostEntry } from './project-cost';
import { type CompanyRole } from './users';
import { type VariationStatus } from './variation';

export const ALERT_TYPES = [
  'overdue_receivable',
  'overdue_payable',
  'pending_approval',
  'low_petty_cash',
  'budget_overrun',
] as const;

export type AlertType = (typeof ALERT_TYPES)[number];

export type AlertSeverity = 'error' | 'warning' | 'info';

export const DEFAULT_LOW_PETTY_CASH_PERCENT = 20;
export const MIN_LOW_PETTY_CASH_PERCENT = 1;
export const MAX_LOW_PETTY_CASH_PERCENT = 90;

export const ALERT_TYPE_LABELS: Record<AlertType, string> = {
  overdue_receivable: 'Overdue receivables',
  overdue_payable: 'Overdue payables',
  pending_approval: 'Pending approvals',
  low_petty_cash: 'Low petty cash',
  budget_overrun: 'Budget overruns',
};

export const ALERT_TYPE_DESCRIPTIONS: Record<AlertType, string> = {
  overdue_receivable: 'Posted client invoices past their due date with open collectable balances.',
  overdue_payable: 'Posted supplier bills past their due date with unpaid balances.',
  pending_approval: 'Submitted documents and project variations awaiting your approval decision.',
  low_petty_cash:
    'Active petty cash funds whose expected cash balance is at or below your threshold % of authorized float.',
  budget_overrun: 'Active projects where actual category spending exceeds the configured budget.',
};

export const ALERT_TYPE_SEVERITIES: Record<AlertType, AlertSeverity> = {
  overdue_receivable: 'warning',
  overdue_payable: 'warning',
  pending_approval: 'info',
  low_petty_cash: 'warning',
  budget_overrun: 'error',
};

export const ALERT_SEVERITY_LABELS: Record<AlertSeverity, string> = {
  error: 'Critical',
  warning: 'Warning',
  info: 'Action needed',
};

export function isAlertType(value: unknown): value is AlertType {
  return (ALERT_TYPES as readonly string[]).includes(value as string);
}

export interface UserAlertPreference {
  alertType: AlertType;
  inAppEnabled: boolean;
  emailEnabled: boolean;
  lowPettyCashPercent: number;
  updatedAt: string | null;
}

export interface UpdateAlertPreferenceInput {
  alertType: AlertType;
  inAppEnabled?: boolean;
  emailEnabled?: boolean;
  lowPettyCashPercent?: number;
}

export interface AlertItem {
  id: string;
  alertType: AlertType;
  severity: AlertSeverity;
  companyId: string;
  companyCode: string;
  companyName: string;
  title: string;
  message: string;
  metricLabel: string;
  amountPaise: number | null;
  date: IsoDate | null;
  link: string;
  entityId: string;
}

export interface AlertTypeSummary {
  alertType: AlertType;
  label: string;
  severity: AlertSeverity;
  totalCount: number;
  activeCount: number;
  muted: boolean;
}

export interface NotificationsResponse {
  asAtDate: IsoDate;
  alerts: AlertItem[];
  allAlertsSummaryByType: AlertTypeSummary[];
  preferences: UserAlertPreference[];
  activeCount: number;
  totalUnfilteredCount: number;
  mutedCount: number;
  mutedAlertsCount: number;
  mutedTypesCount: number;
  mutedByType: Record<AlertType, number>;
}

export interface EmailDigestResult {
  sent: boolean;
  recipient: string;
  alertCount: number;
  subject: string | null;
  reason?: string;
}

export interface AlertCompanyContext {
  id: string;
  code: string;
  legalName: string;
  role: CompanyRole | null;
}

export interface OverdueReceivableAlertInput {
  id: string;
  invoiceNumber: string;
  partyName: string;
  dueDate: IsoDate;
  projectId: string | null;
  status?: InvoiceStatus;
  totalPaise: number;
  retentionPaise: number;
  retentionReleasedPaise: number;
  creditNotePaise: number;
  receivedPaise: number;
  nettedPaise: number;
}

export interface OverduePayableAlertInput {
  id: string;
  supplierInvoiceNumber: string;
  partyName: string;
  dueDate: IsoDate;
  status?: BillStatus;
  totalPaise: number;
  tdsPaise: number;
  deductionsPaise?: number;
  deductions?: BillDeductions | null;
  retentionReleasedPaise?: number;
  paidPaise: number;
  debitNotePaise: number;
  nettedPaise?: number;
  lines?: readonly { projectId?: string | null }[];
}

export interface PendingVariationAlertInput {
  id: string;
  projectId: string;
  projectCode: string;
  projectName: string;
  variationNumber: string;
  variationDate: IsoDate;
  title: string;
  amountPaise: number;
  status: VariationStatus;
}

export interface LowPettyCashAlertInput extends Pick<
  PettyCashFundSummary,
  | 'id'
  | 'name'
  | 'authorizedFloatPaise'
  | 'expectedBalancePaise'
  | 'active'
  | 'projectId'
  | 'lastReconciledDate'
> {
  entries?: readonly { projectId: string | null }[];
}

export interface BudgetOverrunProjectInput {
  id: string;
  code: string;
  name: string;
  status: ProjectStatus;
  budgets: Partial<ProjectCategoryBudgets>;
  entries: readonly Pick<ProjectCostEntry, 'category' | 'amountPaise'>[];
}

export function clampLowPettyCashPercent(value: number | undefined | null): number {
  if (value === undefined || value === null || !Number.isFinite(value)) {
    return DEFAULT_LOW_PETTY_CASH_PERCENT;
  }
  const rounded = Math.trunc(value);
  return Math.min(MAX_LOW_PETTY_CASH_PERCENT, Math.max(MIN_LOW_PETTY_CASH_PERCENT, rounded));
}

export function defaultUserAlertPreferences(): UserAlertPreference[] {
  return ALERT_TYPES.map((alertType) => ({
    alertType,
    inAppEnabled: true,
    emailEnabled: true,
    lowPettyCashPercent: DEFAULT_LOW_PETTY_CASH_PERCENT,
    updatedAt: null,
  }));
}

export function normalizeUserAlertPreferences(
  rows: readonly Partial<UserAlertPreference>[],
): UserAlertPreference[] {
  const byType = new Map<AlertType, Partial<UserAlertPreference>>();
  for (const row of rows) {
    if (row.alertType && isAlertType(row.alertType)) {
      byType.set(row.alertType, row);
    }
  }
  return ALERT_TYPES.map((alertType) => {
    const existing = byType.get(alertType);
    return {
      alertType,
      inAppEnabled: existing?.inAppEnabled ?? true,
      emailEnabled: existing?.emailEnabled ?? true,
      lowPettyCashPercent: clampLowPettyCashPercent(existing?.lowPettyCashPercent),
      updatedAt: existing?.updatedAt ?? null,
    };
  });
}

export function validateAlertPreferenceUpdate(
  input: UpdateAlertPreferenceInput,
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!isAlertType(input.alertType)) {
    errors.alertType = 'Choose a valid alert type.';
  }
  if (
    input.lowPettyCashPercent !== undefined &&
    (!Number.isSafeInteger(input.lowPettyCashPercent) ||
      input.lowPettyCashPercent < MIN_LOW_PETTY_CASH_PERCENT ||
      input.lowPettyCashPercent > MAX_LOW_PETTY_CASH_PERCENT)
  ) {
    errors.lowPettyCashPercent = `Enter a whole percentage between ${MIN_LOW_PETTY_CASH_PERCENT} and ${MAX_LOW_PETTY_CASH_PERCENT}.`;
  }
  return errors;
}

export function mergeAlertPreferenceUpdates(
  current: readonly UserAlertPreference[],
  updates: readonly UpdateAlertPreferenceInput[],
  updatedAtIso: string,
): UserAlertPreference[] {
  const normalized = normalizeUserAlertPreferences(current);
  const byType = new Map(normalized.map((pref) => [pref.alertType, pref]));
  for (const update of updates) {
    if (!isAlertType(update.alertType)) continue;
    const prev = byType.get(update.alertType)!;
    byType.set(update.alertType, {
      alertType: update.alertType,
      inAppEnabled: update.inAppEnabled ?? prev.inAppEnabled,
      emailEnabled: update.emailEnabled ?? prev.emailEnabled,
      lowPettyCashPercent:
        update.lowPettyCashPercent !== undefined
          ? clampLowPettyCashPercent(update.lowPettyCashPercent)
          : prev.lowPettyCashPercent,
      updatedAt: updatedAtIso,
    });
  }
  return ALERT_TYPES.map((type) => byType.get(type)!);
}

function formatPercentMetric(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1).replace(/\.0$/, '')}%`;
}

function pluralDays(days: number): string {
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}

export function evaluateOverdueReceivableAlerts(input: {
  company: AlertCompanyContext;
  asAtDate: IsoDate;
  invoices: readonly OverdueReceivableAlertInput[];
  assignedProjectIds?: ReadonlySet<string> | null;
}): AlertItem[] {
  const { company, asAtDate, invoices, assignedProjectIds } = input;
  if (!can(company.role, 'accounting', 'view')) return [];
  const scoped = isProjectScoped(company.role);
  const alerts: AlertItem[] = [];

  for (const inv of invoices) {
    if (inv.status && inv.status !== 'posted') continue;
    if (scoped && (!inv.projectId || !assignedProjectIds?.has(inv.projectId))) continue;
    if (inv.dueDate >= asAtDate) continue;
    const outstandingPaise = invoiceOutstanding(inv);
    if (outstandingPaise <= 0) continue;

    const daysOverdue = daysBetween(inv.dueDate, asAtDate);
    alerts.push({
      id: `overdue_receivable:${company.id}:${inv.id}`,
      alertType: 'overdue_receivable',
      severity: ALERT_TYPE_SEVERITIES.overdue_receivable,
      companyId: company.id,
      companyCode: company.code,
      companyName: company.legalName,
      title: `Overdue invoice ${inv.invoiceNumber}`,
      message: `${inv.partyName} — ${formatPaise(outstandingPaise)} receivable (${pluralDays(daysOverdue)} overdue, due ${formatIsoDate(inv.dueDate)})`,
      metricLabel: `${pluralDays(daysOverdue)} overdue`,
      amountPaise: outstandingPaise,
      date: inv.dueDate,
      link: `/c/${company.id}/invoices/${inv.id}`,
      entityId: inv.id,
    });
  }

  return alerts;
}

export function evaluateOverduePayableAlerts(input: {
  company: AlertCompanyContext;
  asAtDate: IsoDate;
  bills: readonly OverduePayableAlertInput[];
  assignedProjectIds?: ReadonlySet<string> | null;
}): AlertItem[] {
  const { company, asAtDate, bills, assignedProjectIds } = input;
  if (!can(company.role, 'accounting', 'view')) return [];
  const scoped = isProjectScoped(company.role);
  const alerts: AlertItem[] = [];

  for (const bill of bills) {
    if (bill.status && bill.status !== 'posted') continue;
    if (scoped) {
      const lines = bill.lines ?? [];
      const inScope =
        assignedProjectIds !== null &&
        assignedProjectIds !== undefined &&
        lines.some((line) => Boolean(line.projectId && assignedProjectIds.has(line.projectId))) &&
        lines.every((line) => !line.projectId || assignedProjectIds.has(line.projectId));
      if (!inScope) continue;
    }
    if (bill.dueDate >= asAtDate) continue;
    const deductionsPaise = bill.deductionsPaise ?? totalDeductions(bill.deductions);
    const outstandingPaise = billOutstanding({
      totalPaise: bill.totalPaise,
      tdsPaise: bill.tdsPaise,
      deductionsPaise,
      retentionReleasedPaise: bill.retentionReleasedPaise ?? 0,
      paidPaise: bill.paidPaise,
      debitNotePaise: bill.debitNotePaise,
      nettedPaise: bill.nettedPaise ?? 0,
    });
    if (outstandingPaise <= 0) continue;

    const daysOverdue = daysBetween(bill.dueDate, asAtDate);
    alerts.push({
      id: `overdue_payable:${company.id}:${bill.id}`,
      alertType: 'overdue_payable',
      severity: ALERT_TYPE_SEVERITIES.overdue_payable,
      companyId: company.id,
      companyCode: company.code,
      companyName: company.legalName,
      title: `Overdue bill ${bill.supplierInvoiceNumber}`,
      message: `${bill.partyName} — ${formatPaise(outstandingPaise)} payable (${pluralDays(daysOverdue)} overdue, due ${formatIsoDate(bill.dueDate)})`,
      metricLabel: `${pluralDays(daysOverdue)} overdue`,
      amountPaise: outstandingPaise,
      date: bill.dueDate,
      link: `/c/${company.id}/bills/${bill.id}`,
      entityId: bill.id,
    });
  }

  return alerts;
}

export function evaluatePendingApprovalAlerts(input: {
  company: AlertCompanyContext;
  userId: string;
  requests: readonly ApprovalRequest[];
  editRequests?: readonly EditRequest[];
  variations?: readonly PendingVariationAlertInput[];
  assignedProjectIds?: ReadonlySet<string> | null;
}): AlertItem[] {
  const {
    company,
    userId,
    requests,
    editRequests = [],
    variations = [],
    assignedProjectIds,
  } = input;
  const alerts: AlertItem[] = [];
  const actor = { id: userId, role: company.role };
  const scoped = isProjectScoped(company.role);

  for (const request of requests) {
    if (approvalBlocker(request, actor) !== null) continue;
    const submittedDate = request.submittedAt.slice(0, 10) as IsoDate;
    alerts.push({
      id: `pending_approval:${company.id}:request:${request.id}`,
      alertType: 'pending_approval',
      severity: ALERT_TYPE_SEVERITIES.pending_approval,
      companyId: company.id,
      companyCode: company.code,
      companyName: company.legalName,
      title: `Approval needed: ${request.title}`,
      message: `${approvalDocumentLabel(request.documentType)} (${formatPaise(request.amountPaise)}) submitted by ${request.submittedByName}`,
      metricLabel: approvalDocumentLabel(request.documentType),
      amountPaise: request.amountPaise,
      date: /^\d{4}-\d{2}-\d{2}$/.test(submittedDate) ? submittedDate : null,
      link: `/c/${company.id}/approvals`,
      entityId: request.id,
    });
  }

  if (can(company.role, 'accounting', 'approve')) {
    for (const editReq of editRequests) {
      if (editReq.status !== 'pending') continue;
      const requestedDate = editReq.requestedAt.slice(0, 10) as IsoDate;
      alerts.push({
        id: `pending_approval:${company.id}:edit_request:${editReq.id}`,
        alertType: 'pending_approval',
        severity: ALERT_TYPE_SEVERITIES.pending_approval,
        companyId: company.id,
        companyCode: company.code,
        companyName: company.legalName,
        title: `Edit request: ${editReq.documentTitle}`,
        message: `${approvalDocumentLabel(editReq.documentType)} edit requested by ${editReq.requestedByName}: ${editReq.reason}`,
        metricLabel: 'Edit request',
        amountPaise: editReq.originalSnapshot.amountPaise ?? null,
        date: /^\d{4}-\d{2}-\d{2}$/.test(requestedDate) ? requestedDate : null,
        link: `/c/${company.id}/approvals?tab=edit-requests`,
        entityId: editReq.id,
      });
    }
  }

  if (can(company.role, 'projects', 'approve')) {
    for (const variation of variations) {
      if (variation.status !== 'pending') continue;
      if (scoped && !assignedProjectIds?.has(variation.projectId)) continue;
      alerts.push({
        id: `pending_approval:${company.id}:variation:${variation.id}`,
        alertType: 'pending_approval',
        severity: ALERT_TYPE_SEVERITIES.pending_approval,
        companyId: company.id,
        companyCode: company.code,
        companyName: company.legalName,
        title: `Variation approval: ${variation.variationNumber} · ${variation.title}`,
        message: `${variation.projectCode} · ${variation.projectName} — ${formatPaise(variation.amountPaise)} pending approval`,
        metricLabel: 'Project variation',
        amountPaise: variation.amountPaise,
        date: variation.variationDate,
        link: `/c/${company.id}/projects/${variation.projectId}`,
        entityId: variation.id,
      });
    }
  }

  return alerts;
}

export function evaluateLowPettyCashAlerts(input: {
  company: AlertCompanyContext;
  funds: readonly LowPettyCashAlertInput[];
  lowPettyCashPercent?: number;
  assignedProjectIds?: ReadonlySet<string> | null;
}): AlertItem[] {
  const { company, funds, assignedProjectIds } = input;
  if (!can(company.role, 'accounting', 'view')) return [];
  const thresholdPercent = clampLowPettyCashPercent(input.lowPettyCashPercent);
  const scoped = isProjectScoped(company.role);
  const alerts: AlertItem[] = [];

  for (const fund of funds) {
    if (!fund.active || fund.authorizedFloatPaise <= 0) continue;
    if (scoped) {
      const entries = fund.entries ?? [];
      if (
        !assignedProjectIds ||
        !isPettyCashFundInProjectScope({ projectId: fund.projectId, entries }, assignedProjectIds)
      ) {
        continue;
      }
    }

    const thresholdPaise = Math.round((fund.authorizedFloatPaise * thresholdPercent) / 100);
    if (fund.expectedBalancePaise > thresholdPaise) continue;

    const actualPercent = (fund.expectedBalancePaise / fund.authorizedFloatPaise) * 100;
    const pctLabel = formatPercentMetric(actualPercent);
    alerts.push({
      id: `low_petty_cash:${company.id}:${fund.id}`,
      alertType: 'low_petty_cash',
      severity: ALERT_TYPE_SEVERITIES.low_petty_cash,
      companyId: company.id,
      companyCode: company.code,
      companyName: company.legalName,
      title: `Low petty cash: ${fund.name}`,
      message: `${fund.name} balance is ${formatPaise(fund.expectedBalancePaise)} (${pctLabel} of ${formatPaise(fund.authorizedFloatPaise)} authorized float; threshold ${thresholdPercent}%)`,
      metricLabel: `${pctLabel} of float`,
      amountPaise: fund.expectedBalancePaise,
      date: fund.lastReconciledDate,
      link: `/c/${company.id}/petty-cash/${fund.id}`,
      entityId: fund.id,
    });
  }

  return alerts;
}

export function evaluateBudgetOverrunAlerts(input: {
  company: AlertCompanyContext;
  projects: readonly BudgetOverrunProjectInput[];
  assignedProjectIds?: ReadonlySet<string> | null;
}): AlertItem[] {
  const { company, projects, assignedProjectIds } = input;
  if (!can(company.role, 'projects', 'view')) return [];
  const scoped = isProjectScoped(company.role);
  const alerts: AlertItem[] = [];

  for (const project of projects) {
    if (project.status !== 'active') continue;
    if (scoped && !assignedProjectIds?.has(project.id)) continue;

    const report = buildBudgetVsActual({
      budgets: project.budgets,
      entries: project.entries,
    });

    for (const row of report.rows) {
      if (row.budgetPaise <= 0 || row.status !== 'over') continue;
      const pctLabel =
        row.variancePercent === null
          ? ''
          : `${Number.isInteger(row.variancePercent) ? row.variancePercent : row.variancePercent.toFixed(2)}%`;
      alerts.push({
        id: `budget_overrun:${company.id}:${project.id}:${row.category}`,
        alertType: 'budget_overrun',
        severity: ALERT_TYPE_SEVERITIES.budget_overrun,
        companyId: company.id,
        companyCode: company.code,
        companyName: company.legalName,
        title: `Budget overrun: ${project.code} · ${project.name} (${row.label})`,
        message: `${row.label} actual ${formatPaise(row.actualPaise)} exceeds budget ${formatPaise(row.budgetPaise)} by ${formatPaise(row.variancePaise)} (${pctLabel} overspend)`,
        metricLabel: `${pctLabel} overspend`,
        amountPaise: row.variancePaise,
        date: null,
        link: `/c/${company.id}/projects/${project.id}`,
        entityId: project.id,
      });
    }
  }

  return alerts;
}

const SEVERITY_RANK: Record<AlertSeverity, number> = { error: 0, warning: 1, info: 2 };
const ALERT_TYPE_RANK = new Map<AlertType, number>(
  ALERT_TYPES.map((type, index) => [type, index]),
);

function compareAlerts(a: AlertItem, b: AlertItem): number {
  return (
    SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
    (ALERT_TYPE_RANK.get(a.alertType) ?? 99) - (ALERT_TYPE_RANK.get(b.alertType) ?? 99) ||
    a.companyName.localeCompare(b.companyName, 'en-IN', { sensitivity: 'base' }) ||
    a.title.localeCompare(b.title, 'en-IN', { sensitivity: 'base' }) ||
    a.id.localeCompare(b.id)
  );
}

export function buildAlertDigest(input: {
  asAtDate: IsoDate;
  alerts: readonly AlertItem[];
  preferences: readonly Partial<UserAlertPreference>[];
}): NotificationsResponse {
  const preferences = normalizeUserAlertPreferences(input.preferences);
  const prefMap = new Map(preferences.map((pref) => [pref.alertType, pref]));
  const sortedAll = [...input.alerts].sort(compareAlerts);

  const totalByType: Record<AlertType, number> = {
    overdue_receivable: 0,
    overdue_payable: 0,
    pending_approval: 0,
    low_petty_cash: 0,
    budget_overrun: 0,
  };
  const mutedByType: Record<AlertType, number> = {
    overdue_receivable: 0,
    overdue_payable: 0,
    pending_approval: 0,
    low_petty_cash: 0,
    budget_overrun: 0,
  };

  const activeAlerts: AlertItem[] = [];
  for (const alert of sortedAll) {
    totalByType[alert.alertType] += 1;
    const pref = prefMap.get(alert.alertType)!;
    if (pref.inAppEnabled) {
      activeAlerts.push(alert);
    } else {
      mutedByType[alert.alertType] += 1;
    }
  }

  const allAlertsSummaryByType: AlertTypeSummary[] = ALERT_TYPES.map((alertType) => {
    const pref = prefMap.get(alertType)!;
    const totalCount = totalByType[alertType];
    const muted = !pref.inAppEnabled;
    return {
      alertType,
      label: ALERT_TYPE_LABELS[alertType],
      severity: ALERT_TYPE_SEVERITIES[alertType],
      totalCount,
      activeCount: muted ? 0 : totalCount,
      muted,
    };
  });

  const mutedCount = sortedAll.length - activeAlerts.length;
  const mutedTypesCount = preferences.filter((pref) => !pref.inAppEnabled).length;

  return {
    asAtDate: input.asAtDate,
    alerts: activeAlerts,
    allAlertsSummaryByType,
    preferences,
    activeCount: activeAlerts.length,
    totalUnfilteredCount: sortedAll.length,
    mutedCount,
    mutedAlertsCount: mutedCount,
    mutedTypesCount,
    mutedByType,
  };
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
}

export interface EmailAlertDigest {
  to: string;
  subject: string;
  text: string;
  html: string;
  alertCount: number;
}

export function buildEmailAlertDigest(input: {
  user: { email: string; displayName: string };
  alerts: readonly AlertItem[];
  preferences: readonly Partial<UserAlertPreference>[];
  appBaseUrl: string;
}): EmailAlertDigest | null {
  const preferences = normalizeUserAlertPreferences(input.preferences);
  const prefMap = new Map(preferences.map((pref) => [pref.alertType, pref]));

  const matching = [...input.alerts]
    .filter((alert) => {
      const pref = prefMap.get(alert.alertType);
      return Boolean(pref && pref.inAppEnabled && pref.emailEnabled);
    })
    .sort(compareAlerts);

  if (matching.length === 0) return null;

  const baseUrl = input.appBaseUrl.replace(/\/+$/, '');
  const subject = `LedgerWorks alert digest (${matching.length} ${matching.length === 1 ? 'alert' : 'alerts'})`;

  const lines = [
    `Hi ${input.user.displayName},`,
    '',
    `You have ${matching.length} active LedgerWorks ${matching.length === 1 ? 'alert' : 'alerts'}:`,
    '',
    ...matching.map(
      (alert, index) =>
        `${index + 1}. [${ALERT_SEVERITY_LABELS[alert.severity]}] ${ALERT_TYPE_LABELS[alert.alertType]} — ${alert.companyCode} · ${alert.companyName}\n` +
        `   ${alert.title}\n` +
        `   ${alert.message}\n` +
        `   Open: ${baseUrl}${alert.link}`,
    ),
    '',
    `Manage alert preferences: ${baseUrl}/notifications`,
  ];

  const htmlItems = matching
    .map(
      (alert) =>
        `<li style="margin-bottom:12px;">` +
        `<strong>[${escapeHtml(ALERT_SEVERITY_LABELS[alert.severity])}] ${escapeHtml(ALERT_TYPE_LABELS[alert.alertType])}</strong> ` +
        `<span>(${escapeHtml(alert.companyCode)} &middot; ${escapeHtml(alert.companyName)})</span><br/>` +
        `<span>${escapeHtml(alert.title)}</span><br/>` +
        `<span style="color:#475569;">${escapeHtml(alert.message)}</span><br/>` +
        `<a href="${escapeHtml(`${baseUrl}${alert.link}`)}">Open in LedgerWorks</a>` +
        `</li>`,
    )
    .join('');

  const html =
    `<div style="font-family:system-ui,-apple-system,sans-serif;line-height:1.5;color:#0f172a;">` +
    `<p>Hi ${escapeHtml(input.user.displayName)},</p>` +
    `<p>You have <strong>${matching.length}</strong> active LedgerWorks ${matching.length === 1 ? 'alert' : 'alerts'}:</p>` +
    `<ol>${htmlItems}</ol>` +
    `<p><a href="${escapeHtml(`${baseUrl}/notifications`)}">Manage alert settings in Notification Centre</a></p>` +
    `</div>`;

  return {
    to: input.user.email,
    subject,
    text: lines.join('\n'),
    html,
    alertCount: matching.length,
  };
}
