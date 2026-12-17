CREATE TABLE "page_mark" (
	"user_id" text NOT NULL,
	"page_id" text NOT NULL,
	"workspace_id" text NOT NULL,
	"favorite" boolean DEFAULT false NOT NULL,
	"following" boolean DEFAULT false NOT NULL,
	"opened_at" timestamp with time zone,
	CONSTRAINT "page_mark_user_id_page_id_pk" PRIMARY KEY("user_id","page_id")
);
--> statement-breakpoint
ALTER TABLE "page_mark" ADD CONSTRAINT "page_mark_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_mark" ADD CONSTRAINT "page_mark_page_id_page_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."page"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_mark" ADD CONSTRAINT "page_mark_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "page_mark_workspace_user_idx" ON "page_mark" USING btree ("workspace_id","user_id");--> statement-breakpoint
CREATE INDEX "page_mark_page_id_idx" ON "page_mark" USING btree ("page_id");