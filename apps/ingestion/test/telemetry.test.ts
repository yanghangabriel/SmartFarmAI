import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createConnection, createServer } from 'node:net';
import type { Socket } from 'node:net';
import { parseEnv } from 'node:util';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { connectAsync } from 'mqtt';
import { Client } from 'pg';
import { MQTT_DEVICE_PREFIX } from '@smartfarm/contracts';
import type { Telemetry } from '@smartfarm/contracts';
import { readIngestionConfig } from '../src/config.js';
import { startWorker } from '../src/worker.js';

const deviceId = '30000000-0000-4000-8000-000000000002';
const topic = `${MQTT_DEVICE_PREFIX}/south-01`;

function readLocalEnv(path: string) {
  return parseEnv(readFileSync(new URL(path, import.meta.url), 'utf8'));
}

function assertLoopback(value: string) {
  const url = new URL(value);
  assert.ok(
    ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname),
    'Run this test against the local demo stack.',
  );
  return url;
}

async function until(
  condition: () => boolean | Promise<boolean>,
  label: string,
) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (await condition()) return;
    await wait(100);
  }
  assert.fail(`Timed out waiting for ${label}`);
}

function sample(
  observedAt = new Date().toISOString(),
  temperatureC = 26.3,
): Telemetry {
  return {
    version: 1,
    messageId: randomUUID(),
    observedAt,
    temperatureC,
    humidityPct: 60,
    soilMoisturePct: 39,
    lightLux: 14000,
  };
}

function createDatabaseProxy(target: URL) {
  const sockets = new Set<Socket>();
  let online = true;
  const server = createServer((downstream) => {
    downstream.on('error', () => undefined);
    if (!online) {
      downstream.destroy();
      return;
    }
    const upstream = createConnection({
      host: target.hostname.replace(/^\[|\]$/g, ''),
      port: Number(target.port || 5432),
    });
    sockets.add(downstream);
    sockets.add(upstream);
    upstream.on('error', () => downstream.destroy());
    upstream.on('close', () => {
      sockets.delete(upstream);
      downstream.destroy();
    });
    downstream.on('close', () => {
      sockets.delete(downstream);
      upstream.destroy();
    });
    downstream.pipe(upstream).pipe(downstream);
  });

  return {
    server,
    setOnline(value: boolean) {
      online = value;
      if (!online) for (const socket of sockets) socket.destroy();
    },
  };
}

