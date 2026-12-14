# The conditions service (API and builder, chosen by ROLE). Built from the repository root:
#   docker build -f services/conditions/Dockerfile .
FROM node:24-slim
WORKDIR /repo
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/core packages/core
COPY packages/adapters packages/adapters
COPY services/conditions services/conditions
RUN pnpm install --frozen-lockfile --filter @whitelark/conditions...
WORKDIR /repo/services/conditions
ENV NODE_ENV=production
CMD ["pnpm", "exec", "tsx", "src/main.ts"]
