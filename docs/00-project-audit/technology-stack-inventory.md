# Technology Stack Inventory

| Layer                     | Technology                                                                       | Version / Location                                                                 |
| ------------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Runtime & package manager | Node.js, pnpm, Turborepo                                                         | `node >=22`, `pnpm@9.15.0`, `turbo@^2.11.10` (`pnpm-lock.yaml`)                    |
| Language & toolchain      | TypeScript, ESLint, Prettier                                                     | `typescript@^6.0.3`, `eslint@^10.13.0`, `prettier@^3.9.10`                         |
| Backend API               | Fastify, `@fastify/cookie`, Zod, Drizzle ORM                                     | `fastify@^5.12.7`, `zod@^4.6.7`, `drizzle-orm@^0.45.4` (`apps/server`)             |
| Database                  | PostgreSQL (RLS role `ledgerworks_app`), Drizzle Kit                             | 98 SQL migrations (`packages/db/migrations/0000–0097`)                             |
| Auth & Crypto             | Argon2id (`hash-wasm`), TOTP (`otpauth`, `qrcode`), Node `crypto`                | `hash-wasm@^4.12.0`, `otpauth@^9.5.2` (`apps/server/src/auth/`)                    |
| Storage & Email           | SeaweedFS S3 (`@aws-sdk/client-s3`), Nodemailer                                  | `apps/server/package.json`                                                         |
| Web frontend              | React, Vite, React Router, MUI v7, Data Grid, Date Pickers, Day.js               | `react@^19.3.1`, `vite@^8.3.5`, `@mui/material@^7.0.0` (`apps/web`, `packages/ui`) |
| Desktop client            | Electron, electron-builder, electron-updater, encrypted SQLite                   | `electron@^45.0.0`, `v1.0.26` (`apps/desktop`)                                     |
| Testing                   | Vitest, Playwright                                                               | `vitest@^5.0.5`, `@playwright/test@^1.64.1`                                        |
| Infrastructure            | Caddy, Docker Compose (dev/Linux), native Windows blue-green (`deploy/windows/`) | `deploy/Caddyfile`, `deploy/docker-compose.yml`                                    |
| AI integration            | Stateless read-only Streamable HTTP MCP server (`/api/mcp`)                      | `apps/server/src/mcp/` (no LLM SDK)                                                |
| Framework                 | Engineering Framework                                                            | `2.10.1` (`2bd3b607730c57b8f0ea5c0449b21aeb14f93850`)                              |
