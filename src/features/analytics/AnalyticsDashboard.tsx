import { Activity, CalendarDays, type LucideIcon, RefreshCw } from "lucide-react";
import { type FormEvent, type ReactNode, useState } from "react";
import { Button } from "#/components/ui/Button";
import { FormField, SelectInput, TextInput } from "#/components/ui/FormField";
import { Modal } from "#/components/ui/Modal";
import { analyticsRangeInput, type AnalyticsRange, resolveAnalyticsRange } from "#/lib/analytics-range";

const colors = ["#2563eb", "#059669", "#e11d48", "#7c3aed", "#d97706", "#64748b", "#0891b2"];
const moneyFormat = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const countFormat = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
const axisDate = new Intl.DateTimeFormat("en-IN", { month: "short", day: "numeric", timeZone: "UTC" });
const outcomeColors: Record<string, string> = {
	searching: "#0891b2",
	"awaiting payment": "#d97706",
	confirmed: "#2563eb",
	active: "#2563eb",
	completed: "#059669",
	"visit only": "#7c3aed",
	cancelled: "#e11d48",
	expired: "#64748b",
	"payment expired": "#475569",
};

export function formatAnalyticsMoney(paise: number) {
	return moneyFormat.format(paise / 100);
}

export function AnalyticsToolbar({ title, description, range, onRangeChange, onRefresh, isRefreshing }: {
	title: string;
	description: string;
	range: AnalyticsRange;
	onRangeChange: (range: AnalyticsRange) => void;
	onRefresh: () => void;
	isRefreshing: boolean;
}) {
	const [customOpen, setCustomOpen] = useState(false);
	const [error, setError] = useState("");
	const { from, to } = customOpen ? resolveAnalyticsRange(range) : range;

	function submitCustom(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const fields = new FormData(event.currentTarget);
		const result = analyticsRangeInput.safeParse({ preset: "custom", from: fields.get("from"), to: fields.get("to") });
		if (!result.success) {
			setError(result.error.issues[0]?.message ?? "Choose a valid date range.");
			return;
		}
		onRangeChange(result.data);
		setCustomOpen(false);
	}

	return (
		<div className="sticky top-[calc(4rem+1px)] z-30">
			<div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-slate-200 bg-white px-3 py-2.5 shadow-sm sm:px-5">
				<div className="min-w-0 max-sm:w-full">
					<h1 className="font-bold tracking-tight text-slate-950 sm:text-lg">{title}</h1>
					<p className="hidden text-xs text-slate-600 sm:block">{description}</p>
				</div>
				<div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
					<div className="flex items-center gap-2">
						<CalendarDays aria-hidden="true" className="size-4 shrink-0 text-brand-600" />
						<SelectInput aria-label="Analytics date range" className="max-w-fit py-1.5" value={range.preset ?? "30"} onChange={(event) => {
							const value = event.currentTarget.value;
							if (value === "custom") {
								setError("");
								setCustomOpen(true);
							} else {
								onRangeChange(value === "7" ? { preset: "7" } : {});
							}
						}}>
							<option value="7">Last 7 days</option>
							<option value="30">Last 30 days</option>
							<option value="custom">Custom range</option>
						</SelectInput>
					</div>
					{range.preset === "custom" && (
						<button type="button" className="text-xs font-medium text-brand-700 underline" onClick={() => { setError(""); setCustomOpen(true); }}>
							{range.from} – {range.to}
						</button>
					)}
					<Button size="sm" isLoading={isRefreshing} onClick={onRefresh}
					className="bg-violet-700 hover:bg-violet-800"
					leftIcon={<RefreshCw aria-hidden="true" className="size-4" />}>
						Refresh Data
					</Button>
				</div>
			</div>
			{customOpen && (
				<Modal open title="Analytics date range" onClose={() => setCustomOpen(false)}>
					<form onSubmit={submitCustom} className="space-y-4">
						<div className="grid gap-3 sm:grid-cols-2">
							<FormField id="analytics-from" label="From (IST)"><TextInput id="analytics-from" name="from" type="date" required defaultValue={from} /></FormField>
							<FormField id="analytics-to" label="To (IST)"><TextInput id="analytics-to" name="to" type="date" required defaultValue={to} /></FormField>
						</div>
						{error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
						<div className="flex justify-end gap-2">
							<Button variant="outline" onClick={() => setCustomOpen(false)}>Cancel</Button>
							<Button type="submit">Apply dates</Button>
						</div>
					</form>
				</Modal>
			)}
		</div>
	);
}

const statTones = {
	green: "bg-emerald-600 text-white", blue: "bg-blue-600 text-white", violet: "bg-violet-600 text-white",
	amber: "bg-amber-500 text-slate-950", orange: "bg-orange-600 text-white", rose: "bg-rose-600 text-white",
};

export function AnalyticsStat({ label, value, detail, icon: Icon, tone = "blue", centered = false }: {
	label: string; value: string | number; detail?: string; icon?: LucideIcon;
	tone?: keyof typeof statTones; centered?: boolean;
}) {
	return (
		<div className={`min-w-0 rounded-xl border border-slate-200/80 bg-white p-4 shadow-sm ${centered ? "text-center" : ""}`}>
			{Icon && <span aria-hidden="true" className={`mb-3 inline-grid size-9 place-items-center rounded-lg ${statTones[tone]}`}><Icon className="size-4.5" /></span>}
			<p className="text-sm font-medium text-slate-600">{label}</p>
			<p className="mt-0.5 text-2xl font-bold tracking-tight wrap-anywhere text-slate-950 tabular-nums">
				{typeof value === "number" ? countFormat.format(value) : value}
			</p>
			{detail && <p className="mt-1 text-xs text-slate-600">{detail}</p>}
		</div>
	);
}

export function AnalyticsSection({ title, icon: Icon, children }: { title: string; icon: LucideIcon; children: ReactNode }) {
	return <section className="space-y-3">
		<h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
			<Icon aria-hidden="true" className="size-4 text-violet-700" />{title}
		</h2>
		{children}
	</section>;
}

export function AnalyticsToday({ stats }: { stats: { label: string; value: string | number | undefined }[] }) {
	return (
		<section aria-label="Today's live activity" className="rounded-xl bg-linear-to-r from-violet-800 via-indigo-700 to-blue-700 px-4 py-4 text-white shadow-sm sm:px-5">
			<h2 className="flex flex-wrap items-center gap-2 text-sm font-bold">
				<Activity aria-hidden="true" className="size-4" /> Today’s Live Activity
				<span className="rounded-full bg-white/20 px-2 py-0.5 text-[10px] font-semibold tracking-wide">IST</span>
			</h2>
			<dl className="mt-4 flex flex-wrap justify-around gap-x-3 gap-y-3 text-center">
				{stats.map(({ label, value }) => <div key={label} className="min-w-32 flex-1">
					<dt className="text-xs text-white/90">{label}</dt>
					<dd className="mt-1 text-xl font-bold tabular-nums">{typeof value === "number" ? countFormat.format(value) : value ?? "—"}</dd>
				</div>)}
			</dl>
		</section>
	);
}

type ChartSeries = { name: string; values: readonly number[]; color?: string };
type AnalyticsChartProps = {
	title: string;
	description?: string;
	kind: "line" | "bar" | "donut" | "column";
	labels: readonly string[];
	series: readonly ChartSeries[];
	unit?: "INR";
	maximum?: number;
	emptyMessage?: string;
};

function dateLabel(label: string) {
	return /^\d{4}-\d{2}-\d{2}$/.test(label) ? axisDate.format(new Date(`${label}T00:00:00Z`)) : label;
}

function niceChartMax(max: number) {
	const power = 10 ** Math.floor(Math.log10(Math.max(max, 1)));
	return Math.ceil(max / power) * power || 1;
}

function TrendChart({ labels, series, format }: {
	labels: readonly string[];
	series: readonly ChartSeries[];
	format: (value: number) => string;
}) {
	const [hover, setHover] = useState<number | null>(null);
	const [valuesOpen, setValuesOpen] = useState(false);
	const width = 640;
	const height = 160;
	const max = niceChartMax(Math.max(1, ...series.flatMap(({ values }) => [...values])));
	const x = (index: number) => labels.length === 1 ? width / 2 : index * width / (labels.length - 1);
	const y = (value: number) => height - value * height / max;
	const selected = hover === null ? undefined : labels[hover];
	const labelIndexes = [...new Set([0, Math.floor((labels.length - 1) / 2), labels.length - 1])];
	return (
		<div className="min-w-0">
			<div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-700">
				{series.map(({ name, color }, index) => <span key={name} className="inline-flex items-center gap-1.5"><Swatch color={color ?? colors[index % colors.length]} />{name}</span>)}
			</div>
			<div className="mt-4 flex h-40 gap-2">
				<div aria-hidden="true" className="flex flex-col justify-between text-right text-xs text-slate-500 tabular-nums">
					<span>{format(max)}</span><span>{format(0)}</span>
				</div>
				<div className="relative min-w-0 flex-1">
					<svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="h-full w-full overflow-visible" aria-hidden="true"
						onPointerMove={(event) => {
							const bounds = event.currentTarget.getBoundingClientRect();
							const index = Math.round((event.clientX - bounds.left) / bounds.width * (labels.length - 1));
							setHover(Math.max(0, Math.min(index, labels.length - 1)));
						}}
						onPointerLeave={() => setHover(null)}>
						<rect width={width} height={height} fill="transparent" />
						{[0, 0.25, 0.5, 0.75, 1].map((tick) => <line key={tick} x1="0" x2={width} y1={height * tick} y2={height * tick} stroke="#e2e8f0" vectorEffect="non-scaling-stroke" />)}
						{series.map(({ name, values, color }, index) => (
							<g key={name} stroke={color ?? colors[index % colors.length]} fill="none">
								{values.length === 1
									? <circle cx={x(0)} cy={y(values[0])} r="3.5" fill={color ?? colors[index % colors.length]} />
									: <polyline points={values.map((value, i) => `${x(i)},${y(value)}`).join(" ")} strokeWidth="2" vectorEffect="non-scaling-stroke" />}
							</g>
						))}
						{selected !== undefined && hover !== null && <line x1={x(hover)} x2={x(hover)} y1="0" y2={height} stroke="#94a3b8" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />}
					</svg>
					{selected !== undefined && hover !== null && (
						<div aria-hidden="true" className={`pointer-events-none absolute top-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs shadow-sm ${hover > labels.length / 2 ? "left-2" : "right-2"}`}>
							<p className="font-semibold">{dateLabel(selected)}</p>
							{series.map(({ name, values }) => <p key={name}>{name}: {format(values[hover] ?? 0)}</p>)}
						</div>
					)}
				</div>
			</div>
			<div aria-hidden="true" className="mt-2 flex justify-between pl-8 text-xs text-slate-500">
				{labelIndexes.map((index) => <span key={index}>{dateLabel(labels[index])}</span>)}
			</div>
			<details className="mt-3 text-xs text-slate-600" onToggle={(event) => setValuesOpen(event.currentTarget.open)}>
				<summary className="w-fit cursor-pointer rounded font-medium text-brand-700">View chart values</summary>
				{valuesOpen && <div className="mt-2 max-h-48 overflow-auto">
					<table className="w-full text-left">
						<thead><tr><th scope="col" className="p-1">Date</th>{series.map(({ name }) => <th key={name} scope="col" className="p-1 text-right">{name}</th>)}</tr></thead>
						<tbody>{labels.map((label, index) => <tr className="border-t border-slate-100" key={label}><th scope="row" className="p-1 font-normal">{label}</th>{series.map(({ name, values }) => <td className="p-1 text-right tabular-nums" key={name}>{format(values[index] ?? 0)}</td>)}</tr>)}</tbody>
					</table>
				</div>}
			</details>
		</div>
	);
}

function Swatch({ color }: { color: string }) {
	return <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />;
}

function ColumnChart({ labels, series, format }: {
	labels: readonly string[];
	series: ChartSeries;
	format: (value: number) => string;
}) {
	const max = niceChartMax(Math.max(...series.values));
	return (
		<div className="flex min-w-0 gap-3 text-xs text-slate-600">
			<div aria-hidden="true" className="flex h-36 shrink-0 flex-col justify-between text-right tabular-nums sm:h-42">
				<span>{format(max)}</span><span>{format(0)}</span>
			</div>
			<div className="relative min-w-0 flex-1 overflow-x-auto">
				<div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 flex h-36 flex-col justify-between sm:h-42">
					{[0, 1, 2, 3, 4].map((line) => <span key={line} className="border-t border-dashed border-slate-200" />)}
				</div>
				<ul className="relative flex min-w-full items-stretch gap-2 px-1">
					{labels.map((label, index) => {
						const value = series.values[index] ?? 0;
						return <li key={label} className="min-w-14 flex-1 text-center">
							<div className="flex h-36 items-end justify-center sm:h-42">
								<div aria-hidden="true" className="w-3/4 max-w-16 rounded-t-sm" title={format(value)}
									style={{ backgroundColor: series.color ?? colors[0], height: `${value / max * 100}%` }} />
							</div>
							<p className="mt-2 font-medium wrap-anywhere text-slate-700">{label}</p>
							<p className="tabular-nums">{format(value)}</p>
						</li>;
					})}
				</ul>
			</div>
		</div>
	);
}

function BreakdownChart({ kind, labels, series, format, maximum }: {
	kind: "donut" | "bar";
	labels: readonly string[];
	series: readonly ChartSeries[];
	format: (value: number) => string;
	maximum?: number;
}) {
	const values = series[0]?.values ?? [];
	const total = values.reduce((sum, value) => sum + value, 0);
	const max = maximum ?? Math.max(1, ...values);
	const sliceColors = labels.map((label, index) => outcomeColors[label.toLowerCase()] ?? colors[index % colors.length]);
	let cursor = 0;
	const slices = kind === "donut" ? values.map((value, index) => {
		const from = cursor;
		cursor += value / total * 100;
		return `${sliceColors[index]} ${from}% ${cursor}%`;
	}) : [];
	return (
		<div className={kind === "donut" ? "grid justify-items-center gap-5" : ""}>
			{kind === "donut" && (
				<div aria-hidden="true" className="grid size-32 shrink-0 place-items-center rounded-full" style={{ background: `conic-gradient(${slices.join(",")}, ${colors[0]} 100%)` }}>
					<span className="grid size-23 place-items-center rounded-full bg-white text-lg font-bold text-slate-900">{format(total)}</span>
				</div>
			)}
			<ul className={kind === "donut" ? "grid w-full gap-x-5 gap-y-2 text-sm sm:grid-cols-2" : "min-w-0 space-y-2.5 text-sm"}>
				{labels.map((label, index) => (
					<li key={`${label}-${index}`}>
						<div className="flex items-center justify-between gap-2">
							<span className="inline-flex min-w-0 items-center gap-2 text-slate-700">
								{kind === "donut" && <Swatch color={sliceColors[index]} />}
								<span className="wrap-anywhere">{label}</span>
							</span>
							<span className="shrink-0 font-semibold text-slate-900 tabular-nums">{format(values[index] ?? 0)}</span>
						</div>
						{kind === "bar" && <div aria-hidden="true" className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100">
							<div className="h-full rounded-full" style={{ width: `${(values[index] ?? 0) / max * 100}%`, backgroundColor: series[0]?.color ?? colors[index % colors.length] }} />
						</div>}
					</li>
				))}
			</ul>
		</div>
	);
}

export function AnalyticsChart({ title, description, kind, labels, series, unit, maximum, emptyMessage }: AnalyticsChartProps) {
	const format = unit === "INR" ? formatAnalyticsMoney : (value: number) => countFormat.format(value);
	return (
		<section aria-label={title} className="min-w-0 rounded-xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-5">
			<h3 className="text-sm font-bold text-slate-950">{title}</h3>
			{description && <p className="mt-1 text-sm text-slate-600">{description}</p>}
			<div className="mt-4 min-h-36">
				{!labels.length || !series.some(({ values }) => values.some((value) => value > 0))
					? <p className="grid min-h-36 place-items-center rounded-lg bg-slate-50 p-4 text-center text-sm text-slate-600">{emptyMessage ?? "No activity for this date range."}</p>
					: kind === "line"
						? <TrendChart labels={labels} series={series} format={format} />
						: kind === "column"
							? <ColumnChart labels={labels} series={series[0]} format={format} />
							: <BreakdownChart kind={kind} labels={labels} series={series} format={format} maximum={maximum} />}
			</div>
		</section>
	);
}
