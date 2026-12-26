import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { connect } from 'mqtt';
import { z } from 'zod';
import { MQTT_DEVICE_PREFIX, mqttConnectionSchema } from '@smartfarm/contracts';
import type { Heartbeat, Telemetry } from '@smartfarm/contracts';

const simulatorConfig = mqttConnectionSchema.extend({
  SIMULATOR_TEMPERATURE_C: z
    .string()
    .regex(/^-?\d+(?:\.\d+)?$/)
    .transform(Number)
    .pipe(z.number().min(-100).max(100))
    .optional(),
  SIMULATOR_OBSERVED_AT: z.iso.datetime({ offset: true }).optional(),
  SIMULATOR_INTERVAL_MS: z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(1000).max(20_000))
    .default(5000),
});

async function run(): Promise<void> {
  const result = simulatorConfig.safeParse(process.env);
  if (!result.success) {
    throw new Error(
      `Invalid simulator environment. ${result.error.issues.map(({ path, message }) => `${path.join('.')}: ${message}`).join('. ')}`,
    );
  }

  const config = result.data;
  const once = process.argv.slice(2).includes('--once');
  if (config.SIMULATOR_OBSERVED_AT && !once) {
    throw new Error('SIMULATOR_OBSERVED_AT is supported only with --once.');
  }
  const client = connect(config.MQTT_URL, {
    ca: config.MQTT_CA_FILE ? readFileSync(config.MQTT_CA_FILE) : undefined,
    username: config.MQTT_USERNAME,
    password: config.MQTT_PASSWORD,
    protocolVersion: 5,
    reconnectPeriod: once ? 0 : 1500,
    connectTimeout: 5000,
  });

  const topic = `${MQTT_DEVICE_PREFIX}/${config.MQTT_USERNAME}`;
  let running = true;
  let samples = 0;
  function stop() {
    running = false;
    client.end(true);
  }

  client.on('error', (error) => {
    console.error('Simulator MQTT error', error.message);
    if (once) {
      process.exitCode = 1;
      stop();
    }
  });
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);

  try {
    const deadline = Date.now() + 10_000;
    while (running) {
      if (!client.connected) {
        if (once && Date.now() >= deadline)
          throw new Error('Simulator connection timed out.');
        await sleep(250);
        continue;
      }

      const timestamp = new Date().toISOString();
      const variation = Math.sin(samples / 8);
      const heartbeat: Heartbeat = { version: 1, sentAt: timestamp };
      const sample: Telemetry = {
        version: 1,
        messageId: randomUUID(),
        observedAt: config.SIMULATOR_OBSERVED_AT ?? timestamp,
        temperatureC:
          config.SIMULATOR_TEMPERATURE_C ??
          Number((24.5 + variation * 2).toFixed(1)),
        humidityPct: Math.round(62 - variation * 4),
        soilMoisturePct: Math.round(38 + variation * 3),
        lightLux: Math.round(14000 + variation * 2000),
      };

      try {
        await client.publishAsync(
          `${topic}/status`,
          JSON.stringify(heartbeat),
          { qos: 1 },
        );
        if (!running) break;
        await client.publishAsync(
          `${topic}/telemetry`,
          JSON.stringify(sample),
          { qos: 1 },
        );
        samples += 1;
        console.info('Simulator published heartbeat and sample', {
          topic,
          messageId: sample.messageId,
        });
      } catch (error) {
        if (running)
          console.error(
            'Simulator publish failed',
            error instanceof Error ? error.message : 'Unknown error',
          );
        if (once && running) throw error;
      }

      if (once || !running) break;
      await sleep(config.SIMULATOR_INTERVAL_MS);
    }
  } finally {
    await client.endAsync(true);
  }
}

void run().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Simulator failed.');
  process.exitCode = 1;
});
