import { z } from 'zod';

const PHONE_MODEL_MAX_LENGTH = 100;
const PHONE_NUMBER_LIST_MAX_LENGTH = 1000;
// Stored form: Bangladeshi mobile in local format, 11 digits starting with 01 (e.g. 01700000001).
const PHONE_NUMBER_PATTERN = /^01[0-9]{9}$/;
const PHONE_NUMBER_SEPARATORS = /[\s\-().]/g;
const COUNTRY_CODE_PREFIX = /^(\+|00)?880/;
const NUMBER_WITHOUT_LEADING_ZERO = /^1[0-9]{9}$/;

/**
 * Converts any accepted spelling (+8801…, 8801…, 008801…, 1…, with separators) to 01XXXXXXXXX.
 * @param {string} rawNumber
 * @returns {string}
 */
export function normalizePhoneNumber(rawNumber) {
  const compact = rawNumber.replace(PHONE_NUMBER_SEPARATORS, '');
  if (COUNTRY_CODE_PREFIX.test(compact)) {
    return compact.replace(COUNTRY_CODE_PREFIX, '0');
  }
  return NUMBER_WITHOUT_LEADING_ZERO.test(compact) ? `0${compact}` : compact;
}

const phoneNumberSchema = z
  .string({ error: 'phone_number is required and must be a string' })
  .transform(normalizePhoneNumber)
  .refine((value) => PHONE_NUMBER_PATTERN.test(value), {
    error: 'phone_number must be a mobile number like 01700000001 (a +880 prefix is also accepted)',
  });

const phonePayloadSchema = z.object({
  phone_number: phoneNumberSchema,
  phone_model: z
    .string({ error: 'phone_model is required and must be a string' })
    .trim()
    .min(1, { error: 'phone_model must not be empty' })
    .max(PHONE_MODEL_MAX_LENGTH, { error: `phone_model must be at most ${PHONE_MODEL_MAX_LENGTH} characters` }),
});

/**
 * Validates a single phone number (e.g. from a URL) and returns its stored form.
 * @param {unknown} rawNumber
 * @returns {{ ok: true, value: string } | { ok: false, error: string }}
 */
export function validatePhoneNumber(rawNumber) {
  const parsed = phoneNumberSchema.safeParse(rawNumber);
  return parsed.success
    ? { ok: true, value: parsed.data }
    : { ok: false, error: parsed.error.issues.map((issue) => issue.message).join('; ') };
}

const phoneNumberListSchema = z.object({
  phone_numbers: z
    .array(phoneNumberSchema, { error: 'phone_numbers is required and must be a list of phone numbers' })
    .min(1, { error: 'phone_numbers must contain at least one phone number' })
    .max(PHONE_NUMBER_LIST_MAX_LENGTH, {
      error: `phone_numbers must contain at most ${PHONE_NUMBER_LIST_MAX_LENGTH} phone numbers`,
    }),
});

/**
 * Validates the body of the bulk delete endpoint and returns the distinct stored-form numbers.
 * @param {unknown} body
 * @returns {{ ok: true, value: string[] } | { ok: false, error: string }}
 */
export function validatePhoneNumberList(body) {
  const parsed = phoneNumberListSchema.safeParse(body ?? {});
  if (!parsed.success) {
    const messages = [...new Set(parsed.error.issues.map((issue) => issue.message))];
    return { ok: false, error: messages.join('; ') };
  }
  return { ok: true, value: [...new Set(parsed.data.phone_numbers)] };
}

/**
 * Validates and normalizes the request body of the phone endpoint.
 * @param {unknown} body
 * @returns {{ ok: true, value: { phoneNumber: string, phoneModel: string } } | { ok: false, error: string }}
 */
export function validatePhonePayload(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Request body must be a JSON object with phone_number and phone_model' };
  }
  const parsed = phonePayloadSchema.safeParse(body);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues.map((issue) => issue.message).join('; ') };
  }
  return {
    ok: true,
    value: { phoneNumber: parsed.data.phone_number, phoneModel: parsed.data.phone_model },
  };
}
