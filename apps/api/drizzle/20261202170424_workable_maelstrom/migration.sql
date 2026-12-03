CREATE SCHEMA "catalog";
--> statement-breakpoint
CREATE TYPE "catalog"."biller_protocol" AS ENUM('REST_JSON', 'SOAP_XML', 'ASYNC_JSON', 'BATCH_CSV');--> statement-breakpoint
CREATE TYPE "catalog"."service_category" AS ENUM('ELECTRICITY', 'WATER', 'MOBILE', 'INTERNET');--> statement-breakpoint
CREATE TABLE "catalog"."biller_services" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"biller_id" uuid NOT NULL,
	"name" varchar(200) NOT NULL,
	"category" "catalog"."service_category" NOT NULL,
	"min_amount" numeric(19,2) NOT NULL,
	"max_amount" numeric(19,2) NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "biller_services_biller_id_name_key" UNIQUE("biller_id","name"),
	CONSTRAINT "biller_services_amount_range" CHECK ("min_amount" > 0 AND "min_amount" <= "max_amount")
);
--> statement-breakpoint
CREATE TABLE "catalog"."billers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"code" varchar(50) NOT NULL UNIQUE,
	"name" varchar(200) NOT NULL,
	"protocol" "catalog"."biller_protocol" NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "catalog"."input_fields" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"service_id" uuid NOT NULL,
	"name" varchar(50) NOT NULL,
	"label" varchar(200) NOT NULL,
	"validation_regex" varchar(500) NOT NULL,
	"is_required" boolean DEFAULT true NOT NULL,
	CONSTRAINT "input_fields_service_id_name_key" UNIQUE("service_id","name")
);
--> statement-breakpoint
ALTER TABLE "catalog"."biller_services" ADD CONSTRAINT "biller_services_biller_id_billers_id_fkey" FOREIGN KEY ("biller_id") REFERENCES "catalog"."billers"("id");--> statement-breakpoint
ALTER TABLE "catalog"."input_fields" ADD CONSTRAINT "input_fields_service_id_biller_services_id_fkey" FOREIGN KEY ("service_id") REFERENCES "catalog"."biller_services"("id");