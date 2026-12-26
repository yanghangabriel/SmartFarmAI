import {
  DASHBOARD_SUFFIX,
  GREENHOUSES_PATH,
  HEARTBEAT_TIMEOUT_MS,
  READING_STALE_MS,
  dashboardSnapshotSchema,
  greenhouseListSchema,
} from '@smartfarm/contracts';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useCallback, useEffect, useId, useState } from 'react';
import { AlertsPanel } from '../alerts/alerts-panel';
import { FarmingAssistant } from '../assistant/farming-assistant';
import { DevicesPanel } from '../devices/devices-panel';
import { SensorExplorer } from '../sensors/sensor-explorer';
import { ThresholdSettings } from '../settings/threshold-settings';
import { useApiQuery } from './use-api-query';
import { watchDashboard } from './watch-dashboard';

const views = [
  ['live', 'Live readings'],
  ['history', 'Sensor history'],
  ['devices', 'Devices'],
  ['analytics', 'Analytics'],
  ['alerts', 'Alerts'],
  ['settings', 'Settings'],
  ['assistant', 'AI Assistant'],
] as const;

function Snapshot({
  greenhouseId,
  client,
  token,
}: {
  greenhouseId: string;
  client: SupabaseClient;
  token: string;
}) {
  const [live, setLive] = useState(false);
  const [now, setNow] = useState(Date.now);
  const watch = useCallback(
    (refresh: () => void) =>
      watchDashboard(client, greenhouseId, refresh, setLive),
    [client, greenhouseId],
  );
  const result = useApiQuery(
    `${GREENHOUSES_PATH}/${greenhouseId}${DASHBOARD_SUFFIX}`,
    token,
    dashboardSnapshotSchema,
    watch,
  );

  useEffect(() => {
    const clock = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(clock);
  }, []);

  if (!result) return <p role="status">Loading sensor readings…</p>;
  if (result.error !== undefined)
    return (
      <p role="alert" className="text-red-800">
        {result.error}
      </p>
    );

  return (
    <section aria-label="Sensor readings" className="grid gap-4 sm:grid-cols-2">
      <p role="status" className="text-sm text-stone-600 sm:col-span-2">
        {live ? 'Live updates connected' : 'Checking for updates periodically'}
      </p>
      {result.data.devices.length === 0 && (
        <p className="text-stone-600">
          No devices are registered in this greenhouse.
        </p>
      )}
      {result.data.devices.map(
        ({ id, name, enabled, lastHeartbeatAt, latestReading }) => (
          <article
            key={id}
            className="rounded-xl border border-stone-200 bg-white p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">{name}</h2>
              <span className="rounded-full bg-stone-100 px-2.5 py-1 text-xs text-stone-700">
                {!enabled
                  ? 'Disabled'
                  : lastHeartbeatAt &&
                      now - Date.parse(lastHeartbeatAt) < HEARTBEAT_TIMEOUT_MS
                    ? 'Online'
                    : 'Offline'}
              </span>
            </div>
            {latestReading ? (
              <>
                <dl className="mt-4 grid grid-cols-2 gap-4 text-sm">
                  <div>
                    <dt className="text-stone-600">Temperature</dt>
                    <dd className="font-medium">
                      {latestReading.temperatureC} °C
                    </dd>
                  </div>
                  <div>
                    <dt className="text-stone-600">Humidity</dt>
                    <dd className="font-medium">
                      {latestReading.humidityPct}%
                    </dd>
                  </div>
                  <div>
                    <dt className="text-stone-600">Soil moisture</dt>
                    <dd className="font-medium">
                      {latestReading.soilMoisturePct}%
                    </dd>
                  </div>
                  <div>
                    <dt className="text-stone-600">Light intensity</dt>
                    <dd className="font-medium">
                      {latestReading.lightLux.toLocaleString()} lx
                    </dd>
                  </div>
                </dl>
                <p className="mt-5 text-xs text-stone-600">
                  Observed{' '}
                  <time dateTime={latestReading.observedAt}>
                    {new Date(latestReading.observedAt).toLocaleString()}
                  </time>
                  {now - Date.parse(latestReading.observedAt) >=
                    READING_STALE_MS && (
                    <span className="ml-2 font-medium text-amber-800">
                      Stale reading
                    </span>
                  )}
                </p>
              </>
            ) : (
              <p className="mt-3 text-sm text-stone-600">
                No readings are available yet.
              </p>
            )}
          </article>
        ),
      )}
    </section>
  );
}

export function Dashboard({
  client,
  token,
}: {
  client: SupabaseClient;
  token: string;
}) {
  const selectorId = useId();
  const [selection, setSelection] = useState<string>();
  const [panel, setPanel] = useState<(typeof views)[number][0]>('live');
  const result = useApiQuery(GREENHOUSES_PATH, token, greenhouseListSchema);

  if (!result) return <p role="status">Loading greenhouses…</p>;
  if (result.error !== undefined)
    return (
      <p role="alert" className="text-red-800">
        {result.error}
      </p>
    );

  const selected =
    result.data.find(({ id }) => id === selection) ?? result.data[0];
  if (!selected)
    return (
      <p className="text-stone-600">You are not a member of any greenhouse.</p>
    );

  return (
    <>
      <div className="mb-6 flex flex-wrap items-end gap-3">
        <div className="grid gap-1 text-sm font-medium">
          <label htmlFor={selectorId}>Greenhouse</label>
          <select
            id={selectorId}
            value={selected.id}
            onChange={(event) => setSelection(event.target.value)}
            className="rounded-md border border-stone-300 bg-white px-3 py-2"
          >
            {result.data.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </div>
        <span className="px-2 py-2 text-sm text-stone-600 capitalize">
          {selected.role}
        </span>
      </div>
      <nav
        aria-label="Greenhouse views"
        className="mb-6 flex flex-wrap gap-2 border-b border-stone-200 pb-3"
      >
        {views.map(([view, label]) => (
          <button
            key={view}
            type="button"
            aria-pressed={panel === view}
            onClick={() => setPanel(view)}
            className="rounded-md px-3 py-2 text-sm font-medium text-stone-700 hover:bg-white aria-pressed:bg-emerald-900 aria-pressed:text-white"
          >
            {label}
          </button>
        ))}
      </nav>
      {panel === 'live' && (
        <Snapshot
          key={selected.id}
          client={client}
          greenhouseId={selected.id}
          token={token}
        />
      )}
      {panel === 'devices' && (
        <DevicesPanel key={selected.id} greenhouse={selected} token={token} />
      )}
      {panel === 'alerts' && (
        <AlertsPanel
          key={selected.id}
          greenhouse={selected}
          client={client}
          token={token}
        />
      )}
      {panel === 'settings' && (
        <ThresholdSettings
          key={selected.id}
          greenhouse={selected}
          token={token}
        />
      )}
      {panel === 'assistant' && (
        <FarmingAssistant
          key={selected.id}
          greenhouse={selected}
          token={token}
        />
      )}
      {(panel === 'history' || panel === 'analytics') && (
        <SensorExplorer
          key={`${selected.id}:${panel}`}
          mode={panel}
          greenhouseId={selected.id}
          token={token}
        />
      )}
    </>
  );
}
