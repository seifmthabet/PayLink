CREATE SCHEMA "payments";
--> statement-breakpoint
CREATE TABLE "payments"."payment_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"payment_id" uuid NOT NULL,
	"payment_version" bigint NOT NULL,
	"from_status" varchar(24) NOT NULL,
	"to_status" varchar(24) NOT NULL,
	"trigger_event" varchar(64) NOT NULL,
	"note" text,
	"occurred_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payments"."payment" (
	"id" uuid PRIMARY KEY,
	"reference" varchar(100) NOT NULL,
	"customer_id" text NOT NULL,
	"biller_id" text NOT NULL,
	"agent_id" text,
	"agent_wallet_id" uuid,
	"bill_account_ref" varchar(200),
	"biller_reference" varchar(200),
	"amount" numeric(19,2) NOT NULL,
	"fee" numeric(19,2) NOT NULL,
	"commission" numeric(19,2) NOT NULL,
	"total" numeric(19,2) NOT NULL,
	"status" varchar(24) NOT NULL,
	"failure_reason" text,
	"version" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "payments_status_check" CHECK ("status" IN ('INITIATED', 'FUNDS_HELD', 'SENT_TO_BILLER', 'COMPLETED', 'REJECTED', 'FAILED', 'UNKNOWN', 'REFUNDED')),
	CONSTRAINT "payments_amount_positive_ck" CHECK ("amount" > 0),
	CONSTRAINT "payments_fee_non_negative_ck" CHECK ("fee" >= 0),
	CONSTRAINT "payments_commission_ck" CHECK ("commission" >= 0 AND "commission" <= "fee"),
	CONSTRAINT "payments_total_ck" CHECK ("total" > 0 AND "total" = "amount" + "fee"),
	CONSTRAINT "payments_version_non_negative_ck" CHECK ("version" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "payment_history_payment_version_uq" ON "payments"."payment_history" ("payment_id","payment_version");--> statement-breakpoint
CREATE INDEX "payment_history_payment_id_idx" ON "payments"."payment_history" ("payment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payments_reference_uq" ON "payments"."payment" ("reference");--> statement-breakpoint
CREATE INDEX "payments_customer_id_idx" ON "payments"."payment" ("customer_id");--> statement-breakpoint
CREATE INDEX "payments_status_idx" ON "payments"."payment" ("status");--> statement-breakpoint
ALTER TABLE "payments"."payment_history" ADD CONSTRAINT "payment_history_payment_id_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"."payment"("id");