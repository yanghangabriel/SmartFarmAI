import { z } from 'zod';

export * from './greenhouses.js';
export * from './supabase-config.js';
export * from './telemetry.js';
export * from './device-management.js';
export * from './sensor-data.js';
export * from './alerts.js';
export * from './farming-assistant.js';

export const HEALTH_PATH = '/api/health';

export const healthResponseSchema = z.object({
  status: z.literal('ok'),
  service: z.literal('smartfarm-api'),
  timestamp: z.iso.datetime(),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.enum([
      'BAD_REQUEST',
      'UNAUTHORIZED',
      'FORBIDDEN',
      'NOT_FOUND',
      'CONFLICT',
      'RATE_LIMITED',
      'PAYLOAD_TOO_LARGE',
      'UNSUPPORTED_MEDIA_TYPE',
      'SERVICE_UNAVAILABLE',
      'PROVIDER_ERROR',
      'PROVIDER_TIMEOUT',
      'INTERNAL_ERROR',
    ]),
    message: z.string(),
  }),
});

export type ApiError = z.infer<typeof apiErrorSchema>;
