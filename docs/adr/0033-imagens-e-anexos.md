# 0033 — Imagens e anexos

- **Status:** aceito (pedido do Eduardo em 17/12/2026)
- **Data:** 17/12/2026

## Contexto

O editor só tinha texto. Tela, diagrama e PDF ficavam fora da wiki, e o import do Notion perdia as imagens.

## Decisão

- **No Postgres.** O arquivo fica em `attachment.data` (`bytea`), até 20 MB cada. O backup do banco leva tudo, e o self-host não ganha volume nem serviço de objetos. Se o volume de uma instalação crescer demais, o conteúdo pode ir para um S3 sem mudar o documento, que só guarda o id.
- **Dois nós de bloco:** `image` (id, texto alternativo e tamanho) e `attachment` (id, nome e tamanho). Em Markdown são `![alt](/api/attachments/<id>)` e `[nome](/api/attachments/<id>)`, o que preserva os dois quando um agente edita a página.
- **Sem imagem de outro site.** Uma imagem externa vira link: abrir uma página não avisa terceiros, e a wiki funciona sem internet.
- **Acesso** pelo space da página em que o arquivo foi enviado, conferido a cada abertura. O navegador guarda uma cópia, mas pergunta ao server antes de usar (`ETag`, 304).
- **Arquivo não age como página do Tramaki.** O tipo sai do conteúdo, não do nome. Só PNG, JPEG, GIF, WebP e AVIF abrem na aba; o resto baixa, com `nosniff` e CSP `sandbox`. SVG conta como arquivo, porque pode ter script.
- **No editor:** botão, colar e arrastar. Colar do Word ou de uma planilha continua a ser texto. O texto alternativo é editado com a imagem selecionada.
- **Git (ADR 0032):** o arquivo vai ao lado da página, com link relativo.
- **Notion (ADR 0022):** as imagens e os anexos do `.zip` entram nas páginas, até 500 MB por import.

## Consequências

- Conteúdo colado em outro space leva o id: quem não tem acesso ao space de origem não vê a imagem.
- Enviar e ler imagens exige conexão. A cópia offline mostra só o texto.
- Um arquivo tirado da página continua no banco, porque revisões antigas e a Produção podem usá-lo. Excluir a página não libera o espaço.
- A foto é guardada como veio, com os metadados dela (por exemplo, a localização).
- O banco e o backup crescem com os arquivos.
