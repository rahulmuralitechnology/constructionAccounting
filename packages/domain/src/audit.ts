export type AuditAction =
  | 'create'
  | 'edit'
  | 'approve'
  | 'post'
  | 'reverse'
  | 'void'
  | 'export'
  | 'deactivate'
  | 'reactivate'
  | 'assign'
  | 'unassign'
  | 'delete'
  | 'close'
  | 'reopen'
  | 'upload'
  | 'submit'
  | 'reject'
  | 'return'
  | 'pay';

export const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
  create: 'Created',
  edit: 'Edited',
  approve: 'Approved',
  post: 'Posted',
  reverse: 'Reversed',
  void: 'Voided',
  export: 'Exported',
  deactivate: 'Deactivated',
  reactivate: 'Reactivated',
  assign: 'Assigned',
  unassign: 'Unassigned',
  delete: 'Deleted',
  close: 'Closed',
  reopen: 'Reopened',
  upload: 'Uploaded',
  submit: 'Submitted',
  reject: 'Rejected',
  return: 'Returned',
  pay: 'Paid',
};

/** Records whose history can be viewed. */
export type AuditEntityType =
  | 'accounting_period'
  | 'approval_workflow'
  | 'bill'
  | 'company'
  | 'dimension_value'
  | 'financial_year'
  | 'ledger'
  | 'ledger_group'
  | 'opening_balances'
  | 'party'
  | 'payment'
  | 'project'
  | 'voucher'
  | 'voucher_series';

export interface AuditChange {
  field: string;
  label: string;
  before: string | null;
  after: string | null;
}

export interface AuditEntry {
  id: string;
  action: AuditAction;
  actorName: string;
  occurredAt: string;
  changes: AuditChange[];
  summary: string | null;
}

export type Displayable = string | number | boolean | null | undefined;

/**
 * Field-by-field differences between two versions of a record, as display strings.
 * `fields` maps each tracked field to its label; `format` turns raw values into readable text.
 */
export function diffRecords<T extends object>(
  before: Partial<T> | null,
  after: Partial<T>,
  fields: Partial<Record<keyof T & string, string>>,
  format: (field: keyof T & string, value: Displayable) => string | null = defaultFormat,
): AuditChange[] {
  const read = (record: Partial<T>, field: keyof T & string) => record[field] as Displayable;
  const changes: AuditChange[] = [];
  for (const [field, label] of Object.entries(fields) as [keyof T & string, string][]) {
    const previous = before ? format(field, read(before, field)) : null;
    const next = format(field, read(after, field));
    if (previous !== next) changes.push({ field, label, before: previous, after: next });
  }
  return changes;
}

function defaultFormat(_field: string, value: Displayable): string | null {
  if (value === null || value === undefined || value === '') return null;
  return String(value);
}
