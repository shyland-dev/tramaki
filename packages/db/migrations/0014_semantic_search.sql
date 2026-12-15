-- Busca semântica (ADR 0027). O pgvector precisa estar instalado no Postgres (imagem
-- ghcr.io/shyland-dev/tramaki-postgres). Criar a extensão exige superusuário; onde o usuário do
-- Tramaki não é, um superusuário roda o CREATE EXTENSION antes e aqui o IF NOT EXISTS não faz nada.
CREATE EXTENSION IF NOT EXISTS vector;--> statement-breakpoint
CREATE TABLE "page_chunk" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"page_id" text NOT NULL,
	"stage" text NOT NULL,
	"position" integer NOT NULL,
	"content_hash" text NOT NULL,
	"text" text NOT NULL,
	"embedding" vector(384) NOT NULL,
	CONSTRAINT "page_chunk_position_unique" UNIQUE("page_id","stage","position")
);
--> statement-breakpoint
ALTER TABLE "page_chunk" ADD CONSTRAINT "page_chunk_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_chunk" ADD CONSTRAINT "page_chunk_page_id_page_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."page"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "page_chunk_workspace_idx" ON "page_chunk" USING btree ("workspace_id","stage");--> statement-breakpoint
CREATE INDEX "page_chunk_embedding_idx" ON "page_chunk" USING hnsw ("embedding" vector_cosine_ops);