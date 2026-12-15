# 0027 — Busca semântica com modelo local e pgvector

- **Status:** aceito
- **Data:** 15/12/2026

## Contexto

A busca full-text (ADR 0014) só acha as palavras digitadas. Pessoas e agentes (MCP) perguntam em linguagem natural ("como peço férias?") e a página pode usar outras palavras ("Pedido de folga"). A Fase 4 pedia busca semântica com pgvector. O self-host precisa funcionar sem serviço externo, e o texto das wikis não deve sair do servidor. Por isso o Eduardo decidiu, em 15/12, usar um modelo local (ONNX).

Ao implementar apareceu um bloqueio: o runtime nativo (`onnxruntime-node`) só traz binários para glibc e não carrega na imagem Alpine do server. Testamos no `node:26-alpine` (falta `ld-linux-x86-64.so.2`) e no `node:26-slim` (carrega).

## Decisão

Decisões do Eduardo em 15/12:

- **Modelo `paraphrase-multilingual-MiniLM-L12-v2`** (Apache-2.0, 384 dimensões), na versão ONNX quantizada int8 (118 MB) de `Xenova/paraphrase-multilingual-MiniLM-L12-v2`. A revisão e o sha256 ficam fixos em `apps/server/scripts/download-model.mjs`.
  - A escolha inicial foi o `multilingual-e5-small`, mas ele foi o pior num teste em português: 14 perguntas sobre 8 páginas de exemplo, com o nosso pipeline conferido contra o `@huggingface/transformers`.
  - Ele dava ~0,85 de similaridade para tudo, até para páginas sem relação.
  - O Eduardo trocou pelo MiniLM, que tem o mesmo custo.

  | Modelo (int8)                         | Acerto em 1º | MRR  | RAM do processo |
  | ------------------------------------- | ------------ | ---- | --------------- |
  | multilingual-e5-small                 | 9/14         | 0,82 | ~420 MB         |
  | paraphrase-multilingual-MiniLM-L12-v2 | 12/14        | 0,90 | ~420 MB         |
  | multilingual-e5-base                  | 11/14        | 0,88 | ~610 MB         |
  | paraphrase-multilingual-mpnet-base-v2 | 12/14        | 0,90 | ~610 MB         |
  - O MiniLM foi treinado com textos de até 128 tokens: os trechos têm ~400 caracteres, e a pergunta e os trechos usam o mesmo caminho, sem prefixos.
  - Ele erra jargão em inglês ("how do we ship the backend?" não acha "Deploy do servidor"), mas acerta "how is the server deployed?".

- **Runtime:** `onnxruntime-node` (MIT) e `@huggingface/tokenizers` (Apache-2.0, sem dependências). Ficamos fora do `@huggingface/transformers`, que puxaria o `sharp` e o `onnxruntime-web`. O mean pooling e a normalização são ~30 linhas em `embedder.ts`.
- **Imagem do server em Debian slim** (`docker/server.Dockerfile`, `node:26-slim`). O collab continua no Alpine (`node.Dockerfile`).
  - O modelo é baixado no build, num estágio próprio, e o self-host funciona sem internet.
  - Do onnxruntime fica só o binário Linux da arquitetura da imagem; o pacote inteiro tem ~300 MB, com Windows, macOS e CUDA.
- **pgvector obrigatório.** A migration 0014 roda `CREATE EXTENSION IF NOT EXISTS vector` e cria `page_chunk`.
  - A imagem `ghcr.io/shyland-dev/tramaki-postgres` (#217) traz a extensão no compose, no dev e no CI.
  - Onde o usuário do Tramaki não é superusuário (Postgres do Pi), um superusuário cria a extensão antes; o `IF NOT EXISTS` então não faz nada.
- **`SEMANTIC_SEARCH`** (padrão `true`) e **`SEMANTIC_MODEL_DIR`**. Sem o modelo na pasta, o server avisa no log e segue sem a busca semântica, sem falhar. A config pública (`/api/auth-config`) diz `semanticSearch`, e o web só mostra o alternador quando ela está ligada.

Como funciona:

- **Índice:** `page_chunk` guarda os trechos de cada página por camada (staging e production), com `content_hash`, o texto e o `vector(384)`.
  - Os trechos juntam parágrafos até ~400 caracteres; o título entra no texto de cada embedding.
  - O hash cobre o modelo, o título e o conteúdo. Hash igual ao atual: nada a recalcular. Trocar de modelo (mesma dimensão) reindexa tudo sozinho na próxima subida.
  - O índice é derivado do conteúdo e pode ser apagado e refeito a qualquer hora.
- **Quando indexa:** o `recordAudit` avisa a mudança de página em `page.created`, `page.updated`, `page.deleted`, `revision.created`, `session.finalized` e `promotion.approved`.
  - O aviso chega depois de 300 ms, para ler depois do commit.
  - Uma fila em memória indexa uma página por vez.
  - Na subida, o server varre todas as páginas (`sweep`, em segundo plano), para pegar o que mudou com ele parado.
- **Busca:** `GET /api/workspaces/:id/search?mode=semantic` e `search_pages` com `mode: "semantic"`.
  - A distância de cosseno (`<=>`) é calculada contra os trechos da camada.
  - Cada página vale pelo trecho mais parecido, que vira o resumo do resultado.
  - Volta até 10 páginas, sem limite de corte (são "as mais parecidas").
  - Spaces restritos e páginas excluídas são filtrados na consulta (ADR 0025).
- **Memória:** o tokenizer em JS custa ~255 MB (vocabulário de 250 mil tokens) e a sessão ONNX ~150 MB. Com 2 threads, sem a arena de memória do onnxruntime e lotes de 4 trechos, o server fica com ~420 MB estáveis e pico de ~520 MB na indexação inicial.
- **Telemetria do onnxruntime desligada:** o build para Linux envia eventos a `mobile.events.data.microsoft.com` se `ORT_DISABLE_TELEMETRY` não estiver definida. O `embedder.ts` define a variável antes de carregar a lib, e a imagem também.

## Consequências

- Nenhum texto sai do servidor, e o self-host continua sem dependência externa.
- A imagem do server fica ~250 MB maior: base slim, modelo e onnxruntime. O server usa ~400 MB de RAM a mais.
  - O `mem_limit` do server no staging passa de 384m para 640m.
  - Quem não quer pode usar `SEMANTIC_SEARCH=false`.
- Quem usa um Postgres próprio sem pgvector não consegue atualizar até instalar a extensão; o guia do self-host explica.
- Trocar por um modelo de outra dimensão exige migration (a coluna é `vector(384)`). Com a mesma dimensão, basta trocar o script e o `EMBEDDING_MODEL`, e a varredura da subida refaz o índice.
- A consulta não usa o índice HNSW (o `distinct on` por página compara todos os trechos do workspace). Para wikis pequenas e médias basta. Se ficar lento, o próximo passo é buscar os N trechos mais próximos pelo índice e agrupar depois, sem mudar a API.
- Os testes de integração usam o modelo de verdade. O CI baixa e guarda em cache (`actions/cache`, com o script como chave).
