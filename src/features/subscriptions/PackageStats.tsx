import { CircleCheckBig, CirclePause, CreditCard, History, Package } from "lucide-react";

type PackageStatsProps =
	| { active: number; total: number }
	| { plans: number; paid: number; total: number };

export function PackageStats(props: PackageStatsProps) {
	const stats = "active" in props ? [
		{ label: "Total Packages", value: props.total, icon: Package, color: "text-slate-950", badge: "bg-blue-100 text-blue-600" },
		{ label: "Active Packages", value: props.active, icon: CircleCheckBig, color: "text-emerald-700", badge: "bg-emerald-100 text-emerald-600" },
		{ label: "Inactive Packages", value: props.total - props.active, icon: CirclePause, color: "text-rose-700", badge: "bg-rose-100 text-rose-600" },
	] : [
		{ label: "Available Plans", value: props.plans, icon: Package, color: "text-slate-950", badge: "bg-blue-100 text-blue-600" },
		{ label: "Successful Purchases", value: props.paid, icon: CreditCard, color: "text-emerald-700", badge: "bg-emerald-100 text-emerald-600" },
		{ label: "Total Transactions", value: props.total, icon: History, color: "text-purple-700", badge: "bg-purple-100 text-purple-600" },
	];
	return (
		<dl className="grid grid-cols-3 gap-2 sm:gap-5">
			{stats.map(({ label, value, icon: Icon, color, badge }) => (
				<div
					className="flex min-w-0 flex-col-reverse justify-end gap-1 rounded-2xl border border-slate-100 bg-white p-3 shadow-md shadow-slate-900/8 sm:p-5 lg:relative lg:pr-20"
					key={label}
				>
					<dt className="text-xs text-slate-600 sm:text-sm">
						{label}
						<span className={`absolute top-1/2 right-5 hidden size-11 -translate-y-1/2 place-items-center rounded-xl lg:grid ${badge}`}>
							<Icon aria-hidden="true" className="size-5" />
						</span>
					</dt>
					<dd className={`break-words text-xl font-bold tabular-nums sm:text-2xl ${color}`}>{value}</dd>
				</div>
			))}
		</dl>
	);
}
