FROM node:24-bookworm-slim AS manifests
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/ingestion/package.json apps/ingestion/
COPY apps/web/package.json apps/web/
COPY packages/contracts/package.json packages/contracts/
COPY tools/simulator/package.json tools/simulator/

FROM manifests AS build
RUN npm ci
COPY tsconfig.base.json tsconfig.node.json ./
COPY packages/contracts packages/contracts
COPY apps/api apps/api
COPY apps/ingestion apps/ingestion
RUN npm run build:contracts && npm run build -w @smartfarm/api && npm run build -w @smartfarm/ingestion

FROM manifests AS runtime
RUN npm ci --omit=dev --ignore-scripts
COPY --from=build /app/packages/contracts/dist packages/contracts/dist
ENV NODE_ENV=production
USER node

FROM runtime AS api
COPY --from=build /app/apps/api/dist apps/api/dist
ENV HOST=0.0.0.0 PORT=3000
EXPOSE 3000
CMD ["node", "apps/api/dist/server.js"]

FROM runtime AS worker
COPY --from=build /app/apps/ingestion/dist apps/ingestion/dist
CMD ["node", "apps/ingestion/dist/index.js"]
