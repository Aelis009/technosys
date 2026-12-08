interface CheckoutOptions {
	key: string;
	order_id: string;
	amount: number;
	currency: "INR";
	name: string;
	description: string;
	timeout?: number;
	handler: (payment: {
		razorpay_order_id: string;
		razorpay_payment_id: string;
		razorpay_signature: string;
	}) => void;
	modal: { ondismiss: () => void };
}

type RazorpayWindow = Window & {
	Razorpay?: new (options: CheckoutOptions) => { open: () => void };
};
let loading: Promise<void> | undefined;

export async function loadRazorpayCheckout() {
	const browser = window as RazorpayWindow;
	if (!browser.Razorpay) {
		loading ??= new Promise<void>((resolve, reject) => {
			const script = document.createElement("script");
			script.src = "https://checkout.razorpay.com/v1/checkout.js";
			script.async = true;
			const failed = () => {
				clearTimeout(timeout);
				script.remove();
				reject(new Error("Checkout could not load."));
			};
			const timeout = window.setTimeout(failed, 10_000);
			script.onerror = failed;
			script.onload = () => {
				clearTimeout(timeout);
				if (browser.Razorpay) resolve();
				else failed();
			};
			document.head.append(script);
		}).catch((error) => {
			loading = undefined;
			throw error;
		});
		await loading;
	}
	if (!browser.Razorpay) throw new Error("Checkout could not load.");
	return browser.Razorpay;
}
