import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import {
	BadgeCheck,
	Camera,
	Clock3,
	IdCard,
	Landmark,
	LogOut,
	MapPin,
	Pencil,
	ShieldAlert,
	ShieldCheck,
	UserRound,
	Wrench,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { PublicLayout } from "#/components/layout/PublicLayout";
import { TechnicianLayout } from "#/components/layout/TechnicianLayout";
import { Button } from "#/components/ui/Button";
import { Modal } from "#/components/ui/Modal";
import { Toast } from "#/components/ui/Toast";
import { UserAvatar } from "#/components/ui/UserAvatar";
import { useToast } from "#/components/ui/useToast";
import { AddressMapPicker, type AddressPin } from "#/features/auth/AddressMapPicker";
import { useLogout } from "#/features/auth/useLogout";
import { useLiveAccount } from "#/features/live/account-query";
import { accountScope, liveQuery, refreshLiveQueries, useAccountScope } from "#/features/live/live-query";
import { BankEditor } from "#/features/technician/BankEditor";
import { ContactEditor } from "#/features/technician/ContactEditor";
import { IdentityEditor } from "#/features/technician/IdentityEditor";
import { ServiceRequests } from "#/features/technician/ServiceRequests";
import { getRouteEntry } from "#/server/auth/state";
import type { AddressLookup } from "#/server/features/technician/addressLookup";
import { saveOwnTechnicianProfile } from "#/server/features/technician/profile";
import { getTechnicianProfilePage } from "#/server/features/technician/profile-page";
import { technicianBasicDetailsSchema } from "#/server/features/technician/profileModel";

export const Route = createFileRoute("/technician/profile")({
	beforeLoad: ({ context }) => {
		const entry = getRouteEntry(context.auth);
		if (entry.status === "guest") throw redirect({ to: "/technician/login" });
		return { entry };
	},
	loader: ({ context: { entry, auth, queryClient } }) => {
		const scope = accountScope(auth);
		return scope && entry.status === "authenticated" && entry.user.roles.includes("technician") && entry.profile
			? queryClient.fetchQuery(technicianProfileQuery(scope)).catch(() => null)
			: null;
	},
	component: TechnicianProfile,
});

const cardClass =
	"min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6";
const fieldClass = "min-w-0 break-words";
const technicianProfileQuery = (scope: string) =>
	liveQuery(scope, ["technician-profile"], ["profile", "catalog"], ({ signal }) => getTechnicianProfilePage({ signal }));
const addressFields = [
	["addressLine", "Shop number and name"],
	["area", "Area"],
	["city", "City"],
	["state", "State"],
	["pincode", "PIN code"],
] as const;
type AddressField = (typeof addressFields)[number][0];
type AddressDraft = Record<AddressField, string>;

function ProfileField({
	label,
	value,
	icon: Icon,
}: {
	label: string;
	value: string;
	icon?: typeof UserRound;
}) {
	return (
		<div className={fieldClass}>
			<dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
				{label}
			</dt>
			<dd className="mt-1 flex min-w-0 items-start gap-2 text-sm font-medium text-slate-900">
				{Icon ? (
					<Icon
						aria-hidden="true"
						className="mt-0.5 size-4 shrink-0 text-slate-400"
					/>
				) : null}
				<span className="min-w-0 break-words">{value || "Not provided"}</span>
			</dd>
		</div>
	);
}

function SectionHeading({
	icon: Icon,
	title,
	description,
	id,
}: {
	icon: typeof UserRound;
	title: string;
	description?: string;
	id?: string;
}) {
	return (
		<div className="mb-5 flex items-start gap-3">
			<span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
				<Icon aria-hidden="true" className="size-5" />
			</span>
			<div className="min-w-0">
				<h2 id={id} className="text-base font-semibold text-slate-900">
					{title}
				</h2>
				{description ? (
					<p className="mt-1 text-sm text-slate-600">{description}</p>
				) : null}
			</div>
		</div>
	);
}

function StatusPill({
	children,
	tone = "neutral",
}: {
	children: ReactNode;
	tone?: "success" | "warning" | "error" | "neutral";
}) {
	const styles = {
		success: "border-emerald-200 bg-emerald-50 text-emerald-800",
		warning: "border-amber-200 bg-amber-50 text-amber-800",
		error: "border-rose-200 bg-rose-50 text-rose-800",
		neutral: "border-slate-200 bg-slate-100 text-slate-700",
	};
	return (
		<span
			className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold capitalize ${styles[tone]}`}
		>
			{children}
		</span>
	);
}

function TechnicianProfile() {
	const entry = getRouteEntry(useLiveAccount());
	const queryClient = useQueryClient();
	const initial = Route.useLoaderData();
	const scope = useAccountScope();
	const { data, refetch } = useQuery({
		...technicianProfileQuery(scope ?? "signed-out"),
		initialData: initial ?? undefined,
		enabled: Boolean(scope && entry.status === "authenticated" && entry.user.roles.includes("technician") && entry.profile),
	});
	const [profile, categories, bank, identities, services] = data ?? [
		null,
		null,
		null,
		null,
		null,
	];
	const logout = useLogout();
	const [detailsOpen, setDetailsOpen] = useState(false);
	const [detailsKey, setDetailsKey] = useState(0);
	const [detailsBusy, setDetailsBusy] = useState(false);
	const [detailsValidation, setDetailsValidation] = useState("");
	const [addressDraft, setAddressDraft] = useState<AddressDraft | null>(null);
	const [pin, setPin] = useState<AddressPin | null>();
	const [mapFeedback, setMapFeedback] = useState("");
	const [photoOpen, setPhotoOpen] = useState(false);
	const [photoBusy, setPhotoBusy] = useState<"upload" | "remove" | null>(null);
	const [photoValidation, setPhotoValidation] = useState("");
	const [photoFile, setPhotoFile] = useState<File | null>(null);
	const [photoVersion, setPhotoVersion] = useState(0);
	const { toast, notify, dismissToast } = useToast();

	function selectAddressPin(next: AddressPin | null, result?: AddressLookup) {
		const previousPin = pin === undefined ? profile?.pin : pin;
		const samePin = !!next && !!previousPin &&
			next.lat.toFixed(7) === previousPin.lat.toFixed(7) &&
			next.lon.toFixed(7) === previousPin.lon.toFixed(7);
		setPin(next);
		if (next && result?.status === "found" && addressDraft) {
			const { houseNumber, street, area, city, state, pincode } = result.address;
			const administrativeParts = new Set(
				[city, state, pincode].filter(Boolean).map((value) => value.toLowerCase()),
			);
			const localLabel = result.displayName.split(",")[0]?.trim() ?? "";
			const shortLabel = localLabel &&
				!administrativeParts.has(localLabel.toLowerCase()) &&
				!/\b(?:district|county|taluk|taluka|tehsil)\b/i.test(localLabel)
				? localLabel : "";
			const suggestions = {
				addressLine: street
					? [houseNumber, street].filter(Boolean).join(" ")
					: (shortLabel || area).slice(0, 550),
				area, city, state, pincode,
			};
			const updated = { ...addressDraft };
			let applied = false;
			let preserved = false;
			for (const [key] of addressFields) {
				const pastedFullAddress = key === "addressLine" &&
					addressDraft.addressLine.split(",").slice(1).some((part) => /^[1-9]\d{5}$/.test(part.trim()));
				if (!suggestions[key]) continue;
				if (samePin && addressDraft[key].trim() && !pastedFullAddress &&
					(key === "addressLine" || key === "area")) {
					preserved = true;
					continue;
				}
				updated[key] = suggestions[key];
				applied = true;
			}
			setAddressDraft(updated);
			setMapFeedback(
				`${applied ? "Available address suggestions applied." : "No additional address details were filled."}${preserved ? " Street or area details were kept for the same pin." : ""}${!city ? " City could not be determined; check it manually." : ""} Review the address before saving.`,
			);
		} else {
			setMapFeedback(next ? "Pin selected. Enter or check the address manually." : "Map pin cleared.");
		}
	}

	async function changePhoto(file: File | null) {
		if (entry.status !== "authenticated" || !entry.profile) return;
		if (
			file &&
			(!(["image/jpeg", "image/png"] as string[]).includes(file.type) ||
				file.size > 5 * 1024 * 1024 ||
				!file.size)
		) {
			setPhotoValidation("Choose a JPEG or PNG image of at most 5 MB.");
			return;
		}
		setPhotoValidation("");
		setPhotoBusy(file ? "upload" : "remove");
		try {
			const body = file ? new FormData() : undefined;
			if (file && body) body.set("photo", file);
			const response = await fetch(
				`/api/technician/profile-photo/${entry.profile.id}`,
				{
					method: file ? "POST" : "DELETE",
					body,
				},
			);
			if (!response.ok) throw new Error("Photo request failed");
			setPhotoVersion(Date.now());
			setPhotoFile(null);
			setPhotoOpen(false);
			notify("success", file ? "Photo updated." : "Photo removed.");
			await refreshLiveQueries(queryClient, new Set(["profile"]), false, false);
		} catch {
			notify("error", "Unable to change the photo.");
		} finally {
			setPhotoBusy(null);
		}
	}

	async function saveDetails(event: React.FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const values = Object.fromEntries(new FormData(event.currentTarget));
		const parsed = technicianBasicDetailsSchema.safeParse({ ...values, pin });
		if (!parsed.success) {
			setDetailsValidation(
				parsed.error.issues[0]?.message ?? "Check the details and try again.",
			);
			return;
		}
		setDetailsValidation("");
		setDetailsBusy(true);
		try {
			await saveOwnTechnicianProfile({ data: parsed.data });
			setDetailsOpen(false);
			notify("success", "Profile details saved.");
			await refreshLiveQueries(queryClient, new Set(["profile"]), false, false);
		} catch {
			notify("error", "Unable to save profile details.");
		} finally {
			setDetailsBusy(false);
		}
	}

	if (
		entry.status !== "authenticated" ||
		!entry.user.roles.includes("technician")
	)
		return (
			<PublicLayout>
				<p role="alert">
					{entry.status === "unavailable"
						? "Session unavailable. Please try again later."
						: "You do not have permission to view this page."}
				</p>
			</PublicLayout>
		);

	const profileImageUrl = entry.profile?.hasPhoto
		? `/api/technician/profile-photo/${entry.profile.id}?v=${photoVersion}`
		: null;
	const suspended = entry.profile?.activeStatus === "suspended";
	const verificationStatus =
		entry.profile?.verificationStatus ?? "Not available";
	const statusTone =
		suspended || verificationStatus === "rejected"
			? "error"
			: verificationStatus === "approved"
				? "success"
				: "warning";
	const statusIcon =
		suspended || verificationStatus === "rejected"
			? ShieldAlert
			: verificationStatus === "approved"
				? ShieldCheck
				: Clock3;
	const StatusIcon = statusIcon;
	const fullAddress = profile
		? [
				profile.addressLine,
				profile.area,
				profile.city,
				profile.state,
				profile.pincode,
			]
				.filter(Boolean)
				.join(", ")
		: "";
	const pending = !suspended && verificationStatus === "pending";
	const editable = Boolean(entry.profile) && !suspended && !pending;

	return (
		<TechnicianLayout
			user={{ ...entry.user, technicianStatus: entry.profile, profileImageUrl }}
			pageTitle="Profile"
			pageDescription={pending ? "View the details you submitted for verification." : "Manage your account, contact information and service details."}
		>
			<Toast message={toast} onDismiss={dismissToast} />
			<div key={editable ? "editable" : "read-only"} className="space-y-6">
				<section
					className={`${cardClass} overflow-hidden`}
					aria-labelledby="account-summary-heading"
				>
					<div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
						<div className="flex min-w-0 items-center gap-4">
							<div className="shrink-0 rounded-full bg-slate-100 p-1 ring-1 ring-slate-200">
								<UserAvatar
									name={entry.user.name}
									imageUrl={profileImageUrl}
									size="lg"
								/>
							</div>
							<div className="min-w-0">
								<p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-700">
									Technician account
								</p>
								<h2
									id="account-summary-heading"
									className="mt-1 break-words text-2xl font-bold tracking-tight text-slate-950"
								>
									{entry.user.name}
								</h2>
								<p className="mt-1 break-all text-sm text-slate-600">
									{profile?.email ||
										profile?.mobile ||
										"Profile contact unavailable"}
								</p>
								<div className="mt-3 flex flex-wrap items-center gap-2">
									<StatusPill tone={statusTone}>
										<StatusIcon aria-hidden="true" className="size-3.5" />
										{suspended ? "Suspended" : verificationStatus}
									</StatusPill>
									{entry.profile?.activeStatus === "inactive" && !suspended ? (
										<StatusPill tone="warning">Inactive</StatusPill>
									) : null}
									{entry.eligible ? (
										<StatusPill tone="success">
											<BadgeCheck aria-hidden="true" className="size-3.5" />
											Approved for services
										</StatusPill>
									) : null}
								</div>
							</div>
						</div>
						<div className="flex shrink-0 flex-wrap gap-2">
							{editable ? (
								<Button
									variant="outline"
									leftIcon={<Camera aria-hidden="true" className="size-4" />}
									onClick={() => {
										setPhotoValidation("");
										setPhotoFile(null);
										setPhotoOpen(true);
									}}
								>
									Change photo
								</Button>
							) : null}
							<Button
								variant="danger"
								leftIcon={<LogOut aria-hidden="true" className="size-4" />}
								isLoading={logout.busy}
								onClick={logout.run}
							>
								Logout
							</Button>
						</div>
					</div>
					{(suspended || entry.profile?.verificationStatus !== "approved") && (
						<aside
							className={`mt-5 flex items-start gap-2 rounded-xl border p-3 text-sm ${suspended ? "border-rose-200 bg-rose-50 text-rose-900" : "border-amber-200 bg-amber-50 text-amber-900"}`}
							aria-live="polite"
						>
							{suspended ? (
								<ShieldAlert
									aria-hidden="true"
									className="mt-0.5 size-4 shrink-0"
								/>
							) : (
								<Clock3 aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
							)}
							<p>
								{suspended ? (
									<>
										Account suspended.{" "}
										{entry.profile?.suspensionReason
											? `Reason: ${entry.profile.suspensionReason}`
											: "Please contact support."}{" "}
										Profile is read-only.
									</>
								) : pending ? (
									<>
										Account verification is pending. Your profile is read-only during review.{" "}
										<Link to="/technician/status" className="font-semibold underline underline-offset-2">View application status</Link>
									</>
								) : (
									<>
										Your account is {verificationStatus.toLowerCase()}. Some
										technician features remain restricted until approval.
									</>
								)}
							</p>
						</aside>
					)}
					{entry.eligible && (
						<div className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-100 pt-4 text-sm">
							<span className="font-medium text-slate-500">
								Service categories
							</span>
							<span className="break-words font-semibold text-slate-900">
								{categories?.join(", ") || "Not available"}
							</span>
						</div>
					)}
				</section>

				<div className="grid min-w-0 grid-cols-1 items-start gap-5 lg:grid-cols-2 lg:gap-6">
					<section
						className={cardClass}
						aria-labelledby="personal-details-heading"
					>
						<div className="flex items-start justify-between gap-3">
							<SectionHeading
								id="personal-details-heading"
								icon={UserRound}
								title="Personal Details & Address"
								description="Your profile and primary address."
							/>
							{editable && profile ? (
								<Button
									size="sm"
									className="shrink-0"
									leftIcon={<Pencil aria-hidden="true" className="size-4" />}
									onClick={() => {
										setAddressDraft({
											addressLine: profile.addressLine,
											area: profile.area,
											city: profile.city,
											state: profile.state,
											pincode: profile.pincode,
										});
										setPin(undefined);
										setMapFeedback("");
										setDetailsKey((key) => key + 1);
										setDetailsValidation("");
										setDetailsOpen(true);
									}}
								>
									Edit details
								</Button>
							) : null}
						</div>
						{profile ? (
							<dl className="grid min-w-0 grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-2">
								<ProfileField label="Full name" value={profile.name} />
								<ProfileField
									label="Gender"
									value={
										profile.gender
											? profile.gender[0].toUpperCase() +
												profile.gender.slice(1)
											: "Not provided"
									}
								/>
								<ProfileField
									label="Date of birth"
									value={profile.dateOfBirth}
								/>
								<div className="sm:col-span-2">
									<ProfileField
										label="Address"
										value={fullAddress}
										icon={MapPin}
									/>
								</div>
							</dl>
						) : (
							<p role="alert" className="text-sm text-rose-700">
								Profile details are temporarily unavailable.
							</p>
						)}
					</section>

					<section
						className={cardClass}
						aria-labelledby="contact-security-heading"
					>
						<SectionHeading
							id="contact-security-heading"
							icon={ShieldCheck}
							title="Contact & Security"
							description={pending ? "Your registered mobile number and email." : "Keep your contact details current and verified."}
						/>
						<div className="divide-y divide-slate-100">
							{profile ? (
								<>
									<ContactEditor
										kind="mobile"
										current={profile.mobile}
										notify={notify}
										refresh={async () => {
											await refetch();
										}}
										editable={editable}
									/>
									<ContactEditor
										kind="email"
										current={profile.email}
										notify={notify}
										refresh={async () => {
											await refetch();
										}}
										editable={editable}
									/>
								</>
							) : (
								<p role="alert" className="text-sm text-rose-700">
									Contact details are temporarily unavailable.
								</p>
							)}
						</div>
					</section>
				</div>
				<div className="grid min-w-0 grid-cols-1 items-start gap-5 lg:grid-cols-2 lg:gap-6">
					{!pending && <div className="grid min-w-0 gap-5 lg:gap-6">
						{services ? (
							<ServiceRequests
								data={services}
								refresh={async () => {
									await refetch();
								}}
								notify={notify}
							/>
						) : (
							<section className={cardClass}>
								<SectionHeading icon={Wrench} title="My Services" />
								<p role="alert" className="text-sm text-rose-700">
									Services are temporarily unavailable.
								</p>
							</section>
						)}
					</div>}
					<div className={pending ? "contents" : "grid min-w-0 gap-5 lg:gap-6"}>
						{bank ? (
							<BankEditor
								bank={bank}
								refresh={async () => {
									await refetch();
								}}
								notify={notify}
								editable={editable}
							/>
						) : (
							<section className={cardClass}>
								<SectionHeading icon={Landmark} title="Bank Details" />
								<p role="alert" className="text-sm text-rose-700">
									Bank details are temporarily unavailable.
								</p>
							</section>
						)}
						{identities ? (
							<IdentityEditor
								changes={identities}
								refresh={async () => {
									await refetch();
								}}
								notify={notify}
								editable={editable}
							/>
						) : (
							<section className={cardClass}>
								<SectionHeading icon={IdCard} title="Identity Proof" />
								<p role="alert" className="text-sm text-rose-700">
									Identity replacement history is temporarily unavailable.
								</p>
							</section>
						)}
					</div>
				</div>
				{logout.error ? (
					<p role="alert" className="text-sm text-rose-700">
						{logout.error}
					</p>
				) : null}
			</div>

			<Modal
				open={editable && detailsOpen}
				onClose={() => {
					if (!detailsBusy) {
						setDetailsOpen(false);
						setDetailsValidation("");
					}
				}}
				title="Edit personal details"
				description="Update your profile and primary address."
				size="lg"
				disableClose={detailsBusy}
			>
				{profile && addressDraft ? (
					<form
						key={detailsKey}
						onSubmit={saveDetails}
						className="grid min-w-0 gap-4 sm:grid-cols-2"
					>
						{(
							[
								["name", "Full name", "text"],
								["dateOfBirth", "Date of birth", "date"],
							] as const
						).map(([key, label, type]) => (
							<label
								key={key}
								className="block min-w-0 text-sm font-medium text-slate-700"
							>
								{label}
								<input
									name={key}
									type={type}
									defaultValue={profile[key]}
									required={key !== "dateOfBirth"}
									maxLength={key === "name" ? 100 : undefined}
									className="mt-1.5 block min-h-11 w-full min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-base text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
								/>
							</label>
						))}
						<label className="block min-w-0 text-sm font-medium text-slate-700">
							Gender
							<select
								name="gender"
								defaultValue={profile.gender}
								className="mt-1.5 block min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
							>
								<option value="">Not specified</option>
								<option value="male">Male</option>
								<option value="female">Female</option>
								<option value="other">Other</option>
							</select>
						</label>
						<div className="flex flex-wrap items-center gap-3 rounded-xl bg-slate-50 p-3 sm:col-span-2">
							<AddressMapPicker
								value={(pin === undefined ? profile.pin : pin) ?? null}
								onChange={selectAddressPin}
								disabled={detailsBusy}
								description="Confirm to fill available address details. For the same pin, your street and area are kept where possible. You can edit all fields afterwards."
							/>
							<output className="text-sm text-slate-600">
								{mapFeedback || "Optional. Pick a location for suggestions, or type your address below."}
							</output>
						</div>
						{addressFields.map(([key, label]) => (
							<label key={key} className="block min-w-0 text-sm font-medium text-slate-700">
								{label}
								<input
									name={key}
									value={addressDraft[key]}
									onChange={(event) => {
										const value = event.currentTarget.value;
										setAddressDraft({ ...addressDraft, [key]: value });
									}}
									required
									inputMode={key === "pincode" ? "numeric" : undefined}
									maxLength={key === "pincode" ? 6 : undefined}
									className="mt-1.5 block min-h-11 w-full min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-base text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
								/>
							</label>
						))}
						{detailsValidation ? (
							<p role="alert" className="text-sm text-rose-700 sm:col-span-2">
								{detailsValidation}
							</p>
						) : null}
						<div className="flex flex-wrap gap-2 pt-1 sm:col-span-2">
							<Button type="submit" isLoading={detailsBusy}>
								Save details
							</Button>
							<Button
								variant="outline"
								disabled={detailsBusy}
								onClick={() => {
									setDetailsOpen(false);
									setDetailsValidation("");
								}}
							>
								Cancel
							</Button>
						</div>
					</form>
				) : null}
			</Modal>

			<Modal
				open={editable && photoOpen}
				onClose={() => {
					if (!photoBusy) {
						setPhotoOpen(false);
						setPhotoValidation("");
						setPhotoFile(null);
					}
				}}
				title="Change profile photo"
				description="Use a clear JPEG or PNG image up to 5 MB."
				size="md"
				disableClose={photoBusy !== null}
			>
				<div className="space-y-5">
					<div className="flex items-center gap-4 rounded-xl bg-slate-50 p-4">
						<UserAvatar
							name={entry.user.name}
							imageUrl={profileImageUrl}
							size="lg"
						/>
						<div className="min-w-0">
							<p className="font-semibold text-slate-900">{entry.user.name}</p>
							<p className="mt-1 text-sm text-slate-600">
								Your photo appears on your technician profile.
							</p>
						</div>
					</div>
					<label className="block text-sm font-medium text-slate-700">
						Choose an image
						<input
							type="file"
							accept="image/jpeg,image/png"
							disabled={photoBusy !== null}
							onChange={(event) => {
								setPhotoFile(event.currentTarget.files?.[0] ?? null);
								setPhotoValidation("");
							}}
							className="mt-1.5 block w-full min-w-0 rounded-lg border border-slate-300 p-2 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:font-semibold"
						/>
					</label>
					{photoValidation ? (
						<p role="alert" className="text-sm text-rose-700">
							{photoValidation}
						</p>
					) : null}
					<div className="flex flex-wrap justify-between gap-2 border-t border-slate-100 pt-4">
						<div>
							{entry.profile?.hasPhoto ? (
								<Button
									variant="outline"
									isLoading={photoBusy === "remove"}
									disabled={photoBusy === "upload"}
									onClick={() => void changePhoto(null)}
								>
									Remove current photo
								</Button>
							) : null}
						</div>
						<div className="flex flex-wrap gap-2">
							<Button
								variant="outline"
								disabled={photoBusy !== null}
								onClick={() => {
									setPhotoOpen(false);
									setPhotoValidation("");
									setPhotoFile(null);
								}}
							>
								Cancel
							</Button>
							<Button
								isLoading={photoBusy === "upload"}
								disabled={!photoFile || photoBusy === "remove"}
								onClick={() => void changePhoto(photoFile)}
							>
								Upload photo
							</Button>
						</div>
					</div>
				</div>
			</Modal>
		</TechnicianLayout>
	);
}
