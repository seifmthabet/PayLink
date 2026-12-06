ALTER TABLE "wallet"."wallets" ADD COLUMN "system_key" text;--> statement-breakpoint
ALTER TABLE "wallet"."wallets" ALTER COLUMN "account_id" DROP NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "wallets_system_key_uq" ON "wallet"."wallets" ("system_key") WHERE "system_key" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "wallet"."wallets" ADD CONSTRAINT "wallets_owner_ck" CHECK (("account_id" IS NOT NULL AND "system_key" IS NULL) OR ("account_id" IS NULL AND "system_key" IS NOT NULL));