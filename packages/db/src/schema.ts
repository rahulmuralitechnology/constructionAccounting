import {
  bigint,
  bigserial,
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
    /** Desktop installation ID that opened this session, so de-registering revokes it immediately. */
    deviceId: uuid('device_id'),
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
    index('sessions_device_id_idx').on(table.deviceId),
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

/** Built-in company role. The Owner is system-wide (`users.is_owner`); non-owner company users are Accountants. */
export const companyRole = pgEnum('company_role', ['accountant']);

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
    role: companyRole('role').notNull().default('accountant'),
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

export const projectCostCategory = pgEnum('project_cost_category', [
  'labour',
  'subcontractor',
  'material',
  'equipment',
  'travel',
  'other',
]);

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
    /** Optional default project cost category for expense ledgers. */
    costCategory: projectCostCategory('cost_category'),
    /** Dimensions ('project', 'cost_code', ...) every posted line on this ledger must carry. */
    requiredDimensions: text('required_dimensions')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** Optional default tax code applied when this ledger is selected on bills/invoices/expenses. */
    defaultTaxCodeId: uuid('default_tax_code_id').references((): AnyPgColumn => taxCodes.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('ledgers_company_name_key').on(table.companyId, table.name),
    index('ledgers_group_idx').on(table.groupId),
    companyIsolation('ledgers'),
  ],
);

export const projectStatus = pgEnum('project_status', ['active', 'on_hold', 'completed', 'closed']);

export const dimensionKind = pgEnum('dimension_kind', [
  'site',
  'department',
  'cost_code',
  'cost_centre',
]);

/** Values of the configurable cost dimensions; sites may also belong to a specific project. */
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
    /** Optional parent project when `kind = 'site'`. */
    projectId: uuid('project_id').references((): AnyPgColumn => projects.id, {
      onDelete: 'restrict',
    }),
    /** Optional address / location when `kind = 'site'`. */
    location: text('location').notNull().default(''),
    /** Optional site manager when `kind = 'site'`. */
    managerUserId: uuid('manager_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    /** Lifecycle status when `kind = 'site'`; `active` mirrors `status <> 'closed'`. */
    status: projectStatus('status').notNull().default('active'),
    active: boolean('active').notNull().default(true),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('dimension_values_company_kind_code_key').on(
      table.companyId,
      table.kind,
      table.code,
    ),
    index('dimension_values_project_idx').on(table.projectId),
    index('dimension_values_company_search_trgm_idx').using(
      'gin',
      table.companyId,
      table.code.op('gin_trgm_ops'),
      table.name.op('gin_trgm_ops'),
      table.location.op('gin_trgm_ops'),
    ),
    check(
      'dimension_values_site_fields_only',
      sql`${table.kind} = 'site' or (${table.projectId} is null and ${table.managerUserId} is null and ${table.location} = '')`,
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
    /** Optional TA/DA employee grade when `type = 'employee'`. */
    gradeId: uuid('grade_id').references((): AnyPgColumn => employeeGrades.id, {
      onDelete: 'restrict',
    }),
    /** Optional default tax code applied when raising bills or invoices for this party. */
    defaultTaxCodeId: uuid('default_tax_code_id').references((): AnyPgColumn => taxCodes.id, {
      onDelete: 'set null',
    }),
    /** Optional default TDS section applied when entering bills for this party (e.g. `194C`). */
    defaultTdsSection: text('default_tds_section'),
    active: boolean('active').notNull().default(true),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('parties_company_code_key')
      .on(table.companyId, table.code)
      .where(sql`${table.type} = 'customer'`),
    uniqueIndex('parties_shared_code_key')
      .on(table.code)
      .where(sql`${table.type} <> 'customer'`),
    index('parties_company_search_trgm_idx').using(
      'gin',
      table.companyId,
      table.code.op('gin_trgm_ops'),
      table.name.op('gin_trgm_ops'),
      table.contactName.op('gin_trgm_ops'),
      table.gstin.op('gin_trgm_ops'),
      table.pan.op('gin_trgm_ops'),
      table.phone.op('gin_trgm_ops'),
      table.email.op('gin_trgm_ops'),
    ),
    index('parties_search_trgm_idx').using(
      'gin',
      table.code.op('gin_trgm_ops'),
      table.name.op('gin_trgm_ops'),
      table.contactName.op('gin_trgm_ops'),
      table.gstin.op('gin_trgm_ops'),
      table.pan.op('gin_trgm_ops'),
      table.phone.op('gin_trgm_ops'),
      table.email.op('gin_trgm_ops'),
    ),
    pgPolicy('parties_company_isolation', {
      for: 'all',
      using: sql`nullif(current_setting('app.company_id', true), '')::uuid is not null and (type <> 'customer' or company_id = nullif(current_setting('app.company_id', true), '')::uuid)`,
      withCheck: sql`nullif(current_setting('app.company_id', true), '')::uuid is not null and (type <> 'customer' or company_id = nullif(current_setting('app.company_id', true), '')::uuid)`,
    }),
  ],
);

/**
 * Per-company defaults for a party (`grade_id`, `default_tax_code_id`).
 * Allows shared non-client contacts to carry company-specific TA/DA grades and tax codes
 * without leaking or overwriting another company's configuration.
 */
export const partyCompanySettings = pgTable(
  'party_company_settings',
  {
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    partyId: uuid('party_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'cascade' }),
    gradeId: uuid('grade_id').references((): AnyPgColumn => employeeGrades.id, {
      onDelete: 'restrict',
    }),
    defaultTaxCodeId: uuid('default_tax_code_id').references((): AnyPgColumn => taxCodes.id, {
      onDelete: 'set null',
    }),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.companyId, table.partyId] }),
    index('party_company_settings_party_idx').on(table.partyId),
    companyIsolation('party_company_settings'),
  ],
);

export const attachmentEntity = pgEnum('attachment_entity', [
  'party',
  'bill',
  'invoice',
  'expense',
  'claim',
  'petty_cash',
  'payment',
  'receipt',
]);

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
    pgPolicy('attachments_company_isolation', {
      for: 'all',
      using: sql`nullif(current_setting('app.company_id', true), '')::uuid is not null and (company_id = nullif(current_setting('app.company_id', true), '')::uuid or (entity_type = 'party' and exists (select 1 from parties p where p.id = attachments.entity_id and p.type <> 'customer')))`,
      withCheck: sql`company_id = nullif(current_setting('app.company_id', true), '')::uuid`,
    }),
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
    /** Approved device that posted this voucher offline using its device number series, if any. */
    deviceId: uuid('device_id').references((): AnyPgColumn => devices.id, { onDelete: 'set null' }),
    voucherDate: date('voucher_date').notNull(),
    narration: text('narration').notNull().default(''),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
    postedAt: timestamptz('posted_at'),
    /** Set on a reversal voucher: the posted voucher it cancels. */
    reversalOfId: uuid('reversal_of_id').references((): AnyPgColumn => vouchers.id),
  },
  (table) => [
    index('vouchers_company_date_idx').on(table.companyId, table.voucherDate),
    index('vouchers_company_status_date_idx').on(table.companyId, table.status, table.voucherDate),
    index('vouchers_company_date_created_idx').on(
      table.companyId,
      table.voucherDate,
      table.createdAt,
    ),
    index('vouchers_company_search_trgm_idx').using(
      'gin',
      table.companyId,
      table.number.op('gin_trgm_ops'),
      table.narration.op('gin_trgm_ops'),
    ),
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
    index('voucher_lines_voucher_idx').on(table.voucherId),
    index('voucher_lines_ledger_idx').on(table.ledgerId),
    index('voucher_lines_company_ledger_idx').on(table.companyId, table.ledgerId),
    index('voucher_lines_company_project_idx').on(table.companyId, table.projectId),
    check(
      'voucher_lines_one_side',
      sql`${table.debitPaise} >= 0 and ${table.creditPaise} >= 0 and (${table.debitPaise} = 0) <> (${table.creditPaise} = 0)`,
    ),
    companyIsolation('voucher_lines'),
  ],
);

export const billStatus = pgEnum('bill_status', ['draft', 'posted']);

