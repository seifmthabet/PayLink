FROM node:24-slim

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable && corepack prepare pnpm@11.25.0 --activate

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json ./
COPY apps/mock-billers/package.json ./apps/mock-billers/package.json
COPY packages/config/package.json ./packages/config/package.json

RUN pnpm install --frozen-lockfile

COPY packages/config ./packages/config
COPY apps/mock-billers ./apps/mock-billers

RUN pnpm --filter mock-billers build

ENV NODE_ENV=production
WORKDIR /app/apps/mock-billers

# One listener per biller: ElectroCo 4001, AquaCo 4002, TopUpNet 4003.
# Override with MOCK_ELECTROCO_PORT, MOCK_AQUACO_PORT and MOCK_TOPUPNET_PORT.
EXPOSE 4001 4002 4003

USER node
CMD ["node", "dist/main.js"]
