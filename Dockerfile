# Multi-stage Cloud Run Dockerfile for Voize (web + API server)

FROM node:24-slim AS web-builder
WORKDIR /build/web
COPY web/package.json web/package-lock.json* ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM node:24-slim AS server-builder
WORKDIR /build/server
COPY server/package.json server/package-lock.json* ./
RUN npm ci
COPY server/ ./
RUN npm run build

FROM node:24-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080

COPY server/package.json server/package-lock.json* ./server/
RUN cd server && npm ci --omit=dev && npm cache clean --force

COPY --from=server-builder /build/server/dist ./server/dist
COPY --from=web-builder /build/web/dist ./web/dist

USER node
EXPOSE 8080
CMD ["node", "server/dist/index.js"]
