# Postgres oficial (Alpine) com a extensão pgvector compilada (issue #217), para a busca semântica.
# Mesma base do `postgres:<major>-alpine`: dá para trocar a imagem de um Postgres que já existe sem
# mudar a libc nem a ordenação de texto (nada de reindexar). O volume de dados continua o mesmo.
#   docker build -f docker/postgres.Dockerfile --build-arg PG_MAJOR=16 .
# A extensão é ativada uma vez por banco, por um superusuário: CREATE EXTENSION IF NOT EXISTS vector;
ARG PG_MAJOR=19
FROM postgres:${PG_MAJOR}-alpine

ARG PGVECTOR_VERSION=1.0.0
ARG PGVECTOR_SHA256=4c51677b5620bce4544f06b34e354805ce05662be58927ae6119ce54c4d15952

# OPTFLAGS vazio: sem -march=native, para a imagem rodar em qualquer CPU (inclusive o Pi).
# with_llvm=no: não gera o bitcode do JIT, que exigiria o clang da mesma versão do build oficial.
# FLT16_MAX: no arm64 o gcc tem _Float16, mas o float.h do musl não define a constante.
RUN set -eux; \
  apk add --no-cache --virtual .build-deps build-base; \
  wget -O /tmp/pgvector.tar.gz \
    "https://github.com/pgvector/pgvector/archive/refs/tags/v${PGVECTOR_VERSION}.tar.gz"; \
  echo "${PGVECTOR_SHA256}  /tmp/pgvector.tar.gz" | sha256sum -c -; \
  mkdir /tmp/pgvector; \
  tar -xzf /tmp/pgvector.tar.gz -C /tmp/pgvector --strip-components=1; \
  make -C /tmp/pgvector OPTFLAGS="" with_llvm=no PG_CPPFLAGS="-DFLT16_MAX=__FLT16_MAX__"; \
  make -C /tmp/pgvector OPTFLAGS="" with_llvm=no PG_CPPFLAGS="-DFLT16_MAX=__FLT16_MAX__" install; \
  rm -rf /tmp/pgvector /tmp/pgvector.tar.gz; \
  apk del .build-deps
