#!/usr/bin/env bash
# Register one shop: shop schema, Auth manager, app_settings, staff, admin_shop_users, line_channels.
# When line_channels has exactly one row, also set line_users.channel_id where it is null.
# Reads scripts/register-shop.env (copy of register-shop.env.example).
# Procedure: docs/liff-setup.md
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_EXAMPLE="${SCRIPT_DIR}/register-shop.env.example"
ENV_FILE="${1:-${SCRIPT_DIR}/register-shop.env}"

if [[ "$(basename "$ENV_FILE")" == "register-shop.env.example" ]]; then
  echo "refusing example file: ${ENV_FILE}" >&2
  echo "copy ${ENV_EXAMPLE} to ${SCRIPT_DIR}/register-shop.env and replace the placeholders" >&2
  exit 1
fi

if [[ ! -f "$ENV_FILE" ]]; then
  echo "env file not found: ${ENV_FILE}" >&2
  echo "copy ${ENV_EXAMPLE} to ${ENV_FILE} and replace the placeholders" >&2
  exit 1
fi

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

require_env() {
  local name="$1"
  if [[ -z "${!name:-}" ]]; then
    echo "missing env: ${name}" >&2
    exit 1
  fi
}

trim() {
  local value="$1"
  value="${value#"${value%%[![:space:]]*}"}"
  value="${value%"${value##*[![:space:]]}"}"
  printf '%s' "$value"
}

require_env DATABASE_URL
require_env SUPABASE_URL
require_env SUPABASE_SERVICE_ROLE_KEY
require_env SHOP_ID
require_env MANAGER_EMAIL
require_env MANAGER_PASSWORD
require_env MANAGER_NAME
require_env LINE_CHANNEL_ID
require_env LINE_CHANNEL_SECRET
require_env LINE_CHANNEL_ACCESS_TOKEN

if [[ "$DATABASE_URL" == *'[YOUR-PASSWORD]'* ]]; then
  echo "replace [YOUR-PASSWORD] in ${ENV_FILE}" >&2
  exit 1
fi

SHOP_ID="$(trim "$SHOP_ID")"
SUPABASE_URL="$(trim "$SUPABASE_URL")"
SUPABASE_URL="${SUPABASE_URL%/}"
SUPABASE_SERVICE_ROLE_KEY="$(trim "$SUPABASE_SERVICE_ROLE_KEY")"
MANAGER_EMAIL="$(trim "$MANAGER_EMAIL")"
MANAGER_NAME="$(trim "$MANAGER_NAME")"
LINE_CHANNEL_ID="$(trim "$LINE_CHANNEL_ID")"
LINE_CHANNEL_SECRET="$(trim "$LINE_CHANNEL_SECRET")"
LINE_CHANNEL_ACCESS_TOKEN="$(trim "$LINE_CHANNEL_ACCESS_TOKEN")"

require_env SHOP_ID
require_env SUPABASE_URL
require_env SUPABASE_SERVICE_ROLE_KEY
require_env MANAGER_EMAIL
require_env MANAGER_PASSWORD
require_env MANAGER_NAME
require_env LINE_CHANNEL_ID
require_env LINE_CHANNEL_SECRET
require_env LINE_CHANNEL_ACCESS_TOKEN

if [[ ! "$SHOP_ID" =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ]]; then
  echo "SHOP_ID must be lowercase ascii words separated by single hyphens: ${SHOP_ID}" >&2
  exit 1
fi

SHOP_SCHEMA="shop_${SHOP_ID//-/_}"
if [[ ! "$SHOP_SCHEMA" =~ ^[a-z_][a-z0-9_]*$ || "$SHOP_SCHEMA" == "public" || "$SHOP_SCHEMA" == "auth" ]]; then
  echo "shop schema name is not usable: ${SHOP_SCHEMA}" >&2
  exit 1
fi

if [[ ! "$SUPABASE_URL" =~ ^https:// ]]; then
  echo "SUPABASE_URL must start with https://" >&2
  exit 1
fi

if [[ ! "$MANAGER_EMAIL" =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]]; then
  echo "MANAGER_EMAIL is not an email address: ${MANAGER_EMAIL}" >&2
  exit 1
fi

if [[ "$SUPABASE_SERVICE_ROLE_KEY" == *'"'* || "$SUPABASE_SERVICE_ROLE_KEY" == *$'\n'* ]]; then
  echo "SUPABASE_SERVICE_ROLE_KEY contains a character the auth request cannot send" >&2
  exit 1
fi

for cmd in psql curl python3; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "${cmd} is required" >&2
    exit 1
  fi
done

if [[ "$MANAGER_EMAIL" != *"$SHOP_ID"* ]]; then
  echo "note: MANAGER_EMAIL does not contain SHOP_ID=${SHOP_ID}"
fi

export PGCONNECT_TIMEOUT="${PGCONNECT_TIMEOUT:-15}"

umask 077
auth_body="$(mktemp)"
auth_resp="$(mktemp)"
auth_cfg="$(mktemp)"
psql_err="$(mktemp)"
trap 'rm -f "$auth_body" "$auth_resp" "$auth_cfg" "$psql_err"' EXIT

AUTH_BODY_FILE="$auth_body" python3 - <<'PY'
import json, os
with open(os.environ["AUTH_BODY_FILE"], "w", encoding="utf-8") as fh:
    json.dump(
        {
            "email": os.environ["MANAGER_EMAIL"],
            "password": os.environ["MANAGER_PASSWORD"],
            "email_confirm": True,
        },
        fh,
    )
PY

AUTH_CFG_FILE="$auth_cfg" AUTH_BODY_FILE="$auth_body" AUTH_RESP_FILE="$auth_resp" python3 - <<'PY'
import os
url = os.environ["SUPABASE_URL"] + "/auth/v1/admin/users"
key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
with open(os.environ["AUTH_CFG_FILE"], "w", encoding="utf-8") as fh:
    fh.write(f'url = "{url}"\n')
    fh.write('request = "POST"\n')
    fh.write("silent\n")
    fh.write("show-error\n")
    fh.write(f'header = "Authorization: Bearer {key}"\n')
    fh.write(f'header = "apikey: {key}"\n')
    fh.write('header = "Content-Type: application/json"\n')
    fh.write(f'output = "{os.environ["AUTH_RESP_FILE"]}"\n')
    fh.write(f'data-binary = "@{os.environ["AUTH_BODY_FILE"]}"\n')
    fh.write('write-out = "%{http_code}"\n')
PY

http_code="$(curl --config "$auth_cfg")"
http_code="$(trim "$http_code")"

if ! auth_parsed="$(
  HTTP_CODE="$http_code" AUTH_RESP_FILE="$auth_resp" python3 - <<'PY'
import json, os, sys
code = os.environ["HTTP_CODE"]
raw = open(os.environ["AUTH_RESP_FILE"], encoding="utf-8").read()
try:
    data = json.loads(raw) if raw else {}
except json.JSONDecodeError:
    data = {}
if not isinstance(data, dict):
    data = {}
user = data.get("user") if isinstance(data.get("user"), dict) else {}
user_id = data.get("id") or user.get("id")
if code in ("200", "201") and user_id:
    print(f"created|{user_id}")
    sys.exit(0)
error_code = str(data.get("error_code") or "")
msg = str(data.get("msg") or data.get("message") or data.get("error_description") or raw)
lower = msg.lower()
if error_code in ("email_exists", "user_already_exists") or "already been registered" in lower or "already registered" in lower:
    print("exists|")
    sys.exit(0)
sys.stderr.write(f"auth admin API failed: HTTP {code} {msg}\n")
sys.exit(1)
PY
)"; then
  exit 1
fi

IFS='|' read -r auth_mode user_id <<<"$auth_parsed"

if [[ "$auth_mode" == "exists" ]]; then
  if ! existing_raw="$(
    psql "$DATABASE_URL" --no-psqlrc -v ON_ERROR_STOP=1 -q -tA \
      -v email="$MANAGER_EMAIL" <<'SQL'
SELECT id::text
FROM auth.users
WHERE lower(email) = lower(:'email');
SQL
  )"; then
    exit 1
  fi
  user_id=""
  user_count=0
  while IFS= read -r line; do
    if [[ -z "$line" ]]; then
      continue
    fi
    user_id="$line"
    user_count=$((user_count + 1))
  done <<<"$existing_raw"
  if [[ "$user_count" != "1" ]]; then
    echo "auth user already exists but was not found once in auth.users: ${MANAGER_EMAIL}" >&2
    exit 1
  fi
elif [[ "$auth_mode" != "created" ]]; then
  echo "unexpected auth result" >&2
  exit 1
fi

if [[ ! "$user_id" =~ ^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$ ]]; then
  echo "auth user id is not a uuid" >&2
  exit 1
fi

if ! result="$(
  psql "$DATABASE_URL" --no-psqlrc -v ON_ERROR_STOP=1 -q \
    -v shop_id="$SHOP_ID" \
    -v shop_schema="$SHOP_SCHEMA" \
    -v user_id="$user_id" \
    -v manager_name="$MANAGER_NAME" \
    -v channel_id="$LINE_CHANNEL_ID" \
    -v channel_secret="$LINE_CHANNEL_SECRET" \
    -v channel_access_token="$LINE_CHANNEL_ACCESS_TOKEN" <<'SQL' 2>"$psql_err"
\pset tuples_only on
\pset format unaligned
\pset footer off
BEGIN;

SELECT public.create_shop_schema(:'shop_schema');

CREATE TEMP TABLE _register_shop (
  app_inserted int NOT NULL,
  staff_inserted int NOT NULL,
  upserted int NOT NULL,
  channel_count int NOT NULL,
  backfilled int NOT NULL
) ON COMMIT DROP;

INSERT INTO _register_shop (app_inserted, staff_inserted, upserted, channel_count, backfilled)
VALUES (0, 0, 0, 0, 0);

WITH inserted AS (
  INSERT INTO public.app_settings (shop_id)
  VALUES (:'shop_id')
  ON CONFLICT (shop_id) DO NOTHING
  RETURNING shop_id
)
UPDATE _register_shop
SET app_inserted = (SELECT count(*)::int FROM inserted);

WITH inserted AS (
  INSERT INTO public.staff (name, role, shop_id)
  SELECT :'manager_name', 'manager', :'shop_id'
  WHERE NOT EXISTS (
    SELECT 1
    FROM public.staff AS s
    WHERE s.shop_id = :'shop_id'
      AND s.role = 'manager'
      AND s.deleted_at IS NULL
  )
  RETURNING id
)
UPDATE _register_shop
SET staff_inserted = (SELECT count(*)::int FROM inserted);

INSERT INTO public.admin_shop_users (user_id, shop_id, role, is_active)
VALUES (:'user_id'::uuid, :'shop_id', 'manager', true)
ON CONFLICT (user_id, shop_id) DO UPDATE
SET role = EXCLUDED.role,
    is_active = EXCLUDED.is_active;

SELECT set_config('register.shop_id', :'shop_id', true) AS register_shop_id \gset
SELECT set_config('register.user_id', :'user_id', true) AS register_user_id \gset

DO $do$
BEGIN
  IF (
    SELECT count(*)
    FROM public.staff AS s
    WHERE s.shop_id = current_setting('register.shop_id')
      AND s.role = 'manager'
      AND s.deleted_at IS NULL
      AND s.auth_user_id = current_setting('register.user_id')::uuid
  ) < 1 THEN
    RAISE EXCEPTION 'staff manager for this shop_id is already linked to another auth user';
  END IF;
END
$do$;

WITH upserted AS (
  INSERT INTO public.line_channels (
    shop_id,
    channel_id,
    channel_secret,
    channel_access_token
  )
  VALUES (:'shop_id', :'channel_id', :'channel_secret', :'channel_access_token')
  ON CONFLICT (channel_id) DO UPDATE
  SET shop_id = EXCLUDED.shop_id,
      channel_secret = EXCLUDED.channel_secret,
      channel_access_token = EXCLUDED.channel_access_token,
      updated_at = now()
  RETURNING channel_id
)
UPDATE _register_shop
SET upserted = (SELECT count(*)::int FROM upserted);

UPDATE _register_shop
SET channel_count = (SELECT count(*)::int FROM public.line_channels);

WITH updated AS (
  UPDATE public.line_users
  SET channel_id = :'channel_id'
  WHERE channel_id IS NULL
    AND (SELECT upserted FROM _register_shop) = 1
    AND (SELECT channel_count FROM _register_shop) = 1
  RETURNING line_user_id
)
UPDATE _register_shop
SET backfilled = (SELECT count(*)::int FROM updated);

SELECT format(
  'RESULT|%s|%s|%s|%s|%s',
  app_inserted,
  staff_inserted,
  upserted,
  channel_count,
  backfilled
)
FROM _register_shop;

COMMIT;
SQL
)"; then
  cat "$psql_err" >&2
  exit 1
