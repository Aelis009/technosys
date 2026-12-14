import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "../../../db/schema.ts";
import * as relations from "../../../db/relations.ts";
import { bookingAvailableHours, bookingCoverage, customerBookingOptions, listCustomerBookingRequests, sendCustomerBookingRequest } from "./customer-requests.server.ts";
import { bookingPaymentWindowMs, bookingRetryMs, bookingSearchMs, sendBookingRequestSchema } from "./customer-requests-model.ts";
import { actOnTechnicianBookingOffer, readTechnicianBookingOffers } from "./technician-offers.server.ts";
import { readAvailabilitySchedule, saveAvailabilitySchedule } from "../technician/availabilitySchedule.server.ts";
import { beginBookingCheckout, checkOwnedBookingPayment, reconcileBookingPayments, reconcileBookingRefund, verifyBookingPayment } from "./booking-payments.server.ts";
import { deliverBookingInvoice } from "./booking-invoices.server.ts";
import type { BookingGateway } from "./booking-razorpay.server.ts";
import { markBookingChatRead, readBookingChat, writeBookingChat } from "./booking-chat.server.ts";
import { readTechnicianBookings } from "./technician-bookings.server.ts";
import { sendVisitCode, verifyVisitCode } from "./booking-visit.server.ts";
import { listRescheduleHours, saveBookingReschedule } from "./booking-reschedule.server.ts";
import { readAdminBookingFeedback, readServiceReviews, saveBookingComplaint, saveBookingReview } from "./booking-feedback.server.ts";

