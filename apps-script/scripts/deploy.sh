#!/usr/bin/env bash
# Deploy production Apps Script: cek tag git → tes → push → update deployment Web App yang SAMA.
# URL Web App tidak berubah; deskripsi versi berisi "vX.Y.Z (sha)".
# Pemakaian: npm run deploy
set -euo pipefail
cd "$(dirname "$0")/.."

ENV_FILE="../.env"
if [ -f "$ENV_FILE" ]; then
  set -a; . "$ENV_FILE"; set +a
fi
if [ -z "${APPS_SCRIPT_DEPLOYMENT_ID:-}" ]; then
  echo "APPS_SCRIPT_DEPLOYMENT_ID belum diisi di .env (root project)." >&2
  echo "Lihat ID-nya dengan: npm run deployments" >&2
  exit 1
fi

RELEASE="$(bash ../scripts/release-version.sh)"
echo "Deploy Apps Script $RELEASE"

npm test
cd src
clasp push -f
clasp deploy -i "$APPS_SCRIPT_DEPLOYMENT_ID" -d "$RELEASE"
echo "Selesai: Apps Script $RELEASE live. Riwayat versi: npm run versions"
