# The conditions builder. Built from the repository root:
#   docker build -f services/conditions/Dockerfile .
FROM node:24-slim
WORKDIR /repo
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/core packages/core
COPY packages/adapters packages/adapters
COPY packages/log packages/log
COPY services/conditions services/conditions
RUN pnpm install --frozen-lockfile --filter @whitelark/conditions...
WORKDIR /repo/services/conditions
ENV NODE_ENV=production
# The release, set by .github/workflows/release.yml; the manifest's `builder` reports it. Last, so a new version reuses the layers above.
ARG WHITELARK_VERSION=
ENV WHITELARK_VERSION=$WHITELARK_VERSION
LABEL org.opencontainers.image.version=$WHITELARK_VERSION
CMD ["pnpm", "exec", "tsx", "src/main.ts"]
