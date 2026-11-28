#!/usr/bin/env bash
# Isi semua secret Worker untuk satu environment, satu per satu.
# Wrangler meminta nilainya secara interaktif, jadi nilai secret tidak masuk
# ke riwayat shell atau ke file. Tekan Enter tanpa isi untuk melewati satu secret.
#   npm run secrets:staging   → Worker numi-staging
#   npm run secrets:prod      → Worker numi
set -euo pipefail
cd "$(dirname "$0")/.."
. ../scripts/env-common.sh

TARGET="${1:-}"
require_env_arg "$TARGET"
ENV_FLAG=()
[ "$TARGET" = "staging" ] && ENV_FLAG=(--env staging)

REQUIRED=(APPS_SCRIPT_WEBAPP_URL GATEWAY_SHARED_SECRET SLACK_SIGNING_SECRET SLACK_BOT_TOKEN OWNER_SLACK_USER_ID)
OPTIONAL=(TELEGRAM_BOT_TOKEN TELEGRAM_WEBHOOK_SECRET OWNER_TELEGRAM_USER_ID)

echo "Mengisi secret Worker [$TARGET]."
echo "Sumber nilai: lihat docs/HOW_TO.md bagian 4.2. GATEWAY_SHARED_SECRET harus sama dengan Script Property di Apps Script $TARGET."
echo

for NAME in "${REQUIRED[@]}" "${OPTIONAL[@]}"; do
  read -r -p "Isi $NAME sekarang? [Y/n] " ANSWER
  case "${ANSWER:-y}" in
    [nN]*) echo "  dilewati"; continue ;;
  esac
  npx wrangler secret put "$NAME" ${ENV_FLAG[@]+"${ENV_FLAG[@]}"}
done

echo
echo "Secret yang terpasang sekarang:"
npx wrangler secret list ${ENV_FLAG[@]+"${ENV_FLAG[@]}"}