export const billableStatus = pgEnum('billable_status', [
  'non_billable',
  'billable',
  'pending_review',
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
    /** Supplier GSTIN recorded on this bill; blank when unregistered or not recorded. */
    supplierGstin: text('supplier_gstin').notNull().default(''),
    /** GST state code of the place of supply; blank treats the supply as within the company state. */
    placeOfSupply: text('place_of_supply').notNull().default(''),
    /** GST charged as IGST rather than CGST and SGST. */
    interState: boolean('inter_state').notNull().default(false),
    cgstPaise: bigint('cgst_paise', { mode: 'number' }).notNull().default(0),
    sgstPaise: bigint('sgst_paise', { mode: 'number' }).notNull().default(0),
    igstPaise: bigint('igst_paise', { mode: 'number' }).notNull().default(0),
    /** Whether input tax credit (ITC) may be claimed on this bill. */
    inputTaxEligible: boolean('input_tax_eligible').notNull().default(true),
    /** Reason input tax is ineligible (e.g. Section 17(5) blocked credit). */
    inputTaxIneligibleReason: text('input_tax_ineligible_reason').notNull().default(''),
    /** Income-tax section TDS is withheld under, e.g. `194C`; null when none applies. */
    tdsSection: text('tds_section'),
    tdsRateBp: integer('tds_rate_bp').notNull().default(0),
    tdsPaise: bigint('tds_paise', { mode: 'number' }).notNull().default(0),
    /** Subcontractor deductions withheld from the gross bill (F5.05). */
    advanceRecoveryPaise: bigint('advance_recovery_paise', { mode: 'number' }).notNull().default(0),
    retentionPaise: bigint('retention_paise', { mode: 'number' }).notNull().default(0),
    recoveryPaise: bigint('recovery_paise', { mode: 'number' }).notNull().default(0),
    otherDeductionPaise: bigint('other_deduction_paise', { mode: 'number' }).notNull().default(0),
    otherDeductionNote: text('other_deduction_note').notNull().default(''),
    /** Sum of the four deductions above. */
    deductionsPaise: bigint('deductions_paise', { mode: 'number' }).notNull().default(0),
    /** Retention payable ledger the retention was credited to when the bill was posted. */
    retentionLedgerId: uuid('retention_ledger_id').references(() => ledgers.id, {
      onDelete: 'restrict',
    }),
    /** The journal voucher created when the bill was posted. */
    voucherId: uuid('voucher_id').references((): AnyPgColumn => vouchers.id, {
      onDelete: 'restrict',
    }),
    /** The recurring bill template this draft was generated from, and which occurrence. */
    recurringBillId: uuid('recurring_bill_id').references((): AnyPgColumn => recurringBills.id, {
      onDelete: 'restrict',
    }),
    recurringIndex: integer('recurring_index'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('bills_party_idx').on(table.partyId),
    index('bills_company_status_due_idx').on(table.companyId, table.status, table.dueDate),
    index('bills_company_status_invoice_date_idx').on(
      table.companyId,
      table.status,
      table.invoiceDate,
    ),
    index('bills_company_invoice_date_created_idx').on(
      table.companyId,
      table.invoiceDate,
      table.createdAt,
    ),
    index('bills_voucher_idx').on(table.voucherId),
    index('bills_company_search_trgm_idx').using(
      'gin',
      table.companyId,
      table.supplierInvoiceNumber.op('gin_trgm_ops'),
      table.narration.op('gin_trgm_ops'),
    ),
    uniqueIndex('bills_recurring_occurrence_key').on(table.recurringBillId, table.recurringIndex),
    check('bills_due_after_invoice', sql`${table.dueDate} >= ${table.invoiceDate}`),
    check(
      'bills_tds_within_total',
      sql`${table.tdsPaise} >= 0 and ${table.tdsPaise} <= ${table.totalPaise}`,
    ),
    check(
      'bills_deductions_valid',
      sql`${table.advanceRecoveryPaise} >= 0 and ${table.retentionPaise} >= 0 and ${table.recoveryPaise} >= 0 and ${table.otherDeductionPaise} >= 0 and ${table.deductionsPaise} = ${table.advanceRecoveryPaise} + ${table.retentionPaise} + ${table.recoveryPaise} + ${table.otherDeductionPaise} and ${table.deductionsPaise} + ${table.tdsPaise} <= ${table.totalPaise}`,
    ),
    check(
      'bills_gst_split_non_negative',
      sql`${table.cgstPaise} >= 0 and ${table.sgstPaise} >= 0 and ${table.igstPaise} >= 0`,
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
    taxCodeId: uuid('tax_code_id').references((): AnyPgColumn => taxCodes.id, {
      onDelete: 'set null',
    }),
    taxRateBp: integer('tax_rate_bp'),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    taxPaise: bigint('tax_paise', { mode: 'number' }).notNull(),
    projectId: uuid('project_id').references((): AnyPgColumn => projects.id, {
      onDelete: 'restrict',
    }),
    siteId: uuid('site_id').references(() => dimensionValues.id, { onDelete: 'restrict' }),
    costCategory: projectCostCategory('cost_category'),
    billableStatus: billableStatus('billable_status').notNull().default('non_billable'),
    clientId: uuid('client_id').references(() => parties.id, { onDelete: 'restrict' }),
    billedInvoiceId: uuid('billed_invoice_id').references((): AnyPgColumn => invoices.id, {
      onDelete: 'restrict',
    }),
  },
  (table) => [
    uniqueIndex('bill_lines_bill_line_key').on(table.billId, table.lineNo),
    index('bill_lines_bill_idx').on(table.billId),
    index('bill_lines_project_idx').on(table.projectId),
    index('bill_lines_company_project_idx').on(table.companyId, table.projectId),
    index('bill_lines_billable_idx').on(table.companyId, table.billableStatus),
    index('bill_lines_client_idx').on(table.clientId),
    index('bill_lines_billed_invoice_idx').on(table.billedInvoiceId),
    check('bill_lines_positive', sql`${table.quantityMilli} > 0 and ${table.ratePaise} >= 0`),
    check(
      'bill_lines_tax_rate_bp_valid',
      sql`${table.taxRateBp} is null or (${table.taxRateBp} >= 0 and ${table.taxRateBp} <= 10000)`,
    ),
    check(
      'bill_lines_billable_requires_links',
      sql`${table.billableStatus} <> 'billable' or ${table.projectId} is not null`,
    ),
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
    bankReference: text('bank_reference').notNull().default(''),
    chequeDate: date('cheque_date', { mode: 'string' }),
    paidFromLedgerId: uuid('paid_from_ledger_id')
      .notNull()
      .references(() => ledgers.id, { onDelete: 'restrict' }),
    narration: text('narration').notNull().default(''),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    advancePaise: bigint('advance_paise', { mode: 'number' }).notNull().default(0),
    advanceLedgerId: uuid('advance_ledger_id').references(() => ledgers.id, {
      onDelete: 'restrict',
    }),
    projectId: uuid('project_id').references((): AnyPgColumn => projects.id, {
      onDelete: 'restrict',
    }),
    isBillable: boolean('is_billable').notNull().default(false),
    billedInvoiceId: uuid('billed_invoice_id').references((): AnyPgColumn => invoices.id, {
      onDelete: 'set null',
    }),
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
    index('supplier_payments_project_idx').on(table.projectId),
    check('supplier_payments_positive', sql`${table.amountPaise} > 0`),
    check(
      'supplier_payments_advance_bounds',
      sql`${table.advancePaise} >= 0 and ${table.advancePaise} <= ${table.amountPaise}`,
    ),
    check(
      'supplier_payments_advance_ledger_required',
      sql`${table.advancePaise} = 0 or ${table.advanceLedgerId} is not null`,
    ),
    check(
      'supplier_payments_billable_requires_project',
      sql`not ${table.isBillable} or ${table.projectId} is not null`,
    ),
    check(
      'supplier_payments_billed_requires_billable',
      sql`${table.billedInvoiceId} is null or ${table.isBillable} = true`,
    ),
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
    isAdvanceAdjustment: boolean('is_advance_adjustment').notNull().default(false),
    adjustmentDate: date('adjustment_date', { mode: 'string' }),
    voucherId: uuid('voucher_id').references((): AnyPgColumn => vouchers.id, {
      onDelete: 'restrict',
    }),
    allocatedAt: timestamptz('allocated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('payment_allocations_direct_payment_bill_key')
      .on(table.paymentId, table.billId)
      .where(sql`${table.isAdvanceAdjustment} = false`),
    index('payment_allocations_payment_idx').on(table.paymentId),
    index('payment_allocations_bill_idx').on(table.billId),
    check('payment_allocations_positive', sql`${table.amountPaise} > 0`),
    companyIsolation('payment_allocations'),
  ],
);

/** A debit note reducing a posted bill, posted as its own journal voucher. */
export const debitNotes = pgTable(
  'debit_notes',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    billId: uuid('bill_id')
      .notNull()
      .references(() => bills.id, { onDelete: 'restrict' }),
    noteDate: date('note_date', { mode: 'string' }).notNull(),
    reason: text('reason').notNull(),
    returnLedgerId: uuid('return_ledger_id')
      .notNull()
      .references(() => ledgers.id, { onDelete: 'restrict' }),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    taxRate: integer('tax_rate').notNull(),
    taxPaise: bigint('tax_paise', { mode: 'number' }).notNull(),
    totalPaise: bigint('total_paise', { mode: 'number' }).notNull(),
    voucherId: uuid('voucher_id')
      .notNull()
      .references((): AnyPgColumn => vouchers.id, { onDelete: 'restrict' }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('debit_notes_bill_idx').on(table.billId),
    check('debit_notes_positive', sql`${table.amountPaise} > 0`),
    companyIsolation('debit_notes'),
  ],
);

export const recurringBillCategory = pgEnum('recurring_bill_category', [
  'rent',
  'utilities',
  'subscription',
  'other',
]);
export const recurringFrequency = pgEnum('recurring_frequency', ['monthly', 'quarterly', 'yearly']);
export const recurringBillAction = pgEnum('recurring_bill_action', ['draft', 'reminder']);

/** Template for a bill that repeats on a schedule: rent, utilities, subscriptions. */
export const recurringBills = pgTable(
  'recurring_bills',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    name: text('name').notNull(),
    category: recurringBillCategory('category').notNull(),
    partyId: uuid('party_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'restrict' }),
    ledgerId: uuid('ledger_id')
      .notNull()
      .references(() => ledgers.id, { onDelete: 'restrict' }),
    projectId: uuid('project_id').references((): AnyPgColumn => projects.id, {
      onDelete: 'restrict',
    }),
    description: text('description').notNull(),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    taxRate: integer('tax_rate').notNull(),
    frequency: recurringFrequency('frequency').notNull(),
    startDate: date('start_date', { mode: 'string' }).notNull(),
    endDate: date('end_date', { mode: 'string' }),
    action: recurringBillAction('action').notNull(),
    reminderDays: integer('reminder_days').notNull().default(0),
    /** Occurrences already generated or skipped; the next bill is this occurrence. */
    nextIndex: integer('next_index').notNull().default(0),
    active: boolean('active').notNull().default(true),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('recurring_bills_party_idx').on(table.partyId),
    check('recurring_bills_positive', sql`${table.amountPaise} > 0 and ${table.nextIndex} >= 0`),
    check(
      'recurring_bills_end_after_start',
      sql`${table.endDate} is null or ${table.endDate} >= ${table.startDate}`,
    ),
    companyIsolation('recurring_bills'),
  ],
);

export const invoiceStatus = pgEnum('invoice_status', ['draft', 'posted']);

/** Invoices the company raises on its clients; posting creates the customer receivable. */
export const invoices = pgTable(
  'invoices',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    /** Company-assigned number, e.g. `INV-00001`, unique within the company. */
    invoiceNumber: text('invoice_number').notNull(),
    partyId: uuid('party_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'restrict' }),
    invoiceDate: date('invoice_date', { mode: 'string' }).notNull(),
    dueDate: date('due_date', { mode: 'string' }).notNull(),
    projectId: uuid('project_id').references((): AnyPgColumn => projects.id, {
      onDelete: 'restrict',
    }),
    siteId: uuid('site_id').references(() => dimensionValues.id, { onDelete: 'restrict' }),
    /** Customer GSTIN recorded on this invoice; blank when unregistered or not recorded. */
    customerGstin: text('customer_gstin').notNull().default(''),
    /** GST state code of the place of supply; blank when not recorded. */
    placeOfSupply: text('place_of_supply').notNull().default(''),
    /** GST charged as IGST rather than CGST and SGST. */
    interState: boolean('inter_state').notNull().default(false),
    narration: text('narration').notNull().default(''),
    status: invoiceStatus('status').notNull().default('draft'),
    subtotalPaise: bigint('subtotal_paise', { mode: 'number' }).notNull(),
    taxPaise: bigint('tax_paise', { mode: 'number' }).notNull(),
    cgstPaise: bigint('cgst_paise', { mode: 'number' }).notNull().default(0),
    sgstPaise: bigint('sgst_paise', { mode: 'number' }).notNull().default(0),
    igstPaise: bigint('igst_paise', { mode: 'number' }).notNull().default(0),
    totalPaise: bigint('total_paise', { mode: 'number' }).notNull(),
    /** Billing mode that produced this invoice: manual standard, exact-cost (F5.10), cost-plus (F5.11), agreed-rate (F5.12), milestone (F5.13), variation (F5.15), or project-period. */
    billingMode: text('billing_mode').notNull().default('standard'),
    /** Cost-plus contract markup applied when `billingMode === 'cost_plus'`, or total profit % on `project_period`. */
    billingMarkupType: text('billing_markup_type').notNull().default('none'),
    billingMarkupRateBp: integer('billing_markup_rate_bp').notNull().default(0),
    markupPaise: bigint('markup_paise', { mode: 'number' }).notNull().default(0),
    /** Project period billing range, profit mode, deferred unbilled total, client advances, and signed opening/closing balances. */
    billingPeriodFrom: date('billing_period_from', { mode: 'string' }),
    billingPeriodTo: date('billing_period_to', { mode: 'string' }),
    profitMode: text('profit_mode').notNull().default('none'),
    amountNotBilledPaise: bigint('amount_not_billed_paise', { mode: 'number' })
      .notNull()
      .default(0),
    advanceAdjustedPaise: bigint('advance_adjusted_paise', { mode: 'number' }).notNull().default(0),
    openingBalancePaise: bigint('opening_balance_paise', { mode: 'number' }).notNull().default(0),
    closingBalancePaise: bigint('closing_balance_paise', { mode: 'number' }).notNull().default(0),
    /** Period bill edit lock state and owner unlock request metadata. */
    periodEditLockStatus: text('period_edit_lock_status').notNull().default('locked'),
    periodUnlockRequestedBy: uuid('period_unlock_requested_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    periodUnlockRequestedAt: timestamptz('period_unlock_requested_at'),
    periodUnlockRequestReason: text('period_unlock_request_reason').notNull().default(''),
    periodUnlockedBy: uuid('period_unlocked_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    periodUnlockedAt: timestamptz('period_unlocked_at'),
    periodUnlockDecisionNote: text('period_unlock_decision_note').notNull().default(''),
    /** Retention holdback rate in basis points, and the amount held until `retentionReleaseDate`. */
    retentionRateBp: integer('retention_rate_bp').notNull().default(0),
    retentionPaise: bigint('retention_paise', { mode: 'number' }).notNull().default(0),
    retentionReleaseDate: date('retention_release_date', { mode: 'string' }),
    /** Asset ledger holding retained money separately until released; set at posting. */
    retentionLedgerId: uuid('retention_ledger_id').references(() => ledgers.id, {
      onDelete: 'restrict',
    }),
    /** The journal voucher created when the invoice was posted. */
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
    uniqueIndex('invoices_company_number_key').on(table.companyId, table.invoiceNumber),
    index('invoices_party_idx').on(table.partyId),
    index('invoices_company_status_due_idx').on(table.companyId, table.status, table.dueDate),
    index('invoices_company_status_invoice_date_idx').on(
      table.companyId,
      table.status,
      table.invoiceDate,
    ),
    index('invoices_company_invoice_date_number_idx').on(
      table.companyId,
      table.invoiceDate,
      table.invoiceNumber,
    ),
    index('invoices_project_idx').on(table.projectId),
    index('invoices_voucher_idx').on(table.voucherId),
    index('invoices_company_search_trgm_idx').using(
      'gin',
      table.companyId,
      table.invoiceNumber.op('gin_trgm_ops'),
      table.narration.op('gin_trgm_ops'),
    ),
    check('invoices_due_after_invoice', sql`${table.dueDate} >= ${table.invoiceDate}`),
    check(
      'invoices_retention_within_total',
      sql`${table.retentionPaise} >= 0 and ${table.retentionPaise} <= ${table.totalPaise}`,
    ),
    check(
      'invoices_retention_release_date',
      sql`(${table.retentionPaise} = 0 and ${table.retentionReleaseDate} is null) or (${table.retentionPaise} > 0 and ${table.retentionReleaseDate} is not null and ${table.retentionReleaseDate} >= ${table.invoiceDate})`,
    ),
    check(
      'invoices_billing_mode_valid',
      sql`${table.billingMode} in ('standard', 'exact_cost', 'cost_plus', 'agreed_rate', 'milestone', 'variation', 'project_period')`,
    ),
    check(
      'invoices_billing_markup_type_valid',
      sql`${table.billingMarkupType} in ('none', 'percent', 'fixed')`,
    ),
    check('invoices_billing_markup_rate_non_negative', sql`${table.billingMarkupRateBp} >= 0`),
    check('invoices_markup_non_negative', sql`${table.markupPaise} >= 0`),
    check('invoices_profit_mode_valid', sql`${table.profitMode} in ('none', 'per_entry', 'total')`),
    check('invoices_amount_not_billed_non_negative', sql`${table.amountNotBilledPaise} >= 0`),
    check('invoices_advance_adjusted_non_negative', sql`${table.advanceAdjustedPaise} >= 0`),
    check(
      'invoices_gst_split_non_negative',
      sql`${table.cgstPaise} >= 0 and ${table.sgstPaise} >= 0 and ${table.igstPaise} >= 0`,
    ),
    check(
      'invoices_period_edit_lock_status_valid',
      sql`${table.periodEditLockStatus} in ('locked', 'unlock_requested', 'unlocked')`,
    ),
    index('invoices_period_unlock_requested_idx')
      .on(table.companyId, table.periodEditLockStatus)
      .where(
        sql`${table.billingMode} = 'project_period' and ${table.periodEditLockStatus} = 'unlock_requested'`,
      ),
    companyIsolation('invoices'),
  ],
);

export const invoiceLines = pgTable(
  'invoice_lines',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => invoices.id, { onDelete: 'cascade' }),
    lineNo: integer('line_no').notNull(),
    description: text('description').notNull(),
    ledgerId: uuid('ledger_id')
      .notNull()
      .references(() => ledgers.id, { onDelete: 'restrict' }),
    quantityMilli: bigint('quantity_milli', { mode: 'number' }).notNull(),
    ratePaise: bigint('rate_paise', { mode: 'number' }).notNull(),
    taxRate: integer('tax_rate').notNull(),
    taxCodeId: uuid('tax_code_id').references((): AnyPgColumn => taxCodes.id, {
      onDelete: 'set null',
    }),
    taxRateBp: integer('tax_rate_bp'),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    taxPaise: bigint('tax_paise', { mode: 'number' }).notNull(),
  },
  (table) => [
    uniqueIndex('invoice_lines_invoice_line_key').on(table.invoiceId, table.lineNo),
    index('invoice_lines_invoice_idx').on(table.invoiceId),
    check('invoice_lines_positive', sql`${table.quantityMilli} > 0 and ${table.ratePaise} >= 0`),
    check(
      'invoice_lines_tax_rate_bp_valid',
      sql`${table.taxRateBp} is null or (${table.taxRateBp} >= 0 and ${table.taxRateBp} <= 10000)`,
    ),
    companyIsolation('invoice_lines'),
  ],
);

/** Money received from a customer, posted as a receipt voucher and allocated now or later. */
export const customerReceipts = pgTable(
  'customer_receipts',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    partyId: uuid('party_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'restrict' }),
    projectId: uuid('project_id').references((): AnyPgColumn => projects.id, {
      onDelete: 'restrict',
    }),
    receiptDate: date('receipt_date', { mode: 'string' }).notNull(),
    mode: paymentMode('mode').notNull(),
    reference: text('reference').notNull().default(''),
    bankReference: text('bank_reference').notNull().default(''),
    chequeDate: date('cheque_date', { mode: 'string' }),
    receivedIntoLedgerId: uuid('received_into_ledger_id')
      .notNull()
      .references(() => ledgers.id, { onDelete: 'restrict' }),
    /** Customer receivable ledger credited for any unallocated balance. */
    receivableLedgerId: uuid('receivable_ledger_id').references(() => ledgers.id, {
      onDelete: 'restrict',
    }),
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
    index('customer_receipts_party_idx').on(table.partyId),
    index('customer_receipts_project_idx').on(table.projectId),
    check('customer_receipts_positive', sql`${table.amountPaise} > 0`),
    companyIsolation('customer_receipts'),
  ],
);

/** Line-item snapshot (billed + deferred to next period) for a project-period bill. */
export const invoicePeriodItems = pgTable(
  'invoice_period_items',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => invoices.id, { onDelete: 'cascade' }),
    sequenceNo: integer('sequence_no').notNull(),
    status: text('status').notNull(),
    sourceType: text('source_type').notNull(),
    sourceId: uuid('source_id').notNull(),
    entryDate: date('entry_date', { mode: 'string' }).notNull(),
    carriedForward: boolean('carried_forward').notNull().default(false),
    documentNumber: text('document_number').notNull().default(''),
    categoryLabel: text('category_label').notNull().default(''),
    description: text('description').notNull(),
    quantityLabel: text('quantity_label').notNull().default(''),
    baseAmountPaise: bigint('base_amount_paise', { mode: 'number' }).notNull(),
    profitRateBp: integer('profit_rate_bp').notNull().default(0),
    profitPaise: bigint('profit_paise', { mode: 'number' }).notNull().default(0),
    billedAmountPaise: bigint('billed_amount_paise', { mode: 'number' }).notNull().default(0),
    deferralNote: text('deferral_note').notNull().default(''),
  },
  (table) => [
    index('invoice_period_items_invoice_idx').on(table.invoiceId, table.sequenceNo),
    check('invoice_period_items_status_valid', sql`${table.status} in ('billed', 'deferred')`),
    check(
      'invoice_period_items_source_type_valid',
      sql`${table.sourceType} in ('work_entry', 'material_issue', 'equipment_hire', 'bill_line', 'expense', 'claim', 'petty_cash', 'supplier_payment')`,
    ),
    check('invoice_period_items_base_non_negative', sql`${table.baseAmountPaise} >= 0`),
    check('invoice_period_items_profit_rate_non_negative', sql`${table.profitRateBp} >= 0`),
    check('invoice_period_items_profit_non_negative', sql`${table.profitPaise} >= 0`),
    check('invoice_period_items_billed_non_negative', sql`${table.billedAmountPaise} >= 0`),
    companyIsolation('invoice_period_items'),
  ],
);

/** Interim client payments / advances linked to a project-period bill statement. */
export const invoicePeriodPayments = pgTable(
  'invoice_period_payments',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => invoices.id, { onDelete: 'cascade' }),
    receiptId: uuid('receipt_id')
      .notNull()
      .references(() => customerReceipts.id, { onDelete: 'restrict' }),
    receiptDate: date('receipt_date', { mode: 'string' }).notNull(),
    voucherNumber: text('voucher_number').notNull().default(''),
    mode: text('mode').notNull().default(''),
    reference: text('reference').notNull().default(''),
    appliedPaise: bigint('applied_paise', { mode: 'number' }).notNull(),
    allocatedAtPosting: boolean('allocated_at_posting').notNull().default(false),
  },
  (table) => [
    uniqueIndex('invoice_period_payments_invoice_receipt_key').on(table.invoiceId, table.receiptId),
    index('invoice_period_payments_invoice_idx').on(table.invoiceId),
    check('invoice_period_payments_positive', sql`${table.appliedPaise} > 0`),
    companyIsolation('invoice_period_payments'),
  ],
);

