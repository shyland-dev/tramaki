# Imagem da landing (apps/landing): HTML pré-renderizado (SSG) servido pelo nginx, sem API.
# SITE_URL vai para as URLs canônicas, o sitemap.xml e o robots.txt (padrão https://tramaki.com).
# Multi-arch: docker buildx build --platform linux/amd64,linux/arm64 --build-arg SITE_URL=... ...
ARG NODE_IMAGE=node:26-alpine
ARG NGINX_IMAGE=nginx:1.30-alpine

FROM ${NODE_IMAGE} AS build
ARG SITE_URL=https://tramaki.com
RUN npm install -g pnpm@12.29.0
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store pnpm fetch
COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --offline --frozen-lockfile --filter "@tramaki/landing..."
RUN SITE_URL=${SITE_URL} pnpm --filter "@tramaki/landing..." build

FROM ${NGINX_IMAGE}
COPY docker/nginx/landing.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/apps/landing/dist/landing/browser /usr/share/nginx/html
