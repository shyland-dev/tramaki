# Imagem do collab (Alpine). O server tem a própria (server.Dockerfile, Debian slim; ADR 0027).
# Multi-arch: docker buildx build --platform linux/amd64,linux/arm64 ...
ARG NODE_IMAGE=node:26-alpine

FROM ${NODE_IMAGE} AS build
ARG APP
RUN test -n "$APP" || (echo "Defina --build-arg APP=server|collab" && exit 1)
RUN npm install -g pnpm@12.29.0
WORKDIR /repo
# Baixa as dependências só a partir do lockfile, para aproveitar o cache de camadas.
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store pnpm fetch
COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --offline --frozen-lockfile --filter "@tramaki/${APP}..."
RUN pnpm --filter "@tramaki/${APP}..." build
# Gera uma pasta só com o app e as dependências de produção.
RUN pnpm --filter "@tramaki/${APP}" deploy --prod --legacy /out

FROM ${NODE_IMAGE}
# Versão e commit do build (o CI preenche; issue #112). O server mostra e compara com a última release.
ARG TRAMAKI_VERSION=dev
ARG TRAMAKI_COMMIT=local
ENV NODE_ENV=production TRAMAKI_VERSION=${TRAMAKI_VERSION} TRAMAKI_COMMIT=${TRAMAKI_COMMIT}
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
CMD ["node", "dist/main.js"]
