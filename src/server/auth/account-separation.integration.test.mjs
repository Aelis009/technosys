// Run with node --import tsx --experimental-test-module-mocks --test ...
// PGlite path must point to an independently installed dist/index.js.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { mock, test } from "node:test";
import { pathToFileURL } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "../../db/schema.ts";
import * as relations from "../../db/relations.ts";

const pglite = process.env.TECHNOSYS_CUSTOMERS_TEST_PGLITE;
test("isolated application account separation", {
	skip: pglite ? undefined : "PGlite not configured",
}, async (t) => {
	const { PGlite } = await import(pathToFileURL(pglite).href);
	const sandbox = new PGlite();
	t.after(() => sandbox.close());
	for (const name of [
		"0000_cheerful_triton",
		"0001_steady_silver_fox",
		"0002_technician_address_line",
		"0003_powerful_gorgon",
		"0004_fractional_subcategory_coins",
		"0005_technician_availability",
		"0006_technician_subscription_packages",
		"0007_plain_selene",
	]) {
		await sandbox.exec(
			await readFile(
				new URL(`../../../drizzle/${name}.sql`, import.meta.url),
				"utf8",
			),
		);
	}
	const client = new pg.Client();
	Object.assign(client, {
		query: (config, params) =>
			sandbox.query(config.text ?? config, params ?? config.values ?? [], {
				rowMode: config.rowMode,
				parsers: { 1184: (value) => value },
			}),
	});
	const db = drizzle(client, { schema: { ...schema, ...relations } });
	let cookie;
	const request = new Request("http://localhost/test", {
		headers: { origin: "http://localhost" },
	});
	const builder = () => {
		let validate = (value) => value;
		const chain = {
			middleware: () => chain,
			validator: (fn) => {
				validate = fn;
				return chain;
			},
			handler:
				(fn) =>
				(args = {}) =>
					fn({ ...args, data: validate(args.data) }),
		};
		return chain;
	};
	mock.module("@tanstack/react-start", {
		namedExports: {
			createServerFn: builder,
			createMiddleware: () => ({ server: (fn) => fn }),
			createServerOnlyFn: (fn) => fn,
		},
	});
	mock.module("@tanstack/react-start/server", {
		namedExports: {
			getCookie: () => cookie,
			setCookie: (_name, value) => {
				cookie = value;
			},
			deleteCookie: () => {
				cookie = undefined;
			},
			getRequest: () => request,
		},
	});
	mock.module(new URL("../../db/index.ts", import.meta.url).href, {
		namedExports: { db, closeDb: async () => {} },
	});
	mock.module(new URL("../env.ts", import.meta.url).href, {
		namedExports: {
			getServerEnv: () => ({
				NODE_ENV: "development",
				OTP_SECRET: "isolated-test-secret-only",
			}),
		},
	});

	const otp = await import("./otp.ts");
	const customer = await import("../features/customer/auth.ts");
	const registration = await import("../features/technician/registration.ts");
	const session = await import("./session.ts");
	const admin = await import("../features/admin/auth.ts");
	const login = await import("./passwordLogin.ts");
	const passwords = await import("./password.ts");
	const reset = await import("./passwordReset.server.ts");
	const roles = await sandbox.query(
		"insert into roles (name) values ('customer'), ('technician'), ('admin') returning id, name",
	);
	const roleIds = Object.fromEntries(
		roles.rows.map((row) => [row.name, row.id]),
	);
	const category = (
		await sandbox.query(
			"insert into service_categories (name) values ('Test') returning id",
		)
	).rows[0].id;
	const passwordHash = await passwords.hashPassword("SyntheticPass123!");
	let serial = 0;
	async function register(mobile) {
		const id = (
			await sandbox.query(
				"insert into otp_verifications (contact_type, contact_value, purpose, otp_hash, expires_at, verified_at) values ('mobile', $1, 'technician_mobile_verify', 'mock', now() + interval '5 minutes', now()) returning id",
				[mobile],
			)
		).rows[0].id;
		const number = ++serial;
		return registration.registerTechnicianWithIdentityDocument(
			{
				fields: {
					name: "Test Technician",
					email: `tech${number}@example.invalid`,
					password: "SyntheticPass123!",
					confirmPassword: "SyntheticPass123!",
					mobile,
					mobileVerificationToken: "mock",
					serviceCategoryId: category,
					addressLine: "Test Road",
					area: "Test",
					city: "Test",
					state: "Test",
					pincode: "395001",
					accountHolderName: "Test Technician",
					accountNumber: "12345678",
					ifscCode: "SBIN0001234",
				},
				document: {
					bytes: new Uint8Array([1]),
					mimeType: "image/png",
					format: "png",
					fileName: "test.png",
				},
				config: { cloudName: "test", apiKey: "test", apiSecret: "test" },
			},
			{
				database: db,
				verify: async () => ({ otpRecordId: id }),
				hash: async () => passwordHash,
				encrypt: () => "synthetic-encrypted",
				upload: async () => ({
					publicId: `test-${number}`,
					secureUrl: "https://example.invalid/test",
					format: "png",
					bytes: 1,
				}),
				uploadPhoto: async () => {
					throw new Error("unexpected photo");
				},
				remove: async () => {},
				requireConfig: async () => ({}),
			},
		);
	}
	async function customerLogin(mobile) {
		const issued = await customer.requestCustomerLoginOtp({ data: { mobile } });
		assert.ok(issued.devOtp);
		return customer.verifyCustomerLoginOtp({
			data: { mobile, otp: issued.devOtp },
		});
	}

	await t.test(
		"customer then technician, and technician then customer",
		async () => {
			await customerLogin("9000000001");
			await register("9000000001");
			await register("9000000002");
			await customerLogin("9000000002");
			const result = await sandbox.query(
				"select mobile, account_type from users order by mobile, account_type",
			);
			assert.deepEqual(
				result.rows.map((r) => [r.mobile, r.account_type]),
				[
					["9000000001", "customer"],
					["9000000001", "technician"],
					["9000000002", "customer"],
					["9000000002", "technician"],
				],
			);
			assert.equal(
				(await sandbox.query("select * from customer_profiles")).rows.length,
				2,
			);
			assert.equal(
				(await sandbox.query("select * from technician_profiles")).rows.length,
				2,
			);
			await assert.rejects(
				register("9000000001"),
				(error) => error.code === "MOBILE_TAKEN",
			);
		},
	);

	await t.test(
		"customer OTP cannot verify a technician challenge or authorize staff",
		async () => {
			const mobile = "9000000003";
			const { devOtp } = await otp.requestOtp({
				mobile,
				purpose: "customer_login",
			});
			assert.equal(
				(await sandbox.query("select id from users where mobile=$1", [mobile]))
					.rows.length,
				0,
			);
			await assert.rejects(
				otp.verifyOtp({
					mobile,
					otp: devOtp,
					purpose: "technician_mobile_verify",
				}),
			);
			await customer.verifyCustomerLoginOtp({ data: { mobile, otp: devOtp } });
			const user = await session.getCurrentUser();
			assert.deepEqual(user.roles, ["customer"]);
			await assert.rejects(session.requireRole("technician"));
			await assert.rejects(session.requireRole("admin"));
			await assert.rejects(
				login.loginWithPassword(
					{ email: "missing@example.invalid", password: "x" },
					"either",
				),
			);
		},
	);

	await t.test(
		"staff reset ignores customer with staff role and only resets target staff",
		async () => {
			const customerId = (
				await sandbox.query(
					"select id from users where mobile='9000000001' and account_type='customer'",
				)
			).rows[0].id;
			await sandbox.query(
				"update users set email='customer@example.invalid', password_hash=$1 where id=$2",
				[passwordHash, customerId],
			);
			await sandbox.query(
				"insert into user_roles (user_id, role_id) values ($1,$2)",
				[customerId, roleIds.admin],
			);
			await session.createSession(customerId);
			assert.deepEqual((await session.getCurrentUser()).roles, ["customer"]);
			await assert.rejects(session.requireRole("admin"));
			await assert.rejects(
				login.loginWithPassword(
					{ email: "customer@example.invalid", password: "SyntheticPass123!" },
					"either",
				),
			);
			const loggedIn = await login.loginWithPassword(
				{ email: "tech1@example.invalid", password: "SyntheticPass123!" },
				"either",
			);
			assert.equal(loggedIn.role, "technician");
			assert.equal(loggedIn.canAccessDashboard, false);
			assert.deepEqual((await session.getCurrentUser()).roles, ["technician"]);
			const staffCookie = cookie;
			const sent = [];
			const send = async (email, code) => {
				sent.push({ email, code });
			};
			await reset.issueStaffPasswordReset("customer@example.invalid", send);
			assert.equal(sent.length, 0);
			await reset.issueStaffPasswordReset("tech1@example.invalid", send);
			assert.equal(sent.length, 1);
			assert.equal(sent[0].email, "tech1@example.invalid");
			assert.equal(
				await reset.verifyStaffResetCode({
					email: "customer@example.invalid",
					code: sent[0].code,
				}),
				null,
			);
			const proof = await reset.verifyStaffResetCode({
				email: sent[0].email,
				code: sent[0].code,
			});
			assert.ok(proof);
			assert.equal(
				await reset.completeStaffPasswordReset({
					email: "customer@example.invalid",
					proof,
					password: "NewSynthetic123!",
				}),
				false,
			);
			assert.equal(
				await reset.completeStaffPasswordReset({
					email: sent[0].email,
					proof,
					password: "NewSynthetic123!",
				}),
				true,
			);
			cookie = staffCookie;
			assert.equal(await session.getCurrentUser(), null);
			const rows = await sandbox.query(
				"select email, password_hash from users where email in ('customer@example.invalid', 'tech1@example.invalid') order by email",
			);
			assert.equal(rows.rows[0].password_hash, passwordHash);
			assert.notEqual(rows.rows[1].password_hash, passwordHash);
		},
	);

	await t.test(
		"logout revokes the cookie session and rejects replay",
		async () => {
			await customerLogin("9000000004");
			const saved = cookie;
			assert.ok(await session.getCurrentUser());
			await admin.logoutCurrentUser();
			assert.equal(cookie, undefined);
			cookie = saved;
			assert.equal(await session.getCurrentUser(), null);
			assert.equal(cookie, undefined);
		},
	);
});
