ALTER TABLE "payments"."payment_history" ADD COLUMN "actor_id" varchar(100);--> statement-breakpoint
ALTER TABLE "payments"."payment_history" ADD COLUMN "metadata" jsonb DEFAULT '{}' NOT NULL;