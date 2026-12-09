import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Button } from "#/components/ui/Button";
import { Modal } from "#/components/ui/Modal";
import { useLiveUpdates } from "#/features/live/LiveUpdates";
import { acknowledgeBookingChat, getBookingChat, sendBookingChatMessage } from "#/server/features/bookings/booking-chat";
import { bookingChatMaxLength } from "#/server/features/bookings/booking-chat-model";

type Thread = Extract<Awaited<ReturnType<typeof getBookingChat>>, { ok: true }>;
type Message = Thread["messages"][number];
const chatTopics = ["chat", "booking"] as const;
const chatTime = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

function mergeMessages(existing: Message[], incoming: Message[]) {
	const byId = new Map(existing.map((message) => [message.id, message]));
	for (const message of incoming) byId.set(message.id, message);
	return [...byId.values()].sort((a, b) => a.id - b.id);
}

export function BookingChatDialog({ requestId, name, notify, onRead, onClose }: {
	requestId: string;
	name: string;
	notify: (tone: "success" | "error", message: string) => void;
	onRead: () => void;
	onClose: () => void;
}) {
	const [thread, setThread] = useState<Thread | null>();
	const [loadError, setLoadError] = useState(false);
	const [draft, setDraft] = useState("");
	const [validation, setValidation] = useState("");
	const [sending, setSending] = useState(false);
	const [loadingOlder, setLoadingOlder] = useState(false);
	const assignment = useRef<string | undefined>(undefined);
	const pending = useRef<{ threadId: string; body: string; key: string } | undefined>(undefined);
	const acknowledged = useRef("");
	const acknowledgedPreview = useRef(onRead);
	const scrolling = useRef<HTMLDivElement>(null);
	const requestNumber = useRef(0);

	useEffect(() => { acknowledgedPreview.current = onRead; }, [onRead]);

	const refresh = useCallback(async () => {
		const index = ++requestNumber.current;
		try {
			const latest = await getBookingChat({ data: { requestId } });
			if (index !== requestNumber.current) return;
			setLoadError(false);
			const nextId = latest.ok ? latest.threadId : undefined;
			if (nextId !== assignment.current) {
				assignment.current = nextId;
				pending.current = undefined;
				acknowledged.current = "";
				setDraft("");
				setValidation("");
			}
			if (!latest.ok) {
				setThread(null);
				return;
			}
			setThread((previous) => {
				if (!previous || previous.threadId !== latest.threadId || !previous.messages.length) return latest;
				const lastSeen = previous.messages.at(-1);
				// If a full new page no longer overlaps, restart there so older-message paging has no gaps.
				if (lastSeen && latest.nextBefore !== null && latest.messages[0].id > lastSeen.id) return latest;
				return { ...latest, nextBefore: previous.nextBefore,
					messages: mergeMessages(previous.messages, latest.messages) };
			});
		} catch {
			if (index === requestNumber.current) setLoadError(true);
		}
	}, [requestId]);

	useEffect(() => {
		void refresh();
		return () => { requestNumber.current++; };
	}, [refresh]);
	useLiveUpdates(chatTopics, refresh);

	const newest = thread?.messages.at(-1)?.id;
	useEffect(() => {
		if (newest !== undefined && scrolling.current) scrolling.current.scrollTop = scrolling.current.scrollHeight;
	}, [newest]);

	useEffect(() => {
		if (!thread) return;
		const last = thread.messages.filter((message) => message.sender !== thread.role).at(-1);
		if (!last) return;
		const threadId = thread.threadId;
		const through = last.id;
		function acknowledge() {
			const key = `${threadId}:${through}`;
			if (document.visibilityState === "hidden" || acknowledged.current === key) return;
			acknowledged.current = key;
			void acknowledgeBookingChat({ data: { requestId, threadId, through } })
				.then((ok) => { if (ok && assignment.current === threadId) acknowledgedPreview.current(); })
				.catch(() => { if (acknowledged.current === key) acknowledged.current = ""; });
		}
		acknowledge();
		document.addEventListener("visibilitychange", acknowledge);
		return () => document.removeEventListener("visibilitychange", acknowledge);
	}, [requestId, thread]);

	async function loadEarlier() {
		if (!thread?.nextBefore || loadingOlder) return;
		setLoadingOlder(true);
		try {
			const result = await getBookingChat({ data: { requestId, before: thread.nextBefore } });
			if (!result.ok || result.threadId !== thread.threadId) {
				await refresh();
			} else {
				setThread((current) => current?.threadId === result.threadId
					? { ...current, messages: mergeMessages(current.messages, result.messages), nextBefore: result.nextBefore }
					: current);
			}
		} catch {
			notify("error", "Earlier messages couldn’t be loaded.");
		} finally {
			setLoadingOlder(false);
		}
	}

	async function send(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (!thread?.writable || sending) return;
		const body = draft.trim();
		if (!body || body.length > bookingChatMaxLength || body.includes("\0")) {
			setValidation(`Enter a valid message of up to ${bookingChatMaxLength} characters.`);
			return;
		}
		setValidation("");
		setSending(true);
		const retry = pending.current;
		const key = retry?.threadId === thread.threadId && retry.body === body ? retry.key : crypto.randomUUID();
		pending.current = { threadId: thread.threadId, body, key };
		try {
			const result = await sendBookingChatMessage({ data: { requestId, threadId: thread.threadId, clientMessageId: key, body } });
			if (result === "sent") {
				setDraft("");
				pending.current = undefined;
				notify("success", "Message sent.");
			} else {
				notify("error", "The message couldn’t be sent. This conversation may have changed.");
			}
			await refresh();
		} catch {
			notify("error", "Couldn’t send the message. Try again.");
		} finally {
			setSending(false);
		}
	}

	return (
		<Modal open onClose={onClose} title={`Chat with ${name}`} description="Private to this booking. Times shown in IST.">
			{loadError && (
				<p role="alert" className="mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
					Chat couldn’t be refreshed. <button type="button" className="underline" onClick={() => void refresh()}>Try again</button>
				</p>
			)}
			{thread === null && <p role="status" className="text-sm text-slate-600">This conversation is no longer available to you.</p>}
			{thread === undefined && !loadError && <p role="status" className="text-sm text-slate-600">Loading messages…</p>}
			{thread && !loadError && (
				<>
					{thread.nextBefore !== null && <div className="mb-2 text-center">
						<Button variant="outline" size="sm" isLoading={loadingOlder} onClick={() => void loadEarlier()}>Load earlier messages</Button>
					</div>}
					<div ref={scrolling} className="max-h-72 space-y-2 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-3">
						{thread.messages.length === 0 ? <p className="text-sm text-slate-600">No messages yet.</p> : (
							<ul aria-label="Messages" className="space-y-3">
								{thread.messages.map((message) => (
									<li key={message.id} className={`max-w-[85%] rounded-xl px-3 py-2 ${message.sender === thread.role ? "ml-auto bg-brand-100 text-brand-950" : "bg-white text-slate-900"}`}>
										<p className="text-xs font-semibold">{message.sender === thread.role ? "You" : name}</p>
										<p className="mt-1 whitespace-pre-wrap break-words text-sm">{message.body}</p>
										<time dateTime={message.createdAt.toISOString()} className="mt-1 block text-xs text-slate-600">{chatTime.format(message.createdAt)}</time>
									</li>
								))}
							</ul>
						)}
					</div>
					{thread.writable ? (
						<form onSubmit={send} className="mt-4 space-y-2">
							<label className="block text-sm font-medium">
								Message
								<textarea rows={2} value={draft} maxLength={bookingChatMaxLength} disabled={sending} onChange={(event) => {
									setDraft(event.currentTarget.value);
									setValidation("");
								}} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" />
							</label>
							{validation && <p role="alert" className="text-sm text-red-800">{validation}</p>}
							<Button type="submit" size="sm" disabled={!draft.trim()} isLoading={sending}>Send message</Button>
						</form>
					) : <p className="mt-3 text-sm text-slate-600">This conversation is read-only.</p>}
				</>
			)}
		</Modal>
	);
}
