import { Link } from "@tanstack/react-router";
import { Box, Check, ChevronDown, Coins, Filter, Folder, FolderOpen, Grid3X3, Plus, Search, SquarePen, ToggleLeft, ToggleRight } from "lucide-react";
import { type FormEvent, useState } from "react";
import { AdminLayout } from "#/components/layout/AdminLayout";
import { PublicLayout } from "#/components/layout/PublicLayout";
import { Button } from "#/components/ui/Button";
import {
	FormField,
	SelectInput,
	TextareaInput,
	TextInput,
} from "#/components/ui/FormField";
import { Modal } from "#/components/ui/Modal";
import { Pagination } from "#/components/ui/Pagination";
import { Toast } from "#/components/ui/Toast";
import { useToast } from "#/components/ui/useToast";
import { paiseToRupees, rupeeInputPattern } from "#/lib/rupees";
import type { getAdminCategories } from "#/server/features/service-categories/admin-list";
import {
	type CategoryKind,
	type CategoryList,
	type CategoryOption,
	type CategorySearch,
	categoryPageSize,
	type MainCategoryRow,
	maxCategoryDescriptionLength,
	parseCategorySearch,
	type SubcategoryRow,
} from "#/server/features/service-categories/admin-model";

type Row = MainCategoryRow | SubcategoryRow;
type CategoryResult = Awaited<ReturnType<typeof getAdminCategories>>;
type Editor = { action: "save"; row?: Row } | { action: "status"; row: Row };

interface CategoryAdminPageProps {
	kind: CategoryKind;
	result: CategoryResult;
	search: CategorySearch;
	onSearch: (search: CategorySearch) => void;
	refresh: () => Promise<unknown>;
}

const categoryGradient = "bg-linear-to-r from-blue-600 to-violet-600 hover:from-blue-700 hover:to-violet-700";
const subcategoryGradient = "bg-linear-to-r from-emerald-600 to-emerald-700 hover:from-emerald-700 hover:to-emerald-800";

