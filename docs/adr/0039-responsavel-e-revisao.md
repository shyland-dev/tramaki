# 0039 — Responsável e prazo de revisão por página

- **Status:** aceito (pedido do Eduardo em 17/12/2026)
- **Data:** 17/12/2026

## Contexto

Uma página aprovada continua "oficial" mesmo quando o assunto muda. Ninguém era responsável por conferir se o texto ainda vale.

## Decisão

- **Cada página pode ter um responsável e um intervalo de revisão** (1, 3, 6 ou 12 meses). Os dois são opcionais, mas intervalo pede responsável.
- **Quem edita define.** O responsável pode ser qualquer pessoa que vê a página, inclusive um Leitor.
- **Marcar como revisada** é um ato explícito, do responsável ou de quem edita, e conta o prazo de novo. Publicar não conta: corrigir uma vírgula não significa conferir a página inteira.
- **Ao vencer, um aviso só por vencimento**, para o responsável. Se ele saiu ou perdeu o acesso ao space, o aviso vai para quem administra o workspace.
- A página vencida continua publicada. A tela mostra "Revisão vencida" na página e na árvore.
- **Mudar só o responsável mantém o prazo.** Mudar o intervalo conta a partir da última revisão.
- O server confere os vencimentos ao subir e de hora em hora. O envio é reservado no banco, então repetir não duplica.

## Alternativas

- **Despublicar ao vencer:** mudaria a Produção sem aprovação (regra 1).
- **Data livre:** pediria refazer a conta a cada revisão. O intervalo se repete sozinho.

## Consequências

- Quem só vê o Publicado não vê o responsável nem o prazo.
- Página na lixeira não gera aviso; se voltar já vencida, o aviso sai na conferência seguinte.
