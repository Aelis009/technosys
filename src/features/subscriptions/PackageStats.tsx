export function PackageStats({
	stats,
}: {
	stats: Array<{ label: string; value: number | string }>;
}) {
	return (
		<dl className="grid gap-3 sm:grid-cols-3">
			{stats.map(({ label, value }) => (
				<div
					className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
					key={label}
				>
					<dt className="text-sm text-slate-600">{label}</dt>
					<dd className="mt-1 text-2xl font-semibold tabular-nums">{value}</dd>
				</div>
			))}
		</dl>
	);
}
