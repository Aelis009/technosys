import { Link, useNavigate, useRouteContext, useSearch } from "@tanstack/react-router";
import { ArrowLeft, Wrench } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "#/components/ui/Button";
import { EmptyState } from "#/components/ui/EmptyState";
import { LoadingSpinner } from "#/components/ui/LoadingSpinner";
import { Toast } from "#/components/ui/Toast";
import { useToast } from "#/components/ui/useToast";
import { BookServiceModal } from "#/features/customer/BookServiceModal";
import { useLiveUpdates } from "#/features/live/LiveUpdates";
import { paiseToRupees } from "#/lib/rupees";
import { getPublicServiceCategories, getPublicSubservices, type PublicServiceCategory, type PublicServiceCategoriesResult, type PublicSubservice } from "#/server/features/service-categories/public";

const grid = "grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 sm:gap-4";
const tile = "flex h-full min-h-28 min-w-0 flex-col items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white p-3 text-center text-sm font-semibold text-slate-900 shadow-sm transition hover:border-brand-300 hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600";
const backClass = "mb-4 inline-flex items-center gap-2 text-sm font-semibold text-brand-700 hover:underline";

function ServiceImage({ item, large = false }: { item: PublicServiceCategory; large?: boolean }) {
	const size = large ? "size-24 rounded-xl sm:size-32" : "size-14 rounded-full";
	return item.imageUrl && /^https:\/\//i.test(item.imageUrl) ? (
		<img src={item.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" className={`${size} shrink-0 bg-slate-50 object-cover`} />
	) : (
		<span aria-hidden="true" className={`${size} grid shrink-0 place-items-center bg-brand-50 text-brand-700`}>
			<Wrench className={large ? "size-8" : "size-6"} />
		</span>
	);
}

