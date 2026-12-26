import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import { createClient } from '@supabase/supabase-js';
import {
  GREENHOUSES_PATH,
  apiErrorSchema,
  dashboardSnapshotSchema,
  greenhouseListSchema,
  greenhouseSchema,
} from '@smartfarm/contracts';
import { createApp } from '../src/app.js';
import { readEnv } from '../src/config/env.js';

const config = readEnv(process.env);
const url = config.SUPABASE_URL;
const key = config.SUPABASE_PUBLISHABLE_KEY;

assert.ok(
  url && key,
  'Configure the local Supabase URL and publishable key before testing.',
);
assert.ok(
  ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname),
  'The integration tests are intended for the local seeded database.',
);

const north = '20000000-0000-4000-8000-000000000001';
const south = '20000000-0000-4000-8000-000000000002';
const southDevice = '30000000-0000-4000-8000-000000000002';
const northDevice = '30000000-0000-4000-8000-000000000001';
const password = 'SmartFarmDemo!2026';
const credentials = { url, key };

function makeClient() {
  return createClient(credentials.url, credentials.key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function signIn(account: string) {
  const client = makeClient();
  const { data, error } = await client.auth.signInWithPassword({
    email: `${account}@smartfarm.example`,
    password,
  });
  assert.ifError(error);
  assert.ok(data.session);
  return { client, token: data.session.access_token };
}

const server = createApp(config).listen(0, '127.0.0.1');
let base: string;

before(async () => {
  if (!server.listening) await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  base = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
});

function request(path: string, token?: string, body?: unknown) {
  return fetch(base + path, {
    method: body === undefined ? 'GET' : 'PATCH',
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function greenhousePath(id: string) {
  return `${GREENHOUSES_PATH}/${id}`;
}

function dashboardPath(id: string) {
  return `${greenhousePath(id)}/dashboard`;
}

async function assertError(response: Response, status: number, code: string) {
  const payload: unknown = await response.json();
  assert.equal(response.status, status, JSON.stringify(payload));
  assert.equal(apiErrorSchema.parse(payload).error.code, code);
}

test('anonymous and invalid sessions cannot access greenhouse data', async () => {
  assert.equal((await request('/api/health')).status, 200);
  await assertError(await request(dashboardPath(north)), 401, 'UNAUTHORIZED');
  await assertError(
    await request(dashboardPath(north), 'invalid-session'),
    401,
    'UNAUTHORIZED',
  );

  const { error } = await makeClient().from('greenhouses').select('id');
  assert.ok(error, 'Anonymous Data API reads must be denied.');
});

test('greenhouse memberships isolate API snapshots and underlying database rows', async () => {
  const northOwner = await signIn('owner.north');
  const southOwner = await signIn('owner.south');

  for (const { owner, allowed, denied, deniedDevice } of [
    {
      owner: northOwner,
      allowed: north,
      denied: south,
      deniedDevice: southDevice,
    },
    {
      owner: southOwner,
      allowed: south,
      denied: north,
      deniedDevice: northDevice,
    },
  ]) {
    const list = await request(GREENHOUSES_PATH, owner.token);
    assert.equal(list.status, 200);
    assert.deepEqual(
      greenhouseListSchema.parse(await list.json()).map(({ id }) => id),
      [allowed],
    );
    await assertError(
      await request(dashboardPath(denied), owner.token),
      404,
      'NOT_FOUND',
    );
    await assertError(
      await request(greenhousePath(denied), owner.token, {
        name: 'Outside access',
      }),
      404,
      'NOT_FOUND',
    );

    const db = owner.client;
    const greenhouseRows = await db
      .from('greenhouses')
      .select('id')
      .eq('id', denied);
    const membershipRows = await db
      .from('greenhouse_members')
      .select('role')
      .eq('greenhouse_id', denied);
    const deviceRows = await db
      .from('devices')
      .select('id')
      .eq('greenhouse_id', denied);
    const readingRows = await db
      .from('sensor_readings')
      .select('id')
      .eq('device_id', deniedDevice);
    const latestRows = await db
      .from('device_latest')
      .select('device_id')
      .eq('device_id', deniedDevice);

    for (const result of [
      greenhouseRows,
      membershipRows,
      deviceRows,
      readingRows,
      latestRows,
    ]) {
      assert.ifError(result.error);
      assert.deepEqual(result.data, []);
    }

    const update = await db
      .from('greenhouses')
      .update({ name: 'Outside access' })
      .eq('id', denied)
      .select('id');
    assert.ifError(update.error);
    assert.deepEqual(update.data, []);
  }

  const northSnapshot = await request(dashboardPath(north), northOwner.token);
  assert.equal(northSnapshot.status, 200);
  assert.equal(northSnapshot.headers.get('cache-control'), 'no-store');
  const northData = dashboardSnapshotSchema.parse(await northSnapshot.json());
  assert.equal(northData.greenhouse.id, north);
  assert.equal(northData.devices.length, 2);
  assert.ok(
    northData.devices.find(({ id }) => id === northDevice)?.latestReading,
  );
  const seededReading = await northOwner.client
    .from('sensor_readings')
    .select('temperature_c')
    .eq('message_id', '40000000-0000-4000-8000-000000000002')
    .single();
  assert.ifError(seededReading.error);
  assert.equal(seededReading.data.temperature_c, 24.2);
  assert.ok(
    northData.devices.some(({ latestReading }) => latestReading === null),
  );

  const southSnapshot = await request(dashboardPath(south), southOwner.token);
  assert.equal(southSnapshot.status, 200);
  const southData = dashboardSnapshotSchema.parse(await southSnapshot.json());
  assert.deepEqual(
    southData.devices.map(({ id }) => id),
    [southDevice],
  );
});

test('viewers can read but only owners and operators can rename a greenhouse', async () => {
  const viewer = await signIn('viewer.north');
  const list = await request(GREENHOUSES_PATH, viewer.token);
  assert.equal(list.status, 200);
  assert.deepEqual(
    greenhouseListSchema
      .parse(await list.json())
      .map(({ id, role }) => ({ id, role })),
    [{ id: north, role: 'viewer' }],
  );

  const snapshot = await request(dashboardPath(north), viewer.token);
  assert.equal(snapshot.status, 200);
  const originalName = dashboardSnapshotSchema.parse(await snapshot.json())
    .greenhouse.name;

  await assertError(
    await request(greenhousePath(north), viewer.token, {
      name: 'Viewer rename',
    }),
    403,
    'FORBIDDEN',
  );
  const blocked = await viewer.client
    .from('greenhouses')
    .update({ name: 'Viewer rename' })
    .eq('id', north)
    .select('id');
  assert.ifError(blocked.error);
  assert.deepEqual(blocked.data, []);

  const elevated = await viewer.client
    .from('greenhouse_members')
    .update({ role: 'owner' })
    .eq('greenhouse_id', north);
  assert.ok(elevated.error, 'A viewer cannot rewrite membership roles.');

  const current = await request(dashboardPath(north), viewer.token);
  assert.equal(
    dashboardSnapshotSchema.parse(await current.json()).greenhouse.name,
    originalName,
  );

  for (const account of ['owner.north', 'operator.north']) {
    const manager = await signIn(account);
    await assertError(
      await request(greenhousePath(north), manager.token, { name: '   ' }),
      400,
      'BAD_REQUEST',
    );
    const timezone = await manager.client
      .from('greenhouses')
      .update({ timezone: 'Europe/Paris' })
      .eq('id', north);
    assert.ok(
      timezone.error,
      'Only the greenhouse name is writable in Stage 2.',
    );

    const temporaryName = `Stage 2 test: ${account}`;
    try {
      const renamed = await request(greenhousePath(north), manager.token, {
        name: temporaryName,
      });
      assert.equal(renamed.status, 200);
      assert.equal(
        greenhouseSchema.parse(await renamed.json()).name,
        temporaryName,
      );
    } finally {
      const restored = await request(greenhousePath(north), manager.token, {
        name: originalName,
      });
      assert.equal(restored.status, 200);
    }
  }
});
