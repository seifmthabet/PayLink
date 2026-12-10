CREATE SCHEMA "notifications";
--> statement-breakpoint
CREATE TABLE "notifications"."notification_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"notification_id" uuid NOT NULL,
	"attempt_number" integer NOT NULL,
	"channel" varchar(16) NOT NULL,
	"status" varchar(16) NOT NULL,
	"provider_message_id" text,
	"error_code" varchar(64),
	"error_message" text,
	"attempted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notification_attempts_attempt_number_positive_ck" CHECK ("attempt_number" > 0),
	CONSTRAINT "notification_attempts_channel_check" CHECK ("channel" IN ('sms', 'email', 'push')),
	CONSTRAINT "notification_attempts_status_check" CHECK ("status" IN ('sent', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "notifications"."notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"recipient_id" text NOT NULL,
	"payment_id" uuid,
	"event_type" varchar(200) NOT NULL,
	"message_id" text,
	"template_code" varchar(100) NOT NULL,
	"channel" varchar(16) NOT NULL,
	"title" text NOT NULL,
	"message" text NOT NULL,
	"params" jsonb DEFAULT '{}' NOT NULL,
	"status" varchar(24) DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_attempt_at" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notifications_channel_check" CHECK ("channel" IN ('sms', 'email', 'push')),
	CONSTRAINT "notifications_status_check" CHECK ("status" IN ('pending', 'sent', 'failed', 'undelivered')),
	CONSTRAINT "notifications_attempts_non_negative_ck" CHECK ("attempts" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "notification_attempts_notification_attempt_uq" ON "notifications"."notification_attempts" ("notification_id","attempt_number");--> statement-breakpoint
CREATE INDEX "notification_attempts_notification_id_idx" ON "notifications"."notification_attempts" ("notification_id");--> statement-breakpoint
CREATE INDEX "notifications_recipient_id_idx" ON "notifications"."notifications" ("recipient_id");--> statement-breakpoint
CREATE INDEX "notifications_payment_id_idx" ON "notifications"."notifications" ("payment_id");--> statement-breakpoint
CREATE INDEX "notifications_status_idx" ON "notifications"."notifications" ("status");--> statement-breakpoint
CREATE INDEX "notifications_event_type_idx" ON "notifications"."notifications" ("event_type");--> statement-breakpoint
CREATE UNIQUE INDEX "notifications_message_channel_uq" ON "notifications"."notifications" ("message_id","channel") WHERE "message_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "notifications"."notification_attempts" ADD CONSTRAINT "notification_attempts_notification_id_notifications_id_fkey" FOREIGN KEY ("notification_id") REFERENCES "notifications"."notifications"("id") ON DELETE CASCADE;