<!-- Generated from FRAMEWORK.md by scripts/split_framework.py. Do not edit; edit the framework file and re-run the script. -->

# SECTION 9 — DATABASE, DATA AND API ENGINEERING

Create:

docs/05-data-and-integration/

Documents:

- database-schema.md
- data-dictionary.md
- entity-relationship-diagram.md
- database-migration-plan.md
- data-validation.md
- data-retention-policy.md
- api-specification.md
- api-versioning.md
- external-integrations.md

Database requirements:

- Correct normalization where appropriate.
- Primary and foreign keys.
- Appropriate constraints.
- Indexing.
- Transaction management.
- Connection management.
- Query optimization.
- Migration management.
- Backup and restoration.
- Data integrity.
- Data privacy.
- Retention and deletion.
- Money stored as integers in the currency's minor unit (paise, cents) with the currency recorded; never floating point. Rounding rules are explicit and tested. Display goes through one shared formatter.
- Dates and times stored in UTC with the business time zone and fiscal calendar recorded where they matter (for example an April–March financial year).

API requirements:

- REST, GraphQL or other appropriate architecture.
- OpenAPI documentation where applicable.
- Request and response validation.
- Authentication.
- Authorization.
- Rate limiting.
- Error handling.
- API versioning.
- Contract testing.
- Integration testing.
- Backward compatibility.

Use safe migration procedures and test rollback or recovery procedures.

## 9.1 API compatibility governance

- Treat every published API (REST, GraphQL, gRPC, events, SDKs) as a contract with consumers.
- Run an automated compatibility check in CI (for example an OpenAPI or schema diff). A breaking change fails the build unless it ships under a new major API version.
- Use consumer-driven contract tests (for example Pact) for internal consumers, and run provider verification before every release.
- Publish a deprecation policy with minimum notice periods. Announce deprecations in the changelog and API documentation, signal them in responses where the protocol supports it (for example `Deprecation` and `Sunset` headers), and monitor remaining usage before removal.
- Record each breaking change in an ADR with migration guidance for consumers.

## 9.2 Data migration rehearsal and rollback evidence

For every C3+ schema or data migration, record in `docs/evidence/migrations/<migration-id>.md`:

- The rehearsal environment and dataset (a production-like snapshot, masked where it contains personal data).
- The forward migration duration, locks taken and peak resource use.
- Data verification: row counts, checksums or invariants before and after.
- Rollback or restore rehearsal: the method (down-migration, expand-and-contract, point-in-time restore), its duration and its verification result.
- Go/no-go criteria and the approver.

A migration without a rehearsal record is not release-ready.

---

## 9.4 API contract and conventions

- **Contract first.** The API contract (for example `api/openapi.yaml`) is written or changed before the code; server stubs and the typed client are generated from it (Section 8.1).
- Keep one conventions document (`docs/05-data-and-integration/api-conventions.md`) that every endpoint follows:
  - one response shape for success and for lists;
  - errors as Problem Details (RFC 9457) with a stable `type` or code, a human `title` and `detail`, and per-field validation errors that the client maps to form fields;
  - a status-code table (which codes the API returns, and when);
  - naming for paths, fields and enums;
  - pagination with a maximum page size;
  - **optimistic concurrency**: updates carry the record's version (`If-Match` or a `version` field), the server checks it in the locking read, and a stale write returns 409 or 412 instead of silently overwriting.

## 9.3 Database roles and migration discipline

- **Least-privilege database roles.** The application connects as a role that cannot change schema (no DDL) and, where records are deactivated rather than deleted, cannot `DELETE`. Migrations and bootstrap run as a separate migrator role. Audit storage uses its own writer and reader roles.
- **Never edit a merged migration.** Add a new one. Each migration cites the rule or requirement IDs it implements.
- **Every table has a table document** (`docs/05-data-and-integration/tables/<table>.md` or the project's equivalent) with purpose, columns, constraints, relationships, access, retention, an append-only migration history and an append-only changelog. A migration that changes a table is not merged unless the same change updates that document; CI checks this.
- **Irreversible migrations** record the pre-deployment backup location before they are deployed (Section 9.2).
