ALTER TABLE "wallet"."users" ADD CONSTRAINT "users_registered_profile_check" CHECK ("password_hash" IS NULL OR (
        "email" IS NOT NULL AND btrim("email") <> ''
        AND "phone" ~ '^\+[1-9][0-9]{7,14}$'
        AND "unique_identifier" IS NOT NULL
        AND btrim("unique_identifier") <> ''
        AND "name" IS NOT NULL
        AND btrim("name") <> ''
      ));