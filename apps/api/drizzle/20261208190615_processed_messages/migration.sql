CREATE TABLE "messaging"."processed_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"consumer_name" varchar(120) NOT NULL,
	"message_id" text NOT NULL,
	"event_type" varchar(200) NOT NULL,
	"processed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "processed_messages_consumer_message_uq" ON "messaging"."processed_messages" ("consumer_name","message_id");