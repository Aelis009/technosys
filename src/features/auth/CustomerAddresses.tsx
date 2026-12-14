import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  Camera,
  Check,
  CheckCircle2,
  Circle,
  Home,
  Mail,
  MapPin,
  Pencil,
  Plus,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserRound,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Button, FormField, Modal, TextInput } from "#/components/ui";
import { OtpInput } from "#/components/ui/OtpInput";
import { Toast } from "#/components/ui/Toast";
import { useToast } from "#/components/ui/useToast";
import { useLiveUpdates } from "#/features/live/LiveUpdates";
import {
  defaultCustomerAddress,
  deleteCustomerAddress,
  getCustomerProfile,
  saveCustomerAddress,
} from "#/server/features/customer/address-functions";
import {
  requestInvoiceEmail,
  verifyInvoiceEmail,
} from "#/server/features/customer/email-functions";
import {
  removeCustomerPhoto,
  uploadCustomerPhoto,
} from "#/server/features/customer/photo-functions";
import { saveCustomerName } from "#/server/features/customer/profile";
import { reverseGeocodeCustomerPin } from "#/server/features/customer/address-lookup";
import { customerAddressSchema } from "#/server/features/customer/address-model";
import type { AddressLookup } from "#/server/features/technician/addressLookup";
import { AddressMapPicker, type AddressPin } from "./AddressMapPicker";
import { mergeCustomerPin } from "./customer-map";
import { useLogout } from "./useLogout";

type Profile = Awaited<ReturnType<typeof getCustomerProfile>>;
type Address = Profile["addresses"][number];
const empty = {
  label: "",
  addressLine: "",
  area: "",
  city: "",
  state: "",
  pincode: "",
  latitude: "",
  longitude: "",
  isDefault: false,
};
const panel = "min-w-0 rounded-2xl border border-slate-200 bg-white shadow-sm";
const profileTopics = ["profile"] as const;

