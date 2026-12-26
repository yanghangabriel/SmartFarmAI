import { createClient } from '@supabase/supabase-js';
import type { Request, Response } from 'express';
import type { ApiEnv } from '../config/env.js';
import { ApiProblem } from './errors.js';

type AuthConfig = Pick<ApiEnv, 'SUPABASE_URL' | 'SUPABASE_PUBLISHABLE_KEY'>;

export function createAuth(config: AuthConfig) {
  const { SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: key } = config;
  const verifier =
    url && key
      ? createClient(url, key, {
          auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false,
          },
        })
      : undefined;

  return async (request: Request, response: Response) => {
    response.set('Cache-Control', 'no-store');
    response.vary('Authorization');

    const token = request
      .get('Authorization')
      ?.match(/^Bearer ([^\s,]+)$/i)?.[1];
    if (!token) {
      throw new ApiProblem(401, 'UNAUTHORIZED', 'Sign in to continue.');
    }

    if (!verifier || !url || !key) {
      throw new ApiProblem(
        503,
        'SERVICE_UNAVAILABLE',
        'Supabase is not configured.',
      );
    }

    const { data, error } = await verifier.auth.getUser(token);

    if (error && ![400, 401, 403, 422].includes(error.status ?? 0)) {
      throw new ApiProblem(
        503,
        'SERVICE_UNAVAILABLE',
        'Authentication is temporarily unavailable.',
      );
    }

    if (!data.user || data.user.is_anonymous) {
      throw new ApiProblem(
        401,
        'UNAUTHORIZED',
        'Your session is invalid or has expired.',
      );
    }

    return {
      userId: data.user.id,
      supabase: createClient(url, key, { accessToken: async () => token }),
    };
  };
}