function ServiceDetails({ category, service }: { category: PublicServiceCategory; service: PublicSubservice }) {
	const { auth } = useRouteContext({ from: "__root__" });
	const { book, address } = useSearch({ from: "/" });
	const navigate = useNavigate({ from: "/" });
	const { toast, notify, dismissToast } = useToast();
	const customer = auth.status === "authenticated" && auth.user.roles.includes("customer")
		&& !auth.user.roles.includes("technician") && !auth.user.roles.includes("admin");
	const selection = { category: category.id, service: service.id };

	return (
		<>
			<Toast message={toast} onDismiss={dismissToast} />
			<Link className={backClass} to="/" hash="services" search={{ category: category.id }}>
				<ArrowLeft aria-hidden="true" className="size-4" /> Back to {category.name}
			</Link>
			<article className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
				<div className="flex flex-wrap items-start gap-4 sm:gap-6">
					<ServiceImage item={service} large />
					<div className="min-w-0 flex-1">
						<p className="text-sm font-medium text-brand-700">{category.name}</p>
						<h3 className="mt-1 break-words text-2xl font-bold text-slate-950">{service.name}</h3>
						<p className="mt-2 text-base font-semibold text-slate-900">
							{service.serviceChargePaise === null ? "Service Charge not configured" : `Service Charge: ₹${paiseToRupees(service.serviceChargePaise)}`}
						</p>
						{service.description && <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-slate-700">{service.description}</p>}
					</div>
				</div>
				<section aria-label="Service reviews" className="mt-5 border-t border-slate-200 pt-4">
					<h4 className="font-semibold text-slate-900">Reviews</h4>
					<p className="mt-1 text-sm text-slate-600">No reviews available yet.</p>
				</section>
				<div className="mt-5">
					{customer ? (
						<Button disabled={service.serviceChargePaise === null} onClick={() => void navigate({ to: "/", search: { ...selection, book: true }, hash: "services" })}>Book Service</Button>
					) : auth.status === "guest" && service.serviceChargePaise !== null ? (
						<Link to="/customer/login" search={selection} className="inline-flex min-h-10 items-center rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800">Sign in to book</Link>
					) : null}
				</div>
			</article>
			{book && customer && service.serviceChargePaise !== null && (
				<BookServiceModal categoryId={category.id} service={service} initialAddress={address} notify={notify}
					onClose={() => void navigate({ to: "/", search: selection, hash: "services", replace: true })} />
			)}
		</>
	);
}

const catalogTopics = ["catalog"] as const;

function CategoryServices({ category }: { category: PublicServiceCategory }) {
	const { service: selectedId } = useSearch({ from: "/" });
	const [result, setResult] = useState<Awaited<ReturnType<typeof getPublicSubservices>>>();
	const [retry, setRetry] = useState(0);
	useLiveUpdates(catalogTopics, () => setRetry((value) => value + 1));

	useEffect(() => {
		let current = true;
		void getPublicSubservices({ data: category.id }).then((data) => {
			if (current) setResult((previous) => data.ok || !previous ? data : previous);
		}).catch(() => { if (current) setResult((previous) => previous ?? { ok: false }); });
		return () => { current = false; };
	}, [category.id, retry]);

	const selected = result?.ok ? result.services.find(({ id }) => id === selectedId) : undefined;
	if (selected) return <ServiceDetails key={selected.id} category={category} service={selected} />;

	return (
		<>
			<Link className={backClass} to="/" search={{}} hash="services"><ArrowLeft aria-hidden="true" className="size-4" /> Back to main categories</Link>
			<h3 className="mb-4 text-lg font-semibold text-slate-900">{category.name}</h3>
			{!result ? <LoadingSpinner centered label="Loading services…" /> : !result.ok ? (
				<EmptyState tone="error" title="Couldn’t load services" description="Try loading this category again." action={
					<Button variant="outline" onClick={() => { setResult(undefined); setRetry((value) => value + 1); }}>Try again</Button>
				} />
			) : !result.services.length ? <EmptyState title="No services in this category yet" description="Go back to browse other categories." /> : (
				<>
					{selectedId && <p role="status" className="mb-3 text-sm text-slate-600">This service is no longer listed. Choose another service.</p>}
					<ul className={grid}>
						{result.services.map((service) => (
							<li key={service.id} className="min-w-0">
								<Link className={tile} to="/" hash="services" search={{ category: category.id, service: service.id }}>
									<ServiceImage item={service} />
									<span className="break-words">{service.name}</span>
									{service.serviceChargePaise !== null && <span className="text-xs text-brand-700">₹{paiseToRupees(service.serviceChargePaise)}</span>}
								</Link>
							</li>
						))}
					</ul>
				</>
			)}
		</>
	);
}

export function ServiceCategoriesSection({ categories }: { categories: PublicServiceCategoriesResult }) {
	const { category: categoryId } = useSearch({ from: "/" });
	const [updated, setUpdated] = useState<PublicServiceCategoriesResult>();
	const [retrying, setRetrying] = useState(false);
	const result = updated ?? categories;

	async function refresh() {
		const latest = await getPublicServiceCategories();
		if (latest.ok) setUpdated(latest);
	}

	useLiveUpdates(catalogTopics, refresh);
	const category = result.ok ? result.categories.find(({ id }) => id === categoryId) : undefined;

	return (
		<section id="services" aria-labelledby="popular-categories" className="scroll-mt-20 bg-slate-50 px-4 py-10 sm:px-6">
			<div className="mx-auto max-w-7xl rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
				<h2 id="popular-categories" className="mb-5 text-center text-xl font-bold text-slate-950">Popular Categories</h2>
				{!result.ok ? <EmptyState tone="error" title="Couldn’t load service categories" description="The catalog is temporarily unavailable." action={
					<Button variant="outline" isLoading={retrying} onClick={async () => {
						setRetrying(true);
						try { await refresh(); } catch { /* Keep the error state until the catalog can load. */ }
						finally { setRetrying(false); }
					}}>Try again</Button>
				} /> : category ? <CategoryServices key={category.id} category={category} /> : !result.categories.length ? (
					<EmptyState title="No service categories yet" description="Check back when more services are listed." />
				) : (
					<ul className={grid}>
						{result.categories.map((item) => (
							<li key={item.id} className="min-w-0">
								<Link className={tile} to="/" hash="services" search={{ category: item.id }}>
									<ServiceImage item={item} />
									<span className="break-words">{item.name}</span>
								</Link>
							</li>
						))}
					</ul>
				)}
			</div>
		</section>
	);
}