export const receiptAllocations = pgTable(
  'receipt_allocations',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    receiptId: uuid('receipt_id')
      .notNull()
      .references(() => customerReceipts.id, { onDelete: 'cascade' }),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => invoices.id, { onDelete: 'restrict' }),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    allocatedAt: timestamptz('allocated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('receipt_allocations_receipt_invoice_key').on(table.receiptId, table.invoiceId),
    index('receipt_allocations_invoice_idx').on(table.invoiceId),
    check('receipt_allocations_positive', sql`${table.amountPaise} > 0`),
    companyIsolation('receipt_allocations'),
  ],
);

/** A credit note reducing a posted client invoice, posted as its own journal voucher. */
export const creditNotes = pgTable(
  'credit_notes',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => invoices.id, { onDelete: 'restrict' }),
    creditNoteNumber: text('credit_note_number').notNull(),
    noteDate: date('note_date', { mode: 'string' }).notNull(),
    reason: text('reason').notNull(),
    returnLedgerId: uuid('return_ledger_id')
      .notNull()
      .references(() => ledgers.id, { onDelete: 'restrict' }),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    taxRate: integer('tax_rate').notNull(),
    taxPaise: bigint('tax_paise', { mode: 'number' }).notNull(),
    totalPaise: bigint('total_paise', { mode: 'number' }).notNull(),
    voucherId: uuid('voucher_id')
      .notNull()
      .references((): AnyPgColumn => vouchers.id, { onDelete: 'restrict' }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('credit_notes_company_number_key').on(table.companyId, table.creditNoteNumber),
    index('credit_notes_invoice_idx').on(table.invoiceId),
    check('credit_notes_positive', sql`${table.amountPaise} > 0`),
    companyIsolation('credit_notes'),
  ],
);

/**
 * Release document moving retention held on a posted client invoice from the retention receivable
 * holdback ledger into the customer's regular receivable ledger.
 */
export const retentionReleases = pgTable(
  'retention_releases',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => invoices.id, { onDelete: 'restrict' }),
    releaseNumber: text('release_number').notNull(),
    releaseDate: date('release_date', { mode: 'string' }).notNull(),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    notes: text('notes').notNull().default(''),
    voucherId: uuid('voucher_id')
      .notNull()
      .references((): AnyPgColumn => vouchers.id, { onDelete: 'restrict' }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('retention_releases_company_number_key').on(table.companyId, table.releaseNumber),
    index('retention_releases_invoice_idx').on(table.invoiceId),
    check('retention_releases_positive', sql`${table.amountPaise} > 0`),
    companyIsolation('retention_releases'),
  ],
);

/**
 * Release of retention held on a posted subcontractor bill: moves it from the retention payable
 * ledger back to the contractor's payable so it can be paid.
 */
export const payableRetentionReleases = pgTable(
  'payable_retention_releases',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    billId: uuid('bill_id')
      .notNull()
      .references(() => bills.id, { onDelete: 'restrict' }),
    releaseDate: date('release_date', { mode: 'string' }).notNull(),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    notes: text('notes').notNull().default(''),
    voucherId: uuid('voucher_id')
      .notNull()
      .references((): AnyPgColumn => vouchers.id, { onDelete: 'restrict' }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('payable_retention_releases_bill_idx').on(table.billId),
    check('payable_retention_releases_positive', sql`${table.amountPaise} > 0`),
    companyIsolation('payable_retention_releases'),
  ],
);

export const nettingStatus = pgEnum('netting_status', ['draft', 'posted']);

/**
 * Explicit payable/receivable netting document for a party: when posted,
 * creates an adjustment voucher settling the linked open payable and open receivable.
 */
export const partyNettings = pgTable(
  'party_nettings',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    /** Company-assigned number, e.g. `NET-00001`, unique within the company. */
    nettingNumber: text('netting_number').notNull(),
    partyId: uuid('party_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'restrict' }),
    nettingDate: date('netting_date', { mode: 'string' }).notNull(),
    narration: text('narration').notNull().default(''),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    status: nettingStatus('status').notNull().default('draft'),
    /** Linked supplier bill when settling a bill; mutually exclusive with `payableVoucherId`. */
    billId: uuid('bill_id').references(() => bills.id, { onDelete: 'restrict' }),
    /** Linked standalone payable voucher when settling a voucher directly. */
    payableVoucherId: uuid('payable_voucher_id').references((): AnyPgColumn => vouchers.id, {
      onDelete: 'restrict',
    }),
    /** Liability ledger debited when the netting is posted. */
    payableLedgerId: uuid('payable_ledger_id')
      .notNull()
      .references(() => ledgers.id, { onDelete: 'restrict' }),
    /** Linked client invoice when settling an invoice; mutually exclusive with `receivableVoucherId`. */
    invoiceId: uuid('invoice_id').references(() => invoices.id, { onDelete: 'restrict' }),
    /** Linked standalone receivable voucher when settling a voucher directly. */
    receivableVoucherId: uuid('receivable_voucher_id').references((): AnyPgColumn => vouchers.id, {
      onDelete: 'restrict',
    }),
    /** Asset ledger credited when the netting is posted. */
    receivableLedgerId: uuid('receivable_ledger_id')
      .notNull()
      .references(() => ledgers.id, { onDelete: 'restrict' }),
    /** The adjustment voucher created when the netting is posted. */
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
    uniqueIndex('party_nettings_company_number_key').on(table.companyId, table.nettingNumber),
    index('party_nettings_party_idx').on(table.partyId),
    index('party_nettings_bill_idx').on(table.billId),
    index('party_nettings_invoice_idx').on(table.invoiceId),
    check('party_nettings_positive', sql`${table.amountPaise} > 0`),
    check(
      'party_nettings_payable_source',
      sql`(${table.billId} is not null and ${table.payableVoucherId} is null) or (${table.billId} is null and ${table.payableVoucherId} is not null)`,
    ),
    check(
      'party_nettings_receivable_source',
      sql`(${table.invoiceId} is not null and ${table.receivableVoucherId} is null) or (${table.invoiceId} is null and ${table.receivableVoucherId} is not null)`,
    ),
    companyIsolation('party_nettings'),
  ],
);

/** Built-in and custom office expense categories per company, with optional default ledger and dimensions. */
export const expenseCategories = pgTable(
  'expense_categories',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    name: text('name').notNull(),
    isSystem: boolean('is_system').notNull().default(false),
    active: boolean('active').notNull().default(true),
    defaultLedgerId: uuid('default_ledger_id').references(() => ledgers.id, {
      onDelete: 'restrict',
    }),
    defaultDepartmentId: uuid('default_department_id').references(() => dimensionValues.id, {
      onDelete: 'restrict',
    }),
    defaultProjectId: uuid('default_project_id').references((): AnyPgColumn => projects.id, {
      onDelete: 'restrict',
    }),
    defaultSiteId: uuid('default_site_id').references(() => dimensionValues.id, {
      onDelete: 'restrict',
    }),
    defaultTaxCodeId: uuid('default_tax_code_id').references((): AnyPgColumn => taxCodes.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('expense_categories_company_name_key').on(table.companyId, table.name),
    uniqueIndex('expense_categories_company_lower_name_key').on(
      table.companyId,
      sql`lower(${table.name})`,
    ),
    companyIsolation('expense_categories'),
  ],
);

export const officeExpenseStatus = pgEnum('office_expense_status', ['draft', 'posted']);

