#!/usr/bin/env bash
# Tears down the disposable Postgres container started by test-db-up.sh.
set -euo pipefail

docker rm -f pacee-test-pg >/dev/null 2>&1 || true
echo "Test DB container removed."
