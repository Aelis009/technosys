import { useQuery } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useState } from "react";
import { PublicLayout } from "#/components/layout/PublicLayout";
import { TechnicianLayout } from "#/components/layout/TechnicianLayout";
import { Button } from "#/components/ui/Button";
import { Pagination } from "#/components/ui/Pagination";
import { Toast } from "#/components/ui/Toast";
import { useToast } from "#/components/ui/useToast";
import { accountScope, liveQuery, useAccountScope } from "#/features/live/live-query";
import { PackageStats } from "#/features/subscriptions/PackageStats";
import { loadRazorpayCheckout } from "#/features/subscriptions/razorpayCheckout";
import { getRouteEntry } from "#/server/auth/state";
import {
	beginSubscriptionPurchase,
	checkSubscriptionPurchase,
	getTechnicianSubscriptions,
	verifySubscriptionCheckout,
} from "#/server/features/subscriptions/functions";
import {
	formatPrice,
	historyPageSize,
	historySearch,
} from "#/server/features/subscriptions/model";

export const Route = createFileRoute("/technician/subscription")({
	validateSearch: (raw) => historySearch.safeParse(raw).data ?? {},
	beforeLoad: ({ context }) => {
		const entry = getRouteEntry(context.auth);
		if (entry.status === "guest") throw redirect({ to: "/technician/login" });
		if (
			entry.status === "authenticated" &&
			entry.user.roles.includes("technician") &&
			!entry.eligible
		)
			throw redirect({ to: "/technician/status" });
		return { entry };
	},
	loaderDeps: ({ search }) => search,
	loader: ({ context: { entry, auth, queryClient }, deps }) => {
		const scope = accountScope(auth);
		return scope && entry.status === "authenticated" && entry.user.roles.includes("technician") && entry.eligible
			? queryClient.fetchQuery(technicianSubscriptionsQuery(scope, deps)).catch(() => null)
			: null;
	},
	component: TechnicianSubscriptions,
});

const purchaseDate = new Intl.DateTimeFormat("en-IN", {
	dateStyle: "medium",
	timeStyle: "short",
	timeZone: "Asia/Kolkata",
});
const planColors = ["bg-blue-700", "bg-violet-700", "bg-fuchsia-700"];
const technicianSubscriptionsQuery = (scope: string, data: ReturnType<typeof historySearch.parse>) =>
	liveQuery(scope, ["technician-subscriptions", data], ["wallet"], ({ signal }) => getTechnicianSubscriptions({ data, signal }));

