CREATE TABLE "reconciliation"."reconciliation_differences" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"business_date" date NOT NULL,
	"biller_code" varchar(32) NOT NULL,
	"settlement_file_id" uuid,
	"payment_reference" varchar(200) NOT NULL,
	"difference_type" varchar(32) NOT NULL,
	"pay_link_status" varchar(24),
	"settlement_status" varchar(24),
	"pay_link_amount" numeric(19,2),
	"biller_amount" numeric(19,2),
	"support_flagged" boolean DEFAULT false NOT NULL,
	"failed_but_listed" boolean DEFAULT false NOT NULL,
	"status" varchar(24) DEFAULT 'unreviewed' NOT NULL,
	"notes" text,
	"reviewed_by" varchar(200),
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reconciliation_differences_type_check" CHECK ("difference_type" IN ('STATUS_MISMATCH', 'AMOUNT_MISMATCH', 'MISSING_AT_BILLER', 'MISSING_IN_PAYLINK')),
	CONSTRAINT "reconciliation_differences_status_check" CHECK ("status" IN ('unreviewed', 'reviewed', 'resolved'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "reconciliation_differences_date_biller_ref_uq" ON "reconciliation"."reconciliation_differences" ("business_date","biller_code","payment_reference");--> statement-breakpoint
CREATE INDEX "reconciliation_differences_status_created_idx" ON "reconciliation"."reconciliation_differences" ("status","created_at");--> statement-breakpoint
CREATE INDEX "reconciliation_differences_date_biller_idx" ON "reconciliation"."reconciliation_differences" ("business_date","biller_code");--> statement-breakpoint
ALTER TABLE "reconciliation"."reconciliation_differences" ADD CONSTRAINT "reconciliation_differences_UQ0hVW0TfqUv_fkey" FOREIGN KEY ("settlement_file_id") REFERENCES "reconciliation"."settlement_files"("id") ON DELETE SET NULL;