import { useCallback, useRef, useState } from "react";
import type { ToastMessage, ToastTone } from "./Toast";

/** Queue outcomes so concurrent actions do not silently replace each other. */
export function useToast() {
	const [messages, setMessages] = useState<ToastMessage[]>([]);
	const nextId = useRef(0);
	const notify = useCallback((tone: ToastTone, text: string) => {
		const message = { id: ++nextId.current, tone, text };
		setMessages((current) => [...current, message]);
	}, []);
	const dismissToast = useCallback(() => {
		setMessages((current) => current.slice(1));
	}, []);
	return { toast: messages[0] ?? null, notify, dismissToast };
}
