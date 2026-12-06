CREATE TABLE "wallet"."holds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"wallet_id" uuid NOT NULL,
	"payment_id" uuid NOT NULL,
	"amount" numeric(19,2) NOT NULL,
	"status" varchar(16) DEFAULT 'ACTIVE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"captured_at" timestamp with time zone,
	"released_at" timestamp with time zone,
	CONSTRAINT "holds_amount_positive_ck" CHECK ("amount" > 0),
	CONSTRAINT "holds_status_check" CHECK ("status" IN ('ACTIVE', 'CAPTURED', 'RELEASED')),
	CONSTRAINT "holds_status_timestamps_ck" CHECK (("status" = 'ACTIVE' AND "captured_at" IS NULL AND "released_at" IS NULL) OR ("status" = 'CAPTURED' AND "captured_at" IS NOT NULL AND "released_at" IS NULL) OR ("status" = 'RELEASED' AND "released_at" IS NOT NULL AND "captured_at" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "wallet"."ledger_entries" ADD COLUMN "bucket" varchar(16) DEFAULT 'AVAILABLE' NOT NULL;--> statement-breakpoint
ALTER TABLE "wallet"."ledger_entries" ADD COLUMN "entry_type" varchar(32) DEFAULT 'ADJUSTMENT' NOT NULL;--> statement-breakpoint
ALTER TABLE "wallet"."ledger_entries" ADD COLUMN "hold_id" uuid;--> statement-breakpoint
ALTER TABLE "wallet"."ledger_entries" ADD COLUMN "payment_id" uuid;--> statement-breakpoint
CREATE INDEX "ledger_entries_wallet_bucket_idx" ON "wallet"."ledger_entries" ("wallet_id","bucket");--> statement-breakpoint
CREATE INDEX "ledger_entries_payment_id_idx" ON "wallet"."ledger_entries" ("payment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "holds_payment_id_uq" ON "wallet"."holds" ("payment_id");--> statement-breakpoint
CREATE INDEX "holds_wallet_status_idx" ON "wallet"."holds" ("wallet_id","status");--> statement-breakpoint
ALTER TABLE "wallet"."holds" ADD CONSTRAINT "holds_wallet_id_wallets_id_fkey" FOREIGN KEY ("wallet_id") REFERENCES "wallet"."wallets"("id");--> statement-breakpoint
ALTER TABLE "wallet"."ledger_entries" ADD CONSTRAINT "ledger_entries_bucket_check" CHECK ("bucket" IN ('AVAILABLE', 'HELD'));--> statement-breakpoint
ALTER TABLE "wallet"."ledger_entries" ADD CONSTRAINT "ledger_entries_entry_type_check" CHECK ("entry_type" IN ('TOPUP', 'HOLD', 'HOLD_RELEASE', 'CHARGE', 'FEE_INCOME', 'COMMISSION', 'REFUND', 'ADJUSTMENT'));