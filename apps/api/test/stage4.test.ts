import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import { createClient } from '@supabase/supabase-js';
import {
  apiErrorSchema,
  analyticsSchema,
  managedDeviceSchema,
  managedDevicesSchema,
  sensorHistorySchema,
} from '@smartfarm/contracts';
import { createApp } from '../src/app.js';
import { readEnv } from '../src/config/env.js';
import {
  provisionStage4Fixture,
  rangeEnd,
  rangeStart,
} from './fixtures/stage4.js';

const config = readEnv(process.env);
const url = config.SUPABASE_URL;
const key = config.SUPABASE_PUBLISHABLE_KEY;
assert.ok(url && key, 'Configure local Supabase before testing.');
assert.ok(
  ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname),
  'Run against the local demo stack.',
);
const auth = { url, key };

async function signIn(account: string) {
  const client = createClient(auth.url, auth.key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.auth.signInWithPassword({
    email: `${account}@smartfarm.example`,
    password: 'SmartFarmDemo!2026',
  });
  assert.ifError(error);
  assert.ok(data.session);
  return { client, token: data.session.access_token };
}

let api: string;
let fixture: ReturnType<typeof provisionStage4Fixture>;
const server = createApp(config).listen(0, '127.0.0.1');
before(async () => {
  if (!server.listening) await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  api = `http://127.0.0.1:${address.port}`;
  fixture = provisionStage4Fixture();
});
after(async () => {
  try {
    fixture?.cleanup();
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

function request(
  greenhouse: string,
  route: string,
  token: string,
  options?: { method: string; payload: unknown },
) {
  return fetch(`${api}/api/greenhouses/${greenhouse}/${route}`, {
    method: options?.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options && { 'Content-Type': 'application/json' }),
    },
    body: options && JSON.stringify(options.payload),
  });
}

function query(route: string, filters: Record<string, string> = {}) {
  return `${route}?${new URLSearchParams({ from: rangeStart, to: rangeEnd, ...filters })}`;
}

async function checkStatus(response: Response, status: number, code?: string) {
  const payload: unknown = await response.json();
  assert.equal(response.status, status, JSON.stringify(payload));
  if (code) assert.equal(apiErrorSchema.parse(payload).error.code, code);
  return payload;
}

test('history uses exact boundaries, rejects invalid dates, and paginates equal timestamps', async () => {
  const { token } = await signIn('viewer.north');
  const greenhouse = fixture.greenhouse;

  const expected = fixture.readings
    .filter(
      ({ at, device }) =>
        at >= rangeStart && at < rangeEnd && device !== fixture.outsider,
    )
    .sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id));
  const actual: string[] = [];
  let cursor: { id: string; observedAt: string } | null = null;

  for (let page = 0; page < expected.length; page += 1) {
    const filters: Record<string, string> = {
      limit: '1',
      from: '2025-01-15T05:30:00+05:30',
    };
    if (cursor) {
      filters.beforeId = cursor.id;
      filters.beforeObservedAt = cursor.observedAt;
    }
    const data = sensorHistorySchema.parse(
      await checkStatus(
        await request(greenhouse, query('readings', filters), token),
        200,
      ),
    );
    assert.equal(data.readings.length, 1);
    const [reading] = data.readings;
    assert.ok(reading);
    actual.push(reading.id);
    cursor = data.nextCursor;
  }

  assert.deepEqual(
    actual,
    expected.map(({ id }) => id),
  );
  assert.equal(cursor, null);
  const oneDevice = sensorHistorySchema.parse(
    await checkStatus(
      await request(
        greenhouse,
        query('readings', { deviceId: fixture.sensor }),
        token,
      ),
      200,
    ),
  );
  assert.deepEqual(
    oneDevice.readings.map(({ temperatureC }) => temperatureC),
    [30, 28, 20],
  );

  const empty = sensorHistorySchema.parse(
    await checkStatus(
      await request(
        greenhouse,
        query('readings', {
          from: '2025-01-15T05:00:00Z',
          to: '2025-01-15T06:00:00Z',
        }),
        token,
      ),
      200,
    ),
  );
  assert.deepEqual(empty, { readings: [], nextCursor: null });
  const invalidFilters: Record<string, string>[] = [
    { to: rangeStart },
    { from: '2025-02-30T00:00:00Z' },
    { to: '2026-01-01T00:00:00Z' },
    { beforeId: fixture.sensor },
    { limit: '101' },
  ];
  for (const filters of invalidFilters) {
    await checkStatus(
      await request(greenhouse, query('readings', filters), token),
      400,
      'BAD_REQUEST',
    );
  }
  await checkStatus(
    await request(
      greenhouse,
      query('readings', { deviceId: fixture.outsider }),
      token,
    ),
    404,
    'NOT_FOUND',
  );
  await checkStatus(
    await request(fixture.other, query('readings'), token),
    404,
    'NOT_FOUND',
  );
});

