import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { Client } from 'pg';

export const rangeStart = '2025-01-15T00:00:00Z';
export const rangeEnd = '2025-01-16T01:00:00Z';

export function provisionStage4Fixture() {
  const greenhouse = randomUUID();
  const other = randomUUID();
  const sensor = randomUUID();
  const spare = randomUUID();
  const outsider = randomUUID();
  const identity = randomUUID();
  const readings = [
    {
      id: randomUUID(),
      device: sensor,
      at: '2025-01-14T23:59:59.999Z',
      values: [99, 90, 90, 9000],
    },
    {
      id: randomUUID(),
      device: sensor,
      at: rangeStart,
      values: [20, 40, 30, 1000],
    },
    {
      id: randomUUID(),
      device: spare,
      at: '2025-01-15T00:30:00Z',
      values: [24, 60, 50, 3000],
    },
    {
      id: randomUUID(),
      device: sensor,
      at: '2025-01-15T00:30:00Z',
      values: [28, 80, 60, 5000],
    },
    {
      id: randomUUID(),
      device: sensor,
      at: '2025-01-15T03:15:00Z',
      values: [30, 70, 40, 7000],
    },
    {
      id: randomUUID(),
      device: spare,
      at: '2025-01-16T00:20:00Z',
      values: [18, 30, 20, 900],
    },
    {
      id: randomUUID(),
      device: sensor,
      at: rangeEnd,
      values: [99, 90, 90, 9000],
    },
    {
      id: randomUUID(),
      device: outsider,
      at: rangeStart,
      values: [70, 50, 50, 10000],
    },
  ];

  function sql(text: string) {
    return execFileSync(
      'docker',
      [
        'exec',
        '-i',
        'supabase_db_smartfarm-ai',
        'psql',
        '-U',
        'postgres',
        '-d',
        'postgres',
        '-v',
        'ON_ERROR_STOP=1',
      ],
      {
        input: text,
        encoding: 'utf8',
        windowsHide: true,
      },
    );
  }

  sql(`
    begin;
    insert into public.greenhouses (id, name) values
      ('${greenhouse}', 'Stage 4 Analytics Fixture'),
      ('${other}', 'Stage 4 Isolated Fixture');
    insert into public.greenhouse_members (greenhouse_id, user_id, role) values
      ('${greenhouse}', '10000000-0000-4000-8000-000000000001', 'owner'),
      ('${greenhouse}', '10000000-0000-4000-8000-000000000002', 'viewer'),
      ('${greenhouse}', '10000000-0000-4000-8000-000000000003', 'operator'),
      ('${other}', '10000000-0000-4000-8000-000000000004', 'owner');
    insert into public.devices (id, greenhouse_id, mqtt_identity, name) values
      ('${sensor}', '${greenhouse}', 'sensor-${identity}', 'Fixture primary probe'),
      ('${spare}', '${greenhouse}', 'spare-${identity}', 'Fixture spare probe'),
      ('${outsider}', '${other}', 'outside-${identity}', 'Fixture outside probe');
    insert into public.sensor_readings (
      id, device_id, message_id, observed_at, temperature_c, humidity_pct, soil_moisture_pct, light_lux
    ) values ${readings
      .map(
        ({ id, device, at, values }) =>
          `('${id}', '${device}', '${id}', '${at}', ${values.join(', ')})`,
      )
      .join(',')};
    commit;
  `);

  return {
    greenhouse,
    other,
    sensor,
    spare,
    outsider,
    readings,
    async recordTemperature(
      observedAt: string,
      temperature: number,
      messageId: string = randomUUID(),
    ) {
      if (
        !/^[0-9a-f-]{36}$/i.test(messageId) ||
        !Number.isFinite(temperature)
      ) {
        throw new Error('Invalid test reading.');
      }
      const env = parseEnv(
        readFileSync(
          new URL('../../../ingestion/.env', import.meta.url),
          'utf8',
        ),
      );
      const connectionString = env.INGESTION_DATABASE_URL;
      if (!connectionString)
        throw new Error('Configure the local ingestion database login.');
      const database = new URL(connectionString);
      if (
        !['127.0.0.1', 'localhost', '[::1]'].includes(database.hostname) ||
        database.username !== 'smartfarm_ingestion'
      ) {
        throw new Error(
          'The fixture requires the restricted local ingestion login.',
        );
      }
      const client = new Client({ connectionString });
      await client.connect();
      try {
        const result = await client.query<{ outcome: string }>(
          'select ingestion.record_reading($1, $2, $3, $4, 60, 40, 12000) as outcome',
          [
            `sensor-${identity}`,
            messageId,
            new Date(observedAt).toISOString(),
            temperature,
          ],
        );
        return result.rows[0]?.outcome;
      } finally {
        await client.end();
      }
    },
    cleanup: () =>
      sql(
        `delete from public.greenhouses where id in ('${greenhouse}', '${other}');`,
      ),
  };
}
