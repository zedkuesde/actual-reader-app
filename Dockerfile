FROM node:26.13.1-bookworm-slim AS build
WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends g++ make python3 \
    && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json tsconfig.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci

COPY server/src/ server/src/
COPY shared/src/ shared/src/
COPY fixtures/ fixtures/
COPY web/index.html web/vite.config.mjs web/
COPY web/src/ web/src/
RUN npm run build \
    && find dist -type f -name '*.test.js' -delete \
    && npm prune --omit=dev

FROM node:26.13.1-bookworm-slim AS runtime
ENV NODE_ENV=production
ENV DATA_DIR=/data
WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends wget \
    && rm -rf /var/lib/apt/lists/* \
    && install -d -o node -g node -m 700 /data

COPY --from=build /app/package.json /app/package-lock.json ./
COPY --from=build /app/node_modules/ node_modules/
COPY --from=build /app/dist/ dist/
COPY --from=build /app/web/dist/ web/dist/
COPY server/migrations/ server/migrations/
RUN chmod a+r package.json package-lock.json server/migrations/*.sql

USER node
EXPOSE 3000
CMD ["node", "dist/server/src/app.js", "--serve-web"]
