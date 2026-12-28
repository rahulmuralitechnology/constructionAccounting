# LedgerWorks AI & MCP Integration Guide

LedgerWorks includes a built-in **read-only Model Context Protocol (MCP) server** so AI assistants (Claude Desktop, Cursor, ChatGPT, and custom MCP clients) can securely query live accounting data, project reports, vouchers, receivables/payables, audit trails, and in-app help guides using your existing user permissions.

---

## 1. Architecture & Endpoints

| Component                          | Endpoint / Location                             | Description                                                                                                                                                                           |
| ---------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **MCP Streamable HTTP Endpoint**   | `POST /api/mcp` (`DELETE`, `OPTIONS`)           | Stateless JSON-RPC 2.0 endpoint implemented in `apps/server/src/mcp/routes.ts` and `protocol.ts`. Authenticates via `Authorization: Bearer <token>`.                                  |
| **UI Management Page**             | `/mcp` (**AI & MCP** in left navigation drawer) | Implemented in `apps/web/src/pages/mcp/McpConnectionsPage.tsx`. Create/revoke personal MCP tokens, browse the tool catalog, copy ready-made client configs, and test example prompts. |
| **ChatGPT OAuth 2.1 + MCP Bridge** | `127.0.0.1:8090` (`mcp-chatgpt-bridge.mjs`)     | Optional local bridge managed by `deploy/windows/run-server.mjs` providing OAuth 2.1 onboarding for ChatGPT connectors.                                                               |

> **CORS & Statelessness:** `POST /api/mcp` returns `Cache-Control: no-store` and allows `Content-Type`, `Authorization`, `Accept`, `MCP-Session-Id`, and `MCP-Protocol-Version`. `GET /api/mcp` returns `405` because the endpoint operates statelessly over `POST`.

---

## 2. Connecting an AI Client in 3 Steps

1. Sign in to LedgerWorks and open **AI & MCP** (`/mcp`) from the left navigation drawer.
2. Click **Create token** (`McpCreateDialog`), enter a descriptive label (e.g., `Claude Desktop — Office Laptop`), and optionally set an expiration date. Copy the bearer token shown **once** after creation.
3. Open **Setup instructions** (`McpSetupDialog`) and copy the JSON config block for your client:
   - **Streamable HTTP URL:** `https://<your-ledgerworks-host>/api/mcp`
   - **Header:** `Authorization: Bearer <your-mcp-token>`

To disconnect a client at any time, click **Revoke** next to the token on `/mcp`. Revoked tokens are immediately rejected with `401`.

---

## 3. Security Model

- **Strictly Read-Only:** Every MCP tool is read-only — AI assistants **cannot** create, edit, post, reverse, delete, or export mutations against your accounting books.
- **Per-User RBAC & PostgreSQL RLS:** Tokens execute under the owning user's identity through internal Fastify dispatch (`apps/server/src/mcp/internal-auth.ts`). PostgreSQL row-level security (`ledgerworks_app`) ensures an assistant can only read companies and records that user can access.
- **Token Hygiene:** Tokens are hashed in the database (`apps/server/src/mcp/tokens.ts`), never returned again after creation, and can be revoked individually without changing your login password.

---

## 4. Available MCP Tool Catalog

All tools below are registered in `apps/server/src/mcp/tools.ts`:

### Workspace, Companies & Search

| Tool                     | Purpose                                                                          |
| ------------------------ | -------------------------------------------------------------------------------- |
| `get_workspace_overview` | Summarizes accessible companies, active status, and key workspace links.         |
| `list_companies`         | Lists all companies accessible to the token owner.                               |
| `search_records`         | Global search across vouchers, bills, invoices, parties, projects, and accounts. |
| `list_notifications`     | Lists unread/recent alerts and inbox notifications.                              |
| `search_help_guides`     | Searches in-app LedgerWorks help guides and instructions.                        |

### Core Accounting & Financial Statements

