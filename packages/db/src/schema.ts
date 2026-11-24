import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgPolicy,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

const timestamptz = (name: string) => timestamp(name, { withTimezone: true });

/** Single-row table describing this installation; written by the seed script. */
export const systemInfo = pgTable('system_info', {
  id: smallint('id').primaryKey().default(1),
  deploymentId: uuid('deployment_id').notNull(),
  appVersion: text('app_version').notNull(),
  seededAt: timestamptz('seeded_at').notNull().defaultNow(),
});

/** `invited`: created by an administrator, no password until the invitation is accepted. */
export const userStatus = pgEnum('user_status', ['active', 'disabled', 'invited']);

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey(),
    /** Always stored in lower case. */
    email: text('email').notNull(),
    displayName: text('display_name').notNull(),
    /** Null until an invited user sets their password. */
    passwordHash: text('password_hash'),
    status: userStatus('status').notNull().default('active'),
    /** Set by an administrator; sign-in is refused until the user sets a new password. */
    passwordResetRequired: boolean('password_reset_required').notNull().default(false),
    /** Authenticator secret, AES-256-GCM encrypted with MFA_ENCRYPTION_KEY. */
    mfaSecret: text('mfa_secret'),
    mfaEnabledAt: timestamptz('mfa_enabled_at'),
    /** Secret shown during enrolment, kept until the user confirms it with a code. */
    mfaPendingSecret: text('mfa_pending_secret'),
    /** Last accepted 30-second time step, so a code cannot be used twice. */
    mfaLastUsedStep: integer('mfa_last_used_step'),
    /** Set by an administrator; the user must enrol before using the app. */
    mfaRequired: boolean('mfa_required').notNull().default(false),
    /** The group owner: manages companies and has access to all of them. */
    isOwner: boolean('is_owner').notNull().default(false),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [uniqueIndex('users_email_key').on(table.email)],
);

export const mfaRecoveryCodes = pgTable(
  'mfa_recovery_codes',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** HMAC-SHA-256 of the normalised code. */
    codeHash: text('code_hash').notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    usedAt: timestamptz('used_at'),
  },
  (table) => [uniqueIndex('mfa_recovery_codes_user_code_key').on(table.userId, table.codeHash)],
);

/** Issued after a correct password when the user has MFA; exchanged for a session with a code. */
export const mfaChallenges = pgTable(
  'mfa_challenges',
  {
    id: uuid('id').primaryKey(),
    tokenHash: text('token_hash').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    client: text('client').notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    expiresAt: timestamptz('expires_at').notNull(),
    failedAttempts: smallint('failed_attempts').notNull().default(0),
    usedAt: timestamptz('used_at'),
  },
  (table) => [uniqueIndex('mfa_challenges_token_hash_key').on(table.tokenHash)],
);

export const sessionClient = pgEnum('session_client', ['web', 'desktop']);

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey(),
    /** SHA-256 of the session token; the token itself is never stored. */
    tokenHash: text('token_hash').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    client: sessionClient('client').notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    lastSeenAt: timestamptz('last_seen_at').notNull().defaultNow(),
    expiresAt: timestamptz('expires_at').notNull(),
    revokedAt: timestamptz('revoked_at'),
    revokedReason: text('revoked_reason'),
  },
  (table) => [
    uniqueIndex('sessions_token_hash_key').on(table.tokenHash),
    index('sessions_user_id_idx').on(table.userId),
  ],
);

