import { createServerFn } from "@tanstack/react-start";
import { csrfMiddleware } from "../../auth/csrfMiddleware.ts";
import { markBookingChatInput, readBookingChatInput, sendBookingChatInput } from "./booking-chat-model.ts";

async function bookingChatContext() {
	const { setResponseHeader } = await import("@tanstack/react-start/server");
	setResponseHeader("Cache-Control", "private, no-store");
	const { requireAuthenticatedUser, AuthorizationError } = await import("../../auth/session.ts");
	const user = await requireAuthenticatedUser();
	const { db } = await import("../../../db/index.ts");
	if (user.roles.includes("customer") && !user.roles.includes("admin") && !user.roles.includes("technician")) {
		return { db, actor: { role: "customer" as const, id: user.id } };
	}
	if (user.roles.includes("technician") && !user.roles.includes("admin") && !user.roles.includes("customer")) {
		const { requireApprovedActiveTechnician } = await import("../../auth/guards.ts");
		const technician = await requireApprovedActiveTechnician();
		return { db, actor: { role: "technician" as const, id: technician.technicianProfileId } };
	}
	throw new AuthorizationError();
}

export const getBookingChat = createServerFn({ method: "GET" })
	.validator(readBookingChatInput).handler(async ({ data }) => {
		const { db, actor } = await bookingChatContext();
		const { readBookingChat } = await import("./booking-chat.server.ts");
		return readBookingChat(db, actor, data);
	});

export const sendBookingChatMessage = createServerFn({ method: "POST" })
	.middleware([csrfMiddleware]).validator(sendBookingChatInput).handler(async ({ data }) => {
		const { db, actor } = await bookingChatContext();
		const { writeBookingChat } = await import("./booking-chat.server.ts");
		return writeBookingChat(db, actor, data);
	});

export const acknowledgeBookingChat = createServerFn({ method: "POST" })
	.middleware([csrfMiddleware]).validator(markBookingChatInput).handler(async ({ data }) => {
		const { db, actor } = await bookingChatContext();
		const { markBookingChatRead } = await import("./booking-chat.server.ts");
		return markBookingChatRead(db, actor, data);
	});
