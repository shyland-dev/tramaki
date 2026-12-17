CREATE TABLE "instance_backup" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"file" text,
	"size_bytes" bigint,
	"pages" integer,
	"seconds" integer NOT NULL,
	"error" text
);
