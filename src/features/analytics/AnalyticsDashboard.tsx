import { Activity, CalendarDays, type LucideIcon, RefreshCw } from "lucide-react";
import { createContext, type FormEvent, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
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
const AnalyticsRefreshContext = createContext(0);

export function AnalyticsRefreshFeedback({ revision, children }: { revision: number; children: ReactNode }) {
	return <AnalyticsRefreshContext.Provider value={revision}>{children}</AnalyticsRefreshContext.Provider>;
}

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

function ChartValues({ labels, series, format, isTrend }: Pick<AnalyticsChartProps, "labels" | "series"> & {
	format: (value: number) => string; isTrend: boolean;
}) {
	const [valuesOpen, setValuesOpen] = useState(false);
	return (
		<details className="mt-3 text-xs text-slate-600" onToggle={(event) => setValuesOpen(event.currentTarget.open)}>
			<summary className="w-fit cursor-pointer rounded font-medium text-brand-700">View chart values</summary>
			{valuesOpen && <div className="mt-2 max-h-48 overflow-auto">
				<table className="w-full text-left">
					<thead><tr><th scope="col" className="p-1">{isTrend ? "Date" : "Name"}</th>{series.map(({ name }) => <th key={name} scope="col" className="p-1 text-right">{name}</th>)}</tr></thead>
					<tbody>{labels.map((label, index) => <tr className="border-t border-slate-100" key={`${label}-${index}`}><th scope="row" className="p-1 font-normal">{label}</th>{series.map(({ name, values }) => <td className="p-1 text-right tabular-nums" key={name}>{format(values[index] ?? 0)}</td>)}</tr>)}</tbody>
				</table>
			</div>}
		</details>
	);
}

function Swatch({ color }: { color: string }) {
	return <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />;
}

const compactNumber = new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 });
const axisTick = { fill: "#475569", fontSize: 11 };
const tooltipStyle = { borderColor: "#e2e8f0", borderRadius: 8, fontSize: 12, maxWidth: "100%", whiteSpace: "normal" };
const shortenLabel = (label: string) => label.length > 14 ? `${label.slice(0, 13)}…` : label;
const seriesColor = (series: ChartSeries, index: number) => series.color ?? colors[index % colors.length];
const seriesKey = (index: number) => `value${index}`;

