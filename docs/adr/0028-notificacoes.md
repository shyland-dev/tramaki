# 0028 — Notificações dentro do app

- **Status:** aceito (decisões do Eduardo em 15/12/2026)
- **Data:** 15/12/2026

## Contexto

Hoje o convite para um workspace só chega por email ou por um link que o admin copia e manda por fora. No self-host sem domínio e sem SMTP (quick tunnel, #141), o link é o único caminho. Também não há aviso quando alguém pede uma publicação, quando o pedido é aprovado ou quando a pessoa é citada numa página.

O pedido é ter notificações dentro da própria conta, ao vivo, com Aceitar e Recusar nos convites, inclusive no self-host sem email.

## Decisão

- **Dentro do app, sem serviço externo:** tabela `notification` no Postgres (uma linha por pessoa, sempre ligada a um workspace) e um canal SSE por pessoa, `GET /api/me/events`, no mesmo molde do canal do workspace (ADR 0018): avisa só que há novidade, sem conteúdo; a tela busca a lista pela API. Funciona sem domínio e sem email; no quick tunnel, que não suporta SSE, o web usa a consulta longa descrita no ADR 0018.
- **Interface:** sininho no header (também no celular) com a contagem de não lidas; a lista abre num painel lateral. Abrir o painel não marca nada como lido (mudou em 17/12/2026): cada aviso vira lido ao ser aberto, respondido ou pelo botão dele, e pode voltar a não lido. Há "Marcar todas como lidas" e o filtro de não lidas; as outras abas da pessoa acompanham.
- **Tipos:**
  1. **Convite para workspace** (`workspace.invitation`), com Aceitar e Recusar pelo Better Auth.
  2. **Convite para space restrito** (`space.invitation`), recurso novo: em vez de adicionar a pessoa direto à lista do space (ADR 0025), admin ou dono convida, e ela aceita ou recusa. O convite fica em `space_invitation`, não vence, e o diálogo "Acesso ao space" mostra os pendentes; desmarcar a pessoa cancela.
  3. **Publicação:** pedido aberto avisa quem pode aprovar (`promotion.requested`: reviewer, admin e dono com acesso ao space, menos quem pediu); aprovação e recusa avisam quem pediu (`promotion.approved`, `promotion.rejected`).
  4. **Menção** (`page.mention`): `@` no editor cita um membro com acesso ao space; a pessoa recebe um aviso por página. É um nó próprio no documento (id da pessoa e nome), `@[Nome]` no Markdown. Só menção nova avisa, e ninguém é avisado só pela própria edição.
- **Convite sem email confirmado (opção 1 do Eduardo):** o convite é endereçado a um email, e sem SMTP ninguém confirma que o email de uma conta é de quem a criou. Para ninguém pegar o convite de outra pessoa criando uma conta com o email dela:
  - a notificação vai para a conta com aquele email **se o email estiver confirmado**, ou, no servidor sem email, **se a conta já existia quando o convite foi criado** (o convite fica preso a ela);
  - com email configurado, quem confirma o email depois de convidado recebe a notificação na confirmação;
  - quem ainda não tem conta no servidor sem email continua recebendo o link copiado em Membros, como antes.
- **Sem repetição:** uma notificação por pessoa, tipo e referência (convite, pedido de publicação ou página).
- **Permissões de sempre:** o aviso leva só nomes e ids; abrir o que ele aponta passa pelas rotas e permissões normais. Ninguém recebe aviso de space ou página que não pode ver.

### Grupos e comentários (17/12/2026)

- `@todos`, `@admins` (admins e dono) e `@revisores` (quem aprova publicações) usam o mesmo nó da menção, com `group:<grupo>` no lugar do id da pessoa, e o mesmo `@[Nome]` no Markdown. Avisam só quem vê o space, menos quem escreveu.
- A mensagem do pedido de publicação e o comentário da decisão aceitam `@[Nome]` em texto puro e avisam com `promotion.mention`. Quem já recebe o aviso do próprio pedido não recebe outro.

## Consequências

- **Sem email, sem push:** quem está com o app fechado só vê ao abrir. Notificação do sistema com o app fechado (Web Push) dispensa domínio, mas passa pelos servidores de push dos navegadores: fica para depois, como opcional.
- **Um processo só:** o canal por pessoa é um EventEmitter em memória, como o do workspace. Com mais de uma réplica do server, precisaria de um barramento (ex.: `LISTEN/NOTIFY` do Postgres).
- **Menções em sessão ao vivo** viram aviso quando o rascunho é salvo (fim da sessão, edição pela API ou pelo MCP), não a cada tecla: o collab é outro processo.
- **Nó novo no editor:** web, server e collab precisam subir juntos. Uma aba aberta com a versão antiga do web não conhece a menção e pode removê-la ao editar; recarregar resolve.
- **Spaces restritos mudam de fluxo:** entrar num space restrito passa a exigir o aceite da pessoa.
