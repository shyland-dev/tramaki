CREATE TABLE "page_link" (
	"workspace_id" text NOT NULL,
	"source_page_id" text NOT NULL,
	"target_page_id" text NOT NULL,
	CONSTRAINT "page_link_source_page_id_target_page_id_pk" PRIMARY KEY("source_page_id","target_page_id")
);
--> statement-breakpoint
ALTER TABLE "page_link" ADD CONSTRAINT "page_link_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_link" ADD CONSTRAINT "page_link_source_page_id_page_id_fk" FOREIGN KEY ("source_page_id") REFERENCES "public"."page"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_link" ADD CONSTRAINT "page_link_target_page_id_page_id_fk" FOREIGN KEY ("target_page_id") REFERENCES "public"."page"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "page_link_target_idx" ON "page_link" USING btree ("target_page_id");