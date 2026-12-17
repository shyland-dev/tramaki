# 0043 — Diagramas Mermaid

- **Status:** aceito (pedido do Eduardo em 17/12/2026)
- **Data:** 17/12/2026

## Contexto

Fluxos e arquiteturas entravam na wiki como imagem: ninguém edita depois, a busca não acha o texto, e um agente de IA não lê nem escreve.

## Decisão

- **É um bloco de código com a linguagem `mermaid`.** O documento não ganha um nó novo: Markdown, Git, busca, histórico e MCP seguem iguais, e o GitHub e o GitLab desenham o mesmo bloco.
- **Na leitura aparece o diagrama; na edição, o código.** Um botão alterna entre os dois. Na Autoria vale sempre o código, com as marcas de quem escreveu.
- **Com erro no texto,** o código aparece com o motivo.
- **O Mermaid carrega só quando há um diagrama para desenhar,** servido pelo próprio Tramaki em `/vendor/mermaid`, sem CDN.
- **O texto do diagrama não é confiável.** O desenho é feito num iframe escondido com uma CSP que só carrega o Mermaid, no modo `strict` dele. O resultado entra na página como imagem: não roda script, não tem link clicável e não busca imagem de outro site (ADR 0033).
- **Claro e escuro são desenhados juntos.** Trocar o tema ou imprimir não espera outro desenho.
- **Para leitor de tela,** o texto alternativo é o `accTitle` do diagrama, se houver; senão, aponta para o código.

## Alternativas

- **Desenhar no server:** exige um navegador na imagem Docker, pesado para o Raspberry Pi.
- **Pôr o SVG direto na página:** o estilo do diagrama vazaria para o app, e a segurança dependeria só do filtro do Mermaid.

## Consequências

- Links e cliques dentro do diagrama não funcionam.
- Ícones e imagens externas não aparecem.
- O `.md` exportado leva o código, não o desenho.
- A versão do Mermaid é fixa no `package.json`: atualizar pode mudar o desenho de diagramas existentes.
