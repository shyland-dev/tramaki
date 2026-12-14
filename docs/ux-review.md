# Revisão de UI/UX do PWA (desktop e celular)

- **Issue:** #120 (com #118)
- **Data:** 14/12/2026
- **Escopo:** app web (`apps/web`), logado e deslogado, a 1440×900 (desktop) e 390×844 (celular em pé, toque)

## Método

1. Prints de todas as telas (início, páginas, busca, mapa, atividade, publicações, agentes, membros, editor e login) nos dois tamanhos, com a página no topo e rolada até a metade.
2. Medição automática de todo alvo clicável (links, botões, campos e seletores) no celular, com Playwright.
3. Comparação com as referências abaixo.

## Referências

- **WCAG 2.2, 2.5.8 Target Size (Minimum), nível AA:** alvo de pelo menos 24×24 px CSS ou espaço livre em volta. O nível AAA (2.5.5) pede 44×44. [W3C](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum)
- **Android / Material:** alvos de toque de 48×48 dp, com cerca de 8 dp entre eles. [Google](https://support.google.com/accessibility/android/answer/7101858)
- **NN/g, menus fixos:** header fixo baixo, com texto legível e sem animação. [Sticky headers](https://www.nngroup.com/articles/sticky-headers/)
- **NN/g, navegação no celular:** navegação visível e com rótulo é mais usada que a escondida ou só com ícone. [Mobile navigation patterns](https://www.nngroup.com/articles/mobile-navigation-patterns/), [Hamburger menus](https://www.nngroup.com/articles/hamburger-menus/)
- **web.dev, design de PWA:** respeitar as áreas seguras (`safe-area-inset-*`). No modo instalado não há botão Voltar do navegador, então o app precisa de um. [App design](https://web.dev/learn/pwa/app-design)

## Achados

| #   | Severidade | Achado                                                                                                                                                                                                          | Status                                                                                                                                                                                |
| --- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Alta       | No celular o header rolava junto, e o rodapé (versão e aviso de release) só aparecia no fim da página.                                                                                                          | **Corrigido (#118):** header e rodapé fixos em todos os tamanhos. O rodapé ficou baixo (cerca de 28 px no celular) e o snackbar fica acima dele.                                      |
| 2   | Alta       | Ícone e texto colados em botões, abas, status do editor, selo "Na Produção", mapa e seletor de tema (gap de 2 a 4 px).                                                                                          | **Corrigido (#118):** `--tramaki-icon-gap` (`--shy-space-3`) em todo o app, inclusive no gap dos botões e badges da lib.                                                              |
| 3   | Alta       | Toolbar do editor no celular: 17 botões de 34×34 px com 2 px entre eles. Passa no AA, mas fica abaixo dos 44 a 48 px recomendados para o dedo, e é fácil errar o botão.                                         | **Corrigido (#120):** no toque, botões com o alvo mínimo da lib (cerca de 42 px) e mais espaço. A toolbar fica numa linha só que rola para o lado, em vez de virar três linhas fixas. |
| 4   | Média      | Busca (Staging/Produção) e Agentes (copiar URL, escolha do app, copiar trecho) tinham alvos de 34 px de altura no celular.                                                                                      | **Corrigido (#120):** alvo mínimo de toque.                                                                                                                                           |
| 5   | Média      | Árvore de páginas no desktop: o título quebrava a cada palavra numa coluna estreita, porque o endereço disputava o espaço.                                                                                      | **Corrigido (#120):** o endereço encolhe primeiro (com reticências) e o título mantém uma largura mínima.                                                                             |
| 6   | Média      | Com header e rodapé fixos sobra menos tela no celular. O banner do workspace e as abas ocupavam cerca de 200 px em todas as seções.                                                                             | **Corrigido (#120):** banner e espaçamentos mais compactos no celular.                                                                                                                |
| 7   | Média      | Abas do workspace e ações são só ícone no celular (regra do projeto). Os nomes existem para leitor de tela, mas o tooltip não aparece no toque. NN/g recomenda rótulos visíveis na navegação principal.         | **Decisão do Eduardo:** manter só ícone ou pôr rótulos curtos sob os ícones das abas (ex.: barra de navegação no estilo Material).                                                    |
| 8   | Baixa      | Em cada linha da árvore, "Nova subpágina" e "Excluir página" se repetem (no desktop, com texto vermelho), o que gera ruído visual. A exclusão já pede confirmação.                                              | **Sugestão:** menu "⋯" por linha, ou ações visíveis só no hover/foco no desktop. Fica para outra rodada, porque muda o padrão do app.                                                 |
| 9   | Baixa      | A toolbar do editor rola para o lado no celular sem nenhuma pista visual de que há mais botões.                                                                                                                 | **Sugestão:** sombra ou degradê na borda direita enquanto houver mais itens.                                                                                                          |
| 10  | Ok         | Sem rolagem horizontal em nenhuma tela. Há link "Pular para o conteúdo", foco visível, área segura no header e no rodapé, e Voltar no editor e nas publicações (o PWA instalado não tem o Voltar do navegador). | Nada a fazer.                                                                                                                                                                         |

## Medição dos alvos (celular, depois das correções)

Todo alvo clicável das telas logadas mede pelo menos cerca de 42 px no lado menor, que é o `--shy-size-touch-target` da lib nesse tamanho de tela. A única exceção é o link "Pular para o conteúdo", que só aparece no foco. Antes da revisão, a toolbar do editor, a busca e a tela de agentes tinham alvos de 34 px.

## Como repetir

Rode o app em dev, abra cada tela a 390×844 com toque emulado e liste os elementos `a[href]`, `button`, `input`, `[role=button]` e `shy-select` com lado menor que 44 px (`getBoundingClientRect`). Repita a 1440×900 com a página rolada até a metade: header em `top: 0` e rodapé com `bottom` igual à altura da tela.
