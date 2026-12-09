export function formatBookingAddress(address: {
	addressLine: string | null; houseNumber: string | null; street: string | null;
	area: string | null; city: string | null; state: string | null; pincode: string | null;
}) {
	const street = [address.houseNumber?.trim(), address.street?.trim()].filter(Boolean).join(" ");
	const line = address.addressLine?.trim() || street;
	return [line, address.area, address.city, address.state, address.pincode]
		.map((part) => part?.trim()).filter(Boolean).join(", ");
}
