# Imagem do server. Debian slim (glibc) em vez de Alpine: o onnxruntime nativo da busca semântica
# não roda em musl (ADR 0027). O collab continua no node.Dockerfile (Alpine).
# Multi-arch: docker buildx build --platform linux/amd64,linux/arm64 -f docker/server.Dockerfile .
ARG NODE_IMAGE=node:26-slim

FROM ${NODE_IMAGE} AS build
ARG TARGETARCH
RUN npm install -g pnpm@12.29.0
WORKDIR /repo
# Baixa as dependências só a partir do lockfile, para aproveitar o cache de camadas.
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store pnpm fetch
COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --offline --frozen-lockfile --filter "@tramaki/server..."
RUN pnpm --filter "@tramaki/server..." build
# Gera uma pasta só com o app e as dependências de produção.
RUN pnpm --filter "@tramaki/server" deploy --prod --legacy /out
# O onnxruntime-node traz binários de Windows, macOS e Linux x64/arm64 (~300 MB): fica só o Linux da
# arquitetura da imagem, sem os providers de GPU.
RUN set -eu; \
  arch=$([ "$TARGETARCH" = arm64 ] && echo arm64 || echo x64); \
  for bin in $(find /out/node_modules -type d -path '*onnxruntime-node/bin/napi-v6'); do \
    find "$bin" -mindepth 1 -maxdepth 1 ! -name linux -exec rm -rf {} +; \
    find "$bin/linux" -mindepth 1 -maxdepth 1 ! -name "$arch" -exec rm -rf {} +; \
    rm -f "$bin/linux/$arch"/libonnxruntime_providers_*; \
    test -f "$bin/linux/$arch/onnxruntime_binding.node"; \
  done

# Modelo da busca semântica (paraphrase-multilingual-MiniLM-L12-v2, 118 MB), com revisão e sha256 fixos no script.
# Estágio próprio: a camada só muda quando o script muda, não a cada commit.
FROM ${NODE_IMAGE} AS model
COPY apps/server/scripts/download-model.mjs /download-model.mjs
RUN node /download-model.mjs /models/paraphrase-multilingual-minilm

FROM ${NODE_IMAGE}
# Versão e commit do build (o CI preenche; issue #112). O server mostra e compara com a última release.
ARG TRAMAKI_VERSION=dev
ARG TRAMAKI_COMMIT=local
# ORT_DISABLE_TELEMETRY: o onnxruntime para Linux manda telemetria à Microsoft sem essa variável.
ENV NODE_ENV=production TRAMAKI_VERSION=${TRAMAKI_VERSION} TRAMAKI_COMMIT=${TRAMAKI_COMMIT} \
    ORT_DISABLE_TELEMETRY=1
WORKDIR /app
COPY --from=model --chown=node:node /models ./models
COPY --from=build --chown=node:node /out ./
USER node
CMD ["node", "dist/main.js"]
