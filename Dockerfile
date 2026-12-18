FROM node:24-bookworm-slim AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-fund --no-audit

FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-fund --no-audit
COPY vite.config.js ./
COPY admin/ admin/
COPY reader/ reader/
COPY shared/ shared/
COPY server/ server/
COPY tests/ tests/
ARG VERIFY_UPDATE=0
RUN if [ "$VERIFY_UPDATE" = 1 ]; then npm audit --audit-level=high; fi
RUN --network=none npm run build && npm test

FROM node:24-bookworm-slim
WORKDIR /app
ARG DOCS_REVISION
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080 CONTENT_DIR=/content DATA_DIR=/data DOCS_REVISION=$DOCS_REVISION
COPY --from=build /app/package.json ./
COPY --from=dependencies /app/node_modules/ node_modules/
COPY --from=build /app/server/ server/
COPY --from=build /app/dist/ dist/
USER node
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=5s --start-period=8s --retries=3 CMD ["node","-e","fetch('http://127.0.0.1:8080/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
ENTRYPOINT ["node","server/main.js"]