test('hourly and daily chart totals match known readings and exclude other greenhouses', async () => {
  const { client, token } = await signIn('viewer.north');
  const requestAnalytics = async (filters: Record<string, string>) =>
    analyticsSchema.parse(
      await checkStatus(
        await request(fixture.greenhouse, query('analytics', filters), token),
        200,
      ),
    );

  const hourly = await requestAnalytics({ bucket: 'hour' });
  assert.equal(hourly.totalReadings, 5);
  assert.equal(hourly.buckets.length, 25);
  assert.deepEqual(
    hourly.buckets.map(({ readingCount }) => readingCount).filter(Boolean),
    [3, 1, 1],
  );
  assert.equal(hourly.buckets[0]?.avgTemperatureC, 24);
  assert.equal(hourly.buckets[0]?.avgHumidityPct, 60);
  assert.ok(
    Math.abs((hourly.buckets[0]?.avgSoilMoisturePct ?? 0) - 140 / 3) < 0.00001,
  );
  assert.equal(hourly.buckets[0]?.avgLightLux, 3000);
  assert.equal(hourly.buckets[1]?.avgTemperatureC, null);
  assert.equal(
    hourly.buckets.reduce((count, bucket) => count + bucket.readingCount, 0),
    5,
  );

  const daily = await requestAnalytics({ bucket: 'day' });
  assert.equal(daily.totalReadings, 5);
  assert.deepEqual(
    daily.buckets.map(({ readingCount, avgTemperatureC }) => [
      readingCount,
      avgTemperatureC,
    ]),
    [
      [4, 25.5],
      [1, 18],
    ],
  );
  assert.equal(daily.buckets[0]?.avgHumidityPct, 62.5);
  assert.equal(daily.buckets[0]?.avgSoilMoisturePct, 45);
  assert.equal(daily.buckets[0]?.avgLightLux, 4000);

  const filtered = await requestAnalytics({
    bucket: 'day',
    deviceId: fixture.sensor,
  });
  assert.equal(filtered.totalReadings, 3);
  assert.deepEqual(
    filtered.buckets.map(({ readingCount, avgTemperatureC }) => [
      readingCount,
      avgTemperatureC,
    ]),
    [
      [3, 26],
      [0, null],
    ],
  );

  await checkStatus(
    await request(
      fixture.greenhouse,
      query('analytics', { bucket: 'hour', to: '2025-03-01T00:00:00Z' }),
      token,
    ),
    400,
    'BAD_REQUEST',
  );
  await checkStatus(
    await request(
      fixture.greenhouse,
      query('analytics', { deviceId: fixture.outsider }),
      token,
    ),
    404,
    'NOT_FOUND',
  );
  await checkStatus(
    await request(fixture.other, query('analytics'), token),
    404,
    'NOT_FOUND',
  );

  const { data, error } = await client.rpc('greenhouse_analytics', {
    target_greenhouse: fixture.other,
    range_start: rangeStart,
    range_end: rangeEnd,
    bucket_unit: 'day',
  });
  assert.ifError(error);
  assert.deepEqual(data, []);
});

