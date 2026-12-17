# 0031 — Permissões por papel em cada workspace

- **Status:** aceito (pedido do Eduardo em 16/12/2026)
- **Data:** 17/12/2026

## Contexto

A matriz de papéis era igual em todo workspace. Alguns times precisam de um leitor que só veja o que foi publicado, de um editor que não exclua páginas ou de uma segunda pessoa em toda aprovação.

## Decisão

- **Só dá para tirar, nunca dar a mais.** Admin e dono desligam permissões de viewer, editor e reviewer na aba Membros. Nenhum papel passa da matriz padrão, então as regras do produto não dependem desta configuração: agente nunca aprova, a Produção só muda por promoção aprovada, e aprovar, editar e gerenciar não são ajustáveis.

| Papel    | O que pode ser desligado                                                         |
| -------- | -------------------------------------------------------------------------------- |
| viewer   | ver rascunhos (`staging:read`)                                                   |
| editor   | criar spaces (`space:create`), excluir páginas (`page:delete`), pedir publicação |
| reviewer | o mesmo do editor, e aprovar o próprio pedido (`promotion:approve-own`)          |

- **Admin e dono são fixos**, para ninguém se trancar do lado de fora e para um workspace de uma pessoa só continuar publicando.
- **Dados:** `role_restriction` (workspace, papel, permissão). Sem linha vale o padrão; linha fora da lista `RESTRICTABLE` é ignorada.
- **Checagem:** o `WorkspaceAccess` lê papel e restrições na mesma consulta, em toda rota, no MCP e no collab. O `can(role, …)` estático só aceita as permissões fixas: usar uma ajustável nele não compila.
- **Leitor sem rascunhos:** o web mostra só Publicado, Busca (no publicado), Integrações e Membros, e leva os links de rascunho para a versão oficial. Ele sai das menções, porque o aviso aponta para o rascunho.
- **Segunda pessoa:** o pedido feito por um agente de IA conta como da pessoa dona dele. Recusar e cancelar o próprio pedido continuam livres.
- Cada mudança vale na hora, aparece ao vivo e fica na atividade (`workspace.permission_changed`).

## Consequências

- Quem já está numa edição ao vivo e perde a leitura de rascunhos sai em até 1 minuto (ADR 0030).
- O título das páginas publicadas é o atual do Staging: renomear um rascunho já publicado muda o nome que o leitor vê.
- Papéis novos ou permissões por pessoa ficam de fora; para limitar por assunto há os spaces restritos (ADR 0025).
