import { Clock3, Landmark, ShieldCheck } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Button } from "#/components/ui/Button";
import { Modal } from "#/components/ui/Modal";
import { requestBankChange } from "#/server/features/technician/replacement-functions";
import { bankReplacementSchema } from "#/server/features/technician/replacementModel";

type BankData = Awaited<
	ReturnType<
		typeof import("#/server/features/technician/replacement-functions").getOwnBankChanges
	>
>;
const cardClass =
	"min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6";

function formatDate(date: Date | string) {
	return new Intl.DateTimeFormat("en", {
		dateStyle: "medium",
		timeZone: "UTC",
	}).format(new Date(date));
}

export function BankEditor({
	bank,
	refresh,
	notify,
	editable = true,
}: {
	bank: BankData;
	refresh: () => Promise<void>;
	notify: (tone: "success" | "error", text: string) => void;
	editable?: boolean;
}) {
	const [editing, setEditing] = useState(false);
	const [busy, setBusy] = useState(false);
	const [validation, setValidation] = useState("");
	const pending = bank.requests.some((row) => row.status === "pending");
	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const parsed = bankReplacementSchema.safeParse(
			Object.fromEntries(new FormData(event.currentTarget)),
		);
		if (!parsed.success) {
			setValidation(
				"Check the account holder, account number, IFSC and current password.",
			);
			return;
		}
		setValidation("");
		setBusy(true);
		try {
			await requestBankChange({ data: parsed.data });
			setEditing(false);
			notify("success", "Bank replacement submitted for review.");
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
					: "Unable to submit bank replacement.",
			);
		} finally {
			setBusy(false);
		}
	}
	return (
		<section className={cardClass} aria-labelledby="bank-details-heading">
			<div className="flex items-start justify-between gap-3">
				<div className="flex min-w-0 items-start gap-3">
					<span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
						<Landmark aria-hidden="true" className="size-5" />
					</span>
					<div className="min-w-0">
						<h2
							id="bank-details-heading"
							className="font-semibold text-slate-900"
						>
							Bank Details
						</h2>
						<p className="mt-1 text-sm text-slate-600">
							Sensitive account information stays protected.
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
			<div className="mt-5 rounded-xl border border-slate-100 bg-slate-50 p-4">
				{bank.current ? (
					<dl className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
						<div className="min-w-0">
							<dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
								Account holder
							</dt>
							<dd className="mt-1 break-words text-sm font-medium text-slate-900">
								{bank.current.holder}
							</dd>
						</div>
						<div>
							<dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
								Account number
							</dt>
							<dd className="mt-1 text-sm font-medium text-slate-900">
								{bank.current.lastFour
									? `•••• •••• •••• ${bank.current.lastFour}`
									: "Unavailable"}
							</dd>
						</div>
						<div>
							<dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
								IFSC
							</dt>
							<dd className="mt-1 text-sm font-medium text-slate-900">
								{bank.current.ifsc}
							</dd>
						</div>
					</dl>
				) : (
					<p className="text-sm text-slate-600">
						No bank details are available.
					</p>
				)}
				<p className="mt-4 flex items-start gap-2 text-xs leading-5 text-slate-600">
					<ShieldCheck
						aria-hidden="true"
						className="mt-0.5 size-4 shrink-0 text-brand-700"
					/>
					Current account details remain in use unless a replacement is
					approved.
				</p>
			</div>
			{pending ? (
				<p className="mt-4 flex items-center gap-2 text-sm font-medium text-amber-800">
					<Clock3 aria-hidden="true" className="size-4" />A bank replacement is
					awaiting admin review.
				</p>
			) : null}
			{bank.requests.length > 0 ? (
				<div className="mt-5">
					<h3 className="text-sm font-semibold text-slate-900">
						Replacement history
					</h3>
					<ul className="mt-3 space-y-2">
						{bank.requests.map((item) => (
							<li
								key={item.id}
								className="min-w-0 rounded-xl border border-slate-100 p-3 text-sm"
							>
								<div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
									<span className="font-medium text-slate-900">
										{item.holder} · •••• {item.lastFour}
									</span>
									<span
										className={`rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${item.status === "approved" ? "bg-emerald-50 text-emerald-800" : item.status === "rejected" ? "bg-rose-50 text-rose-800" : "bg-amber-50 text-amber-800"}`}
									>
										{item.status}
									</span>
								</div>
								<p className="mt-1 break-words text-xs text-slate-600">
									IFSC {item.ifsc}
									{item.createdAt
										? ` · ${formatDate(item.createdAt)}`
										: ""}
								</p>
								{item.reason ? (
									<p className="mt-2 break-words text-xs text-slate-700">
										Review note: {item.reason}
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
				title="Request bank replacement"
				description="New bank details remain pending until an administrator reviews and approves them."
				size="md"
				disableClose={busy}
			>
				{editing && <form className="space-y-4" onSubmit={submit}>
					{(
						[
							["accountHolderName", "Account holder", "text"],
							["accountNumber", "New account number", "password"],
							["ifscCode", "IFSC", "text"],
							["password", "Current password", "password"],
						] as const
					).map(([name, label, type]) => (
						<label
							key={name}
							className="block min-w-0 text-sm font-medium text-slate-700"
						>
							{label}
							<input
								required
								name={name}
								type={type}
								autoComplete={name === "password" ? "current-password" : "off"}
								className="mt-1.5 block min-h-11 w-full min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-base text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
							/>
						</label>
					))}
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
