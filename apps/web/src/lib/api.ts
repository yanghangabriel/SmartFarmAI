import { apiErrorSchema } from '@smartfarm/contracts';
import type { ZodType } from 'zod';

export async function requestApi<T>(
  path: string,
  token: string,
  schema: ZodType<T>,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (options.body) headers.set('Content-Type', 'application/json');

  let response: Response;
  try {
    response = await fetch(new URL(path, import.meta.env.VITE_API_BASE_URL), {
      ...options,
      headers,
      signal: options.signal ?? AbortSignal.timeout(10_000),
    });
  } catch {
    throw new Error('Could not reach the SmartFarm API. Try again.');
  }

  const payload: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const error = apiErrorSchema.safeParse(payload);
    throw new Error(
      error.success
        ? error.data.error.message
        : 'The API could not complete your request.',
    );
  }

  const result = schema.safeParse(payload);
  if (!result.success)
    throw new Error('The API returned an unexpected response.');
  return result.data;
}
