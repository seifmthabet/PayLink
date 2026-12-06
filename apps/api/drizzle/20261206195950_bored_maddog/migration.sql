-- Roll back with a compensating migration; never drop the audit or wallet invariants.
CREATE TABLE "wallet"."account_audit_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"action" varchar(100) NOT NULL,
	"actor_user_id" text,
	"target_user_id" text,
	"previous_state" jsonb,
	"new_state" jsonb,
	"metadata" jsonb DEFAULT '{}' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wallet"."payment_limit_transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"user_id" text NOT NULL,
	"reference" varchar(200) NOT NULL,
	"amount" numeric(19,2) NOT NULL,
	"status" varchar(20) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_limit_transactions_positive_amount_ck" CHECK ("amount" > 0),
	CONSTRAINT "payment_limit_transactions_status_ck" CHECK ("status" IN ('INITIATED', 'FUNDS_HELD', 'SENT_TO_BILLER', 'UNKNOWN', 'COMPLETED', 'REJECTED', 'FAILED', 'REFUNDED'))
);
--> statement-breakpoint
CREATE TABLE "wallet"."transaction_limit_settings" (
	"id" integer PRIMARY KEY DEFAULT 1,
	"basic_max_transaction_amount" numeric(19,2) NOT NULL,
	"basic_max_daily_amount" numeric(19,2) NOT NULL,
	"basic_max_daily_count" integer NOT NULL,
	"verified_max_transaction_amount" numeric(19,2) NOT NULL,
	"verified_max_daily_amount" numeric(19,2) NOT NULL,
	"verified_max_daily_count" integer NOT NULL,
	"updated_by" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "transaction_limit_settings_singleton_ck" CHECK ("id" = 1),
	CONSTRAINT "transaction_limit_settings_positive_ck" CHECK ("basic_max_transaction_amount" > 0
        AND "basic_max_daily_amount" > 0
        AND "basic_max_daily_count" > 0
        AND "verified_max_transaction_amount" > 0
        AND "verified_max_daily_amount" > 0
        AND "verified_max_daily_count" > 0)
);
--> statement-breakpoint
ALTER TABLE "wallet"."users" ADD COLUMN "verification_status" varchar(16) DEFAULT 'BASIC' NOT NULL;--> statement-breakpoint
ALTER TABLE "wallet"."users" ADD COLUMN "phone" text;--> statement-breakpoint
ALTER TABLE "wallet"."users" ADD COLUMN "unique_identifier" text;--> statement-breakpoint
ALTER TABLE "wallet"."users" ADD COLUMN "password_hash" text;--> statement-breakpoint
CREATE INDEX "account_audit_events_target_user_id_idx" ON "wallet"."account_audit_events" ("target_user_id");--> statement-breakpoint
CREATE INDEX "account_audit_events_actor_user_id_idx" ON "wallet"."account_audit_events" ("actor_user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_limit_transactions_reference_uq" ON "wallet"."payment_limit_transactions" ("reference");--> statement-breakpoint
CREATE INDEX "payment_limit_transactions_user_day_idx" ON "wallet"."payment_limit_transactions" ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_uq" ON "wallet"."users" ("email");--> statement-breakpoint
CREATE UNIQUE INDEX "users_phone_uq" ON "wallet"."users" ("phone");--> statement-breakpoint
CREATE UNIQUE INDEX "users_unique_identifier_uq" ON "wallet"."users" ("unique_identifier");--> statement-breakpoint
ALTER TABLE "wallet"."account_audit_events" ADD CONSTRAINT "account_audit_events_actor_user_id_users_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "wallet"."users"("id");--> statement-breakpoint
ALTER TABLE "wallet"."account_audit_events" ADD CONSTRAINT "account_audit_events_target_user_id_users_id_fkey" FOREIGN KEY ("target_user_id") REFERENCES "wallet"."users"("id");--> statement-breakpoint
ALTER TABLE "wallet"."payment_limit_transactions" ADD CONSTRAINT "payment_limit_transactions_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "wallet"."users"("id");--> statement-breakpoint
ALTER TABLE "wallet"."transaction_limit_settings" ADD CONSTRAINT "transaction_limit_settings_updated_by_users_id_fkey" FOREIGN KEY ("updated_by") REFERENCES "wallet"."users"("id");--> statement-breakpoint
ALTER TABLE "wallet"."users" ADD CONSTRAINT "users_verification_status_check" CHECK ("verification_status" IN ('BASIC', 'VERIFIED'));
--> statement-breakpoint
CREATE FUNCTION "wallet"."reject_account_audit_mutation"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
	RAISE EXCEPTION USING
		ERRCODE = '55000',
		MESSAGE = 'wallet.account_audit_events is append-only; UPDATE and DELETE are not allowed';
END;
$$;--> statement-breakpoint
CREATE TRIGGER "account_audit_events_immutable"
BEFORE UPDATE OR DELETE ON "wallet"."account_audit_events"
FOR EACH ROW EXECUTE FUNCTION "wallet"."reject_account_audit_mutation"();--> statement-breakpoint
CREATE FUNCTION "wallet"."assert_user_has_exactly_one_wallet"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
	affected_user_id text;
	affected_user_ids text[];
	wallet_count bigint;
BEGIN
	IF TG_TABLE_NAME = 'users' THEN
		affected_user_ids := ARRAY[NEW.id];
	ELSIF TG_OP = 'DELETE' THEN
		affected_user_ids := ARRAY[OLD.user_id];
	ELSIF TG_OP = 'UPDATE' THEN
		affected_user_ids := ARRAY[OLD.user_id, NEW.user_id];
	ELSE
		affected_user_ids := ARRAY[NEW.user_id];
	END IF;

	FOREACH affected_user_id IN ARRAY affected_user_ids LOOP
		IF EXISTS (
			SELECT 1 FROM "wallet"."users" WHERE "id" = affected_user_id
		) THEN
			SELECT count(*)
			INTO wallet_count
			FROM "wallet"."wallets"
			WHERE "user_id" = affected_user_id;

			IF wallet_count <> 1 THEN
				RAISE EXCEPTION USING
					ERRCODE = '23514',
					CONSTRAINT = 'users_exactly_one_wallet_ck',
					MESSAGE = format(
						'user %s must have exactly one wallet (found %s)',
						affected_user_id,
						wallet_count
					);
			END IF;
		END IF;
	END LOOP;

	RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "users_exactly_one_wallet_ck"
AFTER INSERT ON "wallet"."users"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "wallet"."assert_user_has_exactly_one_wallet"();--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "wallets_exactly_one_user_wallet_ck"
AFTER INSERT OR UPDATE OR DELETE ON "wallet"."wallets"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "wallet"."assert_user_has_exactly_one_wallet"();