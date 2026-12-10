CREATE SCHEMA "fees";
--> statement-breakpoint
CREATE TABLE "fees"."fee_policies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"biller_id" uuid,
	"category" varchar(20),
	"strategy_type" varchar(20) NOT NULL,
	"config" jsonb NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fees_policy_target_ck" CHECK (("biller_id" IS NOT NULL AND "category" IS NULL) OR ("biller_id" IS NULL AND "category" IS NOT NULL)),
	CONSTRAINT "fees_policy_strategy_ck" CHECK ("strategy_type" IN ('FIXED', 'PERCENTAGE', 'TIERED'))
);
--> statement-breakpoint
CREATE TABLE "fees"."fee_promotions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"biller_id" uuid NOT NULL,
	"start_date" timestamp with time zone NOT NULL,
	"end_date" timestamp with time zone NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fees_promotion_interval_ck" CHECK ("start_date" < "end_date")
);
--> statement-breakpoint
INSERT INTO "fees"."fee_policies"
	("id", "biller_id", "category", "strategy_type", "config", "is_active")
VALUES
	('10000000-0000-4000-8000-000000000001', NULL, 'ELECTRICITY', 'FIXED', '{"fee":"2.50"}'::jsonb, true),
	('10000000-0000-4000-8000-000000000002', NULL, 'WATER', 'FIXED', '{"fee":"2.50"}'::jsonb, true),
	('10000000-0000-4000-8000-000000000003', NULL, 'MOBILE', 'PERCENTAGE', '{"percentage":"0.015","minimumFee":"1.00"}'::jsonb, true),
	('10000000-0000-4000-8000-000000000004', NULL, 'INTERNET', 'TIERED', '{"tiers":[{"upTo":"200.00","fee":"2.00"},{"upTo":null,"fee":"4.00"}]}'::jsonb, true)
ON CONFLICT ("id") DO NOTHING;
