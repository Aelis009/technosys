CREATE TYPE "public"."account_type" AS ENUM('customer', 'technician', 'admin');--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "account_type" "account_type";--> statement-breakpoint
DO $$
DECLARE invalid_count integer;
BEGIN
  SELECT count(*) INTO invalid_count FROM (
    SELECT u.id
    FROM users u
    LEFT JOIN user_roles ur ON ur.user_id = u.id
    LEFT JOIN roles r ON r.id = ur.role_id AND r.name IN ('customer', 'technician', 'admin')
    GROUP BY u.id
    HAVING count(DISTINCT r.name) <> 1
  ) invalid;
  IF invalid_count > 0 THEN
    RAISE EXCEPTION 'Account type backfill stopped: % user(s) have missing or conflicting customer/technician/admin roles. Resolve roles before retrying.', invalid_count;
  END IF;
END $$;--> statement-breakpoint
UPDATE users u SET account_type = r.name::account_type
FROM user_roles ur JOIN roles r ON r.id = ur.role_id
WHERE ur.user_id = u.id AND r.name IN ('customer', 'technician', 'admin');--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "account_type" SET NOT NULL;--> statement-breakpoint
DROP INDEX "users_mobile_unique";--> statement-breakpoint
CREATE UNIQUE INDEX "users_mobile_account_type_unique" ON "users" USING btree ("mobile","account_type") WHERE "users"."mobile" IS NOT NULL;
