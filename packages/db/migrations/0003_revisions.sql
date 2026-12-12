CREATE TYPE "public"."revision_origin" AS ENUM('session', 'manual', 'mcp', 'import');--> statement-breakpoint
CREATE TABLE "revision" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"page_id" text NOT NULL,
	"number" integer NOT NULL,
	"origin" "revision_origin" NOT NULL,
	"content_json" jsonb NOT NULL,
	"content_md" text NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "revision" ADD CONSTRAINT "revision_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revision" ADD CONSTRAINT "revision_page_id_page_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."page"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revision" ADD CONSTRAINT "revision_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "revision_page_number_idx" ON "revision" USING btree ("page_id","number");--> statement-breakpoint
CREATE INDEX "revision_workspace_id_idx" ON "revision" USING btree ("workspace_id");--> statement-breakpoint
-- Revisões são append-only (regra 4 do CLAUDE.md). UPDATE e DELETE diretos falham.
-- Só passam as ações de FK (cascade ao apagar workspace ou página e set null ao apagar usuário),
-- que rodam dentro do trigger de integridade referencial (pg_trigger_depth() > 1).
CREATE FUNCTION "revision_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  RAISE EXCEPTION 'revisões são append-only: % não é permitido', TG_OP USING ERRCODE = 'restrict_violation';
END;
$$;--> statement-breakpoint
CREATE TRIGGER "revision_append_only" BEFORE UPDATE OR DELETE ON "revision"
  FOR EACH ROW EXECUTE FUNCTION "revision_append_only"();
