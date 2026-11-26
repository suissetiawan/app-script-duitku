#!/usr/bin/env bash
# Mengarahkan deployment Web App production ke nomor versi Apps Script yang lebih lama.
# Hanya kode yang kembali; Script Properties dan isi Sheets tidak berubah.
# Pemakaian: npm run rollback -- <nomor-versi>     (tanpa nomor: tampilkan daftar versi)
set -euo pipefail
cd "$(dirname "$0")/.."

ENV_FILE="../.env"
if [ -f "$ENV_FILE" ]; then
  set -a; . "$ENV_FILE"; set +a
fi
if [ -z "${APPS_SCRIPT_DEPLOYMENT_ID:-}" ]; then
  echo "APPS_SCRIPT_DEPLOYMENT_ID belum diisi di .env (root project)." >&2
  exit 1
fi

cd src
if [ $# -lt 1 ]; then
  echo "Versi yang tersedia (nomor - deskripsi):"
  clasp versions
  echo
  echo "Deployment production saat ini:"
  clasp deployments | grep "$APPS_SCRIPT_DEPLOYMENT_ID" || true
  echo
  echo "Rollback dengan: npm run rollback -- <nomor-versi>"
  exit 0
fi

VERSION="$1"
case "$VERSION" in
  ''|*[!0-9]*) echo "Nomor versi harus angka, contoh: npm run rollback -- 14" >&2; exit 1 ;;
esac

clasp deploy -i "$APPS_SCRIPT_DEPLOYMENT_ID" -V "$VERSION" -d "rollback ke versi $VERSION"
echo "Production sekarang menjalankan Apps Script versi $VERSION."
