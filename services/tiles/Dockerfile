# The tile cache's origin (docs/PLAN-tile-cache.md). Built from the repository root:
#   docker build -f services/tiles/Dockerfile .
FROM node:24-slim
WORKDIR /repo
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/core packages/core
COPY services/tiles services/tiles
RUN pnpm install --frozen-lockfile --filter @whitelark/tiles...
WORKDIR /repo/services/tiles
ENV NODE_ENV=production
CMD ["pnpm", "exec", "tsx", "src/main.ts"]
