CREATE SCHEMA "fraud";
--> statement-breakpoint
CREATE TABLE "fraud"."account_payment_blocks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"account_id" text NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"blocked_until" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fraud"."payment_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"account_id" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"attempted_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fraud"."payment_velocity_accounts" (
	"account_id" text PRIMARY KEY,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "fraud_account_payment_block_account_until_idx" ON "fraud"."account_payment_blocks" ("account_id","blocked_until");--> statement-breakpoint
CREATE UNIQUE INDEX "fraud_payment_attempt_account_key_uq" ON "fraud"."payment_attempts" ("account_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "fraud_payment_attempt_account_time_idx" ON "fraud"."payment_attempts" ("account_id","attempted_at");