function ChartPlot({ kind, labels, series, unit, maximum, format }: Omit<AnalyticsChartProps, "title"> & { format: (value: number) => string }) {
	const plot = useRef<HTMLDivElement>(null);
	const [entrance, setEntrance] = useState<"waiting" | "animating" | "ready">("waiting");
	useEffect(() => {
		const element = plot.current;
		if (!element) return;

		const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
		if (reducedMotion.matches || typeof IntersectionObserver === "undefined") {
			setEntrance("ready");
			return;
		}

		const observer = new IntersectionObserver(([entry]) => {
			if (entry.intersectionRatio < 0.15) return;
			observer.disconnect();
			setEntrance("animating");
		}, { threshold: 0.15 });
		const respectMotionPreference = () => {
			if (!reducedMotion.matches) return;
			observer.disconnect();
			setEntrance("ready");
		};
		observer.observe(element);
		reducedMotion.addEventListener("change", respectMotionPreference);
		return () => {
			observer.disconnect();
			reducedMotion.removeEventListener("change", respectMotionPreference);
		};
	}, []);

	const animation = {
		isAnimationActive: entrance === "animating",
		animationDuration: 750,
		animationEasing: "ease-out" as const,
		animationBegin: 0,
	};
	const finishEntrance = () => setEntrance("ready");
	const data = labels.map((label, index) => ({
		label,
		...Object.fromEntries(series.map(({ values }, seriesIndex) => [seriesKey(seriesIndex), values[index] ?? 0])),
	}));
	const formatTick = (value: number) => unit === "INR" ? `₹${compactNumber.format(value / 100)}` : compactNumber.format(value);
	const tooltip = <Tooltip formatter={(value) => typeof value === "number" ? format(value) : value}
		labelFormatter={(label) => kind === "line" ? dateLabel(String(label)) : String(label)}
		contentStyle={tooltipStyle} itemStyle={{ whiteSpace: "normal" }} isAnimationActive={false} />;
	const numericAxis = {
		domain: [0, maximum ?? "auto"] as [number, number | "auto"],
		allowDecimals: unit === "INR" || maximum !== undefined,
		tickFormatter: formatTick, tick: axisTick, tickLine: false, axisLine: false, tickCount: 5,
	};

	if (kind === "donut") {
		const breakdown = labels.map((label, index) => ({
			label,
			value: series[0].values[index] ?? 0,
			fill: outcomeColors[label.toLowerCase()] ?? colors[index % colors.length],
		}));
		const total = breakdown.reduce((sum, entry) => sum + entry.value, 0);
		return <div className="grid justify-items-center gap-4">
			<div ref={plot} className="relative h-40 w-full">
				{entrance !== "waiting" && <ResponsiveContainer width="100%" height="100%" minWidth={0}>
					<PieChart>
						<Pie data={breakdown} nameKey="label" dataKey="value" innerRadius={46} outerRadius={67} stroke="none"
							{...animation} onAnimationEnd={finishEntrance} />
						{tooltip}
					</PieChart>
				</ResponsiveContainer>}
				<span aria-hidden="true" className="pointer-events-none absolute inset-0 grid place-items-center text-lg font-bold tabular-nums">{format(total)}</span>
			</div>
			<ul className="grid w-full gap-x-5 gap-y-2 text-sm sm:grid-cols-2">
				{breakdown.map(({ label, value, fill }, index) => <li key={`${label}-${index}`} className="flex min-w-0 items-center justify-between gap-2">
					<span className="inline-flex min-w-0 items-center gap-2 text-slate-700"><Swatch color={fill} /><span className="wrap-anywhere">{label}</span></span>
					<span className="shrink-0 font-semibold tabular-nums text-slate-900">{format(value)}</span>
				</li>)}
			</ul>
		</div>;
	}

	const height = kind === "bar" ? Math.max(172, labels.length * 30 + 32) : 192;
	return (
		<div className="min-w-0">
			{kind === "line" && <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-700">
				{series.map((entry, index) => <span key={entry.name} className="inline-flex items-center gap-1.5"><Swatch color={seriesColor(entry, index)} />{entry.name}</span>)}
			</div>}
			<div ref={plot} style={{ height }}>
				{entrance !== "waiting" && <ResponsiveContainer width="100%" height="100%" minWidth={0}>
					{kind === "line" ? <LineChart data={data} margin={{ top: 6, right: 13, bottom: 0, left: 0 }}>
						<CartesianGrid vertical={false} stroke="#e2e8f0" strokeDasharray="4 4" />
						<XAxis dataKey="label" tickFormatter={dateLabel} tick={axisTick} axisLine={false} tickLine={false} minTickGap={20} />
						<YAxis {...numericAxis} width={unit === "INR" ? 60 : 34} />
						{tooltip}
						{series.map((entry, index) => <Line key={entry.name} name={entry.name} dataKey={seriesKey(index)}
							stroke={seriesColor(entry, index)} strokeWidth={2} dot={labels.length === 1} activeDot={{ r: 4 }}
							{...animation} onAnimationEnd={index === series.length - 1 ? finishEntrance : undefined} />)}
					</LineChart> : <BarChart data={data} layout={kind === "bar" ? "vertical" : "horizontal"} margin={{ top: 6, right: 13, bottom: 0, left: 0 }}>
						<CartesianGrid horizontal={kind === "column"} vertical={kind === "bar"} stroke="#e2e8f0" strokeDasharray="4 4" />
						{kind === "bar" ? <XAxis {...numericAxis} type="number" />
							: <XAxis dataKey="label" tickFormatter={shortenLabel} tick={axisTick} axisLine={false} tickLine={false} />}
						{kind === "bar" ? <YAxis type="category" dataKey="label" tickFormatter={shortenLabel} tick={axisTick} width={105} axisLine={false} tickLine={false} />
							: <YAxis {...numericAxis} width={unit === "INR" ? 60 : 34} />}
						{tooltip}
						<Bar name={series[0].name} dataKey={seriesKey(0)} fill={seriesColor(series[0], 0)} maxBarSize={kind === "bar" ? 16 : 48}
							radius={kind === "bar" ? [0, 4, 4, 0] : [4, 4, 0, 0]} {...animation} onAnimationEnd={finishEntrance} />
					</BarChart>}
				</ResponsiveContainer>}
			</div>
		</div>
	);
}

export function AnalyticsChart({ title, description, kind, labels, series, unit, maximum, emptyMessage }: AnalyticsChartProps) {
	const format = unit === "INR" ? formatAnalyticsMoney : (value: number) => countFormat.format(value);
	const revision = useContext(AnalyticsRefreshContext);
	return (
		<section aria-label={title} className="min-w-0 rounded-xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-5">
			<h3 className="text-sm font-bold text-slate-950">{title}</h3>
			{description && <p className="mt-1 text-sm text-slate-600">{description}</p>}
			<div className="mt-4 min-h-36">
				{!labels.length || !series.some(({ values }) => values.some((value) => value > 0))
					? <p className="grid min-h-36 place-items-center rounded-lg bg-slate-50 p-4 text-center text-sm text-slate-600">{emptyMessage ?? "No activity for this date range."}</p>
					: <>
						<ChartPlot key={revision} kind={kind} labels={labels} series={series} unit={unit} maximum={maximum} format={format} />
						{kind !== "donut" && <ChartValues labels={labels} series={series} format={format} isTrend={kind === "line"} />}
					</>}
			</div>
		</section>
	);
}