test('owners and operators manage devices while viewers and other greenhouses are denied', async () => {
  const viewer = await signIn('viewer.north');
  const owner = await signIn('owner.north');
  const operator = await signIn('operator.north');
  const outside = await signIn('owner.south');
  const own = fixture.greenhouse;
  const sample = {
    name: 'New Stage 4 device',
    mqttIdentity: `test-${randomUUID()}`,
  };
  const post = (payload: unknown) => ({ method: 'POST', payload });
  const patch = (payload: unknown) => ({ method: 'PATCH', payload });

  const visible = managedDevicesSchema.parse(
    await checkStatus(await request(own, 'devices', viewer.token), 200),
  );
  assert.deepEqual(
    visible.map(({ id }) => id).sort(),
    [fixture.sensor, fixture.spare].sort(),
  );
  await checkStatus(
    await request(own, 'devices', viewer.token, post(sample)),
    403,
    'FORBIDDEN',
  );
  await checkStatus(
    await request(
      own,
      `devices/${fixture.sensor}`,
      viewer.token,
      patch({ enabled: false }),
    ),
    403,
    'FORBIDDEN',
  );
  await checkStatus(
    await request(own, 'devices', outside.token, post(sample)),
    404,
    'NOT_FOUND',
  );
  await checkStatus(
    await request(
      own,
      `devices/${fixture.outsider}`,
      owner.token,
      patch({ enabled: false }),
    ),
    404,
    'NOT_FOUND',
  );

  const viewerInsert = await viewer.client.from('devices').insert({
    greenhouse_id: own,
    name: sample.name,
    mqtt_identity: sample.mqttIdentity,
  });
  assert.equal(viewerInsert.error?.code, '42501');
  const viewerUpdate = await viewer.client
    .from('devices')
    .update({ enabled: false })
    .eq('id', fixture.sensor)
    .select('id');
  assert.ifError(viewerUpdate.error);
  assert.deepEqual(viewerUpdate.data, []);
  const crossInsert = await outside.client.from('devices').insert({
    greenhouse_id: own,
    name: sample.name,
    mqtt_identity: sample.mqttIdentity,
  });
  assert.equal(crossInsert.error?.code, '42501');

  const created = managedDeviceSchema.parse(
    await checkStatus(
      await request(own, 'devices', owner.token, post(sample)),
      201,
    ),
  );
  assert.equal(created.enabled, true);
  assert.equal(created.mqttIdentity, sample.mqttIdentity);
  await checkStatus(
    await request(own, 'devices', operator.token, post(sample)),
    409,
    'CONFLICT',
  );
  await checkStatus(
    await request(
      own,
      'devices',
      operator.token,
      post({ name: 'Operator device', mqttIdentity: `test-${randomUUID()}` }),
    ),
    201,
  );

  const edited = managedDeviceSchema.parse(
    await checkStatus(
      await request(
        own,
        `devices/${created.id}`,
        operator.token,
        patch({ name: 'Renamed device', enabled: false }),
      ),
      200,
    ),
  );
  assert.equal(edited.name, 'Renamed device');
  assert.equal(edited.enabled, false);
  assert.equal(edited.mqttIdentity, created.mqttIdentity);

  const restored = managedDeviceSchema.parse(
    await checkStatus(
      await request(
        own,
        `devices/${created.id}`,
        owner.token,
        patch({ enabled: true }),
      ),
      200,
    ),
  );
  assert.equal(restored.enabled, true);
  await checkStatus(
    await request(
      own,
      `devices/${created.id}`,
      owner.token,
      patch({ mqttIdentity: 'different' }),
    ),
    400,
    'BAD_REQUEST',
  );
  const spoof = await owner.client
    .from('devices')
    .update({ mqtt_identity: 'different' })
    .eq('id', created.id);
  assert.equal(spoof.error?.code, '42501');

  const crossEdit = await outside.client
    .from('devices')
    .update({ enabled: false })
    .eq('id', created.id)
    .select('id');
  assert.ifError(crossEdit.error);
  assert.deepEqual(crossEdit.data, []);
});
