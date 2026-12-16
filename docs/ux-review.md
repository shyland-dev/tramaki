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

---

# Segunda revisão (#239, #240, #243, #244)

- **Data:** 15/12/2026
- **Escopo:** 14 telas logadas a 1440×900, 960×1080 (meia tela), 820×1180 (tablet em pé) e 390×844 (celular), com uma passada no tema claro. Login, cadastro e consentimento ficaram só com o teste automático do login.

## Referências novas

- **NN/g, menus contextuais:** menu junto do objeto que ele afeta, sempre visível (não só no hover) e sem misturar ações de objetos diferentes. [Contextual menus](https://www.nngroup.com/articles/contextual-menus-guidelines/)
- **NN/g, proximidade:** o que está perto parece do mesmo grupo. [Gestalt proximity](https://www.nngroup.com/articles/gestalt-proximity/)
- **WCAG 2.2:** critérios novos, como 2.4.11 (foco não encoberto) e 2.5.8 (tamanho do alvo). [W3C](https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/)
- **ARIA APG, botão de menu:** [Menu button](https://www.w3.org/WAI/ARIA/apg/patterns/menu-button/)

## Achados

| #   | Severidade | Achado                                                                                                                                                                                                               | Status                                                                                                     |
| --- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| 1   | Alta       | Acesso e Excluir do space na mesma fila de "Nova página" e "Importar": pareciam ações das páginas.                                                                                                                   | **Corrigido (#243):** menu ⋯ na linha do space; seção "Páginas" com título e só as ações dela.             |
| 2   | Alta       | O teclado do Android trocava o layout do celular pelo de desktop.                                                                                                                                                    | **Corrigido (#239):** os breakpoints olham também a proporção da tela do aparelho.                         |
| 3   | Alta       | No tablet em pé as 8 abas passavam da largura e "Membros" ficava escondida.                                                                                                                                          | **Corrigido (#244):** ícone em cima do nome e largura dividida por igual.                                  |
| 4   | Alta       | Membros no celular: o email quebrava letra a letra ao lado do seletor de papel.                                                                                                                                      | **Corrigido (#244):** nome e email com a linha toda; papel e remover embaixo.                              |
| 5   | Alta       | Filtros e visões só com ícone no celular: não dava para saber o que estava ativo.                                                                                                                                    | **Corrigido (#244):** o item ativo mostra o nome; os outros seguem só com ícone.                           |
| 6   | Média      | O space aberto se perdia ao trocar de aba ou recarregar.                                                                                                                                                             | **Corrigido (#243):** fica na URL e é lembrado no workspace.                                               |
| 7   | Média      | Rascunho / Publicado / Histórico em lugar diferente em cada tela, duas delas sem "Voltar".                                                                                                                           | **Corrigido (#244):** mesma ordem nas três.                                                                |
| 8   | Média      | Selo de não lidas solto, longe do sino e apagado.                                                                                                                                                                    | **Corrigido (#244).**                                                                                      |
| 9   | Média      | Aprovar e Recusar quase encostados.                                                                                                                                                                                  | **Corrigido (#244):** espaço maior.                                                                        |
| 10  | Média      | Leitor de tela e teclado: nome acessível diferente do texto visível (2.5.3), comando rolável sem foco (2.1.1), dois rodapés, telas sem título, árvore inteira relida a cada mudança, foco perdido depois de excluir. | **Corrigido (#243, #244).**                                                                                |
| 11  | Média      | O item focado podia ficar atrás do header, das abas ou do rodapé fixos (2.4.11).                                                                                                                                     | **Corrigido (#244):** `scroll-padding`. Sem teste automático.                                              |
| 12  | Média      | Contraste baixo no nome de quem aprovou, no tema claro (1.4.3).                                                                                                                                                      | **Corrigido (#244).**                                                                                      |
| 13  | Baixa      | Aba do navegador sem o nome da página (2.4.2).                                                                                                                                                                       | **Corrigido (#244).** Os títulos fixos das outras telas seguem em português também na interface em inglês. |
| 14  | Baixa      | Renomear o space ou mudar a descrição só pela API.                                                                                                                                                                   | **Sugestão:** "Editar space" no menu ⋯.                                                                    |
| 15  | Baixa      | No celular, banner e abas ocupam cerca de 190 px em todas as telas, inclusive ao ler uma página.                                                                                                                     | **Sugestão:** esconder o banner dentro de uma página.                                                      |

O teste `e2e/tests/accessibility.spec.ts` cobre agora os quatro tamanhos, o tema claro, as regras da WCAG 2.2 AA e a última aba dentro da tela.
