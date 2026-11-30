import { z } from "zod";

import { USER_ROLES } from "@/contracts/team";

export const userIdSchema = z.string().trim().min(1, "Invalid user id.").max(128);

export const invitationIdSchema = z.string().uuid("Invalid invitation id.");

export const inviteUserSchema = z.object({
  email: z.string().trim().email("Enter a valid email address.").max(254),
  role: z.enum(USER_ROLES),
});

export const updateUserRoleSchema = z.object({
  role: z.enum(USER_ROLES),
});

export const resetUserPasswordSchema = z.object({
  newPassword: z
    .string()
    .min(12, "Use at least 12 characters.")
    .max(128, "Keep the password under 128 characters."),
});

export const disableUserBodySchema = z.object({
  status: z.literal("disabled"),
});

export const inviteTokenSchema = z
  .string()
  .trim()
  .min(16, "Invalid invitation token.")
  .max(256, "Invalid invitation token.");

export const acceptInvitationSchema = z.object({
  token: inviteTokenSchema,
  name: z
    .string()
    .trim()
    .min(2, "Enter your name.")
    .max(80, "Keep the name under 80 characters."),
  password: z
    .string()
    .min(12, "Use at least 12 characters.")
    .max(128, "Keep the password under 128 characters."),
});
