import { useId } from "react";
import { Star } from "lucide-react";

export const ratingValues = [1, 2, 3, 4, 5] as const;

export function RatingStars({ rating, label = "Rating" }: { rating: number; label?: string }) {
	return (
		<span role="img" aria-label={`${label}: ${rating} out of 5 stars`} className="inline-flex flex-wrap items-center gap-1.5 text-amber-700">
			<span aria-hidden="true" className="inline-flex gap-0.5">
				{ratingValues.map((value) => (
					<Star key={value} className={`size-4 ${value <= rating ? "fill-amber-400 text-amber-600" : "text-slate-400"}`} />
				))}
			</span>
			<span aria-hidden="true" className="text-xs font-semibold text-slate-700">({rating}/5)</span>
		</span>
	);
}

export function RatingStarInput({ rating, onChange, disabled }: {
	rating: number; onChange: (value: number) => void; disabled: boolean;
}) {
	const id = useId();
	return (
		<fieldset disabled={disabled}>
			<legend className="text-sm font-semibold">Rating</legend>
			<div className="mt-1 flex flex-wrap gap-1">
				{ratingValues.map((value) => (
					<label key={value} className="relative cursor-pointer">
						<input type="radio" name={`${id}-rating`} value={value} checked={rating === value}
							onChange={() => onChange(value)} className="peer absolute inset-0 z-10 m-0 size-full cursor-pointer opacity-0 disabled:cursor-not-allowed" required />
						<span className={`grid size-10 place-items-center rounded-lg border transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-600 peer-disabled:cursor-not-allowed ${
							value <= rating ? "border-amber-200 bg-amber-50 text-amber-700" : "border-slate-200 text-slate-500 hover:bg-amber-50 hover:text-amber-700"
						}`}>
							<Star aria-hidden="true" className={`size-5 ${value <= rating ? "fill-amber-400" : ""}`} />
							<span className="sr-only">{value} {value === 1 ? "star" : "stars"}</span>
						</span>
					</label>
				))}
			</div>
		</fieldset>
	);
}
