CREATE TABLE "role_restriction" (
	"workspace_id" text NOT NULL,
	"role" text NOT NULL,
	"permission" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "role_restriction_workspace_id_role_permission_pk" PRIMARY KEY("workspace_id","role","permission")
);
--> statement-breakpoint
ALTER TABLE "role_restriction" ADD CONSTRAINT "role_restriction_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;