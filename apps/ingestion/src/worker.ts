import { readFileSync } from 'node:fs';
import { connect } from 'mqtt';
import type { IPublishPacket } from 'mqtt';
import { Pool } from 'pg';
import {
  MQTT_DEVICE_PREFIX,
  MQTT_MAX_PAYLOAD_BYTES,
  heartbeatSchema,
  mqttIdentitySchema,
  telemetrySchema,
} from '@smartfarm/contracts';
import type { IngestionConfig } from './config.js';

const subscriptions = [
  `${MQTT_DEVICE_PREFIX}/+/telemetry`,
  `${MQTT_DEVICE_PREFIX}/+/status`,
];
const decoder = new TextDecoder('utf-8', { fatal: true });

type Log = Pick<Console, 'info' | 'warn' | 'error'>;

async function ingest(pool: Pool, packet: IPublishPacket) {
  const [, , , rawIdentity, kind] = packet.topic.split('/');
  const identity = mqttIdentitySchema.safeParse(rawIdentity);
  const payload =
    typeof packet.payload === 'string'
      ? Buffer.from(packet.payload)
      : packet.payload;
  if (
    !identity.success ||
    packet.qos !== 1 ||
    packet.retain ||
    payload.length > MQTT_MAX_PAYLOAD_BYTES ||
    packet.topic !== `${MQTT_DEVICE_PREFIX}/${identity.data}/${kind}`
  )
    return 'invalid_envelope';

  let data: unknown;
  try {
    data = JSON.parse(decoder.decode(payload));
  } catch {
    return 'invalid_json';
  }

  if (kind === 'telemetry') {
    const result = telemetrySchema.safeParse(data);
    if (!result.success) return 'invalid_telemetry';

    const sample = result.data;
    const query = await pool.query<{ outcome: string }>(
      'select ingestion.record_reading($1, $2, $3, $4, $5, $6, $7) as outcome',
      [
        identity.data,
        sample.messageId,
        sample.observedAt,
        sample.temperatureC,
        sample.humidityPct,
        sample.soilMoisturePct,
        sample.lightLux,
      ],
    );
    return query.rows[0]?.outcome;
  }

  if (kind === 'status') {
    const result = heartbeatSchema.safeParse(data);
    if (!result.success) return 'invalid_heartbeat';

    const query = await pool.query<{ outcome: string }>(
      'select ingestion.record_heartbeat($1, $2) as outcome',
      [identity.data, result.data.sentAt],
    );
    return query.rows[0]?.outcome;
  }

  return 'invalid_topic';
}

export function startWorker(config: IngestionConfig, log: Log = console) {
  const ca = config.MQTT_CA_FILE
    ? readFileSync(config.MQTT_CA_FILE)
    : undefined;
  const pool = new Pool({
    connectionString: config.INGESTION_DATABASE_URL,
    max: 1,
    connectionTimeoutMillis: 2500,
    statement_timeout: 5000,
    query_timeout: 6000,
  });
  pool.on('error', (error) =>
    log.error('Ingestion database connection lost', error.message),
  );

  const client = connect(config.MQTT_URL, {
    ca,
    clientId: config.MQTT_CLIENT_ID,
    username: config.MQTT_USERNAME,
    password: config.MQTT_PASSWORD,
    protocolVersion: 5,
    clean: false,
    reconnectPeriod: 2000,
    resubscribe: false,
    properties: { sessionExpiryInterval: 86_400, receiveMaximum: 1 },
  });

  client.on('error', (error) =>
    log.error('Ingestion MQTT error', error.message),
  );
  client.on('offline', () => log.warn('Ingestion MQTT connection offline'));
  client.on('connect', (packet) => {
    const stream = client.stream;
    void client
      .subscribeAsync(subscriptions, { qos: 1 })
      .then((granted) => {
        if (
          granted.length !== subscriptions.length ||
          granted.some(({ qos }) => qos !== 1)
        ) {
          throw new Error('Broker did not grant both QoS 1 subscriptions.');
        }
        log.info('Ingestion MQTT subscriptions ready', {
          resumedSession: packet.sessionPresent,
        });
      })
      .catch((error: unknown) => {
        log.error(
          'Ingestion MQTT subscription failed',
          error instanceof Error ? error.message : 'Unknown error',
        );
        stream.destroy();
      });
  });

  // MQTT.js sends PUBACK after this callback succeeds. A failed write closes this
  // connection without an ACK so the persistent broker session will redeliver it.
  client.handleMessage = (packet, done) => {
    const stream = client.stream;
    void ingest(pool, packet)
      .then((outcome) => {
        if (outcome !== 'latest' && outcome !== 'heartbeat') {
          const logOutcome =
            outcome === 'duplicate' ||
            outcome === 'historical' ||
            outcome === 'ignored_heartbeat'
              ? log.info
              : log.warn;
          logOutcome('Ingestion message processed', {
            topic: packet.topic,
            outcome,
          });
        }
        if (stream.destroyed || stream !== client.stream) {
          done(new Error('MQTT connection closed before acknowledgement.'));
          return;
        }
        done();
      })
      .catch((error: unknown) => {
        log.error(
          'Ingestion write failed; MQTT message left unacknowledged',
          error instanceof Error ? error.message : 'Unknown error',
        );
        stream.destroy();
        done(new Error('Ingestion write failed.'));
      });
  };

  return async () => {
    await client.endAsync(true);
    await pool.end();
  };
}
