import { z } from "zod";

export const technicianBookingView = z.enum(["active", "completed", "cancelled"]);
