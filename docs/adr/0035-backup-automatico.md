# 0035 — Backup automático no self-host

- **Status:** aceito (pedido do Eduardo em 17/12/2026)
- **Data:** 17/12/2026

## Contexto

O guia pedia para cada um montar o próprio cron de `pg_dump`. Quem não montava só descobria na hora de precisar, e um arquivo que nunca foi restaurado não é garantia de nada. As imagens e os anexos (ADR 0033) também ficam no banco, então o dump leva tudo.

## Decisão

- **Um container `backup` no `compose.yaml`**, ligado por padrão, com a mesma imagem do Postgres: o `pg_dump` é sempre da versão certa, e não há imagem nova para baixar.
- **Um backup por dia** (`BACKUP_TIME`, 03:00). Com a máquina desligada na hora, ele sai quando ela voltar. Falhou: tenta de novo em uma hora.
- **Só vale depois de restaurado.** O container sobe um Postgres temporário, sem rede, restaura o arquivo nele e conta as páginas. Se algo falha, o arquivo é descartado e os anteriores ficam.
- **Retenção:** os 7 mais novos (`BACKUP_KEEP`), e os antigos só saem depois de um novo bom. Arquivos que não são dele na pasta não são tocados.
- **Pasta do host** (`BACKUP_DIR`, `./backups`), para copiar e sincronizar sem entrar no Docker.
- **Resultado no `/admin` → Servidor**, pela tabela `instance_backup`: o último bom, a falha mais nova e um alerta depois de dois dias sem um bom. O container também fica `unhealthy`.

## Consequências

- **Não protege contra a perda do servidor** enquanto a pasta estiver no mesmo disco. O guia recomenda outro disco ou uma cópia para fora; o Tramaki não envia o banco a ninguém por conta própria.
- Durante o teste o container usa, por alguns instantes, o espaço de mais uma cópia do banco.
- O `.env` fica de fora, porque tem os segredos. O guia pede para guardá-lo à parte.
- O staging no Raspberry Pi continua com o backup diário do Postgres que já existia lá.
