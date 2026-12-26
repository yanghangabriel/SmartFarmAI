import { z } from 'zod';

export const GREENHOUSES_PATH = '/api/greenhouses';
export const GREENHOUSE_PATH = `${GREENHOUSES_PATH}/:id`;
export const DASHBOARD_SUFFIX = '/dashboard';

export const greenhouseIdSchema = z.uuid();
export const greenhouseRoleSchema = z.enum(['owner', 'operator', 'viewer']);
export const renameGreenhouseSchema = z
  .object({ name: z.string().trim().min(1).max(100) })
  .strict();

export const greenhouseSchema = z.object({
  id: greenhouseIdSchema,
  name: z.string(),
  timezone: z.string(),
});

export const greenhouseListSchema = z.array(
  greenhouseSchema.extend({ role: greenhouseRoleSchema }),
);
export type GreenhouseMembership = z.infer<typeof greenhouseListSchema>[number];

const latestReadingSchema = z.object({
  observedAt: z.iso.datetime({ offset: true }),
  receivedAt: z.iso.datetime({ offset: true }),
  temperatureC: z.number(),
  humidityPct: z.number(),
  soilMoisturePct: z.number(),
  lightLux: z.number(),
});

export const dashboardSnapshotSchema = z.object({
  greenhouse: greenhouseSchema,
  devices: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      enabled: z.boolean(),
      lastHeartbeatAt: z.iso.datetime({ offset: true }).nullable(),
      latestReading: latestReadingSchema.nullable(),
    }),
  ),
});
export type DashboardSnapshot = z.infer<typeof dashboardSnapshotSchema>;
