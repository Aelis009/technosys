import { CheckCircle2, Clock3, Wrench, XCircle } from "lucide-react";
import { useState } from "react";
import { Button } from "#/components/ui/Button";
import { Modal } from "#/components/ui/Modal";
import { Pagination } from "#/components/ui/Pagination";
import { paiseToRupees } from "#/lib/rupees";
import {
	type getOwnServiceRequests,
	submitServiceRequest,
} from "#/server/features/technician/service-requests";
import { saveOwnSubcategoryService } from "#/server/features/technician/subcategory-services";

type Data = Awaited<ReturnType<typeof getOwnServiceRequests>>;
const cardClass =
	"min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6";
const subcategoryPageSize = 4;
const historyPageSize = 5;

function ServiceThumbnail({ url }: { url: string | null | undefined }) {
	const [failedUrl, setFailedUrl] = useState<string>();
	if (url?.startsWith("https://") && url !== failedUrl) {
		return (
			<img
				src={url}
				alt=""
				loading="lazy"
				referrerPolicy="no-referrer"
				onError={() => setFailedUrl(url)}
				className="size-11 shrink-0 rounded-lg bg-slate-100 object-cover"
			/>
		);
	}
	return (
		<span className="grid size-11 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700">
			<Wrench aria-hidden="true" className="size-4" />
		</span>
	);
}

