#!/usr/bin/env bash
# Builds the web app and deploys it to Cloudflare with the Worker that serves the bucket (README.md).
# Sign in first, once: pnpm deploy:login. Options are passed to `wrangler deploy` (e.g. --dry-run).
# WHITELARK_DOMAIN (in infra/.env or the environment, e.g. whitelark.app) adds the custom domain; unset, the app is
# only at https://whitelark.<account>.workers.dev.
set -euo pipefail
cd "$(dirname "$0")/../.."

# Only this one (non-secret) line is read from infra/.env, which also holds the services' keys.
if [[ -z "${WHITELARK_DOMAIN:-}" && -f infra/.env ]]; then
  WHITELARK_DOMAIN="$(sed -n 's/^WHITELARK_DOMAIN=//p' infra/.env | tail -1)"
fi

# The site's own address, for search engines and link previews (apps/app/vite.config.ts).
if [[ -n "${WHITELARK_DOMAIN:-}" ]]; then export VITE_SITE_URL="https://$WHITELARK_DOMAIN"; fi
# Accounts (services/accounts/README.md): their settings, and who answers for them, shown in the app's settings.
for k in ACCOUNTS_DB_ID ACCOUNTS_MAIL ACCOUNTS_MAIL_FROM OPERATOR SHARING MODERATORS PHOTOS REVIEW; do
  if [[ -z "${!k:-}" && -f infra/.env ]]; then export "$k=$(sed -n "s/^$k=//p" infra/.env | tail -1)"; fi
done
if [[ -n "${ACCOUNTS_DB_ID:-}" && -z "${OPERATOR:-}" ]]; then
  echo "Accounts need OPERATOR in infra/.env: who runs this copy and how to reach them. Not deploying." >&2
  exit 1
fi
export VITE_OPERATOR="${OPERATOR:-}"
pnpm --filter @whitelark/app build

args=()
if [[ -n "${WHITELARK_DOMAIN:-}" ]]; then args+=(--domain "$WHITELARK_DOMAIN"); fi
cd services/edge
# Wrangler 4.174 advertises Cloudflare's newer `cf` CLI on every run; Wrangler stays the tool for Workers (plan, decision K).
export WRANGLER_HIDE_BANNER=true
# The script reads its bucket with these secrets (README.md, step 5): without them every /api answer fails.
if secrets="$(pnpm exec wrangler secret list --format json 2>/dev/null)"; then
  for k in S3_ENDPOINT S3_BUCKET S3_ACCESS_KEY_ID S3_SECRET_ACCESS_KEY; do
    if ! grep -q "\"$k\"" <<<"$secrets"; then
      echo "The Worker has no secret $k: set it first (services/edge/README.md, step 5). Not deploying." >&2
      exit 1
    fi
  done
fi
# Accounts, when their database is set (services/accounts/README.md): that Worker first, as this one is bound to it.
if [[ -n "${ACCOUNTS_DB_ID:-}" ]]; then
  WHITELARK_DOMAIN="${WHITELARK_DOMAIN:-}" ../accounts/deploy.sh "$@"
  args+=(-c wrangler.accounts.jsonc)
fi
exec pnpm exec wrangler deploy ${args[@]+"${args[@]}"} "$@"
