#!/usr/bin/env bash
# Resets the loopback stack data between iOS booking runs so later rounds do not share bookings.
# Usage: from the repository root, after backend.sh, with .env.local-ci loaded.
set -euo pipefail
[ "${CI:-}" = "true" ] || { echo "reseed-emulator.sh is for CI only."; exit 1; }
export FAMY_NATIVE_STACK=1 SUPABASE_TELEMETRY_DISABLED=1
set -a
# shellcheck disable=SC1091
. ./.env.local-ci
set +a
supabase db reset --yes
node qa/local-ci/seed.mjs
node qa/local-ci/emulator-seed.mjs
node qa/local-ci/emulator-auth-aliases.mjs
echo "Emulator data reseeded."