/** Office expenses recorded against built-in or custom categories; confirmed expenses post to an expense ledger. */
export const officeExpenses = pgTable(
  'office_expenses',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    /** Company-assigned sequential number, e.g. `EXP-00001`. */
    expenseNumber: text('expense_number').notNull(),
    expenseDate: date('expense_date', { mode: 'string' }).notNull(),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => expenseCategories.id, { onDelete: 'restrict' }),
    expenseLedgerId: uuid('expense_ledger_id')
      .notNull()
      .references(() => ledgers.id, { onDelete: 'restrict' }),
    partyId: uuid('party_id').references(() => parties.id, { onDelete: 'restrict' }),
    vendorName: text('vendor_name').notNull().default(''),
    reference: text('reference').notNull().default(''),
    description: text('description').notNull(),
    narration: text('narration').notNull().default(''),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    taxRate: integer('tax_rate').notNull().default(0),
    taxCodeId: uuid('tax_code_id').references((): AnyPgColumn => taxCodes.id, {
      onDelete: 'set null',
    }),
    taxRateBp: integer('tax_rate_bp'),
    taxPaise: bigint('tax_paise', { mode: 'number' }).notNull().default(0),
    /** Vendor GSTIN recorded on this expense; blank when unregistered or not recorded. */
    vendorGstin: text('vendor_gstin').notNull().default(''),
    /** GST state code of the place of supply; blank treats the supply as within the company state. */
    placeOfSupply: text('place_of_supply').notNull().default(''),
    /** GST charged as IGST rather than CGST and SGST. */
    interState: boolean('inter_state').notNull().default(false),
    cgstPaise: bigint('cgst_paise', { mode: 'number' }).notNull().default(0),
    sgstPaise: bigint('sgst_paise', { mode: 'number' }).notNull().default(0),
    igstPaise: bigint('igst_paise', { mode: 'number' }).notNull().default(0),
    /** Whether input tax credit (ITC) may be claimed on this expense. */
    inputTaxEligible: boolean('input_tax_eligible').notNull().default(true),
    /** Reason input tax is ineligible (e.g. Section 17(5) blocked credit). */
    inputTaxIneligibleReason: text('input_tax_ineligible_reason').notNull().default(''),
    totalPaise: bigint('total_paise', { mode: 'number' }).notNull(),
    departmentId: uuid('department_id').references(() => dimensionValues.id, {
      onDelete: 'restrict',
    }),
    projectId: uuid('project_id').references((): AnyPgColumn => projects.id, {
      onDelete: 'restrict',
    }),
    siteId: uuid('site_id').references(() => dimensionValues.id, { onDelete: 'restrict' }),
    costCategory: projectCostCategory('cost_category'),
    billableStatus: billableStatus('billable_status').notNull().default('non_billable'),
    clientId: uuid('client_id').references(() => parties.id, { onDelete: 'restrict' }),
    billedInvoiceId: uuid('billed_invoice_id').references((): AnyPgColumn => invoices.id, {
      onDelete: 'restrict',
    }),
    status: officeExpenseStatus('status').notNull().default('draft'),
    /** Cash/bank asset or payable liability ledger credited when the expense was posted. */
    paidFromLedgerId: uuid('paid_from_ledger_id').references(() => ledgers.id, {
      onDelete: 'restrict',
    }),
    /** Input GST asset ledger debited when `taxPaise > 0` at posting. */
    taxLedgerId: uuid('tax_ledger_id').references(() => ledgers.id, { onDelete: 'restrict' }),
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
    uniqueIndex('office_expenses_company_number_key').on(table.companyId, table.expenseNumber),
    index('office_expenses_category_idx').on(table.categoryId),
    index('office_expenses_company_date_idx').on(table.companyId, table.expenseDate),
    index('office_expenses_company_status_date_idx').on(
      table.companyId,
      table.status,
      table.expenseDate,
    ),
    index('office_expenses_project_idx').on(table.projectId),
    index('office_expenses_billable_idx').on(table.companyId, table.billableStatus),
    index('office_expenses_client_idx').on(table.clientId),
    index('office_expenses_billed_invoice_idx').on(table.billedInvoiceId),
    check(
      'office_expenses_positive',
      sql`${table.amountPaise} > 0 and ${table.taxPaise} >= 0 and ${table.totalPaise} = ${table.amountPaise} + ${table.taxPaise}`,
    ),
    check(
      'office_expenses_tax_rate_bp_valid',
      sql`${table.taxRateBp} is null or (${table.taxRateBp} >= 0 and ${table.taxRateBp} <= 10000)`,
    ),
    check(
      'office_expenses_billable_requires_links',
      sql`${table.billableStatus} <> 'billable' or (${table.projectId} is not null and ${table.clientId} is not null)`,
    ),
    check(
      'office_expenses_gst_split_non_negative',
      sql`${table.cgstPaise} >= 0 and ${table.sgstPaise} >= 0 and ${table.igstPaise} >= 0`,
    ),
    companyIsolation('office_expenses'),
  ],
);

export const claimMethod = pgEnum('claim_method', ['actual', 'rate']);

export const claimStatus = pgEnum('claim_status', ['draft', 'posted', 'settled']);

export const claimLineType = pgEnum('claim_line_type', [
  'taxi',
  'fuel',
  'accommodation',
  'meals',
  'other',
  'km_allowance',
  'daily_allowance',
]);

/** Configured TA/DA per-km and daily-allowance rates and permitted claim methods by employee grade. */
export const employeeGrades = pgTable(
  'employee_grades',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    code: text('code').notNull(),
    name: text('name').notNull(),
    perKmRatePaise: bigint('per_km_rate_paise', { mode: 'number' }).notNull().default(0),
    dailyAllowancePaise: bigint('daily_allowance_paise', { mode: 'number' }).notNull().default(0),
    allowActual: boolean('allow_actual').notNull().default(true),
    allowRate: boolean('allow_rate').notNull().default(false),
    active: boolean('active').notNull().default(true),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('employee_grades_company_code_key').on(table.companyId, table.code),
    check(
      'employee_grades_rates_non_negative',
      sql`${table.perKmRatePaise} >= 0 and ${table.dailyAllowancePaise} >= 0`,
    ),
    check('employee_grades_permitted_method', sql`${table.allowActual} or ${table.allowRate}`),
    companyIsolation('employee_grades'),
  ],
);

export const expensePolicyScopeType = pgEnum('expense_policy_scope_type', [
  'claim_line',
  'expense_category',
]);

/** Spending limits and mandatory receipt rules per claim line type / employee grade or office expense category. */
export const expensePolicyRules = pgTable(
  'expense_policy_rules',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    scopeType: expensePolicyScopeType('scope_type').notNull(),
    claimLineType: claimLineType('claim_line_type'),
    gradeId: uuid('grade_id').references(() => employeeGrades.id, { onDelete: 'restrict' }),
    categoryId: uuid('category_id').references(() => expenseCategories.id, {
      onDelete: 'restrict',
    }),
    limitPaise: bigint('limit_paise', { mode: 'number' }),
    receiptRequired: boolean('receipt_required').notNull().default(false),
    receiptThresholdPaise: bigint('receipt_threshold_paise', { mode: 'number' })
      .notNull()
      .default(0),
    active: boolean('active').notNull().default(true),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    unique('expense_policy_rules_target_key')
      .on(table.companyId, table.scopeType, table.claimLineType, table.gradeId, table.categoryId)
      .nullsNotDistinct(),
    index('expense_policy_rules_company_idx').on(table.companyId),
    check(
      'expense_policy_rules_scope_target',
      sql`(${table.scopeType} = 'claim_line' and ${table.categoryId} is null and (${table.claimLineType} is null or ${table.claimLineType} in ('taxi', 'fuel', 'accommodation', 'meals', 'other'))) or (${table.scopeType} = 'expense_category' and ${table.claimLineType} is null and ${table.gradeId} is null)`,
    ),
    check(
      'expense_policy_rules_amounts',
      sql`(${table.limitPaise} is null or ${table.limitPaise} > 0) and ${table.receiptThresholdPaise} >= 0 and (${table.limitPaise} is not null or ${table.receiptRequired} = true)`,
    ),
    companyIsolation('expense_policy_rules'),
  ],
);

/** Employee TA/DA travel and expense claims (actual-bill or fixed-rate). */
export const expenseClaims = pgTable(
  'expense_claims',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    /** Company-assigned sequential number, e.g. `CLM-00001`. */
    claimNumber: text('claim_number').notNull(),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'restrict' }),
    method: claimMethod('method').notNull().default('actual'),
    fromDate: date('from_date', { mode: 'string' }).notNull(),
    toDate: date('to_date', { mode: 'string' }).notNull(),
    purpose: text('purpose').notNull(),
    origin: text('origin').notNull(),
    destination: text('destination').notNull(),
    departmentId: uuid('department_id').references(() => dimensionValues.id, {
      onDelete: 'restrict',
    }),
    projectId: uuid('project_id').references((): AnyPgColumn => projects.id, {
      onDelete: 'restrict',
    }),
    siteId: uuid('site_id').references(() => dimensionValues.id, { onDelete: 'restrict' }),
    billableStatus: billableStatus('billable_status').notNull().default('non_billable'),
    clientId: uuid('client_id').references(() => parties.id, { onDelete: 'restrict' }),
    billedInvoiceId: uuid('billed_invoice_id').references((): AnyPgColumn => invoices.id, {
      onDelete: 'restrict',
    }),
    narration: text('narration').notNull().default(''),
    distanceKmMilli: bigint('distance_km_milli', { mode: 'number' }).notNull().default(0),
    daysMilli: bigint('days_milli', { mode: 'number' }).notNull().default(0),
    perKmRatePaise: bigint('per_km_rate_paise', { mode: 'number' }).notNull().default(0),
    dailyAllowancePaise: bigint('daily_allowance_paise', { mode: 'number' }).notNull().default(0),
    totalPaise: bigint('total_paise', { mode: 'number' }).notNull(),
    status: claimStatus('status').notNull().default('draft'),
    paidFromLedgerId: uuid('paid_from_ledger_id').references(() => ledgers.id, {
      onDelete: 'restrict',
    }),
    voucherId: uuid('voucher_id').references((): AnyPgColumn => vouchers.id, {
      onDelete: 'restrict',
    }),
    settledFromLedgerId: uuid('settled_from_ledger_id').references(() => ledgers.id, {
      onDelete: 'restrict',
    }),
    settlementVoucherId: uuid('settlement_voucher_id').references((): AnyPgColumn => vouchers.id, {
      onDelete: 'restrict',
    }),
    settlementDate: date('settlement_date', { mode: 'string' }),
    settlementMode: paymentMode('settlement_mode'),
    settlementReference: text('settlement_reference').notNull().default(''),
    settledAt: timestamptz('settled_at'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('expense_claims_company_number_key').on(table.companyId, table.claimNumber),
    index('expense_claims_employee_idx').on(table.employeeId),
    index('expense_claims_company_date_idx').on(table.companyId, table.fromDate),
    index('expense_claims_company_status_date_idx').on(
      table.companyId,
      table.status,
      table.fromDate,
    ),
    index('expense_claims_project_idx').on(table.projectId),
    index('expense_claims_billable_idx').on(table.companyId, table.billableStatus),
    index('expense_claims_client_idx').on(table.clientId),
    index('expense_claims_billed_invoice_idx').on(table.billedInvoiceId),
    check('expense_claims_dates_order', sql`${table.toDate} >= ${table.fromDate}`),
    check(
      'expense_claims_rate_quantities_non_negative',
      sql`${table.distanceKmMilli} >= 0 and ${table.daysMilli} >= 0 and ${table.perKmRatePaise} >= 0 and ${table.dailyAllowancePaise} >= 0`,
    ),
    check('expense_claims_positive', sql`${table.totalPaise} > 0`),
    check(
      'expense_claims_billable_requires_links',
      sql`${table.billableStatus} <> 'billable' or (${table.projectId} is not null and ${table.clientId} is not null)`,
    ),
    companyIsolation('expense_claims'),
  ],
);

/** Individual expense lines on an employee TA/DA claim, optionally linked to a receipt attachment. */
export const expenseClaimLines = pgTable(
  'expense_claim_lines',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    claimId: uuid('claim_id')
      .notNull()
      .references(() => expenseClaims.id, { onDelete: 'cascade' }),
    lineNo: smallint('line_no').notNull(),
    expenseDate: date('expense_date', { mode: 'string' }).notNull(),
    lineType: claimLineType('line_type').notNull(),
    description: text('description').notNull(),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    ledgerId: uuid('ledger_id').references(() => ledgers.id, { onDelete: 'restrict' }),
    /** Attachment UUID in `attachments` (or locally queued attachment ID during offline sync). */
    receiptAttachmentId: uuid('receipt_attachment_id'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('expense_claim_lines_claim_line_key').on(table.claimId, table.lineNo),
    index('expense_claim_lines_receipt_idx').on(table.receiptAttachmentId),
    check('expense_claim_lines_positive', sql`${table.amountPaise} > 0`),
    companyIsolation('expense_claim_lines'),
  ],
);

/** Cash or bank advance issued to an employee with purpose, tracked until settled. */
export const employeeAdvances = pgTable(
  'employee_advances',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    advanceNumber: text('advance_number').notNull(),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'restrict' }),
    advanceDate: date('advance_date', { mode: 'string' }).notNull(),
    purpose: text('purpose').notNull(),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    settledPaise: bigint('settled_paise', { mode: 'number' }).notNull().default(0),
    mode: paymentMode('mode').notNull(),
    reference: text('reference').notNull().default(''),
    paidFromLedgerId: uuid('paid_from_ledger_id')
      .notNull()
      .references(() => ledgers.id, { onDelete: 'restrict' }),
    advanceLedgerId: uuid('advance_ledger_id')
      .notNull()
      .references(() => ledgers.id, { onDelete: 'restrict' }),
    departmentId: uuid('department_id').references(() => dimensionValues.id, {
      onDelete: 'restrict',
    }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'restrict' }),
    siteId: uuid('site_id').references(() => dimensionValues.id, { onDelete: 'restrict' }),
    narration: text('narration').notNull().default(''),
    voucherId: uuid('voucher_id')
      .notNull()
      .references(() => vouchers.id, { onDelete: 'restrict' }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('employee_advances_company_number_key').on(table.companyId, table.advanceNumber),
    index('employee_advances_employee_idx').on(table.employeeId),
    index('employee_advances_company_date_idx').on(table.companyId, table.advanceDate),
    check(
      'employee_advances_amounts',
      sql`${table.amountPaise} > 0 and ${table.settledPaise} >= 0 and ${table.settledPaise} <= ${table.amountPaise}`,
    ),
    check(
      'employee_advances_distinct_ledgers',
      sql`${table.advanceLedgerId} <> ${table.paidFromLedgerId}`,
    ),
    companyIsolation('employee_advances'),
  ],
);

