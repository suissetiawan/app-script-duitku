#!/usr/bin/env bash
# Deploy production Worker: cek tag git → tes → wrangler deploy.
# Label rilis disuntikkan sebagai APP_VERSION dan tampil di GET /health.
# Pemakaian: npm run deploy
set -euo pipefail
cd "$(dirname "$0")/.."

RELEASE="$(bash ../scripts/release-version.sh)"
echo "Deploy gateway $RELEASE"

npm test
npx wrangler deploy --var "APP_VERSION:$RELEASE"
echo "Selesai: gateway $RELEASE live. Cek: curl <worker-url>/health"
