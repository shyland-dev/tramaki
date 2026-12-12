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

// SMTP é opcional (ADR 0004): sem SMTP_HOST e SMTP_FROM, não há envio de email.
export function createMailer(env: Env): Mailer | undefined {
  if (!env.SMTP_HOST || !env.SMTP_FROM) return undefined;

  const transport = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
  });
  const from = env.SMTP_FROM;

  return {
    async send(mail) {
      await transport.sendMail({ from, ...mail });
    },
  };
}
