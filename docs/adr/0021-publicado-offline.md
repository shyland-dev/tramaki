# 0021 — Publicado disponível offline na PWA (IndexedDB)

- **Status:** aceito (decisões do Eduardo em 14/12/2026)
- **Data:** 14/12/2026

## Contexto

O ROADMAP (Fase 2) pede a Produção offline na PWA. Hoje o app shell abre do cache do service worker, mas sem rede o `authGuard` não consegue conferir a sessão e manda para a tela "Sem conexão". Nada do conteúdo fica no aparelho. O Publicado é o conteúdo oficial e só de leitura (manuais, procedimentos), o que faz dele o candidato natural para ler sem internet. O Rascunho continua dependendo da sessão ao vivo (edição offline de Staging é Fase 4).

## Decisão

- **O que fica salvo:** todo o Publicado de cada workspace que a pessoa abre online. Isso inclui a lista do Publicado, a versão oficial de cada página e a lista de páginas, usada nos títulos dos links. Também ficam a lista de workspaces e os dados do workspace (membros e o seu papel), para a navegação abrir offline.
- **Onde:** IndexedDB, num banco `tramaki-offline` com um único store chave → valor, acessado por um wrapper pequeno, sem dependência nova. O `localStorage` não serve: é síncrono e tem um limite de poucos MB.
- **Sincronização:** ao abrir um workspace online, e quando chega aviso de publicação pelo SSE, o app compara o número da revisão de cada página publicada com o que tem salvo. Ele baixa só as que mudaram, uma por vez, e apaga as que saíram do Publicado. O limite é de ~25 MB de texto por workspace. Passando disso, as páginas que sobram ficam só online.
- **Sessão offline:** sem rede, quem já entrou no app pode abrir os workspaces e ler o Publicado salvo **por até 30 dias** depois da última vez que o servidor confirmou a sessão. Depois disso, o conteúdo salvo é apagado e volta a tela "Sem conexão". Quando a rede volta, a próxima navegação confere a sessão de novo; se ela expirou, vai para o login, como hoje.
- **Privacidade:** sair da conta apaga tudo o que foi salvo. Se outra pessoa entra no mesmo aparelho, o salvo da anterior é apagado antes.
- **Interface:** offline, o workspace mostra um aviso de que o Publicado salvo está sendo exibido, com o atalho para a aba Publicado. As outras abas dependem da rede e mostram o erro de conexão de sempre.

## Consequências

- Leitura do Publicado funciona em avião, metrô ou servidor fora do ar. Rascunho, busca, mapa e aprovações continuam online.
- O conteúdo do workspace fica no aparelho por até 30 dias: quem tem acesso ao aparelho desbloqueado e ao navegador pode lê-lo. Sair da conta é o jeito de apagar na hora.
- Sem IndexedDB (testes unitários no jsdom), o wrapper guarda em memória, só durante a aba aberta.