export const passwordResetTokens = pgTable(
  'password_reset_tokens',
  {
    id: uuid('id').primaryKey(),
    /** SHA-256 of the token sent by email; the token itself is never stored. */
    tokenHash: text('token_hash').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** Null when the user requested the reset; otherwise the administrator who forced it. */
    requestedBy: uuid('requested_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    expiresAt: timestamptz('expires_at').notNull(),
    usedAt: timestamptz('used_at'),
  },
  (table) => [
    uniqueIndex('password_reset_tokens_token_hash_key').on(table.tokenHash),
    index('password_reset_tokens_user_id_idx').on(table.userId, table.createdAt),
  ],
);

export const companyStatus = pgEnum('company_status', ['active', 'inactive']);

/** A legal entity in the group. Each keeps its own books. */
export const companies = pgTable(
  'companies',
  {
    id: uuid('id').primaryKey(),
    /** Short upper-case code shown in the company switcher and used in document numbers. */
    code: text('code').notNull(),
    legalName: text('legal_name').notNull(),
    tradeName: text('trade_name'),
    entityType: text('entity_type').notNull(),
    addressLine1: text('address_line1').notNull(),
    addressLine2: text('address_line2'),
    city: text('city').notNull(),
    /** GST state code, e.g. 27 for Maharashtra. */
    stateCode: text('state_code').notNull(),
    pincode: text('pincode').notNull(),
    pan: text('pan'),
    gstin: text('gstin'),
    /** Corporate identity number, or LLPIN for an LLP. */
    cin: text('cin'),
    tan: text('tan'),
    contactName: text('contact_name'),
    contactEmail: text('contact_email'),
    contactPhone: text('contact_phone'),
    currency: text('currency').notNull().default('INR'),
    /** 1–12; Indian financial years start in April. */
    fyStartMonth: smallint('fy_start_month').notNull().default(4),
    status: companyStatus('status').notNull().default('active'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
    deactivatedAt: timestamptz('deactivated_at'),
  },
  (table) => [
    uniqueIndex('companies_code_key').on(table.code),
    uniqueIndex('companies_gstin_key').on(table.gstin),
  ],
);

/** Built-in roles a user can hold in a company. The group Owner is `users.is_owner` instead. */
export const companyRole = pgEnum('company_role', [
  'company_admin',
  'accountant',
  'project_manager',
  'approver',
  'cashier',
  'auditor',
]);

/** Which companies a non-owner user may open, and their role in each. Owners open every company. */
export const companyMembers = pgTable(
  'company_members',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    role: companyRole('role').notNull().default('auditor'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.companyId] }),
    index('company_members_company_id_idx').on(table.companyId),
  ],
);

export const userInvitations = pgTable(
  'user_invitations',
  {
    id: uuid('id').primaryKey(),
    /** SHA-256 of the token sent by email; the token itself is never stored. */
    tokenHash: text('token_hash').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    invitedBy: uuid('invited_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    expiresAt: timestamptz('expires_at').notNull(),
    acceptedAt: timestamptz('accepted_at'),
    revokedAt: timestamptz('revoked_at'),
  },
  (table) => [
    uniqueIndex('user_invitations_token_hash_key').on(table.tokenHash),
    index('user_invitations_user_id_idx').on(table.userId),
  ],
);

/**
 * Row-level security for company-owned tables: rows are visible and writable only while the
 * transaction's `app.company_id` setting (see withCompany in the server) names their company.
 * With no company set, nothing is visible.
 */
const companyIsolation = (table: string) =>
  pgPolicy(`${table}_company_isolation`, {
    for: 'all',
    using: sql`company_id = nullif(current_setting('app.company_id', true), '')::uuid`,
    withCheck: sql`company_id = nullif(current_setting('app.company_id', true), '')::uuid`,
  });

export const ledgerNature = pgEnum('ledger_nature', [
  'asset',
  'liability',
  'equity',
  'income',
  'expense',
]);

/**
 * Groups that organise the chart of accounts. Each company has five primary groups (one per
 * nature, no parent); every other group sits under one and shares its nature.
 */
export const ledgerGroups = pgTable(
  'ledger_groups',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    parentId: uuid('parent_id').references((): AnyPgColumn => ledgerGroups.id),
    name: text('name').notNull(),
    nature: ledgerNature('nature').notNull(),
    isPrimary: boolean('is_primary').notNull().default(false),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('ledger_groups_company_name_key').on(table.companyId, table.name),
    uniqueIndex('ledger_groups_primary_key')
      .on(table.companyId, table.nature)
      .where(sql`${table.isPrimary}`),
    index('ledger_groups_parent_idx').on(table.parentId),
    check(
      'ledger_groups_primary_has_no_parent',
      sql`${table.isPrimary} = (${table.parentId} is null)`,
    ),
    companyIsolation('ledger_groups'),
  ],
);

/**
 * `nature` mirrors the group's nature; a trigger (migration 0010) keeps it in step and files
 * ledgers without a group under the primary group for their nature.
 */
