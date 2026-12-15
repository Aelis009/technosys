import { useQuery } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import {
	CircleCheckBig,
	CirclePause,
	Coins,
	Package,
	Pencil,
	Plus,
	Search,
	Sparkles,
} from "lucide-react";
import { type FormEvent, useRef, useState } from "react";
import { AdminLayout } from "#/components/layout/AdminLayout";
import { PublicLayout } from "#/components/layout/PublicLayout";
import { Button } from "#/components/ui/Button";
import {
	FormField,
	SelectInput,
	TextareaInput,
	TextInput,
} from "#/components/ui/FormField";
import { Modal } from "#/components/ui/Modal";
import { Pagination } from "#/components/ui/Pagination";
import {
	Toast,
} from "#/components/ui/Toast";
import { useToast } from "#/components/ui/useToast";
import { adminPackagesQuery } from "#/features/admin/admin-queries";
import { accountScope, useAccountScope } from "#/features/live/live-query";
import { PackageCard } from "#/features/subscriptions/PackageCard";
import { PackageStats } from "#/features/subscriptions/PackageStats";
import { getRouteEntry } from "#/server/auth/state";
import {
	changeAdminPackageStatus,
	saveAdminPackage,
} from "#/server/features/subscriptions/functions";
import {
	formatPrice,
	packageInput,
	packagePageSize,
	packageSearch,
} from "#/server/features/subscriptions/model";

export const Route = createFileRoute("/admin/subscriptions")({
	validateSearch: (raw) => packageSearch.safeParse(raw).data ?? {},
	beforeLoad: ({ context }) => {
		const entry = getRouteEntry(context.auth);
		if (entry.status === "guest") throw redirect({ to: "/technician/login" });
		return { entry };
	},
	loaderDeps: ({ search }) => search,
	loader: ({ context: { auth, entry, queryClient }, deps }) => {
		const scope = accountScope(auth);
		return scope && entry.status === "authenticated" && entry.user.roles.includes("admin")
			? queryClient.fetchQuery(adminPackagesQuery(scope, deps)).catch(() => null)
			: null;
	},
	component: AdminSubscriptions,
});

type Pack = NonNullable<
	ReturnType<typeof Route.useLoaderData>
>["items"][number];
type Draft = {
	id?: string;
	name: string;
	description: string;
	price: string;
	coins: string;
};
const blank: Draft = { name: "", description: "", price: "", coins: "" };

const templates = [
	{
		name: "Classic",
		detail: "Starter top-up",
		price: "199.00",
		coins: "15",
		icon: Coins,
		tone: "bg-blue-50 text-blue-600",
	},
	{
		name: "Premium",
		detail: "Mid-tier top-up",
		price: "1099.00",
		coins: "60",
		icon: Sparkles,
		tone: "bg-violet-50 text-violet-600",
	},
	{
		name: "Enterprise",
		detail: "High-volume top-up",
		price: "2599.00",
		coins: "150",
		icon: Package,
		tone: "bg-orange-50 text-orange-600",
	},
] as const;

