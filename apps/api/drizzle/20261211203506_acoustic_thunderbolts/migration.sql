CREATE TABLE "fraud"."account_limit_accounts" (
	"account_id" text PRIMARY KEY,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fraud"."account_limit_reservations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"account_id" text NOT NULL,
	"payment_id" uuid NOT NULL,
	"amount" numeric(19,2) NOT NULL,
	"account_type" varchar(16) NOT NULL,
	"status" varchar(16) DEFAULT 'ACTIVE' NOT NULL,
	"period_start" timestamp with time zone NOT NULL,
	"period_end" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finalized_at" timestamp with time zone,
	"released_at" timestamp with time zone,
	CONSTRAINT "fraud_account_limit_account_type_check" CHECK ("account_type" IN ('basic', 'verified')),
	CONSTRAINT "fraud_account_limit_status_check" CHECK ("status" IN ('ACTIVE', 'FINALIZED', 'RELEASED')),
	CONSTRAINT "fraud_account_limit_amount_positive_ck" CHECK ("amount" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "fraud_account_limit_payment_uq" ON "fraud"."account_limit_reservations" ("payment_id");--> statement-breakpoint
CREATE INDEX "fraud_account_limit_account_status_period_idx" ON "fraud"."account_limit_reservations" ("account_id","status","period_start");