import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { Db } from '@tramaki/db';
import {
  CONFIG_FIELDS,
  CONFIG_GROUPS,
  configProblems,
  type ConfigGroup,
  type ConfigGroupView,
  type ConfigValues,
} from '@tramaki/shared';
import type { Actor } from '../audit/audit.js';
import { brandNameOf } from '../branding/branding.service.js';
import { DB } from '../db/db.token.js';
import { createMailer, type Mailer } from '../mail/mailer.js';
import { recordInstanceEvent } from './instance.js';
import { InstanceConfig, isPrivateKey } from './instance-config.js';

/** Integrações e email pela tela (ADR 0030). */
@Injectable()
export class ConfigService {
  private readonly logger = new Logger('InstanceConfig');

  /** Trocável nos testes. */
  mailer: (values: ConfigValues) => Mailer | undefined = (values) =>
    createMailer({
      SMTP_HOST: values['host'],
      SMTP_PORT: Number(values['port']),
      SMTP_SECURE: values['secure'] === 'true',
      SMTP_USER: values['user'],
      SMTP_PASSWORD: values['password'],
      SMTP_FROM: values['from'],
    });

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly config: InstanceConfig,
  ) {}

  list(): ConfigGroupView[] {
    return this.config.views();
  }

  async save(
    admin: { actor: Actor; email: string },
    groupParam: string,
    typed: ConfigValues,
  ): Promise<ConfigGroupView> {
    const group = this.editable(groupParam);
    const values = this.config.complete(group, typed);
    const problems = configProblems(group, values);
    if (problems.length)
      throw new BadRequestException(`Preencha ou corrija: ${problems.join(', ')}.`);
    if (group === 'github' && !isPrivateKey(values['privateKey']!))
      throw new BadRequestException('A chave privada não é um PEM válido.');
    // Com email ligado, entrar exige confirmar o endereço: um SMTP errado trancaria todo mundo do
    // lado de fora. Só salva o que conseguiu entregar uma mensagem.
    if (group === 'smtp') await this.testMail(values, admin.email);

    await this.db.transaction(async (tx) => {
      await this.config.save(tx, group, values);
      await recordInstanceEvent(tx, {
        actor: admin.actor,
        action: 'config.updated',
        target: { type: 'config', id: group, label: group },
        // Só os nomes: valores secretos não vão para a auditoria.
        data: {
          fields: CONFIG_FIELDS[group]
            .map((field) => field.name)
            .filter((name) => typed[name]?.trim()),
        },
      });
    });
    await this.config.load();
    return this.view(group);
  }

  async remove(actor: Actor, groupParam: string): Promise<ConfigGroupView> {
    const group = this.editable(groupParam);
    await this.db.transaction(async (tx) => {
      if (!(await this.config.remove(tx, group))) return;
      await recordInstanceEvent(tx, {
        actor,
        action: 'config.removed',
        target: { type: 'config', id: group, label: group },
      });
    });
    await this.config.load();
    return this.view(group);
  }

  private view(group: ConfigGroup): ConfigGroupView {
    return this.config.views().find((item) => item.group === group)!;
  }

  private editable(value: string): ConfigGroup {
    if (!(CONFIG_GROUPS as readonly string[]).includes(value))
      throw new NotFoundException('Configuração desconhecida');
    const group = value as ConfigGroup;
    if (this.config.inEnv(group))
      throw new ConflictException('Definido no .env do servidor: mude por lá.');
    return group;
  }

  private async testMail(values: ConfigValues, to: string): Promise<void> {
    try {
      const name = await brandNameOf(this.db);
      await this.mailer(values)!.send({
        to,
        subject: `${name}: teste de email`,
        text: `O envio de email do ${name} está funcionando. Ele passa a valer quando o servidor reiniciar.`,
      });
    } catch (error) {
      const { code, responseCode } = error as { code?: string; responseCode?: number };
      this.logger.warn(`teste de SMTP falhou: ${code ?? 'erro'} ${responseCode ?? ''}`);
      const reason = [code, responseCode].filter(Boolean).join(' ');
      throw new BadRequestException(
        `O email de teste não saiu${reason ? ` (${reason})` : ''}. Confira servidor, porta, TLS, usuário e senha.`,
      );
    }
  }
}
