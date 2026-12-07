import { CircleAlert, CircleCheckBig, X } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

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

export function Toast({
	message,
	onDismiss,
	successDuration = 3200,
	errorDuration = 5000,
	exitDuration = 350,
}: {
	message: ToastMessage | null;
	onDismiss: () => void;
	successDuration?: number;
	errorDuration?: number;
	exitDuration?: number;
}) {
	const [closingId, setClosingId] = useState<number | null>(null);
	const [dialog, setDialog] = useState<HTMLDialogElement | null>(null);
	const closing = message !== null && closingId === message.id;

	useEffect(() => {
		const update = () => setDialog(document.querySelector<HTMLDialogElement>("dialog:modal"));
		update();
		const observer = new MutationObserver(update);
		observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["open"] });
		return () => observer.disconnect();
	}, []);

	useEffect(() => {
		if (!message) return;
		const timer = window.setTimeout(
			() => setClosingId(message.id),
			message.tone === "error" ? errorDuration : successDuration,
		);
		return () => window.clearTimeout(timer);
	}, [message, successDuration, errorDuration]);

	useEffect(() => {
		if (!message || closingId !== message.id) return;
		const timer = window.setTimeout(onDismiss, exitDuration);
		return () => window.clearTimeout(timer);
	}, [message, closingId, onDismiss, exitDuration]);

	if (!message) return null;
	const tone = tones[message.tone];
	const ToneIcon = message.tone === "error" ? CircleAlert : CircleCheckBig;

	const content = (
		<div className="pointer-events-none fixed inset-x-4 top-20 z-50 flex justify-end sm:inset-x-auto sm:right-6 sm:top-24">
			<div
				key={message.id}
				role={message.tone === "error" ? "alert" : "status"}
				className={`pointer-events-auto flex w-full max-w-sm items-center gap-3 rounded-xl border bg-white p-3 shadow-lg shadow-slate-900/5 sm:w-auto sm:min-w-72 ${closing ? "toast-exit" : "toast-enter"} ${tone.wrap}`}
			>
				<span
					className={`grid size-8 shrink-0 place-items-center rounded-full ${tone.icon}`}
				>
					<ToneIcon aria-hidden="true" className="size-4" />
				</span>
				<p className="min-w-0 flex-1 text-sm font-medium text-slate-800">
					{message.text}
				</p>
				<button
					type="button"
					aria-label="Dismiss notification"
					onClick={() => setClosingId(message.id)}
					className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
				>
					<X aria-hidden="true" className="size-3.5" />
				</button>
			</div>
		</div>
	);
	return dialog ? createPortal(content, dialog) : content;
}
