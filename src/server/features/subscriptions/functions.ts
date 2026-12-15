import { createServerFn } from "@tanstack/react-start";
import { csrfMiddleware } from "../../auth/csrfMiddleware.ts";
import {
	checkoutProofInput,
	historySearch,
	packageIdInput,
	packageInput,
	packageSearch,
	packageStatusInput,
	purchaseIdInput,
} from "./model.ts";

async function privateResponse() {
	const { setResponseHeader } = await import("@tanstack/react-start/server");
	setResponseHeader("Cache-Control", "private, no-store");
}

export const getAdminPackages = createServerFn({ method: "GET" })
	.validator((raw: unknown) => packageSearch.parse(raw))
	.handler(async ({ data }) => {
		await privateResponse();
		const { requireRole } = await import("../../auth/session.ts");
		await requireRole("admin");
		const { listPackages } = await import("./store.server.ts");
		return listPackages(data);
	});

export const saveAdminPackage = createServerFn({ method: "POST" })
	.middleware([csrfMiddleware])
	.validator((raw: unknown) => packageInput.parse(raw))
	.handler(async ({ data }) => {
		await privateResponse();
		const { requireRole } = await import("../../auth/session.ts");
		await requireRole("admin");
		const { savePackage } = await import("./store.server.ts");
		try {
			return { ok: await savePackage(data) };
		} catch {
			return { ok: false };
		}
	});

export const changeAdminPackageStatus = createServerFn({ method: "POST" })
	.middleware([csrfMiddleware])
	.validator((raw: unknown) => packageStatusInput.parse(raw))
	.handler(async ({ data }) => {
		await privateResponse();
		const { requireRole } = await import("../../auth/session.ts");
		await requireRole("admin");
		const { setPackageStatus } = await import("./store.server.ts");
		return { ok: await setPackageStatus(data.id, data.isActive) };
	});

export const getTechnicianSubscriptions = createServerFn({ method: "GET" })
	.validator((raw: unknown) => historySearch.parse(raw))
	.handler(async ({ data }) => {
		await privateResponse();
		const { requireApprovedActiveTechnician } = await import(
			"../../auth/guards.ts"
		);
		const { technicianProfileId } = await requireApprovedActiveTechnician();
		const { readTechnicianSubscriptions } = await import("./store.server.ts");
		const { getRazorpayTestAccess } = await import("./razorpay.server.ts");
		const access = getRazorpayTestAccess();
		return {
			...(await readTechnicianSubscriptions(
				technicianProfileId,
				data.page ?? 1,
			)),
			checkoutReady: access.ok,
			checkoutUnavailableReason: access.ok ? null : access.reason,
		};
	});

export const beginSubscriptionPurchase = createServerFn({ method: "POST" })
	.middleware([csrfMiddleware])
	.validator((raw: unknown) => packageIdInput.parse(raw))
	.handler(async ({ data }) => {
		await privateResponse();
		const { requireApprovedActiveTechnician } = await import(
			"../../auth/guards.ts"
		);
		const { technicianProfileId } = await requireApprovedActiveTechnician();
		const { createGatewayOrder, getRazorpayTestAccess, listGatewayOrderPayments } = await import(
			"./razorpay.server.ts"
		);
		const config = getRazorpayTestAccess();
		if (!config.ok) return null;
		const { startPurchase, checkOwnedPurchase } = await import("./store.server.ts");
		try {
			const purchase = await startPurchase(
				technicianProfileId,
				data.packageId,
				(amount, receipt) => createGatewayOrder(config, amount, receipt),
			);
			if (!purchase) return null;
			const { order, reused } = purchase;
			// A missed callback can leave a captured Razorpay order locally unpaid.
			// Reconcile outside the order creation lock before returning it to checkout.
			if (reused) {
				const status = await checkOwnedPurchase(
					technicianProfileId, order.id,
					(orderId) => listGatewayOrderPayments(config, orderId),
				);
				if (status !== "unpaid") return { status };
			}
			return {
				status: "checkout" as const,
				purchaseId: order.id,
				orderId: order.providerOrderId,
				amount: order.pricePaise,
				name: order.packageName,
				keyId: config.keyId,
			};
		} catch {
			console.error("Unable to create a subscription checkout.");
			return null;
		}
	});

export const verifySubscriptionCheckout = createServerFn({ method: "POST" })
	.middleware([csrfMiddleware])
	.validator((raw: unknown) => checkoutProofInput.parse(raw))
	.handler(async ({ data }) => {
		await privateResponse();
		const { requireApprovedActiveTechnician } = await import(
			"../../auth/guards.ts"
		);
		const { technicianProfileId } = await requireApprovedActiveTechnician();
		const { getGatewayPayment, getRazorpayTestAccess, validRazorpaySignature } =
			await import("./razorpay.server.ts");
		const config = getRazorpayTestAccess();
		if (!config.ok) return { ok: false };
		const { getOwnedPurchase, applyCapturedPayment } = await import(
			"./store.server.ts"
		);
		try {
			const order = await getOwnedPurchase(technicianProfileId, data.orderId);
			if (
				!order ||
				!validRazorpaySignature(
					`${order.providerOrderId}|${data.paymentId}`,
					data.signature,
					config.secret,
				)
			)
				return { ok: false };
			const payment = await getGatewayPayment(config, data.paymentId);
			if (
				payment.id !== data.paymentId ||
				payment.order_id !== order.providerOrderId
			)
				return { ok: false };
			return {
				ok:
					(await applyCapturedPayment(payment, technicianProfileId)) === "paid",
			};
		} catch {
			console.error("Unable to verify a subscription payment.");
			return { ok: false };
		}
	});

export const checkSubscriptionPurchase = createServerFn({ method: "POST" })
	.middleware([csrfMiddleware])
	.validator(purchaseIdInput)
	.handler(async ({ data }) => {
		await privateResponse();
		const { requireApprovedActiveTechnician } = await import("../../auth/guards.ts");
		const { technicianProfileId } = await requireApprovedActiveTechnician();
		const { getRazorpayTestAccess, listGatewayOrderPayments } = await import("./razorpay.server.ts");
		const credentials = getRazorpayTestAccess();
		if (!credentials.ok) return "unavailable" as const;
		const { checkOwnedPurchase } = await import("./store.server.ts");
		return checkOwnedPurchase(
			technicianProfileId, data.purchaseId,
			(orderId) => listGatewayOrderPayments(credentials, orderId),
		);
	});
