FROM node:24-slim

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable && corepack prepare pnpm@12.26.0 --activate

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json ./
COPY apps/mock-billers/package.json ./apps/mock-billers/package.json
COPY packages/config/package.json ./packages/config/package.json

RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 build-essential \
  && rm -rf /var/lib/apt/lists/*

RUN pnpm install --frozen-lockfile

COPY packages/config ./packages/config
COPY apps/mock-billers ./apps/mock-billers

RUN pnpm --filter mock-billers build

ENV NODE_ENV=production
ENV DB_PATH=/data/mock-billers.sqlite
WORKDIR /app/apps/mock-billers
RUN mkdir -p /data && chown node:node /data

EXPOSE 4000 4001 4002 4003 4004 8080
HEALTHCHECK --interval=10s --timeout=3s --retries=5 \
  CMD node -e "const ports=[4001,4002,4003];if(process.env.NETCO_PORT!=='off')ports.push(4004);const checks=ports.map((p)=>fetch('http://127.0.0.1:'+p+'/health').then((r)=>{if(!r.ok)throw new Error(String(p))}));checks.push(fetch('http://127.0.0.1:4000/__control/health').then((r)=>{if(!r.ok)throw new Error('control')}));Promise.all(checks).catch(()=>process.exit(1))"

USER node
CMD ["node", "dist/main.js"]
