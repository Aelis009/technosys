import { Clock3, FileCheck2, IdCard, ShieldCheck } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Button } from "#/components/ui/Button";
import { Modal } from "#/components/ui/Modal";

type Change = Awaited<
	ReturnType<
		typeof import("#/server/features/technician/replacement-functions").getOwnIdentityChanges
	>
>[number];
const cardClass =
	"min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6";

function formatDate(date: Date | string) {
	return new Intl.DateTimeFormat("en", {
		dateStyle: "medium",
		timeZone: "UTC",
	}).format(new Date(date));
}

export function IdentityEditor({
	changes,
	refresh,
	notify,
	editable = true,
}: {
	changes: Change[];
	refresh: () => Promise<void>;
	notify: (tone: "success" | "error", text: string) => void;
	editable?: boolean;
}) {
	const [editing, setEditing] = useState(false);
	const [busy, setBusy] = useState(false);
	const [validation, setValidation] = useState("");
	const pending = changes.some((row) => row.status === "pending");
	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const form = new FormData(event.currentTarget);
		const file = form.get("document");
		if (
			!(file instanceof File) ||
			!file.size ||
			file.size > 5 * 1024 * 1024 ||
			!["image/jpeg", "image/png"].includes(file.type)
		) {
			setValidation("Choose a JPEG or PNG image of at most 5 MB.");
			return;
		}
		setValidation("");
		setBusy(true);
		try {
			const response = await fetch("/api/technician/identity-replacement", {
				method: "POST",
				body: form,
			});
			if (!response.ok)
				throw new Error(
					"Unable to submit identity proof. Check for an existing pending request.",
				);
			setEditing(false);
			notify("success", "Identity replacement submitted for review.");
			await refresh().catch(() =>
				notify(
					"error",
					"Request submitted, but the profile could not be refreshed. Reload the page.",
				),
			);
		} catch (error) {
			notify(
				"error",
				error instanceof Error
					? error.message
					: "Unable to submit identity proof.",
			);
		} finally {
			setBusy(false);
		}
	}
	return (
		<section className={cardClass} aria-labelledby="identity-proof-heading">
			<div className="flex items-start justify-between gap-3">
				<div className="flex min-w-0 items-start gap-3">
					<span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
						<IdCard aria-hidden="true" className="size-5" />
					</span>
					<div className="min-w-0">
						<h2
							id="identity-proof-heading"
							className="font-semibold text-slate-900"
						>
							Identity Proof
						</h2>
						<p className="mt-1 text-sm text-slate-600">
							Private documents are never displayed here.
						</p>
					</div>
				</div>
				{editable ? (
					<Button
						size="sm"
						variant="outline"
						className="shrink-0"
						disabled={pending}
						onClick={() => {
							setValidation("");
							setEditing(true);
						}}
					>
						Request replacement
					</Button>
				) : null}
			</div>
			<div className="mt-5 flex items-start gap-3 rounded-xl border border-slate-100 bg-slate-50 p-4">
				<ShieldCheck
					aria-hidden="true"
					className="mt-0.5 size-5 shrink-0 text-brand-700"
				/>
				<p className="text-sm leading-6 text-slate-700">
					Your existing identity proof remains in place unless a replacement is
					approved. Uploaded documents are only available to authorized
					reviewers.
				</p>
			</div>
			{pending ? (
				<p className="mt-4 flex items-center gap-2 text-sm font-medium text-amber-800">
					<Clock3 aria-hidden="true" className="size-4" />
					An identity replacement is awaiting admin review.
				</p>
			) : null}
			{changes.length ? (
				<div className="mt-5">
					<h3 className="text-sm font-semibold text-slate-900">
						Replacement history
					</h3>
					<ul className="mt-3 space-y-2">
						{changes.map((change) => (
							<li
								key={change.id}
								className="min-w-0 rounded-xl border border-slate-100 p-3 text-sm"
							>
								<div className="flex flex-wrap items-center justify-between gap-2">
									<span className="flex items-center gap-2 font-medium text-slate-900">
										<FileCheck2
											aria-hidden="true"
											className="size-4 text-slate-500"
										/>
										Identity document
										{change.isCurrent ? " · Current proof" : ""}
									</span>
									<span
										className={`rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${change.status === "approved" ? "bg-emerald-50 text-emerald-800" : change.status === "rejected" ? "bg-rose-50 text-rose-800" : "bg-amber-50 text-amber-800"}`}
									>
										{change.status}
									</span>
								</div>
								{change.createdAt ? (
									<p className="mt-1 text-xs text-slate-600">
									{formatDate(change.createdAt)}
									</p>
								) : null}
								{change.reason ? (
									<p className="mt-2 break-words text-xs text-slate-700">
										Review note: {change.reason}
									</p>
								) : null}
							</li>
						))}
					</ul>
				</div>
			) : null}
			<Modal
				open={editing}
				onClose={() => {
					if (!busy) {
						setEditing(false);
						setValidation("");
					}
				}}
				title="Request identity replacement"
				description="Your existing proof stays active while this submission is pending review."
				size="md"
				disableClose={busy}
			>
				{editing && <form onSubmit={submit} className="space-y-4">
					<div className="rounded-xl bg-slate-50 p-4 text-sm leading-6 text-slate-700">
						Upload a clear JPEG or PNG image no larger than 5 MB. The document
						is sent securely for administrator review and is not shown on your
						profile.
					</div>
					<label className="block min-w-0 text-sm font-medium text-slate-700">
						Identity image
						<input
							required
							name="document"
							type="file"
							accept="image/jpeg,image/png"
							disabled={busy}
							className="mt-1.5 block w-full min-w-0 rounded-lg border border-slate-300 p-2 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:font-semibold"
						/>
					</label>
					{validation ? (
						<p role="alert" className="text-sm text-rose-700">
							{validation}
						</p>
					) : null}
					<div className="flex flex-wrap gap-2 border-t border-slate-100 pt-4">
						<Button type="submit" isLoading={busy}>
							Submit for review
						</Button>
						<Button
							variant="outline"
							disabled={busy}
							onClick={() => {
								setEditing(false);
								setValidation("");
							}}
						>
							Cancel
						</Button>
					</div>
				</form>}
			</Modal>
		</section>
	);
}
