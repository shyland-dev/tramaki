# 0044 — White-label: a marca da instalação

- **Status:** aceito (pedido do Eduardo em 18/12/2026)
- **Data:** 18/12/2026

## Contexto

Empresas que instalam o Tramaki querem a wiki com a própria cara: nome, logo, ícone e cores.

## Decisão

- **Vale para a instalação inteira** e é configurada pelo admin da instalação em **/admin → Aparência**. Na cloud, só a SHYLAND DEV é admin, então a cloud continua Tramaki. Marca por workspace fica para depois.
- **Nome**: troca o "Tramaki" dos textos do app, do título da aba, do app instalado (manifesto do PWA), da tela de entrada, dos emails, dos avisos externos, dos commits do Git e das instruções do MCP. O que é conteúdo (título de página, nome de workspace) não é trocado, mesmo que tenha a palavra "Tramaki". Nomes técnicos ficam: cabeçalhos `User-Agent`, a branch `tramaki/...` e o nome do servidor MCP.
- **Logo** (PNG, SVG ou WebP), com uma versão opcional para o tema claro, e **ícone** (PNG quadrado de 512 px ou mais, ou SVG). Até 256 KB cada, guardados no banco junto com o nome (`instance_setting`), o que faz o backup levar tudo.
- **O conteúdo da imagem é conferido**, como nos anexos (ADR 0033): o tipo vem dos bytes, e a imagem é servida com `nosniff` e CSP `sandbox`, porque um SVG pode ter script. O endereço leva a versão (hash), com cache de um ano.
- **Sem piscar**: o app guarda a última marca vista neste aparelho e a aplica antes do primeiro desenho; a do server chega logo depois.
- **Paleta de cores**, nos temas escuro e claro:
  - **Cores-base** (principal, destaque e neutra) geram as escalas de tons em OKLCH, com a cor escolhida no passo mais próximo. As escalas alimentam o que deriva delas: botões, links, foco, fundos e o gradiente das áreas de marca.
  - **Cada cor de cada tema** (47 tokens em grupos: fundos, texto, bordas, principal, destaque, sucesso, atenção, perigo e informação) pode ser trocada à mão, em `#rrggbb` ou `#rrggbbaa`.
  - O server monta o CSS a partir de cores validadas (`:root:root`, para vencer os temas da lib em qualquer ordem de carga) e o app aplica num `<style>`, também antes do primeiro desenho. O manifesto usa o fundo do tema escuro como cor do app.
  - A tela mostra a prévia no app inteiro enquanto se edita, passando para o tema em edição sem mudar a escolha da pessoa, e avisa os pares de cor com contraste abaixo do WCAG (4,5:1 para texto, 3:1 para controles). O aviso não impede salvar.
- **Crédito**: com marca própria, o rodapé mostra "Feito com Tramaki <versão>", com link para o código daquela versão. A AGPL exige oferecer o código a quem usa pela rede. Sem marca, fica o texto "Tramaki <versão>", sem link.

## Alternativas

- **Variáveis no `.env`**: exigiria reiniciar o servidor e montar arquivos de imagem no container.
- **Trocar os textos à mão em cada tela**: são dezenas de textos em dois idiomas; a troca automática da palavra inteira cobre todos, e os novos também.

## Consequências

- O app instalado (PWA) só pega o nome e o ícone novos quando o sistema relê o manifesto. Em alguns aparelhos, isso só acontece ao instalar de novo.
- O favicon e as cores de quem abre o app pela primeira vez são os do Tramaki até a marca chegar.
- Uma paleta com pouco contraste é permitida: a responsabilidade é de quem administra, e a tela avisa.
