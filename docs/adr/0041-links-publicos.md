# 0041 — Links públicos de páginas publicadas

- **Status:** aceito (pedido do Eduardo em 17/12/2026)
- **Data:** 17/12/2026

## Contexto

Para mostrar uma página a alguém de fora era preciso convidar a pessoa para o workspace ou mandar um PDF, que fica velho.

## Decisão

- **Desligado por padrão.** Admin e dono permitem links públicos no workspace, na aba Membros. Desligar bloqueia todos os links na hora; ligar de novo reativa os que não foram revogados.
- **Quem aprova publicações cria e revoga** o link de uma página publicada. Há um link por página. Revogar e criar de novo dá outro endereço.
- O link abre `/s/<token>`, sem conta, sempre com **a última versão publicada**. Rascunho, comentários, histórico e nomes de quem editou ou aprovou não saem.
- O texto vai sem ids: links para outras páginas viram texto e menções ficam só com o nome. Cartões de integração mostram só o endereço. De arquivos, só abrem os que estão na versão publicada.
- **Tudo é conferido a cada abertura.** Página na lixeira e space excluído ou restrito param de abrir. Link errado, revogado ou bloqueado dá o mesmo 404.
- O token tem 192 bits aleatórios e fica legível no banco, para a tela poder mostrar o link de novo. Ele só dá acesso ao que já seria público.
- A página pede para ficar fora dos buscadores (`noindex`) e não manda o endereço para os sites que cita (`no-referrer`).
- Criar, revogar, permitir e bloquear ficam na atividade.

## Alternativas

- **Guardar só o hash do token:** o link só poderia ser copiado na criação.
- **Link com senha ou prazo:** fica para quando alguém precisar; revogar resolve o caso comum.
- **Publicar o space inteiro:** é outro produto (site público), com navegação e busca.

## Consequências

- Quem tem o link pode repassá-lo. `noindex` é um pedido: não protege conteúdo que não pode vazar.
- Nomes de pessoas e títulos de outras páginas citados no texto aparecem para quem abre o link.
- Space que volta a ser aberto e página que sai da lixeira reativam o link, se ele não foi revogado.