export const ledgers = pgTable(
  'ledgers',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    groupId: uuid('group_id')
      .notNull()
      .references(() => ledgerGroups.id),
    name: text('name').notNull(),
    nature: ledgerNature('nature').notNull(),
    /** Dimensions ('project', 'cost_code', ...) every posted line on this ledger must carry. */
    requiredDimensions: text('required_dimensions')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('ledgers_company_name_key').on(table.companyId, table.name),
    index('ledgers_group_idx').on(table.groupId),
    companyIsolation('ledgers'),
  ],
);

export const dimensionKind = pgEnum('dimension_kind', [
  'site',
  'department',
  'cost_code',
  'cost_centre',
]);

/** Values of the configurable cost dimensions; projects have their own table. */
export const dimensionValues = pgTable(
  'dimension_values',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    kind: dimensionKind('kind').notNull(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    active: boolean('active').notNull().default(true),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('dimension_values_company_kind_code_key').on(
      table.companyId,
      table.kind,
      table.code,
    ),
    companyIsolation('dimension_values'),
  ],
);

export const partyType = pgEnum('party_type', [
  'customer',
  'supplier',
  'subcontractor',
  'labour_contractor',
  'employee',
  'other',
]);

/** Customers, suppliers, contractors, employees and other parties a company deals with. */
export const parties = pgTable(
  'parties',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    code: text('code').notNull(),
    name: text('name').notNull(),
    type: partyType('type').notNull(),
    contactName: text('contact_name').notNull().default(''),
    phone: text('phone').notNull().default(''),
    email: text('email').notNull().default(''),
    address: text('address').notNull().default(''),
    stateCode: text('state_code').notNull().default(''),
    pincode: text('pincode').notNull().default(''),
    pan: text('pan').notNull().default(''),
    gstin: text('gstin').notNull().default(''),
    paymentTermsDays: integer('payment_terms_days'),
    creditLimitPaise: bigint('credit_limit_paise', { mode: 'number' }),
    active: boolean('active').notNull().default(true),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('parties_company_code_key').on(table.companyId, table.code),
    companyIsolation('parties'),
  ],
);

export const attachmentEntity = pgEnum('attachment_entity', ['party', 'bill']);

/** Files kept in object storage, linked to the record they support. */
export const attachments = pgTable(
  'attachments',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    entityType: attachmentEntity('entity_type').notNull(),
    entityId: uuid('entity_id').notNull(),
    category: text('category').notNull(),
    fileName: text('file_name').notNull(),
    contentType: text('content_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    /** Object key in the attachments bucket. */
    storageKey: text('storage_key').notNull(),
    uploadedById: uuid('uploaded_by_id')
      .notNull()
      .references(() => users.id),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('attachments_entity_idx').on(table.entityType, table.entityId),
    companyIsolation('attachments'),
  ],
);

export const periodStatus = pgEnum('period_status', ['open', 'soft_closed', 'closed']);

/** A trigger (migration 0011) rejects years that overlap another year of the same company. */
export const yearStatus = pgEnum('year_status', ['open', 'closed']);

export const financialYears = pgTable(
  'financial_years',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    label: text('label').notNull(),
    startDate: date('start_date').notNull(),
    endDate: date('end_date').notNull(),
    status: yearStatus('status').notNull().default('open'),
    closedBy: text('closed_by'),
    closedAt: timestamptz('closed_at'),
    /** The journal that moved the year's profit or loss to retained earnings. */
    closingVoucherId: uuid('closing_voucher_id').references((): AnyPgColumn => vouchers.id),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('financial_years_company_start_key').on(table.companyId, table.startDate),
    check('financial_years_dates', sql`${table.startDate} < ${table.endDate}`),
    companyIsolation('financial_years'),
  ],
);

