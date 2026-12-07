import { z } from 'zod';
import { FILE_LIMITS, PROJECT_NAME_RE, TEMPLATES } from './limits.ts';

export const emailSchema = z.string().trim().toLowerCase().email().max(254);

export const loginStartBody = z.object({ email: emailSchema });
export const loginVerifyBody = z.object({ email: emailSchema, code: z.string().regex(/^\d{6}$/) });

export const createProjectBody = z.object({
  name: z.string().regex(PROJECT_NAME_RE, 'Use 2–39 lowercase letters, digits or dashes, starting with a letter or digit'),
  template: z.enum(TEMPLATES).default('blank'),
});

export const putFileBody = z.object({
  content: z.string().max(FILE_LIMITS.maxFileBytes),
});

export const renameFileBody = z.object({ to: z.string() });

export const createShareBody = z.object({
  /** null/omitted = never expires. Max 90 days. */
  expiresInSeconds: z.number().int().min(60).max(90 * 24 * 3600).nullish(),
  password: z.string().min(4).max(128).nullish(),
});

export const sharePasswordBody = z.object({ password: z.string().max(128) });

export type CreateProjectBody = z.infer<typeof createProjectBody>;