/** Links an approved/posted TA/DA claim to an employee advance and records the Ex 3 settlement breakdown. */
export const advanceSettlements = pgTable(
  'advance_settlements',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    advanceId: uuid('advance_id')
      .notNull()
      .references(() => employeeAdvances.id, { onDelete: 'restrict' }),
    claimId: uuid('claim_id')
      .notNull()
      .references(() => expenseClaims.id, { onDelete: 'restrict' }),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'restrict' }),
    appliedPaise: bigint('applied_paise', { mode: 'number' }).notNull(),
    returnDuePaise: bigint('return_due_paise', { mode: 'number' }).notNull().default(0),
    reimbursementPayablePaise: bigint('reimbursement_payable_paise', { mode: 'number' })
      .notNull()
      .default(0),
    voucherId: uuid('voucher_id')
      .notNull()
      .references(() => vouchers.id, { onDelete: 'restrict' }),
    settledAt: timestamptz('settled_at').notNull().defaultNow(),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
  },
  (table) => [
    uniqueIndex('advance_settlements_claim_key').on(table.claimId),
    index('advance_settlements_advance_idx').on(table.advanceId),
    index('advance_settlements_employee_idx').on(table.employeeId),
    check(
      'advance_settlements_amounts',
      sql`${table.appliedPaise} > 0 and ${table.returnDuePaise} >= 0 and ${table.reimbursementPayablePaise} >= 0`,
    ),
    companyIsolation('advance_settlements'),
  ],
);

/** Records unused employee advance funds returned to cash or bank. */
export const advanceReturns = pgTable(
  'advance_returns',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    advanceId: uuid('advance_id')
      .notNull()
      .references(() => employeeAdvances.id, { onDelete: 'restrict' }),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'restrict' }),
    returnDate: date('return_date', { mode: 'string' }).notNull(),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    mode: paymentMode('mode').notNull(),
    reference: text('reference').notNull().default(''),
    depositedToLedgerId: uuid('deposited_to_ledger_id')
      .notNull()
      .references(() => ledgers.id, { onDelete: 'restrict' }),
    narration: text('narration').notNull().default(''),
    voucherId: uuid('voucher_id')
      .notNull()
      .references(() => vouchers.id, { onDelete: 'restrict' }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('advance_returns_advance_idx').on(table.advanceId),
    index('advance_returns_employee_idx').on(table.employeeId),
    check('advance_returns_positive', sql`${table.amountPaise} > 0`),
    companyIsolation('advance_returns'),
  ],
);

/** Payment made to an employee settling one or more approved/posted out-of-pocket TA/DA claims. */
export const reimbursementPayments = pgTable(
  'reimbursement_payments',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    reimbursementNumber: text('reimbursement_number').notNull(),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'restrict' }),
    paymentDate: date('payment_date', { mode: 'string' }).notNull(),
    mode: paymentMode('mode').notNull(),
    reference: text('reference').notNull().default(''),
    paidFromLedgerId: uuid('paid_from_ledger_id')
      .notNull()
      .references(() => ledgers.id, { onDelete: 'restrict' }),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    narration: text('narration').notNull().default(''),
    voucherId: uuid('voucher_id')
      .notNull()
      .references(() => vouchers.id, { onDelete: 'restrict' }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('reimbursement_payments_company_number_key').on(
      table.companyId,
      table.reimbursementNumber,
    ),
    index('reimbursement_payments_employee_idx').on(table.employeeId),
    index('reimbursement_payments_company_date_idx').on(table.companyId, table.paymentDate),
    check('reimbursement_payments_positive', sql`${table.amountPaise} > 0`),
    companyIsolation('reimbursement_payments'),
  ],
);

/** Links each settled out-of-pocket TA/DA claim to the employee reimbursement payment that paid it. */
export const reimbursementPaymentClaims = pgTable(
  'reimbursement_payment_claims',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    reimbursementId: uuid('reimbursement_id')
      .notNull()
      .references(() => reimbursementPayments.id, { onDelete: 'cascade' }),
    claimId: uuid('claim_id')
      .notNull()
      .references(() => expenseClaims.id, { onDelete: 'restrict' }),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('reimbursement_payment_claims_claim_key').on(table.claimId),
    index('reimbursement_payment_claims_reimbursement_idx').on(table.reimbursementId),
    check('reimbursement_payment_claims_positive', sql`${table.amountPaise} > 0`),
    companyIsolation('reimbursement_payment_claims'),
  ],
);

export const pettyCashEntryType = pgEnum('petty_cash_entry_type', [
  'float',
  'replenishment',
  'expense',
  'return',
  'transfer_out',
  'transfer_in',
]);

export const pettyCashSpendKind = pgEnum('petty_cash_spend_kind', ['site_expense', 'self_ta']);

/** Dedicated or shared-ledger petty cash box / imprest wallet assigned to a holder and asset ledger. */
export const pettyCashFunds = pgTable(
  'petty_cash_funds',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    name: text('name').notNull(),
    custodianId: uuid('custodian_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'restrict' }),
    ledgerId: uuid('ledger_id')
      .notNull()
      .references(() => ledgers.id, { onDelete: 'restrict' }),
    authorizedFloatPaise: bigint('authorized_float_paise', { mode: 'number' }).notNull(),
    allowOverspend: boolean('allow_overspend').notNull().default(false),
    departmentId: uuid('department_id').references(() => dimensionValues.id, {
      onDelete: 'restrict',
    }),
    projectId: uuid('project_id').references((): AnyPgColumn => projects.id, {
      onDelete: 'restrict',
    }),
    siteId: uuid('site_id').references(() => dimensionValues.id, { onDelete: 'restrict' }),
    active: boolean('active').notNull().default(true),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('petty_cash_funds_company_name_key').on(table.companyId, sql`lower(${table.name})`),
    index('petty_cash_funds_company_ledger_idx').on(table.companyId, table.ledgerId),
    index('petty_cash_funds_custodian_idx').on(table.custodianId),
    check('petty_cash_funds_float_positive', sql`${table.authorizedFloatPaise} > 0`),
    companyIsolation('petty_cash_funds'),
  ],
);

/** Initial float, replenishment, expense voucher, return, or handover recorded against a petty cash fund. */
export const pettyCashEntries = pgTable(
  'petty_cash_entries',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    fundId: uuid('fund_id')
      .notNull()
      .references(() => pettyCashFunds.id, { onDelete: 'restrict' }),
    entryType: pettyCashEntryType('entry_type').notNull(),
    spendKind: pettyCashSpendKind('spend_kind'),
    counterpartyFundId: uuid('counterparty_fund_id').references(
      (): AnyPgColumn => pettyCashFunds.id,
      {
        onDelete: 'restrict',
      },
    ),
    entryNumber: text('entry_number').notNull(),
    entryDate: date('entry_date', { mode: 'string' }).notNull(),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    mode: paymentMode('mode'),
    reference: text('reference').notNull().default(''),
    sourceLedgerId: uuid('source_ledger_id').references(() => ledgers.id, {
      onDelete: 'restrict',
    }),
    payeeName: text('payee_name').notNull().default(''),
    partyId: uuid('party_id').references(() => parties.id, { onDelete: 'restrict' }),
    categoryId: uuid('category_id').references(() => expenseCategories.id, {
      onDelete: 'restrict',
    }),
    expenseLedgerId: uuid('expense_ledger_id').references(() => ledgers.id, {
      onDelete: 'restrict',
    }),
    description: text('description').notNull().default(''),
    narration: text('narration').notNull().default(''),
    departmentId: uuid('department_id').references(() => dimensionValues.id, {
      onDelete: 'restrict',
    }),
    projectId: uuid('project_id').references((): AnyPgColumn => projects.id, {
      onDelete: 'restrict',
    }),
    siteId: uuid('site_id').references(() => dimensionValues.id, { onDelete: 'restrict' }),
    costCategory: projectCostCategory('cost_category'),
    billableStatus: billableStatus('billable_status').notNull().default('non_billable'),
    clientId: uuid('client_id').references(() => parties.id, { onDelete: 'restrict' }),
    billedInvoiceId: uuid('billed_invoice_id').references((): AnyPgColumn => invoices.id, {
      onDelete: 'restrict',
    }),
    voucherId: uuid('voucher_id')
      .notNull()
      .references(() => vouchers.id, { onDelete: 'restrict' }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('petty_cash_entries_company_number_key').on(table.companyId, table.entryNumber),
    index('petty_cash_entries_fund_date_idx').on(table.fundId, table.entryDate),
    index('petty_cash_entries_fund_idx').on(table.fundId),
    index('petty_cash_entries_counterparty_fund_idx').on(table.counterpartyFundId),
    index('petty_cash_entries_company_type_date_idx').on(
      table.companyId,
      table.entryType,
      table.entryDate,
    ),
    index('petty_cash_entries_project_idx').on(table.projectId),
    index('petty_cash_entries_billable_idx').on(table.companyId, table.billableStatus),
    index('petty_cash_entries_client_idx').on(table.clientId),
    index('petty_cash_entries_billed_invoice_idx').on(table.billedInvoiceId),
    check('petty_cash_entries_positive', sql`${table.amountPaise} > 0`),
    check(
      'petty_cash_entries_billable_requires_links',
      sql`(${table.entryType} = 'expense' and (${table.billableStatus} <> 'billable' or (${table.projectId} is not null and ${table.clientId} is not null))) or (${table.entryType} <> 'expense' and ${table.billableStatus} = 'non_billable' and ${table.clientId} is null and ${table.billedInvoiceId} is null)`,
    ),
    companyIsolation('petty_cash_entries'),
  ],
);

/** Physical cash count reconciliation against a petty cash fund, posting an adjustment voucher on difference. */
export const pettyCashReconciliations = pgTable(
  'petty_cash_reconciliations',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    fundId: uuid('fund_id')
      .notNull()
      .references(() => pettyCashFunds.id, { onDelete: 'restrict' }),
    reconciliationNumber: text('reconciliation_number').notNull(),
    countDate: date('count_date', { mode: 'string' }).notNull(),
    expectedPaise: bigint('expected_paise', { mode: 'number' }).notNull(),
    countedPaise: bigint('counted_paise', { mode: 'number' }).notNull(),
    differencePaise: bigint('difference_paise', { mode: 'number' }).notNull(),
    adjustmentLedgerId: uuid('adjustment_ledger_id').references(() => ledgers.id, {
      onDelete: 'restrict',
    }),
    notes: text('notes').notNull().default(''),
    voucherId: uuid('voucher_id').references(() => vouchers.id, { onDelete: 'restrict' }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('petty_cash_reconciliations_company_number_key').on(
      table.companyId,
      table.reconciliationNumber,
    ),
    index('petty_cash_reconciliations_fund_date_idx').on(table.fundId, table.countDate),
    check('petty_cash_reconciliations_counted_nonneg', sql`${table.countedPaise} >= 0`),
    check(
      'petty_cash_reconciliations_diff_exact',
      sql`${table.differencePaise} = ${table.countedPaise} - ${table.expectedPaise}`,
    ),
    check(
      'petty_cash_reconciliations_voucher_consistency',
      sql`(${table.differencePaise} = 0 and ${table.voucherId} is null) or (${table.differencePaise} <> 0 and ${table.voucherId} is not null and ${table.adjustmentLedgerId} is not null)`,
    ),
    companyIsolation('petty_cash_reconciliations'),
  ],
);

export const bankAccountType = pgEnum('bank_account_type', ['bank', 'cash', 'petty_cash']);

/** Company-level cash, petty cash, and bank accounts backed 1-to-1 by an asset ledger (F6.01). */
export const bankAccounts = pgTable(
  'bank_accounts',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    /** 1-to-1 link to an asset ledger so all inflows/outflows stay in full double-entry balance. */
    ledgerId: uuid('ledger_id')
      .notNull()
      .references(() => ledgers.id, { onDelete: 'restrict' }),
    accountType: bankAccountType('account_type').notNull(),
    name: text('name').notNull(),
    bankName: text('bank_name').notNull().default(''),
    accountNumber: text('account_number').notNull().default(''),
    ifsc: text('ifsc').notNull().default(''),
    branch: text('branch').notNull().default(''),
    notes: text('notes').notNull().default(''),
    active: boolean('active').notNull().default(true),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('bank_accounts_company_ledger_key').on(table.companyId, table.ledgerId),
    uniqueIndex('bank_accounts_company_name_key').on(table.companyId, sql`lower(${table.name})`),
    index('bank_accounts_company_type_idx').on(table.companyId, table.accountType),
    check('bank_accounts_name_non_empty', sql`length(btrim(${table.name})) > 0`),
    companyIsolation('bank_accounts'),
  ],
);

/** Internal transfers between company cash, petty cash, and bank accounts (F6.02). */
export const accountTransfers = pgTable(
  'account_transfers',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    transferNumber: text('transfer_number').notNull(),
    transferDate: date('transfer_date', { mode: 'string' }).notNull(),
    fromAccountId: uuid('from_account_id')
      .notNull()
      .references(() => bankAccounts.id, { onDelete: 'restrict' }),
    toAccountId: uuid('to_account_id')
      .notNull()
      .references(() => bankAccounts.id, { onDelete: 'restrict' }),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    mode: paymentMode('mode').notNull(),
    reference: text('reference').notNull().default(''),
    bankReference: text('bank_reference').notNull().default(''),
    chequeDate: date('cheque_date', { mode: 'string' }),
    narration: text('narration').notNull().default(''),
    voucherId: uuid('voucher_id')
      .notNull()
      .references((): AnyPgColumn => vouchers.id, { onDelete: 'restrict' }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('account_transfers_company_number_key').on(table.companyId, table.transferNumber),
    index('account_transfers_company_date_idx').on(table.companyId, table.transferDate),
    index('account_transfers_from_account_idx').on(table.fromAccountId),
    index('account_transfers_to_account_idx').on(table.toAccountId),
    index('account_transfers_voucher_idx').on(table.voucherId),
    check('account_transfers_positive', sql`${table.amountPaise} > 0`),
    check(
      'account_transfers_distinct_accounts',
      sql`${table.fromAccountId} <> ${table.toAccountId}`,
    ),
    companyIsolation('account_transfers'),
  ],
);

