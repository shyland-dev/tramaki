# 0019 — Integrações: links vivos com app por workspace

- **Status:** aceito (aprovado pelo Eduardo em 14/12/2026)
- **Data:** 14/12/2026

## Contexto

O pedido de 14/12 inclui integrações com GitHub, Jira e Bitbucket, depois da UI e com plano aprovado antes de codar. O Eduardo escolheu (14/12/2026):

- começar pelo GitHub, com **links vivos** de issues e PRs; Jira e Bitbucket vêm depois, no mesmo molde;
- conexão por **app/OAuth por workspace**, sem token pessoal de ninguém.

Hoje uma URL do GitHub numa página é só um link. Quem lê não sabe se a issue está aberta ou se o PR já entrou sem abrir o GitHub.

## Decisão

### O que a pessoa vê

- Ao colar, sozinha numa linha, a URL de uma issue ou de um PR (`github.com/<dono>/<repo>/issues/<n>` ou `/pull/<n>`), o editor cria um **cartão**: ícone do provedor, `dono/repo#n`, título, estado (aberta, fechada, rascunho, mergeado) e autor. Clicar abre o GitHub.
- O cartão é um nó Tiptap próprio (`integrationLink`, atributos `provider` e `url`), escrito por nós (licença MIT, regra do CLAUDE.md). No Markdown, no `index.md`, na busca e no MCP ele vira a URL pura: agentes e exportações não dependem da integração.
- No Publicado o cartão aparece igual, só de leitura.
- Sem integração conectada, ou sem acesso ao repositório, o cartão mostra só `dono/repo#n` com o link: nada quebra.

### Conexão (GitHub App por workspace)

- Na aba Agentes, que passa a se chamar **Integrações** e mantém os agentes, quem tem `workspace:manage` (admin e owner) clica em "Conectar GitHub". Isso leva à instalação do GitHub App, onde a pessoa escolhe os repositórios. Na volta, o server guarda o `installation_id` do workspace.
- O server gera tokens de instalação (1 h, em memória) com o JWT do app, assinado com `node:crypto`, e consulta `api.github.com`. Sem dependência nova.
- Permissões do app: só leitura de issues, pull requests e metadata. O ADR 0032 acrescenta a escrita em conteúdo e pull requests, só para publicar no Git.
- Desconectar apaga a ligação no Tramaki. Desinstalar o app no GitHub continua com a pessoa, e a tela avisa isso.

### Server

- Tabela nova `workspace_integration`: `workspace_id`, `provider` (`github`, depois `jira` e `bitbucket`), `external_id` (installation ou cloud id), `connected_by`, `created_at`. É uma migration Drizzle e sai na auditoria como `integration.connected` / `integration.disconnected`.
- `GET /api/workspaces/:id/integrations/preview?url=…` (`staging:read` ou `production:read`) devolve o cartão. Só aceita URLs que casam com os padrões dos provedores conectados e só chama a API oficial deles. Nunca faz fetch de uma URL qualquer (sem SSRF).
- Cache em memória de 5 min por URL e workspace, para uma página cheia de cartões não estourar o limite da API.
- Config por env, documentada no `.env.example` e no `docs/self-host.md`: `GITHUB_APP_ID`, `GITHUB_APP_SLUG`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_APP_CLIENT_ID` e `GITHUB_APP_CLIENT_SECRET`. O par client id e segredo serve para conferir, na volta da instalação, que quem instalou tem acesso a ela (autorização do usuário durante a instalação; o token do usuário é descartado). Sem isso, um admin poderia ligar o workspace à instalação de outra conta só sabendo o número dela. Sem essas variáveis a integração some da tela, e o self-host continua funcionando sem serviço externo.

### Jira e Bitbucket (depois, no mesmo molde)

- Atlassian OAuth 2.0 (3LO) por workspace. O token de refresh fica criptografado no banco, com uma chave em env, e a conta usada é só a da conexão.
  - Na implementação (#179), a chave (AES-256-GCM) é derivada por HKDF do `BETTER_AUTH_SECRET`, sem variável nova: trocar esse segredo exige reconectar. O refresh token da Atlassian gira a cada uso; o novo substitui o guardado, um refresh por vez por workspace.
- Mesmo nó `integrationLink`, com `provider` `jira` (issue: chave, título, status, responsável) e `bitbucket` (PR: título, estado, autor).
- Cada provedor vira um módulo pequeno no server (`parse(url)` e `preview(conexão, url)`), sem framework de plugins.

## Consequências

- Quem pode ler a página vê título e estado de issues de repositórios privados que o admin autorizou. A tela de conexão diz isso com clareza.
- O self-host que quiser a integração registra o próprio GitHub App; o passo a passo vai para o `docs/self-host.md`.
- O cartão depende da rede só para os detalhes; offline (PWA), ele mostra o link puro.
- Fora do escopo desta fase: criar issues pelo Tramaki, sincronizar docs com repositórios e webhooks de atualização (o cache de 5 min basta para começar).

## Plano de execução (uma issue e um PR cada)

1. Conexão do GitHub App: tabela, rotas de instalação e callback, aba Integrações, auditoria e documentação de self-host.
2. Cartão de link vivo: nó Tiptap, regra de colar, rota de preview com cache, Markdown como URL pura e testes.
3. Jira (OAuth 3LO, cartão de issue).
4. Bitbucket (OAuth, cartão de PR).
