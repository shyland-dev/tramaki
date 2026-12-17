CREATE TABLE "page_review" (
	"page_id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"owner_id" text,
	"months" integer,
	"due_at" timestamp with time zone,
	"notified_at" timestamp with time zone,
	"reviewed_at" timestamp with time zone,
	"reviewed_by" text
);
--> statement-breakpoint
ALTER TABLE "page_review" ADD CONSTRAINT "page_review_page_id_page_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."page"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_review" ADD CONSTRAINT "page_review_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_review" ADD CONSTRAINT "page_review_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "page_review_workspace_id_idx" ON "page_review" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "page_review_due_at_idx" ON "page_review" USING btree ("due_at");