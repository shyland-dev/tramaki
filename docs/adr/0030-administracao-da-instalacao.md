# 0030 — Administração da instalação (/admin)

- **Status:** aceito (pedido do Eduardo em 16/12/2026)
- **Data:** 17/12/2026

## Contexto

Os papéis do Tramaki valem dentro de um workspace. Faltava quem cuida da instalação inteira: bloquear uma conta, encerrar sessões de um aparelho perdido e ver quais workspaces existem, sem entrar no banco. O mesmo código roda no self-host (o dono da instalação administra) e na cloud (só a SHYLAND DEV).

## Decisão

- **Primeiro admin pelo servidor:** `ADMIN_EMAILS` (emails separados por vírgula) no `.env`. Vazio, ninguém vê o `/admin`. Com SMTP, o email precisa estar confirmado; sem SMTP não há como confirmar, então vale a conta que tiver aquele email: crie a sua conta antes de divulgar o endereço.
- **Outros admins pela tela:** um admin dá e tira o acesso de outras contas. Ninguém altera a própria conta nem a de quem é admin pelo `ADMIN_EMAILS`, para a instalação nunca ficar sem admin por engano.
- **Admin da instalação não é membro:** ele vê nome, endereço, donos e contagens dos workspaces, nunca spaces, títulos ou páginas. As rotas dos workspaces continuam respondendo 404 para quem não é membro. Também não há link de redefinição de senha nem "entrar como": os dois dariam acesso ao conteúdo.
- **Bloquear uma conta** encerra as sessões, recusa qualquer forma de login (`session.create.before` do Better Auth) e o `/mcp` dos agentes dela, e tira o acesso de admin, se houver. O que a pessoa escreveu fica. Na edição ao vivo, o collab confere de novo o acesso de cada conexão a cada minuto e derruba quem perdeu; a mesma conferência passa a valer para quem saiu do workspace ou mudou de papel.
- **Tabelas próprias:** `instance_user` (admin e bloqueio) fica fora da tabela `user`, para nenhum campo ser gravável pelas rotas do Better Auth. `instance_event` é a auditoria da instalação, append-only por trigger. As duas são a exceção à regra do `workspace_id`: falam da instalação, e só `/api/admin` (e a checagem de bloqueio) as lê.
- **Regras da instalação** (`instance_setting`, mudam sem reiniciar):
  - cadastro aberto (padrão) ou **só por convite**: cria conta quem tem convite pendente para um workspace, está no `ADMIN_EMAILS` ou entra pelo SSO de um workspace. Vale para email e senha e para GitHub, Google e Microsoft. Quem já tem conta continua entrando;
  - quem cria workspaces: todos (padrão) ou só admins da instalação.
- **Estado do servidor:** versão (e release nova), desde quando está no ar, memória, versão e tamanho do banco, contagens e o que está ligado. Sem segredos nem endereços internos.
- **Integrações e email pela tela** (GitHub App, GitLab, Jira, Bitbucket e SMTP):
  - cada grupo é cifrado inteiro (AES-256-GCM, chave derivada do `BETTER_AUTH_SECRET` por HKDF) em `instance_setting`. A API só diz quais segredos estão preenchidos; a auditoria guarda só os nomes dos campos;
  - o `.env` vale primeiro: um grupo completo nele aparece como "No .env" e não muda pela tela;
  - integração salva vale na hora. O email é lido pelo Better Auth ao subir: a tela avisa que falta reiniciar o server;
  - o SMTP só é salvo depois de entregar um email de teste para quem está configurando: com email ligado, entrar exige confirmar o endereço, e um SMTP errado trancaria todos do lado de fora. Trocar de servidor exige digitar a senha de novo, para a senha salva não ir parar em outro lugar;
  - os logins com GitHub, Google e Microsoft continuam só no `.env`.
- **API:** tudo em `/api/admin/*`, com um guard único na classe do controller (403). O web usa `admin` do `GET /api/me` só para mostrar o link.

## Consequências

- Uma conta bloqueada pode continuar numa edição já aberta por até 1 minuto, e os canais de aviso (SSE, só com a categoria do que mudou) vão até a próxima reconexão.
- Bloquear o único dono de um workspace não passa a posse para ninguém: os admins do workspace seguem com o acesso deles.
- Trocar o `BETTER_AUTH_SECRET` torna ilegível o que foi salvo pela tela: ela pede para preencher de novo. Para desligar um SMTP quebrado sem conseguir entrar: `docker compose exec postgres psql -U tramaki -d tramaki -c "delete from instance_setting where key = 'config.smtp'"` e reinicie o server.
- Trocar quem é admin pelo servidor exige editar o `.env` e subir o server de novo.
