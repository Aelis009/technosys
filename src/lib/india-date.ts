const date = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });
const dateTime = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

export function formatIndiaDate(value: string | Date) {
	return date.format(new Date(value));
}

export function formatIndiaDateTime(value: string | Date) {
	return `${dateTime.format(new Date(value))} IST`;
}
