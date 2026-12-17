# 0017 — Grafo do Mapa com d3-force e SVG

- **Status:** aceito
- **Data:** 14/12/2026

## Contexto

O Mapa (#40) mostra o workspace como lista e árvore. O pedido #161 é uma visão em grafo, como a do Obsidian: cada página é um nó e as citações `[[ ]]` são as arestas, com zoom, arraste e clique para abrir a página. Desenhar um layout de grafo legível precisa de uma simulação de forças. As opções eram escrever a simulação, usar uma lib completa de grafos (Cytoscape, Sigma, vis-network) ou usar só o `d3-force`. O Eduardo escolheu `d3-force` + SVG (14/12/2026).

## Decisão

- Dependência nova no `apps/web`: `d3-force` 3 (licença ISC, ~9 kB gzip com as dependências `d3-dispatch`, `d3-quadtree` e `d3-timer`, todas ISC). Só a simulação; nada do resto do D3.
- O desenho é SVG no template Angular (`map/map-graph.*`): linhas, círculos e rótulos com as cores da lib e da marca. Zoom, pan, pinça e arraste de nós são feitos com pointer events, sem `d3-zoom`/`d3-drag`.
- O componente fica num `@defer` dentro do Mapa: o `d3-force` vai para um chunk lazy (`map-graph`) que só baixa quando alguém abre a visão em grafo. O bundle inicial não muda (ADR 0016).
- Os dados vêm do mesmo índice do Mapa (`GET .../index`); o grafo não tem endpoint próprio. A função `buildMapGraph` (pura e testada) monta nós, arestas e legenda.

### Assuntos (16/12/2026)

- A cor deixou de ser por space: com um space só, o grafo inteiro saía da mesma cor. Agora é por **assunto**, tirado da árvore de páginas, sem cadastro: descendo pelas páginas-raiz únicas, cada página com subpáginas do primeiro nível dividido dá nome a um assunto e leva as descendentes. Space sem essa divisão é um assunto só; página solta entra em "Outras páginas".
- Oito cores (`--tramaki-topic-*`), conferidas para daltonismo e contraste nos dois temas. Do nono assunto em diante muda a forma (quadrado, losango): cor e forma juntas não se repetem até 24 assuntos; o excesso vai para "Outras páginas".
- Cada assunto fica agrupado (`forceX`/`forceY` para o centro dele), com o nome sempre visível. A legenda destaca e aproxima um assunto.
- Celular em pé: a tela do grafo cabe inteira, sem rolagem (`CurrentWorkspace.fullHeight`), e há um botão de tela cheia. O primeiro toque mostra o nome da página e o segundo abre.

### Animação desligada por padrão (16/12/2026)

- Cada passo do `d3-force` redesenhava o SVG inteiro, cerca de 300 vezes por abertura, e isso travava celulares. Agora o layout é calculado antes, em fatias de 12 ms, e desenhado uma vez. Numa atualização ao vivo, o desenho anterior fica na tela até o novo ficar pronto.
- "Animar o grafo", no painel "Cores por", liga o movimento. A escolha é por pessoa e por aparelho (`localStorage`, com o id da pessoa na chave), e não na conta: ligar no computador não pode fazer o celular travar.
- Sem animação, arrastar uma página com o mouse move só ela.

### Canvas no lugar do SVG (17/12/2026)

- Mesmo parado, mover e dar zoom ainda travavam um pouco no Android: cada movimento refazia centenas de elementos SVG. O desenho passou para Canvas (`map-graph-canvas.ts`), com as mesmas cores, formas e títulos.
- Durante o gesto, o desenho pronto é deslocado por `transform` (GPU) e repintado a cada 120 ms para preencher as bordas. Medido no Chromium com a CPU 6x mais lenta e 112 páginas: 0,86 s de processamento para arrastar, contra 1,40 s no SVG.
- As cores vêm dos tokens do tema, resolvidas pelo navegador e relidas quando o tema muda.
- Teclado e leitor de tela: cada página continua sendo um link focável, numa camada invisível posicionada sobre os pontos quando a vista para.

## Consequências

- Uma dependência pequena e estável, sem efeitos colaterais no resto do app.
- Acessibilidade: cada nó é um link focável (Enter abre a página), e a visão em lista continua disponível como alternativa.
