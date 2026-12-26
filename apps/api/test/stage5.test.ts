import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import { createClient } from '@supabase/supabase-js';
import {
  alertEventSchema,
  alertListSchema,
  apiErrorSchema,
  thresholdRuleSchema,
  thresholdRulesSchema,
} from '@smartfarm/contracts';
import { createApp } from '../src/app.js';
import { readEnv } from '../src/config/env.js';
import { provisionStage4Fixture } from './fixtures/stage4.js';

const config = readEnv(process.env);
const url = config.SUPABASE_URL;
const key = config.SUPABASE_PUBLISHABLE_KEY;
assert.ok(url && key, 'Configure local Supabase before running Stage 5 tests.');
assert.ok(
  ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname),
  'Use the local demo stack.',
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
  return { client, token: data.session.access_token, userId: data.user.id };
}

const server = createApp(config).listen(0, '127.0.0.1');
let api: string;
before(async () => {
  if (!server.listening) await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  api = `http://127.0.0.1:${address.port}`;
});
after(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
});

function request(
  greenhouse: string,
  path: string,
  token: string,
  method = 'GET',
  body?: unknown,
) {
  return fetch(`${api}/api/greenhouses/${greenhouse}/${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function expectStatus(response: Response, status: number, code?: string) {
  const payload: unknown = await response.json();
  assert.equal(response.status, status, JSON.stringify(payload));
  if (code) assert.equal(apiErrorSchema.parse(payload).error.code, code);
  return payload;
}

const rule = {
  enabled: true,
  lowerBound: 10,
  upperBound: 30,
  breachSeconds: 10,
  recoveryMargin: 2,
};

test('threshold settings are readable by members and editable only by greenhouse owners and operators', async (t) => {
  const fixture = provisionStage4Fixture();
  t.after(fixture.cleanup);
  const id = fixture.greenhouse;
  const viewer = await signIn('viewer.north');
  const owner = await signIn('owner.north');
  const operator = await signIn('operator.north');
  const other = await signIn('owner.south');

  const defaults = thresholdRulesSchema.parse(
    await expectStatus(await request(id, 'thresholds', viewer.token), 200),
  );
  assert.deepEqual(
    defaults.map(({ metric }) => metric),
    ['temperature', 'humidity', 'soil_moisture', 'light'],
  );
  assert.ok(
    defaults.every(
      ({ enabled, lowerBound, upperBound }) =>
        !enabled && lowerBound === null && upperBound === null,
    ),
  );

  const saved = thresholdRuleSchema.parse(
    await expectStatus(
      await request(id, 'thresholds/temperature', owner.token, 'PUT', rule),
      200,
    ),
  );
  assert.equal(saved.upperBound, 30);
  const edited = thresholdRuleSchema.parse(
    await expectStatus(
      await request(id, 'thresholds/temperature', operator.token, 'PUT', {
        ...rule,
        upperBound: 28,
      }),
      200,
    ),
  );
  assert.equal(edited.upperBound, 28);

  await expectStatus(
    await request(id, 'thresholds/temperature', viewer.token, 'PUT', rule),
    403,
    'FORBIDDEN',
  );
  await expectStatus(
    await request(fixture.other, 'thresholds', viewer.token),
    404,
    'NOT_FOUND',
  );
  await expectStatus(
    await request(id, 'thresholds/temperature', other.token, 'PUT', rule),
    404,
    'NOT_FOUND',
  );

  const invalid = [
    { ...rule, lowerBound: null, upperBound: null },
    { ...rule, lowerBound: 31 },
    { ...rule, recoveryMargin: 11 },
    { ...rule, breachSeconds: -1 },
    { ...rule, upperBound: 101 },
  ];
  for (const settings of invalid) {
    await expectStatus(
      await request(id, 'thresholds/temperature', owner.token, 'PUT', settings),
      400,
      'BAD_REQUEST',
    );
  }

  for (const client of [viewer.client, other.client]) {
    const rejected = await client
      .from('threshold_rules')
      .update({ enabled: false })
      .eq('greenhouse_id', id)
      .eq('metric', 'temperature')
      .select('metric');
    assert.ifError(rejected.error);
    assert.deepEqual(rejected.data, []);
  }

  const spoofed = await owner.client
    .from('threshold_rules')
    .update({ updated_at: '2020-01-01T00:00:00Z' })
    .eq('greenhouse_id', id)
    .eq('metric', 'temperature');
  assert.equal(spoofed.error?.code, '42501');
  const impossible = await owner.client
    .from('threshold_rules')
    .update({ recovery_margin: 30 })
    .eq('greenhouse_id', id)
    .eq('metric', 'temperature');
  assert.equal(impossible.error?.code, '23514');

  const visible = thresholdRulesSchema.parse(
    await expectStatus(await request(id, 'thresholds', viewer.token), 200),
  );
  assert.deepEqual(
    visible.find(({ metric }) => metric === 'temperature'),
    edited,
  );
});

test('a sustained breach opens one alert, acknowledgment is audited, and fresh recovery resolves it', async (t) => {
  const fixture = provisionStage4Fixture();
  t.after(fixture.cleanup);
  const id = fixture.greenhouse;
  const viewer = await signIn('viewer.north');
  const owner = await signIn('owner.north');
  const operator = await signIn('operator.north');
  const other = await signIn('owner.south');

  await expectStatus(
    await request(id, 'thresholds/temperature', owner.token, 'PUT', rule),
    200,
  );
  const list = async (state: 'active' | 'resolved') =>
    alertListSchema.parse(
      await expectStatus(
        await request(id, `alerts?state=${state}`, viewer.token),
        200,
      ),
    );

  const start = Date.now() - 55_000;
  const at = (seconds: number) =>
    new Date(start + seconds * 1000).toISOString();
  const write = (seconds: number, value: number, messageId?: string) =>
    fixture.recordTemperature(at(seconds), value, messageId);

  assert.equal(await write(-12, 36), 'latest');
  assert.equal(await write(0, 34), 'latest');
  assert.deepEqual(
    await list('active'),
    [],
    'An old sample did not start the breach.',
  );
  assert.equal(await write(32, 34), 'latest');
  assert.equal(await write(37, 35), 'latest');
  assert.deepEqual(
    await list('active'),
    [],
    'A telemetry gap resets the breach timer.',
  );
  assert.equal(await write(42, 36), 'latest');
  assert.equal(await write(44, 37), 'latest');

  const active = await list('active');
  assert.equal(active.length, 1);
  const [first] = active;
  assert.ok(first);
  assert.equal(first.deviceId, fixture.sensor);
  assert.equal(first.direction, 'high');
  assert.equal(first.thresholdValue, 30);
  assert.equal(first.openingValue, 36);
  assert.equal(Date.parse(first.breachedSince), Date.parse(at(32)));
  assert.equal(first.acknowledgedAt, null);

  const ackPath = `alerts/${first.id}/acknowledge`;
  await expectStatus(
    await request(id, ackPath, viewer.token, 'POST'),
    403,
    'FORBIDDEN',
  );
  await expectStatus(
    await request(id, ackPath, other.token, 'POST'),
    404,
    'NOT_FOUND',
  );
  await expectStatus(
    await request(fixture.other, ackPath, other.token, 'POST'),
    404,
    'NOT_FOUND',
  );
  await expectStatus(
    await request(id, 'alerts', other.token),
    404,
    'NOT_FOUND',
  );

  const directDenied = await viewer.client.rpc('acknowledge_greenhouse_alert', {
    target_greenhouse: id,
    target_alert: first.id,
  });
  assert.equal(directDenied.error?.code, 'PT403');
  const directSpoof = await owner.client
    .from('alert_events')
    .update({ acknowledged_by: owner.userId })
    .eq('id', first.id);
  assert.equal(directSpoof.error?.code, '42501');

  const ack = alertEventSchema.parse(
    await expectStatus(await request(id, ackPath, operator.token, 'POST'), 200),
  );
  assert.equal(ack.acknowledgedBy, operator.userId);
  assert.ok(ack.acknowledgedAt);
  assert.equal(ack.resolvedAt, null);
  const retry = alertEventSchema.parse(
    await expectStatus(await request(id, ackPath, owner.token, 'POST'), 200),
  );
  assert.deepEqual(retry, ack);

  const duplicateId = randomUUID();
  assert.equal(await write(46, 29, duplicateId), 'latest');
  assert.equal(await write(45, 22), 'historical');
  assert.equal(await write(47, 22, duplicateId), 'duplicate');
  assert.deepEqual(
    (await list('active')).map(({ id }) => id),
    [first.id],
  );

  assert.equal(await write(48, 28), 'latest');
  assert.deepEqual(await list('active'), []);
  const [resolved] = await list('resolved');
  assert.ok(resolved);
  assert.equal(resolved.id, first.id);
  assert.equal(resolved.resolutionReason, 'recovered');
  assert.ok(resolved.resolvedAt);
  assert.equal(resolved.acknowledgedAt, ack.acknowledgedAt);

  await expectStatus(
    await request(id, 'thresholds/temperature', owner.token, 'PUT', {
      ...rule,
      breachSeconds: 0,
    }),
    200,
  );
  assert.equal(await write(49, 8), 'latest');
  const [low] = await list('active');
  assert.ok(low);
  assert.equal(low.direction, 'low');
  await expectStatus(
    await request(id, 'thresholds/temperature', owner.token, 'PUT', {
      ...rule,
      enabled: false,
    }),
    200,
  );
  assert.deepEqual(await list('active'), []);
  assert.equal(
    (await list('resolved')).find(({ id }) => id === low.id)?.resolutionReason,
    'rule_changed',
  );
  await expectStatus(
    await request(id, `alerts/${low.id}/acknowledge`, owner.token, 'POST'),
    409,
    'CONFLICT',
  );
});
