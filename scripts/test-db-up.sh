#!/usr/bin/env bash
# Starts a disposable Postgres container for DB-backed tests (bookings/chat
# service tests) and runs all real migrations against it. Never touches the
# real Neon DATABASE_URL — this is a separate, throwaway instance on its own
# port. Safe to run repeatedly; removes any previous container with the same
# name first.
set -euo pipefail

CONTAINER_NAME="pacee-test-pg"
PORT="${TEST_DB_PORT:-5455}"
DB_NAME="pacee_test"
TEST_DATABASE_URL="postgres://postgres:postgres@localhost:${PORT}/${DB_NAME}"

docker rm -f "$CONTAINER_NAME" >/dev/null 2>&1 || true

docker run -d --name "$CONTAINER_NAME" \
  -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB="$DB_NAME" \
  -p "${PORT}:5432" \
  postgres:16 >/dev/null

echo "Waiting for test Postgres to accept connections..."
for _ in $(seq 1 30); do
  if docker exec "$CONTAINER_NAME" pg_isready -U postgres >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

echo "Running migrations against disposable test DB..."
DATABASE_URL="$TEST_DATABASE_URL" node "$(dirname "$0")/run-migrations.js"

echo "Test DB ready at $TEST_DATABASE_URL"
