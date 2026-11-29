#!/usr/bin/env bash
set -euo pipefail

# Deploy all Supabase Edge Functions with required options.
# customer-reservation MUST be deployed with --no-verify-jwt
# because it is called from the customer web app without Authorization header.
#
# Usage:
#   ./scripts/deploy-edge-functions.sh          # Management API でバンドル（--use-api）
#   USE_API=0 ./scripts/deploy-edge-functions.sh # ローカル Docker でバンドルするとき

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

SUPABASE_CMD=(supabase functions deploy)
if [[ "${USE_API:-1}" == "1" ]]; then
  SUPABASE_CMD+=(--use-api)
fi

echo "[deploy] send-line-message"
"${SUPABASE_CMD[@]}" send-line-message

echo "[deploy] admin-access-gate（IP 制限・フロー文脈・許可 IP 追加）"
"${SUPABASE_CMD[@]}" admin-access-gate

echo "[deploy] admin-auth-bootstrap（セッション bootstrap・信頼デバイス更新）"
"${SUPABASE_CMD[@]}" admin-auth-bootstrap

echo "[deploy] admin-authorize（管理ロール確認）"
"${SUPABASE_CMD[@]}" admin-authorize

echo "[deploy] admin-db-proxy"
"${SUPABASE_CMD[@]}" admin-db-proxy

echo "[deploy] line-webhook"
"${SUPABASE_CMD[@]}" line-webhook

echo "[deploy] customer-reservation (no-verify-jwt required)"
"${SUPABASE_CMD[@]}" customer-reservation --no-verify-jwt

echo "[deploy] admin-line-login (no-verify-jwt: LINE id_token ベース、セッション前呼び出し)"
"${SUPABASE_CMD[@]}" admin-line-login --no-verify-jwt

echo "[deploy] admin-invite-issue（JWT 検証あり・店長のみ招待トークン発行）"
"${SUPABASE_CMD[@]}" admin-invite-issue

echo "[done] Edge Functions deployed successfully."
