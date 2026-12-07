import { useState } from "react";
import { Modal } from "#/components/ui/Modal";
import { Button } from "#/components/ui/Button";

export function IdentityThumbnail({ url, label }: { url: string; label: string }) {
	const [open, setOpen] = useState(false);
	return <>
		<button type="button" onClick={() => setOpen(true)} aria-label={`Open ${label}`} className="block max-w-full rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700">
			<img src={url} alt={label} loading="lazy" className="max-h-40 max-w-full rounded-lg border border-slate-200 object-contain" />
		</button>
		<Modal open={open} onClose={() => setOpen(false)} title={label} size="xl">
			<img src={url} alt={label} className="mx-auto max-h-[65dvh] max-w-full object-contain" />
			<div className="mt-4 flex justify-end"><Button variant="outline" onClick={() => setOpen(false)}>Close</Button></div>
		</Modal>
	</>;
}
