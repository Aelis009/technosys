import { Check } from "lucide-react";
import { Button } from "#/components/ui/Button";
import { CoinAmount } from "#/components/ui/CoinAmount";
import { formatPrice } from "#/server/features/subscriptions/model";

const gradients = [
	"from-pink-400 to-pink-600",
	"from-blue-400 to-blue-600",
	"from-purple-400 to-purple-600",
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
	plan: { name: string; pricePaise: number; coins: string; description: string };
	index: number;
	disabled: boolean;
	isLoading: boolean;
	onBuy: () => void;
}

export function PackageCard({ plan, index, disabled, isLoading, onBuy }: PackageCardProps) {
	const gradient = gradients[index % gradients.length];
	const items = [...new Set(plan.description.split(/\r?\n/).map((line) => line.trim()).filter(Boolean))];
	return (
		<article className="plan-card group flex min-w-0 flex-col overflow-hidden rounded-2xl bg-white shadow-md shadow-slate-900/10 transition-[box-shadow,translate] duration-300 hover:shadow-xl focus-within:shadow-xl motion-safe:hover:-translate-y-1 motion-safe:focus-within:-translate-y-1">
			<div className={`relative overflow-hidden bg-linear-to-br ${gradient} px-5 pt-11 pb-10 text-white`}>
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
				<CoinAmount amount={plan.coins} />
			</div>
			<Button
				fullWidth
				disabled={disabled}
				isLoading={isLoading}
				onClick={onBuy}
				className="min-h-11 rounded-none! bg-linear-to-r from-purple-600 to-pink-600 hover:from-purple-700 hover:to-pink-700 focus-visible:-outline-offset-4 focus-visible:outline-white disabled:bg-none"
			>
				Buy now
			</Button>
		</article>
	);
}
