#!/usr/bin/env bash
# One command to start the full local PayLink demo stack with demo data.
# Safe to rerun: migrations and the seed are idempotent and never reset data.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

if [[ ! -f apps/api/.env ]]; then
  cp .env.example apps/api/.env
  echo "Created apps/api/.env from .env.example (local development defaults)."
fi

echo "Building and starting PayLink (Postgres, RabbitMQ, mock billers, migrate, seed, API, worker, web)..."
docker compose up -d --build

echo "Waiting for the API and web app..."
for attempt in $(seq 1 60); do
  if curl -fsS http://127.0.0.1:3000/health >/dev/null 2>&1 &&
    curl -fsS http://127.0.0.1:8080/ >/dev/null 2>&1; then
    break
  fi
  if [[ "$attempt" -eq 60 ]]; then
    docker compose ps
    docker compose logs --tail=80 api seed migrate
    echo "PayLink did not become healthy in time." >&2
    exit 1
  fi
  sleep 2
done

cat <<'EOF'
PayLink demo stack is ready:
  Web:    http://localhost:8080
  API:    http://localhost:3000
  Health: http://localhost:3000/health

Demo logins (password: password123):
  Customer CUST-1001   wallet 5000.00 EGP
  Agent    AGENT-2001  wallet 5000.00 EGP
  Support  SUPPORT-3001
  Admin    ADMIN-4001

Re-run only the idempotent seed: docker compose run --rm seed
EOF
