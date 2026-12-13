CREATE SCHEMA "reconciliation";
--> statement-breakpoint
CREATE TABLE "reconciliation"."reconciliation_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"settlement_file_id" uuid NOT NULL,
	"reference" varchar(200) NOT NULL,
	"biller_reference" varchar(200),
	"account_reference" varchar(200) NOT NULL,
	"amount" numeric(19,2) NOT NULL,
	"status" varchar(24) NOT NULL,
	"settled_at" timestamp with time zone NOT NULL,
	CONSTRAINT "reconciliation_items_status_check" CHECK ("status" IN ('PAID', 'REFUSED')),
	CONSTRAINT "reconciliation_items_amount_positive_ck" CHECK ("amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "reconciliation"."settlement_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"biller_code" varchar(32) NOT NULL,
	"business_date" date NOT NULL,
	"file_name" varchar(255) NOT NULL,
	"sha256" varchar(64) NOT NULL,
	"content" text NOT NULL,
	"item_count" integer NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "settlement_files_biller_code_check" CHECK ("biller_code" IN ('ELECTROCO', 'AQUACO', 'TOPUPNET', 'NETCO')),
	CONSTRAINT "settlement_files_item_count_check" CHECK ("item_count" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "reconciliation_items_file_reference_uq" ON "reconciliation"."reconciliation_items" ("settlement_file_id","reference");--> statement-breakpoint
CREATE INDEX "reconciliation_items_reference_idx" ON "reconciliation"."reconciliation_items" ("reference");--> statement-breakpoint
CREATE UNIQUE INDEX "settlement_files_identity_uq" ON "reconciliation"."settlement_files" ("biller_code","business_date","sha256");--> statement-breakpoint
CREATE INDEX "settlement_files_business_date_idx" ON "reconciliation"."settlement_files" ("business_date","biller_code");--> statement-breakpoint
ALTER TABLE "reconciliation"."reconciliation_items" ADD CONSTRAINT "reconciliation_items_BfreBQMO89hd_fkey" FOREIGN KEY ("settlement_file_id") REFERENCES "reconciliation"."settlement_files"("id") ON DELETE CASCADE;