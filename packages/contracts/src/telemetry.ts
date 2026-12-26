import { z } from 'zod';

export const MQTT_DEVICE_PREFIX = 'smartfarm/v1/devices';
export const MQTT_MAX_PAYLOAD_BYTES = 4096;
export const HEARTBEAT_TIMEOUT_MS = 30_000;
export const READING_STALE_MS = 60_000;

export const mqttIdentitySchema = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);

const wireTimestamp = z.iso
  .datetime({ offset: true })
  .transform((input, context) => {
    const date = new Date(input);
    if (!(date.getUTCFullYear() >= 1 && date.getUTCFullYear() <= 9999)) {
      context.addIssue({
        code: 'custom',
        message: 'Timestamp is out of range',
      });
      return z.NEVER;
    }
    return date.toISOString();
  });

export const telemetrySchema = z
  .object({
    version: z.literal(1),
    messageId: z.uuid(),
    observedAt: wireTimestamp,
    temperatureC: z.number().min(-100).max(100),
    humidityPct: z.number().min(0).max(100),
    soilMoisturePct: z.number().min(0).max(100),
    lightLux: z.number().min(0).max(1_000_000),
  })
  .strict();

export const heartbeatSchema = z
  .object({
    version: z.literal(1),
    sentAt: wireTimestamp,
  })
  .strict();

export type Telemetry = z.infer<typeof telemetrySchema>;
export type Heartbeat = z.infer<typeof heartbeatSchema>;

export const mqttConnectionSchema = z.object({
  MQTT_URL: z.url({ protocol: /^mqtts?$/ }).refine((value) => {
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    return (
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      ['', '/'].includes(url.pathname) &&
      (url.protocol === 'mqtts:' ||
        ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
    );
  }, 'Expected a credential-free MQTT over TLS URL or a loopback MQTT URL'),
  MQTT_USERNAME: mqttIdentitySchema,
  MQTT_PASSWORD: z.string().min(1),
  MQTT_CA_FILE: z.string().min(1).optional(),
});
