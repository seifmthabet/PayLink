CREATE TABLE "payments"."biller_callback_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"biller_code" varchar(50) NOT NULL,
	"external_reference" varchar(200) NOT NULL,
	"status" varchar(24) NOT NULL,
	"payment_id" uuid NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "payment_biller_callback_identity_uq" ON "payments"."biller_callback_events" ("biller_code","external_reference","status");--> statement-breakpoint
CREATE INDEX "payment_biller_callback_payment_id_idx" ON "payments"."biller_callback_events" ("payment_id");--> statement-breakpoint
ALTER TABLE "payments"."biller_callback_events" ADD CONSTRAINT "biller_callback_events_payment_id_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"."payment"("id");