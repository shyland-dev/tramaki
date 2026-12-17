import { and, eq, gt, schema, sql, type Db } from '@tramaki/db';
import {
  DEFAULT_INSTANCE_SETTINGS,
  instanceSettingsSchema,
  type InstanceSettings,
} from '@tramaki/shared';
import type { DbOrTx } from '../audit/audit.js';

const { instanceSetting, invitation } = schema;

/** Configurações atuais. Valor desconhecido (versão antiga, edição à mão) cai no padrão. */
export async function readSettings(db: DbOrTx): Promise<InstanceSettings> {
  const rows = await db.select().from(instanceSetting);
  const stored = new Map(rows.map((row) => [row.key, row.value]));
  const settings: Record<string, unknown> = { ...DEFAULT_INSTANCE_SETTINGS };
  for (const [key, field] of Object.entries(instanceSettingsSchema.shape)) {
    const value = field.safeParse(stored.get(key));
    if (value.success) settings[key] = value.data;
  }
  return settings as InstanceSettings;
}

export async function writeSetting(db: DbOrTx, key: string, value: unknown): Promise<void> {
  await db
    .insert(instanceSetting)
    .values({ key, value })
    .onConflictDoUpdate({ target: instanceSetting.key, set: { value, updatedAt: new Date() } });
}

/** Há convite pendente de workspace para este email? Vale no cadastro só por convite. */
export async function hasPendingInvitation(db: Db, email: string): Promise<boolean> {
  const [row] = await db
    .select({ id: invitation.id })
    .from(invitation)
    .where(
      and(
        sql`lower(${invitation.email}) = ${email.toLowerCase()}`,
        eq(invitation.status, 'pending'),
        gt(invitation.expiresAt, new Date()),
      ),
    )
    .limit(1);
  return Boolean(row);
}
