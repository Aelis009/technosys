import { sql } from "drizzle-orm";
import {
	boolean,
	check,
	date,
	foreignKey,
	index,
	integer,
	jsonb,
	numeric,
	pgEnum,
	pgTable,
	primaryKey,
	serial,
	smallint,
	text,
	timestamp,
	uniqueIndex,
	uuid,
	varchar,
} from "drizzle-orm/pg-core";

const id = () => uuid("id").defaultRandom().primaryKey();
const createdAt = () =>
	timestamp("created_at", { withTimezone: true, mode: "date" })
		.defaultNow()
		.notNull();
const updatedAt = () =>
	timestamp("updated_at", { withTimezone: true, mode: "date" })
		.defaultNow()
		.notNull();

export const verificationStatusEnum = pgEnum("verification_status", [
	"pending",
	"approved",
	"rejected",
]);

export const technicianActiveStatusEnum = pgEnum("technician_active_status", [
	"active",
	"inactive",
	"suspended",
]);

export const otpContactTypeEnum = pgEnum("otp_contact_type", [
	"email",
	"mobile",
]);

export const accountTypeEnum = pgEnum("account_type", [
	"customer",
	"technician",
	"admin",
]);

export const users = pgTable(
	"users",
	{
		id: id(),
		accountType: accountTypeEnum("account_type").notNull(),
		name: varchar("name", { length: 100 }),
		email: varchar("email", { length: 255 }),
		mobile: varchar("mobile", { length: 20 }),
		passwordHash: varchar("password_hash", { length: 255 }),
		isEmailVerified: boolean("is_email_verified").default(false).notNull(),
		isMobileVerified: boolean("is_mobile_verified").default(false).notNull(),
		isActive: boolean("is_active").default(true).notNull(),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(table) => [
		uniqueIndex("users_email_unique")
			.on(table.email)
			.where(sql`${table.email} IS NOT NULL`),
		uniqueIndex("users_email_normalized_unique")
			.on(sql`lower(trim(${table.email}))`)
			.where(sql`${table.email} IS NOT NULL`),
		uniqueIndex("users_mobile_account_type_unique")
			.on(table.mobile, table.accountType)
			.where(sql`${table.mobile} IS NOT NULL`),
		check(
			"users_login_identifier_check",
			sql`(
        (${table.email} IS NOT NULL AND length(trim(${table.email})) > 0)
        OR (${table.mobile} IS NOT NULL AND length(trim(${table.mobile})) > 0)
      )`,
		),
	],
);

export const roles = pgTable("roles", {
	id: id(),
	name: varchar("name", { length: 30 }).notNull().unique(),
	description: text("description"),
});

export const userRoles = pgTable(
	"user_roles",
	{
		id: id(),
		userId: uuid("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		roleId: uuid("role_id")
			.notNull()
			.references(() => roles.id, { onDelete: "restrict" }),
		createdAt: createdAt(),
	},
	(table) => [
		uniqueIndex("user_roles_user_role_unique").on(table.userId, table.roleId),
		index("user_roles_role_id_idx").on(table.roleId),
	],
);

export const customerProfiles = pgTable("customer_profiles", {
	id: id(),
	userId: uuid("user_id")
		.notNull()
		.unique()
		.references(() => users.id, { onDelete: "cascade" }),
	profileImageUrl: text("profile_image_url"),
	profileImagePublicId: text("profile_image_public_id"),
	createdAt: createdAt(),
	updatedAt: updatedAt(),
});

export const technicianProfiles = pgTable(
	"technician_profiles",
	{
		id: id(),
		userId: uuid("user_id")
			.notNull()
			.unique()
			.references(() => users.id, { onDelete: "cascade" }),
		dateOfBirth: date("date_of_birth"),
		gender: varchar("gender", { length: 20 }),
		profileImageUrl: text("profile_image_url"),
		profileImagePublicId: text("profile_image_public_id"),
		verificationStatus: verificationStatusEnum("verification_status")
			.default("pending")
			.notNull(),
		verificationReason: text("verification_reason"),
		activeStatus: technicianActiveStatusEnum("active_status").notNull(),
		suspensionReason: text("suspension_reason"),
		preSuspensionStatus: technicianActiveStatusEnum("pre_suspension_status"),
		archivedAt: timestamp("archived_at", { withTimezone: true, mode: "date" }),
		archiveReason: text("archive_reason"),
		approvedBy: uuid("approved_by").references(() => users.id, {
			onDelete: "set null",
		}),
		approvedAt: timestamp("approved_at", {
			withTimezone: true,
			mode: "date",
		}),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(table) => [
		index("technician_profiles_verification_status_idx").on(
			table.verificationStatus,
		),
		index("technician_profiles_approved_by_idx").on(table.approvedBy),
	],
);

export const technicianAvailabilitySlots = pgTable(
	"technician_availability_slots",
	{
		technicianId: uuid("technician_id").notNull(),
		date: date("availability_date", { mode: "string" }).notNull(),
		startHour: smallint("start_hour").notNull(),
	},
	(table) => [
		primaryKey({
			name: "technician_availability_owner_date_hour_pk",
			columns: [table.technicianId, table.date, table.startHour],
		}),
		foreignKey({
			name: "technician_availability_profile_fk",
			columns: [table.technicianId],
			foreignColumns: [technicianProfiles.id],
		}).onDelete("cascade"),
		check(
			"technician_availability_start_hour_check",
			sql`${table.startHour} BETWEEN 8 AND 19`,
		),
	],
);

export const addresses = pgTable(
	"addresses",
	{
		id: id(),
		userId: uuid("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		label: varchar("label", { length: 50 }).notNull(),
		addressLine: varchar("address_line", { length: 550 }).notNull(),
		houseNumber: varchar("house_number", { length: 100 }),
		street: varchar("street", { length: 255 }),
		area: varchar("area", { length: 150 }),
		city: varchar("city", { length: 100 }).notNull(),
		state: varchar("state", { length: 100 }).notNull(),
		pincode: varchar("pincode", { length: 15 }).notNull(),
		latitude: numeric("latitude", { precision: 10, scale: 7 }),
		longitude: numeric("longitude", { precision: 10, scale: 7 }),
		isDefault: boolean("is_default").default(false).notNull(),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(table) => [
		index("addresses_user_id_idx").on(table.userId),
		uniqueIndex("addresses_one_default_per_user_unique")
			.on(table.userId)
			.where(sql`${table.isDefault}`),
		check(
			"addresses_coordinates_pair_check",
			sql`(
        (${table.latitude} IS NULL AND ${table.longitude} IS NULL)
        OR (${table.latitude} IS NOT NULL AND ${table.longitude} IS NOT NULL)
      )`,
		),
		check(
			"addresses_latitude_range_check",
			sql`${table.latitude} IS NULL OR ${table.latitude} BETWEEN -90 AND 90`,
		),
		check(
			"addresses_longitude_range_check",
			sql`${table.longitude} IS NULL OR ${table.longitude} BETWEEN -180 AND 180`,
		),
	],
);

export const technicianDocuments = pgTable(
	"technician_documents",
	{
		id: id(),
		technicianId: uuid("technician_id")
			.notNull()
			.references(() => technicianProfiles.id, { onDelete: "cascade" }),
		documentType: varchar("document_type", { length: 50 }).notNull(),
		documentUrl: text("document_url").notNull(),
		cloudinaryPublicId: text("cloudinary_public_id").notNull(),
		verificationStatus: verificationStatusEnum("verification_status")
			.default("pending")
			.notNull(),
		rejectionReason: text("rejection_reason"),
		reviewedBy: uuid("reviewed_by").references(() => users.id, {
			onDelete: "set null",
		}),
		reviewedAt: timestamp("reviewed_at", {
			withTimezone: true,
			mode: "date",
		}),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(table) => [
		index("technician_documents_technician_id_idx").on(table.technicianId),
		index("technician_documents_reviewed_by_idx").on(table.reviewedBy),
	],
);

export const technicianBankDetails = pgTable("technician_bank_details", {
	id: id(),
	technicianId: uuid("technician_id")
		.notNull()
		.unique()
		.references(() => technicianProfiles.id, { onDelete: "cascade" }),
	accountHolderName: varchar("account_holder_name", { length: 150 }).notNull(),
	accountNumberEncrypted: text("account_number_encrypted").notNull(),
	ifscCode: varchar("ifsc_code", { length: 20 }).notNull(),
	createdAt: createdAt(),
	updatedAt: updatedAt(),
});

export const technicianProfileChangeRequests = pgTable(
	"technician_profile_change_requests",
	{
		id: id(),
		technicianId: uuid("technician_id").notNull().references(() => technicianProfiles.id, { onDelete: "cascade" }),
		kind: varchar("kind", { length: 20 }).notNull(),
		status: verificationStatusEnum("status").notNull().default("pending"),
		isCurrent: boolean("is_current").notNull().default(false),
		documentUrl: text("document_url"),
		documentPublicId: text("document_public_id"),
		accountHolderName: varchar("account_holder_name", { length: 150 }),
		accountNumberEncrypted: text("account_number_encrypted"),
		accountLastFour: varchar("account_last_four", { length: 4 }),
		ifscCode: varchar("ifsc_code", { length: 20 }),
		previousAccountHolderName: varchar("previous_account_holder_name", { length: 150 }),
		previousAccountNumberEncrypted: text("previous_account_number_encrypted"),
		previousIfscCode: varchar("previous_ifsc_code", { length: 20 }),
		rejectionReason: text("rejection_reason"),
		reviewedBy: uuid("reviewed_by").references(() => users.id, { onDelete: "set null" }),
		reviewedAt: timestamp("reviewed_at", { withTimezone: true, mode: "date" }),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(table) => [
		uniqueIndex("technician_change_one_pending_per_kind").on(table.technicianId, table.kind).where(sql`${table.status} = 'pending'`),
		uniqueIndex("technician_change_one_current_identity").on(table.technicianId).where(sql`${table.kind} = 'identity' AND ${table.isCurrent}`),
		index("technician_change_owner_idx").on(table.technicianId),
		check("technician_change_current_identity_check", sql`NOT ${table.isCurrent} OR (${table.kind} = 'identity' AND ${table.status} = 'approved')`),
		check("technician_change_payload_check", sql`(
			(${table.kind} = 'identity' AND ${table.documentUrl} IS NOT NULL AND ${table.documentPublicId} IS NOT NULL
				AND ${table.accountHolderName} IS NULL AND ${table.accountNumberEncrypted} IS NULL AND ${table.accountLastFour} IS NULL AND ${table.ifscCode} IS NULL)
			OR (${table.kind} = 'bank' AND ${table.documentUrl} IS NULL AND ${table.documentPublicId} IS NULL
				AND ${table.accountHolderName} IS NOT NULL AND ${table.accountNumberEncrypted} IS NOT NULL AND ${table.accountLastFour} IS NOT NULL AND ${table.ifscCode} IS NOT NULL)
		)`),
	],
);

export const otpVerifications = pgTable(
	"otp_verifications",
	{
		id: id(),
		userId: uuid("user_id").references(() => users.id, {
			onDelete: "set null",
		}),
		contactType: otpContactTypeEnum("contact_type").notNull(),
		contactValue: varchar("contact_value", { length: 255 }).notNull(),
		purpose: varchar("purpose", { length: 50 }).notNull(),
		otpHash: varchar("otp_hash", { length: 255 }).notNull(),
		expiresAt: timestamp("expires_at", {
			withTimezone: true,
			mode: "date",
		}).notNull(),
		verifiedAt: timestamp("verified_at", {
			withTimezone: true,
			mode: "date",
		}),
		attempts: integer("attempts").default(0).notNull(),
		createdAt: createdAt(),
	},
	(table) => [
		index("otp_verifications_user_id_idx").on(table.userId),
		index("otp_verifications_lookup_idx").on(
			table.contactType,
			table.contactValue,
			table.purpose,
			table.createdAt,
		),
		index("otp_verifications_expires_at_idx").on(table.expiresAt),
		check(
			"otp_verifications_attempts_nonnegative_check",
			sql`${table.attempts} >= 0`,
		),
	],
);

export const sessions = pgTable(
	"sessions",
	{
		id: id(),
		userId: uuid("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		tokenHash: text("token_hash").notNull(),
		expiresAt: timestamp("expires_at", {
			withTimezone: true,
			mode: "date",
		}).notNull(),
		revokedAt: timestamp("revoked_at", {
			withTimezone: true,
			mode: "date",
		}),
		replacedByLogin: boolean("replaced_by_login").notNull().default(false),
		createdAt: createdAt(),
	},
	(table) => [
		uniqueIndex("sessions_token_hash_unique").on(table.tokenHash),
		uniqueIndex("sessions_one_unrevoked_per_user")
			.on(table.userId)
			.where(sql`${table.revokedAt} is null`),
		index("sessions_user_id_idx").on(table.userId),
		index("sessions_expires_at_idx").on(table.expiresAt),
	],
);

export const loginAttempts = pgTable(
	"login_attempts",
	{
		id: id(),
		identifier: varchar("identifier", { length: 255 }).notNull().unique(),
		attempts: integer("attempts").default(0).notNull(),
		blockedUntil: timestamp("blocked_until", {
			withTimezone: true,
			mode: "date",
		}),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(table) => [
		check(
			"login_attempts_attempts_nonnegative_check",
			sql`${table.attempts} >= 0`,
		),
	],
);

export const serviceCategories = pgTable("service_categories", {
	id: id(),
	name: varchar("name", { length: 100 }).notNull().unique(),
	description: text("description"),
	imageUrl: text("image_url"),
	imagePublicId: text("image_public_id"),
	isActive: boolean("is_active").default(true).notNull(),
	createdAt: createdAt(),
	updatedAt: updatedAt(),
});

export const subServiceCategories = pgTable(
	"sub_service_categories",
	{
		id: id(),
		categoryId: uuid("category_id")
			.notNull()
			.references(() => serviceCategories.id, { onDelete: "restrict" }),
		name: varchar("name", { length: 200 }).notNull(),
		description: text("description").notNull(),
		price: numeric("price", { precision: 12, scale: 2 }).default("0.00").notNull(),
		serviceChargePaise: integer("service_charge_paise"),
		coinsRequired: numeric("coins_required", {
			precision: 12,
			scale: 2,
		}).notNull(),
		imageUrl: text("image_url"),
		imagePublicId: text("image_public_id"),
		isActive: boolean("is_active").default(true).notNull(),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(table) => [
		uniqueIndex("sub_service_categories_category_name_unique").on(
			table.categoryId,
			table.name,
		),
		check(
			"sub_service_categories_price_nonnegative_check",
			sql`${table.price} >= 0`,
		),
		check(
			"sub_service_categories_coins_nonnegative_check",
			sql`${table.coinsRequired} >= 0`,
		),
		check("sub_service_categories_service_charge_check", sql`${table.serviceChargePaise} >= 100`),
	],
);

export const subscriptionPackages = pgTable(
	"subscription_packages",
	{
		id: id(),
		name: varchar("name", { length: 100 }).notNull(),
		description: varchar("description", { length: 500 }).notNull(),
		pricePaise: integer("price_paise").notNull(),
		coins: numeric("coins", { precision: 12, scale: 2 }).notNull(),
		isActive: boolean("is_active").default(true).notNull(),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(table) => [
		uniqueIndex("subscription_packages_name_unique").on(
			sql`lower(${table.name})`,
		),
		check("subscription_packages_price_check", sql`${table.pricePaise} >= 100`),
		check("subscription_packages_coins_check", sql`${table.coins} > 0`),
	],
);

export const technicianWallets = pgTable(
	"technician_wallets",
	{
		technicianId: uuid("technician_id")
			.primaryKey()
			.references(() => technicianProfiles.id, { onDelete: "restrict" }),
		balance: numeric("balance", { precision: 16, scale: 2 })
			.default("0.00")
			.notNull(),
		updatedAt: updatedAt(),
	},
	(table) => [
		check("technician_wallets_balance_check", sql`${table.balance} >= 0`),
	],
);

export const subscriptionPurchases = pgTable(
	"subscription_purchases",
	{
		id: id(),
		technicianId: uuid("technician_id")
			.notNull()
			.references(() => technicianProfiles.id, { onDelete: "restrict" }),
		packageId: uuid("package_id")
			.notNull()
			.references(() => subscriptionPackages.id, { onDelete: "restrict" }),
		packageName: varchar("package_name", { length: 100 }).notNull(),
		pricePaise: integer("price_paise").notNull(),
		coins: numeric("coins", { precision: 12, scale: 2 }).notNull(),
		providerOrderId: varchar("provider_order_id", { length: 64 })
			.notNull()
			.unique(),
		providerPaymentId: varchar("provider_payment_id", { length: 64 }).unique(),
		paidAt: timestamp("paid_at", { withTimezone: true, mode: "date" }),
		createdAt: createdAt(),
	},
	(table) => [
		index("subscription_purchases_technician_date_idx").on(
			table.technicianId,
			table.createdAt,
		),
		check(
			"subscription_purchases_amount_check",
			sql`${table.pricePaise} >= 100 and ${table.coins} > 0`,
		),
		check(
			"subscription_purchases_payment_check",
			sql`(${table.providerPaymentId} is null) = (${table.paidAt} is null)`,
		),
	],
);

export const technicianServiceCategories = pgTable(
	"technician_service_categories",
	{
		id: id(),
		technicianId: uuid("technician_id")
			.notNull()
			.references(() => technicianProfiles.id, { onDelete: "cascade" }),
		categoryId: uuid("category_id")
			.notNull()
			.references(() => serviceCategories.id, { onDelete: "cascade" }),
		isEnabled: boolean("is_enabled").default(true).notNull(),
		disabledReason: text("disabled_reason"),
		createdAt: createdAt(),
	},
	(table) => [
		uniqueIndex("technician_service_categories_pair_unique").on(
			table.technicianId,
			table.categoryId,
		),
		index("technician_service_categories_category_id_idx").on(table.categoryId),
	],
);

export const technicianSubcategoryServices = pgTable(
	"technician_subcategory_services",
	{
		id: id(),
		technicianId: uuid("technician_id").notNull().references(() => technicianProfiles.id, { onDelete: "cascade" }),
		subcategoryId: uuid("subcategory_id").notNull().references(() => subServiceCategories.id, { onDelete: "restrict" }),
		isEnabled: boolean("is_enabled").notNull(),
		updatedAt: updatedAt(),
	},
	(table) => [
		uniqueIndex("technician_subcategory_services_pair_unique").on(table.technicianId, table.subcategoryId),
	],
);

export const customerBookingRequests = pgTable("customer_booking_requests", {
	id: id(),
	customerId: uuid("customer_id").notNull().references(() => users.id, { onDelete: "restrict" }),
	addressId: uuid("address_id").notNull(),
	subcategoryId: uuid("subcategory_id").notNull().references(() => subServiceCategories.id, { onDelete: "restrict" }),
	categoryName: text("category_name").notNull(),
	serviceName: text("service_name").notNull(),
	serviceDescription: text("service_description").notNull(),
	serviceChargePaise: integer("service_charge_paise").notNull(),
	coinsRequired: numeric("coins_required", { precision: 12, scale: 2 }).notNull(),
	addressSnapshot: jsonb("address_snapshot").$type<{
		label: string; addressLine: string; street: string | null; houseNumber: string | null;
		area: string | null; city: string; state: string; pincode: string;
	}>().notNull(),
	slotDate: date("slot_date", { mode: "string" }).notNull(),
	slotHour: smallint("slot_hour").notNull(),
	status: text("status", { enum: ["searching", "expired", "accepted", "confirmed", "completed", "visit_only", "cancelled"] }).default("searching").notNull(),
	arrivedAt: timestamp("arrived_at", { withTimezone: true, mode: "date" }),
	closedAt: timestamp("closed_at", { withTimezone: true, mode: "date" }),
	expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
	createdAt: createdAt(),
}, (table) => [
	index("customer_booking_requests_owner_created_idx").on(table.customerId, table.createdAt),
	index("customer_booking_requests_retry_idx").on(table.customerId, table.subcategoryId, table.addressId, table.createdAt),
	check("customer_booking_requests_slot_hour_check", sql`${table.slotHour} BETWEEN 8 AND 19`),
	check("customer_booking_requests_charge_check", sql`${table.serviceChargePaise} >= 100 AND ${table.coinsRequired} >= 0`),
	check("customer_booking_requests_status_check", sql`${table.status} IN ('searching', 'expired', 'accepted', 'confirmed', 'completed', 'visit_only', 'cancelled')`),
	check("customer_booking_requests_deadline_check", sql`${table.expiresAt} > ${table.createdAt}`),
]);

export const technicianBookingOffers = pgTable("technician_booking_offers", {
	requestId: uuid("request_id").notNull().references(() => customerBookingRequests.id, { onDelete: "cascade" }),
	technicianId: uuid("technician_id").notNull().references(() => technicianProfiles.id, { onDelete: "restrict" }),
	declinedAt: timestamp("declined_at", { withTimezone: true, mode: "date" }),
}, (table) => [
	primaryKey({ name: "technician_booking_offers_pk", columns: [table.requestId, table.technicianId] }),
	index("technician_booking_offers_technician_idx").on(table.technicianId),
]);

export const bookingReservations = pgTable("booking_reservations", {
	requestId: uuid("request_id").primaryKey().references(() => customerBookingRequests.id, { onDelete: "restrict" }),
	technicianId: uuid("technician_id").notNull().references(() => technicianProfiles.id, { onDelete: "restrict" }),
	slotDate: date("slot_date", { mode: "string" }).notNull(),
	slotHour: smallint("slot_hour").notNull(),
	coins: numeric("coins", { precision: 12, scale: 2 }).notNull(),
	expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
	releasedAt: timestamp("released_at", { withTimezone: true, mode: "date" }),
	confirmedAt: timestamp("confirmed_at", { withTimezone: true, mode: "date" }),
	chatThreadId: uuid("chat_thread_id").defaultRandom().notNull(),
	createdAt: createdAt(),
}, (table) => [
	uniqueIndex("booking_reservations_live_slot_idx").on(table.technicianId, table.slotDate, table.slotHour).where(sql`${table.releasedAt} is null`),
	index("booking_reservations_technician_idx").on(table.technicianId, table.slotDate, table.slotHour),
	check("booking_reservations_hour_check", sql`${table.slotHour} BETWEEN 8 AND 19`),
	check("booking_reservations_coins_check", sql`${table.coins} >= 0`),
	check("booking_reservations_deadline_check", sql`${table.expiresAt} > ${table.createdAt}`),
]);

export const bookingPayments = pgTable("booking_payments", {
	requestId: uuid("request_id").primaryKey().references(() => customerBookingRequests.id, { onDelete: "restrict" }),
	providerOrderId: varchar("provider_order_id", { length: 64 }).unique(),
	providerPaymentId: varchar("provider_payment_id", { length: 64 }).unique(),
	providerRefundId: varchar("provider_refund_id", { length: 64 }).unique(),
	amountPaise: integer("amount_paise").notNull(),
	status: text("status", { enum: ["creating", "review", "open", "paid", "refund_pending", "refund_review", "refunded"] }).notNull(),
	capturedAt: timestamp("captured_at", { withTimezone: true, mode: "date" }),
	refundedAt: timestamp("refunded_at", { withTimezone: true, mode: "date" }),
	nextCheckAt: timestamp("next_check_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
	createdAt: createdAt(),
}, (table) => [
	index("booking_payments_reconciliation_idx").on(table.status, table.nextCheckAt),
	check("booking_payments_amount_check", sql`${table.amountPaise} >= 100`),
	check("booking_payments_refunded_at_check", sql`${table.refundedAt} is null or ${table.status} = 'refunded'`),
	check("booking_payments_state_check", sql`(
		(${table.status} in ('creating', 'review') and ${table.providerOrderId} is null and ${table.providerPaymentId} is null)
		or (${table.status} = 'open' and ${table.providerOrderId} is not null and ${table.providerPaymentId} is null)
		or (${table.status} in ('paid', 'refund_pending', 'refund_review', 'refunded') and ${table.providerOrderId} is not null and ${table.providerPaymentId} is not null)
	) and (${table.providerPaymentId} is null) = (${table.capturedAt} is null)
	and (${table.providerRefundId} is null or ${table.status} in ('refund_pending', 'refund_review', 'refunded'))
	and (${table.status} <> 'refunded' or ${table.providerRefundId} is not null)`),
]);

export const bookingInvoices = pgTable("booking_invoices", {
	requestId: uuid("request_id").primaryKey().references(() => customerBookingRequests.id, { onDelete: "restrict" }),
	number: serial("number").notNull().unique(),
	recipientEmail: varchar("recipient_email", { length: 255 }).notNull(),
	customerName: varchar("customer_name", { length: 255 }),
	customerPhone: varchar("customer_phone", { length: 20 }),
	serviceName: text("service_name").notNull(),
	amountPaise: integer("amount_paise").notNull(),
	providerPaymentId: varchar("provider_payment_id", { length: 64 }).notNull(),
	issuedAt: timestamp("issued_at", { withTimezone: true, mode: "date" }).notNull(),
	attempts: integer("attempts").notNull().default(0),
	nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
	sentAt: timestamp("sent_at", { withTimezone: true, mode: "date" }),
}, (table) => [
	check("booking_invoices_amount_paise_check", sql`${table.amountPaise} >= 100`),
	check("booking_invoices_attempts_check", sql`${table.attempts} >= 0`),
	index("booking_invoices_due_idx").on(table.nextAttemptAt, table.number).where(sql`${table.sentAt} is null`),
]);

export const technicianEmails = pgTable("technician_emails", {
	technicianId: uuid("technician_id").notNull().references(() => technicianProfiles.id, { onDelete: "cascade" }),
	kind: text("kind", { enum: ["welcome", "approved"] }).notNull(),
	attempts: integer("attempts").notNull().default(0),
	nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
	sentAt: timestamp("sent_at", { withTimezone: true, mode: "date" }),
}, (table) => [
	primaryKey({ columns: [table.technicianId, table.kind], name: "technician_emails_pk" }),
	check("technician_emails_kind_check", sql`${table.kind} in ('welcome', 'approved')`),
	index("technician_emails_due_idx").on(table.nextAttemptAt).where(sql`${table.sentAt} is null`),
]);

export const bookingVerificationCodes = pgTable("booking_verification_codes", {
	requestId: uuid("request_id").notNull().references(() => customerBookingRequests.id, { onDelete: "restrict" }),
	stage: text("stage", { enum: ["arrival", "completion"] }).notNull(),
	issueId: uuid("issue_id").notNull(),
	codeHash: text("code_hash").notNull(),
	outcome: text("outcome", { enum: ["completed", "visit_only"] }),
	attempts: smallint("attempts").default(0).notNull(),
	createdAt: createdAt(),
	expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
	sentAt: timestamp("sent_at", { withTimezone: true, mode: "date" }),
}, (table) => [
	primaryKey({ columns: [table.requestId, table.stage], name: "booking_verification_codes_pk" }),
	check("booking_verification_codes_stage_check", sql`(${table.stage} = 'arrival' and ${table.outcome} is null) or (${table.stage} = 'completion' and ${table.outcome} is not null and ${table.outcome} in ('completed', 'visit_only'))`),
	check("booking_verification_codes_attempts_check", sql`${table.attempts} between 0 and 5`),
]);

export const bookingReschedules = pgTable("booking_reschedules", {
	id: id(),
	requestId: uuid("request_id").notNull().references(() => customerBookingRequests.id, { onDelete: "restrict" }),
	fromDate: date("from_date", { mode: "string" }).notNull(),
	fromHour: smallint("from_hour").notNull(),
	toDate: date("to_date", { mode: "string" }).notNull(),
	toHour: smallint("to_hour").notNull(),
	createdAt: createdAt(),
}, (table) => [index("booking_reschedules_request_idx").on(table.requestId, table.createdAt)]);

export const bookingReviews = pgTable("booking_reviews", {
	requestId: uuid("request_id").primaryKey().references(() => customerBookingRequests.id, { onDelete: "restrict" }),
	rating: smallint("rating").notNull(),
	comment: text("comment"),
	createdAt: createdAt(),
}, (table) => [
	check("booking_reviews_rating_check", sql`${table.rating} between 1 and 5`),
	check("booking_reviews_comment_check", sql`${table.comment} is null or char_length(${table.comment}) between 1 and 1000`),
]);

export const bookingComplaints = pgTable("booking_complaints", {
	requestId: uuid("request_id").primaryKey().references(() => customerBookingRequests.id, { onDelete: "restrict" }),
	message: text("message").notNull(),
	createdAt: createdAt(),
}, (table) => [
	check("booking_complaints_message_check", sql`char_length(btrim(${table.message})) between 1 and 1000`),
]);

export const bookingChatMessages = pgTable("booking_chat_messages", {
	id: serial("id").primaryKey(),
	requestId: uuid("request_id").notNull().references(() => bookingReservations.requestId, { onDelete: "restrict" }),
	threadId: uuid("thread_id").notNull(),
	sender: text("sender", { enum: ["customer", "technician"] }).notNull(),
	clientMessageId: uuid("client_message_id").notNull(),
	body: text("body").notNull(),
	createdAt: createdAt(),
}, (table) => [
	index("booking_chat_messages_thread_idx").on(table.requestId, table.threadId, table.id),
	uniqueIndex("booking_chat_messages_client_idx").on(table.requestId, table.threadId, table.sender, table.clientMessageId),
	check("booking_chat_messages_sender_check", sql`${table.sender} in ('customer', 'technician')`),
	check("booking_chat_messages_body_check", sql`char_length(btrim(${table.body})) between 1 and 2000`),
]);

export const bookingChatReadPositions = pgTable("booking_chat_read_positions", {
	requestId: uuid("request_id").notNull().references(() => bookingReservations.requestId, { onDelete: "restrict" }),
	threadId: uuid("thread_id").notNull(),
	participant: text("participant", { enum: ["customer", "technician"] }).notNull(),
	lastReadId: integer("last_read_id").notNull(),
}, (table) => [
	primaryKey({ name: "booking_chat_read_positions_pk", columns: [table.requestId, table.threadId, table.participant] }),
	check("booking_chat_read_positions_participant_check", sql`${table.participant} in ('customer', 'technician')`),
	check("booking_chat_read_positions_cursor_check", sql`${table.lastReadId} > 0`),
]);

export const technicianControlEvents = pgTable("technician_control_events", {
	id: id(),
	technicianId: uuid("technician_id").notNull().references(() => technicianProfiles.id, { onDelete: "restrict" }),
	grantId: uuid("grant_id").references(() => technicianServiceCategories.id, { onDelete: "restrict" }),
	actorId: uuid("actor_id").notNull().references(() => users.id, { onDelete: "restrict" }),
	action: varchar("action", { length: 30 }).notNull(),
	reason: text("reason"),
	createdAt: createdAt(),
}, (table) => [index("technician_control_events_technician_idx").on(table.technicianId, table.createdAt)]);

// Additional service applications are separate from the grants above. Existing
// grants (including the original registration category) remain untouched.
export const technicianServiceRequests = pgTable(
	"technician_service_requests",
	{
		id: id(),
		technicianId: uuid("technician_id").notNull().references(() => technicianProfiles.id, { onDelete: "restrict" }),
		categoryId: uuid("category_id").notNull().references(() => serviceCategories.id, { onDelete: "restrict" }),
		status: verificationStatusEnum("status").default("pending").notNull(),
		rejectionReason: text("rejection_reason"),
		reviewedBy: uuid("reviewed_by").references(() => users.id, { onDelete: "restrict" }),
		reviewedAt: timestamp("reviewed_at", { withTimezone: true, mode: "date" }),
		createdAt: createdAt(),
	},
	(table) => [
		uniqueIndex("technician_service_requests_pending_unique")
			.on(table.technicianId, table.categoryId)
			.where(sql`${table.status} = 'pending'`),
		index("technician_service_requests_status_created_idx").on(table.status, table.createdAt),
		check("technician_service_requests_review_check", sql`(
			${table.status} = 'pending' AND ${table.reviewedBy} IS NULL AND ${table.reviewedAt} IS NULL AND ${table.rejectionReason} IS NULL
		) OR (
			${table.status} = 'approved' AND ${table.reviewedBy} IS NOT NULL AND ${table.reviewedAt} IS NOT NULL AND ${table.rejectionReason} IS NULL
		) OR (
			${table.status} = 'rejected' AND ${table.reviewedBy} IS NOT NULL AND ${table.reviewedAt} IS NOT NULL AND ${table.rejectionReason} IS NOT NULL AND length(trim(${table.rejectionReason})) > 0
		)`),
	],
);
