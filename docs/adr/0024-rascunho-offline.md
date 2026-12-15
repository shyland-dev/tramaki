# 0024 — Edição offline do rascunho (Staging)

- **Status:** aceito (decisões do Eduardo em 15/12/2026)
- **Data:** 15/12/2026

## Contexto

O ROADMAP (Fase 4) pede edição offline do Staging. Hoje o rascunho só é editado na sessão ao vivo (Yjs + Hocuspocus, ADR 0008).

Cada sessão tem o seu documento Yjs. Quando a última pessoa sai, a sessão fecha e o estado fica no banco. A sessão seguinte continua desse mesmo estado, a menos que a página tenha ganhado uma revisão mais nova (salvar revisão ou pedir publicação). Nesse caso, ela recomeça do documento da revisão, com um histórico Yjs novo.

Sem rede, o editor não abria. E se a conexão caísse por mais tempo que o prazo de fechamento da sessão, o collab recusava a reconexão e as edições não enviadas se perdiam.

## Decisão

- **Alcance:** dá para editar offline as páginas de rascunho que a pessoa abriu online neste aparelho nos últimos 30 dias, a mesma regra do Publicado offline (ADR 0021). Criar página nova offline fica de fora.
- **Onde fica:** a cada edição na sessão ao vivo, o documento Yjs da página vai para o armazenamento offline (IndexedDB do ADR 0021). Junto vão o ponto até onde o collab já confirmou (o vetor de estado) e se há edição pendente. Não usamos o `y-indexeddb`: o armazenamento que já existe resolve, e assim valem as mesmas regras de "sair da conta apaga tudo" e do prazo de 30 dias, sem dependência nova.
- **Sem rede:** o editor abre a cópia do aparelho com o mesmo documento Yjs, avisa que está editando sem conexão e guarda cada edição. Pedir publicação fica escondido até a rede voltar.
- **Na volta:** o editor entra na sessão ao vivo e, na primeira sincronização, confere se o documento do servidor continua o histórico da cópia, ou seja, se tudo o que o collab tinha confirmado ainda está nele.
  - **Continua:** só as edições feitas depois desse ponto entram na sessão e se juntam às dos outros pelo Yjs, sem conflito. Isso vale também para a sessão que caiu e fechou com a página aberta.
  - **Recomeçou** (a página ganhou uma revisão nova): juntar duplicaria o texto. A versão offline vira uma página irmã no Staging, "Título (editado offline)", e um aviso leva até ela para a pessoa juntar à mão. Até essa cópia ficar salva, o aparelho não sobrescreve a versão offline.

## Consequências

- **Edições preservadas:** quem edita em avião, metrô ou com a rede instável não perde o que escreveu, e quem edita junto continua vendo tudo se juntar sozinho.
- **Conflito raro:** só acontece quando alguém salva ou pede publicação enquanto o outro está offline, e mesmo assim nada se perde. Cabe à pessoa juntar as duas versões.
- **Privacidade:** o rascunho das páginas abertas fica no aparelho por até 30 dias, com a mesma ressalva do ADR 0021. Sair da conta apaga tudo.
- **Uso do app offline:** abrir o app do zero sem rede depende do service worker do build de produção, que guarda os arquivos do app. Os testes no navegador usam a navegação dentro do app.
