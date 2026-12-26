import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import console from 'node:console';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { setTimeout as wait } from 'node:timers/promises';
import { URL } from 'node:url';
import { parseEnv, promisify } from 'node:util';
import { chromium } from 'playwright-core';

const settings = process.env;
const site = settings.SMOKE_SITE_URL ?? 'http://localhost:5173/SmartFarmAI/';
const simulated = settings.SMOKE_AI_MODE === 'simulated';
const local = new URL(site).hostname === 'localhost';
if (!local && simulated)
  throw new Error(
    'Simulated AI is available only for the local smoke deployment.',
  );
const broker = local
  ? parseEnv(readFileSync('infra/deploy/.env.broker', 'utf8'))
  : {};
const simulator = {
  MQTT_URL: settings.SMOKE_MQTT_URL ?? 'mqtts://localhost:8883',
  MQTT_USERNAME: settings.SMOKE_MQTT_USERNAME ?? 'north-01',
  MQTT_PASSWORD: settings.SMOKE_MQTT_PASSWORD ?? broker.MQTT_NORTH_PASSWORD,
  MQTT_CA_FILE:
    settings.SMOKE_MQTT_CA_FILE ??
    (local ? resolve('infra/deploy/secrets/mqtt/ca.pem') : undefined),
};
const email =
  settings.SMOKE_EMAIL ?? (local ? 'owner.north@smartfarm.example' : '');
const password = settings.SMOKE_PASSWORD ?? (local ? 'SmartFarmDemo!2026' : '');
const greenhouse = settings.SMOKE_GREENHOUSE ?? 'North Greenhouse';
const device = settings.SMOKE_DEVICE_NAME ?? 'North sensor';
if (!email || !password || !simulator.MQTT_PASSWORD)
  throw new Error('Configure the demo user and MQTT credentials.');
if (!local && !settings.SMOKE_MQTT_URL)
  throw new Error('Set SMOKE_MQTT_URL for the public demo.');

const edge =
  process.platform === 'win32' && settings['ProgramFiles(x86)']
    ? join(
        settings['ProgramFiles(x86)'],
        'Microsoft/Edge/Application/msedge.exe',
      )
    : '';
const browser = await chromium.launch({
  executablePath:
    settings.SMOKE_BROWSER_EXECUTABLE ??
    (edge && existsSync(edge) ? edge : undefined),
});
const page = await browser.newPage();
page.setDefaultTimeout(12_000);
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
const button = (name) => page.getByRole('button', { name, exact: true });
const rule = page.getByRole('form', { name: 'Temperature threshold' });
const readRule = async () => ({
  enabled: await rule
    .getByRole('checkbox', { name: 'Enable alerts' })
    .isChecked(),
  lower: await rule.getByLabel('Lower limit (°C)').inputValue(),
  upper: await rule.getByLabel('Upper limit (°C)').inputValue(),
  duration: await rule.getByLabel('Breach duration (seconds)').inputValue(),
  margin: await rule.getByLabel('Recovery margin (°C)').inputValue(),
});
async function saveRule(values) {
  await rule
    .getByRole('checkbox', { name: 'Enable alerts' })
    .setChecked(values.enabled);
  await rule.getByLabel('Lower limit (°C)').fill(values.lower);
  await rule.getByLabel('Upper limit (°C)').fill(values.upper);
  await rule.getByLabel('Breach duration (seconds)').fill(values.duration);
  await rule.getByLabel('Recovery margin (°C)').fill(values.margin);
  const [response] = await Promise.all([
    page.waitForResponse(
      (result) =>
        result.request().method() === 'PUT' &&
        result.url().endsWith('/thresholds/temperature'),
    ),
    rule.getByRole('button', { name: 'Save threshold' }).click(),
  ]);
  assert.equal(
    response.status(),
    200,
    'The demo threshold could not be saved.',
  );
}
async function sample(temperature, observedAt) {
  const env = {
    ...settings,
    ...simulator,
    SIMULATOR_TEMPERATURE_C: String(temperature),
  };
  if (observedAt) env.SIMULATOR_OBSERVED_AT = observedAt;
  else delete env.SIMULATOR_OBSERVED_AT;
  await promisify(execFile)(
    process.execPath,
    ['tools/simulator/dist/index.js', '--once'],
    { env, windowsHide: true, timeout: 18000 },
  );
}
const card = page
  .locator('article')
  .filter({ has: page.getByRole('heading', { name: device, exact: true }) });
let previous;

try {
  await page.goto(site);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await button('Sign in').click();
  await page
    .getByRole('combobox', { name: 'Greenhouse', exact: true })
    .selectOption({ label: greenhouse });
  await button('Settings').click();
  previous = await readRule();
  await saveRule({
    enabled: true,
    lower: '',
    upper: '30',
    duration: '3',
    margin: '2',
  });

  // Historical samples give the assistant coverage in multiple hourly buckets.
  const now = Date.now();
  await sample(24, new Date(now - 4 * 3_600_000).toISOString());
  await sample(25, new Date(now - 2 * 3_600_000).toISOString());
  await button('Live readings').click();
  await page.getByText('Live updates connected', { exact: true }).waitFor();
  const previousObservation = (await card.locator('time').count())
    ? await card.locator('time').getAttribute('datetime')
    : null;
  await sample(33);
  await card.getByText('33 °C', { exact: true }).waitFor();
  const observation = await card.locator('time').getAttribute('datetime');
  assert.notEqual(
    observation,
    previousObservation,
    'The dashboard should show a new observation.',
  );
  await card.getByText('Online', { exact: true }).waitFor();
  console.info('Dashboard showed a new MQTT reading and online device status.');

  await button('Alerts').click();
  await page
    .getByText('Live alert updates connected', { exact: true })
    .waitFor();
  await page.getByText('No active alerts.', { exact: true }).waitFor();
  await wait(3100);
  await sample(34);
  const alert = page.getByRole('heading', {
    name: 'Temperature above limit',
    exact: true,
  });
  await alert.waitFor();
  assert.equal(await alert.count(), 1);
  const alertCard = page.getByRole('listitem').filter({ has: alert });
  await alertCard
    .getByRole('button', { name: 'Acknowledge', exact: true })
    .click();
  await page.getByText('Alert acknowledged.', { exact: true }).waitFor();
  await alertCard.getByText('Acknowledged', { exact: true }).waitFor();
  await sample(27);
  await page.getByText('No active alerts.', { exact: true }).waitFor();
  await button('Resolved').click();
  await alert.first().waitFor();
  console.info(
    'One sustained-breach alert opened, was acknowledged, and resolved after recovery.',
  );

  await button('AI Assistant').click();
  await button('Run analysis').click();
  await page
    .getByRole('heading', { name: 'Supporting evidence', exact: true })
    .first()
    .waitFor({ timeout: 40_000 });
  const report = page.getByRole('region', { name: 'Analysis report' });
  await report.waitFor();
  const reportText = await report.innerText();
  assert.equal(
    reportText.includes('local-smoke-simulated'),
    simulated,
    'AI provider did not match the selected smoke mode.',
  );
  await page.locator('aside button').first().waitFor();
  assert.deepEqual(errors, []);
  console.info(
    `AI recommendations showed supporting evidence and appeared in history (${simulated ? 'simulated provider' : 'live OpenAI'}).`,
  );
} finally {
  try {
    if (previous) {
      await button('Settings').click();
      await saveRule(previous);
    }
  } finally {
    await browser.close();
  }
}
