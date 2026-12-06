DROP INDEX "wallet"."users_email_uq";--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_uq" ON "wallet"."users" (lower("email"));