export const bankStatementLineStatus = pgEnum('bank_statement_line_status', [
  'unmatched',
  'matched',
  'adjusted',
]);

export const bankStatementFormat = pgEnum('bank_statement_format', [
  'generic',
  'hdfc',
  'icici',
  'sbi',
]);

/** Imported bank statement batches per cash/bank account (F6.04). */
export const bankStatementImports = pgTable(
  'bank_statement_imports',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    bankAccountId: uuid('bank_account_id')
      .notNull()
      .references(() => bankAccounts.id, { onDelete: 'restrict' }),
    format: bankStatementFormat('format').notNull(),
    fileName: text('file_name').notNull(),
    statementFrom: date('statement_from', { mode: 'string' }).notNull(),
    statementTo: date('statement_to', { mode: 'string' }).notNull(),
    closingBalancePaise: bigint('closing_balance_paise', { mode: 'number' }),
    lineCount: integer('line_count').notNull(),
    importedBy: uuid('imported_by')
      .notNull()
      .references(() => users.id),
    importedAt: timestamptz('imported_at').notNull().defaultNow(),
  },
  (table) => [
    index('bank_statement_imports_account_idx').on(
      table.companyId,
      table.bankAccountId,
      table.importedAt,
    ),
    check('bank_statement_imports_date_range', sql`${table.statementFrom} <= ${table.statementTo}`),
    check('bank_statement_imports_line_count_positive', sql`${table.lineCount} > 0`),
    companyIsolation('bank_statement_imports'),
  ],
);

/** Individual bank statement transaction lines and their reconciliation status (F6.04). */
export const bankStatementLines = pgTable(
  'bank_statement_lines',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    importId: uuid('import_id')
      .notNull()
      .references(() => bankStatementImports.id, { onDelete: 'cascade' }),
    bankAccountId: uuid('bank_account_id')
      .notNull()
      .references(() => bankAccounts.id, { onDelete: 'restrict' }),
    lineNo: integer('line_no').notNull(),
    txnDate: date('txn_date', { mode: 'string' }).notNull(),
    description: text('description').notNull().default(''),
    reference: text('reference').notNull().default(''),
    debitPaise: bigint('debit_paise', { mode: 'number' }).notNull().default(0),
    creditPaise: bigint('credit_paise', { mode: 'number' }).notNull().default(0),
    balancePaise: bigint('balance_paise', { mode: 'number' }),
    status: bankStatementLineStatus('status').notNull().default('unmatched'),
    matchedVoucherId: uuid('matched_voucher_id').references(() => vouchers.id, {
      onDelete: 'restrict',
    }),
    matchedVoucherLineId: uuid('matched_voucher_line_id').references(() => voucherLines.id, {
      onDelete: 'restrict',
    }),
    adjustmentVoucherId: uuid('adjustment_voucher_id').references(() => vouchers.id, {
      onDelete: 'restrict',
    }),
    matchedBy: uuid('matched_by').references(() => users.id, { onDelete: 'set null' }),
    matchedAt: timestamptz('matched_at'),
    notes: text('notes').notNull().default(''),
  },
  (table) => [
    uniqueIndex('bank_statement_lines_import_line_key').on(table.importId, table.lineNo),
    index('bank_statement_lines_account_status_idx').on(
      table.companyId,
      table.bankAccountId,
      table.status,
    ),
    uniqueIndex('bank_statement_lines_matched_voucher_line_key')
      .on(table.matchedVoucherLineId)
      .where(sql`${table.matchedVoucherLineId} is not null`),
    check(
      'bank_statement_lines_one_side',
      sql`${table.debitPaise} >= 0 and ${table.creditPaise} >= 0 and ((${table.debitPaise} > 0) <> (${table.creditPaise} > 0))`,
    ),
    companyIsolation('bank_statement_lines'),
  ],
);

export const taxType = pgEnum('tax_type', ['gst', 'other']);

/** Configurable tax codes per company with effective-dated rate schedules (F6.06). */
export const taxCodes = pgTable(
  'tax_codes',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    code: text('code').notNull(),
    name: text('name').notNull(),
    taxType: taxType('tax_type').notNull().default('gst'),
    description: text('description').notNull().default(''),
    active: boolean('active').notNull().default(true),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('tax_codes_company_lower_code_key').on(table.companyId, sql`lower(${table.code})`),
    index('tax_codes_company_active_idx').on(table.companyId, table.active),
    check('tax_codes_code_non_empty', sql`length(btrim(${table.code})) > 0`),
    check('tax_codes_name_non_empty', sql`length(btrim(${table.name})) > 0`),
    companyIsolation('tax_codes'),
  ],
);

/** Effective-dated rates for a tax code; rate_bp is basis points (1800 = 18.00%). */
export const taxCodeRates = pgTable(
  'tax_code_rates',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    taxCodeId: uuid('tax_code_id')
      .notNull()
      .references(() => taxCodes.id, { onDelete: 'cascade' }),
    effectiveFrom: date('effective_from', { mode: 'string' }).notNull(),
    rateBp: integer('rate_bp').notNull(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('tax_code_rates_code_effective_key').on(table.taxCodeId, table.effectiveFrom),
    index('tax_code_rates_company_code_idx').on(
      table.companyId,
      table.taxCodeId,
      table.effectiveFrom,
    ),
    check('tax_code_rates_range', sql`${table.rateBp} >= 0 and ${table.rateBp} <= 10000`),
    companyIsolation('tax_code_rates'),
  ],
);

/** Configurable TDS sections, rates and thresholds per company (F6.08). */
export const tdsSections = pgTable(
  'tds_sections',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    section: text('section').notNull(),
    description: text('description').notNull().default(''),
    rateBp: integer('rate_bp').notNull(),
    singleBillThresholdPaise: bigint('single_bill_threshold_paise', { mode: 'number' })
      .notNull()
      .default(0),
    annualThresholdPaise: bigint('annual_threshold_paise', { mode: 'number' }).notNull().default(0),
    active: boolean('active').notNull().default(true),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('tds_sections_company_upper_section_key').on(
      table.companyId,
      sql`upper(${table.section})`,
    ),
    index('tds_sections_company_active_idx').on(table.companyId, table.active),
    check('tds_sections_section_non_empty', sql`length(btrim(${table.section})) > 0`),
    check('tds_sections_rate_bp_range', sql`${table.rateBp} >= 0 and ${table.rateBp} <= 3000`),
    check(
      'tds_sections_thresholds_non_negative',
      sql`${table.singleBillThresholdPaise} >= 0 and ${table.annualThresholdPaise} >= 0`,
    ),
    companyIsolation('tds_sections'),
  ],
);

/** Chartered accountant review sign-offs of company tax configuration (F6.10). */
export const taxConfigSignoffs = pgTable(
  'tax_config_signoffs',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    caName: text('ca_name').notNull(),
    caMembershipNumber: text('ca_membership_number').notNull().default(''),
    reviewDate: date('review_date', { mode: 'string' }).notNull(),
    notes: text('notes').notNull().default(''),
    signedOffBy: uuid('signed_off_by')
      .notNull()
      .references(() => users.id),
    signedOffByName: text('signed_off_by_name').notNull(),
    signedOffAt: timestamptz('signed_off_at').notNull().defaultNow(),
  },
  (table) => [
    index('tax_config_signoffs_company_signed_at_idx').on(table.companyId, table.signedOffAt),
    check('tax_config_signoffs_ca_name_non_empty', sql`length(btrim(${table.caName})) > 0`),
    companyIsolation('tax_config_signoffs'),
  ],
);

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
    clientId: uuid('client_id').references(() => parties.id, { onDelete: 'restrict' }),
    location: text('location').notNull().default(''),
    managerUserId: uuid('manager_user_id').references(() => users.id, { onDelete: 'set null' }),
    contractValuePaise: bigint('contract_value_paise', { mode: 'number' }).notNull().default(0),
    /** Cost-plus billing markup terms per contract (F5.11). */
    billingMarkupType: text('billing_markup_type').notNull().default('none'),
    billingMarkupRateBp: integer('billing_markup_rate_bp').notNull().default(0),
    billingMarkupFixedPaise: bigint('billing_markup_fixed_paise', { mode: 'number' })
      .notNull()
      .default(0),
    startDate: date('start_date', { mode: 'string' }),
    endDate: date('end_date', { mode: 'string' }),
    notes: text('notes').notNull().default(''),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('projects_company_code_key').on(table.companyId, table.code),
    index('projects_client_idx').on(table.clientId),
    index('projects_manager_idx').on(table.managerUserId),
    index('projects_company_search_trgm_idx').using(
      'gin',
      table.companyId,
      table.code.op('gin_trgm_ops'),
      table.name.op('gin_trgm_ops'),
      table.location.op('gin_trgm_ops'),
    ),
    check('projects_contract_value_non_negative', sql`${table.contractValuePaise} >= 0`),
    check(
      'projects_billing_markup_type_valid',
      sql`${table.billingMarkupType} in ('none', 'percent', 'fixed')`,
    ),
    check('projects_billing_markup_rate_non_negative', sql`${table.billingMarkupRateBp} >= 0`),
    check('projects_billing_markup_fixed_non_negative', sql`${table.billingMarkupFixedPaise} >= 0`),
    check(
      'projects_dates_order',
      sql`${table.startDate} is null or ${table.endDate} is null or ${table.endDate} >= ${table.startDate}`,
    ),
    companyIsolation('projects'),
  ],
);

/** Per-category cost budget for a project across the canonical Phase 5 cost categories. */
export const projectBudgets = pgTable(
  'project_budgets',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    category: projectCostCategory('category').notNull(),
    budgetPaise: bigint('budget_paise', { mode: 'number' }).notNull().default(0),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('project_budgets_project_category_key').on(table.projectId, table.category),
    index('project_budgets_company_idx').on(table.companyId),
    check('project_budgets_non_negative', sql`${table.budgetPaise} >= 0`),
    companyIsolation('project_budgets'),
  ],
);

/** Daily labour attendance by contractor, site and activity (F5.03). */
export const labourAttendance = pgTable(
  'labour_attendance',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    siteId: uuid('site_id')
      .notNull()
      .references(() => dimensionValues.id, { onDelete: 'restrict' }),
    contractorId: uuid('contractor_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'restrict' }),
    workDate: date('work_date', { mode: 'string' }).notNull(),
    activity: text('activity').notNull(),
    workers: integer('workers').notNull(),
    hoursCenti: integer('hours_centi').notNull().default(0),
    otRatePaise: integer('ot_rate_paise').notNull().default(0),
    notes: text('notes').notNull().default(''),
    /** Whether this site activity is billable to the client (F5.14). */
    isBillable: boolean('is_billable').notNull().default(false),
    /** Labour contractor bill this attendance was billed on (F5.04). */
    billedBillId: uuid('billed_bill_id').references(() => bills.id, { onDelete: 'set null' }),
    /** Specific supplier/contractor bill line created from this attendance entry. */
    billedBillLineId: uuid('billed_bill_line_id').references(() => billLines.id, {
      onDelete: 'set null',
    }),
    /** Specific supplier/contractor bill line for OT hours created from this attendance entry. */
    billedOtBillLineId: uuid('billed_ot_bill_line_id').references(() => billLines.id, {
      onDelete: 'set null',
    }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('labour_attendance_project_idx').on(table.projectId, table.workDate),
    index('labour_attendance_company_idx').on(table.companyId),
    index('labour_attendance_billed_idx').on(table.billedBillId),
    index('labour_attendance_billed_line_idx').on(table.billedBillLineId),
    index('labour_attendance_billed_ot_line_idx').on(table.billedOtBillLineId),
    check('labour_attendance_workers_positive', sql`${table.workers} > 0`),
    check('labour_attendance_hours_non_negative', sql`${table.hoursCenti} >= 0`),
    check('labour_attendance_ot_rate_non_negative', sql`${table.otRatePaise} >= 0`),
    companyIsolation('labour_attendance'),
  ],
);

/** Company material master (F5.06). Quantities elsewhere are thousandths of `unit`. */
export const materials = pgTable(
  'materials',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    code: text('code').notNull(),
    name: text('name').notNull(),
    unit: text('unit').notNull(),
    defaultTaxCodeId: uuid('default_tax_code_id').references((): AnyPgColumn => taxCodes.id, {
      onDelete: 'set null',
    }),
    active: boolean('active').notNull().default(true),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('materials_company_code_key').on(table.companyId, table.code),
    companyIsolation('materials'),
  ],
);

/**
 * Material receipts (GRN) into site stock and issues from site stock to the project (F5.06).
 * Value is integer paise: receipt = qty × rate; issue = weighted-average stock value.
 */