fi

result_line="$(printf '%s\n' "$result" | grep '^RESULT|' | tail -n 1 || true)"
IFS='|' read -r _tag app_inserted staff_inserted upserted channel_count backfilled <<<"$result_line"

if [[ "${upserted:-0}" != "1" ]]; then
  echo "line_channels was not upserted for shop_id=${SHOP_ID}" >&2
  printf '%s\n' "$result" >&2
  exit 1
fi

if [[ "$auth_mode" == "created" ]]; then
  echo "auth user created: ${user_id} (email=${MANAGER_EMAIL})"
else
  echo "auth user reused: ${user_id} (email=${MANAGER_EMAIL}); password unchanged"
fi

echo "shop schema ensured: ${SHOP_SCHEMA}"

if [[ "$app_inserted" == "1" ]]; then
  echo "app_settings inserted: ${SHOP_ID}"
else
  echo "app_settings already present: ${SHOP_ID}"
fi

if [[ "$staff_inserted" == "1" ]]; then
  echo "staff manager inserted: ${SHOP_ID} (name=${MANAGER_NAME})"
else
  echo "staff manager already present: ${SHOP_ID}; name was not changed"
fi

echo "admin_shop_users upserted: 1 (user_id=${user_id}, shop_id=${SHOP_ID}, role=manager)"
echo "line_channels upserted: 1 (channel_id=${LINE_CHANNEL_ID}, shop_id=${SHOP_ID})"
echo "line_channels rows: ${channel_count}"

if [[ "$channel_count" == "1" ]]; then
  echo "line_users.channel_id filled where null: ${backfilled}"
else
  echo "line_users.channel_id left null: more than one line_channels row, so existing users were not reassigned"
fi
