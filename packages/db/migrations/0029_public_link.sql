CREATE TABLE "public_link" (
	"page_id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"token" text NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "public_link_token_unique" UNIQUE("token")
);
--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "public_links" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "public_link" ADD CONSTRAINT "public_link_page_id_page_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."page"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_link" ADD CONSTRAINT "public_link_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "public_link_workspace_id_idx" ON "public_link" USING btree ("workspace_id");