export function CategoryAdminPage({
	kind,
	result,
	search,
	onSearch,
	refresh,
}: CategoryAdminPageProps) {
	const [editor, setEditor] = useState<Editor | null>(null);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState("");
	const [notice, setNotice] = useState("");
	const { toast, notify, dismissToast } = useToast();
	const sub = kind === "sub";
	const singular = sub ? "subcategory" : "main category";
	const title = sub ? "Sub Service Categories" : "Service Categories";

	function open(nextEditor: Editor) {
		setError("");
		setNotice("");
		setEditor(nextEditor);
	}
	function close() {
		if (!saving) setEditor(null);
	}

	async function submit(data: FormData) {
		if (saving || !editor) return;
		data.set("kind", kind);
		setSaving(true);
		setError("");
		try {
			const response = await fetch("/api/admin/categories", {
				method: "POST",
				body: data,
				credentials: "same-origin",
			});
			const payload = await response.json();
			if (!response.ok || payload?.ok !== true) {
				if (response.status >= 500) {
					notify("error", "Could not save the category. Try again.");
					return;
				}
				setError(
					typeof payload?.message === "string"
						? payload.message
						: "Could not save the category.",
				);
				return;
			}
			setEditor(null);
			notify("success",
				editor.action === "status"
					? `${editor.row.name} ${editor.row.isActive ? "deactivated" : "activated"}.`
					: `${sub ? "Subcategory" : "Main category"} ${editor.row ? "updated" : "created"}.`,
			);
			try {
				await refresh();
			} catch {
				setNotice("Saved, but the list couldn’t be updated yet.");
			}
		} catch {
			notify("error", "Could not save the category. Try again.");
		} finally {
			setSaving(false);
		}
	}

	if (result.status !== "admin") {
		return (
			<PublicLayout>
				<p role="alert">
					{result.status === "unavailable"
						? "Session unavailable. Please try again later."
						: "You do not have permission to view this page."}
				</p>
			</PublicLayout>
		);
	}

	const list = result.list;
	return (
		<AdminLayout user={result.user}>
			<Toast message={toast} onDismiss={dismissToast} />
			<div className="mx-auto flex w-full max-w-240 flex-col gap-6 sm:gap-7">
				<h1 className="sr-only">Categories</h1>
				<nav aria-label="Category views" className="grid w-fit max-w-full grid-cols-2 gap-1 self-center rounded-2xl bg-white p-1.5 shadow-md">
					{([{ label: "Service Categories", tab: undefined, icon: Folder }, { label: "Sub Service Categories", tab: "sub", icon: Grid3X3 }] as const).map(({ label, icon: Icon, tab }) => (
						<Link key={label} to="/admin/categories" search={{ tab }}
							aria-current={label === title ? "page" : false}
							className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-2.5 py-2 text-center text-xs font-semibold sm:px-5 sm:text-sm ${label === title ? `${sub ? subcategoryGradient : categoryGradient} text-white shadow-sm` : "text-slate-700 hover:bg-slate-50"}`}>
							<Icon aria-hidden="true" className="size-4 shrink-0" />{label}
						</Link>
					))}
				</nav>
				{notice && (
					<output className="block text-sm text-emerald-700">{notice}</output>
				)}
				{list ? (
					<>
						<Summary counts={list.counts} sub={sub} />
						{sub && !list.parents.length && (
							<p className="text-sm text-slate-700">
								Create a{" "}
								<Link to="/admin/categories" className="font-semibold text-brand-700 underline">
									main category
								</Link>{" "}
								first to add subcategories.
							</p>
						)}
						<CategoryFilters
							key={JSON.stringify([search.q, search.status, search.parent])}
							kind={kind}
							search={search}
							parents={list.parents}
							onSearch={onSearch}
							onAdd={() => open({ action: "save" })}
						/>
						<section aria-label={`${title} list`} className="overflow-hidden rounded-2xl bg-white shadow-md">
							<CategoryRows kind={kind} list={list} open={open} />
							{list.totalItems > categoryPageSize && (
								<div className="border-t border-slate-100 px-4 py-3">
									<Pagination
										page={list.page}
										totalItems={list.totalItems}
										pageSize={categoryPageSize}
										onPageChange={(page) => onSearch({ ...search, page: page > 1 ? page : undefined })}
									/>
								</div>
							)}
						</section>
					</>
				) : (
					<p role="alert" className="text-sm text-rose-700">
						Unable to load categories. Refresh the page to try again.
					</p>
				)}
			</div>
			{list && (
				<>
					{editor?.action === "save" && (
						<Modal
							open
							onClose={close}
							closeOnBackdrop={!saving}
							title={`${editor.row ? "Edit" : "Add"} ${singular}`}
						>
							<CategoryForm
								kind={kind}
								row={editor.row}
								parents={list.parents}
								defaultParent={search.parent}
								saving={saving}
								error={error}
								close={close}
								submit={submit}
							/>
						</Modal>
					)}
					{editor?.action === "status" && (
						<Modal
							open
							onClose={close}
							closeOnBackdrop={!saving}
							title={`${editor.row.isActive ? "Deactivate" : "Activate"} ${singular}`}
						>
							<p className="text-sm text-slate-700">
								{editor.row.isActive ? "Deactivate" : "Activate"}{" "}
								<strong>{editor.row.name}</strong>?
								{editor.row.isActive &&
									editor.row.kind === "main" &&
									" It will no longer appear in the public catalog. Subcategory statuses will not change."}
							</p>
							<InlineError message={error} />
							<div className="mt-5 flex justify-end gap-2">
								<Button variant="outline" disabled={saving} onClick={close}>
									Cancel
								</Button>
								<Button
									variant={editor.row.isActive ? "danger" : "primary"}
									isLoading={saving}
									onClick={() => {
										const data = new FormData();
										data.set("action", "status");
										data.set("id", editor.row.id);
										data.set("isActive", String(!editor.row.isActive));
										void submit(data);
									}}
								>
									{editor.row.isActive ? "Deactivate" : "Activate"}
								</Button>
							</div>
						</Modal>
					)}
				</>
			)}
		</AdminLayout>
	);
}

function Summary({ counts, sub }: { counts: CategoryList["counts"]; sub: boolean }) {
	const cards = [
		{ label: sub ? "Total Sub Categories" : "Total Categories", value: counts.total, icon: sub ? FolderOpen : Box, tone: "text-slate-950", tile: "bg-blue-100 text-blue-600" },
		{ label: sub ? "Active" : "Active Categories", value: counts.active, icon: ToggleRight, tone: "text-emerald-700", tile: "bg-emerald-100 text-emerald-700" },
		{ label: sub ? "Inactive" : "Inactive Categories", value: counts.inactive, icon: ToggleLeft, tone: "text-red-700", tile: "bg-rose-100 text-rose-700" },
	];
	if (!sub) cards.push({ label: "Total Sub-Categories", value: counts.subcategories ?? 0, icon: FolderOpen, tone: "text-violet-700", tile: "bg-violet-100 text-violet-700" });
	return (
		<dl className={`grid grid-cols-2 gap-3 sm:gap-5 ${sub ? "sm:grid-cols-3" : "lg:grid-cols-4"}`}>
			{cards.map(({ label, value, icon: Icon, tone, tile }) => (
				<div key={label} className="relative flex min-h-23 flex-col justify-center rounded-2xl bg-white p-4 pr-12 shadow-md sm:pr-17">
					<dt className="mt-1 text-xs font-medium text-slate-600">{label}</dt>
					<dd className={`order-first text-2xl leading-none font-extrabold ${tone}`}>{value.toLocaleString("en-IN")}</dd>
					<dd aria-hidden="true" className={`absolute right-3 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-xl sm:right-5 sm:size-10 ${tile}`}>
						<Icon aria-hidden="true" className="size-5" />
					</dd>
				</div>
			))}
		</dl>
	);
}

function ParentOptions({ parents }: { parents: CategoryOption[] }) {
	return parents.map((parent) => (
		<option key={parent.id} value={parent.id}>
			{parent.name}
			{parent.isActive ? "" : " (inactive)"}
		</option>
	));
}

function CategoryFilters({
	kind,
	search,
	parents,
	onSearch,
	onAdd,
}: {
	kind: CategoryKind;
	search: CategorySearch;
	parents: CategoryOption[];
	onSearch: (search: CategorySearch) => void;
	onAdd: () => void;
}) {
	const sub = kind === "sub";
	return (
		<form
			className="flex flex-wrap items-center gap-3 rounded-2xl bg-white p-4 shadow-md sm:p-5"
			onSubmit={(event) => {
				event.preventDefault();
				onSearch(
					parseCategorySearch(
						Object.fromEntries(new FormData(event.currentTarget)),
						kind,
					),
				);
			}}
		>
			<div className="relative w-full sm:mr-auto sm:w-2/5">
				<button type="submit" aria-label="Search categories" className="absolute inset-y-0 left-0 grid w-10 place-items-center rounded-l-lg text-slate-500 hover:text-brand-700">
					<Search aria-hidden="true" className="size-4" />
				</button>
				<TextInput
					aria-label="Search categories"
					name="q"
					type="search"
					defaultValue={search.q}
					maxLength={100}
					className="pl-10 text-sm"
					placeholder={sub ? "Search sub-categories..." : "Search service categories..."}
				/>
			</div>
			{(search.q || search.status || search.parent) && (
				<Button variant="ghost" size="sm" onClick={() => onSearch({})}>Clear</Button>
			)}
			{sub ? (
				<details className="relative">
					<summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 [&::-webkit-details-marker]:hidden">
						<Filter aria-hidden="true" className="size-4" /> Filters <ChevronDown aria-hidden="true" className="size-3.5" />
					</summary>
					<div className="absolute top-full left-0 z-10 mt-2 grid w-56 max-w-[calc(100vw-4rem)] gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-lg sm:right-0 sm:left-auto">
						<FormField id="category-status" label="Status">
							<SelectInput id="category-status" name="status" defaultValue={search.status ?? "all"}
								onChange={(event) => event.currentTarget.form?.requestSubmit()}>
								<option value="all">All Status</option>
								<option value="active">Active</option>
								<option value="inactive">Inactive</option>
							</SelectInput>
						</FormField>
						<FormField id="category-parent" label="Main category">
							<SelectInput id="category-parent" name="parent" defaultValue={search.parent ?? ""}
								onChange={(event) => event.currentTarget.form?.requestSubmit()}>
								<option value="">All main categories</option>
								{search.parent && !parents.some((parent) => parent.id === search.parent) && (
									<option value={search.parent}>Unavailable category</option>
								)}
								<ParentOptions parents={parents} />
							</SelectInput>
						</FormField>
					</div>
				</details>
			) : (
				<SelectInput
					aria-label="Status"
					name="status"
					defaultValue={search.status ?? "all"}
					className="max-w-fit"
					onChange={(event) => event.currentTarget.form?.requestSubmit()}
				>
					<option value="all">All Status</option>
					<option value="active">Active</option>
					<option value="inactive">Inactive</option>
				</SelectInput>
			)}
			<Button onClick={onAdd} disabled={sub && !parents.length} className={sub ? subcategoryGradient : categoryGradient}
				leftIcon={<Plus aria-hidden="true" className="size-4" />}>
				{sub ? "Add Sub Category" : "Add Category"}
			</Button>
		</form>
	);
}

function CategoryRows({
	kind,
	list,
	open,
}: {
	kind: CategoryKind;
	list: CategoryList;
	open: (editor: Editor) => void;
}) {
	if (!list.rows.length)
		return (
			<p className="rounded-xl bg-slate-50 p-5 text-sm text-slate-600">
				No {kind === "sub" ? "subcategories" : "main categories"} found.
			</p>
		);
	return (
		<ul className="divide-y divide-slate-200">
			{list.rows.map((row) => (
				<li key={row.id} className={`flex items-center gap-2 px-3 py-3.5 transition-opacity sm:gap-3 sm:px-5 ${row.isActive && (row.kind === "main" || row.categoryIsActive) ? "" : "opacity-65"}`}>
					{row.imageUrl ? (
						<img src={row.imageUrl} alt="" width={44} height={44} loading="lazy" referrerPolicy="no-referrer"
							className="size-9 shrink-0 rounded-lg object-contain sm:size-11" />
					) : (
						<div className="grid size-9 shrink-0 place-items-center rounded-lg bg-blue-50 text-blue-600 sm:size-11">
							<Folder aria-hidden="true" className="size-5" />
						</div>
					)}
					<div className="min-w-0 flex-1 space-y-1">
						<div className="flex flex-wrap items-center gap-x-2 gap-y-1">
							<h3 className="text-sm font-bold wrap-anywhere text-slate-900">{row.name}</h3>
							<span className={`rounded-full px-2.5 py-1 text-[10px] leading-none font-bold uppercase ${row.isActive ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-700"}`}>
								{row.isActive ? "Active" : "Inactive"}
							</span>
						</div>
						<div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
							{row.kind === "main" ? (
								<>
									<Link className="inline-flex items-center gap-1 hover:text-brand-700 hover:underline" to="/admin/categories"
										search={{ tab: "sub", parent: row.id }} aria-label={`View ${row.subcategoryCount} subcategories under ${row.name}`}>
										<FolderOpen aria-hidden="true" className="size-3.5" />{row.subcategoryCount} total sub-categories
									</Link>
									<span className="inline-flex items-center gap-1"><Check aria-hidden="true" className="size-3.5 text-emerald-600" />{row.activeSubcategoryCount} active</span>
								</>
							) : (
								<>
									<span className="inline-flex min-w-0 items-center gap-1"><Folder aria-hidden="true" className="size-3.5 shrink-0" /><span className="wrap-anywhere">Parent: {row.categoryName}{row.categoryIsActive ? "" : " (inactive)"}</span></span>
									<span className="font-semibold text-emerald-700"><span className="sr-only">Service Charge: </span><span>{row.serviceChargePaise == null ? "Not configured" : `₹${paiseToRupees(row.serviceChargePaise)}`}</span></span>
									<span className="inline-flex items-center gap-1 font-semibold text-violet-700"><Coins aria-hidden="true" className="size-3.5 text-amber-600" />{Number(row.coinsRequired).toLocaleString("en-IN")} coins</span>
								</>
							)}
						</div>
						{row.description && <p className="line-clamp-2 text-xs wrap-anywhere text-slate-600">{row.description}</p>}
					</div>
					<div className="flex shrink-0 items-center gap-1 sm:gap-2">
						<button type="button" aria-label={`Edit ${row.name}`} title={`Edit ${row.name}`} onClick={() => open({ action: "save", row })}
							className="grid size-8 place-items-center rounded-lg text-blue-600 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-blue-600">
							<SquarePen aria-hidden="true" className="size-4" />
						</button>
						<button type="button" role="switch" aria-checked={row.isActive} aria-label={`${row.name} active`}
							title={row.isActive ? "Deactivate" : "Activate"} onClick={() => open({ action: "status", row })}
							className={`relative h-5 w-9 rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 ${row.isActive ? "bg-emerald-600" : "bg-slate-400"}`}>
							<span aria-hidden="true" className={`absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow-sm transition-transform ${row.isActive ? "translate-x-4" : ""}`} />
						</button>
					</div>
				</li>
			))}
		</ul>
	);
}

function InlineError({ message }: { message: string }) {
	return message ? (
		<p role="alert" className="mt-3 text-sm text-rose-700">
			{message}
		</p>
	) : null;
}

function CategoryForm({
	kind,
	row,
	parents,
	defaultParent,
	saving,
	error,
	close,
	submit,
}: {
	kind: CategoryKind;
	row?: Row;
	parents: CategoryOption[];
	defaultParent?: string;
	saving: boolean;
	error: string;
	close: () => void;
	submit: (data: FormData) => Promise<void>;
}) {
	const [fileKey, setFileKey] = useState(0);
	const [hasFile, setHasFile] = useState(false);
	const sub = row?.kind === "sub" ? row : undefined;
	function onSubmit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const data = new FormData(event.currentTarget);
		if (!hasFile) data.delete("image");
		data.set("action", "save");
		if (row) data.set("id", row.id);
		void submit(data);
	}
	return (
		<form onSubmit={onSubmit}>
			<fieldset disabled={saving} className="space-y-4">
				{kind === "sub" && (
					<FormField id="edit-category-parent" label="Main category" required>
						<SelectInput
							id="edit-category-parent"
							name="categoryId"
							required
							defaultValue={sub?.categoryId ?? defaultParent ?? ""}
						>
							<option value="">Select a main category</option>
							<ParentOptions parents={parents} />
						</SelectInput>
					</FormField>
				)}
				<FormField id="edit-category-name" label="Name" required>
					<TextInput
						id="edit-category-name"
						name="name"
						required
						maxLength={kind === "sub" ? 200 : 100}
						defaultValue={row?.name}
					/>
				</FormField>
				<FormField
					id="edit-category-description"
					label={kind === "sub" ? "Service description" : "Description"}
					hint={kind === "sub" ? "Describe what the service includes and whether parts are included." : undefined}
					required={kind === "sub"}
				>
					<TextareaInput
						id="edit-category-description"
						name="description"
						required={kind === "sub"}
						maxLength={maxCategoryDescriptionLength}
						defaultValue={row?.description ?? ""}
					/>
				</FormField>
				{kind === "sub" && (
					<div className="grid gap-3 sm:grid-cols-2">
						<FormField id="edit-category-service-charge" label="Service Charge (₹)" required>
							<TextInput
								id="edit-category-service-charge"
								name="serviceCharge"
								inputMode="decimal"
								pattern={rupeeInputPattern}
								required
								defaultValue={sub?.serviceChargePaise == null ? "" : paiseToRupees(sub.serviceChargePaise)}
							/>
						</FormField>
						<FormField id="edit-category-coins" label="Technician coin cost" required>
							<TextInput
								id="edit-category-coins"
								name="coinsRequired"
								inputMode="decimal"
								pattern="[0-9]{1,10}(\.[0-9]{1,2})?"
								required
								defaultValue={sub?.coinsRequired}
							/>
						</FormField>
					</div>
				)}
				<FormField
					id="edit-category-image"
					label={
						row?.imageUrl ? "Replace image (optional)" : "Image (optional)"
					}
					hint={
						row?.imageUrl
							? "JPG or PNG, up to 5 MB. Leave empty to keep the current image."
							: "JPG or PNG, up to 5 MB."
					}
				>
					<TextInput
						key={fileKey}
						id="edit-category-image"
						name="image"
						type="file"
						accept="image/jpeg,image/png"
						aria-describedby="edit-category-image-hint"
						onChange={(event) =>
							setHasFile(Boolean(event.currentTarget.files?.length))
						}
					/>
					{hasFile && (
						<Button
							variant="ghost"
							size="sm"
							className="self-start"
							onClick={() => {
								setHasFile(false);
								setFileKey((key) => key + 1);
							}}
						>
							Clear selected image
						</Button>
					)}
				</FormField>
			</fieldset>
			<InlineError message={error} />
			<div className="mt-5 flex justify-end gap-2">
				<Button variant="outline" disabled={saving} onClick={close}>
					Cancel
				</Button>
				<Button type="submit" isLoading={saving}>
					{row ? "Save changes" : "Create"}
				</Button>
			</div>
		</form>
	);
}
