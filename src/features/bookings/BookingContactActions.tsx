import { MessageSquare, Phone } from "lucide-react";
import { useState } from "react";
import { Button } from "#/components/ui/Button";
import { BookingChatDialog } from "./BookingChatDialog";

export function BookingContactActions({ requestId, name, phone, unread, notify, onRead, stacked = false }: {
	requestId: string;
	name: string;
	phone: string | null;
	unread: number;
	notify: (tone: "success" | "error", message: string) => void;
	onRead: () => void;
	stacked?: boolean;
}) {
	const [open, setOpen] = useState(false);
	const number = phone?.replace(/[^\d+]/g, "");
	return (
		<div className={stacked ? "flex flex-col gap-2" : "flex flex-wrap items-center gap-2"}>
			{number && (
				<a href={`tel:${number}`} className={`inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-300 px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 ${stacked ? "order-2 justify-center" : ""}`}>
					<Phone aria-hidden="true" className="size-4" /> Call
				</a>
			)}
			<Button size="sm" variant={stacked ? "controlPositive" : "outline"} fullWidth={stacked} onClick={() => setOpen(true)}
				leftIcon={<MessageSquare aria-hidden="true" className="size-4" />}>
				Chat
				{unread > 0 && (
					<span aria-label={`${unread} unread messages`} className="ml-1 rounded-full bg-brand-100 px-1.5 py-0.5 text-xs text-brand-800">{unread > 99 ? "99+" : unread}</span>
				)}
			</Button>
			{open && <BookingChatDialog requestId={requestId} name={name} notify={notify} onRead={onRead} onClose={() => setOpen(false)} />}
		</div>
	);
}
