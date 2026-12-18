FROM node:24-slim

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable && corepack prepare pnpm@12.26.0 --activate

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json ./
COPY apps/api/package.json ./apps/api/package.json
COPY packages/config/package.json ./packages/config/package.json
COPY packages/contracts/package.json ./packages/contracts/package.json
COPY packages/shared-kernel/package.json ./packages/shared-kernel/package.json
COPY packages/database/package.json ./packages/database/package.json
COPY packages/messaging/package.json ./packages/messaging/package.json
COPY packages/notifications/package.json ./packages/notifications/package.json

RUN pnpm install --frozen-lockfile

COPY packages ./packages
COPY apps/api ./apps/api

RUN pnpm --filter @repo/shared-kernel build \
  && pnpm --filter @repo/contracts build \
  && pnpm --filter @repo/database build \
  && pnpm --filter @repo/messaging build \
  && pnpm --filter @repo/notifications build \
  && pnpm --filter api build

WORKDIR /app/apps/api
EXPOSE 3000 8080
CMD ["node", "dist/main"]
