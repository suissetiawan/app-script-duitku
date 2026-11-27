#!/usr/bin/env bash
# Menentukan file project clasp dan ID deployment untuk tiap environment.
# Menolak kalau konfigurasi staging ternyata menunjuk ke project/deployment production.
# Di-source oleh deploy.sh dan rollback.sh (cwd = apps-script/).

script_id_of() {
  python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("scriptId",""))' "$1"
}

resolve_clasp_target() {
  local target="$1"
  if [ "$target" = "production" ]; then
    CLASP_PROJECT=".clasp.json"
    DEPLOYMENT_ID="${APPS_SCRIPT_DEPLOYMENT_ID:-}"
    local var="APPS_SCRIPT_DEPLOYMENT_ID"
  else
    CLASP_PROJECT=".clasp.staging.json"
    DEPLOYMENT_ID="${APPS_SCRIPT_STAGING_DEPLOYMENT_ID:-}"
    local var="APPS_SCRIPT_STAGING_DEPLOYMENT_ID"
  fi

  if [ ! -f "$CLASP_PROJECT" ]; then
    echo "File apps-script/$CLASP_PROJECT tidak ada. Lihat docs/HOW_TO.md bagian staging." >&2
    exit 1
  fi
  if [ -z "$DEPLOYMENT_ID" ]; then
    echo "$var belum diisi di .env (root project)." >&2
    echo "Lihat ID-nya dengan: npm run deployments:${target/production/prod}" >&2
    exit 1
  fi

  if [ "$target" = "staging" ]; then
    if [ "$(script_id_of .clasp.staging.json)" = "$(script_id_of .clasp.json)" ]; then
      echo "BAHAYA: .clasp.staging.json menunjuk ke project production. Deploy dibatalkan." >&2
      exit 1
    fi
    if [ "$DEPLOYMENT_ID" = "${APPS_SCRIPT_DEPLOYMENT_ID:-}" ]; then
      echo "BAHAYA: APPS_SCRIPT_STAGING_DEPLOYMENT_ID sama dengan deployment production. Deploy dibatalkan." >&2
      exit 1
    fi
  fi
}
