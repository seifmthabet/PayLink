CREATE SCHEMA "settings";
--> statement-breakpoint
CREATE TABLE "settings"."setting" (
	"key" text PRIMARY KEY,
	"value" text NOT NULL,
	"type" varchar(16) NOT NULL,
	"description" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text,
	CONSTRAINT "settings_type_check" CHECK ("type" IN ('string', 'number', 'integer', 'boolean'))
);
--> statement-breakpoint
INSERT INTO "settings"."setting" ("key", "value", "type", "description")
VALUES
	('fraud.basic_daily_limit', '5000.00', 'string', 'Basic account daily payment limit'),
	('fraud.verified_daily_limit', '30000.00', 'string', 'Verified account daily payment limit'),
	('fraud.minimum_payment_amount', '5.00', 'string', 'Minimum payment amount'),
	('fraud.maximum_payment_amount', '10000.00', 'string', 'Maximum payment amount');