export const accountingPeriods = pgTable(
  'accounting_periods',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    financialYearId: uuid('financial_year_id')
      .notNull()
      .references(() => financialYears.id),
    periodNo: smallint('period_no').notNull(),
    label: text('label').notNull(),
    startDate: date('start_date').notNull(),
    endDate: date('end_date').notNull(),
    status: periodStatus('status').notNull().default('open'),
    /** Manual close checklist confirmations: check key to who confirmed it and when. */
    checklist: jsonb('checklist')
      .$type<Record<string, { by: string; at: string }>>()
      .notNull()
      .default({}),
    closedBy: text('closed_by'),
    closedAt: timestamptz('closed_at'),
  },
  (table) => [
    uniqueIndex('accounting_periods_year_no_key').on(table.financialYearId, table.periodNo),
    index('accounting_periods_company_dates_idx').on(table.companyId, table.startDate),
    companyIsolation('accounting_periods'),
  ],
);

export const voucherType = pgEnum('voucher_type', ['receipt', 'payment', 'journal', 'adjustment']);
export const voucherStatus = pgEnum('voucher_status', ['draft', 'posted']);

export const vouchers = pgTable(
  'vouchers',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    type: voucherType('type').notNull(),
    status: voucherStatus('status').notNull().default('draft'),
    /** Assigned when the voucher is posted. */
    number: text('number'),
    voucherDate: date('voucher_date').notNull(),
    narration: text('narration').notNull().default(''),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    postedAt: timestamptz('posted_at'),
    /** A request to post this voucher into a closed month, and its approval. */
    lateEntryReason: text('late_entry_reason'),
    lateEntryRequestedBy: text('late_entry_requested_by'),
    lateEntryRequestedById: uuid('late_entry_requested_by_id').references(() => users.id),
    lateEntryRequestedAt: timestamptz('late_entry_requested_at'),
    lateEntryApprovedBy: text('late_entry_approved_by'),
    lateEntryApprovedAt: timestamptz('late_entry_approved_at'),
    /** Set on a reversal voucher: the posted voucher it cancels. */
    reversalOfId: uuid('reversal_of_id').references((): AnyPgColumn => vouchers.id),
  },
  (table) => [
    index('vouchers_company_date_idx').on(table.companyId, table.voucherDate),
    uniqueIndex('vouchers_reversal_of_key')
      .on(table.reversalOfId)
      .where(sql`${table.reversalOfId} is not null`),
    uniqueIndex('vouchers_company_number_key')
      .on(table.companyId, table.number)
      .where(sql`${table.number} is not null`),
    companyIsolation('vouchers'),
  ],
);

/** Numbering rule and running counter per company, voucher type and financial year. */
export const voucherNumberSeries = pgTable(
  'voucher_number_series',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    financialYearId: uuid('financial_year_id')
      .notNull()
      .references(() => financialYears.id),
    voucherType: voucherType('voucher_type').notNull(),
    prefix: text('prefix').notNull(),
    padding: smallint('padding').notNull(),
    nextNumber: integer('next_number').notNull().default(1),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('voucher_number_series_key').on(
      table.companyId,
      table.financialYearId,
      table.voucherType,
    ),
    check('voucher_number_series_next_positive', sql`${table.nextNumber} >= 1`),
    companyIsolation('voucher_number_series'),
  ],
);

/** Amounts in paise; each line is either a debit or a credit. */
export const voucherLines = pgTable(
  'voucher_lines',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    voucherId: uuid('voucher_id')
      .notNull()
      .references(() => vouchers.id, { onDelete: 'cascade' }),
    /** Restricted: a ledger with transactions cannot be deleted. */
    ledgerId: uuid('ledger_id')
      .notNull()
      .references(() => ledgers.id, { onDelete: 'restrict' }),
    lineNo: integer('line_no').notNull(),
    debitPaise: bigint('debit_paise', { mode: 'number' }).notNull().default(0),
    creditPaise: bigint('credit_paise', { mode: 'number' }).notNull().default(0),
    projectId: uuid('project_id').references((): AnyPgColumn => projects.id, {
      onDelete: 'restrict',
    }),
    siteId: uuid('site_id').references(() => dimensionValues.id, { onDelete: 'restrict' }),
    departmentId: uuid('department_id').references(() => dimensionValues.id, {
      onDelete: 'restrict',
    }),
    costCodeId: uuid('cost_code_id').references(() => dimensionValues.id, {
      onDelete: 'restrict',
    }),
    costCentreId: uuid('cost_centre_id').references(() => dimensionValues.id, {
      onDelete: 'restrict',
    }),
    partyId: uuid('party_id').references(() => parties.id, { onDelete: 'restrict' }),
  },
  (table) => [
    uniqueIndex('voucher_lines_voucher_line_key').on(table.voucherId, table.lineNo),
    index('voucher_lines_ledger_idx').on(table.ledgerId),
    check(
      'voucher_lines_one_side',
      sql`${table.debitPaise} >= 0 and ${table.creditPaise} >= 0 and (${table.debitPaise} = 0) <> (${table.creditPaise} = 0)`,
    ),
    companyIsolation('voucher_lines'),
  ],
);

