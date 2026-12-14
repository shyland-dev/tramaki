# Imagem do front-end: build do Angular servido pelo nginx.
# Multi-arch: docker buildx build --platform linux/amd64,linux/arm64 ...
ARG NODE_IMAGE=node:26-alpine
ARG NGINX_IMAGE=nginx:1.30-alpine

FROM ${NODE_IMAGE} AS build
RUN npm install -g pnpm@12.29.0
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store pnpm fetch
COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --offline --frozen-lockfile --filter "@tramaki/web..."
# Versão e commit do build no rodapé do app (o CI preenche; issue #112).
ARG TRAMAKI_VERSION=dev
ARG TRAMAKI_COMMIT=local
RUN printf "export const BUILD_INFO = { version: '%s', commit: '%s' };\n" "$TRAMAKI_VERSION" "$TRAMAKI_COMMIT" \
      > apps/web/src/app/build-info.ts
RUN pnpm --filter "@tramaki/web..." build

FROM ${NGINX_IMAGE}
COPY docker/nginx/web.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/apps/web/dist/web/browser /usr/share/nginx/html
