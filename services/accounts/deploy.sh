#!/usr/bin/env bash
# Brings the database's tables up to date and deploys the accounts Worker. services/edge/deploy.sh runs it first, when
# ACCOUNTS_DB_ID is set (README.md, "On Cloudflare"). Options are passed to `wrangler deploy`; --dry-run changes nothing.
set -euo pipefail
cd "$(dirname "$0")"
export WRANGLER_HIDE_BANNER=true
: "${ACCOUNTS_DB_ID:?the database id, from wrangler d1 create}" "${WHITELARK_DOMAIN:?accounts need a domain}"
if [[ ! "$ACCOUNTS_DB_ID" =~ ^[0-9a-f-]{36}$ ]]; then
  echo "ACCOUNTS_DB_ID is not a database id. Not deploying." >&2
  exit 1
fi
# Not `log`: it would print everyone's sign-in codes in Cloudflare's log.
if [[ "${ACCOUNTS_MAIL:-}" != cloudflare || -z "${ACCOUNTS_MAIL_FROM:-}" ]]; then
  echo "Set ACCOUNTS_MAIL=cloudflare and ACCOUNTS_MAIL_FROM (services/accounts/README.md). Not deploying." >&2
  exit 1
fi
# Sharing routes, off unless asked for: whoever turns it on looks after what people share.
if [[ "${SHARING:-}" == on && -z "${MODERATORS:-}" ]]; then
  echo "SHARING=on needs MODERATORS: the e-mail addresses of who looks after shared routes. Not deploying." >&2
  exit 1
fi
# The config with the real id: beside the original (its paths are relative), git-ignored, and gone afterwards.
config=wrangler.deploy.jsonc
trap 'rm -f "$config"' EXIT
sed "s/\"database_id\": \"local\"/\"database_id\": \"$ACCOUNTS_DB_ID\"/" wrangler.jsonc >"$config"

if [[ " $* " != *" --dry-run "* ]]; then
  if ! pnpm exec wrangler secret list -c "$config" --format json | grep -q '"ACCOUNTS_SECRET"'; then
    echo "The accounts Worker has no ACCOUNTS_SECRET: set it first (services/accounts/README.md). Not deploying." >&2
    exit 1
  fi
  pnpm exec wrangler d1 migrations apply ACCOUNTS_DB --remote -c "$config"
fi
pnpm exec wrangler deploy -c "$config" --var "ACCOUNTS_MAIL:$ACCOUNTS_MAIL" \
  --var "ACCOUNTS_MAIL_FROM:$ACCOUNTS_MAIL_FROM" \
  --var "ACCOUNTS_ORIGINS:https://$WHITELARK_DOMAIN,capacitor://localhost" \
  --var "SHARING:${SHARING:-off}" --var "MODERATORS:${MODERATORS:-}" --var "SHARING_BLOCKED:${SHARING_BLOCKED:-}" "$@"
