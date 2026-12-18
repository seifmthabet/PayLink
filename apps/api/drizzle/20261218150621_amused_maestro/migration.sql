ALTER TABLE "catalog"."biller_services" ADD COLUMN "amount_mode" varchar(8) DEFAULT 'fixed' NOT NULL;--> statement-breakpoint
ALTER TABLE "catalog"."billers" ADD COLUMN "description" varchar(500) DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "catalog"."input_fields" ADD COLUMN "type" varchar(16) DEFAULT 'string' NOT NULL;--> statement-breakpoint
ALTER TABLE "catalog"."input_fields" ADD COLUMN "min_length" integer;--> statement-breakpoint
ALTER TABLE "catalog"."input_fields" ADD COLUMN "max_length" integer;--> statement-breakpoint
ALTER TABLE "catalog"."biller_services" ADD CONSTRAINT "biller_services_amount_mode_check" CHECK ("amount_mode" IN ('fixed', 'open'));--> statement-breakpoint
ALTER TABLE "catalog"."input_fields" ADD CONSTRAINT "input_fields_type_check" CHECK ("type" IN ('string', 'number'));--> statement-breakpoint
ALTER TABLE "catalog"."input_fields" ADD CONSTRAINT "input_fields_length_range_check" CHECK (("min_length" IS NULL OR "min_length" > 0) AND ("max_length" IS NULL OR "max_length" > 0) AND ("min_length" IS NULL OR "max_length" IS NULL OR "min_length" <= "max_length"));