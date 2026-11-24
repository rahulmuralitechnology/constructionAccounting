# syntax=docker/dockerfile:1
FROM node:22-alpine AS build
WORKDIR /repo
RUN corepack enable

# Every workspace manifest is copied so the lockfile stays valid; only server dependencies are installed.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY apps/desktop/package.json apps/desktop/
COPY packages ./packages
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --filter "@ledgerworks/server..."

COPY apps/server ./apps/server
RUN pnpm --filter @ledgerworks/server build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production \
    MIGRATIONS_DIR=/app/migrations \
    UPDATES_DIR=/app/updates
COPY --from=build /repo/apps/server/dist ./dist
COPY --from=build /repo/packages/db/migrations ./migrations
RUN mkdir -p /app/updates && chown node:node /app/updates
USER node
EXPOSE 3000
CMD ["node", "dist/index.js"]
