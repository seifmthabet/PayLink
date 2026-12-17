ALTER TABLE "payments"."payment" ADD COLUMN "paying_account_id" text;--> statement-breakpoint
UPDATE "payments"."payment" SET "paying_account_id" = "customer_id" WHERE "paying_account_id" IS NULL;--> statement-breakpoint
ALTER TABLE "payments"."payment" ALTER COLUMN "paying_account_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "payments"."payment" ADD COLUMN "paying_wallet_id" uuid;--> statement-breakpoint
CREATE INDEX "payments_paying_account_status_updated_idx" ON "payments"."payment" ("paying_account_id","status","updated_at");--> statement-breakpoint
ALTER TABLE "payments"."payment" ADD CONSTRAINT "payments_paying_account_id_account_id_fkey" FOREIGN KEY ("paying_account_id") REFERENCES "accounts"."account"("id");--> statement-breakpoint
ALTER TABLE "payments"."payment" ADD CONSTRAINT "payments_paying_wallet_id_wallets_id_fkey" FOREIGN KEY ("paying_wallet_id") REFERENCES "wallet"."wallets"("id");
