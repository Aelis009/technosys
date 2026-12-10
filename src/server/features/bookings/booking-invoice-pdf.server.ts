import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import PDFDocument from "pdfkit";
import { paiseToRupees } from "#/lib/rupees";

export type InvoicePdfData = {
	number: string;
	issuedAt: Date;
	customerName: string | null;
	customerPhone: string | null;
	recipientEmail: string;
	serviceName: string;
	amountPaise: number;
	providerPaymentId: string;
	testMode: boolean;
};

export type InvoiceBusiness = { name: string; address?: string; email?: string; phone?: string };

const requireAsset = createRequire(import.meta.url);
const dateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "Asia/Kolkata" });
const graphemes = new Intl.Segmenter("en-IN", { granularity: "grapheme" });
const ink = "#14151B";
const muted = "#667085";
const blue = "#4047E4";
const rule = "#DDE2ED";
const left = 60;
const right = 552;

function fontFamily(cluster: string) {
	if (/\p{Script=Gujarati}/u.test(cluster)) return "gujarati";
	if (/\p{Script=Devanagari}/u.test(cluster)) return "devanagari";
	if (/[\u0100-\u024f₹]/u.test(cluster)) return "latin-ext";
	return "latin";
}

function textRuns(text: string) {
	const runs: { family: string; text: string }[] = [];
	for (const { segment } of graphemes.segment(text)) {
		const family = fontFamily(segment);
		const previous = runs.at(-1);
		if (previous?.family === family) previous.text += segment;
		else runs.push({ family, text: segment });
	}
	return runs;
}

type Document = InstanceType<typeof PDFDocument>;
type TextStyle = { size?: number; bold?: boolean; color?: string; align?: "left" | "right" };

function selectFont(doc: Document, family: string, { bold, size = 11 }: TextStyle) {
	return doc.font(`${family}-${bold ? 700 : 400}`).fontSize(size);
}

function textWidth(doc: Document, value: string, style: TextStyle) {
	return textRuns(value).reduce((width, run) => width + selectFont(doc, run.family, style).widthOfString(run.text), 0);
}

function drawText(doc: Document, value: string, x: number, y: number, style: TextStyle = {}) {
	let cursor = style.align === "right" ? x - textWidth(doc, value, style) : x;
	for (const run of textRuns(value)) {
		selectFont(doc, run.family, style).fillColor(style.color ?? ink)
			.text(run.text, cursor, y, { lineBreak: false, baseline: "top" });
		cursor += doc.widthOfString(run.text);
	}
}

function wrapText(doc: Document, value: string, width: number, style: TextStyle, limit: number) {
	const lines: string[] = [];
	for (const paragraph of value.trim().split(/\r?\n/)) {
		let line = "";
		for (const { segment } of graphemes.segment(paragraph.replace(/[^\S\r\n]+/g, " "))) {
			if (!line || textWidth(doc, line + segment, style) <= width) {
				line += segment;
				continue;
			}
			const space = line.lastIndexOf(" ");
			lines.push((space > 0 ? line.slice(0, space) : line).trimEnd());
			line = space > 0 ? line.slice(space + 1) + segment : segment.trimStart();
		}
		lines.push(line.trimEnd());
	}
	if (lines.length <= limit) return lines;
	const last = [...graphemes.segment(lines[limit - 1])].map(({ segment }) => segment);
	while (textWidth(doc, `${last.join("")}…`, style) > width) last.pop();
	return [...lines.slice(0, limit - 1), `${last.join("").trimEnd()}…`];
}

function drawBlock(doc: Document, value: string, x: number, y: number, width: number, limit: number, style: TextStyle) {
	const lineHeight = (style.size ?? 11) + 4;
	wrapText(doc, value, width, style, limit).forEach((line, index) => drawText(doc, line, x, y + lineHeight * index, style));
}

function drawRule(doc: Document, y: number) {
	doc.moveTo(left, y).lineTo(right, y).lineWidth(1).stroke(rule);
}

function invoiceFontPath(family: string, weight: number) {
	const packageName = family.startsWith("latin") ? "noto-sans" : `noto-sans-${family}`;
	return requireAsset.resolve(`@fontsource/${packageName}/files/${packageName}-${family}-${weight}-normal.woff`);
}

