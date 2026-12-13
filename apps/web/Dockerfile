# syntax=docker/dockerfile:1

# Build inside the web workspace. The build context is apps/web so the root
# compose file can use `build: apps/web`; there is no workspace lockfile here,
# so the install resolves from package.json.
FROM node:22-slim AS build

ARG VITE_API_URL=http://localhost:3000
ARG VITE_USE_MOCKS=false

ENV VITE_API_URL=$VITE_API_URL \
    VITE_USE_MOCKS=$VITE_USE_MOCKS \
    CI=1

RUN corepack enable && corepack prepare pnpm@12.26.0 --activate

WORKDIR /app

COPY package.json ./
RUN pnpm install --no-frozen-lockfile

COPY . .
RUN pnpm build

FROM nginx:1.29-alpine AS runtime

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80

# nginx needs root to bind port 80; its worker processes run as nginx.
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD wget -qO- http://127.0.0.1/ >/dev/null || exit 1