export function CustomerAddresses({ initialName }: { initialName: string }) {
  const get = useServerFn(getCustomerProfile);
  const save = useServerFn(saveCustomerAddress);
  const saveName = useServerFn(saveCustomerName);
  const remove = useServerFn(deleteCustomerAddress);
  const makeDefault = useServerFn(defaultCustomerAddress);
  const requestEmail = useServerFn(requestInvoiceEmail);
  const verifyEmail = useServerFn(verifyInvoiceEmail);
  const uploadPhoto = useServerFn(uploadCustomerPhoto);
  const removePhoto = useServerFn(removeCustomerPhoto);
  const reverseGeocode = useServerFn(reverseGeocodeCustomerPin);
  const lookupPin = useCallback(
    (pin: AddressPin) => reverseGeocode({ data: pin }),
    [reverseGeocode],
  );
  const router = useRouter();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [nameDraft, setNameDraft] = useState<string>();
  const name = nameDraft ?? initialName;
  const [form, setForm] = useState<typeof empty & { id?: string }>(empty);
  const [addressOpen, setAddressOpen] = useState(false);
  const [feedback, setFeedback] = useState<
    Record<string, { error?: string; notice?: string }>
  >({});
  const { toast, notify, dismissToast } = useToast();
  const logout = useLogout();
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const held = useRef(new Set<string>());
  const refreshQueue = useRef<Promise<void>>(Promise.resolve());
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sentEmail, setSentEmail] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoVersion, setPhotoVersion] = useState(0);
  const [mapFeedback, setMapFeedback] = useState("");
  const pin = useMemo(
    () =>
      form.latitude && form.longitude
        ? { lat: Number(form.latitude), lon: Number(form.longitude) }
        : null,
    [form.latitude, form.longitude],
  );
  const refresh = useCallback(() => {
    const next = refreshQueue.current
      .catch(() => {})
      .then(async () => {
        setProfile(await get());
      });
    refreshQueue.current = next;
    return next;
  }, [get]);
  useLiveUpdates(profileTopics, refresh);
  useEffect(() => {
    refresh().catch(() =>
      setFeedback((current) => ({
        ...current,
        load: { error: "Unable to load your profile." },
      })),
    );
  }, [refresh]);
  async function run(
    key: string,
    locks: string[],
    action: () => Promise<unknown>,
    success?: string,
    refreshProfile = true,
  ) {
    if (locks.some((lock) => held.current.has(lock))) return;
    for (const lock of locks) held.current.add(lock);
    setPending((current) => ({ ...current, [key]: true }));
    setFeedback((current) => ({ ...current, [key]: {} }));
    try {
      await action();
      if (success) {
        if (key === "email-send")
          setFeedback((current) => ({
            ...current,
            [key]: { notice: success },
          }));
        else notify("success", success);
      }
      if (refreshProfile) {
        try {
          await refresh();
        } catch {
          setFeedback((current) => ({
            ...current,
            load: {
              error:
                "Changes saved, but your profile could not be refreshed. Reload the page.",
            },
          }));
        }
      }
    } catch (e) {
      if (
        key === "email-verify" ||
        (key === "email-send" &&
          e instanceof Error &&
          e.message === "Please wait before requesting another code.")
      ) {
        setFeedback((current) => ({
          ...current,
          [key]: {
            error:
              e instanceof Error ? e.message : "Unable to verify your email.",
          },
        }));
      } else if (key === "email-send") {
        notify(
          "error",
          "Could not send the verification email. Try again later.",
        );
      } else {
        notify(
          "error",
          key.startsWith("photo")
            ? "Unable to change your photo. Try again."
            : key === "name"
              ? "Unable to save your name. Try again."
              : "Unable to update your address. Try again.",
        );
      }
    } finally {
      for (const lock of locks) held.current.delete(lock);
      setPending((current) => ({ ...current, [key]: false }));
    }
  }
  const message = (key: string) => {
    const item = feedback[key];
    if (!item?.error && !item?.notice) return null;
    return (
      <p
        role={item.error ? "alert" : "status"}
        className={`rounded-xl border px-4 py-3 text-sm ${item.error ? "border-rose-200 bg-rose-50 text-rose-700" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}
      >
        {item.error ?? item.notice}
      </p>
    );
  };
  const emailBusy = !!pending["email-send"] || !!pending["email-verify"];
  const photoBusy = !!pending["photo-upload"] || !!pending["photo-remove"];
  const addressSaving = !!pending["address-save"];
  const defaultBusy =
    Object.keys(pending).some(
      (key) =>
        pending[key] &&
        (key.startsWith("address-default:") ||
          key.startsWith("address-default-remove:")),
    ) ||
    (addressSaving && form.isDefault);
  function edit(a: Address) {
    setForm({
      id: a.id,
      label: a.label,
      addressLine: a.addressLine,
      area: a.area ?? "",
      city: a.city,
      state: a.state,
      pincode: a.pincode,
      latitude: a.latitude ?? "",
      longitude: a.longitude ?? "",
      isDefault: a.isDefault,
    });
    setMapFeedback("");
    setAddressOpen(true);
  }
  function selectPin(next: AddressPin | null, result?: AddressLookup) {
    setForm((current) => mergeCustomerPin(current, next, result));
    setMapFeedback(
      !next
        ? ""
        : result?.status === "found"
          ? "Check the suggested address and fill in any missing details."
          : "No address suggestions were available. Enter the address manually.",
    );
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    const parsed = customerAddressSchema.safeParse(form);
    if (!parsed.success) {
      setFeedback((current) => ({
        ...current,
        "address-save": {
          error:
            parsed.error.issues[0]?.message || "Check the address details.",
        },
      }));
      return;
    }
    const locks = [
      "address-save",
      ...(form.id ? [`address:${form.id}`] : []),
      ...(form.isDefault ? ["address-default"] : []),
    ];
    void run(
      "address-save",
      locks,
      async () => {
        await save({ data: parsed.data });
        setAddressOpen(false);
        setForm(empty);
      },
      "Address saved.",
    );
  }
  const requirements = profile
    ? [
        {
          label: "Your name",
          done: !!profile.name?.trim(),
          href: "#account-details",
          action: "Add your name",
        },
        {
          label: "Verified mobile",
          done: !!profile.mobile?.trim() && profile.isMobileVerified,
          href: "#account-details",
          action: "Check mobile",
        },
        {
          label: "Verified invoice email",
          done: !!profile.email?.trim() && profile.isEmailVerified,
          href: "#invoice-email",
          action: "Verify email",
        },
        {
          label: "A usable address",
          done: profile.addresses.some((address) => address.isUsable),
          href: "#saved-addresses",
          action: "Add an address",
        },
      ]
    : [];
  const completed = requirements.filter((item) => item.done).length;
  return (
    <div className="space-y-7">
      <Toast message={toast} onDismiss={dismissToast} />
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-brand-700">
            Your account
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            Customer profile
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600 sm:text-base">
            Manage your details and get ready for your next service.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="hidden items-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 sm:flex">
            <ShieldCheck
              className="h-4 w-4 text-brand-600"
              aria-hidden="true"
            />{" "}
            Your details stay private
          </div>
          <Button variant="danger" onClick={() => setLogoutOpen(true)}>
            Log out
          </Button>
        </div>
      </header>
      <Modal
        open={logoutOpen}
        onClose={() => setLogoutOpen(false)}
        title="Log out?"
        description="You’ll need to sign in again to access your profile and bookings."
        size="sm"
        disableClose={logout.busy}
      >
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            variant="outline"
            disabled={logout.busy}
            onClick={() => setLogoutOpen(false)}
          >
            Cancel
          </Button>
          <Button
            variant="danger"
            isLoading={logout.busy}
            onClick={async () => {
              if (!(await logout.run()))
                notify("error", "Unable to log out. Please try again.");
            }}
          >
            Log out
          </Button>
        </div>
      </Modal>
      {message("load")}
      {profile ? (
        <>
          <div className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
            <section
              id="account-details"
              className={`${panel} scroll-mt-24 p-5 sm:p-7`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-brand-700">
                    Personal details
                  </p>
                  <h2 className="mt-1 text-xl font-bold">Your account</h2>
                </div>
                <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-600">
                  Customer
                </span>
              </div>
              <div className="mt-6 flex flex-wrap items-center gap-4 border-b border-slate-100 pb-6">
                <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-brand-50 text-brand-700">
                  {profile.hasPhoto ? (
                    <img
                      className="h-full w-full object-cover"
                      src={`/api/customer/profile-photo?v=${photoVersion}`}
                      alt="Your profile"
                    />
                  ) : (
                    <UserRound className="h-9 w-9" aria-hidden="true" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="break-words font-semibold">
                    {profile.name?.trim() || "Your profile"}
                  </p>
                  <p className="mt-1 text-sm text-slate-500">
                    Profile photo is optional and private.
                  </p>
                  <form
                    className="mt-3 flex flex-wrap items-center gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!photo) return;
                      if (
                        !["image/jpeg", "image/png"].includes(photo.type) ||
                        photo.size > 5 * 1024 * 1024
                      ) {
                        setFeedback((current) => ({
                          ...current,
                          "photo-upload": {
                            error: "Choose a JPG or PNG photo up to 5 MB.",
                          },
                        }));
                        return;
                      }
                      void run(
                        "photo-upload",
                        ["photo"],
                        async () => {
                          const data = new FormData();
                          data.set("photo", photo);
                          await uploadPhoto({ data });
                          setPhoto(null);
                          setPhotoVersion((v) => v + 1);
                        },
                        "Photo updated.",
                      );
                    }}
                  >
                    <label className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand-600">
                      <Camera className="h-4 w-4" aria-hidden="true" /> Choose
                      photo
                      <input
                        className="sr-only"
                        type="file"
                        disabled={photoBusy}
                        accept="image/jpeg,image/png"
                        onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
                      />
                    </label>
                    {photo && (
                      <>
                        <span className="max-w-40 truncate text-xs text-slate-500">
                          {photo.name}
                        </span>
                        <Button
                          type="submit"
                          size="sm"
                          isLoading={pending["photo-upload"]}
                          disabled={!!pending["photo-remove"]}
                        >
                          Upload
                        </Button>
                      </>
                    )}
                    {profile.hasPhoto && (
                      <Button
                        variant="ghost"
                        size="sm"
                        isLoading={pending["photo-remove"]}
                        disabled={!!pending["photo-upload"]}
                        onClick={() =>
                          void run(
                            "photo-remove",
                            ["photo"],
                            async () => {
                              await removePhoto();
                              setPhotoVersion((v) => v + 1);
                            },
                            "Photo removed.",
                          )
                        }
                      >
                        Remove
                      </Button>
                    )}
                  </form>
                  <p className="mt-2 text-xs text-slate-500">
                    JPG or PNG, up to 5 MB
                  </p>
                  <div className="mt-2 space-y-2">
                    {message("photo-upload")}
                    {message("photo-remove")}
                  </div>
                </div>
              </div>
              <form
                className="mt-6 space-y-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!name.trim()) {
                    setFeedback((current) => ({
                      ...current,
                      name: { error: "Enter your name." },
                    }));
                    return;
                  }
                  void run(
                    "name",
                    ["name"],
                    async () => {
                      await saveName({ data: { name } });
                      await router
                        .invalidate()
                        .then(() =>
                          setNameDraft((draft) =>
                            draft === name ? undefined : draft,
                          ),
                        )
                        .catch(() =>
                          setFeedback((current) => ({
                            ...current,
                            load: {
                              error:
                                "Name saved, but account details could not be refreshed. Reload the page.",
                            },
                          })),
                        );
                    },
                    "Name saved.",
                  );
                }}
              >
                <FormField id="customer-name" label="Full name" required>
                  <TextInput
                    id="customer-name"
                    autoComplete="name"
                    maxLength={100}
                    required
                    value={name}
                    onChange={(e) => setNameDraft(e.target.value)}
                    placeholder="Enter your name"
                  />
                </FormField>
                <FormField id="customer-mobile" label="Mobile number">
                  <div className="relative">
                    <TextInput
                      id="customer-mobile"
                      value={profile.mobile ?? "Not provided"}
                      readOnly
                      className="pr-24"
                    />
                    <span
                      className={`absolute inset-y-0 right-3 flex items-center gap-1 text-xs font-semibold ${profile.isMobileVerified && profile.mobile?.trim() ? "text-emerald-700" : "text-amber-700"}`}
                    >
                      <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
                      {profile.isMobileVerified && profile.mobile?.trim()
                        ? "Verified"
                        : "Unverified"}
                    </span>
                  </div>
                </FormField>
                <Button type="submit" isLoading={pending.name}>
                  Save name
                </Button>
                {message("name")}
              </form>
            </section>
            <section
              aria-labelledby="readiness-title"
              className={`${panel} p-5 sm:p-6`}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-brand-700">
                    Profile checklist
                  </p>
                  <h2 id="readiness-title" className="mt-1 text-lg font-bold">
                    Ready for a booking?
                  </h2>
                </div>
                <div className="rounded-xl bg-brand-50 p-2 text-brand-700">
                  <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between gap-3 text-sm">
                <span className="font-semibold text-slate-800">
                  Profile progress
                </span>
                <span className="text-slate-600">
                  {completed} of {requirements.length} complete
                </span>
              </div>
              <div
                className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100"
                role="progressbar"
                aria-label="Booking readiness"
                aria-valuemin={0}
                aria-valuemax={requirements.length}
                aria-valuenow={completed}
              >
                <div
                  className="h-full rounded-full bg-brand-600"
                  style={{
                    width: `${(completed / requirements.length) * 100}%`,
                  }}
                />
              </div>
              <ul className="mt-3 divide-y divide-slate-100">
                {requirements.map((item) => (
                  <li key={item.label} className="flex items-center gap-3 py-2">
                    {item.done ? (
                      <CheckCircle2
                        className="h-5 w-5 shrink-0 text-emerald-600"
                        aria-hidden="true"
                      />
                    ) : (
                      <Circle
                        className="h-5 w-5 shrink-0 text-slate-300"
                        aria-hidden="true"
                      />
                    )}
                    <span className="min-w-0 flex-1 text-sm font-medium text-slate-700">
                      {item.label}
                      <span className="sr-only">
                        {item.done ? " complete" : " incomplete"}
                      </span>
                    </span>
                    {item.done ? (
                      <span className="text-xs font-medium text-emerald-700">
                        Complete
                      </span>
                    ) : (
                      <a
                        className="text-right text-xs font-semibold text-brand-700 underline-offset-2 hover:underline"
                        href={item.href}
                      >
                        {item.action}
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          </div>
          <div className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
            <section
              id="invoice-email"
              className={`${panel} scroll-mt-24 p-5 sm:p-7`}
            >
              <div className="flex items-start gap-3">
                <div className="rounded-xl bg-blue-50 p-2.5 text-blue-700">
                  <Mail className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-lg font-bold">Invoice email</h2>
                  <p className="mt-1 text-sm leading-5 text-slate-500">
                    Where we'll send your invoices.
                  </p>
                </div>
              </div>
              <div className="mt-5 rounded-xl bg-slate-50 p-4">
                <p className="text-xs font-medium text-slate-500">
                  Current email
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <p className="min-w-0 break-all text-sm font-semibold text-slate-800">
                    {profile.email || "No email added"}
                  </p>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-semibold ${profile.email && profile.isEmailVerified ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-800"}`}
                  >
                    {profile.email && profile.isEmailVerified
                      ? "Verified"
                      : "Not verified"}
                  </span>
                </div>
              </div>
              <p className="mt-4 text-xs leading-5 text-slate-500">
                Your existing verified email stays unchanged until you verify a
                new one.
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void run(
                    "email-send",
                    ["email"],
                    async () => {
                      await requestEmail({ data: { email } });
                      setSentEmail(email.trim().toLowerCase());
                      setCode("");
                    },
                    "Verification code sent.",
                    false,
                  );
                }}
                className="mt-4 space-y-3"
              >
                <FormField
                  id="invoice-email-input"
                  label={profile.email ? "New email address" : "Email address"}
                >
                  <TextInput
                    id="invoice-email-input"
                    type="email"
                    autoComplete="email"
                    maxLength={255}
                    required
                    disabled={emailBusy}
                    value={email}
                    placeholder="you@example.com"
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setSentEmail("");
                    }}
                  />
                </FormField>
                <Button
                  type="submit"
                  isLoading={pending["email-send"]}
                  disabled={!!pending["email-verify"]}
                >
                  {sentEmail ? "Resend code" : "Send verification code"}
                </Button>
                {message("email-send")}
              </form>
              {sentEmail && (
                <form
                  className="mt-4 space-y-3 border-t border-slate-100 pt-4"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void run(
                      "email-verify",
                      ["email"],
                      async () => {
                        await verifyEmail({ data: { email: sentEmail, code } });
                        setSentEmail("");
                        setEmail("");
                        setCode("");
                      },
                      "Invoice email verified.",
                    );
                  }}
                >
                  <FormField
                    id="invoice-code"
                    label="Verification code"
                    hint={`Sent to ${sentEmail}`}
                  >
                    <OtpInput
                      id="invoice-code"
                      required
                      disabled={emailBusy}
                      value={code}
                      onChange={setCode}
                    />
                  </FormField>
                  <Button
                    type="submit"
                    isLoading={pending["email-verify"]}
                    disabled={!!pending["email-send"]}
                  >
                    Verify email
                  </Button>
                </form>
              )}
              <div className="mt-3">{message("email-verify")}</div>
            </section>
            <section
              id="saved-addresses"
              className={`${panel} scroll-mt-24 p-5 sm:p-7`}
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="rounded-xl bg-violet-50 p-2.5 text-violet-700">
                    <MapPin className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold">Saved addresses</h2>
                    <p className="mt-1 text-sm text-slate-500">
                      Keep service locations handy.
                    </p>
                  </div>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<Plus className="h-4 w-4" />}
                  disabled={addressSaving}
                  onClick={() => {
                    setForm(empty);
                    setMapFeedback("");
                    setAddressOpen(true);
                  }}
                >
                  Add address
                </Button>
              </div>
              {!addressOpen && (
                <div className="mt-3 space-y-2">
                  {Object.keys(feedback)
                    .filter((key) => key.startsWith("address-"))
                    .map((key) => (
                      <div key={key}>{message(key)}</div>
                    ))}
                </div>
              )}
              {profile.addresses.length === 0 ? (
                <div className="mt-5 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-5 py-8 text-center">
                  <Home
                    className="mx-auto h-7 w-7 text-slate-400"
                    aria-hidden="true"
                  />
                  <p className="mt-3 text-sm font-semibold">
                    No addresses saved yet
                  </p>
                  <p className="mx-auto mt-1 max-w-sm text-sm leading-5 text-slate-500">
                    Add a service address to complete your booking profile.
                  </p>
                  <Button
                    className="mt-4"
                    size="sm"
                    variant="outline"
                    disabled={addressSaving}
                    onClick={() => {
                      setForm(empty);
                      setMapFeedback("");
                      setAddressOpen(true);
                    }}
                  >
                    Add your first address
                  </Button>
                </div>
              ) : (
                <div className="mt-5 grid gap-3 sm:grid-cols-2">
                  {profile.addresses.map((a) => {
                    const defaultKey = `address-default:${a.id}`;
                    const removeKey = `${a.isDefault ? "address-default-remove" : "address-remove"}:${a.id}`;
                    const rowBusy =
                      !!pending[defaultKey] ||
                      !!pending[`address-remove:${a.id}`] ||
                      !!pending[`address-default-remove:${a.id}`] ||
                      (addressSaving && form.id === a.id);
                    return (
                      <article
                        key={a.id}
                        className="min-w-0 rounded-xl border border-slate-200 p-4"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="break-words text-sm font-bold">
                            {a.label}
                          </h3>
                          {a.isDefault && (
                            <span className="rounded-full bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700">
                              Default
                            </span>
                          )}
                        </div>
                        <p className="mt-2 break-words text-sm leading-6 text-slate-600">
                          {[
                            a.addressLine?.trim() || a.street,
                            a.area,
                            a.city,
                            a.state,
                            a.pincode,
                          ]
                            .filter(Boolean)
                            .join(", ")}
                        </p>
                        {!a.isUsable && (
                          <p className="mt-2 text-xs text-amber-700">
                            Update this address to use it for bookings.
                          </p>
                        )}
                        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 border-t border-slate-100 pt-3">
                          <button
                            type="button"
                            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 hover:text-brand-700 disabled:opacity-50"
                            disabled={rowBusy}
                            onClick={() => edit(a)}
                          >
                            <Pencil
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />{" "}
                            Edit
                          </button>
                          {!a.isDefault && (
                            <button
                              type="button"
                              aria-busy={pending[defaultKey] || undefined}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 hover:text-brand-700 disabled:opacity-50"
                              disabled={rowBusy || defaultBusy}
                              onClick={() =>
                                void run(
                                  defaultKey,
                                  [`address:${a.id}`, "address-default"],
                                  () => makeDefault({ data: { id: a.id } }),
                                  "Default address updated.",
                                )
                              }
                            >
                              {pending[defaultKey] && (
                                <span
                                  aria-hidden="true"
                                  className="h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent"
                                />
                              )}
                              Make default
                            </button>
                          )}
                          <button
                            type="button"
                            aria-busy={pending[removeKey] || undefined}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 hover:text-rose-900 disabled:opacity-50"
                            disabled={rowBusy || (a.isDefault && defaultBusy)}
                            onClick={() =>
                              void run(
                                removeKey,
                                [
                                  `address:${a.id}`,
                                  ...(a.isDefault ? ["address-default"] : []),
                                ],
                                () => remove({ data: { id: a.id } }),
                                "Address removed.",
                              )
                            }
                          >
                            {pending[removeKey] ? (
                              <span
                                aria-hidden="true"
                                className="h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent"
                              />
                            ) : (
                              <Trash2
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                            )}{" "}
                            Remove
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
          <Modal
            open={addressOpen}
            onClose={() => {
              if (!addressSaving) setAddressOpen(false);
            }}
            title={form.id ? "Edit address" : "Add an address"}
            description="Save a service location for a future booking."
            size="lg"
            closeOnBackdrop={!addressSaving}
            disableClose={addressSaving}
          >
            <form onSubmit={submit} className="space-y-4">
              {message("address-save")}
              <fieldset disabled={addressSaving} className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  {(
                    [
                      ["label", "Label", 50],
                      ["addressLine", "Address line", 550],
                      ["area", "Area (optional)", 150],
                      ["city", "City", 100],
                      ["state", "State", 100],
                      ["pincode", "PIN", 6],
                    ] as const
                  ).map(([key, label, maxLength]) => (
                    <FormField
                      key={key}
                      id={`address-${key}`}
                      label={label}
                      required={key !== "area"}
                      className={key === "addressLine" ? "sm:col-span-2" : ""}
                    >
                      <TextInput
                        id={`address-${key}`}
                        value={form[key]}
                        maxLength={maxLength}
                        required={key !== "area"}
                        inputMode={key === "pincode" ? "numeric" : undefined}
                        pattern={
                          key === "pincode" ? "[1-9][0-9]{5}" : undefined
                        }
                        onChange={(e) =>
                          setForm({ ...form, [key]: e.target.value })
                        }
                      />
                    </FormField>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-3 rounded-xl bg-slate-50 p-4">
                  <AddressMapPicker
                    value={pin}
                    onChange={selectPin}
                    lookupPin={lookupPin}
                    disabled={addressSaving}
                  />
                  <output className="text-sm text-slate-600">
                    {pin
                      ? `Map pin selected. ${mapFeedback}`
                      : "Map pin optional. You can enter the address manually."}
                  </output>
                </div>
                <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={form.isDefault}
                    onChange={(e) =>
                      setForm({ ...form, isDefault: e.target.checked })
                    }
                  />{" "}
                  Set as default address
                </label>
              </fieldset>
              <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
                <Button
                  variant="outline"
                  disabled={addressSaving}
                  onClick={() => setAddressOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={form.isDefault && defaultBusy && !addressSaving}
                  isLoading={addressSaving}
                  leftIcon={<Check className="h-4 w-4" />}
                >
                  Save address
                </Button>
              </div>
            </form>
          </Modal>
        </>
      ) : (
        !feedback.load?.error && (
          <p
            role="status"
            className="rounded-2xl bg-white p-6 text-sm text-slate-600"
          >
            Loading your profile…
          </p>
        )
      )}
    </div>
  );
}
