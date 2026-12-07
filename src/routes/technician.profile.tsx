import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { PublicLayout } from "#/components/layout/PublicLayout";
import { TechnicianLayout } from "#/components/layout/TechnicianLayout";
import { Button } from "#/components/ui/Button";
import { UserAvatar } from "#/components/ui/UserAvatar";
import { Toast } from "#/components/ui/Toast";
import { useToast } from "#/components/ui/useToast";
import { useLogout } from "#/features/auth/useLogout";
import { ContactEditor } from "#/features/technician/ContactEditor";
import { BankEditor } from "#/features/technician/BankEditor";
import { IdentityEditor } from "#/features/technician/IdentityEditor";
import { ServiceRequests } from "#/features/technician/ServiceRequests";
import { getOwnServiceRequests } from "#/server/features/technician/service-requests";
import { getOwnBankChanges, getOwnIdentityChanges } from "#/server/features/technician/replacement-functions";
import { getRouteEntry } from "#/server/auth/state";
import { getOwnTechnicianCategories, getOwnTechnicianProfile, saveOwnTechnicianProfile } from "#/server/features/technician/profile";
import { technicianBasicDetailsSchema } from "#/server/features/technician/profileModel";

export const Route = createFileRoute("/technician/profile")({
	beforeLoad: ({ context }) => {
		const entry = getRouteEntry(context.auth);
		if (entry.status === "guest") throw redirect({ to: "/technician/login" });
		return { entry };
	},
	loader: ({ context: { entry } }) =>
		entry.status === "authenticated" &&
		entry.user.roles.includes("technician") &&
			entry.profile
			? Promise.all([
				getOwnTechnicianProfile().catch(() => null),
				entry.eligible ? getOwnTechnicianCategories().catch(() => null) : null,
				getOwnBankChanges().catch(() => null),
				getOwnIdentityChanges().catch(() => null),
				getOwnServiceRequests().catch(() => null),
			])
			: null,
	component: TechnicianProfile,
});

