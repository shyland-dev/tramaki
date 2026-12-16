# 0025 — Spaces restritos

- **Status:** aceito (decisão do Eduardo em 15/12/2026)
- **Data:** 15/12/2026

## Contexto

O ROADMAP (Fase 4) pede permissões por space. Até aqui, o papel no workspace (owner, admin, reviewer, editor, viewer) valia para todos os spaces: quem é membro vê tudo. Times que guardam assuntos sensíveis no mesmo workspace (RH, financeiro, jurídico) precisam esconder um space de parte das pessoas.

## Decisão

- **Modelo:** cada space é **aberto** (todo o workspace vê, como antes) ou **restrito** (só as pessoas da lista veem). Não há papel por space: quem está na lista usa o papel que já tem no workspace. Admins e o dono veem todos os spaces, restritos ou não, e são os únicos que mudam o acesso.
- **Dados:** coluna `space.restricted` e tabela `space_member` (space, pessoa, workspace). Migration só aditiva; os spaces existentes continuam abertos.
- **Entrada por convite (desde o ADR 0028):** marcar alguém na lista envia um convite; a pessoa só entra em `space_member` quando aceita. Quem sai do workspace sai também da lista.
- **Fora da lista = não existe:** rotas de space e de página respondem 404, como para quem não é membro do workspace. Busca, mapa (`index` e `index.md`), atividade, Publicado, promoções, backlinks e a lista de páginas filtram o que está escondido. O acesso ao collab (`collab/sessions/:id/access`) também nega, então ninguém entra numa sessão ao vivo de página escondida.
- **Agentes de IA:** as tools MCP seguem as permissões da pessoa dona do token. O mapa e a busca filtram; ler, editar, criar página e pedir publicação num space escondido dão "não encontrado"; `[[Título]]` de página escondida não vira link.
- **Um ponto só:** `WorkspaceAccess` ganhou `requireSpace`, `requirePage` e `scope` (spaces e páginas escondidos). Toda rota nova de space ou página passa por eles.
- **Auditoria:** mudar o acesso registra `space.updated` com `changes: ['access']`, exibido como "restringiu o acesso ao space X" ou "abriu o space X para todo o workspace".

## Consequências

- **Simples de explicar:** uma chave e uma lista de pessoas, sem matriz de papéis por space.
- **Sem herança de papel:** não dá para alguém ser viewer no workspace e editor num space só. Se surgir a necessidade, a lista pode ganhar um papel por pessoa sem quebrar o que existe.
- **Links entre spaces:** uma página aberta pode citar uma página de space restrito; quem está fora vê o link, mas abrir dá "não encontrada".
- **Custo:** cada rota de página faz uma consulta a mais quando há spaces restritos no workspace. Sem space restrito, o custo extra é uma consulta curta.
- **Cloud x self-host:** a função vale para os dois. Se ela vai ser recurso pago na cloud será decidido junto com o billing (ADR 0023).
