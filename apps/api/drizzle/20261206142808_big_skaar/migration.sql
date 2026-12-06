CREATE SCHEMA "wallet";
--> statement-breakpoint
CREATE TABLE "wallet"."ledger_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"ledger_transaction_id" uuid NOT NULL,
	"wallet_id" uuid NOT NULL,
	"amount" numeric(19,2) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ledger_entries_nonzero_amount_ck" CHECK ("amount" <> 0)
);
--> statement-breakpoint
CREATE TABLE "wallet"."ledger_transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"reference" varchar(200) NOT NULL,
	"description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wallet"."users" (
	"id" text PRIMARY KEY,
	"role" varchar(32) NOT NULL,
	"email" text,
	"name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_role_check" CHECK ("role" IN ('customer', 'agent', 'support', 'admin'))
);
--> statement-breakpoint
CREATE TABLE "wallet"."wallets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "ledger_entries_ledger_transaction_id_idx" ON "wallet"."ledger_entries" ("ledger_transaction_id");--> statement-breakpoint
CREATE INDEX "ledger_entries_wallet_id_idx" ON "wallet"."ledger_entries" ("wallet_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ledger_transactions_reference_uq" ON "wallet"."ledger_transactions" ("reference");--> statement-breakpoint
CREATE UNIQUE INDEX "wallets_user_id_uq" ON "wallet"."wallets" ("user_id");--> statement-breakpoint
ALTER TABLE "wallet"."ledger_entries" ADD CONSTRAINT "ledger_entries_oiiqnilGJ2uj_fkey" FOREIGN KEY ("ledger_transaction_id") REFERENCES "wallet"."ledger_transactions"("id");--> statement-breakpoint
ALTER TABLE "wallet"."ledger_entries" ADD CONSTRAINT "ledger_entries_wallet_id_wallets_id_fkey" FOREIGN KEY ("wallet_id") REFERENCES "wallet"."wallets"("id");--> statement-breakpoint
ALTER TABLE "wallet"."wallets" ADD CONSTRAINT "wallets_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "wallet"."users"("id");--> statement-breakpoint
CREATE FUNCTION "wallet"."reject_ledger_mutation"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
	RAISE EXCEPTION USING
		ERRCODE = '55000',
		MESSAGE = format('%I.%I is append-only; %s is not allowed', TG_TABLE_SCHEMA, TG_TABLE_NAME, TG_OP);
END;
$$;--> statement-breakpoint
CREATE TRIGGER "ledger_transactions_immutable"
BEFORE UPDATE OR DELETE ON "wallet"."ledger_transactions"
FOR EACH ROW EXECUTE FUNCTION "wallet"."reject_ledger_mutation"();--> statement-breakpoint
CREATE TRIGGER "ledger_entries_immutable"
BEFORE UPDATE OR DELETE ON "wallet"."ledger_entries"
FOR EACH ROW EXECUTE FUNCTION "wallet"."reject_ledger_mutation"();--> statement-breakpoint
CREATE FUNCTION "wallet"."assert_ledger_transaction_balanced"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
	transaction_uuid uuid;
	entry_count bigint;
	entry_total numeric;
BEGIN
	IF TG_TABLE_NAME = 'ledger_transactions' THEN
		transaction_uuid := NEW.id;
	ELSE
		transaction_uuid := NEW.ledger_transaction_id;
	END IF;

	SELECT count(*), coalesce(sum("amount"), 0)
	INTO entry_count, entry_total
	FROM "wallet"."ledger_entries"
	WHERE "ledger_transaction_id" = transaction_uuid;

	IF entry_count = 0 OR entry_total <> 0 THEN
		RAISE EXCEPTION USING
			ERRCODE = '23514',
			CONSTRAINT = 'ledger_transactions_zero_sum_ck',
			MESSAGE = format(
				'ledger transaction %s must have at least one entry and sum to zero (entries: %s, total: %s)',
				transaction_uuid,
				entry_count,
				entry_total
			);
	END IF;

	RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "ledger_transactions_zero_sum_ck"
AFTER INSERT ON "wallet"."ledger_transactions"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "wallet"."assert_ledger_transaction_balanced"();--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "ledger_entries_zero_sum_ck"
AFTER INSERT ON "wallet"."ledger_entries"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "wallet"."assert_ledger_transaction_balanced"();