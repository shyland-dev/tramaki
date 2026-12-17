# 0034 — Lixeira e restaurar versão

- **Status:** aceito (pedido do Eduardo em 17/12/2026)
- **Data:** 17/12/2026

## Contexto

Excluir página ou space sempre foi só uma marca no banco (`deleted_at`), mas ninguém conseguia desfazer pela tela. O histórico mostrava as revisões antigas sem um jeito de voltar a uma delas.

## Decisão

### Lixeira

- **Um item por exclusão:** a página com as subpáginas, ou o space com as páginas. O que tem a mesma data de exclusão saiu junto e volta junto. O que já estava na lixeira antes continua lá.
- **Volta como estava**, inclusive publicado: o texto da Produção é o mesmo que já tinha sido aprovado, então não precisa de outra aprovação.
- Se a página-mãe não existe mais, a página volta no topo do space. Se outra página pegou o endereço, ela ganha um número no fim (`guia-2`).
- **Quem exclui restaura:** página com `page:delete`, space com `workspace:manage`. Página de space restrito só aparece para quem vê o space.
- O aviso da exclusão tem **Desfazer**.
- Restaurar também reenvia ao Git (ADR 0032) e refaz a busca.

### Restaurar uma revisão

- O editor troca o texto do rascunho pelo da revisão, **como uma edição da sessão ao vivo** (ADR 0008). Funciona com outras pessoas na página, dá para desfazer e nada muda no histórico: a revisão nova nasce no pedido de publicação, como sempre.

## Consequências

- Nada sai da lixeira sozinho, nem há exclusão definitiva: as revisões são append-only, e apagar de vez pede uma decisão própria.
- O rascunho substituído só existe no desfazer do editor. A confirmação avisa antes.
- Convites pendentes de um space excluído foram cancelados e não voltam.
