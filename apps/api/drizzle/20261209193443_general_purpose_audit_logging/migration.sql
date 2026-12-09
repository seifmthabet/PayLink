ALTER TABLE "audit"."audit_log" ADD COLUMN "actor_type" varchar(16) DEFAULT 'SYSTEM' NOT NULL;--> statement-breakpoint
ALTER TABLE "audit"."audit_log" ADD COLUMN "reason" text;--> statement-breakpoint
ALTER TABLE "audit"."audit_log" ADD COLUMN "correlation_id" varchar(128);--> statement-breakpoint
CREATE INDEX "audit_log_actor_idx" ON "audit"."audit_log" ("actor_type","actor_id");--> statement-breakpoint
CREATE INDEX "audit_log_correlation_id_idx" ON "audit"."audit_log" ("correlation_id") WHERE "correlation_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "audit"."audit_log" ADD CONSTRAINT "audit_log_actor_type_check" CHECK ("actor_type" IN ('USER', 'ADMIN', 'SYSTEM'));--> statement-breakpoint
INSERT INTO "audit"."audit_log" ("id", "action", "entity_type", "entity_id", "actor_id", "actor_type", "details", "created_at")
SELECT "id", "action", "entity_type", "entity_id"::text, "actor_id", CASE WHEN "actor_id" IS NOT NULL THEN 'ADMIN' ELSE 'SYSTEM' END, "details", "created_at"
FROM "catalog"."audit_events";--> statement-breakpoint
DROP TABLE "catalog"."audit_events";
