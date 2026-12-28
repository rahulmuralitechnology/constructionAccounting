# Architecture Assessment

- **Overall rating:** Partial
- **Strengths (evidence-backed):**
  - Clean pnpm/Turborepo workspace separation: `packages/domain` (pure business rules/validators), `packages/core` (shared contracts/error types), `packages/db` (schema/migrations/UUIDv7), `packages/ui` (shared MUI theme & components), `apps/server`, `apps/web`, `apps/desktop`.
  - Strong multi-company tenant isolation: `withCompany()` sets transaction-local `app.company_id` via `set_config('app.company_id', companyId, true)` inside PostgreSQL transactions (`apps/server/src/companies/context.ts:28-37`); `mapCompaniesWithConcurrency()` resets `app.company_id` per company inside worker transactions.
  - Secure internal MCP delegation: `withInternalMcpAuth()` issues a single-use 32-byte random hex nonce strictly in-process; `consumeInternalMcpAuth()` rejects all non-GET methods (`apps/server/src/mcp/internal-auth.ts:34-43`).
  - Documented architecture map in `docs/developer-architecture-and-api.md`.
- **Gaps:**
  - `LW-ARCH-001` (P2): Four tax route modules (`registerTaxCodeRoutes`, `registerTdsRoutes`, `registerTaxSignoffRoutes`, `registerTaxReportRoutes`) are commented out in `apps/server/src/app.ts:42,48-50,173-175,187` (`// Tax routes hidden while tax is disabled`). Needs ADR/documentation clarity.
  - `BL-API-001` (P3): No OpenAPI specification or CI contract check for Fastify routes.
  - `LW-DOC-002` (P3): No ADRs committed prior to `docs/decisions.md`.
- **Hotspots:** `apps/desktop/package.json` (18 changes), `apps/desktop/src/offline/local-api.ts` (10), `apps/server/src/parties/routes.ts` (9), `apps/web/src/api.ts` (8), `deploy/scripts/deploy-live.ps1` (8), `apps/server/src/bills/routes.ts` (8), `apps/server/src/reports/ageing.ts` (8).
