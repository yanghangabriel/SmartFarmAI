import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { createClient } from '@supabase/supabase-js';
import {
  analysisHistorySchema,
  analysisResultSchema,
  apiErrorSchema,
} from '@smartfarm/contracts';
import { createApp } from '../src/app.js';
import { readEnv } from '../src/config/env.js';
import { createOpenAiProvider } from '../src/services/openai-analysis.js';
import { mockOpenAi } from './fixtures/openai.js';
import type { MockMode } from './fixtures/openai.js';
import { provisionStage4Fixture } from './fixtures/stage4.js';

const config = readEnv(process.env);
const url = config.SUPABASE_URL;
const key = config.SUPABASE_PUBLISHABLE_KEY;
assert.ok(
  url && key && config.SUPABASE_SECRET_KEY,
  'Configure local Supabase and the server secret before running Stage 6 tests.',
);
assert.ok(
  ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname),
  'Run the tests against local Supabase.',
);
const auth = { url, key };

async function signIn(account: string) {
  const client = createClient(auth.url, auth.key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const result = await client.auth.signInWithPassword({
    email: `${account}@smartfarm.example`,
    password: 'SmartFarmDemo!2026',
  });
  assert.ifError(result.error);
  assert.ok(result.data.session);
  return { client, token: result.data.session.access_token };
}

async function setup(t: TestContext, mode: MockMode, threshold = false) {
  const fixture = provisionStage4Fixture();
  t.after(fixture.cleanup);
  const { transport, calls } = mockOpenAi(mode, threshold);
  const provider = createOpenAiProvider({
    apiKey: 'test-only-not-a-live-key',
    model: 'gpt-6.1-terra',
    timeout: 150,
    fetch: transport,
  });
  const server = createApp(config, { analysisProvider: provider }).listen(
    0,
    '127.0.0.1',
  );
  t.after(
    () =>
      new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  );
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}/api/greenhouses`;
  const request = (
    id: string,
    token: string,
    method = 'GET',
    route = 'analyses',
    body?: unknown,
  ) =>
    fetch(`${base}/${id}/${route}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const addReadings = async (hours: number[]) => {
    const now = Math.floor(Date.now() / 3_600_000) * 3_600_000 + 1_800_000;
    for (let index = 0; index < hours.length; index++) {
      const offset = hours[index];
      assert.ok(offset !== undefined);
      const observedAt = new Date(
        now - offset * 3_600_000 - index * 1000,
      ).toISOString();
      await fixture.recordTemperature(observedAt, 31 + index);
    }
  };
  return { fixture, calls, request, addReadings };
}

async function expectStatus(response: Response, status: number, code?: string) {
  const payload: unknown = await response.json();
  assert.equal(response.status, status, JSON.stringify(payload));
  if (code) assert.equal(apiErrorSchema.parse(payload).error.code, code);
  return payload;
}

test('a normal analysis verifies evidence, persists history and enforces roles and concurrent quotas', async (t) => {
  const { fixture, request, calls, addReadings } = await setup(
    t,
    'normal',
    true,
  );
  const { token } = await signIn('operator.north');
  const viewer = await signIn('viewer.north');
  const outsider = await signIn('owner.south');
  const id = fixture.greenhouse;

  await expectStatus(
    await request(id, token, 'PUT', 'thresholds/temperature', {
      enabled: true,
      lowerBound: null,
      upperBound: 30,
      breachSeconds: 30,
      recoveryMargin: 0,
    }),
    200,
  );
  await addReadings([4, 3, 2]);

  await expectStatus(await request(id, viewer.token, 'POST'), 403, 'FORBIDDEN');
  await expectStatus(
    await request(id, outsider.token, 'GET'),
    404,
    'NOT_FOUND',
  );
  await expectStatus(
    await request(id, outsider.token, 'POST'),
    404,
    'NOT_FOUND',
  );
  const [first, second] = await Promise.all([
    request(id, token, 'POST'),
    request(id, token, 'POST'),
  ]);
  const success = first.status === 201 ? first : second;
  const limited = first.status === 429 ? first : second;
  const result = analysisResultSchema.parse(await expectStatus(success, 201));
  await expectStatus(limited, 429, 'RATE_LIMITED');

  assert.equal(result.status, 'completed');
  if (result.status !== 'completed') assert.fail('Expected completed analysis');
  const { analysis } = result;
  assert.equal(analysis.readingCount, 3);
  assert.equal(analysis.occupiedHours, 3);
  assert.equal(analysis.model, 'gpt-6.1-terra-test');
  assert.deepEqual(analysis.report.recommendations[0]?.evidenceIds, [
    'R1',
    'T1',
  ]);
  assert.deepEqual(
    analysis.report.evidence.map(({ id }) => id),
    ['R1', 'T1'],
  );
  const observation = analysis.report.evidence[0];
  assert.ok(observation?.kind === 'readings');
  assert.equal(observation.temperatureC, 31);

  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.url, 'https://api.openai.com/v1/responses');
  assert.equal(calls[0]?.body.store, false);
  const sent = String(calls[0]?.body.input);
  assert.ok(
    !sent.includes(fixture.greenhouse) &&
      !sent.includes(fixture.sensor) &&
      !sent.includes('smartfarm.example'),
  );
  assert.equal(JSON.parse(sent).readingCount, 3);

  const history = analysisHistorySchema.parse(
    await expectStatus(await request(id, viewer.token), 200),
  );
  assert.deepEqual(history, [analysis]);
  const spoofed = await viewer.client
    .from('ai_analyses')
    .update({ model: 'invented' })
    .eq('id', analysis.id);
  assert.equal(spoofed.error?.code, '42501');
});

test('sparse data returns a coverage result without a provider call or a history record', async (t) => {
  const { fixture, request, calls, addReadings } = await setup(t, 'normal');
  const { token } = await signIn('owner.north');
  await addReadings([2, 2, 2]);
  const result = analysisResultSchema.parse(
    await expectStatus(await request(fixture.greenhouse, token, 'POST'), 200),
  );
  assert.equal(result.status, 'insufficient_data');
  if (result.status !== 'insufficient_data')
    assert.fail('Expected sparse data');
  assert.equal(result.readingCount, 3);
  assert.equal(result.occupiedHours, 1);
  assert.equal(calls.length, 0);
  assert.deepEqual(
    await expectStatus(await request(fixture.greenhouse, token), 200),
    [],
  );
});

const failures = [
  ['timeout', 504, 'PROVIDER_TIMEOUT'],
  ['error', 502, 'PROVIDER_ERROR'],
  ['invalid_evidence', 502, 'PROVIDER_ERROR'],
  ['refusal', 502, 'PROVIDER_ERROR'],
] as const;

for (const [mode, status, code] of failures) {
  test(`provider ${mode} returns a safe error and leaves history empty`, async (t) => {
    const { fixture, request, calls, addReadings } = await setup(t, mode);
    const { token } = await signIn('owner.north');
    await addReadings([4, 3, 2]);
    const error = await expectStatus(
      await request(fixture.greenhouse, token, 'POST'),
      status,
      code,
    );
    assert.doesNotMatch(
      JSON.stringify(error),
      /private upstream diagnostic|test-only-not-a-live-key/,
    );
    assert.equal(calls.length, 1);
    assert.deepEqual(
      await expectStatus(await request(fixture.greenhouse, token), 200),
      [],
    );
  });
}
