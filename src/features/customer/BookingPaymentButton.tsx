import { useState } from "react";
import { Button } from "#/components/ui/Button";
import { loadRazorpayCheckout } from "#/features/subscriptions/razorpayCheckout";
import { checkCustomerBookingPayment, startCustomerBookingCheckout, verifyCustomerBookingCheckout } from "#/server/features/bookings/customer-requests";

type Notify = (tone: "success" | "error", text: string) => void;
const messages = {
	disabled: "Razorpay booking payments are unavailable.",
	closed: "This payment window ended. Check My Bookings before paying.",
	unavailable: "The technician is no longer available for this booking.",
	review: "This payment attempt is being checked. Check My Bookings before trying again.",
};

export function BookingPaymentButton({ requestId, enabled, refresh, notify }: {
	requestId: string; enabled: boolean; refresh: () => Promise<void>; notify: Notify;
}) {
	const [busy, setBusy] = useState(false);

	async function openCheckout() {
		if (busy || !enabled) return;
		setBusy(true);
		try {
			const Razorpay = await loadRazorpayCheckout();
			const order = await startCustomerBookingCheckout({ data: { requestId } });
			if (!order.ok || order.expiresInSeconds <= 0) {
				notify("error", messages[order.ok ? "closed" : order.reason]);
				setBusy(false);
				await refresh().catch(() => {});
				return;
			}
			let verifying = false;
			new Razorpay({
				key: order.keyId,
				order_id: order.orderId,
				amount: order.amount,
				currency: "INR",
				name: "Technosys",
				description: order.name,
				timeout: order.expiresInSeconds,
				modal: { ondismiss: () => {
					if (verifying) return;
					setBusy(false);
					void refresh().catch(() => {});
				} },
				handler: async (proof) => {
					verifying = true;
					try {
						const result = await verifyCustomerBookingCheckout({ data: {
							requestId,
							orderId: proof.razorpay_order_id,
							paymentId: proof.razorpay_payment_id,
							signature: proof.razorpay_signature,
						} });
						if (result === "paid") notify("success", "Payment verified. Your booking is confirmed.");
						else if (result === "refund_pending" || result === "refunded" || result === "refund_review") {
							notify("error", "The booking could not be confirmed. Check the refund status in My Bookings.");
						} else {
							notify("error", "Payment hasn’t been verified yet. Check My Bookings before trying again.");
						}
						await refresh();
					} catch {
						notify("error", "Payment status couldn’t be checked. View My Bookings before trying again.");
					} finally {
						setBusy(false);
					}
				},
			}).open();
		} catch {
			setBusy(false);
			notify("error", "Couldn’t open Razorpay Checkout. Try again.");
		}
	}

	return <Button size="sm" isLoading={busy} disabled={!enabled} onClick={() => void openCheckout()}>Make Payment</Button>;
}

export function CheckBookingPayment({ requestId, refresh, notify }: {
	requestId: string; refresh: () => Promise<void>; notify: Notify;
}) {
	const [checking, setChecking] = useState(false);
	async function check() {
		setChecking(true);
		try {
			const result = await checkCustomerBookingPayment({ data: { requestId } });
			if (result === "paid") notify("success", "Payment verified. Your booking is confirmed.");
			else if (result === "refund_pending" || result === "refund_review" || result === "refunded") {
				notify("error", "The booking wasn’t confirmed. Check the refund status in My Bookings.");
			} else {
				notify("error", "Razorpay hasn’t confirmed a captured payment for this booking yet.");
			}
			await refresh();
		} catch {
			notify("error", "Couldn’t check the payment. Try again.");
		} finally {
			setChecking(false);
		}
	}
	return <Button size="sm" variant="outline" isLoading={checking} onClick={() => void check()}>Check payment</Button>;
}
