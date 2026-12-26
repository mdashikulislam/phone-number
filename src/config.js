import { z } from 'zod';

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().min(1).default('0.0.0.0'),
  // Number of reverse proxies in front of the app (0 when it is reached directly).
  TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),
  DB_HOST: z.string().min(1).default('127.0.0.1'),
  DB_PORT: z.coerce.number().int().min(1).max(65535).default(3306),
  DB_USER: z.string().min(1).default('root'),
  DB_PASSWORD: z.string().default(''),
  DB_NAME: z.string().min(1).default('phone_number'),
});

/**
 * Reads and validates configuration from environment variables.
 * @param {Record<string, string | undefined>} env
 * @returns {{ port: number, host: string, trustProxy: number, db: { host: string, port: number, user: string, password: string, database: string } }}
 */
export function loadConfig(env = process.env) {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
    throw new Error(`Invalid configuration: ${details}`);
  }
  const { PORT, HOST, TRUST_PROXY, DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME } = parsed.data;
  return {
    port: PORT,
    host: HOST,
    trustProxy: TRUST_PROXY,
    db: { host: DB_HOST, port: DB_PORT, user: DB_USER, password: DB_PASSWORD, database: DB_NAME },
  };
}
