# syntax=docker/dockerfile:1
# The whole atlas in one image: data, API and web app. See docs/hosting.md.

# Everything is built on the machine at hand. The results run on every processor.
FROM --platform=$BUILDPLATFORM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS tools
WORKDIR /app
COPY package.json package-lock.json ./
COPY --parents packages/*/package.json apps/*/package.json ./
RUN npm ci --no-audit --no-fund

FROM tools AS data
COPY packages packages
COPY data data
RUN npm run data:build

FROM tools AS web
COPY packages packages
COPY apps/web apps/web
RUN npm run build -w @atlas/web

FROM tools AS runtime
RUN npm ci --omit=dev --workspace @atlas/api --no-audit --no-fund && mkdir /cache

# No RUN from here on, so that no other processor has to be emulated.
FROM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33
LABEL org.opencontainers.image.title="Yesterglobe" \
      org.opencontainers.image.description="An open, data-driven atlas of world history" \
      org.opencontainers.image.source="https://github.com/yesterglobe/yesterglobe" \
      org.opencontainers.image.licenses="MIT AND CC-BY-4.0"
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4180 ATLAS_CACHE=/cache
COPY --from=runtime /app ./
COPY packages packages
COPY apps/api apps/api
COPY --from=web /app/apps/web/dist apps/web/dist
COPY --from=data /app/build/atlas build/atlas
COPY --from=runtime --chown=node:node /cache /cache
USER node
VOLUME /cache
EXPOSE 4180
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --start-interval=1s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/v1/manifest').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "apps/api/src/main.ts"]