function TechnicianProfile() {
	const { entry } = Route.useRouteContext();
	const data = Route.useLoaderData();
	const [profile, categories, bank, identities, services] = data ?? [null, null, null, null, null];
	const logout = useLogout();
	const router = useRouter();
	const [editing, setEditing] = useState(false);
	const [busy, setBusy] = useState(false);
	const [photoBusy, setPhotoBusy] = useState<"upload" | "remove" | null>(null);
	const [photoValidation, setPhotoValidation] = useState("");
	const [photoVersion, setPhotoVersion] = useState(0);
	const [validation, setValidation] = useState("");
	const { toast, notify, dismissToast } = useToast();
	async function changePhoto(file: File | null) {
		if (!entry || entry.status !== "authenticated" || !entry.profile) return;
		if (file && (!["image/jpeg", "image/png"].includes(file.type) || file.size > 5 * 1024 * 1024 || !file.size)) {
			setPhotoValidation("Choose a JPEG or PNG image of at most 5 MB.");
			return;
		}
		setPhotoValidation("");
		setPhotoBusy(file ? "upload" : "remove");
		try {
			const body = file ? new FormData() : undefined;
			if (file && body) body.set("photo", file);
			const response = await fetch(`/api/technician/profile-photo/${entry.profile.id}`, {
				method: file ? "POST" : "DELETE", body,
			});
			if (!response.ok) throw new Error("Photo request failed");
			setPhotoVersion(Date.now());
			notify("success", file ? "Photo updated." : "Photo removed.");
			await router.invalidate().catch(() => notify("error", "Photo changed, but the profile could not be refreshed. Reload the page."));
		} catch {
			notify("error", "Unable to change the photo.");
		} finally {
			setPhotoBusy(null);
		}
	}
	async function save(event: React.FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const values = Object.fromEntries(new FormData(event.currentTarget));
		const parsed = technicianBasicDetailsSchema.safeParse(values);
		if (!parsed.success) {
			setValidation(parsed.error.issues[0]?.message ?? "Check the details and try again.");
			return;
		}
		setValidation("");
		setBusy(true);
		try {
			await saveOwnTechnicianProfile({ data: parsed.data });
			setEditing(false);
			notify("success", "Profile details saved.");
			await router.invalidate().catch(() => notify("error", "Profile saved, but the page could not be refreshed. Reload the page."));
		} catch {
			notify("error", "Unable to save profile details.");
		} finally {
			setBusy(false);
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
	return (
		<TechnicianLayout
			user={{ ...entry.user, technicianStatus: entry.profile, profileImageUrl }}
			pageTitle="Profile"
		>
			<Toast message={toast} onDismiss={dismissToast} />
			<section className="max-w-xl space-y-5 rounded-2xl border border-slate-200 bg-white p-6">
				<div className="flex items-center gap-4">
					<UserAvatar
						name={entry.user.name}
						imageUrl={profileImageUrl}
						size="lg"
					/>
					<h2 className="text-xl font-semibold">{entry.user.name}</h2>
				</div>
				{suspended && <p role="status">Account suspended. {entry.profile?.suspensionReason ? `Reason: ${entry.profile.suspensionReason}` : "Please contact support."} Profile is read-only.</p>}
				{!suspended && <div className="flex flex-wrap items-center gap-2">
					<label className="text-sm font-medium">Change photo
						<input type="file" accept="image/jpeg,image/png" disabled={photoBusy !== null} className="mt-1 block max-w-full text-sm" onChange={(event) => {
							const file = event.currentTarget.files?.[0];
							event.currentTarget.value = "";
							if (file) void changePhoto(file);
						}} />
					</label>
					{entry.profile?.hasPhoto && <Button variant="outline" size="sm" isLoading={photoBusy === "remove"} disabled={photoBusy === "upload"} onClick={() => void changePhoto(null)}>Remove photo</Button>}
					{photoBusy === "upload" && <span className="text-sm" role="status">Uploading photo…</span>}
					{photoValidation && <p role="alert" className="text-sm text-rose-700">{photoValidation}</p>}
				</div>}
				<dl className="space-y-4 border-t border-slate-200 pt-5">
					{entry.eligible ? (
						<div>
							<dt className="text-sm text-slate-600">Service category</dt>
							<dd className="font-medium">
								{categories?.join(", ") || "Not available"}
							</dd>
						</div>
					) : null}
					<div>
						<dt className="text-sm text-slate-600">Approval status</dt>
						<dd className="font-medium capitalize">
							{entry.profile?.verificationStatus ?? "Not available"}
						</dd>
					</div>
				</dl>
				{services ? <ServiceRequests data={services} refresh={async () => { await router.invalidate(); }} notify={notify} /> : <p role="alert">Services are unavailable.</p>}
				{profile ? (
					<section className="space-y-3 border-t border-slate-200 pt-4">
						<div className="flex items-center justify-between gap-3">
							<h3 className="font-semibold">Personal details and address</h3>
							{!suspended && !editing && <Button variant="outline" size="sm" onClick={() => setEditing(true)}>Edit</Button>}
						</div>
						{editing && !suspended ? (
							<form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
								{([
									["name", "Name", "text"], ["dateOfBirth", "Date of birth", "date"],
									["addressLine", "Address", "text"], ["area", "Area", "text"],
									["city", "City", "text"], ["state", "State", "text"], ["pincode", "PIN code", "text"],
								] as const).map(([key, label, type]) => (
									<label key={key} className="block text-sm font-medium">
										{label}
										<input name={key} type={type} defaultValue={profile[key]} required={key !== "dateOfBirth"} className="mt-1 block w-full rounded-lg border border-slate-300 p-2" />
									</label>
								))}
								<label className="block text-sm font-medium">Gender
									<select name="gender" defaultValue={profile.gender} className="mt-1 block w-full rounded-lg border border-slate-300 p-2">
										<option value="">Not specified</option><option value="male">Male</option><option value="female">Female</option><option value="other">Other</option>
									</select>
								</label>
								{validation && <p role="alert" className="text-sm text-red-700 sm:col-span-2">{validation}</p>}
								<div className="flex gap-2 sm:col-span-2">
									<Button type="submit" isLoading={busy}>Save details</Button>
									<Button variant="outline" disabled={busy} onClick={() => { setEditing(false); setValidation(""); }}>Cancel</Button>
								</div>
							</form>
						) : (
							<dl className="grid gap-3 text-sm sm:grid-cols-2">
								{[["Gender", profile.gender], ["Date of birth", profile.dateOfBirth], ["Address", [profile.addressLine, profile.area, profile.city, profile.state, profile.pincode].filter(Boolean).join(", ")]].map(([label, value]) => (
									<div key={label}><dt className="text-slate-600">{label}</dt><dd>{value || "Not provided"}</dd></div>
								))}
							</dl>
						)}
					</section>
				) : <p role="alert">Profile details are unavailable.</p>}
				{!suspended && profile && (["mobile", "email"] as const).map((kind) => <ContactEditor
					key={kind} kind={kind} current={profile[kind]}
					notify={notify}
					refresh={async () => { await router.invalidate(); }}
				/>)}
				{!suspended && bank && <BankEditor bank={bank} refresh={async () => { await router.invalidate(); }}
					notify={notify} />}
				{!bank && profile && <p role="alert">Bank details are temporarily unavailable.</p>}
				{!suspended && identities && <IdentityEditor changes={identities} refresh={async () => { await router.invalidate(); }}
					notify={notify} />}
				{!identities && profile && <p role="alert">Identity replacement history is temporarily unavailable.</p>}
				<div className="border-t border-slate-200 pt-4">
					<Button
						variant="outline"
						onClick={logout.run}
						isLoading={logout.busy}
					>
						Logout
					</Button>
					{logout.error ? (
						<p role="alert" className="mt-2 text-sm">
							{logout.error}
						</p>
					) : null}
				</div>
			</section>
		</TechnicianLayout>
	);
}