export const materialMovements = pgTable(
  'material_movements',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    siteId: uuid('site_id')
      .notNull()
      .references(() => dimensionValues.id, { onDelete: 'restrict' }),
    materialId: uuid('material_id')
      .notNull()
      .references(() => materials.id, { onDelete: 'restrict' }),
    kind: text('kind').notNull(),
    movementDate: date('movement_date', { mode: 'string' }).notNull(),
    quantityMilli: bigint('quantity_milli', { mode: 'number' }).notNull(),
    ratePaise: bigint('rate_paise', { mode: 'number' }).notNull(),
    valuePaise: bigint('value_paise', { mode: 'number' }).notNull(),
    supplierId: uuid('supplier_id').references(() => parties.id, { onDelete: 'restrict' }),
    billId: uuid('bill_id').references(() => bills.id, { onDelete: 'set null' }),
    paidFromLedgerId: uuid('paid_from_ledger_id').references(() => ledgers.id, {
      onDelete: 'restrict',
    }),
    pettyCashFundId: uuid('petty_cash_fund_id').references(() => pettyCashFunds.id, {
      onDelete: 'restrict',
    }),
    pettyCashEntryId: uuid('petty_cash_entry_id').references(() => pettyCashEntries.id, {
      onDelete: 'set null',
    }),
    voucherId: uuid('voucher_id').references(() => vouchers.id, { onDelete: 'set null' }),
    reference: text('reference').notNull().default(''),
    activity: text('activity').notNull().default(''),
    notes: text('notes').notNull().default(''),
    isBillable: boolean('is_billable').notNull().default(false),
    billedInvoiceId: uuid('billed_invoice_id').references((): AnyPgColumn => invoices.id, {
      onDelete: 'restrict',
    }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('material_movements_project_idx').on(table.projectId, table.movementDate),
    index('material_movements_site_material_idx').on(table.siteId, table.materialId),
    index('material_movements_company_idx').on(table.companyId),
    index('material_movements_billed_invoice_idx').on(table.billedInvoiceId),
    index('material_movements_voucher_idx').on(table.voucherId),
    index('material_movements_petty_cash_entry_idx').on(table.pettyCashEntryId),
    check('material_movements_kind_valid', sql`${table.kind} in ('receipt', 'issue')`),
    check(
      'material_movements_quantity_valid',
      sql`(${table.kind} = 'issue' and ${table.quantityMilli} > 0) or (${table.kind} = 'receipt' and ${table.quantityMilli} >= 0)`,
    ),
    check('material_movements_value_non_negative', sql`${table.valuePaise} >= 0`),
    check(
      'material_movements_billed_requires_billable',
      sql`${table.billedInvoiceId} is null or ${table.isBillable} = true`,
    ),
    check(
      'material_movements_source_exclusive',
      sql`${table.supplierId} is null or ${table.paidFromLedgerId} is null`,
    ),
    companyIsolation('material_movements'),
  ],
);

/**
 * Equipment hire at a project site (F5.07). amount = duration × rate (integer paise);
 * duration is in thousandths of the rate basis (day/hour). Posted as project `equipment` cost.
 */
export const equipmentHires = pgTable(
  'equipment_hires',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    siteId: uuid('site_id')
      .notNull()
      .references(() => dimensionValues.id, { onDelete: 'restrict' }),
    equipment: text('equipment').notNull(),
    supplierId: uuid('supplier_id').references(() => parties.id, { onDelete: 'restrict' }),
    billId: uuid('bill_id').references(() => bills.id, { onDelete: 'set null' }),
    startDate: date('start_date', { mode: 'string' }).notNull(),
    endDate: date('end_date', { mode: 'string' }),
    rateBasis: text('rate_basis').notNull(),
    ratePaise: bigint('rate_paise', { mode: 'number' }).notNull(),
    durationMilli: bigint('duration_milli', { mode: 'number' }).notNull(),
    startReadingMilli: bigint('start_reading_milli', { mode: 'number' }),
    endReadingMilli: bigint('end_reading_milli', { mode: 'number' }),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    reference: text('reference').notNull().default(''),
    notes: text('notes').notNull().default(''),
    isBillable: boolean('is_billable').notNull().default(false),
    billedInvoiceId: uuid('billed_invoice_id').references((): AnyPgColumn => invoices.id, {
      onDelete: 'restrict',
    }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('equipment_hires_project_idx').on(table.projectId, table.startDate),
    index('equipment_hires_company_idx').on(table.companyId),
    index('equipment_hires_billed_invoice_idx').on(table.billedInvoiceId),
    check('equipment_hires_rate_basis_valid', sql`${table.rateBasis} in ('day', 'hour')`),
    check('equipment_hires_duration_positive', sql`${table.durationMilli} > 0`),
    check(
      'equipment_hires_readings_valid',
      sql`(${table.startReadingMilli} is null and ${table.endReadingMilli} is null) or (${table.startReadingMilli} is not null and ${table.endReadingMilli} is not null and ${table.startReadingMilli} >= 0 and ${table.endReadingMilli} > ${table.startReadingMilli})`,
    ),
    check('equipment_hires_amount_non_negative', sql`${table.amountPaise} >= 0`),
    check(
      'equipment_hires_billed_requires_billable',
      sql`${table.billedInvoiceId} is null or ${table.isBillable} = true`,
    ),
    companyIsolation('equipment_hires'),
  ],
);

/**
 * Overhead allocations recorded on a project (F5.09, Req 9.8).
 * Combined with direct project costs when computing project profitability.
 */
export const projectOverheads = pgTable(
  'project_overheads',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    allocationDate: date('allocation_date', { mode: 'string' }).notNull(),
    description: text('description').notNull(),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    notes: text('notes').notNull().default(''),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('project_overheads_project_idx').on(table.projectId, table.allocationDate),
    index('project_overheads_company_idx').on(table.companyId),
    check('project_overheads_amount_positive', sql`${table.amountPaise} > 0`),
    companyIsolation('project_overheads'),
  ],
);

/** Contract rate schedule items per project (F5.12, Req 7.4). */
export const projectRateSchedules = pgTable(
  'project_rate_schedules',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    itemName: text('item_name').notNull(),
    unit: text('unit').notNull(),
    ratePaise: bigint('rate_paise', { mode: 'number' }).notNull(),
    ledgerId: uuid('ledger_id').references(() => ledgers.id, { onDelete: 'restrict' }),
    taxRate: integer('tax_rate').notNull().default(18),
    active: boolean('active').notNull().default(true),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('project_rate_schedules_project_name_key').on(
      table.projectId,
      sql`lower(${table.itemName})`,
    ),
    index('project_rate_schedules_project_idx').on(table.projectId),
    index('project_rate_schedules_company_idx').on(table.companyId),
    check('project_rate_schedules_rate_positive', sql`${table.ratePaise} > 0`),
    check('project_rate_schedules_tax_rate_valid', sql`${table.taxRate} in (0, 5, 12, 18, 28)`),
    companyIsolation('project_rate_schedules'),
  ],
);

/** Work entries (quantities, days or hours) recorded against a contract rate schedule (F5.12). */
export const projectWorkEntries = pgTable(
  'project_work_entries',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    siteId: uuid('site_id').references(() => dimensionValues.id, { onDelete: 'restrict' }),
    rateScheduleId: uuid('rate_schedule_id')
      .notNull()
      .references(() => projectRateSchedules.id, { onDelete: 'restrict' }),
    workDate: date('work_date', { mode: 'string' }).notNull(),
    description: text('description').notNull().default(''),
    quantityMilli: bigint('quantity_milli', { mode: 'number' }).notNull(),
    isBillable: boolean('is_billable').notNull().default(true),
    billedInvoiceId: uuid('billed_invoice_id').references((): AnyPgColumn => invoices.id, {
      onDelete: 'restrict',
    }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('project_work_entries_project_idx').on(table.projectId, table.workDate),
    index('project_work_entries_company_idx').on(table.companyId),
    index('project_work_entries_schedule_idx').on(table.rateScheduleId),
    index('project_work_entries_billed_invoice_idx').on(table.billedInvoiceId),
    check('project_work_entries_quantity_positive', sql`${table.quantityMilli} > 0`),
    check(
      'project_work_entries_billed_requires_billable',
      sql`${table.billedInvoiceId} is null or ${table.isBillable} = true`,
    ),
    companyIsolation('project_work_entries'),
  ],
);

/** Contract milestones per project (F5.13, Req 7.5). */
export const projectMilestones = pgTable(
  'project_milestones',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    sequenceNo: integer('sequence_no').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    /** Share of contract value in basis points (2500 = 25%). */
    percentageBp: integer('percentage_bp').notNull(),
    dueDate: date('due_date', { mode: 'string' }),
    status: text('status').notNull().default('pending'),
    billedInvoiceId: uuid('billed_invoice_id').references((): AnyPgColumn => invoices.id, {
      onDelete: 'restrict',
    }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('project_milestones_project_seq_key').on(table.projectId, table.sequenceNo),
    index('project_milestones_project_idx').on(table.projectId),
    index('project_milestones_company_idx').on(table.companyId),
    index('project_milestones_billed_invoice_idx').on(table.billedInvoiceId),
    check('project_milestones_sequence_positive', sql`${table.sequenceNo} > 0`),
    check('project_milestones_title_non_empty', sql`length(btrim(${table.title})) > 0`),
    check(
      'project_milestones_percentage_valid',
      sql`${table.percentageBp} > 0 and ${table.percentageBp} <= 10000`,
    ),
    check('project_milestones_status_valid', sql`${table.status} in ('pending', 'billed')`),
    check(
      'project_milestones_billed_consistency',
      sql`(${table.status} = 'billed' and ${table.billedInvoiceId} is not null) or (${table.status} <> 'billed' and ${table.billedInvoiceId} is null)`,
    ),
    companyIsolation('project_milestones'),
  ],
);

