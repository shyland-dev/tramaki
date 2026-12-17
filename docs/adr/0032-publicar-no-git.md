# 0032 — Publicar no Git ao aprovar

- **Status:** aceito (pedido do Eduardo em 16 e 17/12/2026)
- **Data:** 17/12/2026

## Contexto

Times querem o conteúdo publicado também no repositório deles: para ler junto do código, gerar um site ou guardar uma cópia. O pedido inclui GitHub, GitLab e Bitbucket, com commit direto ou PR à escolha dos admins, e um workspace ou space inteiro num repositório só, com cada página num diretório.

## Decisão

- **Só de ida.** O Tramaki continua sendo a fonte. Mudanças feitas no repositório não voltam, e um arquivo que o Tramaki escreveu e alguém alterou é sobrescrito no próximo envio que tocar nele.
- **Só o Publicado.** Rascunho nunca vai para o Git. O envio parte de uma promoção aprovada, então as regras de aprovação valem também para o repositório.
- **Destinos:** um para o workspace inteiro e, se quiser, um próprio por space. O space com destino próprio sai do destino do workspace. Quem configura tem `workspace:manage`.
- **Space restrito fica de fora** do destino do workspace, a menos que um admin ligue "Incluir spaces restritos", com aviso: quem lê o repositório lê o conteúdo.

| Organização         | Página com subpágina                           |
| ------------------- | ---------------------------------------------- |
| Diretórios (padrão) | `guia/README.md` e `guia/instalacao/README.md` |
| Arquivos `.md`      | `guia.md` e `guia/instalacao.md`               |

- No destino do workspace, o primeiro nível é o space. Página-mãe ainda não publicada não entra no caminho.
- **Como enviar:** commit direto na branch, ou um PR. Há um PR aberto por destino, na branch `tramaki/<id>`, refeita a cada envio: as aprovações se acumulam nele até alguém fazer o merge.

### Como funciona

- **Por estado, não por fila.** Cada envio compara os arquivos que deveriam existir com os da branch e manda a diferença num commit. Repetir é seguro, e o que ficou para trás entra no envio seguinte ou na subida do server.
- Aprovações seguidas em 2 segundos viram um commit. Renomear, mover ou excluir página e space também atualiza o repositório.
- **Não apaga o que não é dele.** Cada arquivo leva o marcador `<!-- tramaki:<id da página> -->`, e `git_file` guarda o que foi enviado. Se já existe no caminho um arquivo sem o marcador, nada é enviado e a tela diz qual é.
- **Falhas:** provedor fora do ar tenta de novo em 1, 5, 30 e 120 minutos. Falta de permissão, branch protegida e conflito não se resolvem sozinhos, então esperam um admin. A aprovação no Tramaki nunca depende do Git.
- A mensagem do commit cita as páginas, quem pediu e quem aprovou. O autor é o app ou a conta conectada.
- Auditoria: `git.configured`, `git.removed` e `git.pushed`.

### Provedores

Interface pequena (`GitHost`): listar repositórios, ler a branch, um commit com várias mudanças e abrir ou fechar o PR. Sem `git` instalado e sem clone em disco; tudo pela API do provedor, com a conexão que já existe na aba Integrações (ADR 0019).

- **GitHub:** o GitHub App dos cartões, com o autor do commit sendo o app.
- **GitLab** (gitlab.com ou próprio, `GITLAB_URL`): OAuth por workspace, com refresh token cifrado. O escopo é `api`, porque não há menor que crie commits e merge requests pela API; a tela recomenda uma conta só para isso. A API não recebe o commit esperado, então a branch é conferida logo antes do envio. Não há cartões de links do GitLab.
- **Bitbucket Cloud:** o consumer OAuth dos cartões, com escrita em repositórios e pull requests. A listagem só traz o tamanho dos arquivos: no commit direto, um arquivo alterado à mão sem mudar de tamanho só é corrigido quando a página mudar. A API não move uma branch, então a do PR é apagada e recriada a cada envio; se o PR aberto não aceitar, ele é recusado e outro abre no lugar.

## Consequências

- O GitHub App passa a precisar de escrita em **Contents** e **Pull requests**. Quem já instalou precisa aceitar a permissão nova no GitHub; sem ela os cartões continuam e só o envio falha, com a explicação na tela.
- Desligar um destino ou trocar de repositório não apaga o que já foi enviado.
- O histórico do Git guarda o que foi publicado mesmo depois de excluído no Tramaki.
- Supõe um processo de server só, como o resto do Tramaki.
