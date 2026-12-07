export function ReviewStatus({ status }: { status: string }) {
	const tone = status === "pending"
		? "bg-amber-50 text-amber-900"
		: status === "approved"
			? "bg-emerald-50 text-emerald-900"
			: "bg-slate-100 text-slate-700";
	return <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold capitalize ${tone}`}>{status}</span>;
}
