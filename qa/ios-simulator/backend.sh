#!/usr/bin/env bash
# The ci-local backend on a Mac runner: the same migrations, seed and web build as
# mobile-maestro.yml. GitHub's Apple-silicon runners cannot run Docker (no nested
# virtualization), so the Supabase CLI runs the services as plain processes
# (`--runtime native`, experimental). Changes the checkout: only for a CI runner.
# Usage: backend.sh <out-dir>, from the repository root, after npm ci.
set -euo pipefail
[ "${CI:-}" = "true" ] || { echo "backend.sh changes supabase/ in the checkout; it runs in CI only."; exit 1; }
out="$1"
mkdir -p "$out"
export FAMY_NATIVE_STACK=1 SUPABASE_TELEMETRY_DISABLED=1

node qa/local-ci/prepare-migrations.mjs
# A native stack picks random ports; the app is built for these. A second table of the same
# name would make the file invalid.
if grep -qE '^\[(experimental|api|db)\]' supabase/config.toml; then
  echo "::error::supabase/config.toml now has [experimental], [api] or [db]: update qa/ios-simulator/backend.sh."
  exit 1
fi
printf '\n[experimental]\nstack = true\n\n[api]\nport = 54321\n\n[db]\nport = 54322\n' >> supabase/config.toml

supabase start --runtime native --eager -x studio,mail,analytics,pooler,functions > "$out/supabase-start.log" 2>&1 \
  || { echo "::error::The local Supabase stack did not start."; tail -40 "$out/supabase-start.log"; exit 1; }
node qa/local-ci/write-env.mjs
if [ "$(supabase status --env --output-format json | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).ANON_KEY')" != "$(node qa/ci/local-anon-key.mjs)" ]; then
  echo "::error::The local stack's anon key is not the one in the app (qa/ci/local-anon-key.mjs)."
  exit 1
fi
node qa/local-ci/seed.mjs
node qa/local-ci/emulator-seed.mjs
node qa/local-ci/emulator-auth-aliases.mjs

set -a
# shellcheck disable=SC1091
. ./.env.local-ci
set +a
npm run build > "$out/web-build.log" 2>&1 \
  || { echo "::error::The web build failed."; tail -40 "$out/web-build.log"; exit 1; }
nohup node qa/local-ci/serve-build.mjs --port 8099 > "$out/web-server.log" 2>&1 &
for _ in $(seq 60); do
  if curl -fsS -o /dev/null http://127.0.0.1:8099/ 2>/dev/null; then
    echo "The local backend is ready."
    exit 0
  fi
  sleep 2
done
echo "::error::The local web server did not start."
tail -40 "$out/web-server.log"
exit 1
