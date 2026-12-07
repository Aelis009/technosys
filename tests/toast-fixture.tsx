import { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Toast } from "../src/components/ui/Toast";
import { useToast } from "../src/components/ui/useToast";
import "../src/styles.css";

function Fixture() {
	const { toast, notify, dismissToast } = useToast();
	const dialog = useRef<HTMLDialogElement>(null);
	const [result, setResult] = useState("");
	async function selfTest() {
		setResult("");
		const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
		const assert = (condition: unknown, message: string) => { if (!condition) throw new Error(message); };
		try {
			notify("success", "First outcome");
			notify("error", "Second outcome");
			await wait(80);
			assert(document.querySelector('[role="status"]')?.textContent?.includes("First outcome"), "first success missing");
			assert(!document.body.textContent?.includes("Second outcome"), "queue displayed simultaneously");
			await wait(350);
			assert(document.querySelector('[role="alert"]')?.textContent?.includes("Second outcome"), "queued error missing");
			await wait(700);
			assert(!document.querySelector('[role="alert"]'), "error did not expire");
			dialog.current?.showModal();
			await wait(80);
			notify("error", "Dialog failure");
			await wait(350);
			assert(dialog.current?.querySelectorAll('[role="alert"]').length === 1, "dialog alert missing or duplicated");
			const alert = dialog.current?.querySelector<HTMLElement>('[role="alert"]');
			const wrapper = alert?.parentElement;
			assert(wrapper && getComputedStyle(wrapper).position === "fixed", "toast is not fixed to the viewport");
			// Background browser tabs can pause animations; check final placement separately.
			if (alert) alert.style.animation = "none";
			assert(alert && alert.getBoundingClientRect().right <= innerWidth + 1, `toast is outside the viewport (${alert?.getBoundingClientRect().right}/${innerWidth})`);
			(document.querySelector('[aria-label="Dismiss notification"]') as HTMLButtonElement).click();
			await wait(180);
			assert(!dialog.current?.querySelector('[role="alert"]'), "dismiss did not clear alert");
			dialog.current?.close();
			setResult("PASS: queue ordering, timing, alert semantics, modal placement, dismissal");
		} catch (error) {
			setResult(`FAIL: ${error instanceof Error ? error.message : String(error)}`);
		}
	}
	return <>
		<button onClick={() => void selfTest()}>Run synthetic checks</button>
		<output>{result}</output>
		<button onClick={() => { notify("success", "First outcome"); notify("error", "Second outcome"); }}>Queue outcomes</button>
		<button onClick={() => dialog.current?.showModal()}>Open dialog</button>
		<dialog ref={dialog} aria-label="Synthetic dialog" className="app-dialog m-auto w-[calc(100dvw-2rem)] max-w-xl rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-xl">
			<button onClick={() => notify("error", "Dialog failure")}>Fail action</button>
			<button onClick={() => dialog.current?.close()}>Close dialog</button>
		</dialog>
		<Toast message={toast} onDismiss={dismissToast} successDuration={250} errorDuration={600} exitDuration={80} />
	</>;
}
createRoot(document.getElementById("root")!).render(<Fixture />);
