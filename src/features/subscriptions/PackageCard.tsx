import { Check, Flame, Sparkles } from "lucide-react";
import type { ReactNode } from "react";
import { CoinAmount } from "#/components/ui/CoinAmount";
import { formatPrice, type PackageHighlight } from "#/server/features/subscriptions/model";

const themes = [
	{ gradient: "from-pink-400 to-pink-600", badge: "bg-pink-50 text-pink-800" },
	{ gradient: "from-blue-400 to-blue-600", badge: "bg-blue-50 text-blue-800" },
	{ gradient: "from-purple-400 to-purple-600", badge: "bg-purple-50 text-purple-800" },
];

function PlanWaves() {
	return (
		<svg
			aria-hidden="true"
			className="pointer-events-none absolute -bottom-px left-0 h-8 w-[200%] origin-bottom motion-safe:transition-transform motion-safe:duration-500 motion-safe:group-hover:scale-y-125 motion-safe:group-focus-within:scale-y-125"
			viewBox="0 0 800 36"
			preserveAspectRatio="none"
		>
			{/* Each curve repeats halfway across the SVG for a seamless loop. */}
			<path className="plan-wave fill-white/10" d="M0 18 Q100 2 200 18 T400 18 T600 18 T800 18 V36 H0Z" />
			<path className="plan-wave fill-white/15" d="M0 21 Q100 39 200 21 T400 21 T600 21 T800 21 V36 H0Z" />
			<path className="plan-wave fill-white" d="M0 23 Q50 7 100 23 T200 23 T300 23 T400 23 T500 23 T600 23 T700 23 T800 23 V36 H0Z" />
		</svg>
	);
}

interface PackageCardProps {
	plan: {
		name: string;
		pricePaise: number;
		coins: string;
		description: string;
		isActive: boolean;
		planIndex: number;
		highlight: PackageHighlight | null;
	};
	showStatus?: boolean;
	children: ReactNode;
}

export function PackageCard({ plan, showStatus, children }: PackageCardProps) {
	const { gradient, badge } = themes[plan.planIndex % themes.length];
	const HighlightIcon = plan.highlight === "Popular" ? Flame : Sparkles;
	const items = [...new Set(plan.description.split(/\r?\n/).map((line) => line.trim()).filter(Boolean))];
	return (
		<article className="plan-card group flex min-w-0 flex-col overflow-hidden rounded-2xl bg-white shadow-md shadow-slate-900/10 transition-[box-shadow,translate] duration-300 hover:shadow-xl focus-within:shadow-xl motion-safe:hover:-translate-y-1 motion-safe:focus-within:-translate-y-1">
			<div className={`relative overflow-hidden bg-linear-to-br ${plan.isActive ? gradient : "from-slate-400 to-slate-600"} px-5 pt-11 pb-10 text-white`}>
				{plan.highlight && (
					<span className={`absolute top-3 left-1/2 inline-flex -translate-x-1/2 items-center gap-1.5 overflow-hidden rounded-full border border-white/80 px-3 py-1 text-xs leading-4 font-bold shadow-sm motion-safe:transition-transform motion-safe:group-hover:-translate-y-0.5 motion-safe:group-focus-within:-translate-y-0.5 ${badge}`}>
						<HighlightIcon aria-hidden="true" className="size-3.5 fill-current" />
						{plan.highlight}
					</span>
				)}
				<h2 className="break-words text-center text-xl font-bold text-shadow-sm">{plan.name}</h2>
				<PlanWaves />
			</div>
			<div className="flex flex-1 flex-col gap-4 px-6 pt-7 pb-5">
				<p className="break-words text-center text-3xl font-extrabold tracking-tight text-slate-950">
					{formatPrice(plan.pricePaise).replace(/\.00$/, "")}
				</p>
				{items.length ? (
					<ul className="flex-1 space-y-2 text-sm text-slate-700">
						{items.map((item) => (
							<li key={item} className="flex items-start gap-2">
								<Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-purple-600" />
								<span className="min-w-0 break-words">{item}</span>
							</li>
						))}
					</ul>
				) : (
					<p className="flex-1 text-sm text-slate-600">One-time wallet top-up.</p>
				)}
				<div className="flex flex-wrap items-center justify-between gap-2">
					<CoinAmount amount={plan.coins} />
					{showStatus && (
						<span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${plan.isActive ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-600"}`}>
							<span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
							{plan.isActive ? "Active" : "Inactive"}
						</span>
					)}
				</div>
			</div>
			<div className="grid auto-cols-fr grid-flow-col divide-x divide-white/30 bg-linear-to-r from-purple-600 to-pink-600 [&>button]:min-h-11 [&>button]:rounded-none [&>button]:bg-transparent [&>button]:text-white [&>button:hover]:bg-black/10 [&>button:focus-visible]:-outline-offset-4 [&>button:focus-visible]:outline-white [&>button:disabled]:bg-slate-400">
				{children}
			</div>
		</article>
	);
}