export const billStatus = pgEnum('bill_status', [
  'draft',
  'submitted',
  'approved',
  'rejected',
  'posted',
]);

/** Supplier, subcontractor and labour contractor invoices received by the company. */
export const bills = pgTable(
  'bills',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    partyId: uuid('party_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'restrict' }),
    supplierInvoiceNumber: text('supplier_invoice_number').notNull(),
    invoiceDate: date('invoice_date', { mode: 'string' }).notNull(),
    dueDate: date('due_date', { mode: 'string' }).notNull(),
    narration: text('narration').notNull().default(''),
    status: billStatus('status').notNull().default('draft'),
    subtotalPaise: bigint('subtotal_paise', { mode: 'number' }).notNull(),
    taxPaise: bigint('tax_paise', { mode: 'number' }).notNull(),
    totalPaise: bigint('total_paise', { mode: 'number' }).notNull(),
    /** Income-tax section TDS is withheld under, e.g. `194C`; null when none applies. */
    tdsSection: text('tds_section'),
    tdsRateBp: integer('tds_rate_bp').notNull().default(0),
    tdsPaise: bigint('tds_paise', { mode: 'number' }).notNull().default(0),
    /** The journal voucher created when the bill was posted. */
    voucherId: uuid('voucher_id').references((): AnyPgColumn => vouchers.id, {
      onDelete: 'restrict',
    }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('bills_party_idx').on(table.partyId),
    check('bills_due_after_invoice', sql`${table.dueDate} >= ${table.invoiceDate}`),
    check(
      'bills_tds_within_total',
      sql`${table.tdsPaise} >= 0 and ${table.tdsPaise} <= ${table.totalPaise}`,
    ),
    companyIsolation('bills'),
  ],
);

export const billLines = pgTable(
  'bill_lines',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    billId: uuid('bill_id')
      .notNull()
      .references(() => bills.id, { onDelete: 'cascade' }),
    lineNo: integer('line_no').notNull(),
    description: text('description').notNull(),
    ledgerId: uuid('ledger_id')
      .notNull()
      .references(() => ledgers.id, { onDelete: 'restrict' }),
    quantityMilli: bigint('quantity_milli', { mode: 'number' }).notNull(),
    ratePaise: bigint('rate_paise', { mode: 'number' }).notNull(),
    taxRate: integer('tax_rate').notNull(),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    taxPaise: bigint('tax_paise', { mode: 'number' }).notNull(),
    projectId: uuid('project_id').references((): AnyPgColumn => projects.id, {
      onDelete: 'restrict',
    }),
    siteId: uuid('site_id').references(() => dimensionValues.id, { onDelete: 'restrict' }),
  },
  (table) => [
    uniqueIndex('bill_lines_bill_line_key').on(table.billId, table.lineNo),
    check('bill_lines_positive', sql`${table.quantityMilli} > 0 and ${table.ratePaise} >= 0`),
    companyIsolation('bill_lines'),
  ],
);

export const paymentMode = pgEnum('payment_mode', [
  'bank_transfer',
  'cheque',
  'cash',
  'card',
  'other',
]);