export async function createBookingInvoicePdf(invoice: InvoicePdfData, business: InvoiceBusiness) {
	const doc = new PDFDocument({
		size: [612, 792], margin: 0,
		// PDFKit otherwise loads its built-in Helvetica before we can register fonts.
		font: invoiceFontPath("latin", 400),
		info: { Title: `Technosys Invoice ${invoice.number}`, Author: "Technosys" },
	});
	const chunks: Buffer[] = [];
	const output = new Promise<Buffer>((resolve, reject) => {
		doc.on("data", (chunk: Buffer) => chunks.push(chunk));
		doc.once("end", () => resolve(Buffer.concat(chunks)));
		doc.once("error", reject);
	});
	try {
		for (const weight of [400, 700]) {
			for (const family of ["latin", "latin-ext", "gujarati", "devanagari"]) {
				doc.registerFont(`${family}-${weight}`, invoiceFontPath(family, weight));
			}
		}
		const logo = [
			resolve("public/Brandlogo.png"),
			resolve("dist/client/Brandlogo.png"),
			resolve(dirname(fileURLToPath(import.meta.url)), "../client/Brandlogo.png"),
		].find(existsSync);
		if (logo) doc.image(logo, left, 94, { fit: [45, 45], align: "center", valign: "center" });
		drawText(doc, "Technosys", logo ? 116 : left, 107, { size: 18, bold: true });
		drawText(doc, dateFormat.format(invoice.issuedAt), right, 96, { color: blue, align: "right" });
		drawText(doc, `Invoice # ${invoice.number}`, right, 118, { bold: true, color: muted, align: "right" });

		const partyStyle = { size: 12, bold: true };
		drawBlock(doc, business.name, 82, 183, 210, 2, partyStyle);
		drawBlock(doc, business.address ?? "", 82, 215, 210, 4, { size: 10, color: muted });
		drawBlock(doc, invoice.customerName?.trim() || "Customer", 530, 183, 205, 2, { ...partyStyle, align: "right" });
		if (invoice.customerPhone) drawText(doc, `Number: ${invoice.customerPhone}`, 530, 215, { size: 10, color: muted, align: "right" });
		drawBlock(doc, `Email: ${invoice.recipientEmail}`, 530, invoice.customerPhone ? 230 : 215, 205, 3, {
			size: 10, color: muted, align: "right",
		});

		drawRule(doc, 299);
		const heading = { color: blue, bold: true };
		drawText(doc, "Index", 67, 331, heading);
		drawText(doc, "Service details", 112, 331, heading);
		drawText(doc, "Price", 375, 331, { ...heading, align: "right" });
		drawText(doc, "Qty.", 438, 331, { ...heading, align: "right" });
		drawText(doc, "Subtotal", 545, 331, { ...heading, align: "right" });
		drawRule(doc, 352);
		const amount = `₹${paiseToRupees(invoice.amountPaise)}`;
		drawText(doc, "1.", 67, 366);
		drawBlock(doc, invoice.serviceName, 112, 366, 178, 3, {});
		drawText(doc, amount, 375, 366, { align: "right" });
		drawText(doc, "1", 435, 366, { align: "right" });
		drawText(doc, amount, 545, 366, { align: "right" });
		drawRule(doc, 414);

		drawText(doc, "Net total:", 348, 438, { color: muted });
		drawText(doc, amount, right, 438, { color: muted, align: "right" });
		const gradient = doc.linearGradient(348, 462, 348, 500).stop(0, "#4143D9").stop(1, "#302BC1");
		doc.roundedRect(348, 462, right - 348, 38, 4).fill(gradient);
		drawText(doc, "Total:", 359, 475, { color: "#FFFFFF", bold: true });
		drawText(doc, amount, 541, 475, { color: "#FFFFFF", align: "right" });

		drawText(doc, "PAYMENT DETAILS", left, 527, { ...heading, size: 10 });
		drawText(doc, `Method: Razorpay${invoice.testMode ? " (Test Mode)" : ""}`, left, 547);
		drawText(doc, "Notes", left, 592, { bold: true, color: muted });
		drawBlock(doc, "Thank you for booking with Technosys. This invoice covers the Service Charge paid through Technosys.",
			left, 614, right - left, 2, { size: 10, color: muted });

		doc.roundedRect(30, 686, 552, 40, 3).fill("#F0F3F9");
		drawBlock(doc, business.name, left, 701, 160, 1, { size: 10, color: muted });
		drawBlock(doc, [business.email, business.phone].filter(Boolean).join(" | "), right, 701, 320, 1, {
			size: 10, color: muted, align: "right",
		});
		doc.end();
	} catch (error) {
		doc.end();
		await output.catch(() => {});
		throw error;
	}
	return output;
}
