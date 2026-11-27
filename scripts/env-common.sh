#!/usr/bin/env bash
# Helper bersama untuk skrip deploy/rollback. Di-source, bukan dijalankan langsung.

# Memvalidasi argumen environment: "staging" atau "production".
require_env_arg() {
  case "${1:-}" in
    staging|production) ;;
    *)
      echo "Pilih environment: staging atau production." >&2
      echo "Contoh: npm run deploy:staging  /  npm run deploy:prod" >&2
      exit 1
      ;;
  esac
}

# Label untuk deploy staging: tidak butuh tag; tandai kalau ada perubahan belum di-commit.
staging_label() {
  local root sha dirty=""
  root="$(git rev-parse --show-toplevel)"
  sha="$(git -C "$root" rev-parse --short HEAD)"
  if [ -n "$(git -C "$root" status --porcelain)" ]; then dirty="-dirty"; fi
  echo "staging $(git -C "$root" rev-parse --abbrev-ref HEAD)@${sha}${dirty}"
}

# Memuat .env di root project kalau ada.
load_root_env() {
  local root
  root="$(git rev-parse --show-toplevel)"
  if [ -f "$root/.env" ]; then
    set -a; . "$root/.env"; set +a
  fi
}
