# vibelane MCP server in a container.
#   Default: stdio MCP server for one project mounted at /workspace (MCP Registry and Docker MCP Catalog).
#   Team server (mode 3): command "serve", see deploy/docker-compose.yml.
# Runs as a non-root user; everything that must be written lives in /data (or /workspace), so the root
# file system can be read-only.

# ---- build: compile the server and pack it like the npm package ----
FROM node:22-bookworm-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY packages/server/package.json packages/server/
COPY packages/worker/package.json packages/worker/
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY packages/server packages/server
COPY registry registry
COPY skills skills
RUN npm run build -w packages/server && mkdir -p /pkg && npm pack -w packages/server --pack-destination /pkg

# ---- runtime ----
FROM node:22-bookworm-slim
# With WITH_BROWSER=1 the image gets the system libraries Chromium needs for ui_check (the browser itself
# is downloaded on first use into /data/tools). git is for checkpoints, tini reaps child processes.
ARG WITH_BROWSER=0
RUN apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends git tini ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --uid 10001 --create-home --home-dir /home/app app
COPY --from=build /pkg /pkg
RUN npm install -g --omit=dev --ignore-scripts --no-audit --no-fund /pkg/vibelane-*.tgz && rm -rf /pkg /root/.npm \
 && if [ "$WITH_BROWSER" = "1" ]; then npx -y playwright@1.66.1 install-deps chromium && rm -rf /root/.npm /var/lib/apt/lists/*; fi

LABEL io.modelcontextprotocol.server.name="io.github.ilyasazelkhanov-hash/vibelane" \
      org.opencontainers.image.title="vibelane" \
      org.opencontainers.image.description="MCP server for vibe coding: checks, security scans, fresh docs, checkpoints and safe deploys." \
      org.opencontainers.image.source="https://github.com/ilyasazelkhanov-hash/vibelane" \
      org.opencontainers.image.authors="Ilyas Azelkhanov, Telegram https://t.me/elazart, Instagram @elazart" \
      org.opencontainers.image.licenses="MIT"

ENV NODE_ENV=production \
    HOME=/data/home \
    VIBELANE_DATA_DIR=/data/team \
    VIBELANE_STATE_DIR=/data/state \
    VIBELANE_TOOLS_DIR=/data/tools \
    VIBELANE_PROJECT_ROOT=/workspace \
    HOST=0.0.0.0 \
    PORT=8787
RUN mkdir -p /data/home /workspace && chown -R app:app /data /workspace
USER app
WORKDIR /workspace
VOLUME ["/data"]
EXPOSE 8787
ENTRYPOINT ["tini", "--", "vibelane"]
