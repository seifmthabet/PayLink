CREATE TABLE "accounts"."agent_customer_associations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"agent_id" text NOT NULL,
	"customer_id" text NOT NULL,
	"status" varchar(16) DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "accounts_agent_customer_distinct_ck" CHECK ("agent_id" <> "customer_id"),
	CONSTRAINT "accounts_agent_customer_status_check" CHECK ("status" IN ('active', 'revoked'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "accounts_agent_customer_uq" ON "accounts"."agent_customer_associations" ("agent_id","customer_id");--> statement-breakpoint
CREATE INDEX "accounts_agent_customer_customer_idx" ON "accounts"."agent_customer_associations" ("customer_id");--> statement-breakpoint
ALTER TABLE "accounts"."agent_customer_associations" ADD CONSTRAINT "agent_customer_associations_agent_id_account_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "accounts"."account"("id");--> statement-breakpoint
ALTER TABLE "accounts"."agent_customer_associations" ADD CONSTRAINT "agent_customer_associations_customer_id_account_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "accounts"."account"("id");