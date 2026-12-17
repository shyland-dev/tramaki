import { Logger } from '@nestjs/common';
import nodemailer from 'nodemailer';
import type { Env } from '../config.js';

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  send(mail: Mail): Promise<void>;
}

// Para log: só a primeira letra do usuário e o domínio (fulano@exemplo.com → f***@exemplo.com).
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at < 1) return '***';
  return `${email[0]}***${email.slice(at)}`;
}

// SMTP é opcional (ADR 0004): sem SMTP_HOST e SMTP_FROM, não há envio de email.
export function createMailer(
  env: Pick<
    Env,
    'SMTP_HOST' | 'SMTP_PORT' | 'SMTP_SECURE' | 'SMTP_USER' | 'SMTP_PASSWORD' | 'SMTP_FROM'
  >,
): Mailer | undefined {
  if (!env.SMTP_HOST || !env.SMTP_FROM) return undefined;

  const transport = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    // Servidor que não responde não pode prender o pedido de quem está na tela.
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
  });
  const from = env.SMTP_FROM;
  const logger = new Logger('Mailer');

  return {
    async send(mail) {
      // Loga o envio e a falha (código SMTP), nunca o corpo: links de convite e de reset são segredos.
      try {
        const info = await transport.sendMail({ from, ...mail });
        logger.log(
          `email "${mail.subject}" para ${maskEmail(mail.to)} aceito pelo SMTP (${info.messageId})`,
        );
      } catch (error) {
        const { code, responseCode } = error as { code?: string; responseCode?: number };
        logger.error(
          `falha no email "${mail.subject}" para ${maskEmail(mail.to)}: ${code ?? 'erro'}${responseCode ? ` ${responseCode}` : ''}`,
        );
        throw error;
      }
    },
  };
}
