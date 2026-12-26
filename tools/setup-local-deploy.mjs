import { execFileSync } from 'node:child_process';
import console from 'node:console';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { URL } from 'node:url';
import { parseEnv } from 'node:util';

const destination = 'infra/deploy';
const tls = join(destination, 'secrets/mqtt');
const read = (path) => parseEnv(readFileSync(path, 'utf8'));
const api = read('apps/api/.env');
const worker = read('apps/ingestion/.env');
const broker = read('infra/mosquitto/.env');
const database = new URL(worker.INGESTION_DATABASE_URL);
if (database.hostname !== '127.0.0.1' && database.hostname !== 'localhost') {
  throw new Error(
    'Expected the local Supabase database from the development setup.',
  );
}
database.hostname = 'host.docker.internal';
for (const name of ['SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_SECRET_KEY']) {
  if (!api[name]) throw new Error(`Configure ${name} in apps/api/.env first.`);
}
for (const name of [
  'MQTT_WORKER_PASSWORD',
  'MQTT_NORTH_PASSWORD',
  'MQTT_SOUTH_PASSWORD',
]) {
  if (!broker[name])
    throw new Error(`Configure ${name} in infra/mosquitto/.env first.`);
}

mkdirSync(tls, { recursive: true });
const cert = join(tls, 'server.pem');
const key = join(tls, 'server-key.pem');
if (existsSync(cert) !== existsSync(key))
  throw new Error('The local TLS certificate and key must exist together.');
if (!existsSync(cert)) {
  const bundled =
    process.platform === 'win32' && process.env.ProgramFiles
      ? join(process.env.ProgramFiles, 'Git/usr/bin/openssl.exe')
      : '';
  const openssl = bundled && existsSync(bundled) ? bundled : 'openssl';
  execFileSync(
    openssl,
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '365',
      '-subj',
      '/CN=localhost',
      '-addext',
      'subjectAltName=DNS:localhost,DNS:mosquitto',
      '-keyout',
      key,
      '-out',
      cert,
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );
}
const ca = join(tls, 'ca.pem');
if (!existsSync(ca)) copyFileSync(cert, ca);

function writeEnv(name, data) {
  const target = join(destination, name);
  if (existsSync(target)) {
    console.info(`Preserved ${target}`);
    return;
  }
  const lines = Object.entries(data).filter(([, value]) => value !== undefined);
  for (const [key, value] of lines) {
    if (value.includes("'") || value.includes('\n') || value.includes('\r')) {
      throw new Error(`Set ${key} manually in ${target}.`);
    }
  }
  writeFileSync(
    target,
    lines.map(([key, value]) => `${key}='${value}'`).join('\n') + '\n',
    { flag: 'wx', mode: 0o600 },
  );
}
writeEnv('.env', {
  API_SITE: 'http://localhost',
  HTTP_PORT: '8080',
  MQTT_TLS_HOSTNAME: 'mosquitto',
});
writeEnv('.env.api', {
  NODE_ENV: 'development',
  CORS_ORIGIN: 'http://localhost:5173',
  SUPABASE_URL: 'http://host.docker.internal:54321',
  SUPABASE_PUBLISHABLE_KEY: api.SUPABASE_PUBLISHABLE_KEY,
  SUPABASE_SECRET_KEY: api.SUPABASE_SECRET_KEY,
  OPENAI_API_KEY: api.OPENAI_API_KEY,
  OPENAI_MODEL: api.OPENAI_MODEL,
});
writeEnv('.env.worker', {
  MQTT_URL: 'mqtts://mosquitto:8883',
  MQTT_CLIENT_ID: 'smartfarm-deploy-worker',
  MQTT_USERNAME: 'smartfarm-worker',
  MQTT_PASSWORD: broker.MQTT_WORKER_PASSWORD,
  MQTT_CA_FILE: '/run/mqtt-ca.pem',
  INGESTION_DATABASE_URL: database.toString(),
});
writeEnv('.env.broker', {
  MQTT_WORKER_PASSWORD: broker.MQTT_WORKER_PASSWORD,
  MQTT_NORTH_PASSWORD: broker.MQTT_NORTH_PASSWORD,
  MQTT_SOUTH_PASSWORD: broker.MQTT_SOUTH_PASSWORD,
});
console.info('Local deployment configuration is ready.');
