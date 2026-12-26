import { z } from 'zod';

export const HISTORY_SUFFIX = '/readings';
export const ANALYTICS_SUFFIX = '/analytics';
export const UTC_DAY_MS = 86_400_000;

const timestamp = z.iso.datetime({ offset: true }).refine((value) => {
  const year = new Date(value).getUTCFullYear();
  return year >= 1 && year <= 9999;
}, 'Expected an ISO timestamp between years 1 and 9999');

const queryFields = {
  from: timestamp,
  to: timestamp,
  deviceId: z.uuid().optional(),
};
const rangeDuration = ({ from, to }: { from: string; to: string }) =>
  Date.parse(to) - Date.parse(from);

const historyCursorSchema = z.object({ observedAt: timestamp, id: z.uuid() });

export const sensorHistoryQuerySchema = z
  .object({
    ...queryFields,
    limit: z
      .string()
      .regex(/^\d+$/)
      .transform(Number)
      .pipe(z.number().int().min(1).max(100))
      .default(25),
    beforeObservedAt: timestamp.optional(),
    beforeId: z.uuid().optional(),
  })
  .strict()
  .refine(
    (value) =>
      rangeDuration(value) > 0 && rangeDuration(value) <= 90 * UTC_DAY_MS,
    {
      path: ['to'],
      message: 'Use a date range longer than zero and no longer than 90 days',
    },
  )
  .refine(
    (value) => Boolean(value.beforeObservedAt) === Boolean(value.beforeId),
    {
      path: ['beforeId'],
      message: 'Both cursor fields are required',
    },
  );

export type HistoryCursor = z.infer<typeof historyCursorSchema>;

export const sensorHistorySchema = z.object({
  readings: z.array(
    z.object({
      id: z.uuid(),
      device: z.object({ id: z.uuid(), name: z.string() }),
      observedAt: timestamp,
      receivedAt: timestamp,
      temperatureC: z.number(),
      humidityPct: z.number(),
      soilMoisturePct: z.number(),
      lightLux: z.number(),
    }),
  ),
  nextCursor: historyCursorSchema.nullable(),
});

export const analyticsBucketUnit = z.enum(['hour', 'day']);
export type AnalyticsBucketUnit = z.infer<typeof analyticsBucketUnit>;

export const analyticsQuerySchema = z
  .object({
    ...queryFields,
    bucket: analyticsBucketUnit.default('day'),
  })
  .strict()
  .refine(
    (value) =>
      rangeDuration(value) > 0 &&
      rangeDuration(value) <= (value.bucket === 'hour' ? 31 : 90) * UTC_DAY_MS,
    {
      path: ['to'],
      message:
        'Use a date range of at most 31 days for hourly or 90 days for daily analytics',
    },
  );

export const analyticsBucketsSchema = z.array(
  z.object({
    bucketStart: timestamp,
    readingCount: z.number().int().nonnegative(),
    avgTemperatureC: z.number().nullable(),
    avgHumidityPct: z.number().nullable(),
    avgSoilMoisturePct: z.number().nullable(),
    avgLightLux: z.number().nullable(),
  }),
);

export const analyticsSchema = z.object({
  totalReadings: z.number().int().nonnegative(),
  buckets: analyticsBucketsSchema,
});
export type AnalyticsBucket = z.infer<typeof analyticsBucketsSchema>[number];
