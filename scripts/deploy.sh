#!/usr/bin/env bash
# Safe Docker Compose deployment with a bounded health check and rollback to
# the previous known-good image tag. It never deletes volumes or reverses
# database migrations.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

RELEASE_TAG="${RELEASE_TAG:-$(git rev-parse --short HEAD 2>/dev/null || date +%s)}"
STATE_DIR="${DEPLOY_STATE_DIR:-$ROOT_DIR/.deploy}"
CURRENT_FILE="$STATE_DIR/current"
PREVIOUS_FILE="$STATE_DIR/previous"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:3000/health}"
HEALTH_TIMEOUT_SECONDS="${HEALTH_TIMEOUT_SECONDS:-120}"
HEALTH_INTERVAL_SECONDS="${HEALTH_INTERVAL_SECONDS:-5}"
COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-paylink-deploy}"
VITE_API_URL="${VITE_API_URL:-http://localhost:3000}"
VITE_USE_MOCKS="${VITE_USE_MOCKS:-false}"

# shellcheck disable=SC2206
SERVICES=(${DEPLOY_SERVICES:-db rabbitmq mock-billers migrate api notifications-worker web})

BASE_COMPOSE=(-f docker-compose.yaml -f deploy/compose.images.yaml)
DEPLOY_COMPOSE=("${BASE_COMPOSE[@]}")
if [[ -n "${DEPLOY_EXTRA_COMPOSE_FILE:-}" ]]; then
  DEPLOY_COMPOSE+=(-f "$DEPLOY_EXTRA_COMPOSE_FILE")
fi

log() {
  printf '[deploy] %s\n' "$*"
}

has_service() {
  local wanted="$1"
  local service
  for service in "${SERVICES[@]}"; do
    if [[ "$service" == "$wanted" ]]; then
      return 0
    fi
  done
  return 1
}

ensure_env_file() {
  if [[ ! -f apps/api/.env ]]; then
    log "apps/api/.env is missing; creating it from .env.example"
    cp .env.example apps/api/.env
  fi
}

build_images() {
  local tag="$1"
  if has_service api || has_service migrate; then
    log "Building paylink-api:$tag"
    docker build -f apps/api/Dockerfile -t "paylink-api:$tag" .
  fi
  if has_service notifications-worker; then
    log "Building paylink-notifications-worker:$tag"
    docker build -f apps/notifications-worker/Dockerfile \
      -t "paylink-notifications-worker:$tag" .
  fi
  if has_service mock-billers; then
    log "Building paylink-mock-billers:$tag"
    docker build -f apps/mock-billers/Dockerfile \
      -t "paylink-mock-billers:$tag" .
  fi
  if has_service web; then
    log "Building paylink-web:$tag"
    docker build -f apps/web/Dockerfile \
      --build-arg "VITE_API_URL=$VITE_API_URL" \
      --build-arg "VITE_USE_MOCKS=$VITE_USE_MOCKS" \
      -t "paylink-web:$tag" apps/web
  fi
}

compose_up() {
  local tag="$1"
  shift
  local compose_files=("$@")
  RELEASE_TAG="$tag" docker compose -p "$COMPOSE_PROJECT_NAME" \
    "${compose_files[@]}" up -d --no-build "${SERVICES[@]}"
}

health_check() {
  local deadline=$((SECONDS + HEALTH_TIMEOUT_SECONDS))
  local body=""
  local last="no response"

  while (( SECONDS < deadline )); do
    if body="$(curl -fsS --max-time 5 "$HEALTH_URL" 2>/dev/null)"; then
      if node -e '
        const body = JSON.parse(process.argv[1]);
        const ok = body.status === "healthy" &&
          body.checks && body.checks.database === "up" &&
          body.checks.rabbitmq === "up";
        process.exit(ok ? 0 : 1);
      ' "$body" 2>/dev/null; then
        log "Health check passed: $body"
        return 0
      fi
      last="unexpected health body: $body"
    else
      last="health request failed"
    fi
    sleep "$HEALTH_INTERVAL_SECONDS"
  done

  log "Health check failed after ${HEALTH_TIMEOUT_SECONDS}s: $last"
  return 1
}

rollback() {
  local failed_tag="$1"
  local previous_tag=""
  if [[ -f "$PREVIOUS_FILE" ]]; then
    previous_tag="$(cat "$PREVIOUS_FILE")"
  fi

  if [[ -z "$previous_tag" ]]; then
    log "ROLLBACK FAILED: no previous known-good release is recorded"
    return 1
  fi

  log "Rolling back from $failed_tag to $previous_tag"
  if ! compose_up "$previous_tag" "${BASE_COMPOSE[@]}"; then
    log "ROLLBACK FAILED: could not start previous release $previous_tag"
    return 1
  fi

  if health_check; then
    printf '%s\n' "$previous_tag" > "$CURRENT_FILE"
    log "Rollback succeeded: restored $previous_tag"
    return 0
  fi

  log "ROLLBACK FAILED: previous release $previous_tag did not pass the health check"
  return 1
}

mkdir -p "$STATE_DIR"
ensure_env_file

if [[ "${1:-deploy}" == "rollback" ]]; then
  current_tag="$(cat "$CURRENT_FILE" 2>/dev/null || true)"
  if rollback "${current_tag:-unknown}"; then
    exit 0
  fi
  exit 1
fi

previous_tag=""
if [[ -f "$CURRENT_FILE" ]]; then
  previous_tag="$(cat "$CURRENT_FILE")"
fi

log "Deploying release $RELEASE_TAG (previous: ${previous_tag:-none})"
log "Services: ${SERVICES[*]}"
build_images "$RELEASE_TAG"

if [[ -n "$previous_tag" ]]; then
  printf '%s\n' "$previous_tag" > "$PREVIOUS_FILE"
fi

if ! compose_up "$RELEASE_TAG" "${DEPLOY_COMPOSE[@]}"; then
  log "Deployment start failed for $RELEASE_TAG"
  docker compose -p "$COMPOSE_PROJECT_NAME" "${DEPLOY_COMPOSE[@]}" ps >&2 || true
  if rollback "$RELEASE_TAG"; then
    log "Deployment failed and was rolled back to $previous_tag"
  else
    log "Deployment failed and rollback also failed"
  fi
  exit 1
fi

if health_check; then
  printf '%s\n' "$RELEASE_TAG" > "$CURRENT_FILE"
  log "Deployment succeeded: $RELEASE_TAG"
  exit 0
fi

log "Deployment health check failed for $RELEASE_TAG"
docker compose -p "$COMPOSE_PROJECT_NAME" "${DEPLOY_COMPOSE[@]}" ps >&2 || true
docker compose -p "$COMPOSE_PROJECT_NAME" "${DEPLOY_COMPOSE[@]}" \
  logs --tail=100 api notifications-worker >&2 || true

if rollback "$RELEASE_TAG"; then
  log "Deployment failed and was rolled back to $previous_tag"
else
  log "Deployment failed and rollback also failed"
fi
exit 1