/** Variations and change orders per project (F5.15, Req 7.9). */
export const projectVariations = pgTable(
  'project_variations',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    variationNumber: text('variation_number').notNull(),
    variationDate: date('variation_date', { mode: 'string' }).notNull(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    status: text('status').notNull().default('active'),
    billedInvoiceId: uuid('billed_invoice_id').references((): AnyPgColumn => invoices.id, {
      onDelete: 'restrict',
    }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('project_variations_project_number_key').on(
      table.companyId,
      table.projectId,
      table.variationNumber,
    ),
    index('project_variations_project_idx').on(table.projectId, table.variationDate),
    index('project_variations_company_idx').on(table.companyId),
    index('project_variations_billed_invoice_idx').on(table.billedInvoiceId),
    check('project_variations_number_non_empty', sql`length(btrim(${table.variationNumber})) > 0`),
    check('project_variations_title_non_empty', sql`length(btrim(${table.title})) > 0`),
    check('project_variations_amount_positive', sql`${table.amountPaise} > 0`),
    check('project_variations_status_valid', sql`${table.status} in ('active', 'billed')`),
    check(
      'project_variations_billed_consistency',
      sql`(${table.status} = 'billed' and ${table.billedInvoiceId} is not null) or (${table.status} <> 'billed' and ${table.billedInvoiceId} is null)`,
    ),
    companyIsolation('project_variations'),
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
  'receive',
  'allocate',
  'adjust',
  'release',
  'generate',
  'skip',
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
    index('opening_balances_year_ledger_idx').on(table.financialYearId, table.ledgerId),
    index('opening_balances_company_year_idx').on(table.companyId, table.financialYearId),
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
    pgPolicy('audit_log_company_isolation', {
      for: 'all',
      using: sql`nullif(current_setting('app.company_id', true), '')::uuid is not null and (company_id = nullif(current_setting('app.company_id', true), '')::uuid or (entity_type = 'party' and exists (select 1 from parties p where p.id = audit_log.entity_id and p.type <> 'customer')))`,
      withCheck: sql`company_id = nullif(current_setting('app.company_id', true), '')::uuid`,
    }),
  ],
);

export interface AuditChangeRow {
  field: string;
  label: string;
  before: string | null;
  after: string | null;
}

export const deviceStatus = pgEnum('device_status', [
  'pending',
  'approved',
  'revoked',
  'deregistered',
]);

/** Desktop installations. The ID is generated by the device; registration is automatic and group-wide. */
export const devices = pgTable(
  'devices',
  {
    id: uuid('id').primaryKey(),
    /** SHA-256 of the device's secret token. */
    tokenHash: text('token_hash').notNull(),
    name: text('name').notNull(),
    platform: text('platform').notNull(),
    status: deviceStatus('status').notNull().default('approved'),
    numberPrefix: text('number_prefix'),
    requestedBy: uuid('requested_by').references(() => users.id, { onDelete: 'set null' }),
    requestedAt: timestamptz('requested_at').notNull().defaultNow(),
    approvedBy: uuid('approved_by').references(() => users.id, { onDelete: 'set null' }),
    approvedAt: timestamptz('approved_at'),
    revokedAt: timestamptz('revoked_at'),
    deregisteredBy: uuid('deregistered_by').references(() => users.id, { onDelete: 'set null' }),
    deregisteredAt: timestamptz('deregistered_at'),
    wipedAt: timestamptz('wiped_at'),
    lastSeenAt: timestamptz('last_seen_at').notNull().defaultNow(),
  },
  (table) => [uniqueIndex('devices_number_prefix_key').on(table.numberPrefix)],
);

/** Group-wide offline time thresholds enforced by approved desktop installations. */
export const offlineSettings = pgTable(
  'offline_settings',
  {
    id: smallint('id').primaryKey().default(1),
    reminderDays: integer('reminder_days').notNull().default(3),
    postingBlockedDays: integer('posting_blocked_days').notNull().default(7),
    readOnlyDays: integer('read_only_days').notNull().default(14),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    check('offline_settings_singleton_chk', sql`${table.id} = 1`),
    check(
      'offline_settings_thresholds_chk',
      sql`${table.reminderDays} >= 1 and ${table.postingBlockedDays} > ${table.reminderDays} and ${table.readOnlyDays} > ${table.postingBlockedDays} and ${table.readOnlyDays} <= 90`,
    ),
  ],
);

export const syncCommandStatus = pgEnum('sync_command_status', ['applied', 'rejected']);

/**
 * Idempotency log and replay outcome for offline outbox commands pushed from approved desktop
 * devices. Keyed uniquely by `(deviceId, commandId)` so retrying a sync batch never duplicates
 * records or audit entries.
 */
export const syncCommands = pgTable(
  'sync_commands',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    deviceId: uuid('device_id')
      .notNull()
      .references(() => devices.id, { onDelete: 'cascade' }),
    commandId: uuid('command_id').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    commandType: text('command_type').notNull(),
    entityId: uuid('entity_id').notNull(),
    status: syncCommandStatus('status').notNull(),
    payload: jsonb('payload').$type<unknown>().notNull(),
    resultJson: jsonb('result_json').$type<unknown>(),
    errorCode: text('error_code'),
    errorMessage: text('error_message'),
    fieldErrors: jsonb('field_errors').$type<Record<string, string> | null>(),
    appliedAt: timestamptz('applied_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('sync_commands_device_command_key').on(table.deviceId, table.commandId),
    index('sync_commands_company_applied_idx').on(table.companyId, table.appliedAt),
    companyIsolation('sync_commands'),
  ],
);

export const syncChangeOp = pgEnum('sync_change_op', ['insert', 'update', 'delete']);

/**
 * Monotonic server change log populated automatically by database triggers on synced tables so
 * approved desktop installations can pull incremental changes since their last sync sequence.
 */
export const syncChanges = pgTable(
  'sync_changes',
  {
    seq: bigserial('seq', { mode: 'number' }).primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    collection: text('collection').notNull(),
    entityId: uuid('entity_id').notNull(),
    op: syncChangeOp('op').notNull(),
    changedAt: timestamptz('changed_at').notNull().defaultNow(),
  },
  (table) => [
    index('sync_changes_company_seq_idx').on(table.companyId, table.seq),
    companyIsolation('sync_changes'),
  ],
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

export const intercompanyType = pgEnum('intercompany_type', [
  'shared_expense',
  'loan',
  'transfer',
  'charge',
]);

export const intercompanyStatus = pgEnum('intercompany_status', ['draft', 'posted']);

/**
 * Group-level inter-company transactions (shared expense, loan, transfer, charge) creating linked
 * vouchers in both companies when posted. Crosses two companies, so access is
 * guarded in server route handlers rather than single-company RLS.
 */
export const intercompanyTransactions = pgTable(
  'intercompany_transactions',
  {
    id: uuid('id').primaryKey(),
    documentNumber: text('document_number').notNull(),
    txnDate: date('txn_date', { mode: 'string' }).notNull(),
    txnType: intercompanyType('txn_type').notNull(),
    status: intercompanyStatus('status').notNull().default('draft'),
    sourceCompanyId: uuid('source_company_id')
      .notNull()
      .references(() => companies.id),
    targetCompanyId: uuid('target_company_id')
      .notNull()
      .references(() => companies.id),
    totalAmountPaise: bigint('total_amount_paise', { mode: 'number' }).notNull(),
    allocatedAmountPaise: bigint('allocated_amount_paise', { mode: 'number' }).notNull(),
    sourcePrimaryLedgerId: uuid('source_primary_ledger_id')
      .notNull()
      .references(() => ledgers.id, { onDelete: 'restrict' }),
    sourceSettlementLedgerId: uuid('source_settlement_ledger_id').references(() => ledgers.id, {
      onDelete: 'restrict',
    }),
    sourceIntercompanyLedgerId: uuid('source_intercompany_ledger_id')
      .notNull()
      .references(() => ledgers.id, { onDelete: 'restrict' }),
    targetPrimaryLedgerId: uuid('target_primary_ledger_id')
      .notNull()
      .references(() => ledgers.id, { onDelete: 'restrict' }),
    targetIntercompanyLedgerId: uuid('target_intercompany_ledger_id')
      .notNull()
      .references(() => ledgers.id, { onDelete: 'restrict' }),
    sourceVoucherId: uuid('source_voucher_id').references((): AnyPgColumn => vouchers.id, {
      onDelete: 'restrict',
    }),
    targetVoucherId: uuid('target_voucher_id').references((): AnyPgColumn => vouchers.id, {
      onDelete: 'restrict',
    }),
    narration: text('narration').notNull().default(''),
    postedAt: timestamptz('posted_at'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('intercompany_transactions_doc_number_key').on(table.documentNumber),
    index('intercompany_transactions_source_company_idx').on(table.sourceCompanyId, table.txnDate),
    index('intercompany_transactions_target_company_idx').on(table.targetCompanyId, table.txnDate),
    index('intercompany_transactions_status_idx').on(table.status),
    check(
      'intercompany_transactions_distinct_companies',
      sql`${table.sourceCompanyId} <> ${table.targetCompanyId}`,
    ),
    check(
      'intercompany_transactions_amounts_positive',
      sql`${table.totalAmountPaise} > 0 and ${table.allocatedAmountPaise} > 0 and ${table.allocatedAmountPaise} <= ${table.totalAmountPaise}`,
    ),
    check(
      'intercompany_transactions_allocation_type_rule',
      sql`${table.txnType} = 'shared_expense' or ${table.allocatedAmountPaise} = ${table.totalAmountPaise}`,
    ),
    check(
      'intercompany_transactions_settlement_required',
      sql`${table.txnType} = 'charge' or ${table.sourceSettlementLedgerId} is not null`,
    ),
  ],
);

export const groupReportStatement = pgEnum('group_report_statement', ['pnl', 'balance_sheet']);

/**
 * Shared group-level chart of report lines used by the group owner to map each company's
 * ledgers into a uniform P&L and Balance Sheet structure for consolidation.
 */
export const groupReportLines = pgTable(
  'group_report_lines',
  {
    id: uuid('id').primaryKey(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    statement: groupReportStatement('statement').notNull(),
    nature: ledgerNature('nature').notNull(),
    isIntercompany: boolean('is_intercompany').notNull().default(false),
    sortOrder: integer('sort_order').notNull(),
    active: boolean('active').notNull().default(true),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('group_report_lines_code_key').on(table.code),
    index('group_report_lines_nature_sort_idx').on(table.nature, table.sortOrder),
    check(
      'group_report_lines_statement_nature_match',
      sql`(${table.nature} in ('income', 'expense') and ${table.statement} = 'pnl') or (${table.nature} in ('asset', 'liability', 'equity') and ${table.statement} = 'balance_sheet')`,
    ),
  ],
);

/**
 * Maps each company ledger to one shared group report line. Cross-company table (no single-company
 * RLS); strictly guarded for group owner access in server route handlers.
 */
export const groupLedgerMappings = pgTable(
  'group_ledger_mappings',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    ledgerId: uuid('ledger_id')
      .notNull()
      .references(() => ledgers.id, { onDelete: 'cascade' }),
    groupLineId: uuid('group_line_id')
      .notNull()
      .references(() => groupReportLines.id, { onDelete: 'restrict' }),
    mappedBy: uuid('mapped_by').references(() => users.id, { onDelete: 'set null' }),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('group_ledger_mappings_company_ledger_key').on(table.companyId, table.ledgerId),
    index('group_ledger_mappings_line_idx').on(table.groupLineId),
  ],
);

export const documentTemplateType = pgEnum('document_template_type', [
  'invoice',
  'quotation',
  'purchase_order',
  'voucher',
  'expense_claim',
]);

export interface DocumentTemplateFieldsRow {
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

/** Configurable print and PDF document layouts per company (F7.07). */
export const documentTemplates = pgTable(
  'document_templates',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    documentType: documentTemplateType('document_type').notNull(),
    title: text('title').notNull(),
    headerNote: text('header_note').notNull().default(''),
    logoFileName: text('logo_file_name').notNull().default(''),
    logoContentType: text('logo_content_type').notNull().default(''),
    logoBase64: text('logo_base64').notNull().default(''),
    fields: jsonb('fields').$type<DocumentTemplateFieldsRow>().notNull(),
    termsAndConditions: text('terms_and_conditions').notNull().default(''),
    footerNote: text('footer_note').notNull().default(''),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('document_templates_company_type_key').on(table.companyId, table.documentType),
    companyIsolation('document_templates'),
  ],
);

export const alertType = pgEnum('alert_type', [
  'overdue_receivable',
  'overdue_payable',
  'low_petty_cash',
  'budget_overrun',
  'period_bill_unlock_request',
]);

/** Per-user notification and email alert preferences across all permitted companies (F7.08). */
export const userAlertPreferences = pgTable(
  'user_alert_preferences',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    alertType: alertType('alert_type').notNull(),
    inAppEnabled: boolean('in_app_enabled').notNull().default(true),
    emailEnabled: boolean('email_enabled').notNull().default(true),
    lowPettyCashPercent: integer('low_petty_cash_percent').notNull().default(20),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('user_alert_preferences_user_type_key').on(table.userId, table.alertType),
    index('user_alert_preferences_user_idx').on(table.userId),
    check(
      'user_alert_preferences_petty_cash_percent_range',
      sql`${table.lowPettyCashPercent} >= 1 and ${table.lowPettyCashPercent} <= 90`,
    ),
  ],
);

export const backupRunKind = pgEnum('backup_run_kind', [
  'full',
  'diff',
  'incr',
  'verify',
  'staging_restore',
]);

export const backupRunStatus = pgEnum('backup_run_status', ['running', 'succeeded', 'failed']);

/** Server-level backup, S3/restic copy, and staging restore telemetry (F8.02). */
export const backupRuns = pgTable(
  'backup_runs',
  {
    id: uuid('id').primaryKey(),
    runKind: backupRunKind('run_kind').notNull(),
    status: backupRunStatus('status').notNull(),
    startedAt: timestamptz('started_at').notNull().defaultNow(),
    finishedAt: timestamptz('finished_at'),
    durationMs: integer('duration_ms'),
    stanza: text('stanza').notNull().default('ledgerworks'),
    pgbackrestLabel: text('pgbackrest_label'),
    backupSizeBytes: bigint('backup_size_bytes', { mode: 'number' }),
    repoSizeBytes: bigint('repo_size_bytes', { mode: 'number' }),
    walStartLsn: text('wal_start_lsn'),
    walStopLsn: text('wal_stop_lsn'),
    pitrEarliestAt: timestamptz('pitr_earliest_at'),
    pitrLatestAt: timestamptz('pitr_latest_at'),
    s3Synced: boolean('s3_synced').notNull().default(false),
    s3Bucket: text('s3_bucket'),
    s3Endpoint: text('s3_endpoint'),
    s3ObjectCount: integer('s3_object_count'),
    s3SizeBytes: bigint('s3_size_bytes', { mode: 'number' }),
    resticSynced: boolean('restic_synced').notNull().default(false),
    resticSnapshotId: text('restic_snapshot_id'),
    resticRepo: text('restic_repo'),
    stagingRestored: boolean('staging_restored').notNull().default(false),
    stagingTarget: text('staging_target'),
    verifiedRecordCheck: text('verified_record_check'),
    errorMessage: text('error_message'),
    details: jsonb('details').$type<Record<string, unknown>>(),
    triggeredBy: uuid('triggered_by').references(() => users.id, { onDelete: 'set null' }),
  },
  (table) => [
    index('backup_runs_started_idx').on(table.startedAt),
    index('backup_runs_kind_status_idx').on(table.runKind, table.status, table.startedAt),
  ],
);

export const migrationSourceFormat = pgEnum('migration_source_format', [
  'excel_workbook',
  'tally_xml',
]);

/** Committed data migration batches and captured source totals for Trial Balance reconciliation (F8.03). */
export const migrationBatches = pgTable(
  'migration_batches',
  {
    id: uuid('id').primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    financialYearId: uuid('financial_year_id')
      .notNull()
      .references(() => financialYears.id, { onDelete: 'cascade' }),
    sourceFormat: migrationSourceFormat('source_format').notNull(),
    sourceFileName: text('source_file_name').notNull(),
    importedLedgersCount: integer('imported_ledgers_count').notNull().default(0),
    importedPartiesCount: integer('imported_parties_count').notNull().default(0),
    importedProjectsCount: integer('imported_projects_count').notNull().default(0),
    importedOpeningRowsCount: integer('imported_opening_rows_count').notNull().default(0),
    importedVouchersCount: integer('imported_vouchers_count').notNull().default(0),
    sourceSummary: jsonb('source_summary').$type<Record<string, unknown>>().notNull(),
    reconciled: boolean('reconciled').notNull().default(false),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('migration_batches_company_created_idx').on(table.companyId, table.createdAt),
    companyIsolation('migration_batches'),
  ],
);

/** User-created read-only MCP (Model Context Protocol) bearer tokens for connecting AI agents. */
export const mcpTokens = pgTable(
  'mcp_tokens',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    /** Safe non-secret prefix (e.g. `lwmcp_Ab12Cd34`) shown in the UI to identify the token. */
    tokenPrefix: text('token_prefix').notNull(),
    /** SHA-256 hex digest of the bearer secret; plaintext is never stored. */
    tokenHash: text('token_hash').notNull(),
    /** Null = all companies accessible to the user; non-null array = restricted subset of company IDs. */
    allowedCompanyIds: jsonb('allowed_company_ids').$type<string[] | null>().default(null),
    expiresAt: timestamptz('expires_at'),
    lastUsedAt: timestamptz('last_used_at'),
    usageCount: integer('usage_count').notNull().default(0),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    revokedAt: timestamptz('revoked_at'),
    revokedReason: text('revoked_reason'),
  },
  (table) => [
    uniqueIndex('mcp_tokens_token_hash_key').on(table.tokenHash),
    index('mcp_tokens_user_created_idx').on(table.userId, table.createdAt),
  ],
);
