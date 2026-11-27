#!/usr/bin/env bash
# Deploy Worker per environment.
#   production: wajib commit bersih + tag vX.Y.Z (scripts/release-version.sh)
#   staging:    boleh dari commit mana pun; label "staging <branch>@<sha>[-dirty]"
# Label disuntikkan sebagai APP_VERSION dan tampil di GET /health.
# Pemakaian: npm run deploy:staging | npm run deploy:prod
set -euo pipefail
cd "$(dirname "$0")/.."
. ../scripts/env-common.sh

TARGET="${1:-}"
require_env_arg "$TARGET"

if [ "$TARGET" = "production" ]; then
  RELEASE="$(bash ../scripts/release-version.sh)"
  ENV_FLAG=()
else
  RELEASE="$(staging_label)"
  ENV_FLAG=(--env staging)
fi

echo "Deploy gateway [$TARGET] $RELEASE"
npm test
npx wrangler deploy ${ENV_FLAG[@]+"${ENV_FLAG[@]}"} --var "APP_VERSION:$RELEASE"
echo "Selesai: gateway [$TARGET] $RELEASE live. Cek: curl <worker-url>/health"
