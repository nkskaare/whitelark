#!/usr/bin/env bash
# Deploys the build stack to the box (docs/PLAN-hosting-box.md, step 4), from the Mac: the box pulls main and
# rebuilds what changed. Push first: the box builds what is on GitHub, not what is on this machine.
#
#   WHITELARK_BOX=ubuntu@<address> infra/box/deploy.sh          # or set WHITELARK_BOX in infra/.env
#   infra/box/deploy.sh --env                                   # also send infra/.env (the keys) first
#   infra/box/deploy.sh logs                                    # follow the builder's log
#   infra/box/deploy.sh ps                                      # what runs
set -euo pipefail
cd "$(dirname "$0")/../.."

BOX=${WHITELARK_BOX:-$(grep -s '^WHITELARK_BOX=' infra/.env | cut -d= -f2- || true)}
[ -n "$BOX" ] || { echo "Set WHITELARK_BOX (user@address), here or in infra/.env" >&2; exit 1; }
COMPOSE='docker compose -f infra/docker-compose.yml -f infra/docker-compose.r2.yml -f infra/docker-compose.box.yml --profile sync'

case "${1:-}" in
  logs) exec ssh -t "$BOX" "cd /opt/whitelark && $COMPOSE logs -f --tail 50 conditions-builder" ;;
  ps) exec ssh "$BOX" "cd /opt/whitelark && $COMPOSE ps" ;;
  --env)
    # The keys go over SSH straight into the box's file, readable by its user only; never into git.
    ssh "$BOX" 'umask 077 && cat > /opt/whitelark/infra/.env' < infra/.env
    echo "infra/.env sent" ;;
  '') ;;
  *) echo "Unknown: $1 (use --env, logs or ps)" >&2; exit 1 ;;
esac

if [ -n "$(git status --porcelain --untracked-files=no)" ] || [ "$(git rev-parse HEAD)" != "$(git rev-parse '@{u}' 2>/dev/null)" ]; then
  echo "Note: this checkout differs from what is pushed; the box gets $(git rev-parse --short '@{u}' 2>/dev/null || echo 'origin/main')." >&2
fi
ssh "$BOX" "cd /opt/whitelark && git pull --ff-only -q && git log --oneline -1 && $COMPOSE up -d --build --remove-orphans && $COMPOSE ps --format '{{.Service}}\t{{.Status}}'"
