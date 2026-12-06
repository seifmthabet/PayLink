CREATE SCHEMA "accounts";
--> statement-breakpoint
CREATE SCHEMA "audit";
--> statement-breakpoint
CREATE TABLE "accounts"."account" (
	"id" text PRIMARY KEY,
	"role" varchar(32) NOT NULL,
	"name" text,
	"email" text,
	"phone" varchar(32),
	"identifier" varchar(64),
	"password_hash" text,
	"status" varchar(16) DEFAULT 'active' NOT NULL,
	"verification_level" varchar(16) DEFAULT 'basic' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "accounts_role_check" CHECK ("role" IN ('customer', 'agent', 'support', 'admin')),
	CONSTRAINT "accounts_status_check" CHECK ("status" IN ('active', 'blocked')),
	CONSTRAINT "accounts_verification_level_check" CHECK ("verification_level" IN ('basic', 'verified'))
);
--> statement-breakpoint
CREATE TABLE "audit"."audit_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"action" varchar(100) NOT NULL,
	"entity_type" varchar(50) NOT NULL,
	"entity_id" text NOT NULL,
	"actor_id" varchar(200),
	"details" jsonb DEFAULT '{}' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- Data migration: carry the legacy account rows over before the table is
-- dropped. Migrated accounts keep their id (the JWT `sub`) and get the
-- defaults `status = 'active'` and `verification_level = 'basic'`.
INSERT INTO "accounts"."account" ("id", "role", "name", "email", "created_at")
SELECT "id", "role", "name", "email", "created_at" FROM "wallet"."users";
--> statement-breakpoint
ALTER TABLE "wallet"."wallets" DROP CONSTRAINT "wallets_user_id_users_id_fkey";
--> statement-breakpoint
ALTER TABLE "wallet"."wallets" RENAME COLUMN "user_id" TO "account_id";
--> statement-breakpoint
ALTER INDEX "wallet"."wallets_user_id_uq" RENAME TO "wallets_account_id_uq";
--> statement-breakpoint
-- Cross-schema FK lives only in reviewed SQL; the wallets Drizzle schema keeps
-- `account_id` as a plain text column so it never imports the accounts schema.
ALTER TABLE "wallet"."wallets" ADD CONSTRAINT "wallets_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"."account"("id");
--> statement-breakpoint
DROP TABLE "wallet"."users";
--> statement-breakpoint
ALTER TABLE "wallet"."wallets" ADD COLUMN "wallet_type" varchar(20) DEFAULT 'CUSTOMER' NOT NULL;
--> statement-breakpoint
ALTER TABLE "wallet"."wallets" ADD COLUMN "currency" char(3) DEFAULT 'EGP' NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX "accounts_identifier_uq" ON "accounts"."account" ("identifier") WHERE "identifier" IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX "accounts_phone_uq" ON "accounts"."account" ("phone") WHERE "phone" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX "accounts_role_status_idx" ON "accounts"."account" ("role","status");
--> statement-breakpoint
CREATE INDEX "accounts_verification_level_idx" ON "accounts"."account" ("verification_level");
--> statement-breakpoint
CREATE INDEX "audit_log_entity_idx" ON "audit"."audit_log" ("entity_type","entity_id");
--> statement-breakpoint
CREATE INDEX "audit_log_action_idx" ON "audit"."audit_log" ("action");
--> statement-breakpoint
CREATE INDEX "audit_log_created_at_idx" ON "audit"."audit_log" ("created_at");
--> statement-breakpoint
ALTER TABLE "wallet"."wallets" ADD CONSTRAINT "wallets_wallet_type_check" CHECK ("wallet_type" IN ('CUSTOMER', 'AGENT', 'PLATFORM_FEE', 'BILLER_CLEARING'));
--> statement-breakpoint
ALTER TABLE "wallet"."wallets" ADD CONSTRAINT "wallets_currency_check" CHECK ("currency" ~ '^[A-Z]{3}$');
--> statement-breakpoint
-- The audit trail is append-only from day one, using the same SQLSTATE 55000
-- pattern as the ledger triggers.
CREATE FUNCTION "audit"."reject_audit_mutation"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
	RAISE EXCEPTION USING
		ERRCODE = '55000',
		MESSAGE = format('%I.%I is append-only; %s is not allowed', TG_TABLE_SCHEMA, TG_TABLE_NAME, TG_OP);
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "audit_log_immutable"
BEFORE UPDATE OR DELETE ON "audit"."audit_log"
FOR EACH ROW EXECUTE FUNCTION "audit"."reject_audit_mutation"();
