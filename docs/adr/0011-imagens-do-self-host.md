# 0011 — Self-host por imagens versionadas no GHCR

- **Status:** aceito
- **Data:** 13/12/2026

## Contexto

O self-host exigia clonar o repo e compilar as imagens (`docker compose up -d --build`): vários minutos de build, Node e pnpm dentro do Docker e nenhuma forma clara de atualizar ou voltar de versão. Faltava também documentar o que fica do lado de quem hospeda: domínio, HTTPS, callbacks do login social e backup (issue #80).

## Alternativas

- **A.** Imagens multi-arch (amd64 + arm64) no GHCR a cada tag `vX.Y.Z`, com o `compose.yaml` baixando a versão de `TRAMAKI_VERSION`. Build local continua possível por um override.
- **B.** Manter só o build local e documentar melhor. Simples, mas lento e sem versão fixa.
- **C.** Publicar também no Docker Hub. Mais um registro e mais um segredo, sem ganho real: o GHCR é público e não exige login para pull.

## Decisão

Opção **A**.

- Workflow `release.yml`: a tag `vX.Y.Z` publica `ghcr.io/shyland-dev/tramaki-{server,collab,web}` com as tags `X.Y.Z`, `X.Y` e `latest`. Pré-release (`vX.Y.Z-rc.1`) publica só a tag exata.
- `compose.yaml` usa `image:` (sem build). `compose.build.yaml` compila do código; `compose.caddy.yaml` adiciona o Caddy com HTTPS automático para quem não tem proxy.
- Só o web publica porta. Server e collab ficam na rede interna do compose, atrás do nginx do web; por isso o `TRUSTED_PROXIES` do compose confia nas faixas privadas por padrão.
- Guia em `docs/self-host.md` (pt-BR) e `docs/self-host.en.md`.

## Consequências

- Os pacotes do GHCR precisam ser públicos para o pull funcionar sem login. São os mesmos pacotes das imagens por SHA do staging.
- Até a primeira tag não há imagem de release: nesse período, o self-host usa o `compose.build.yaml`.
- Atualizar vira `docker compose pull && docker compose up -d`; o server aplica as migrations ao subir. Voltar de versão depende de backup, porque migrations não são desfeitas.
