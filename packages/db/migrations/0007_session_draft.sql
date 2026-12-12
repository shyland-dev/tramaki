-- IF NOT EXISTS: uma versão anterior desta migration (nunca mergeada) chegou a rodar em bancos de dev.
ALTER TABLE "collab_session" ADD COLUMN IF NOT EXISTS "editor_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "collab_session" ADD COLUMN IF NOT EXISTS "start_md" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "collab_session" ADD COLUMN IF NOT EXISTS "content_json" jsonb;--> statement-breakpoint
ALTER TABLE "collab_session" ADD COLUMN IF NOT EXISTS "content_md" text;