| Tool                      | Purpose                                                                           |
| ------------------------- | --------------------------------------------------------------------------------- |
| `list_financial_years`    | Lists financial years and open/closed status.                                     |
| `get_period_close_status` | Checks soft-close status and checklist items for accounting periods.              |
| `list_chart_of_accounts`  | Returns account groups and ledgers (with opening/current metadata).               |
| `get_trial_balance`       | Returns balanced Trial Balance totals for a date range.                           |
| `get_general_ledger`      | Returns ledger movement lines and running balance.                                |
| `get_profit_and_loss`     | Returns Profit & Loss statement totals.                                           |
| `get_balance_sheet`       | Returns Balance Sheet assets, liabilities, and equity.                            |
| `get_cash_flow`           | Returns company cash flow report.                                                 |
| `list_vouchers`           | Lists journal/payment/receipt/contra vouchers with filters.                       |
| `get_voucher_detail`      | Fetches full debit/credit lines, status, narration, and metadata for one voucher. |

### Contacts, Payables, Receivables & Ageing

| Tool                        | Purpose                                                                           |
| --------------------------- | --------------------------------------------------------------------------------- |
| `list_parties`              | Lists contacts (customers, suppliers, subcontractors, labour, employees, other).  |
| `get_party_ledger`          | Returns separate payable and receivable ledger history for a contact.             |
| `list_supplier_bills`       | Lists supplier/subcontractor bills and payment status.                            |
| `get_supplier_bill_detail`  | Fetches line items, tax/TDS, retention, and settlement details for a bill.        |
| `get_payables_summary`      | Summarizes outstanding supplier payables.                                         |
| `list_supplier_payments`    | Lists supplier payments and advance adjustments.                                  |
| `list_client_invoices`      | Lists client sales/RA invoices.                                                   |
| `get_client_invoice_detail` | Fetches invoice line items, GST, retention, and receipt allocations.              |
| `list_customer_receipts`    | Lists customer receipts and unallocated balances.                                 |
| `get_ageing_report`         | Returns receivable/payable ageing buckets (including opening balance settlement). |

### Expenses, Advances, Claims & Petty Cash

| Tool                              | Purpose                                                   |
| --------------------------------- | --------------------------------------------------------- |
| `list_office_expenses`            | Lists recorded office expenses and liability/paid status. |
| `list_tada_claims`                | Lists employee TA/DA expense claims.                      |
| `get_advances_and_reimbursements` | Lists employee advances, adjustments, and reimbursements. |
| `list_petty_cash_funds`           | Lists site petty cash imprest funds and balances.         |
| `get_expense_report`              | Returns expense breakdown reports.                        |

### Construction Projects & Cash/Banking

| Tool                                | Purpose                                                                    |
| ----------------------------------- | -------------------------------------------------------------------------- |
| `list_projects`                     | Lists construction projects and sites.                                     |
| `get_project_overview`              | Summarizes budgets, progress, billing mode, and key metrics for a project. |
| `get_project_report_pack`           | Returns project profitability and budget-vs-actual reports.                |
| `list_billable_costs_and_materials` | Lists billable cost entries, site materials, and billing status.           |
| `get_cash_and_bank`                 | Returns cash/bank account balances and reconciliation overview.            |

### Group Consolidation & Audit

| Tool                       | Purpose                                                                |
| -------------------------- | ---------------------------------------------------------------------- |
| `get_group_overview`       | Returns group-level Owner KPIs, cash position, and company comparison. |
| `get_record_audit_history` | Returns chronological audit trail events for a specific record.        |

_(Note: `get_tax_and_tds_summary` is currently commented out in `tools.ts`.)_

---

## 5. Related Source Files

- `apps/server/src/mcp/routes.ts` — Fastify HTTP endpoints (`/mcp`, token CRUD, catalog).
- `apps/server/src/mcp/protocol.ts` — JSON-RPC 2.0 MCP handshake & tool dispatch.
- `apps/server/src/mcp/tools.ts` — Tool schemas, descriptors, and read-only handlers.
- `apps/server/src/mcp/tokens.ts` — Token generation, hashing, validation, and revocation.
- `apps/server/src/mcp/internal-auth.ts` — Scoped internal auth propagation for RLS queries.
- `apps/server/src/mcp/mcp.test.ts` — MCP unit tests.
- `apps/web/src/pages/mcp/` — `McpConnectionsPage`, `McpCatalogSection`, `McpCreateDialog`, `McpSetupDialog`.