const pglite = process.env.TECHNOSYS_CUSTOMERS_TEST_PGLITE;
test("booking coverage, offer fan-out, reservation expiry, checkout and refunds", { skip: pglite ? undefined : "PGlite not configured" }, async (t) => {
	const { PGlite } = await import(pathToFileURL(pglite!).href);
	const sandbox = new PGlite();
	t.after(() => sandbox.close());
	const directory = new URL("../../../../drizzle/", import.meta.url);
	const files = (await readdir(directory)).filter((file) => /^\d{4}_.+\.sql$/.test(file)).sort();
	for (const file of files) await sandbox.exec(await readFile(new URL(file, directory), "utf8"));
	const client = new pg.Client();
	Object.assign(client, {
		query: ({ text, rowMode }: { text: string; rowMode?: "array" }, params: unknown[]) =>
			sandbox.query(text, params ?? [], { rowMode, parsers: { 1184: (value: string) => value, 1082: (value: string) => value } }),
	});
	const db = drizzle(client, { schema: { ...schema, ...relations } });
	const ids = Array.from({ length: 20 }, (_, i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`);
	const [customer, otherCustomer, techUser, wrongPinUser, otherServiceUser, tech, wrongPin, otherService, electrical, plumbing, fan, switchboard, home, outside, otherHome] = ids;
	await sandbox.query(`insert into users(id,account_type,name,mobile,email,is_mobile_verified,is_email_verified) values
		($1,'customer','Customer','+919999900001','customer@example.invalid',true,true),
		($2,'customer','Other','+919999900002','other@example.invalid',true,true),
		($3,'technician','Technician','+919999900003','tech@example.invalid',true,true),
		($4,'technician','Wrong PIN','+919999900004','wrong-pin@example.invalid',true,true),
		($5,'technician','Other service','+919999900005','other-service@example.invalid',true,true)`,
	[customer, otherCustomer, techUser, wrongPinUser, otherServiceUser]);
	await sandbox.query(`insert into addresses(user_id,id,label,address_line,city,state,pincode,is_default) values
		($1,$2,'Home','House 1','Surat','Gujarat','395001',true),
		($1,$3,'Outside','House 2','Surat','Gujarat','395002',false),
		($4,$5,'Other home','House 3','Surat','Gujarat','395001',true)`,
	[customer, home, outside, otherCustomer, otherHome]);
	await sandbox.query(`insert into addresses(user_id,label,address_line,city,state,pincode,is_default) values
		($1,'Default','Office','Surat','Gujarat','395001',true),
		($2,'Default','Office','Surat','Gujarat','395003',true),
		($3,'Default','Office','Surat','Gujarat','395001',true)`,
	[techUser, wrongPinUser, otherServiceUser]);
	await sandbox.query(`insert into technician_profiles(id,user_id,verification_status,active_status) values
		($1,$2,'approved','active'), ($3,$4,'approved','active'), ($5,$6,'approved','active')`,
	[tech, techUser, wrongPin, wrongPinUser, otherService, otherServiceUser]);
	await sandbox.query("insert into service_categories(id,name) values ($1,'Electrical'),($2,'Plumbing')", [electrical, plumbing]);
	await sandbox.query(`insert into sub_service_categories(id,category_id,name,description,service_charge_paise,coins_required) values
		($1,$3,'Fan Repair','Diagnosis',12500,2.5),($2,$3,'Switchboard Repair','Wiring',15000,1)`, [fan, switchboard, electrical]);
	await sandbox.query("insert into technician_service_categories(technician_id,category_id) values ($1,$4),($2,$4),($3,$4)", [tech, wrongPin, otherService, electrical]);
	await sandbox.query(`insert into technician_subcategory_services(technician_id,subcategory_id,is_enabled) values
		($1,$4,true),($2,$4,true),($3,$5,true)`, [tech, wrongPin, otherService, fan, switchboard]);
	await sandbox.query(`insert into technician_availability_slots(technician_id,availability_date,start_hour) values
		($1,'2026-12-08',10),($1,'2026-12-08',12),($2,'2026-12-08',12),($2,'2026-12-08',13),($3,'2026-12-08',12),($3,'2026-12-08',14)`, [tech, wrongPin, otherService]);

	const now = new Date("2026-12-08T05:00:00Z"); // 10:30 IST
	const input = sendBookingRequestSchema.parse({ addressId: home, categoryId: electrical, subcategoryId: fan, date: "2026-12-08", hour: 12, expectedChargePaise: 12500 });
	const send = (changes = {}, time = now.getTime()) => sendCustomerBookingRequest(db, customer, { ...input, ...changes }, () => new Date(time));
	assert.equal((await customerBookingOptions(db, customer)).ready, true);
	assert.deepEqual((await bookingCoverage(db, customer, input)).map((entry) => entry.id), [fan, switchboard]);
	assert.deepEqual(await bookingCoverage(db, customer, { ...input, categoryId: plumbing }), []);
	assert.deepEqual(await bookingCoverage(db, customer, { ...input, addressId: outside }), []);
	assert.deepEqual(await bookingCoverage(db, customer, { ...input, addressId: otherHome }), []);
	assert.deepEqual(await bookingAvailableHours(db, customer, input, now), [12]);
	assert.deepEqual(await send({ addressId: otherHome }), { ok: false, reason: "address" });
	assert.deepEqual(await send({ hour: 13 }), { ok: false, reason: "unavailable" });
	assert.deepEqual(await send({ expectedChargePaise: 9999 }), { ok: false, reason: "price" });
	const sent = await send();
	assert.ok(sent.ok && !sent.reused);
	assert.deepEqual((await sandbox.query("select request_id,technician_id from technician_booking_offers")).rows, [{ request_id: sent.id, technician_id: tech }]);
	assert.deepEqual(await send(), { ok: true, id: sent.id, reused: true });
	assert.equal((await listCustomerBookingRequests(db, otherCustomer, now)).rows.length, 0);
	assert.equal((await listCustomerBookingRequests(db, customer, now)).rows[0].status, "searching");
	const expiry = now.getTime() + bookingSearchMs;
	const [expired] = (await listCustomerBookingRequests(db, customer, new Date(expiry))).rows;
	assert.equal(expired.status, "expired");
	assert.equal(expired.retryAt, expiry + bookingRetryMs);
	assert.deepEqual(await send({}, expiry + bookingRetryMs - 1), { ok: false, reason: "cooldown" });
	const acceptedAt = expiry + bookingRetryMs;
	const atAcceptance = () => new Date(acceptedAt);
	const firstOwner = { id: techUser, technicianProfileId: tech };
	const secondOwner = { id: otherServiceUser, technicianProfileId: otherService };
	const unknownOwner = { id: wrongPinUser, technicianProfileId: wrongPin };
	await sandbox.query("insert into technician_subcategory_services(technician_id,subcategory_id,is_enabled) values ($1,$2,true),($3,$4,true)", [otherService, fan, tech, switchboard]);
	await sandbox.query("insert into technician_availability_slots(technician_id,availability_date,start_hour) values ($1,'2026-12-08',15)", [tech]);
	const retried = await send({}, acceptedAt);
	assert.ok(retried.ok && !retried.reused && retried.id !== sent.id);
	const fanOut = await sandbox.query("select technician_id from technician_booking_offers where request_id=$1 order by technician_id", [retried.id]);
	assert.deepEqual(fanOut.rows.map((row: { technician_id: string }) => row.technician_id), [tech, otherService].sort());
	const otherInput = { ...input, addressId: otherHome };
	const competing = await sendCustomerBookingRequest(db, otherCustomer, otherInput, atAcceptance);
	const otherSlot = await sendCustomerBookingRequest(db, otherCustomer, { ...otherInput, subcategoryId: switchboard, hour: 15, expectedChargePaise: 15000 }, atAcceptance);
	assert.ok(competing.ok && otherSlot.ok);
	const before = await readTechnicianBookingOffers(db, firstOwner, atAcceptance());
	assert.deepEqual(Object.keys(before.incoming.find((offer) => offer.id === retried.id)!).sort(),
		["category", "city", "coins", "date", "deadline", "hour", "id", "pin", "service"]);
	assert.equal((await readTechnicianBookingOffers(db, unknownOwner, atAcceptance())).incoming.length, 0);
	assert.equal(await actOnTechnicianBookingOffer(db, unknownOwner, retried.id, "accept", atAcceptance), "closed");
	assert.equal(await actOnTechnicianBookingOffer(db, firstOwner, sent.id, "accept", atAcceptance), "closed");
	assert.equal(await actOnTechnicianBookingOffer(db, firstOwner, retried.id, "accept", atAcceptance), "insufficient-coins");
	await sandbox.query("insert into technician_wallets(technician_id,balance) values ($1,3),($2,3)", [tech, otherService]);
	assert.equal(await actOnTechnicianBookingOffer(db, firstOwner, retried.id, "accept", atAcceptance), "accepted");
	assert.equal(await actOnTechnicianBookingOffer(db, secondOwner, retried.id, "accept", atAcceptance), "closed");
	assert.equal(await actOnTechnicianBookingOffer(db, firstOwner, retried.id, "accept", atAcceptance), "accepted");
	assert.equal(await actOnTechnicianBookingOffer(db, firstOwner, competing.id, "accept", atAcceptance), "unavailable");
	assert.equal(await actOnTechnicianBookingOffer(db, firstOwner, otherSlot.id, "accept", atAcceptance), "insufficient-coins");
	const paymentDeadline = acceptedAt + bookingPaymentWindowMs;
	const held = await readTechnicianBookingOffers(db, firstOwner, atAcceptance());
	assert.deepEqual([held.waiting[0].deadline, held.available, held.reserved], [paymentDeadline, "0.50", "2.50"]);
	assert.equal((await listCustomerBookingRequests(db, customer, atAcceptance())).rows[0].status, "accepted");
	assert.equal((await readAvailabilitySchedule(db, firstOwner, { date: input.date }, atAcceptance())).ok, true);
	assert.deepEqual((await saveAvailabilitySchedule(db, firstOwner, { date: input.date, hours: [10, 15] }, atAcceptance)),
		{ ok: false, reason: "reserved-slot", clock: { today: input.date, hour: 10 } });

	assert.equal(await actOnTechnicianBookingOffer(db, firstOwner, competing.id, "decline", atAcceptance), "declined");
	assert.equal(await actOnTechnicianBookingOffer(db, secondOwner, competing.id, "decline", atAcceptance), "declined");
	assert.equal((await listCustomerBookingRequests(db, otherCustomer, new Date(acceptedAt + 1))).rows.find((row) => row.id === competing.id)?.status, "expired");
	const after = await readTechnicianBookingOffers(db, firstOwner, new Date(paymentDeadline));
	assert.deepEqual([after.waiting.length, after.available, after.reserved], [0, "3.00", "0.00"]);
	assert.equal((await listCustomerBookingRequests(db, customer, new Date(paymentDeadline))).rows[0].status, "payment-expired");
	assert.deepEqual((await sandbox.query("select balance from technician_wallets where technician_id=$1", [tech])).rows, [{ balance: "3.00" }]);
	const replacement = await send({}, paymentDeadline);
	assert.ok(replacement.ok && !replacement.reused);
	assert.equal(await actOnTechnicianBookingOffer(db, firstOwner, replacement.id, "accept", () => new Date(paymentDeadline)), "accepted");
	assert.ok((await sandbox.query("select released_at from booking_reservations where request_id=$1", [retried.id])).rows[0].released_at);

	let orderCount = 0;
	let paymentStatus = "captured";
	let paymentAmount = 12500;
	const gateway = {
		keyId: "rzp_test_Booking",
		async createOrder() { orderCount++; return `order_Booking${orderCount}`; },
		async fetchPayment(id: string) {
			return { id, order_id: id === "pay_First" ? "order_Booking1" : "order_Booking2", status: paymentStatus, amount: paymentAmount, currency: "INR", amount_refunded: 0 };
		},
	};
	const paymentClock = () => new Date(paymentDeadline + 1000);
	assert.deepEqual(await beginBookingCheckout(db, gateway, otherCustomer, replacement.id, paymentClock), { ok: false, reason: "closed" });
	const checkout = await beginBookingCheckout(db, gateway, customer, replacement.id, paymentClock);
	assert.ok(checkout.ok);
	assert.equal(checkout.amount, 12500);
	assert.deepEqual(await beginBookingCheckout(db, gateway, customer, replacement.id, paymentClock), checkout);
	assert.equal(orderCount, 1);
	const paymentProof = { orderId: checkout.orderId, paymentId: "pay_First" };
	const keySecret = "test-booking-secret";
	const signed = {
		customerId: customer, requestId: replacement.id, keySecret,
		signature: createHmac("sha256", keySecret).update(`${checkout.orderId}|pay_First`).digest("hex"),
	};
	assert.equal(await verifyBookingPayment(db, gateway, { ...paymentProof, checkout: { ...signed, customerId: otherCustomer } }, paymentClock), "unknown");
	assert.equal(await verifyBookingPayment(db, gateway, { ...paymentProof, checkout: { ...signed, signature: "0".repeat(64) } }, paymentClock), "invalid");
	paymentAmount = 12499;
	assert.equal(await verifyBookingPayment(db, gateway, paymentProof, paymentClock), "invalid");
	paymentAmount = 12500;
	paymentStatus = "authorized";
	assert.equal(await verifyBookingPayment(db, gateway, paymentProof, paymentClock), "awaiting_capture");
	const accepted = (await listCustomerBookingRequests(db, customer, paymentClock())).rows[0];
	assert.equal(accepted.status, "accepted");
	assert.equal(accepted.technician, null);
	const customerChat = { role: "customer" as const, id: customer };
	const technicianChat = { role: "technician" as const, id: tech };
	const chatBooking = { requestId: replacement.id };
	assert.deepEqual(await readBookingChat(db, customerChat, chatBooking), { ok: false });
	assert.deepEqual(await readBookingChat(db, technicianChat, chatBooking), { ok: false });
	assert.deepEqual(await readTechnicianBookings(db, tech, "active"), []);
	paymentStatus = "captured";
	const ownedOrderGateway = { ...gateway, orderPayments: async () => [await gateway.fetchPayment("pay_First")] };
	assert.equal(await checkOwnedBookingPayment(db, ownedOrderGateway, otherCustomer, replacement.id), "unknown");
	assert.equal(await checkOwnedBookingPayment(db, ownedOrderGateway, customer, replacement.id, paymentClock), "paid");
	assert.equal(await verifyBookingPayment(db, gateway, { ...paymentProof, checkout: signed }, paymentClock), "paid");
	assert.equal(await verifyBookingPayment(db, gateway, paymentProof, paymentClock), "paid");
	const paid = (await listCustomerBookingRequests(db, customer, paymentClock())).rows[0];
	assert.equal(paid.status, "confirmed");
	assert.deepEqual(paid.technician, { name: "Technician", phone: "+919999900003" });
	const appointments = await readTechnicianBookings(db, tech, "active");
	assert.deepEqual(appointments.map(({ name, phone, address }) => [name, phone, address.addressLine]), [["Customer", "+919999900001", "House 1"]]);
	assert.deepEqual(await readTechnicianBookings(db, otherService, "active"), []);
	const chat = await readBookingChat(db, customerChat, chatBooking);
	assert.ok(chat.ok && chat.writable);
	assert.deepEqual(await readBookingChat(db, { role: "customer", id: otherCustomer }, chatBooking), { ok: false });
	assert.deepEqual(await readBookingChat(db, { role: "technician", id: otherService }, chatBooking), { ok: false });
	const text = { ...chatBooking, threadId: chat.threadId, clientMessageId: randomUUID(), body: "I will be home." };
	assert.equal(await writeBookingChat(db, customerChat, text), "sent");
	assert.equal(await writeBookingChat(db, customerChat, text), "sent");
	assert.equal(await writeBookingChat(db, customerChat, { ...text, body: "Different content" }), "conflict");
	const incoming = await readBookingChat(db, technicianChat, chatBooking);
	assert.ok(incoming.ok);
	assert.deepEqual(incoming.messages.map(({ body }) => body), ["I will be home."]);
	assert.equal((await readTechnicianBookings(db, tech, "active"))[0].unreadMessages, 1);
	assert.equal(await markBookingChatRead(db, technicianChat, {
		...chatBooking, threadId: chat.threadId, through: incoming.messages[0].id,
	}), true);
	assert.equal((await readTechnicianBookings(db, tech, "active"))[0].unreadMessages, 0);
	for (let i = 0; i < 25; i++) {
		assert.equal(await writeBookingChat(db, technicianChat, { ...text, clientMessageId: randomUUID(), body: `Reply ${i}` }), "sent");
	}
	const latest = await readBookingChat(db, customerChat, chatBooking);
	assert.ok(latest.ok && latest.nextBefore);
	assert.equal(latest.messages.length, 25);
	const earlier = await readBookingChat(db, customerChat, { ...chatBooking, before: latest.nextBefore });
	assert.ok(earlier.ok);
	assert.deepEqual(earlier.messages.map(({ body }) => body), ["I will be home."]);
	assert.deepEqual((await sandbox.query("select balance from technician_wallets where technician_id=$1", [tech])).rows, [{ balance: "0.50" }]);
	assert.equal((await readTechnicianBookingOffers(db, firstOwner, paymentClock())).reserved, "0.00");
	assert.equal((await saveAvailabilitySchedule(db, firstOwner, { date: input.date, hours: [10, 15] }, () => new Date(paymentDeadline + bookingPaymentWindowMs))).ok, false);

	const late = await sendCustomerBookingRequest(db, otherCustomer, otherInput, paymentClock);
	assert.ok(late.ok);
	assert.equal(await actOnTechnicianBookingOffer(db, secondOwner, late.id, "accept", paymentClock), "accepted");
	const lateOrder = await beginBookingCheckout(db, gateway, otherCustomer, late.id, paymentClock);
	assert.ok(lateOrder.ok);
	const lateClock = () => new Date(paymentClock().getTime() + bookingPaymentWindowMs);
	const latePayment = await gateway.fetchPayment("pay_Late");
	const workerGateway: BookingGateway = {
		...gateway,
		async orderPayments(id) {
			assert.equal(id, lateOrder.orderId);
			return [latePayment];
		},
		async createRefund() { throw new Error("Refund is due on the next sweep"); },
		async fetchRefund() { throw new Error("No refund yet"); },
	};
	assert.deepEqual(await reconcileBookingPayments(db, workerGateway, lateClock), { checked: 1, errors: 0 });
	assert.equal((await listCustomerBookingRequests(db, otherCustomer, lateClock())).rows[0].status, "payment-expired");
	assert.equal((await listCustomerBookingRequests(db, otherCustomer, lateClock())).rows[0].paymentStatus, "refund_pending");
	assert.deepEqual((await sandbox.query("select balance from technician_wallets where technician_id=$1", [otherService])).rows, [{ balance: "3.00" }]);
	const refundKeys: string[] = [];
	const refundGateway: Pick<BookingGateway, "createRefund" | "fetchRefund"> = {
		async createRefund(paymentId, amount, key) {
			refundKeys.push(key);
			if (refundKeys.length === 1) throw new Error("Response lost");
			return { id: "rfnd_Test", payment_id: paymentId, amount, currency: "INR", status: "pending" };
		},
		async fetchRefund(paymentId, id) { return { id, payment_id: paymentId, amount: 12500, currency: "INR", status: "processed" }; },
	};
	await assert.rejects(reconcileBookingRefund(db, refundGateway, late.id, lateClock()));
	await reconcileBookingRefund(db, refundGateway, late.id, lateClock());
	assert.equal((await listCustomerBookingRequests(db, otherCustomer, lateClock())).rows[0].paymentStatus, "refund_pending");
	assert.equal((await sandbox.query("select refunded_at from booking_payments where request_id=$1", [late.id])).rows[0].refunded_at, null);
	await reconcileBookingRefund(db, refundGateway, late.id, lateClock());
	assert.equal((await listCustomerBookingRequests(db, otherCustomer, lateClock())).rows[0].paymentStatus, "refunded");
	assert.equal(new Date((await sandbox.query("select refunded_at from booking_payments where request_id=$1", [late.id])).rows[0].refunded_at as string).getTime(), lateClock().getTime());
	assert.equal(refundKeys.length, 2);
	assert.equal(refundKeys[0], refundKeys[1]);

	const ambiguous = await sendCustomerBookingRequest(db, customer, { ...input, subcategoryId: switchboard, hour: 14, expectedChargePaise: 15000 }, lateClock);
	assert.ok(ambiguous.ok);
	assert.equal(await actOnTechnicianBookingOffer(db, secondOwner, ambiguous.id, "accept", lateClock), "accepted");
	let attempts = 0;
	const timedOut = { ...gateway, async createOrder(): Promise<string> { attempts++; throw new Error("Response lost"); } };
	assert.deepEqual(await beginBookingCheckout(db, timedOut, customer, ambiguous.id, lateClock), { ok: false, reason: "review" });
	assert.deepEqual(await beginBookingCheckout(db, timedOut, customer, ambiguous.id, lateClock), { ok: false, reason: "review" });
	assert.equal(attempts, 1);

	const emails: { destination: string; subject: string; code: string }[] = [];
	const mail = async (destination: string, subject: string, body: string) => {
		const code = /\bcode is ([0-9]{6})\b/.exec(body)?.[1];
		assert.ok(code);
		emails.push({ destination, subject, code });
	};
	const arrival = { ...chatBooking, stage: "arrival" as const };
	const completion = { ...chatBooking, stage: "completion" as const, outcome: "visit_only" as const };
	const originalVisitClock = () => new Date(`${input.date}T11:30:00+05:30`);
	const visitClock = () => new Date(`${input.date}T14:30:00+05:30`);
	const justBeforeVisit = () => new Date(visitClock().getTime() - 1);
	assert.deepEqual(await sendVisitCode(db, otherService, arrival, keySecret, mail, lateClock), { status: "closed" });
	for (const action of [arrival, completion]) {
		assert.deepEqual(await sendVisitCode(db, tech, action, keySecret, mail, lateClock), { status: "too-early" });
		assert.equal(await verifyVisitCode(db, tech, { ...action, code: "000000" }, keySecret, lateClock), "too-early");
	}
	assert.equal(emails.length, 0);
	assert.deepEqual(await sendVisitCode(db, tech, arrival, keySecret, mail, originalVisitClock), { status: "sent" });
	assert.equal(emails[0].destination, "customer@example.invalid");
	assert.match(emails[0].subject, /arrival/);
	const reopenedArrival = await sendVisitCode(db, tech, arrival, keySecret, mail, originalVisitClock);
	assert.equal(reopenedArrival.status, "cooldown");
	assert.equal(reopenedArrival.status === "cooldown" && reopenedArrival.codeAvailable, true);
	assert.equal(emails.length, 1);
	assert.deepEqual(await listRescheduleHours(db, otherCustomer, replacement.id, input.date, lateClock()), { ok: false });
	assert.deepEqual(await listRescheduleHours(db, customer, replacement.id, input.date, lateClock()), { ok: true, hours: [15] });
	const reschedule = { ...chatBooking, date: input.date, hour: 15, expectedDate: input.date, expectedHour: 12 };
	assert.equal(await saveBookingReschedule(db, customer, { ...reschedule, hour: 16 }, lateClock), "unavailable");
	assert.equal((await readTechnicianBookings(db, tech, "active"))[0].hour, 12);
	assert.equal(await saveBookingReschedule(db, customer, reschedule, originalVisitClock), "moved");
	assert.equal(await saveBookingReschedule(db, customer, reschedule, lateClock), "moved");
	assert.equal((await readTechnicianBookings(db, tech, "active"))[0].hour, 15);
	assert.equal((await sandbox.query("select count(*)::int as n from booking_reschedules")).rows[0].n, 1);
	assert.deepEqual(await sendVisitCode(db, tech, arrival, keySecret, mail, justBeforeVisit), { status: "too-early" });
	assert.equal(await verifyVisitCode(db, tech, { ...arrival, code: emails[0].code }, keySecret, justBeforeVisit), "too-early");
	assert.equal(await verifyVisitCode(db, tech, { ...arrival, code: emails[0].code }, keySecret, visitClock), "expired");
	assert.deepEqual(await sendVisitCode(db, tech, completion, keySecret, mail, visitClock), { status: "closed" });
	assert.deepEqual(await sendVisitCode(db, tech, arrival, keySecret, mail, visitClock), { status: "sent" });
	const invalidCode = emails[1].code === "000000" ? "111111" : "000000";
	assert.equal(await verifyVisitCode(db, tech, { ...arrival, code: invalidCode }, keySecret, visitClock), "incorrect");
	assert.equal(await verifyVisitCode(db, tech, { ...arrival, code: emails[1].code }, keySecret, visitClock), "verified");
	assert.equal(await verifyVisitCode(db, tech, { ...arrival, code: emails[1].code }, keySecret, visitClock), "closed");
	assert.equal(await saveBookingReschedule(db, customer, { ...reschedule, hour: 12 }, lateClock), "closed");
	assert.equal(await saveBookingReview(db, customer, { ...chatBooking, rating: 5 }), "unavailable");
	const complaint = { ...chatBooking, message: "Private test complaint." };
	assert.equal(await saveBookingComplaint(db, customer, complaint), "unavailable");
	assert.deepEqual(await sendVisitCode(db, tech, completion, keySecret, mail, visitClock), { status: "sent" });
	assert.equal(emails[2].destination, "customer@example.invalid");
	assert.match(emails[2].subject, /visit-only completion/);
	const changedOutcome = await sendVisitCode(db, tech, { ...completion, outcome: "completed" }, keySecret, mail, visitClock);
	assert.equal(changedOutcome.status, "cooldown");
	assert.equal(changedOutcome.status === "cooldown" && changedOutcome.codeAvailable, false);
	assert.equal(await verifyVisitCode(db, tech, { ...completion, outcome: "completed", code: emails[2].code }, keySecret, visitClock), "outcome-mismatch");
	assert.equal(await verifyVisitCode(db, tech, { ...completion, code: emails[2].code }, keySecret, visitClock), "verified");
	assert.deepEqual((await sandbox.query("select number from booking_invoices where request_id=$1", [replacement.id])).rows, []);
	const visitOnlySchedule = await readAvailabilitySchedule(db, firstOwner, { date: input.date }, lateClock());
	assert.ok(visitOnlySchedule.ok);
	assert.deepEqual(visitOnlySchedule.completedHours, []);
	assert.equal(await saveBookingReview(db, otherCustomer, { ...chatBooking, rating: 5 }), "unavailable");
	assert.equal(await saveBookingComplaint(db, otherCustomer, complaint), "unavailable");
	assert.equal(await saveBookingComplaint(db, customer, complaint), "saved");
	assert.equal(await saveBookingComplaint(db, customer, complaint), "already-submitted");
	assert.equal(await saveBookingReview(db, customer, { ...chatBooking, rating: 5, comment: "Visit went well." }), "saved");
	assert.equal(await saveBookingReview(db, customer, { ...chatBooking, rating: 2 }), "already-reviewed");
	assert.deepEqual((await readServiceReviews(db, fan)).map(({ rating, comment }) => [rating, comment]), [[5, "Visit went well."]]);
	assert.deepEqual((await readAdminBookingFeedback(db, "reviews", 1)).rows.map(({ message, rating }) => [message, rating]), [["Visit went well.", 5]]);
	assert.deepEqual((await readAdminBookingFeedback(db, "complaints", 1)).rows.map(({ message, rating }) => [message, rating]), [[complaint.message, null]]);
	assert.deepEqual((await sandbox.query("select balance from technician_wallets where technician_id=$1", [tech])).rows, [{ balance: "0.50" }]);

	await sandbox.query("update technician_service_categories set is_enabled=false, disabled_reason='Test' where technician_id=$1", [tech]);
	assert.deepEqual(await bookingAvailableHours(db, customer, input, lateClock()), [12]);
	const closedChat = await readBookingChat(db, customerChat, chatBooking);
	assert.ok(closedChat.ok && !closedChat.writable);
	assert.equal(await writeBookingChat(db, customerChat, { ...text, clientMessageId: randomUUID() }), "closed");
	assert.equal((await readTechnicianBookings(db, tech, "completed"))[0].status, "visit_only");
	await sandbox.query("update customer_booking_requests set status='cancelled' where id=$1", [replacement.id]);
	assert.deepEqual(await readTechnicianBookings(db, tech, "completed"), []);
	assert.equal((await readTechnicianBookings(db, tech, "cancelled"))[0].status, "cancelled");
	await sandbox.query("update booking_reservations set technician_id=$1 where request_id=$2", [otherService, replacement.id]);
	assert.deepEqual(await readBookingChat(db, technicianChat, chatBooking), { ok: false });
	const replacementChat = await readBookingChat(db, { role: "technician", id: otherService }, chatBooking);
	assert.ok(replacementChat.ok && replacementChat.threadId !== chat.threadId);
	assert.deepEqual(replacementChat.messages, []);
	await sandbox.query("update booking_reservations set technician_id=$1 where request_id=$2", [tech, replacement.id]);
	const returnedChat = await readBookingChat(db, technicianChat, chatBooking);
	assert.ok(returnedChat.ok && returnedChat.threadId !== chat.threadId);
	assert.deepEqual(returnedChat.messages, []);

	// Reuse the paid fixture to exercise the other closure outcome.
	await sandbox.query("update customer_booking_requests set status='confirmed', closed_at=null where id=$1", [replacement.id]);
	const serviceCompletion = { ...completion, outcome: "completed" as const };
	assert.deepEqual(await sendVisitCode(db, tech, serviceCompletion, keySecret, mail, visitClock), { status: "sent" });
	const verification = { ...serviceCompletion, code: emails[3].code };
	assert.equal(await verifyVisitCode(db, tech, verification, keySecret, visitClock), "verified");
	assert.equal(await verifyVisitCode(db, tech, verification, keySecret, visitClock), "closed");
	const historyClock = new Date(`${input.date}T20:00:00Z`);
	const completedSchedule = await readAvailabilitySchedule(db, firstOwner, { date: input.date }, historyClock);
	const otherSchedule = await readAvailabilitySchedule(db, secondOwner, { date: input.date }, historyClock);
	assert.ok(completedSchedule.ok && otherSchedule.ok);
	assert.deepEqual(completedSchedule.completedHours, [15]);
	assert.deepEqual(otherSchedule.completedHours, []);
	assert.deepEqual((await sandbox.query(`select recipient_email, amount_paise, provider_payment_id
		from booking_invoices where request_id=$1`, [replacement.id])).rows, [
		{ recipient_email: "customer@example.invalid", amount_paise: 12500, provider_payment_id: "pay_First" },
	]);
	let invoiceTime = visitClock().getTime();
	const invoiceClock = () => new Date(invoiceTime);
	let sends = 0;
	const sendInvoice = async () => {
		sends++;
		if (sends === 1) throw new Error("SMTP temporarily unavailable");
	};
	assert.equal(await deliverBookingInvoice(db, replacement.id, sendInvoice, invoiceClock), "failed");
	assert.equal(await deliverBookingInvoice(db, replacement.id, sendInvoice, invoiceClock), "skipped");
	invoiceTime += 2 * 60_000;
	const deliveries = await Promise.all([
		deliverBookingInvoice(db, replacement.id, sendInvoice, invoiceClock),
		deliverBookingInvoice(db, replacement.id, sendInvoice, invoiceClock),
	]);
	assert.deepEqual(deliveries.sort(), ["sent", "skipped"]);
	assert.equal(await deliverBookingInvoice(db, replacement.id, sendInvoice, invoiceClock), "skipped");
	assert.equal(sends, 2);
});
