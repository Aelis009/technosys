const themes = {
	blue: { header: "#1e3a8a", accent: "#1d4ed8", surface: "#eff6ff", border: "#bfdbfe" },
	violet: { header: "#4c1d95", accent: "#6d28d9", surface: "#f5f3ff", border: "#ddd6fe" },
	green: { header: "#064e3b", accent: "#047857", surface: "#ecfdf5", border: "#a7f3d0" },
};

const htmlEntities: Record<string, string> = {
	"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
};
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (character) => htmlEntities[character]);

type EmailContent = {
	label: string;
	title: string;
	intro: string;
	tone?: keyof typeof themes;
	code?: { value: string; minutes: number };
	details?: { label: string; value: string }[];
	note: string;
	action?: { label: string; url: string };
};

export function brandedEmail({ label, title, intro, tone = "blue", code, details, note, action }: EmailContent) {
	const theme = themes[tone];
	const expiry = code ? `Expires in ${code.minutes} minutes` : "";
	const text = [
		title, intro, code && `${code.value} — ${expiry}`,
		details?.map((detail) => `${detail.label}: ${detail.value}`).join("\n"),
		note, action && `${action.label}: ${action.url}`, "Technosys",
	].filter(Boolean).join("\n\n");
	const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;background:#eef2f7;font-family:Arial,Helvetica,sans-serif;color:#0f172a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#eef2f7"><tr><td align="center" style="padding:24px 12px">
<!--[if mso]><table role="presentation" width="560" align="center"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#ffffff" style="max-width:560px;border:1px solid #dbe3ee;border-radius:20px;overflow:hidden">
<tr><td bgcolor="${theme.header}" style="padding:30px 26px;color:#ffffff">
	<p style="margin:0 0 22px;font-size:17px;font-weight:bold">Technosys</p>
	<p style="margin:0 0 9px;font-size:11px;font-weight:bold;letter-spacing:2px;text-transform:uppercase">${escapeHtml(label)}</p>
	<h1 style="margin:0;font-size:28px;line-height:1.2">${escapeHtml(title)}</h1>
</td></tr>
<tr><td style="padding:26px;color:#334155;font-size:15px;line-height:1.6;overflow-wrap:anywhere">
	<p style="margin:0">${escapeHtml(intro)}</p>
	${code ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0 0"><tr><td align="center" bgcolor="${theme.surface}" style="padding:18px 8px;border:1px solid ${theme.border};border-radius:14px;color:${theme.accent}">
		<p style="margin:0;font-size:11px;font-weight:bold;letter-spacing:1px;text-transform:uppercase">One-time code</p>
		<p style="margin:3px 0;font-family:Consolas,monospace;font-size:32px;letter-spacing:4px;font-weight:bold">${escapeHtml(code.value)}</p>
		<p style="margin:0;font-size:13px">${expiry}</p>
	</td></tr></table>` : ""}
	${details?.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0 0"><tr><td bgcolor="#f8fafc" style="padding:15px 18px;border:1px solid #e2e8f0;border-radius:14px">
		${details.map(({ label, value }) => `<p style="margin:4px 0 0;color:#475569;font-size:12px">${escapeHtml(label)}</p><p style="margin:0 0 8px;color:#0f172a;font-weight:bold">${escapeHtml(value)}</p>`).join("")}
	</td></tr></table>` : ""}
	<p style="margin:20px 0 0;padding-left:12px;border-left:3px solid ${theme.accent}">${escapeHtml(note)}</p>
	${action ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 0"><tr><td bgcolor="${theme.accent}" style="border-radius:10px"><a href="${escapeHtml(action.url)}" style="display:inline-block;padding:12px 18px;color:#ffffff;font-size:14px;font-weight:bold;text-decoration:none">${escapeHtml(action.label)}</a></td></tr></table>` : ""}
</td></tr>
<tr><td bgcolor="#f8fafc" style="padding:16px 26px;border-top:1px solid #e2e8f0;color:#475569;font-size:12px;line-height:1.5">Technosys &middot; Home services<br>Automated message about your account or booking.</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`;
	return { text, html };
}