/** Money paid to a supplier, posted as a payment voucher and allocated to their bills. */
export const supplierPayments = pgTable(
  'supplier_payments',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    partyId: uuid('party_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'restrict' }),
    paymentDate: date('payment_date', { mode: 'string' }).notNull(),
    mode: paymentMode('mode').notNull(),
    reference: text('reference').notNull().default(''),
    paidFromLedgerId: uuid('paid_from_ledger_id')
      .notNull()
      .references(() => ledgers.id, { onDelete: 'restrict' }),
    narration: text('narration').notNull().default(''),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    voucherId: uuid('voucher_id')
      .notNull()
      .references((): AnyPgColumn => vouchers.id, { onDelete: 'restrict' }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('supplier_payments_party_idx').on(table.partyId),
    check('supplier_payments_positive', sql`${table.amountPaise} > 0`),
    companyIsolation('supplier_payments'),
  ],
);

export const paymentAllocations = pgTable(
  'payment_allocations',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    paymentId: uuid('payment_id')
      .notNull()
      .references(() => supplierPayments.id, { onDelete: 'cascade' }),
    billId: uuid('bill_id')
      .notNull()
      .references(() => bills.id, { onDelete: 'restrict' }),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
  },
  (table) => [
    uniqueIndex('payment_allocations_payment_bill_key').on(table.paymentId, table.billId),
    index('payment_allocations_bill_idx').on(table.billId),
    check('payment_allocations_positive', sql`${table.amountPaise} > 0`),
    companyIsolation('payment_allocations'),
  ],
);

export const approvalDocumentType = pgEnum('approval_document_type', [
  'bill',
  'expense',
  'payment',
  'claim',
  'journal',
  'invoice',
]);
export const approvalStatus = pgEnum('approval_status', [
  'pending',
  'approved',
  'rejected',
  'returned',
]);
export const approvalAction = pgEnum('approval_action', ['submit', 'approve', 'reject', 'return']);

export interface ApprovalStepRow {
  name: string;
  approverRole: (typeof companyRole.enumValues)[number];
  minAmountPaise?: number | null;
  projectId?: string | null;
}

/** Approval steps a company has configured for one kind of document. */
export const approvalWorkflows = pgTable(
  'approval_workflows',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    documentType: approvalDocumentType('document_type').notNull(),
    steps: jsonb('steps').$type<ApprovalStepRow[]>().notNull(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('approval_workflows_company_type_key').on(table.companyId, table.documentType),
    companyIsolation('approval_workflows'),
  ],
);

/**
 * One submission of a document for approval. The steps are copied from the workflow at
 * submission so later workflow changes do not affect documents already in progress.
 */
export const approvalRequests = pgTable(
  'approval_requests',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    documentType: approvalDocumentType('document_type').notNull(),
    documentId: uuid('document_id').notNull(),
    title: text('title').notNull(),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    status: approvalStatus('status').notNull().default('pending'),
    currentStep: integer('current_step').notNull().default(0),
    steps: jsonb('steps').$type<ApprovalStepRow[]>().notNull(),
    submittedBy: uuid('submitted_by')
      .notNull()
      .references(() => users.id),
    submittedAt: timestamptz('submitted_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('approval_requests_document_idx').on(table.documentType, table.documentId),
    index('approval_requests_status_idx').on(table.companyId, table.status),
    uniqueIndex('approval_requests_one_pending_key')
      .on(table.documentType, table.documentId)
      .where(sql`${table.status} = 'pending'`),
    companyIsolation('approval_requests'),
  ],
);

export const approvalEvents = pgTable(
  'approval_events',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    requestId: uuid('request_id')
      .notNull()
      .references(() => approvalRequests.id, { onDelete: 'cascade' }),
    action: approvalAction('action').notNull(),
    stepName: text('step_name'),
    actorId: uuid('actor_id')
      .notNull()
      .references(() => users.id),
    actorName: text('actor_name').notNull(),
    comment: text('comment').notNull().default(''),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('approval_events_request_idx').on(table.requestId),
    companyIsolation('approval_events'),
  ],
);

export const projectStatus = pgEnum('project_status', ['active', 'closed']);

export const projects = pgTable(
  'projects',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    code: text('code').notNull(),
    name: text('name').notNull(),
    status: projectStatus('status').notNull().default('active'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('projects_company_code_key').on(table.companyId, table.code),
    companyIsolation('projects'),
  ],
);

/** Project team. Project-scoped roles (Project Manager) only see projects they are assigned to. */
export const projectMembers = pgTable(
  'project_members',
  {
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.userId] }),
    index('project_members_user_id_idx').on(table.userId, table.companyId),
    companyIsolation('project_members'),
  ],
);

