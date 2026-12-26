import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  AnalyticsBucket,
  AnalyticsBucketUnit,
} from '@smartfarm/contracts';
import type { ReactNode } from 'react';

const metrics = [
  { key: 'avgTemperatureC', name: 'Temperature', unit: '°C' },
  { key: 'avgHumidityPct', name: 'Humidity', unit: '%' },
  { key: 'avgSoilMoisturePct', name: 'Soil moisture', unit: '%' },
  { key: 'avgLightLux', name: 'Light intensity', unit: 'lx' },
] as const;

export default function AnalyticsCharts({
  buckets,
  unit,
}: {
  buckets: AnalyticsBucket[];
  unit: AnalyticsBucketUnit;
}) {
  const tick = new Intl.DateTimeFormat(
    undefined,
    unit === 'hour'
      ? { month: 'short', day: 'numeric', hour: '2-digit', timeZone: 'UTC' }
      : { month: 'short', day: 'numeric', timeZone: 'UTC' },
  );
  const label = new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    ...(unit === 'hour' && { timeStyle: 'short' }),
    timeZone: 'UTC',
  });
  const formatTick = (value: string) => tick.format(new Date(value));
  const formatLabel = (value: ReactNode) =>
    typeof value === 'string' ? `${label.format(new Date(value))} UTC` : value;
  const dots =
    buckets.filter(({ readingCount }) => readingCount > 0).length <= 31;

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {metrics.map((metric) => (
        <figure
          key={metric.key}
          className="min-w-0 rounded-xl border border-stone-200 bg-white p-4"
        >
          <figcaption className="mb-3 text-sm font-semibold">
            Average {metric.name.toLowerCase()} ({metric.unit})
          </figcaption>
          <ResponsiveContainer width="100%" height={230} minWidth={0}>
            <LineChart
              data={buckets}
              margin={{ top: 10, right: 18, bottom: 6, left: 0 }}
            >
              <CartesianGrid stroke="#e7e5e4" vertical={false} />
              <XAxis
                dataKey="bucketStart"
                tickFormatter={formatTick}
                minTickGap={30}
                fontSize={11}
              />
              <YAxis width={48} fontSize={11} domain={['auto', 'auto']} />
              <Tooltip labelFormatter={formatLabel} />
              <Line
                dataKey={metric.key}
                name={metric.name}
                unit={metric.unit}
                stroke="#047857"
                strokeWidth={2}
                dot={dots}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </figure>
      ))}
      <figure className="min-w-0 rounded-xl border border-stone-200 bg-white p-4 lg:col-span-2">
        <figcaption className="mb-3 text-sm font-semibold">
          Readings per {unit}
        </figcaption>
        <ResponsiveContainer width="100%" height={230} minWidth={0}>
          <BarChart
            data={buckets}
            margin={{ top: 10, right: 18, bottom: 6, left: 0 }}
          >
            <CartesianGrid stroke="#e7e5e4" vertical={false} />
            <XAxis
              dataKey="bucketStart"
              tickFormatter={formatTick}
              minTickGap={30}
              fontSize={11}
            />
            <YAxis width={48} fontSize={11} allowDecimals={false} />
            <Tooltip labelFormatter={formatLabel} />
            <Bar
              dataKey="readingCount"
              name="Readings"
              fill="#047857"
              isAnimationActive={false}
            />
          </BarChart>
        </ResponsiveContainer>
      </figure>
    </div>
  );
}