function AdminSubscriptions() {
	const { entry } = Route.useRouteContext();
	const initial = Route.useLoaderData();
	const navigate = Route.useNavigate();
	const search = Route.useSearch();
	const scope = useAccountScope();
	const { data: list, refetch } = useQuery({
		...adminPackagesQuery(scope ?? "signed-out", search),
		initialData: initial ?? undefined,
		enabled: Boolean(scope && entry.status === "authenticated" && entry.user.roles.includes("admin")),
	});
	const [draft, setDraft] = useState<Draft | null>(null);
	const [saving, setSaving] = useState(false);
	const [busyRows, setBusyRows] = useState<Set<string>>(() => new Set());
	const heldRows = useRef(new Set<string>());
	const [formError, setFormError] = useState("");
	const { toast, notify, dismissToast } = useToast();
	if (entry.status !== "authenticated" || !entry.user.roles.includes("admin"))
		return (
			<PublicLayout>
				<p role="alert">
					{entry.status === "unavailable"
						? "Session unavailable. Try again later."
						: "You do not have permission to view this page."}
				</p>
			</PublicLayout>
		);

	function open(values: Draft) {
		setFormError("");
		setDraft(values);
	}

	function applyFilters(form: HTMLFormElement) {
		const values = Object.fromEntries(
			[...new FormData(form)].filter(([, value]) => value !== ""),
		);
		void navigate({ search: packageSearch.parse(values) });
	}

	async function save(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (!draft || saving || (draft.id && heldRows.current.has(draft.id))) return;
		const form = new FormData(event.currentTarget);
		const values = {
			id: draft.id,
			name: String(form.get("name") ?? ""),
			description: String(form.get("description") ?? ""),
			price: String(form.get("price") ?? ""),
			coins: String(form.get("coins") ?? ""),
		};
		const parsed = packageInput.safeParse(values);
		if (!parsed.success) {
			setFormError(parsed.error.issues[0].message);
			return;
		}
		setSaving(true);
		setFormError("");
		try {
			const { ok } = await saveAdminPackage({ data: values });
			if (!ok) {
				setFormError(
					"Could not save the package. Check that the name is unique.",
				);
				return;
			}
			setDraft(null);
			notify("success", draft.id ? "Package updated." : "Package added.");
			await refetch();
		} catch {
			notify("error", "Could not save the package. Try again.");
		} finally {
			setSaving(false);
		}
	}

	async function toggle(pack: Pack) {
		if (heldRows.current.has(pack.id) || (saving && draft?.id === pack.id)) return;
		heldRows.current.add(pack.id);
		setBusyRows((current) => new Set(current).add(pack.id));
		try {
			const { ok } = await changeAdminPackageStatus({
				data: { id: pack.id, isActive: !pack.isActive },
			});
			if (!ok) throw new Error();
			notify(
				"success",
				pack.isActive
					? "Package deactivated for new purchases."
					: "Package activated.",
			);
			await refetch();
		} catch {
			notify(
				"error",
				"Could not update the package list. Refresh and try again.",
			);
		} finally {
			heldRows.current.delete(pack.id);
			setBusyRows((current) => { const next = new Set(current); next.delete(pack.id); return next; });
		}
	}

	return (
		<AdminLayout
			user={entry.user}
			pageTitle="Subscription Packages"
			pageDescription="Create one-time coin packages and control what technicians can buy."
		>
			<div className="space-y-7">
				{list ? (
					<>
						<PackageStats total={list.total} active={list.active} />

						<section aria-labelledby="quick-create">
							<h2
								id="quick-create"
								className="mb-3 text-base font-bold tracking-tight text-slate-900"
							>
								Quick Create Template
							</h2>
							<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
								{templates.map(
									({ name, price, coins, icon: TemplateIcon, tone }) => (
										<button
											type="button"
											key={name}
											className="group flex min-w-0 cursor-pointer items-center gap-3 rounded-xl border border-dashed border-slate-300 bg-white/60 p-3 text-left transition-colors hover:border-brand-400 hover:bg-brand-50/40 focus-visible:outline-2 focus-visible:outline-brand-600 disabled:cursor-not-allowed disabled:opacity-50"
											disabled={saving}
											onClick={() => open({ ...blank, name, price, coins })}
										>
											<span
												className={`${tone} grid size-10 shrink-0 place-items-center rounded-lg`}
											>
												<TemplateIcon aria-hidden="true" className="size-5" />
											</span>
											<span className="min-w-0 flex-1">
												<span className="block truncate text-sm font-semibold text-slate-900">
													{name}
												</span>
												<span className="mt-0.5 block text-xs tabular-nums text-slate-500">
													{formatPrice(Number(price) * 100)} · {coins} coins
												</span>
											</span>
											<span className="sr-only">Use this template</span>
										</button>
									),
								)}
							</div>
						</section>

						<form
							className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:flex-row sm:items-center"
							key={`${search.q ?? ""}:${search.status ?? ""}`}
							onSubmit={(event) => {
								event.preventDefault();
								applyFilters(event.currentTarget);
							}}
						>
							<div className="relative min-w-0 flex-1">
								<Search
									aria-hidden="true"
									className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400"
								/>
								<TextInput
									id="package-search"
									name="q"
									aria-label="Search packages"
									defaultValue={search.q}
									maxLength={100}
									placeholder="Search packages..."
									className="border-transparent bg-slate-50 pl-10 focus:border-brand-600 focus:bg-white"
								/>
							</div>
							<SelectInput
								id="package-status"
								name="status"
								aria-label="Filter by status"
								defaultValue={search.status ?? ""}
								className="border-slate-200 sm:w-44"
								onChange={(event) => event.currentTarget.form?.requestSubmit()}
							>
								<option value="">All Status</option>
								<option value="active">Active</option>
								<option value="inactive">Inactive</option>
							</SelectInput>
							<Button
								type="button"
								leftIcon={<Plus aria-hidden="true" className="size-4" />}
								className="sm:w-auto"
								disabled={saving}
								onClick={() => open(blank)}
							>
								Add Package
							</Button>
							<button type="submit" className="sr-only">
								Search
							</button>
						</form>

						{list.items.length ? (
							<div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
								{list.items.map((pack) => (
									<PackageCard key={pack.id} plan={pack} showStatus>
										<Button
											size="sm"
											leftIcon={<Pencil aria-hidden="true" className="size-4" />}
											aria-label={`Edit ${pack.name}`}
											disabled={busyRows.has(pack.id) || (saving && draft?.id === pack.id)}
											onClick={() => open({
												id: pack.id,
												name: pack.name,
												description: pack.description,
												price: (pack.pricePaise / 100).toFixed(2),
												coins: pack.coins,
											})}
										>
											Edit
										</Button>
										<Button
											size="sm"
											leftIcon={pack.isActive
												? <CirclePause aria-hidden="true" className="size-4" />
												: <CircleCheckBig aria-hidden="true" className="size-4" />}
											aria-label={`${pack.isActive ? "Deactivate" : "Activate"} ${pack.name}`}
											isLoading={busyRows.has(pack.id)}
											disabled={saving && draft?.id === pack.id}
											onClick={() => void toggle(pack)}
										>
											{pack.isActive ? "Deactivate" : "Activate"}
										</Button>
									</PackageCard>
								))}
							</div>
						) : (
							<div className="grid justify-items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-14 text-center shadow-sm">
								<span className="grid size-12 place-items-center rounded-2xl bg-blue-50 text-blue-600">
									{search.q || search.status ? (
										<Search aria-hidden="true" className="size-6" />
									) : (
										<Package aria-hidden="true" className="size-6" />
									)}
								</span>
								<h3 className="font-semibold text-slate-950">
									{search.q || search.status
										? "No matching packages"
										: "No packages yet"}
								</h3>
								<p className="max-w-sm text-sm text-slate-500">
									{search.q || search.status
										? "Try a different name or clear your filters."
										: "Use a quick create template to offer technicians their first wallet top-up."}
								</p>
								<Button
									className="mt-2"
									size="sm"
									variant="outline"
									onClick={() =>
										search.q || search.status
											? void navigate({ search: {} })
											: open(blank)
									}
								>
									{search.q || search.status ? "Clear filters" : "Add package"}
								</Button>
							</div>
						)}

						{list.totalItems > packagePageSize && (
							<Pagination
								page={list.page}
								pageSize={packagePageSize}
								totalItems={list.totalItems}
								onPageChange={(page) =>
									void navigate({ search: { ...search, page } })
								}
							/>
						)}
					</>
				) : (
					<p
						className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"
						role="alert"
					>
						Packages unavailable. Check your connection and try again.
					</p>
				)}
			</div>
			<Modal
				open={!!draft}
				onClose={() => {
					if (!saving) setDraft(null);
				}}
				title={draft?.id ? "Edit package" : "Add package"}
				description="Set the details technicians will see when choosing a wallet top-up."
				closeOnBackdrop={!saving}
			>
				{draft && (
					<form className="space-y-4" onSubmit={save}>
						<FormField id="subscription-name" label="Package name" required>
							<TextInput
								id="subscription-name"
								name="name"
								defaultValue={draft.name}
								maxLength={100}
								required
							/>
						</FormField>
						<FormField id="subscription-description" label="Description" hint="Enter one checklist item per line for the technician plan card.">
							<TextareaInput
								id="subscription-description"
								aria-describedby="subscription-description-hint"
								name="description"
								defaultValue={draft.description}
								rows={4}
								maxLength={500}
							/>
						</FormField>
						<div className="grid gap-4 sm:grid-cols-2">
							<FormField id="subscription-price" label="Price (INR)" required>
								<TextInput
									id="subscription-price"
									name="price"
									inputMode="decimal"
									placeholder="e.g. 199.00"
									defaultValue={draft.price}
									required
								/>
							</FormField>
							<FormField id="subscription-coins" label="Coins" required>
								<TextInput
									id="subscription-coins"
									name="coins"
									inputMode="decimal"
									placeholder="e.g. 20"
									defaultValue={draft.coins}
									required
								/>
							</FormField>
						</div>
						{formError && (
							<p
								className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800"
								role="alert"
							>
								{formError}
							</p>
						)}
						<div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-4">
							<Button
								variant="outline"
								disabled={saving}
								onClick={() => setDraft(null)}
							>
								Cancel
							</Button>
							<Button type="submit" isLoading={saving}>
								Save package
							</Button>
						</div>
					</form>
				)}
			</Modal>
			<Toast message={toast} onDismiss={dismissToast} />
		</AdminLayout>
	);
}
