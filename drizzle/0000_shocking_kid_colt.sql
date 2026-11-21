CREATE TABLE "categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "categories_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "customers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"phone" text NOT NULL,
	"email" text,
	"address" text NOT NULL,
	"identity_number" text,
	"emergency_contact" text,
	"status" text DEFAULT 'Aktif' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customers_code_unique" UNIQUE("code"),
	CONSTRAINT "customers_identity_number_unique" UNIQUE("identity_number"),
	CONSTRAINT "customers_status_check" CHECK ("customers"."status" in ('Aktif', 'Diblokir'))
);
--> statement-breakpoint
CREATE TABLE "inventory_movements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"variant_id" uuid NOT NULL,
	"unit_id" uuid,
	"quantity" integer NOT NULL,
	"type" text NOT NULL,
	"reason" text NOT NULL,
	"source_type" text,
	"source_id" text,
	"actor_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inventory_movements_quantity_check" CHECK ("inventory_movements"."quantity" <> 0)
);
--> statement-breakpoint
CREATE TABLE "inventory_units" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"variant_id" uuid NOT NULL,
	"code" text NOT NULL,
	"condition" text DEFAULT 'Baik' NOT NULL,
	"location" text NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inventory_units_code_unique" UNIQUE("code"),
	CONSTRAINT "inventory_units_condition_check" CHECK ("inventory_units"."condition" in ('Baik', 'Perlu pemeriksaan', 'Rusak', 'Hilang'))
);
--> statement-breakpoint
CREATE TABLE "maintenance_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"unit_id" uuid,
	"variant_id" uuid NOT NULL,
	"source_return_id" uuid,
	"quantity" integer DEFAULT 1 NOT NULL,
	"status" text DEFAULT 'Menunggu pemeriksaan' NOT NULL,
	"damage_level" text NOT NULL,
	"issue" text NOT NULL,
	"source" text NOT NULL,
	"location" text NOT NULL,
	"assignee" text DEFAULT 'Belum ditentukan' NOT NULL,
	"estimated_cost" integer DEFAULT 0 NOT NULL,
	"actual_cost" integer DEFAULT 0 NOT NULL,
	"actions" text DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"reported_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"created_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "maintenance_quantity_check" CHECK ("maintenance_records"."quantity" > 0),
	CONSTRAINT "maintenance_costs_check" CHECK ("maintenance_records"."estimated_cost" >= 0 and "maintenance_records"."actual_cost" >= 0),
	CONSTRAINT "maintenance_damage_check" CHECK ("maintenance_records"."damage_level" in ('Ringan', 'Sedang', 'Berat')),
	CONSTRAINT "maintenance_status_check" CHECK ("maintenance_records"."status" in ('Menunggu pemeriksaan', 'Menunggu perbaikan', 'Sedang dikerjakan', 'Selesai', 'Tidak dapat diperbaiki'))
);
--> statement-breakpoint
CREATE TABLE "payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"transaction_id" uuid,
	"reservation_id" uuid,
	"amount" integer NOT NULL,
	"method" text NOT NULL,
	"kind" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"actor_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payments_amount_check" CHECK ("payments"."amount" > 0),
	CONSTRAINT "payments_kind_check" CHECK ("payments"."kind" in ('rental', 'deposit', 'refund', 'charge', 'adjustment')),
	CONSTRAINT "payments_owner_check" CHECK (num_nonnulls("payments"."transaction_id", "payments"."reservation_id") = 1)
);
--> statement-breakpoint
CREATE TABLE "product_variants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" uuid NOT NULL,
	"sku" text NOT NULL,
	"name" text NOT NULL,
	"package_price" integer NOT NULL,
	"extra_daily_price" integer NOT NULL,
	"low_stock_threshold" integer DEFAULT 2 NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_variants_sku_unique" UNIQUE("sku"),
	CONSTRAINT "product_variants_package_price_check" CHECK ("product_variants"."package_price" >= 0),
	CONSTRAINT "product_variants_extra_price_check" CHECK ("product_variants"."extra_daily_price" >= 0),
	CONSTRAINT "product_variants_threshold_check" CHECK ("product_variants"."low_stock_threshold" >= 0)
);
--> statement-breakpoint
CREATE TABLE "products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"category_id" uuid NOT NULL,
	"name" text NOT NULL,
	"sku" text NOT NULL,
	"brand" text,
	"description" text,
	"icon" text DEFAULT 'box' NOT NULL,
	"tracking_mode" text NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "products_sku_unique" UNIQUE("sku"),
	CONSTRAINT "products_tracking_mode_check" CHECK ("products"."tracking_mode" in ('quantity', 'unit'))
);
--> statement-breakpoint
CREATE TABLE "rental_item_units" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"rental_item_id" uuid NOT NULL,
	"unit_id" uuid NOT NULL,
	CONSTRAINT "rental_item_units_item_unit_unique" UNIQUE("rental_item_id","unit_id")
);
--> statement-breakpoint
CREATE TABLE "rental_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"transaction_id" uuid NOT NULL,
	"variant_id" uuid NOT NULL,
	"product_name" text NOT NULL,
	"variant_name" text NOT NULL,
	"quantity" integer NOT NULL,
	"package_price" integer NOT NULL,
	"extra_daily_price" integer NOT NULL,
	CONSTRAINT "rental_items_transaction_variant_unique" UNIQUE("transaction_id","variant_id"),
	CONSTRAINT "rental_items_quantity_check" CHECK ("rental_items"."quantity" > 0),
	CONSTRAINT "rental_items_prices_check" CHECK ("rental_items"."package_price" >= 0 and "rental_items"."extra_daily_price" >= 0)
);
--> statement-breakpoint
CREATE TABLE "rental_transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"customer_id" uuid NOT NULL,
	"source_reservation_id" uuid,
	"start_date" date NOT NULL,
	"return_date" date NOT NULL,
	"status" text DEFAULT 'Reservasi' NOT NULL,
	"payment_method" text DEFAULT '-' NOT NULL,
	"discount" integer DEFAULT 0 NOT NULL,
	"deposit" integer DEFAULT 0 NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"completed_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rental_transactions_code_unique" UNIQUE("code"),
	CONSTRAINT "rental_transactions_source_reservation_id_unique" UNIQUE("source_reservation_id"),
	CONSTRAINT "rental_transactions_dates_check" CHECK ("rental_transactions"."return_date" >= "rental_transactions"."start_date"),
	CONSTRAINT "rental_transactions_money_check" CHECK ("rental_transactions"."discount" >= 0 and "rental_transactions"."deposit" >= 0),
	CONSTRAINT "rental_transactions_status_check" CHECK ("rental_transactions"."status" in ('Reservasi', 'Siap diambil', 'Sedang disewa', 'Selesai', 'Dibatalkan'))
);
--> statement-breakpoint
CREATE TABLE "reservation_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reservation_id" uuid NOT NULL,
	"variant_id" uuid NOT NULL,
	"quantity" integer NOT NULL,
	"product_name" text NOT NULL,
	"variant_name" text NOT NULL,
	"package_price" integer NOT NULL,
	"extra_daily_price" integer NOT NULL,
	CONSTRAINT "reservation_items_reservation_variant_unique" UNIQUE("reservation_id","variant_id"),
	CONSTRAINT "reservation_items_quantity_check" CHECK ("reservation_items"."quantity" > 0),
	CONSTRAINT "reservation_items_prices_check" CHECK ("reservation_items"."package_price" >= 0 and "reservation_items"."extra_daily_price" >= 0)
);
--> statement-breakpoint
CREATE TABLE "reservations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"customer_id" uuid NOT NULL,
	"start_date" date NOT NULL,
	"return_date" date NOT NULL,
	"pickup_time" time NOT NULL,
	"status" text DEFAULT 'Draft' NOT NULL,
	"deposit" integer DEFAULT 0 NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"converted_transaction_id" uuid,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reservations_code_unique" UNIQUE("code"),
	CONSTRAINT "reservations_dates_check" CHECK ("reservations"."return_date" >= "reservations"."start_date"),
	CONSTRAINT "reservations_deposit_check" CHECK ("reservations"."deposit" >= 0),
	CONSTRAINT "reservations_status_check" CHECK ("reservations"."status" in ('Draft', 'Dikonfirmasi', 'Siap diambil', 'Dikonversi', 'Dibatalkan'))
);
--> statement-breakpoint
CREATE TABLE "return_inspections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"return_id" uuid NOT NULL,
	"rental_item_id" uuid NOT NULL,
	"unit_id" uuid,
	"condition" text NOT NULL,
	"quantity" integer NOT NULL,
	"damage_fee" integer DEFAULT 0 NOT NULL,
	"lost_fee" integer DEFAULT 0 NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"inspected" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "return_inspections_quantity_check" CHECK ("return_inspections"."quantity" > 0),
	CONSTRAINT "return_inspections_fees_check" CHECK ("return_inspections"."damage_fee" >= 0 and "return_inspections"."lost_fee" >= 0),
	CONSTRAINT "return_inspections_condition_check" CHECK ("return_inspections"."condition" in ('Baik', 'Perlu dibersihkan', 'Rusak ringan', 'Rusak berat', 'Hilang'))
);
--> statement-breakpoint
CREATE TABLE "returns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"transaction_id" uuid NOT NULL,
	"status" text DEFAULT 'Menunggu' NOT NULL,
	"actual_return_date" date,
	"manual_fee" integer DEFAULT 0 NOT NULL,
	"manual_fee_reason" text,
	"notes" text DEFAULT '' NOT NULL,
	"completed_at" timestamp with time zone,
	"completed_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "returns_transaction_id_unique" UNIQUE("transaction_id"),
	CONSTRAINT "returns_manual_fee_check" CHECK ("returns"."manual_fee" >= 0),
	CONSTRAINT "returns_status_check" CHECK ("returns"."status" in ('Menunggu', 'Selesai'))
);
--> statement-breakpoint
CREATE TABLE "account" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp,
	"refresh_token_expires_at" timestamp,
	"scope" text,
	"password" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_variant_id_product_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."product_variants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_unit_id_inventory_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."inventory_units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_units" ADD CONSTRAINT "inventory_units_variant_id_product_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."product_variants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "maintenance_records" ADD CONSTRAINT "maintenance_records_unit_id_inventory_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."inventory_units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "maintenance_records" ADD CONSTRAINT "maintenance_records_variant_id_product_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."product_variants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "maintenance_records" ADD CONSTRAINT "maintenance_records_source_return_id_returns_id_fk" FOREIGN KEY ("source_return_id") REFERENCES "public"."returns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "maintenance_records" ADD CONSTRAINT "maintenance_records_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_transaction_id_rental_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."rental_transactions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_reservation_id_reservations_id_fk" FOREIGN KEY ("reservation_id") REFERENCES "public"."reservations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rental_item_units" ADD CONSTRAINT "rental_item_units_rental_item_id_rental_items_id_fk" FOREIGN KEY ("rental_item_id") REFERENCES "public"."rental_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rental_item_units" ADD CONSTRAINT "rental_item_units_unit_id_inventory_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."inventory_units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rental_items" ADD CONSTRAINT "rental_items_transaction_id_rental_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."rental_transactions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rental_items" ADD CONSTRAINT "rental_items_variant_id_product_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."product_variants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rental_transactions" ADD CONSTRAINT "rental_transactions_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rental_transactions" ADD CONSTRAINT "rental_transactions_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservation_items" ADD CONSTRAINT "reservation_items_reservation_id_reservations_id_fk" FOREIGN KEY ("reservation_id") REFERENCES "public"."reservations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservation_items" ADD CONSTRAINT "reservation_items_variant_id_product_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."product_variants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "return_inspections" ADD CONSTRAINT "return_inspections_return_id_returns_id_fk" FOREIGN KEY ("return_id") REFERENCES "public"."returns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "return_inspections" ADD CONSTRAINT "return_inspections_rental_item_id_rental_items_id_fk" FOREIGN KEY ("rental_item_id") REFERENCES "public"."rental_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "return_inspections" ADD CONSTRAINT "return_inspections_unit_id_inventory_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."inventory_units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "returns" ADD CONSTRAINT "returns_transaction_id_rental_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."rental_transactions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "returns" ADD CONSTRAINT "returns_completed_by_user_id_fk" FOREIGN KEY ("completed_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "customers_status_idx" ON "customers" USING btree ("status");--> statement-breakpoint
CREATE INDEX "inventory_movements_variant_idx" ON "inventory_movements" USING btree ("variant_id");--> statement-breakpoint
CREATE INDEX "inventory_movements_created_idx" ON "inventory_movements" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "inventory_units_variant_idx" ON "inventory_units" USING btree ("variant_id");--> statement-breakpoint
CREATE INDEX "maintenance_variant_idx" ON "maintenance_records" USING btree ("variant_id");--> statement-breakpoint
CREATE INDEX "maintenance_unit_idx" ON "maintenance_records" USING btree ("unit_id");--> statement-breakpoint
CREATE INDEX "maintenance_status_idx" ON "maintenance_records" USING btree ("status");--> statement-breakpoint
CREATE INDEX "payments_transaction_idx" ON "payments" USING btree ("transaction_id");--> statement-breakpoint
CREATE INDEX "payments_reservation_idx" ON "payments" USING btree ("reservation_id");--> statement-breakpoint
CREATE INDEX "product_variants_product_idx" ON "product_variants" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "products_category_idx" ON "products" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "rental_item_units_unit_idx" ON "rental_item_units" USING btree ("unit_id");--> statement-breakpoint
CREATE INDEX "rental_items_variant_idx" ON "rental_items" USING btree ("variant_id");--> statement-breakpoint
CREATE INDEX "rental_transactions_customer_idx" ON "rental_transactions" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "rental_transactions_range_idx" ON "rental_transactions" USING btree ("start_date","return_date");--> statement-breakpoint
CREATE INDEX "rental_transactions_status_idx" ON "rental_transactions" USING btree ("status");--> statement-breakpoint
CREATE INDEX "reservation_items_variant_idx" ON "reservation_items" USING btree ("variant_id");--> statement-breakpoint
CREATE INDEX "reservations_customer_idx" ON "reservations" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "reservations_range_idx" ON "reservations" USING btree ("start_date","return_date");--> statement-breakpoint
CREATE INDEX "reservations_status_idx" ON "reservations" USING btree ("status");--> statement-breakpoint
CREATE INDEX "return_inspections_return_idx" ON "return_inspections" USING btree ("return_id");--> statement-breakpoint
CREATE INDEX "return_inspections_item_idx" ON "return_inspections" USING btree ("rental_item_id");--> statement-breakpoint
CREATE INDEX "returns_status_idx" ON "returns" USING btree ("status");--> statement-breakpoint
CREATE INDEX "account_userId_idx" ON "account" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "session_userId_idx" ON "session" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "verification_identifier_idx" ON "verification" USING btree ("identifier");