export const auditAction = pgEnum('audit_action', [
  'create',
  'edit',
  'approve',
  'post',
  'reverse',
  'void',
  'export',
  'deactivate',
  'reactivate',
  'assign',
  'unassign',
  'delete',
  'close',
  'reopen',
  'upload',
  'submit',
  'reject',
  'return',
  'pay',
]);

/** Balances brought forward into the company's first financial year, one row per ledger and project. */
export const openingBalances = pgTable(
  'opening_balances',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    financialYearId: uuid('financial_year_id')
      .notNull()
      .references(() => financialYears.id),
    /** Restricted: a ledger with an opening balance cannot be deleted. */
    ledgerId: uuid('ledger_id')
      .notNull()
      .references(() => ledgers.id, { onDelete: 'restrict' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'restrict' }),
    lineNo: integer('line_no').notNull(),
    debitPaise: bigint('debit_paise', { mode: 'number' }).notNull().default(0),
    creditPaise: bigint('credit_paise', { mode: 'number' }).notNull().default(0),
  },
  (table) => [
    unique('opening_balances_year_ledger_project_key')
      .on(table.financialYearId, table.ledgerId, table.projectId)
      .nullsNotDistinct(),
    index('opening_balances_ledger_idx').on(table.ledgerId),
    check(
      'opening_balances_one_side',
      sql`${table.debitPaise} >= 0 and ${table.creditPaise} >= 0 and (${table.debitPaise} = 0) <> (${table.creditPaise} = 0)`,
    ),
    companyIsolation('opening_balances'),
  ],
);

/**
 * Append-only history of changes to company records. A trigger (migration 0008) rejects UPDATE
 * and DELETE for every role, and the API role is not granted those privileges.
 */
export const auditLog = pgTable(
  'audit_log',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    entityType: text('entity_type').notNull(),
    entityId: uuid('entity_id').notNull(),
    action: auditAction('action').notNull(),
    /** No foreign key: a cascading update would be rejected by the append-only trigger. */
    actorId: uuid('actor_id'),
    /** Kept so the history still reads correctly if the user is renamed or removed. */
    actorName: text('actor_name').notNull(),
    occurredAt: timestamptz('occurred_at').notNull().defaultNow(),
    changes: jsonb('changes').$type<AuditChangeRow[]>().notNull().default([]),
    summary: text('summary'),
  },
  (table) => [
    index('audit_log_entity_idx').on(table.companyId, table.entityType, table.entityId),
    companyIsolation('audit_log'),
  ],
);

export interface AuditChangeRow {
  field: string;
  label: string;
  before: string | null;
  after: string | null;
}

export const deviceStatus = pgEnum('device_status', ['pending', 'approved', 'revoked']);

/** Desktop installations. The ID is generated by the device; approval is group-wide. */
export const devices = pgTable(
  'devices',
  {
    id: uuid('id').primaryKey(),
    /** SHA-256 of the device's secret token. */
    tokenHash: text('token_hash').notNull(),
    name: text('name').notNull(),
    platform: text('platform').notNull(),
    status: deviceStatus('status').notNull().default('pending'),
    numberPrefix: text('number_prefix'),
    requestedBy: uuid('requested_by').references(() => users.id, { onDelete: 'set null' }),
    requestedAt: timestamptz('requested_at').notNull().defaultNow(),
    approvedBy: uuid('approved_by').references(() => users.id, { onDelete: 'set null' }),
    approvedAt: timestamptz('approved_at'),
    revokedAt: timestamptz('revoked_at'),
    lastSeenAt: timestamptz('last_seen_at').notNull().defaultNow(),
  },
  (table) => [uniqueIndex('devices_number_prefix_key').on(table.numberPrefix)],
);

/** Every sign-in attempt, including unknown emails, so lockout does not reveal which accounts exist. */
export const loginAttempts = pgTable(
  'login_attempts',
  {
    id: uuid('id').primaryKey(),
    email: text('email').notNull(),
    ipAddress: text('ip_address').notNull(),
    succeeded: boolean('succeeded').notNull(),
    attemptedAt: timestamptz('attempted_at').notNull().defaultNow(),
  },
  (table) => [
    index('login_attempts_email_idx').on(table.email, table.attemptedAt),
    index('login_attempts_ip_idx').on(table.ipAddress, table.attemptedAt),
  ],
);