test(
  'QoS 1 telemetry survives a database outage and preserves the newest reading',
  { timeout: 60_000 },
  async (t) => {
    const config = readIngestionConfig(process.env);
    const db = assertLoopback(config.INGESTION_DATABASE_URL);
    assertLoopback(config.MQTT_URL);
    const apiEnv = readLocalEnv('../../api/.env');
    const brokerEnv = readLocalEnv('../../../infra/mosquitto/.env');
    const { SUPABASE_URL: supabase, SUPABASE_PUBLISHABLE_KEY: apiKey } = apiEnv;
    assert.ok(supabase && apiKey && brokerEnv.MQTT_SOUTH_PASSWORD);
    assertLoopback(supabase);

    const login = await fetch(
      new URL('/auth/v1/token?grant_type=password', supabase),
      {
        method: 'POST',
        headers: { apikey: apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'owner.south@smartfarm.example',
          password: 'SmartFarmDemo!2026',
        }),
      },
    );
    assert.equal(login.status, 200);
    const { access_token: token } = await login.json();
    assert.equal(typeof token, 'string');

    function select<T>(table: string, query: string): Promise<T[]> {
      return fetch(new URL(`/rest/v1/${table}?${query}`, supabase), {
        headers: { apikey: apiKey!, Authorization: `Bearer ${token}` },
      }).then(async (response) => {
        assert.equal(response.status, 200);
        return response.json();
      });
    }

    const readHistory = (messageId: string) =>
      select<{ temperature_c: number }>(
        'sensor_readings',
        `select=temperature_c&message_id=eq.${messageId}`,
      );
    const latest = async () =>
      (
        await select<{ temperature_c: number; observed_at: string }>(
          'device_latest',
          `select=temperature_c,observed_at&device_id=eq.${deviceId}`,
        )
      )[0];
    const heartbeat = async () =>
      (
        await select<{ last_heartbeat_at: string | null }>(
          'devices',
          `select=last_heartbeat_at&id=eq.${deviceId}`,
        )
      )[0]?.last_heartbeat_at;

    const restricted = new Client({
      connectionString: config.INGESTION_DATABASE_URL,
    });
    await restricted.connect();
    try {
      await assert.rejects(restricted.query('select id from public.devices'), {
        code: '42501',
      });
    } finally {
      await restricted.end();
    }

    const proxy = createDatabaseProxy(db);
    proxy.server.listen(0, '127.0.0.1');
    await once(proxy.server, 'listening');
    t.after(async () => {
      proxy.setOnline(false);
      await new Promise<void>((resolve) => proxy.server.close(() => resolve()));
    });
    const address = proxy.server.address();
    assert.ok(address && typeof address === 'object');
    const proxyUrl = new URL(db);
    proxyUrl.hostname = '127.0.0.1';
    proxyUrl.port = String(address.port);

    const outcomes: string[] = [];
    const sessions: boolean[] = [];
    let writeFailures = 0;
    const stop = startWorker(
      { ...config, INGESTION_DATABASE_URL: proxyUrl.toString() },
      {
        info(message, details) {
          if (message === 'Ingestion MQTT subscriptions ready')
            sessions.push(details.resumedSession);
          if (message === 'Ingestion message processed')
            outcomes.push(details.outcome);
        },
        warn(message, details) {
          if (message === 'Ingestion message processed')
            outcomes.push(details.outcome);
        },
        error(message) {
          if (message.startsWith('Ingestion write failed')) writeFailures += 1;
        },
      },
    );
    t.after(stop);
    await until(() => sessions.length > 0, 'worker subscription');

    await assert.rejects(
      connectAsync(config.MQTT_URL, {
        protocolVersion: 5,
        reconnectPeriod: 0,
        connectTimeout: 2000,
      }),
    );
    const publisher = await connectAsync(config.MQTT_URL, {
      username: 'south-01',
      password: brokerEnv.MQTT_SOUTH_PASSWORD,
      protocolVersion: 5,
      reconnectPeriod: 0,
    });
    t.after(() => publisher.endAsync(true));
    const publish = (payload: unknown, kind = 'telemetry') =>
      publisher.publishAsync(
        `${topic}/${kind}`,
        typeof payload === 'string' ? payload : JSON.stringify(payload),
        { qos: 1 },
      );
    await assert.rejects(
      publisher.publishAsync(
        `${MQTT_DEVICE_PREFIX}/north-01/telemetry`,
        JSON.stringify(sample()),
        { qos: 1 },
      ),
    );

    const fresh = sample();
    await publish(fresh);
    await until(async () => {
      const current = await latest();
      return (
        current?.temperature_c === fresh.temperatureC &&
        Date.parse(current.observed_at) === Date.parse(fresh.observedAt)
      );
    }, 'initial snapshot');
    await publish({ ...fresh, temperatureC: 40 });
    await until(() => outcomes.includes('duplicate'), 'duplicate handling');
    assert.deepEqual(await readHistory(fresh.messageId), [
      { temperature_c: fresh.temperatureC },
    ]);
    assert.equal((await latest())?.temperature_c, fresh.temperatureC);

    const invalid = sample();
    await publish('{malformed');
    await publish({ ...invalid, humidityPct: 101 });
    await until(
      () =>
        outcomes.includes('invalid_json') &&
        outcomes.includes('invalid_telemetry'),
      'malformed-message rejection',
    );
    assert.deepEqual(await readHistory(invalid.messageId), []);

    const delayed = sample(new Date(Date.now() - 90_000).toISOString(), 21.5);
    await publish(delayed);
    await until(() => outcomes.includes('historical'), 'delayed reading');
    assert.equal((await latest())?.temperature_c, fresh.temperatureC);
    assert.deepEqual(await readHistory(delayed.messageId), [
      { temperature_c: delayed.temperatureC },
    ]);

    const sentAt = new Date().toISOString();
    await publish({ version: 1, sentAt }, 'status');
    await until(
      async () => Date.parse((await heartbeat()) ?? '') === Date.parse(sentAt),
      'device heartbeat',
    );
    await publish({ version: 1, sentAt: delayed.observedAt }, 'status');
    await until(
      () => outcomes.includes('ignored_heartbeat'),
      'delayed heartbeat',
    );
    assert.equal(Date.parse((await heartbeat()) ?? ''), Date.parse(sentAt));

    proxy.setOnline(false);
    const queued = sample(new Date().toISOString(), 28.6);
    await publish(queued);
    await until(
      () => writeFailures > 0,
      'worker failure before acknowledgement',
    );
    assert.deepEqual(await readHistory(queued.messageId), []);
    proxy.setOnline(true);
    await until(
      async () => (await readHistory(queued.messageId)).length === 1,
      'broker redelivery after database recovery',
    );
    assert.ok(
      sessions.includes(true),
      'Worker should resume its persistent broker session.',
    );
    assert.equal((await latest())?.temperature_c, queued.temperatureC);
  },
);
