CREATE TYPE "public"."collab_session_status" AS ENUM('open', 'finalized', 'abandoned');--> statement-breakpoint
CREATE TABLE "collab_session" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"page_id" text NOT NULL,
	"status" "collab_session_status" DEFAULT 'open' NOT NULL,
	"base_revision_id" text,
	"ydoc" "bytea",
	"revision_id" text,
	"started_by" text,
	"finalized_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finalized_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "collab_session" ADD CONSTRAINT "collab_session_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collab_session" ADD CONSTRAINT "collab_session_page_id_page_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."page"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collab_session" ADD CONSTRAINT "collab_session_base_revision_id_revision_id_fk" FOREIGN KEY ("base_revision_id") REFERENCES "public"."revision"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collab_session" ADD CONSTRAINT "collab_session_revision_id_revision_id_fk" FOREIGN KEY ("revision_id") REFERENCES "public"."revision"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collab_session" ADD CONSTRAINT "collab_session_started_by_user_id_fk" FOREIGN KEY ("started_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collab_session" ADD CONSTRAINT "collab_session_finalized_by_user_id_fk" FOREIGN KEY ("finalized_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "collab_session_open_page_idx" ON "collab_session" USING btree ("page_id") WHERE "collab_session"."status" = 'open';--> statement-breakpoint
CREATE INDEX "collab_session_workspace_id_idx" ON "collab_session" USING btree ("workspace_id");