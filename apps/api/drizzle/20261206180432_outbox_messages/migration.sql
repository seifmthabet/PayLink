CREATE SCHEMA "messaging";
--> statement-breakpoint
CREATE TABLE "messaging"."outbox_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"message_id" text NOT NULL UNIQUE,
	"type" varchar(200) NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"payload" jsonb NOT NULL,
	"published_at" timestamp with time zone,
	"available_at" timestamp with time zone DEFAULT now() NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "outbox_messages_pending_idx" ON "messaging"."outbox_messages" ("published_at","available_at") WHERE "published_at" IS NULL;