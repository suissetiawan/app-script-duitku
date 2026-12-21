#!/usr/bin/env bash
# Deploy dashboard PWA ke Cloudflare Pages + Pages Functions (/api/rpc).
#   production: project `numi-dashboard` (branch main, wajib tag vX.Y.Z)
#   staging:    project `numi-dashboard-staging` (branch staging)
# Pemakaian: npm run deploy:pages:staging | npm run deploy:pages:prod
set -euo pipefail
cd "$(dirname "$0")/.."
. ../scripts/env-common.sh

TARGET="${1:-}"
require_env_arg "$TARGET"

if [ "$TARGET" = "production" ]; then
  RELEASE="$(bash ../scripts/release-version.sh)"
  PROJECT="numi-dashboard"
  BRANCH="main"
else
  RELEASE="$(staging_label)"
  PROJECT="numi-dashboard-staging"
  BRANCH="staging"
fi

echo "Deploy Dashboard Pages [$TARGET] $RELEASE → $PROJECT"
npm test
NUMI_APP_ENV="$TARGET" NUMI_APP_VERSION="$RELEASE" npm run build:pages

WRANGLER="../gateway/node_modules/.bin/wrangler"
if [ ! -x "$WRANGLER" ]; then
  WRANGLER="npx wrangler"
fi

"$WRANGLER" pages deploy dist-pages --project-name="$PROJECT" --branch="$BRANCH" --commit-message="$RELEASE"
