# Security Assessment

- **Overall rating:** Partial (strong core auth/session/RLS/MFA controls; critical CI/scan gaps and one P1 cryptographic signature gap).
- **Static & dependency scan status:** **Not implemented** — Semgrep, Gitleaks, `pnpm audit`, and CycloneDX SBOM are not yet configured in CI (`LW-SEC-002`).

## Verified Controls (File & Line Evidence)

| Area                        | Status | Evidence                                                                                                                                                                                                                                                                             |
| --------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Password hashing            | Strong | Argon2id (19 MiB, 2 iterations, 1 lane, 16-byte random salt), min length 12, dummy-hash timing defense (`apps/server/src/auth/password.ts:4-37`)                                                                                                                                     |
| Sessions & cookies          | Strong | 32-byte random `base64url` token, SHA-256 hashed at rest, idle + absolute timeout, disabled-user revocation (`apps/server/src/auth/sessions.ts:27-115`); cookies set `httpOnly: true, secure: true, sameSite: 'strict', path: '/'` (`apps/server/src/auth/routes.ts:84`)             |
| Brute-force throttling      | Strong | Sliding-window email + IP failure counters in PostgreSQL `loginAttempts`, reset on success (`apps/server/src/auth/throttle.ts:28-76`)                                                                                                                                                |
| TOTP MFA                    | Strong | AES-256-GCM encrypted TOTP secrets (`v1:iv:tag:ct`), replay protection via `lastUsedStep`, 10 recovery codes (`apps/server/src/auth/mfa.ts:24-80`)                                                                                                                                   |
| Tenant isolation (RLS)      | Strong | Transaction-local `set_config('app.company_id', companyId, true)` in `withCompany()` and `mapCompaniesWithConcurrency()` (`apps/server/src/companies/context.ts:28-80`)                                                                                                              |
| MCP read-only internal auth | Strong | Single-use 32-byte random hex nonce strictly in-process, deleted in `finally`, rejected for non-GET (`apps/server/src/mcp/internal-auth.ts:19-43`)                                                                                                                                   |
| MCP tokens                  | Strong | Prefixed 32-byte random `base64url` tokens, SHA-256 hashed at rest, company-scoped, revocable, expiring (`apps/server/src/mcp/tokens.ts:34-70`)                                                                                                                                      |
| Proxy header stripping      | Strong | Caddy strips `X-LedgerWorks-Tunnel` and `X-LedgerWorks-Auditor-Host` on LAN/Tailscale/ngrok listeners (`deploy/Caddyfile:42-47`)                                                                                                                                                     |
| Transport/browser headers   | Strong | HSTS (`max-age=31536000`), `nosniff`, `DENY`, `Referrer-Policy`, and `Content-Security-Policy` at Caddy (`deploy/Caddyfile:11-17`); `Permissions-Policy` and `Content-Security-Policy` (`default-src 'none'; frame-ancestors 'none'`) at Fastify (`apps/server/src/app.ts:112-120`). |

## Findings

1. **LW-SEC-001 (P1, High, CWE-347): Unverified JWT signature in Cloudflare Access assertion check — REMEDIATED (Stage 4a).**
   - Added `verifyCloudflareAccessJwtSignature` in `apps/server/src/operations/remote-access.ts` using Node built-in `node:crypto` with strict asymmetric allowlist (`RS256`/`RS384`/`RS512`/`ES256`/`ES384`), 5-minute JWKS cache, single cache-miss refresh for key rotation, and fail-closed verification when `cloudflareAccessRequired` is true.
   - Covered by unit/security tests in `apps/server/src/operations/remote-access.test.ts` (`[SEC-005] [evidence:unit_test]`): valid RS256/ES256, tampered payload, untrusted signing key, `alg: none`/`HS256` rejection, and unknown `kid` single refresh.
2. **LW-SEC-002 (P2, High): Automated security gates — REMEDIATED (Stages 1 & 3).** Gitleaks secret scan, pinned Semgrep SAST, `pnpm audit` (0 critical / 0 high), and CycloneDX 1.5 SBOM wired in CI (`scripts/quality-gates.sh`, `.github/workflows/ci.yml`).
3. **LW-SEC-003 (P2, Medium): Missing `Content-Security-Policy` header — REMEDIATED (Stage 4a).** Added edge CSP in `deploy/Caddyfile` and API CSP (`default-src 'none'; frame-ancestors 'none'`) in `apps/server/src/app.ts` (tested in `apps/server/src/app.test.ts`).
4. **BL-SEC-001 (P3, Low): Missing `.github/dependabot.yml` / Renovate.**
5. **BL-SEC-002 (P3, Low): Missing `SECURITY.md`.**
6. **LW-SEC-004 (P3, Low): `/health` exposes `x-ledgerworks-slot` header** (`apps/server/src/app.ts:150`).
7. **LW-SEC-005 (P3, Low): `/mcp` emits `access-control-allow-origin: *`** (`apps/server/src/mcp/routes.ts:50-58`). Acceptable for stateless Bearer-only API; document in threat model.

_Secrets handling:_ `deploy/.env` exists locally (gitignored) and was **not** read or copied. Never write real secrets into tracked files or docs.
