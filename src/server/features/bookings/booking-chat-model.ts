import { z } from "zod";

export const bookingChatMaxLength = 2000;
export type ChatRole = "customer" | "technician";
const id = z.guid().toLowerCase();
const messageId = z.number().int().min(1).max(2_147_483_647);
const chatLocation = { requestId: id };
const threadLocation = { ...chatLocation, threadId: id };

export const readBookingChatInput = z.strictObject({ ...chatLocation, before: messageId.optional() });
export const sendBookingChatInput = z.strictObject({
	...threadLocation,
	clientMessageId: id,
	body: z.string().trim().min(1).max(bookingChatMaxLength).refine((text) => !text.includes("\0"), "Message contains an invalid character."),
});
export const markBookingChatInput = z.strictObject({ ...threadLocation, through: messageId });
