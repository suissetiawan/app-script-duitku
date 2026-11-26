#!/usr/bin/env bash
# Mencetak label rilis "vX.Y.Z (sha)" untuk deploy production.
# Gagal kalau ada perubahan belum di-commit atau commit ini belum diberi tag versi,
# supaya yang live selalu bisa dilacak ke satu commit di git.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

if [ -n "$(git status --porcelain)" ]; then
  echo "Ada perubahan yang belum di-commit. Commit dulu sebelum deploy production:" >&2
  git status --short >&2
  exit 1
fi

TAG="$(git tag --points-at HEAD --list 'v[0-9]*.[0-9]*.[0-9]*' | sort -V | tail -1)"
if [ -z "$TAG" ]; then
  LAST="$(git describe --tags --abbrev=0 --match 'v[0-9]*' 2>/dev/null || echo 'belum ada')"
  echo "Commit ini belum diberi tag versi (tag terakhir: $LAST)." >&2
  echo "Contoh: git tag -a v1.0.1 -m \"v1.0.1: perbaikan ...\"" >&2
  exit 1
fi

echo "$TAG ($(git rev-parse --short HEAD))"
