# One image: API + web app/PWA served on the same origin (needed by MSAL redirects and Web Push).

FROM node:22-alpine AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM node:22-alpine AS api
WORKDIR /app
COPY backend/package.json backend/package-lock.json ./
# --ignore-scripts: better-sqlite3 (tests only) is not compiled; DB drivers are pure JS
RUN npm ci --ignore-scripts
COPY backend/tsconfig.json ./
COPY backend/src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production WEB_DIST_DIR=/app/web
COPY --from=api /app/node_modules ./node_modules
COPY --from=api /app/dist ./dist
COPY backend/package.json ./
COPY --from=web /web/dist ./web
EXPOSE 8080
USER node
CMD ["node", "dist/server.js"]
