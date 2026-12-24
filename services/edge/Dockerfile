# The Worker, run locally in Wrangler's runtime (workerd), as it runs on Cloudflare: /api/* from the bucket named by
# the S3_* variables (infra/docker-compose.yml, `worker`). Built from the repository root:
#   docker build -f services/edge/Dockerfile .
FROM node:24-slim
WORKDIR /repo
# CA certificates: the runtime reaches buckets over HTTPS (production's R2).
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/* && corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/core packages/core
COPY packages/adapters packages/adapters
COPY packages/log packages/log
COPY services/edge services/edge
RUN pnpm install --frozen-lockfile --filter @whitelark/edge...
# The web app's files are the dev server's here; Wrangler only needs the folder its config names.
RUN mkdir -p apps/app/dist
WORKDIR /repo/services/edge
# The S3_* variables from the environment reach the script as its settings, as Cloudflare's secrets do there.
ENV CLOUDFLARE_INCLUDE_PROCESS_ENV=true WRANGLER_SEND_METRICS=false WRANGLER_HIDE_BANNER=true
CMD ["pnpm", "exec", "wrangler", "dev", "--ip", "0.0.0.0", "--port", "8787", "--show-interactive-dev-session=false"]