function TechnicianSubscriptions() {
	const { entry } = Route.useRouteContext();
	const initial = Route.useLoaderData();
	const search = Route.useSearch();
	const scope = useAccountScope();
	const { data, refetch } = useQuery({
		...technicianSubscriptionsQuery(scope ?? "signed-out", search),
		initialData: initial ?? undefined,
		enabled: Boolean(scope && entry.status === "authenticated" && entry.user.roles.includes("technician") && entry.eligible),
	});
	const navigate = Route.useNavigate();
	const [busy, setBusy] = useState<string | null>(null);
	const [refreshing, setRefreshing] = useState(false);
	const [checking, setChecking] = useState<Partial<Record<string, boolean>>>({});
	const [notice, setNotice] = useState("");
	const { toast, notify, dismissToast } = useToast();
	if (
		entry.status !== "authenticated" ||
		!entry.user.roles.includes("technician") ||
		!entry.eligible
	)
		return (
			<PublicLayout>
				<p role="alert">
					{entry.status === "unavailable"
						? "Session unavailable. Try again later."
						: "You do not have permission to view this page."}
				</p>
			</PublicLayout>
		);

	async function buy(packageId: string) {
		if (busy || !data?.checkoutReady) return;
		setBusy(packageId);
		setNotice("");
		try {
			const Razorpay = await loadRazorpayCheckout();
			const order = await beginSubscriptionPurchase({ data: { packageId } });
			if (!order) throw new Error();
			let confirming = false;
			new Razorpay({
				key: order.keyId,
				order_id: order.orderId,
				amount: order.amount,
				currency: "INR",
				name: "Technosys",
				description: order.name,
				modal: {
					ondismiss: () => {
						if (!confirming) {
							setBusy(null);
							setNotice(
								"Checkout closed. Check Purchase History for the payment status.",
							);
							void refetch();
						}
					},
				},
				handler: async (payment) => {
					confirming = true;
					try {
						const { ok } = await verifySubscriptionCheckout({
							data: {
								orderId: payment.razorpay_order_id,
								paymentId: payment.razorpay_payment_id,
								signature: payment.razorpay_signature,
							},
						});
						if (ok) notify("success", "Payment confirmed. Coins added to your wallet.");
						else setNotice("Payment is not confirmed yet. Use Check payment in Purchase History before trying again.");
						await refetch();
					} catch {
						notify("error", "Could not refresh the payment status. Use Check payment in Purchase History.");
					} finally {
						setBusy(null);
					}
				},
			}).open();
		} catch {
			notify("error", "Unable to open Razorpay checkout. Try again later.");
			setBusy(null);
		}
	}

	async function checkPayment(purchaseId: string) {
		if (checking[purchaseId]) return;
		setChecking((current) => ({ ...current, [purchaseId]: true }));
		setNotice("");
		try {
			const result = await checkSubscriptionPurchase({ data: { purchaseId } });
			if (result === "paid") {
				notify("success", "Payment confirmed. Coins added to your wallet.");
				await refetch();
			} else if (result === "pending") {
				setNotice("Razorpay hasn’t confirmed a captured payment for this purchase yet.");
			} else {
				notify("error", "This payment couldn’t be verified.");
			}
		} catch {
			notify("error", "Could not check this payment. Try again.");
		} finally {
			setChecking((current) => ({ ...current, [purchaseId]: false }));
		}
	}

	return (
		<TechnicianLayout
			user={{
				...entry.user,
				technicianStatus: entry.profile,
				profileImageUrl: entry.profile?.hasPhoto
					? `/api/technician/profile-photo/${entry.profile.id}`
					: null,
			}}
			coinBalance={data?.balance}
			pageTitle="Coin Packages"
			pageDescription="Buy one-time coin packages and view your purchase history."
		>
			{data ? (
				<div className="space-y-6">
					<Toast message={toast} onDismiss={dismissToast} />
					<PackageStats
						stats={[
							{ label: "Wallet balance", value: `${data.balance} coins` },
							{ label: "Available plans", value: data.plans.length },
							{ label: "Successful purchases", value: data.paid },
						]}
					/>
					{!data.checkoutReady && (
						<p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
							{data.checkoutUnavailableReason === "test-mode-only"
								? "Coin checkout currently accepts Razorpay Test Mode keys only."
								: "Coin checkout is unavailable. The Razorpay Test Mode Key ID and Key Secret are required."}
						</p>
					)}
					{notice && (
						<output className="block rounded-lg bg-blue-50 p-3 text-sm text-blue-900">
							{notice}
						</output>
					)}
					<section aria-labelledby="available-plans" className="space-y-3">
						<h2 id="available-plans" className="text-lg font-semibold">
							Available Subscription Plans
						</h2>
						{data.plans.length ? (
							<div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
								{data.plans.map((plan, index) => (
									<article
										className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
										key={plan.id}
									>
										<h3
											className={`${planColors[index % planColors.length]} break-words px-5 py-4 font-semibold text-white`}
										>
											{plan.name}
										</h3>
										<div className="flex flex-1 flex-col gap-3 p-5">
											<p className="text-2xl font-bold">
												{formatPrice(plan.pricePaise)}
											</p>
											<p className="font-medium text-amber-800">
												{plan.coins} coins
											</p>
											<p className="flex-1 whitespace-pre-line break-words text-sm text-slate-600">
												{plan.description || "One-time wallet top-up."}
											</p>
											<Button
												fullWidth
												disabled={!data.checkoutReady || !!busy}
												isLoading={busy === plan.id}
												onClick={() => void buy(plan.id)}
											>
												Buy now
											</Button>
										</div>
									</article>
								))}
							</div>
						) : (
							<p className="text-slate-600">
								No subscription packages available.
							</p>
						)}
					</section>
					<section
						aria-labelledby="purchase-history"
						className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5"
					>
						<div className="flex flex-wrap items-center justify-between gap-2">
							<h2 id="purchase-history" className="text-lg font-semibold">
								Purchase History
							</h2>
							<Button
								variant="outline"
								size="sm"
								isLoading={refreshing}
								onClick={() => {
									setRefreshing(true);
									void refetch({ throwOnError: true })
										.catch(() => notify("error", "Could not refresh purchase history."))
										.finally(() => setRefreshing(false));
								}}
							>
								Refresh status
							</Button>
						</div>
						{data.history.length ? (
							<ul className="divide-y divide-slate-100">
								{data.history.map((row) => (
									<li
										className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
										key={row.id}
									>
										<div>
											<p className="break-words font-semibold">{row.name}</p>
											<p className="text-slate-600">
												{row.coins} coins · {formatPrice(row.amount)}
											</p>
										</div>
										<div>
											<p
												className={
													row.paidAt
														? "font-medium text-green-700"
														: "font-medium text-amber-800"
												}
											>
												{row.paidAt
													? "Successful"
													: "Awaiting payment confirmation"}
											</p>
											<p className="text-slate-600">
												{purchaseDate.format(row.paidAt ?? row.createdAt)}
											</p>
										</div>
										{!row.paidAt && data.checkoutReady && (
											<Button
												variant="outline"
												size="sm"
												isLoading={!!checking[row.id]}
												aria-label={`Check payment for ${row.name}`}
												onClick={() => void checkPayment(row.id)}
											>
												Check payment
											</Button>
										)}
									</li>
								))}
							</ul>
						) : (
							<p className="text-sm text-slate-600">No purchases yet.</p>
						)}
						<Pagination
							page={data.page}
							pageSize={historyPageSize}
							totalItems={data.total}
							onPageChange={(page) => void navigate({ search: { page } })}
						/>
					</section>
				</div>
			) : (
				<p role="alert">
					Subscriptions unavailable. Check your connection and try again.
				</p>
			)}
		</TechnicianLayout>
	);
}
