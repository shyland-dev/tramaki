# 0038 — Modelos de página e listas de tarefas

- **Status:** aceito (pedido do Eduardo em 17/12/2026)
- **Data:** 17/12/2026

## Contexto

Toda página nascia em branco, e cada ata ou decisão saía com uma estrutura diferente. As tarefas combinadas viravam itens de lista comuns, sem situação e sem responsável.

## Decisão

- **Modelos do app:** ata de reunião, decisão de arquitetura (ADR) e runbook, em português e inglês. São Markdown em `packages/shared` e passam pelo mesmo conversor dos agentes de IA.
- **Modelos do workspace:** "Salvar como modelo" copia o rascunho atual. A cópia não tem ligação com a página: mudar ou excluir uma não afeta a outra.
- **Quem escreve páginas vê, usa e cria modelos.** Exclui quem criou, ou admin e dono. O modelo é do workspace inteiro, mesmo que a página esteja num space restrito; a tela avisa antes de salvar.
- **Imagens e anexos ficam de fora da cópia**, porque pertencem à página de origem e seguem o acesso dela.
- Página criada com modelo já nasce com a primeira revisão. Nada é publicado.
- **Tarefas** são `- [ ]` e `- [x]` no Markdown, com as extensões MIT do Tiptap. Só marca quem pode editar, dentro do rascunho: marcar é uma edição como outra.
- **O responsável é a menção (`@Nome`) na linha da tarefa.** Não há campo próprio, então o Git, o `.md` e os agentes de IA mostram a mesma coisa.
- **Aviso de tarefa:** quando a página passa a ter mais tarefas com a pessoa do que antes, ela recebe "passou uma tarefa para você", mesmo que já estivesse citada. Vale no lugar do aviso de menção.

## Alternativas

- **Responsável e prazo como campos da tarefa:** pediria um nó próprio e um formato de Markdown que nenhuma outra ferramenta lê.
- **Marcar tarefa na página publicada:** mudaria a Produção sem aprovação.

## Consequências

- Trocar o responsável de uma tarefa avisa quem entrou, e não quem saiu.
- Se uma tarefa sai e outra entra para a mesma pessoa na mesma edição, a conta não muda e não há aviso.
- Uma aba aberta com a versão anterior do app não conhece as tarefas: precisa recarregar depois da atualização.
