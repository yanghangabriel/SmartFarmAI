import { mqttConnectionSchema } from '@smartfarm/contracts';
import { z } from 'zod';

const envSchema = mqttConnectionSchema.extend({
  MQTT_CLIENT_ID: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  INGESTION_DATABASE_URL: z.url({ protocol: /^postgres(?:ql)?$/ }),
});

export type IngestionConfig = z.infer<typeof envSchema>;

export function readIngestionConfig(env: NodeJS.ProcessEnv): IngestionConfig {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const fields = result.error.issues.map(
      ({ path, message }) => `${path.join('.')}: ${message}`,
    );
    throw new Error(`Invalid ingestion environment. ${fields.join('. ')}`);
  }
  return result.data;
}
