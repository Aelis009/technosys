import { useEffect } from "react";

export type ToastTone = "success" | "error";

export interface ToastMessage {
	/** Changes on every new message so the same toast restarts its timer. */
	id: number;
	tone: ToastTone;
	text: string;
}

const tones = {
	success: {
		wrap: "border-emerald-200",
		icon: "bg-emerald-50 text-emerald-600",
	},
	error: {
		wrap: "border-rose-200",
		icon: "bg-rose-50 text-rose-600",
	},
} as const;

function ToastIcon({ tone }: { tone: ToastTone }) {
	return (
		<svg
			aria-hidden="true"
			className="size-4"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="2"
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			{tone === "success" ? (
				<path d="M9 12l2 2 4-4M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
			) : (
				<path d="M12 8v5m0 3h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
			)}
		</svg>
	);
}

export function Toast({
	message,
	onDismiss,
	successDuration = 1200,
	errorDuration = 4000,
}: {
	message: ToastMessage | null;
	onDismiss: () => void;
	successDuration?: number;
	errorDuration?: number;
}) {
	useEffect(() => {
		if (!message) return;
		const timer = window.setTimeout(
			onDismiss,
			message.tone === "error" ? errorDuration : successDuration,
		);
		return () => window.clearTimeout(timer);
	}, [message, onDismiss, successDuration, errorDuration]);

	if (!message) return null;
	const tone = tones[message.tone];

	return (
		<div className="pointer-events-none fixed inset-x-4 top-20 z-50 flex justify-end sm:inset-x-auto sm:right-6 sm:top-24">
			<div
				key={message.id}
				role={message.tone === "error" ? "alert" : "status"}
				className={`pointer-events-auto flex w-full max-w-sm items-center gap-3 rounded-xl border bg-white p-3 shadow-lg shadow-slate-900/5 motion-reduce:animate-none sm:w-auto sm:min-w-72 animate-[toast-in_180ms_ease-out] ${tone.wrap}`}
			>
				<span
					className={`grid size-8 shrink-0 place-items-center rounded-full ${tone.icon}`}
				>
					<ToastIcon tone={message.tone} />
				</span>
				<p className="min-w-0 flex-1 text-sm font-medium text-slate-800">
					{message.text}
				</p>
				<button
					type="button"
					aria-label="Dismiss notification"
					onClick={onDismiss}
					className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
				>
					<svg
						aria-hidden="true"
						className="size-3.5"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						strokeWidth="2"
						strokeLinecap="round"
					>
						<path d="M6 6l12 12M18 6 6 18" />
					</svg>
				</button>
			</div>
		</div>
	);
}
