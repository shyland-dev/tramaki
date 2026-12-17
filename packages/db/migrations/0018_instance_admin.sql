CREATE TABLE "instance_event" (
	"id" text PRIMARY KEY NOT NULL,
	"actor_type" "audit_actor_type" NOT NULL,
	"actor_id" text,
	"actor_name" text NOT NULL,
	"action" text NOT NULL,
	"target_type" text NOT NULL,
	"target_id" text,
	"target_label" text NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "instance_user" (
	"user_id" text PRIMARY KEY NOT NULL,
	"admin" boolean DEFAULT false NOT NULL,
	"blocked_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "instance_event" ADD CONSTRAINT "instance_event_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "instance_user" ADD CONSTRAINT "instance_user_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "instance_event_created_idx" ON "instance_event" USING btree ("created_at");--> statement-breakpoint
-- Auditoria da instalação é append-only, como a dos workspaces (função da migration 0004).
CREATE TRIGGER "instance_event_append_only" BEFORE UPDATE OR DELETE ON "instance_event"
  FOR EACH ROW EXECUTE FUNCTION "append_only"();
