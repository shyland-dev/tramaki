# 0029 — Autoria do texto (quem editou cada trecho por último)

- **Status:** aceito (pedido do Eduardo em 16/12/2026)
- **Data:** 16/12/2026

## Contexto

O histórico de revisões mostra o que cada publicação mudou, mas não responde "quem escreveu esta linha?". A revisão de uma sessão ao vivo tem um autor só (quem pediu a publicação), mesmo com várias pessoas editando. O pedido é algo como um `git blame`, no Staging e na Produção: quem mexeu por último em cada linha ou palavra, sem guardar cada tecla, e sem pesar na edição.

## Decisão

- **O que se guarda:** só a última edição de cada palavra. O documento vira um texto corrido (uma posição por caractere, por nó sem texto e por fim de bloco) e a autoria é uma lista compacta de trechos `[tamanho, carimbo]`, com uma tabela de carimbos (tipo de autor, id e minuto). O tamanho depende do número de trechos com autores ou minutos diferentes, não do número de edições. Fica em `blame` (jsonb), na `revision` e na `collab_session`, gravado junto com o texto.
- **Como se calcula:** ao gravar, o texto novo é comparado com o anterior, palavra por palavra. Palavra que continua fica com quem tinha; palavra nova é de quem editou. Só o miolo entre o começo e o fim iguais é comparado, e o diff tem limite de tempo: passou dele, o miolo inteiro vai para quem editou.
- **Sessão ao vivo:** durante a digitação o collab só anota de qual **conexão autenticada** veio cada faixa de edições do Yjs. A conta é feita na gravação do rascunho (a cada 2 a 10 s), cruzando as palavras novas com essas faixas. Vale a conexão, e não o `clientID` nem nada que o navegador informe: ninguém assina por outra pessoa.
- **Por que não só o Yjs:** virar título, entrar numa lista ou dividir um parágrafo recria o texto no Yjs, e a autoria passaria para quem só mudou o formato. A comparação do texto evita isso.
- **Revisões:** a da sessão herda a autoria do rascunho; as salvas pela API, pelo MCP e por importação são comparadas com o que estava no Staging. Agente de IA aparece como agente, com o nome do app.
- **Páginas antigas:** sem autoria gravada, ela é refeita na leitura, comparando as últimas 30 revisões. O que não dá para saber (sessão antiga com mais de uma pessoa, texto anterior ao limite) aparece como "Autoria não registrada", nunca com um palpite. A próxima edição já grava o resultado.
- **Leitura:** `GET /api/workspaces/:id/pages/:pageId/staging/blame` (`staging:read`) e `.../production/blame` (`production:read`), com o acesso ao space restrito de sempre (404). O nome das pessoas vem da conta na hora de ler; conta excluída fica sem nome.
- **Interface:** botão "Autoria" no rascunho e no Publicado. A margem mostra a última edição de cada bloco; a cor, o traço e o clique vão até a palavra; a legenda mostra a parte de cada pessoa e destaca o que é dela. O traço muda para agente de IA e para autoria não registrada, para não depender só da cor. Com sessão aberta, a tela se atualiza sozinha.

## Consequências

- **Formatação não conta:** negrito, título, lista e largura de coluna não mudam a autoria, só o texto, as menções e os links de página.
- **Apagar não deixa marca:** como no `git blame`, o que saiu está no histórico, não na autoria.
- **Mover texto** (recortar e colar em outro ponto) credita quem moveu.
- **Queda do collab:** o que foi digitado nos últimos segundos e ainda não tinha sido gravado volta pela conexão de quem reconectar primeiro, e é creditado a essa pessoa.
- **Sessão aberta durante a atualização** de uma versão sem autoria: o texto que já estava nela fica como "não registrada".
- **Migration aditiva** (duas colunas que aceitam nulo): não reescreve as tabelas, e a versão anterior do server continua funcionando com o banco novo.
