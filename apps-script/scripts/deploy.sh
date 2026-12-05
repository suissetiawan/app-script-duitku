#!/usr/bin/env bash
# Deploy Apps Script per environment ke deployment Web App yang SAMA (URL tidak berubah).
#   production: .clasp.json         + APPS_SCRIPT_DEPLOYMENT_ID          (wajib tag vX.Y.Z)
#   staging:    .clasp.staging.json + APPS_SCRIPT_STAGING_DEPLOYMENT_ID  (tanpa tag)
# Pemakaian: npm run deploy:staging | npm run deploy:prod
set -euo pipefail
cd "$(dirname "$0")/.."
. ../scripts/env-common.sh
. ./scripts/clasp-env.sh

TARGET="${1:-}"
require_env_arg "$TARGET"
load_root_env
resolve_clasp_target "$TARGET"

if [ "$TARGET" = "production" ]; then
  RELEASE="$(bash ../scripts/release-version.sh)"
else
  RELEASE="$(staging_label)"
fi

echo "Deploy Apps Script [$TARGET] $RELEASE"
npm test

clasp -P "$CLASP_PROJECT" push -f
clasp -P "$CLASP_PROJECT" deploy -i "$DEPLOYMENT_ID" -d "$RELEASE"
echo "Selesai: Apps Script [$TARGET] $RELEASE live. Riwayat: npm run versions:${TARGET/production/prod}"
