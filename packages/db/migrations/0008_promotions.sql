CREATE TYPE "public"."promotion_status" AS ENUM('open', 'approved', 'rejected', 'cancelled');--> statement-breakpoint
CREATE TABLE "production_head" (
	"page_id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"revision_id" text NOT NULL,
	"promotion_id" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "promotion_request" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"page_id" text NOT NULL,
	"revision_id" text NOT NULL,
	"base_revision_id" text,
	"status" "promotion_status" DEFAULT 'open' NOT NULL,
	"message" text,
	"requested_by_type" text NOT NULL,
	"requested_by" text,
	"requested_by_name" text NOT NULL,
	"decided_by" text,
	"decided_by_name" text,
	"decided_at" timestamp with time zone,
	"decision_comment" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "production_head" ADD CONSTRAINT "production_head_page_id_page_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."page"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_head" ADD CONSTRAINT "production_head_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_head" ADD CONSTRAINT "production_head_revision_id_revision_id_fk" FOREIGN KEY ("revision_id") REFERENCES "public"."revision"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_head" ADD CONSTRAINT "production_head_promotion_id_promotion_request_id_fk" FOREIGN KEY ("promotion_id") REFERENCES "public"."promotion_request"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotion_request" ADD CONSTRAINT "promotion_request_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotion_request" ADD CONSTRAINT "promotion_request_page_id_page_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."page"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotion_request" ADD CONSTRAINT "promotion_request_revision_id_revision_id_fk" FOREIGN KEY ("revision_id") REFERENCES "public"."revision"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotion_request" ADD CONSTRAINT "promotion_request_base_revision_id_revision_id_fk" FOREIGN KEY ("base_revision_id") REFERENCES "public"."revision"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotion_request" ADD CONSTRAINT "promotion_request_requested_by_user_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotion_request" ADD CONSTRAINT "promotion_request_decided_by_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "production_head_workspace_id_idx" ON "production_head" USING btree ("workspace_id");--> statement-breakpoint
CREATE UNIQUE INDEX "promotion_request_open_page_idx" ON "promotion_request" USING btree ("page_id") WHERE "promotion_request"."status" = 'open';--> statement-breakpoint
CREATE INDEX "promotion_request_workspace_status_idx" ON "promotion_request" USING btree ("workspace_id","status");