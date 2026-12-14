import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useRouteContext, useSearch } from "@tanstack/react-router";
import { ArrowLeft, Wrench } from "lucide-react";
import { useState } from "react";
import { Button } from "#/components/ui/Button";
import { EmptyState } from "#/components/ui/EmptyState";
import { LoadingSpinner } from "#/components/ui/LoadingSpinner";
import { Toast } from "#/components/ui/Toast";
import { useToast } from "#/components/ui/useToast";
import { BookServiceModal } from "#/features/customer/BookServiceModal";
import { publicBookingReviewsQuery } from "#/features/bookings/booking-queries";
import { serviceCategoriesQuery, subservicesQuery } from "#/features/landing/catalog-queries";
import { paiseToRupees } from "#/lib/rupees";
import type { PublicServiceCategory, PublicServiceCategoriesResult, PublicSubservice } from "#/server/features/service-categories/public";

const grid = "grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 sm:gap-4";
const tile = "flex h-full min-h-36 min-w-0 flex-col items-center justify-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-4 text-center text-sm font-semibold text-slate-900 shadow-sm transition hover:border-brand-300 hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 sm:min-h-40";
const backClass = "mb-4 inline-flex items-center gap-2 text-sm font-semibold text-brand-700 hover:underline";

function ServiceImage({ item, large = false }: { item: PublicServiceCategory; large?: boolean }) {
	const size = large ? "size-24 sm:size-32" : "size-18 sm:size-22";
	const frame = `${size} max-w-full shrink-0 rounded-xl`;
	return item.imageUrl && /^https:\/\//i.test(item.imageUrl) ? (
		<img src={item.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" className={`${frame} bg-slate-50 object-contain p-1.5`} />
	) : (
		<span aria-hidden="true" className={`${frame} grid place-items-center bg-brand-50 text-brand-700`}>
			<Wrench className={large ? "size-8" : "size-7"} />
		</span>
	);
}

function ServiceDetails({ category, service }: { category: PublicServiceCategory; service: PublicSubservice }) {
	const { auth } = useRouteContext({ from: "__root__" });
	const { book, address } = useSearch({ from: "/" });
	const navigate = useNavigate({ from: "/" });
	const [bookingOpen, setBookingOpen] = useState(false);
	const { toast, notify, dismissToast } = useToast();
	const customer = auth.status === "authenticated" && auth.user.roles.includes("customer")
		&& !auth.user.roles.includes("technician") && !auth.user.roles.includes("admin");
	const selection = { category: category.id, service: service.id };
	const { data: reviews, isError: reviewsError, refetch: refetchReviews } = useQuery(publicBookingReviewsQuery(service.id));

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
					{reviews?.length ? (
						<ul className="mt-2 space-y-3">
							{reviews.map((review, index) => <li key={`${review.createdAt.toISOString()}:${index}`} className="text-sm text-slate-700">
								<p className="font-semibold">Verified booking · {review.rating}/5 stars</p>
								{review.comment && <p className="mt-1 whitespace-pre-wrap break-words">{review.comment}</p>}
							</li>)}
						</ul>
					) : <p className="mt-1 text-sm text-slate-600">{reviews ? "No reviews available yet." : reviewsError ? (
						<>Reviews couldn’t be loaded. <button type="button" className="underline" onClick={() => void refetchReviews()}>Try again</button></>
					) : "Loading reviews…"}</p>}
				</section>
				<div className="mt-5">
					{customer ? (
						<Button disabled={service.serviceChargePaise === null} onClick={() => setBookingOpen(true)}>Book Service</Button>
					) : auth.status === "guest" && service.serviceChargePaise !== null ? (
						<Link to="/customer/login" search={selection} className="inline-flex min-h-10 items-center rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800">Sign in to book</Link>
					) : null}
				</div>
			</article>
			{(book || bookingOpen) && customer && (
				<BookServiceModal categoryId={category.id} service={service} initialAddress={address} notify={notify}
					onClose={() => {
						setBookingOpen(false);
						if (book) void navigate({ to: "/", search: selection, hash: "services", replace: true });
					}} />
			)}
		</>
	);
}

function CategoryServices({ category }: { category: PublicServiceCategory }) {
	const { service: selectedId } = useSearch({ from: "/" });
	const { data: result, isError, isFetching, refetch } = useQuery(subservicesQuery(category.id));

	const selected = result?.services.find(({ id }) => id === selectedId);
	if (selected) return <ServiceDetails key={selected.id} category={category} service={selected} />;

	return (
		<>
			<Link className={backClass} to="/" search={{}} hash="services"><ArrowLeft aria-hidden="true" className="size-4" /> Back to main categories</Link>
			<h3 className="mb-4 text-lg font-semibold text-slate-900">{category.name}</h3>
			{!result ? isError ? (
				<EmptyState tone="error" title="Couldn’t load services" description="Try loading this category again." action={
					<Button variant="outline" isLoading={isFetching} onClick={() => void refetch()}>Try again</Button>
				} />
			) : <LoadingSpinner centered label="Loading services…" /> : !result.services.length ? <EmptyState title="No services in this category yet" description="Go back to browse other categories." /> : (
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
	const { data: result, isFetching, refetch } = useQuery({
		...serviceCategoriesQuery,
		initialData: categories.ok ? categories : undefined,
	});
	const category = result?.categories.find(({ id }) => id === categoryId);

	return (
		<section id="services" aria-labelledby="popular-categories" className="scroll-mt-20 bg-slate-50 px-4 py-10 sm:px-6">
			<div className="mx-auto max-w-7xl rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
				<h2 id="popular-categories" className="mb-5 text-center text-xl font-bold text-slate-950">Popular Categories</h2>
				{!result ? <EmptyState tone="error" title="Couldn’t load service categories" description="The catalog is temporarily unavailable." action={
					<Button variant="outline" isLoading={isFetching} onClick={() => void refetch()}>Try again</Button>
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
