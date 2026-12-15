export function CoinAmount({ amount }: { amount: string | number }) {
	const value = String(amount).replace(/\.00$/, "");
	return (
		<span className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm tabular-nums text-slate-900">
			<span
				aria-hidden="true"
				className="grid size-6 shrink-0 place-items-center rounded-full border border-amber-400 bg-linear-to-br from-yellow-100 via-yellow-300 to-amber-400 shadow-[0_2px_0_#d97706]"
			>
				<span className="grid size-[18px] place-items-center rounded-full border border-amber-500/70 text-xs leading-none font-black text-amber-900">
					C
				</span>
			</span>
			<span className="font-bold">
				{value} <span className="text-xs font-medium text-slate-600 [header_&]:max-[360px]:sr-only">{value === "1" ? "coin" : "coins"}</span>
			</span>
		</span>
	);
}
