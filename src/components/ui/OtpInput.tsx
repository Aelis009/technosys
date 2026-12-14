import { type ComponentProps, useState } from "react";

type OtpInputProps = Pick<
	ComponentProps<"input">,
	"id" | "name" | "required" | "disabled" | "readOnly" | "aria-label"
> & {
	value?: string;
	onChange?: (code: string) => void;
};

export function OtpInput({ value, onChange, ...props }: OtpInputProps) {
	const [internalValue, setInternalValue] = useState("");
	const [caret, setCaret] = useState(0);
	const code = value ?? internalValue;

	return (
		<div className="group relative grid w-full max-w-sm grid-cols-6 gap-1.5 sm:gap-2">
			{Array.from({ length: 6 }, (_, index) => (
				<span
					// biome-ignore lint/suspicious/noArrayIndexKey: The boxes are fixed digit positions.
					key={index}
					aria-hidden="true"
					className={`pointer-events-none grid h-12 min-w-0 place-items-center rounded-xl border text-lg font-semibold tabular-nums ${
						code[index] ? "border-brand-300 bg-brand-50 text-brand-900" : "border-slate-300 bg-slate-50"
					} ${index === Math.min(caret, 5) ? "group-focus-within:border-brand-600 group-focus-within:ring-2 group-focus-within:ring-brand-200" : ""}`}
				>
					{code[index] || <span className="text-slate-400">·</span>}
				</span>
			))}
			<input
				aria-label={props.id ? undefined : "Six-digit verification code"}
				{...props}
				type="text"
				inputMode="numeric"
				autoComplete="one-time-code"
				pattern="[0-9]{6}"
				value={code}
				onChange={(event) => {
					const next = event.currentTarget.value.replace(/\D/g, "").slice(0, 6);
					if (value === undefined) setInternalValue(next);
					onChange?.(next);
					setCaret(Math.min(event.currentTarget.selectionStart ?? next.length, next.length));
				}}
				onSelect={(event) => setCaret(event.currentTarget.selectionStart ?? code.length)}
				className="absolute inset-0 size-full cursor-text opacity-0"
			/>
		</div>
	);
}
