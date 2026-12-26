# The accounts Worker, run locally in Wrangler's runtime (workerd), as it runs on Cloudflare; its database is a SQLite
# file in /repo/services/accounts/.wrangler/state (infra/docker-compose.yml, `accounts`). Built from the repository root:
#   docker build -f services/accounts/Dockerfile .
FROM node:24-slim
WORKDIR /repo
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/* && corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/core packages/core
COPY packages/log packages/log
COPY services/accounts services/accounts
RUN pnpm install --frozen-lockfile --filter @whitelark/accounts...
WORKDIR /repo/services/accounts
# The ACCOUNTS_* variables from the environment reach the script as its settings, as Cloudflare's secrets do there.
# CI: Wrangler asks no questions.
ENV CI=1 CLOUDFLARE_INCLUDE_PROCESS_ENV=true WRANGLER_SEND_METRICS=false WRANGLER_HIDE_BANNER=true
CMD ["sh", "-c", "pnpm run migrate:local && exec pnpm exec wrangler dev --ip 0.0.0.0 --port 8788 --show-interactive-dev-session=false"]
