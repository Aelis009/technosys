import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Package } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { PublicLayout } from "#/components/layout/PublicLayout";
import { TechnicianLayout } from "#/components/layout/TechnicianLayout";
import { Button } from "#/components/ui/Button";
import { Pagination } from "#/components/ui/Pagination";
import { Toast } from "#/components/ui/Toast";
import { useToast } from "#/components/ui/useToast";
import { accountScope, liveQuery, useAccountScope } from "#/features/live/live-query";
import { PackageCard } from "#/features/subscriptions/PackageCard";
import { PackageStats } from "#/features/subscriptions/PackageStats";
import { loadRazorpayCheckout } from "#/features/subscriptions/razorpayCheckout";
import { TechnicianStatus } from "#/features/technician/TechnicianStatus";
import { technicianWorkspaceAccess } from "#/features/technician/workspace-access";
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
	beforeLoad: technicianWorkspaceAccess,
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
const technicianSubscriptionsQuery = (scope: string, data: ReturnType<typeof historySearch.parse>) =>
	liveQuery(scope, ["technician-subscriptions", data], ["wallet"], ({ signal }) => getTechnicianSubscriptions({ data, signal }));

function TechnicianSubscriptions() {
	const { entry, pendingVerification } = Route.useRouteContext();
	const initial = Route.useLoaderData();
	const search = Route.useSearch();
	const scope = useAccountScope();
	const { data, refetch } = useQuery({
		...technicianSubscriptionsQuery(scope ?? "signed-out", search),
		initialData: initial ?? undefined,
		enabled: Boolean(scope && entry.status === "authenticated" && entry.user.roles.includes("technician") && entry.eligible),
	});
	const navigate = Route.useNavigate();
	const [busyPlan, setBusyPlan] = useState<string | null>(null);
	const checkout = useRef<AbortController | null>(null);
	useEffect(() => () => checkout.current?.abort(), []);
	const [refreshing, setRefreshing] = useState(false);
	const [notice, setNotice] = useState("");
	const { toast, notify, dismissToast } = useToast();
	if (pendingVerification) return <TechnicianStatus />;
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

	function showPaymentStatus(status: Awaited<ReturnType<typeof checkSubscriptionPurchase>>) {
		if (status === "paid") {
			notify("success", "Payment confirmed. Wallet balance updated.");
		} else if (status === "unpaid") {
			setNotice("Checkout closed. Check Purchase History for the payment status.");
		} else if (status === "pending") {
			setNotice("Your payment is still processing. Use Refresh status in Purchase History before trying again.");
		} else {
			notify("error", "Could not verify the payment. Use Refresh status in Purchase History.");
		}
	}

	async function buy(packageId: string) {
		if (busyPlan === packageId || !data?.checkoutReady) return;
		// A plan switch during setup must not open a second Razorpay dialog.
		checkout.current?.abort();
		checkout.current = new AbortController();
		const { signal } = checkout.current;
		setBusyPlan(packageId);
		setNotice("");
		try {
			const Razorpay = await loadRazorpayCheckout();
			if (signal.aborted) return;
			const order = await beginSubscriptionPurchase({ data: { packageId }, signal });
			if (signal.aborted) return;
			if (!order) throw new Error();
			if (order.status !== "checkout") {
				setBusyPlan(null);
				showPaymentStatus(order.status);
				void refetch();
				return;
			}
			let confirming = false;
			new Razorpay({
				key: order.keyId,
				order_id: order.orderId,
				amount: order.amount,
				currency: "INR",
				name: "Technosys",
				description: order.name,
				modal: {
					ondismiss: async () => {
						if (confirming || signal.aborted) return;
						const status = await checkSubscriptionPurchase({ data: { purchaseId: order.purchaseId } })
							.catch(() => "unavailable" as const);
						if (!signal.aborted && !confirming) {
							showPaymentStatus(status);
							setBusyPlan(null);
						}
						void refetch();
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
						else if (!signal.aborted) setNotice("Payment is not confirmed yet. Use Refresh status in Purchase History before trying again.");
						await refetch();
					} catch {
						notify("error", "Could not verify the payment. Use Refresh status in Purchase History.");
					} finally {
						if (!signal.aborted) setBusyPlan(null);
					}
				},
			}).open();
		} catch {
			if (signal.aborted) return;
			notify("error", "Unable to open Razorpay checkout. Try again later.");
			setBusyPlan(null);
		}
	}

	async function refreshHistory() {
		if (refreshing || !data) return;
		setRefreshing(true);
		setNotice("");
		try {
			const pending = data.checkoutReady ? data.history.filter((row) => !row.paidAt) : [];
			const results = await Promise.allSettled(
				pending.map((row) => checkSubscriptionPurchase({ data: { purchaseId: row.id } })),
			);
			await refetch({ throwOnError: true });
			if (results.some((result) => result.status === "rejected" || result.value === "unavailable")) {
				notify("error", "Some payments couldn’t be verified. Try refreshing again later.");
			} else if (results.some((result) => result.status === "fulfilled" && result.value === "paid")) {
				notify("success", "Payment confirmed. Wallet balance updated.");
			}
		} catch {
			notify("error", "Could not refresh purchase history.");
		} finally {
			setRefreshing(false);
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
		>
			{data ? (
				<div className="mx-auto max-w-5xl space-y-7">
					<Toast message={toast} onDismiss={dismissToast} />
					<PackageStats plans={data.plans.length} paid={data.paid} total={data.total} />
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
					<section aria-labelledby="available-plans" className="space-y-6">
						<div>
							<h1 id="available-plans" className="flex items-center gap-2.5 text-xl font-bold tracking-tight text-slate-950 sm:text-2xl">
								<Package aria-hidden="true" className="size-6 shrink-0 text-brand-500" />
								Available Subscription Plans
							</h1>
							<p className="mt-2 text-sm text-slate-600">Choose a one-time coin top-up that fits your workload.</p>
						</div>
						{data.plans.length ? (
							<div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
								{data.plans.map((plan) => (
									<PackageCard key={plan.id} plan={plan}>
										<Button
											disabled={!data.checkoutReady}
											isLoading={busyPlan === plan.id}
											onClick={() => void buy(plan.id)}
										>
											Buy now
										</Button>
									</PackageCard>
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
								onClick={() => void refreshHistory()}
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
