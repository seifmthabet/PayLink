CREATE TABLE "catalog"."audit_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"action" varchar(100) NOT NULL,
	"entity_type" varchar(50) NOT NULL,
	"entity_id" uuid NOT NULL,
	"actor_id" varchar(200),
	"details" jsonb DEFAULT '{}' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
