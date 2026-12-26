import {
  supabasePublishableKeySchema,
  supabaseUrlSchema,
} from '@smartfarm/contracts';
import { z } from 'zod';

const envSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    HOST: z.string().trim().min(1).default('127.0.0.1'),
    PORT: z
      .string()
      .regex(/^\d+$/, 'Expected a numeric port')
      .transform(Number)
      .pipe(z.number().int().min(1).max(65535))
      .default(3000),
    CORS_ORIGIN: z
      .url({ protocol: /^https?$/ })
      .refine(
        (value) => URL.canParse(value) && new URL(value).origin === value,
        'Expected a single HTTP(S) origin without a trailing slash or path',
      )
      .default('http://localhost:5173'),
    SUPABASE_URL: supabaseUrlSchema
      .or(z.literal('http://host.docker.internal:54321'))
      .optional(),
    SUPABASE_PUBLISHABLE_KEY: supabasePublishableKeySchema.optional(),
    SUPABASE_SECRET_KEY: z
      .string()
      .regex(/^sb_secret_[A-Za-z0-9_-]+$/, 'Expected a Supabase secret key')
      .optional(),
    OPENAI_API_KEY: z.string().trim().min(1).optional(),
    OPENAI_MODEL: z
      .string()
      .regex(/^[A-Za-z0-9_.:-]{1,120}$/)
      .optional(),
    OPENAI_TIMEOUT_MS: z
      .string()
      .regex(/^\d+$/)
      .transform(Number)
      .pipe(z.number().int().min(1000).max(25000))
      .default(20000),
  })
  .refine(
    (env) =>
      env.NODE_ENV !== 'production' ||
      env.SUPABASE_URL !== 'http://host.docker.internal:54321',
    {
      path: ['SUPABASE_URL'],
      message: 'Use a hosted HTTPS Supabase URL for production',
    },
  )
  .refine(
    (env) =>
      Boolean(env.SUPABASE_URL) === Boolean(env.SUPABASE_PUBLISHABLE_KEY),
    {
      path: ['SUPABASE_PUBLISHABLE_KEY'],
      message: 'Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY together',
    },
  )
  .refine(
    (env) =>
      !env.OPENAI_API_KEY ||
      Boolean(env.OPENAI_MODEL && env.SUPABASE_URL && env.SUPABASE_SECRET_KEY),
    {
      path: ['OPENAI_MODEL'],
      message:
        'Set OPENAI_MODEL and Supabase server configuration when enabling OpenAI',
    },
  );

export type ApiEnv = z.infer<typeof envSchema>;

export function readEnv(source: NodeJS.ProcessEnv): ApiEnv {
  const result = envSchema.safeParse(source);

  if (!result.success) {
    const details = result.error.issues.map(
      ({ path, message }) => `${path.join('.')}: ${message}`,
    );
    throw new Error(`Invalid API environment. ${details.join('. ')}`);
  }

  return result.data;
}
