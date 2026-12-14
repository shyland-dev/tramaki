# 0020 — Idioma do app com dicionários tipados (pt-BR e inglês)

- **Status:** aceito (aprovado pelo Eduardo em 14/12/2026)
- **Data:** 14/12/2026

## Contexto

A landing já tem pt-BR e inglês (ADR 0002), mas o app web só tem pt-BR, com os textos direto nos templates. As Configurações (#160) já mostram "Idioma: em breve". O Eduardo escolheu (14/12/2026): **dicionários tipados** trocados em tempo de execução, com **pt-BR e inglês** na primeira versão. A alternativa, `@angular/localize`, exigiria um build por idioma e o nginx servindo os dois.

## Decisão

- `apps/web/src/app/i18n/pt-br.ts` é a fonte: um objeto agrupado por tela (`pages`, `editor`, `map`...). `en.ts` tem o tipo `Messages` derivado dele, então o TypeScript acusa qualquer chave faltando ou sobrando. Textos com número ou nome são funções (`newPages: (n: number) => ...`), para plural e ordem das palavras ficarem certos em cada idioma.
- Um serviço `I18n` (`providedIn: 'root'`) tem o signal `locale` e o computed `t` com o dicionário atual. Os templates usam `i18n.t().pages.newPage`, e a troca vale na hora, sem recarregar. Sem lib nova.
- Idioma padrão: o do navegador (`pt*` → pt-BR, senão inglês). A escolha nas Configurações fica salva no aparelho (`tramaki.locale`), como o tema e a fonte. O `<html lang>` acompanha.
- Datas e números usam `Intl` com o locale atual.
- Textos que vêm do `packages/shared` (mensagens do Zod, frases da atividade, rótulos de escopo do MCP) passam a ter versão nos dois idiomas no próprio shared, escolhida pelo web. As mensagens de erro da API continuam em pt-BR nesta fase; o web traduz pelos códigos que já mapeia em `auth-errors.ts` e nos demais.
- Fica em pt-BR nesta fase: as respostas do MCP para agentes, o `index.md` e o Markdown exportado, que são conteúdo e não interface.

## Consequências

- Cada tela nova escreve os textos no dicionário, nos dois idiomas. O TypeScript impede esquecer o inglês.
- A migração é mecânica, mas toca todas as telas. Ela vai por partes: infraestrutura e Configurações primeiro, depois um PR por grupo de telas.
- Os testes unitários e o E2E continuam em pt-BR (o padrão do navegador nos testes), mais um teste que troca para inglês e confere uma tela.

## Plano de execução (uma issue e um PR cada)

1. Infraestrutura (`I18n`, `pt-br.ts`, `en.ts`, `Intl`, `<html lang>`) e o seletor de idioma nas Configurações.
2. Shell, login, cadastro, convite e início.
3. Páginas, editor, Publicado e histórico.
4. Busca, Mapa (incluindo o grafo), Atividade, Aprovações, Agentes/Integrações e Membros.
5. Textos do `packages/shared` (validação, atividade, escopos) nos dois idiomas.

## Nota da execução (#185, 14/12/2026)

- O shared ganhou `Locale` e a versão em inglês dos rótulos (`ROLE_LABELS_BY_LOCALE`, `PROMOTION_STATUS_LABELS_BY_LOCALE`, `REVISION_ORIGIN_LABELS_BY_LOCALE`, `SCOPE_DESCRIPTIONS_BY_LOCALE`) e das frases da atividade (`describeAudit(event, locale)`). Os nomes antigos continuam em pt-BR, o padrão do server e do MCP.
- As mensagens do Zod ficam só em pt-BR: o web não as mostra direto (só usa o `success` da validação); elas chegam como erro da API, que continua em pt-BR nesta fase, como decidido acima.
