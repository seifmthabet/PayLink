CREATE SCHEMA "biller_integration";
--> statement-breakpoint
CREATE TABLE "biller_integration"."netco_batch_items" (
	"reference" varchar(200) PRIMARY KEY,
	"account" varchar(200) NOT NULL,
	"amount" varchar(32) NOT NULL,
	"business_date" date NOT NULL,
	"request_hash" varchar(64) NOT NULL,
	"batch_id" uuid,
	"state" varchar(24) DEFAULT 'QUEUED' NOT NULL,
	"error_code" varchar(100),
	"biller_reference" varchar(200),
	"outcome_applied_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "biller_integration"."netco_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"business_date" date NOT NULL,
	"file_name" varchar(120) NOT NULL,
	"content" text NOT NULL,
	"status" varchar(24) NOT NULL,
	"batch_reference" varchar(120),
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_action_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "netco_batch_items_due_idx" ON "biller_integration"."netco_batch_items" ("business_date","state","batch_id");--> statement-breakpoint
CREATE INDEX "netco_batch_items_pending_outcome_idx" ON "biller_integration"."netco_batch_items" ("outcome_applied_at","state") WHERE "state" IN ('PAID', 'REFUSED');--> statement-breakpoint
CREATE UNIQUE INDEX "netco_batches_business_date_uq" ON "biller_integration"."netco_batches" ("business_date");--> statement-breakpoint
CREATE UNIQUE INDEX "netco_batches_batch_reference_uq" ON "biller_integration"."netco_batches" ("batch_reference") WHERE "batch_reference" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "netco_batches_due_idx" ON "biller_integration"."netco_batches" ("status","next_action_at");--> statement-breakpoint
ALTER TABLE "biller_integration"."netco_batch_items" ADD CONSTRAINT "netco_batch_items_batch_id_netco_batches_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "biller_integration"."netco_batches"("id");