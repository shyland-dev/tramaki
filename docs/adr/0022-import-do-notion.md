# 0022 — Import do Notion pelo export "Markdown & CSV"

- **Status:** aceito (decisões do Eduardo em 15/12/2026)
- **Data:** 15/12/2026

## Contexto

O ROADMAP (Fase 3) pede o import do Notion, para quem migra uma wiki que já existe. O Notion exporta um espaço ou uma página em **Markdown & CSV** num `.zip`. Nesse formato:

- A página `Título <id>.md` guarda as filhas na pasta `Título <id>/`.
- Cada banco de dados vem como `Banco <id>.csv` (e `_all.csv` nos exports recentes) e traz uma pasta com uma página por linha.
- Os links internos são caminhos relativos codificados em URL.
- As imagens e os anexos vêm como arquivos dentro das pastas.
- Exports grandes chegam como um zip com outros zips dentro, em partes.

O editor do Tramaki ainda não tinha imagens na época desta decisão. Desde a ADR 0033 ele tem, e o import traz as imagens e os anexos.

Uma alternativa seria usar a API do Notion, mas ela exige uma integração com token e com acesso concedido página por página, e tem limite de requisições. O export não pede nada disso e é o mesmo para qualquer plano do Notion.

## Decisão

- **Entrada:** o `.zip` do export "Markdown & CSV", enviado pelo mesmo botão de importar `.md` da aba Páginas. Tudo entra no Staging do space escolhido, com uma revisão de origem `import`, e nada vai para a Produção.
- **Leitura no server:** a rota `POST .../spaces/:spaceId/import/notion` recebe o corpo cru do zip, com até 50 MB. O zip é lido por um leitor mínimo, com `node:zlib` e sem dependência nova, que também abre zips aninhados até 2 níveis. Só os `.md` e `.csv` são descompactados. Os limites são:
  - 200 MB por arquivo descompactado;
  - 20 MB de texto no total;
  - 2.000 páginas por import.
- **Árvore:** a hierarquia de pastas do export vira a hierarquia de páginas. O título vem do `# Título` do arquivo, ou do nome sem o id do Notion.
- **Links:**
  - Os links internos, tanto os caminhos relativos quanto as URLs `notion.so` com o id, viram links entre as páginas criadas e são resolvidos pelo caminho ou pelo id, não pelo título.
  - Os links externos ficam como estão.
  - Os callouts (`<aside>`) viram citação.
- **Bancos de dados:** o banco vira uma página com a tabela do CSV, usando o `_all.csv` quando existe. Cada linha com conteúdo vira subpágina, e a primeira coluna da tabela liga para ela.
- **Imagens e anexos:** entram na página (ADR 0033). Os que passam de 20 MB, faltam no `.zip` ou excedem 500 MB no total ficam de fora, com um aviso no lugar (`[imagem: nome]` e `[arquivo: nome]`). O resumo do import conta os que entraram e os que não.
- **Página que o editor não aceita:** entra como texto simples, um parágrafo por linha, em vez de barrar o import inteiro. O resumo também mostra quantas foram assim.

## Consequências

- **Para quem migra:** uma wiki do Notion entra com estrutura, links e tabelas num passo só, sem token nem configuração.
- **Imports grandes:** o import roda numa requisição só. Com 2.000 páginas no Raspberry Pi ele pode levar alguns minutos, e a tela avisa.
- **Formato:** se o Notion mudar o formato do export, o leitor precisa acompanhar. Os testes usam um export montado no mesmo formato.
- **nginx do container web:** o `/api/` tem 10 minutos de leitura e aceita até 5 MB (o maior JSON do server). Só a rota do import aceita 50 MB, em streaming (`proxy_request_buffering off`): o corpo não fica no tmpfs do nginx, que conta na memória do container (#225). Os limites por rota continuam no server.
  - Um proxy na frente precisa aceitar 50 MB. O Caddy não limita por padrão: o do Pi foi conferido e não tem `request_body` nem timeouts.
- **Correção no `fromMarkdown`:** uma célula de tabela vazia deixava o documento inválido. Agora ela recebe um parágrafo vazio. Isso vale também para o import de `.md` e para os agentes.
