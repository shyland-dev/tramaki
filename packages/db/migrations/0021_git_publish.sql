CREATE TABLE "git_file" (
	"target_id" text NOT NULL,
	"workspace_id" text NOT NULL,
	"path" text NOT NULL,
	"sha" text NOT NULL,
	CONSTRAINT "git_file_target_id_path_pk" PRIMARY KEY("target_id","path")
);
--> statement-breakpoint
CREATE TABLE "git_target" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"space_id" text,
	"provider" text NOT NULL,
	"repository" text NOT NULL,
	"branch" text NOT NULL,
	"directory" text DEFAULT '' NOT NULL,
	"layout" text NOT NULL,
	"mode" text NOT NULL,
	"include_restricted" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"error" text,
	"error_detail" text,
	"last_synced_at" timestamp with time zone,
	"last_url" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "git_file" ADD CONSTRAINT "git_file_target_id_git_target_id_fk" FOREIGN KEY ("target_id") REFERENCES "public"."git_target"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "git_file" ADD CONSTRAINT "git_file_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "git_target" ADD CONSTRAINT "git_target_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "git_target" ADD CONSTRAINT "git_target_space_id_space_id_fk" FOREIGN KEY ("space_id") REFERENCES "public"."space"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "git_target" ADD CONSTRAINT "git_target_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "git_target_space_idx" ON "git_target" USING btree ("space_id");--> statement-breakpoint
CREATE UNIQUE INDEX "git_target_workspace_idx" ON "git_target" USING btree ("workspace_id") WHERE "git_target"."space_id" is null;