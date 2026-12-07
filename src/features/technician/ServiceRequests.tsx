import { CheckCircle2, Clock3, Wrench, XCircle } from "lucide-react";
import { useState } from "react";
import { Button } from "#/components/ui/Button";
import { Modal } from "#/components/ui/Modal";
import {
	type getOwnServiceRequests,
	submitServiceRequest,
} from "#/server/features/technician/service-requests";

type Data = Awaited<ReturnType<typeof getOwnServiceRequests>>;
const cardClass =
	"min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6";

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
	return (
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
							Assigned categories and request history.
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
					Assigned services
				</h3>
				{data.assigned.length ? (
					<ul className="mt-2 space-y-2">
						{data.assigned.map((service) => (
							<li
								key={service.id}
								className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 p-3"
							>
								<span className="break-words text-sm font-medium text-slate-900">
									{service.name}
									{service.disabledReason ? (
										<span className="block break-words pt-1 text-xs font-normal text-slate-600">
											Reason: {service.disabledReason}
										</span>
									) : null}
								</span>
								<span
									className={`rounded-full px-2.5 py-1 text-xs font-semibold ${service.isEnabled ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-700"}`}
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
			<div className="mt-5 border-t border-slate-100 pt-4">
				<h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
					Request history
				</h3>
				{data.history.length ? (
					<ul className="mt-2 space-y-2">
						{data.history.map((request) => (
							<li
								key={request.id}
								className="min-w-0 rounded-xl border border-slate-100 p-3"
							>
								<div className="flex flex-wrap items-center justify-between gap-2">
									<span className="break-words text-sm font-medium text-slate-900">
										{request.name}
									</span>
									<RequestStatus status={request.status} />
								</div>
								<p className="mt-1 text-xs text-slate-600">
										Submitted {formatDate(request.createdAt)}
										{request.reviewedAt
											? ` · Reviewed ${formatDate(request.reviewedAt)}`
										: ""}
								</p>
								{request.reason ? (
									<p className="mt-2 break-words text-xs text-slate-700">
										Review note: {request.reason}
									</p>
								) : null}
							</li>
						))}
					</ul>
				) : (
					<p className="mt-2 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
						No service requests yet.
					</p>
				)}
			</div>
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
}
