# 0040 — Favoritas, recentes e seguir páginas

- **Status:** aceito (pedido do Eduardo em 17/12/2026)
- **Data:** 17/12/2026

## Contexto

Quem usa sempre as mesmas páginas precisava achá-las na árvore ou na busca. E só descobria uma versão nova do Publicado ao abrir a página.

## Decisão

- **Favoritas e recentes são de cada pessoa e só ela vê.** Não entram na atividade, e nem o dono do workspace tem acesso a elas pelo app.
- **Recentes:** as 8 últimas páginas abertas. O server guarda uma linha por pessoa e página, com a última vez, e não um histórico de visitas.
- **Seguir** avisa quando uma versão nova é publicada. Edição no rascunho não avisa. Quem pediu e quem aprovou ficam de fora: já sabem.
- Os botões ficam ao lado do título, no rascunho e no Publicado. A lista fica na aba Páginas, abaixo dos spaces; para quem só vê o Publicado, na aba Publicado.
- **As permissões valem na hora de mostrar e de avisar.** Space restrito sem a pessoa, página na lixeira ou, para quem só vê o Publicado, página sem versão oficial somem da lista e não geram aviso.

## Alternativas

- **Guardar no navegador:** não acompanharia a pessoa do computador para o celular.
- **Seguir sozinho ao editar ou comentar:** geraria avisos que ninguém pediu.

## Consequências

- Sem rede, os botões não aparecem.
- O workspace inteiro ou um space não dá para seguir, só páginas.
