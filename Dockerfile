# The deployed server and web app (SPEC §12.7). fly.io's remote builder builds it on `fly deploy`.

# Builds the web app.
FROM node:26-slim AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages ./packages
RUN npm ci
RUN npm run build

# The server, core, the built web app and the production dependencies.
FROM node:26-slim
ENV NODE_ENV=production
WORKDIR /app
# Every workspace's package.json, which `npm ci` checks against the lockfile.
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY packages/extension/package.json packages/extension/
COPY packages/server/package.json packages/server/
COPY packages/web/package.json packages/web/
RUN npm ci --omit=dev && npm cache clean --force
COPY packages/core/src packages/core/src
COPY packages/server/src packages/server/src
COPY --from=build /app/packages/web/dist packages/web/dist
EXPOSE 8080
# Run from the repository root: the cache's and the web app's paths are relative to it. It runs as root,
# which fly.io's volume at data/ belongs to.
CMD ["node", "packages/server/src/main.ts"]
