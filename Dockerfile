# syntax=docker/dockerfile:1

FROM node:24-alpine AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile

FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN pnpm run build
# Compile migrations to JS so production (migrations: *.js) can load them.
RUN mkdir -p /app/migrations-js \
  && npx tsc migrations/*.ts \
    --outDir /app/migrations-js \
    --module commonjs \
    --moduleResolution node \
    --target ES2023 \
    --esModuleInterop \
    --skipLibCheck

FROM base AS runner
ENV NODE_ENV=production
WORKDIR /app

# Non-root user
RUN addgroup -S app && adduser -S app -G app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --prod

COPY --from=build /app/dist ./dist
COPY --from=build /app/migrations-js ./migrations

USER app

EXPOSE 3000

CMD ["node", "dist/main.js"]
