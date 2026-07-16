# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim AS runtime

ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    PUPPETEER_SKIP_DOWNLOAD=true \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium

RUN corepack enable \
    && corepack prepare pnpm@10.17.1 --activate \
    && apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates chromium fonts-liberation qpdf tini \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

FROM runtime AS build

USER root
RUN apt-get update \
    && apt-get install -y --no-install-recommends g++ make python3 \
    && rm -rf /var/lib/apt/lists/*

COPY . .
RUN pnpm install --frozen-lockfile \
    && pnpm build

FROM runtime AS final

ENV NODE_ENV=production \
    PRODUCTION_URL=http://localhost:5102 \
    DB_PATH=/app/apps/api/data/audit.db \
    REMEDIATION_ENABLED=false

COPY --from=build --chown=node:node /app /app
RUN mkdir -p /app/apps/api/data \
    && chown -R node:node /app/apps/api/data

USER node
EXPOSE 5102 5103

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:5103/api/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["bash", "scripts/start-container.sh"]

