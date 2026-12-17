ALTER TABLE "payments"."payment" ADD COLUMN "failure_code" varchar(64);--> statement-breakpoint
ALTER TABLE "payments"."payment" ADD COLUMN "biller_failure_code" varchar(32);