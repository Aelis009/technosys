CREATE TABLE "subscription_packages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(100) NOT NULL,
	"description" varchar(500) NOT NULL,
	"price_paise" integer NOT NULL,
	"coins" numeric(12, 2) NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subscription_packages_price_check" CHECK ("subscription_packages"."price_paise" >= 100),
	CONSTRAINT "subscription_packages_coins_check" CHECK ("subscription_packages"."coins" > 0)
);
--> statement-breakpoint
CREATE TABLE "subscription_purchases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"technician_id" uuid NOT NULL,
	"package_id" uuid NOT NULL,
	"package_name" varchar(100) NOT NULL,
	"price_paise" integer NOT NULL,
	"coins" numeric(12, 2) NOT NULL,
	"provider_order_id" varchar(64) NOT NULL,
	"provider_payment_id" varchar(64),
	"paid_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subscription_purchases_provider_order_id_unique" UNIQUE("provider_order_id"),
	CONSTRAINT "subscription_purchases_provider_payment_id_unique" UNIQUE("provider_payment_id"),
	CONSTRAINT "subscription_purchases_amount_check" CHECK ("subscription_purchases"."price_paise" >= 100 and "subscription_purchases"."coins" > 0),
	CONSTRAINT "subscription_purchases_payment_check" CHECK (("subscription_purchases"."provider_payment_id" is null) = ("subscription_purchases"."paid_at" is null))
);
--> statement-breakpoint
CREATE TABLE "technician_wallets" (
	"technician_id" uuid PRIMARY KEY NOT NULL,
	"balance" numeric(16, 2) DEFAULT '0.00' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "technician_wallets_balance_check" CHECK ("technician_wallets"."balance" >= 0)
);
--> statement-breakpoint
ALTER TABLE "subscription_purchases" ADD CONSTRAINT "subscription_purchases_technician_id_technician_profiles_id_fk" FOREIGN KEY ("technician_id") REFERENCES "public"."technician_profiles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_purchases" ADD CONSTRAINT "subscription_purchases_package_id_subscription_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "public"."subscription_packages"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "technician_wallets" ADD CONSTRAINT "technician_wallets_technician_id_technician_profiles_id_fk" FOREIGN KEY ("technician_id") REFERENCES "public"."technician_profiles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "subscription_packages_name_unique" ON "subscription_packages" USING btree (lower("name"));--> statement-breakpoint
CREATE INDEX "subscription_purchases_technician_date_idx" ON "subscription_purchases" USING btree ("technician_id","created_at");