import {
  ANALYTICS_SUFFIX,
  DEVICES_SUFFIX,
  GREENHOUSES_PATH,
  HISTORY_SUFFIX,
  UTC_DAY_MS,
  analyticsQuerySchema,
  analyticsSchema,
  managedDevicesSchema,
  sensorHistoryQuerySchema,
  sensorHistorySchema,
} from '@smartfarm/contracts';
import type { AnalyticsBucketUnit, HistoryCursor } from '@smartfarm/contracts';
import { lazy, Suspense, useId, useState } from 'react';
import type { FormEvent } from 'react';
import { useApiQuery } from '../dashboard/use-api-query';

const AnalyticsCharts = lazy(() => import('../analytics/analytics-charts'));
const inputClass =
  'rounded-md border border-stone-300 bg-white px-3 py-2 disabled:opacity-50';
const readingTime = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'medium',
  timeZone: 'UTC',
});

function HistoryResults({
  endpoint,
  search,
  token,
}: {
  endpoint: string;
  search: string;
  token: string;
}) {
  const [cursors, setCursors] = useState<HistoryCursor[]>([]);
  const query = new URLSearchParams(search);
  const cursor = cursors.at(-1);

  if (cursor) {
    query.set('beforeObservedAt', cursor.observedAt);
    query.set('beforeId', cursor.id);
  }

  const result = useApiQuery(
    `${endpoint}${HISTORY_SUFFIX}?${query}`,
    token,
    sensorHistorySchema,
  );
  if (!result) return <p role="status">Loading readings…</p>;
  if (result.error !== undefined)
    return (
      <p role="alert" className="text-red-800">
        {result.error}
      </p>
    );

  const { readings, nextCursor } = result.data;
  return (
    <>
      {readings.length ? (
        <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white">
          <table className="w-full text-left text-sm whitespace-nowrap">
            <caption className="sr-only">Sensor readings in UTC</caption>
            <thead className="bg-stone-100 text-stone-700">
              <tr>
                {[
                  'Observed (UTC)',
                  'Device',
                  'Temperature (°C)',
                  'Humidity (%)',
                  'Soil moisture (%)',
                  'Light (lx)',
                ].map((heading) => (
                  <th
                    key={heading}
                    scope="col"
                    className="px-4 py-3 font-semibold"
                  >
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {readings.map((reading) => (
                <tr key={reading.id}>
                  <td className="px-4 py-3">
                    <time dateTime={reading.observedAt}>
                      {readingTime.format(new Date(reading.observedAt))}
                    </time>
                  </td>
                  <td className="px-4 py-3 font-medium">
                    {reading.device.name}
                  </td>
                  <td className="px-4 py-3">{reading.temperatureC}</td>
                  <td className="px-4 py-3">{reading.humidityPct}</td>
                  <td className="px-4 py-3">{reading.soilMoisturePct}</td>
                  <td className="px-4 py-3">
                    {reading.lightLux.toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-stone-600">No readings match these filters.</p>
      )}
      {(cursors.length > 0 || nextCursor) && (
        <nav
          aria-label="Reading pages"
          className="mt-4 flex items-center gap-3 text-sm"
        >
          <button
            className={inputClass}
            type="button"
            disabled={!cursors.length}
            onClick={() => setCursors((previous) => previous.slice(0, -1))}
          >
            Previous
          </button>
          <span>Page {cursors.length + 1}</span>
          <button
            className={inputClass}
            type="button"
            disabled={!nextCursor}
            onClick={() => {
              if (nextCursor)
                setCursors((previous) => [...previous, nextCursor]);
            }}
          >
            Next
          </button>
        </nav>
      )}
    </>
  );
}

function AnalyticsResults({
  endpoint,
  search,
  token,
}: {
  endpoint: string;
  search: string;
  token: string;
}) {
  const result = useApiQuery(
    `${endpoint}${ANALYTICS_SUFFIX}?${search}`,
    token,
    analyticsSchema,
  );
  if (!result) return <p role="status">Loading analytics…</p>;
  if (result.error !== undefined)
    return (
      <p role="alert" className="text-red-800">
        {result.error}
      </p>
    );
  if (!result.data.totalReadings)
    return <p className="text-stone-600">No readings match these filters.</p>;

  const unit: AnalyticsBucketUnit =
    new URLSearchParams(search).get('bucket') === 'hour' ? 'hour' : 'day';
  return (
    <>
      <p className="mb-4 text-sm font-semibold text-stone-800">
        Total readings{' '}
        <span className="ml-1">
          {result.data.totalReadings.toLocaleString()}
        </span>
      </p>
      <Suspense fallback={<p role="status">Loading charts…</p>}>
        <AnalyticsCharts buckets={result.data.buckets} unit={unit} />
      </Suspense>
    </>
  );
}

function getDefaultDays() {
  const now = Date.now();
  return {
    start: new Date(now - 6 * UTC_DAY_MS).toISOString().slice(0, 10),
    end: new Date(now).toISOString().slice(0, 10),
  };
}

function makeFilters(
  start: string,
  end: string,
  deviceId: string,
  bucket?: string,
) {
  const startTime = Date.parse(`${start}T00:00:00Z`);
  const endTime = Date.parse(`${end}T00:00:00Z`) + UTC_DAY_MS;
  if (!Number.isFinite(startTime) || !Number.isFinite(endTime))
    throw new Error('Enter both dates.');

  const filters = {
    from: new Date(startTime).toISOString(),
    to: new Date(endTime).toISOString(),
    ...(deviceId && { deviceId }),
    ...(bucket && { bucket }),
  };
  const validation = (
    bucket ? analyticsQuerySchema : sensorHistoryQuerySchema
  ).safeParse(filters);
  if (!validation.success) {
    throw new Error(
      validation.error.issues[0]?.message ?? 'Check the selected date range.',
    );
  }
  return new URLSearchParams(filters).toString();
}

export function SensorExplorer({
  mode,
  greenhouseId,
  token,
}: {
  mode: 'history' | 'analytics';
  greenhouseId: string;
  token: string;
}) {
  const ids = useId();
  const endpoint = `${GREENHOUSES_PATH}/${greenhouseId}`;
  const devices = useApiQuery(
    `${endpoint}${DEVICES_SUFFIX}`,
    token,
    managedDevicesSchema,
  );
  const [days] = useState(getDefaultDays);
  const [filters, setFilters] = useState(() => ({
    search: makeFilters(
      days.start,
      days.end,
      '',
      mode === 'analytics' ? 'day' : undefined,
    ),
    revision: 0,
  }));
  const [error, setError] = useState('');

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    try {
      const search = makeFilters(
        String(fields.get('start')),
        String(fields.get('end')),
        String(fields.get('device')),
        mode === 'analytics' ? String(fields.get('bucket')) : undefined,
      );
      setFilters((previous) => ({ search, revision: previous.revision + 1 }));
      setError('');
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : 'Check the selected filters.',
      );
    }
  }

  return (
    <section
      aria-label={mode === 'history' ? 'Sensor history' : 'Sensor analytics'}
    >
      <h2 className="mb-4 text-xl font-semibold">
        {mode === 'history' ? 'Sensor history' : 'Analytics'}
      </h2>
      <form
        onSubmit={apply}
        className="mb-6 flex flex-wrap items-end gap-3 rounded-xl border border-stone-200 bg-white p-4"
      >
        <label className="grid gap-1 text-sm font-medium">
          From (UTC)
          <input
            type="date"
            name="start"
            required
            defaultValue={days.start}
            className={inputClass}
          />
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Through (UTC)
          <input
            type="date"
            name="end"
            required
            defaultValue={days.end}
            className={inputClass}
          />
        </label>
        <div className="grid gap-1 text-sm font-medium">
          <label htmlFor={`${ids}-device`}>Device</label>
          <select id={`${ids}-device`} name="device" className={inputClass}>
            <option value="">All devices</option>
            {devices?.data?.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </div>
        {mode === 'analytics' && (
          <div className="grid gap-1 text-sm font-medium">
            <label htmlFor={`${ids}-bucket`}>Group by</label>
            <select
              id={`${ids}-bucket`}
              name="bucket"
              defaultValue="day"
              className={inputClass}
            >
              <option value="day">Day</option>
              <option value="hour">Hour</option>
            </select>
          </div>
        )}
        <button
          type="submit"
          className="rounded-md bg-emerald-900 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
        >
          Apply filters
        </button>
        {devices?.error && (
          <p role="alert" className="w-full text-sm text-red-800">
            Could not load device options.
          </p>
        )}
        {error && (
          <p role="alert" className="w-full text-sm text-red-800">
            {error}
          </p>
        )}
      </form>
      {mode === 'history' ? (
        <HistoryResults
          key={filters.revision}
          endpoint={endpoint}
          search={filters.search}
          token={token}
        />
      ) : (
        <AnalyticsResults
          key={filters.revision}
          endpoint={endpoint}
          search={filters.search}
          token={token}
        />
      )}
    </section>
  );
}
