import { z } from 'zod';
import { mqttIdentitySchema } from './telemetry.js';

export const DEVICES_SUFFIX = '/devices';
const deviceNameSchema = z.string().trim().min(1).max(100);

export const registerDeviceSchema = z
  .object({
    name: deviceNameSchema,
    mqttIdentity: mqttIdentitySchema,
    enabled: z.boolean().default(true),
  })
  .strict();

export const editDeviceSchema = z
  .object({
    name: deviceNameSchema.optional(),
    enabled: z.boolean().optional(),
  })
  .strict()
  .refine(({ name, enabled }) => name !== undefined || enabled !== undefined, {
    message: 'Provide a device name or enabled status',
  });

export const managedDeviceSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  mqttIdentity: mqttIdentitySchema,
  enabled: z.boolean(),
  firmwareVersion: z.string().nullable(),
  lastHeartbeatAt: z.iso.datetime({ offset: true }).nullable(),
});

export const managedDevicesSchema = z.array(managedDeviceSchema);
export type ManagedDevice = z.infer<typeof managedDeviceSchema>;
