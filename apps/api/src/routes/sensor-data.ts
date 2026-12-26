import {
  ANALYTICS_SUFFIX,
  GREENHOUSE_PATH,
  HISTORY_SUFFIX,
  analyticsQuerySchema,
  analyticsSchema,
  sensorHistoryQuerySchema,
  sensorHistorySchema,
} from '@smartfarm/contracts';
import { Router } from 'express';
import type { ZodType } from 'zod';
import type { ApiEnv } from '../config/env.js';
import { createAuth } from '../middleware/auth.js';
import { ApiProblem } from '../middleware/errors.js';
import { loadAnalyticsBuckets } from '../services/analytics.js';
import {
  readGreenhouseId,
  readMembership,
  requireGreenhouseDevice,
} from '../services/greenhouse-access.js';

function readQuery<T>(schema: ZodType<T>, query: unknown) {
  const result = schema.safeParse(query);
  if (!result.success) {
    const message = result.error.issues[0]?.message ?? 'Invalid sensor query.';
    throw new ApiProblem(400, 'BAD_REQUEST', message);
  }
  return result.data;
}

export function createSensorDataRouter(config: ApiEnv) {
  const router = Router();
  const authenticate = createAuth(config);

  router.get(
    `${GREENHOUSE_PATH}${HISTORY_SUFFIX}`,
    async (request, response) => {
      const { supabase, userId } = await authenticate(request, response);
      const greenhouseId = readGreenhouseId(request.params.id);
      await readMembership(supabase, userId, greenhouseId);
      const filters = readQuery(sensorHistoryQuerySchema, request.query);
      if (filters.deviceId)
        await requireGreenhouseDevice(supabase, greenhouseId, filters.deviceId);

      let query = supabase
        .from('sensor_readings')
        .select(
          `
      id, observedAt:observed_at, receivedAt:received_at, temperatureC:temperature_c,
      humidityPct:humidity_pct, soilMoisturePct:soil_moisture_pct, lightLux:light_lux,
      device:devices!inner(id, name)
    `,
        )
        .eq('device.greenhouse_id', greenhouseId)
        .gte('observed_at', filters.from)
        .lt('observed_at', filters.to)
        .order('observed_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(filters.limit + 1);

      if (filters.deviceId) query = query.eq('device_id', filters.deviceId);
      if (filters.beforeObservedAt && filters.beforeId) {
        const time = `"${filters.beforeObservedAt}"`;
        query = query.or(
          `observed_at.lt.${time},and(observed_at.eq.${time},id.lt.${filters.beforeId})`,
        );
      }

      const { data, error } = await query;
      if (error) throw error;
      const readings = data.slice(0, filters.limit);
      const last = data.length > filters.limit ? readings.at(-1) : undefined;
      response.json(
        sensorHistorySchema.parse({
          readings,
          nextCursor: last
            ? { id: last.id, observedAt: last.observedAt }
            : null,
        }),
      );
    },
  );

  router.get(
    `${GREENHOUSE_PATH}${ANALYTICS_SUFFIX}`,
    async (request, response) => {
      const { supabase, userId } = await authenticate(request, response);
      const greenhouseId = readGreenhouseId(request.params.id);
      await readMembership(supabase, userId, greenhouseId);
      const filters = readQuery(analyticsQuerySchema, request.query);
      if (filters.deviceId)
        await requireGreenhouseDevice(supabase, greenhouseId, filters.deviceId);

      const buckets = await loadAnalyticsBuckets(
        supabase,
        greenhouseId,
        filters,
      );
      response.json(
        analyticsSchema.parse({
          buckets,
          totalReadings: buckets.reduce(
            (total, bucket) => total + bucket.readingCount,
            0,
          ),
        }),
      );
    },
  );

  return router;
}
