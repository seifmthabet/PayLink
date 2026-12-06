ALTER TABLE "wallet"."account_audit_events" ADD CONSTRAINT "account_audit_events_target_required_ck" CHECK ("action" NOT IN ('account.registered', 'wallet.created', 'account.verification.upgraded')
        OR "target_user_id" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "wallet"."account_audit_events" ADD CONSTRAINT "account_audit_events_actor_required_ck" CHECK ("action" NOT IN ('account.verification.upgraded', 'transaction_limits.updated')
        OR "actor_user_id" IS NOT NULL);