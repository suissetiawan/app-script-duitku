#!/usr/bin/env bash
# Mengarahkan deployment Web App ke nomor versi Apps Script yang lebih lama.
# Hanya kode yang kembali; Script Properties dan isi Sheets tidak berubah.
# Pemakaian: npm run rollback:prod [-- <nomor-versi>]   (tanpa nomor: tampilkan daftar versi)
#            npm run rollback:staging [-- <nomor-versi>]
set -euo pipefail
cd "$(dirname "$0")/.."
. ../scripts/env-common.sh
. ./scripts/clasp-env.sh

TARGET="${1:-}"
require_env_arg "$TARGET"
shift
load_root_env
resolve_clasp_target "$TARGET"
SHORT="${TARGET/production/prod}"

if [ $# -lt 1 ]; then
  echo "Versi Apps Script [$TARGET] (nomor - deskripsi):"
  clasp -P "$CLASP_PROJECT" versions
  echo
  echo "Deployment yang sedang live:"
  clasp -P "$CLASP_PROJECT" deployments | grep "$DEPLOYMENT_ID" || true
  echo
  echo "Rollback dengan: npm run rollback:$SHORT -- <nomor-versi>"
  exit 0
fi

VERSION="$1"
case "$VERSION" in
  ''|*[!0-9]*) echo "Nomor versi harus angka, contoh: npm run rollback:$SHORT -- 14" >&2; exit 1 ;;
esac

clasp -P "$CLASP_PROJECT" deploy -i "$DEPLOYMENT_ID" -V "$VERSION" -d "rollback ke versi $VERSION"
echo "[$TARGET] sekarang menjalankan Apps Script versi $VERSION."