function RequestStatus({ status }: { status: string }) {
	const style =
		status === "approved"
			? "bg-emerald-50 text-emerald-800"
			: status === "rejected"
				? "bg-rose-50 text-rose-800"
				: "bg-amber-50 text-amber-800";
	const Icon =
		status === "approved"
			? CheckCircle2
			: status === "rejected"
				? XCircle
				: Clock3;
	return (
		<span
			className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${style}`}
		>
			<Icon aria-hidden="true" className="size-3.5" />
			{status}
		</span>
	);
}

function formatDate(date: Date | string) {
	return new Intl.DateTimeFormat("en", {
		dateStyle: "medium",
		timeZone: "UTC",
	}).format(new Date(date));
}

function SubcategoryServiceSetting({
	service,
	busy,
	onToggle,
}: {
	service: Data["subcategoryServices"][number];
	busy: boolean;
	onToggle: () => void;
}) {
	return (
		<li className="flex min-w-0 items-start gap-3 rounded-xl border border-slate-200 p-3">
			<ServiceThumbnail url={service.imageUrl} />
			<div className="min-w-0 flex-1">
				<h4 className="break-words text-sm font-semibold text-slate-900">
					{service.name}
				</h4>
				<p className="break-words text-xs text-slate-600">
					{service.categoryName}
				</p>
				<p className="mt-1.5 text-xs leading-relaxed text-slate-600">
					Service Charge:{" "}
					{service.serviceChargePaise === null
						? "Not configured"
						: `₹${paiseToRupees(service.serviceChargePaise)}`}
					{" · "}Technician coin cost: {service.coinsRequired}
				</p>
				{service.description && (
					<details className="mt-1.5 text-xs text-slate-700">
						<summary className="w-fit cursor-pointer font-medium text-brand-700">
							Description
						</summary>
						<p className="mt-1 whitespace-pre-wrap break-words leading-relaxed">
							{service.description}
						</p>
					</details>
				)}
			</div>
			<div className="flex shrink-0 flex-col items-end gap-1.5">
				<span className="text-sm text-slate-600">
					{service.isEnabled ? "Enabled" : "Disabled"}
				</span>
				<Button
					variant={service.isEnabled ? "danger" : undefined}
					size="sm"
					isLoading={busy}
					aria-label={`${service.isEnabled ? "Disable" : "Enable"} ${service.name}`}
					onClick={onToggle}
				>
					{service.isEnabled ? "Disable" : "Enable"}
				</Button>
			</div>
		</li>
	);
}

function ServiceRequestHistory({ history }: { history: Data["history"] }) {
	const [page, setPage] = useState(1);
	const current = Math.min(
		page,
		Math.max(1, Math.ceil(history.length / historyPageSize)),
	);
	const start = (current - 1) * historyPageSize;

	return (
		<section
			className={cardClass}
			aria-labelledby="service-request-history-heading"
		>
			<div className="flex items-start gap-3">
				<span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700">
					<Clock3 aria-hidden="true" className="size-5" />
				</span>
				<div>
					<h2
						id="service-request-history-heading"
						className="font-semibold text-slate-900"
					>
						Request history
					</h2>
					<p className="mt-1 text-sm text-slate-600">
						Track your requests for additional service categories.
					</p>
				</div>
			</div>
			{history.length ? (
				<>
					<ul className="mt-4 space-y-2">
						{history.slice(start, start + historyPageSize).map((request) => (
							<li
								key={request.id}
								className="min-w-0 rounded-xl border border-slate-200 p-3"
							>
								<div className="flex flex-wrap items-center justify-between gap-2">
									<span className="break-words text-sm font-medium text-slate-900">
										{request.name}
									</span>
									<RequestStatus status={request.status} />
								</div>
								<p className="mt-1 text-xs text-slate-600">
									Submitted {formatDate(request.createdAt)}
									{request.reviewedAt &&
										` · Reviewed ${formatDate(request.reviewedAt)}`}
								</p>
								{request.reason && (
									<p className="mt-2 break-words text-xs text-slate-700">
										Review note: {request.reason}
									</p>
								)}
							</li>
						))}
					</ul>
					<div className="mt-4 border-t border-slate-100 pt-4">
						<Pagination
							label="Request history pagination"
							page={current}
							totalItems={history.length}
							pageSize={historyPageSize}
							onPageChange={setPage}
						/>
					</div>
				</>
			) : (
				<p className="mt-4 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
					No service requests yet.
				</p>
			)}
		</section>
	);
}

export function ServiceRequests({
	data,
	refresh,
	notify,
}: {
	data: Data;
	refresh: () => Promise<void>;
	notify: (type: "success" | "error", message: string) => void;
}) {
	const [categoryId, setCategoryId] = useState("");
	const [open, setOpen] = useState(false);
	const [busy, setBusy] = useState(false);
	const [validation, setValidation] = useState("");
	const [page, setPage] = useState(1);
	const [savingServices, setSavingServices] = useState<ReadonlySet<string>>(
		() => new Set(),
	);
	const current = Math.min(
		page,
		Math.max(
			1,
			Math.ceil(data.subcategoryServices.length / subcategoryPageSize),
		),
	);
	const start = (current - 1) * subcategoryPageSize;

	async function toggleService(service: Data["subcategoryServices"][number]) {
		if (savingServices.has(service.id)) return;
		const isEnabled = !service.isEnabled;
		setSavingServices((ids) => new Set(ids).add(service.id));
		try {
			const result = await saveOwnSubcategoryService({
				data: { subcategoryId: service.id, isEnabled },
			});
			if (!result.success) {
				notify("error", "This service is no longer available to edit.");
			} else {
				notify(
					"success",
					`${service.name} ${isEnabled ? "enabled" : "disabled"}.`,
				);
			}
			await refresh().catch(() =>
				notify(
					"error",
					"The service list could not be refreshed. Reload the page.",
				),
			);
		} catch {
			notify("error", "Unable to save service settings.");
		} finally {
			setSavingServices((ids) => {
				const next = new Set(ids);
				next.delete(service.id);
				return next;
			});
		}
	}

	async function submit() {
		if (!categoryId) {
			setValidation("Choose a service category.");
			return;
		}
		setValidation("");
		setBusy(true);
		try {
			const result = await submitServiceRequest({ data: { categoryId } });
			if (!result.success) {
				notify(
					"error",
					"This category is no longer eligible or already requested. Refresh and try again.",
				);
			} else {
				setCategoryId("");
				setOpen(false);
				notify("success", "Service request submitted.");
			}
			await refresh().catch(() =>
				notify(
					"error",
					result.success
						? "Service request submitted, but the page could not be refreshed. Reload the page."
						: "The page could not be refreshed. Reload the page.",
				),
			);
		} catch {
			notify("error", "Unable to submit the service request.");
		} finally {
			setBusy(false);
		}
	}
	const settings = (
		<section className={cardClass} aria-labelledby="my-services-heading">
			<div className="flex items-start justify-between gap-3">
				<div className="flex min-w-0 items-start gap-3">
					<span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
						<Wrench aria-hidden="true" className="size-5" />
					</span>
					<div className="min-w-0">
						<h2
							id="my-services-heading"
							className="font-semibold text-slate-900"
						>
							My Services
						</h2>
						<p className="mt-1 text-sm text-slate-600">
							Manage the services you offer and your category requests.
						</p>
					</div>
				</div>
				{data.eligible ? (
					<Button
						size="sm"
						className="shrink-0"
						onClick={() => {
							setValidation("");
							setOpen(true);
						}}
					>
						Request a service
					</Button>
				) : null}
			</div>
			<div className="mt-5">
				<h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
					Main categories
				</h3>
				{data.assigned.length ? (
					<ul className="mt-2 space-y-2">
						{data.assigned.map((service) => (
							<li
								key={service.id}
								className="flex min-w-0 items-start gap-3 rounded-xl border border-slate-200 p-3"
							>
								<ServiceThumbnail url={service.imageUrl} />
								<span className="min-w-0 flex-1 self-center break-words text-sm font-medium text-slate-900">
									{service.name}
									{service.disabledReason ? (
										<span className="block break-words pt-1 text-xs font-normal text-slate-600">
											Reason: {service.disabledReason}
										</span>
									) : null}
								</span>
								<span
									className={`shrink-0 self-center rounded-full px-2.5 py-1 text-xs font-semibold ${service.isEnabled ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-700"}`}
								>
									{service.isEnabled ? "Enabled" : "Disabled"}
								</span>
							</li>
						))}
					</ul>
				) : (
					<p className="mt-2 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
						No services assigned.
					</p>
				)}
			</div>
			{data.eligible && (
				<div className="mt-5 border-t border-slate-100 pt-4">
					<h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
						Subcategories
					</h3>
					{data.subcategoryServices.length ? (
						<>
							<ul className="mt-2 space-y-2">
								{data.subcategoryServices
									.slice(start, start + subcategoryPageSize)
									.map((service) => (
										<SubcategoryServiceSetting
											key={service.id}
											service={service}
											busy={savingServices.has(service.id)}
											onToggle={() => void toggleService(service)}
										/>
									))}
							</ul>
							<div className="mt-4 border-t border-slate-100 pt-4">
								<Pagination
									label="Subcategory pagination"
									page={current}
									totalItems={data.subcategoryServices.length}
									pageSize={subcategoryPageSize}
									onPageChange={setPage}
								/>
							</div>
						</>
					) : (
						<p className="mt-2 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
							No active subcategories in your enabled categories.
						</p>
					)}
				</div>
			)}
			{!data.eligible ? (
				<p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
					An approved, active account is required to request another service.
				</p>
			) : null}
			<Modal
				open={open}
				onClose={() => {
					if (!busy) {
						setOpen(false);
						setValidation("");
					}
				}}
				title="Request a service"
				description="Choose another service category to send a request for administrator review."
				size="sm"
				disableClose={busy}
			>
				<div className="space-y-4">
					<label className="block text-sm font-medium text-slate-700">
						Service category
						<select
							value={categoryId}
							onChange={(event) => {
								setCategoryId(event.target.value);
								setValidation("");
							}}
							disabled={busy}
							className="mt-1.5 block min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
						>
							<option value="">Select a category</option>
							{data.available.map((category) => (
								<option key={category.id} value={category.id}>
									{category.name}
								</option>
							))}
						</select>
					</label>
					{data.available.length === 0 ? (
						<p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
							There are no additional service categories available right now.
						</p>
					) : null}
					{validation ? (
						<p role="alert" className="text-sm text-rose-700">
							{validation}
						</p>
					) : null}
					<div className="flex flex-wrap gap-2 border-t border-slate-100 pt-4">
						<Button
							isLoading={busy}
							disabled={!categoryId}
							onClick={() => void submit()}
						>
							Submit request
						</Button>
						<Button
							variant="outline"
							disabled={busy}
							onClick={() => {
								setOpen(false);
								setValidation("");
							}}
						>
							Cancel
						</Button>
					</div>
				</div>
			</Modal>
		</section>
	);
	return (
		<>
			{settings}
			<ServiceRequestHistory history={data.history} />
		</>
	);
}
