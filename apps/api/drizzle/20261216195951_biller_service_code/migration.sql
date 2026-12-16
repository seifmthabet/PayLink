ALTER TABLE "catalog"."biller_services" ADD COLUMN "code" varchar(50);--> statement-breakpoint
UPDATE "catalog"."biller_services" SET "code" = 'svc_' || replace("id"::text, '-', '');--> statement-breakpoint
ALTER TABLE "catalog"."biller_services" ALTER COLUMN "code" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "catalog"."biller_services" ADD CONSTRAINT "biller_services_biller_id_code_key" UNIQUE("biller_id","code");
