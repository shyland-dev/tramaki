# 0036 — Comentários no texto

- **Status:** aceito (pedido do Eduardo em 17/12/2026)
- **Data:** 17/12/2026

## Contexto

Para discutir um trecho, a pessoa precisava escrever dentro da própria página ou sair do Tramaki. Só a aprovação tinha comentário, e só na hora de decidir.

## Decisão

- **O comentário fica fora do documento.** Ele guarda o trecho citado, até 32 caracteres antes e depois e a posição. Comentar não cria revisão, não muda o Markdown e não vai para o Git nem para o `.md` exportado.
- **O lugar é procurado no texto da tela.** Primeiro o trecho igual; se ele se repete, vale o que tem o mesmo texto em volta. Se foi editado, vale o que está entre o antes e o depois. Se nada disso existe, a conversa continua na lista com o aviso de que o trecho mudou.
- **A mesma conversa aparece no rascunho e no Publicado**, porque os dois são procurados do mesmo jeito. O realce é só do navegador, e durante a edição ao vivo acompanha a digitação.
- **Quem vê o rascunho comenta, responde e resolve**, inclusive o Leitor. Quem só vê o Publicado (ADR 0031) não vê os comentários, que podem citar o rascunho.
- **Excluir:** quem escreveu, ou admin e dono. A conversa sem mensagens some.
- Responder a uma conversa resolvida a reabre.
- **Avisos:** os citados com `@` e quem já está na conversa. O aviso e a atividade não levam o texto do comentário.
- Agentes de IA não leem nem escrevem comentários.

## Alternativas

- **Marca no documento** (extensão do Tiptap ou posição relativa do Yjs): acompanha qualquer edição, mas mexe no conteúdo que vira revisão e se perde quando a sessão ao vivo recomeça ou uma revisão é restaurada.

## Consequências

- Um trecho reescrito junto com o que havia em volta perde o lugar. O texto citado continua na conversa.
- Comentário não tem edição: dá para excluir e escrever de novo.
- Comentários precisam de rede: na edição offline o botão não aparece.
