import { lazy, Suspense, useState } from 'react';
import type { AnalyticsBucket } from '@smartfarm/contracts';

const AnalyticsCharts = lazy(() => import('../analytics/analytics-charts'));
const source = 'https://github.com/yanghangabriel/SmartFarmAI';
const views = [
  ['overview', 'Overview'],
  ['trends', 'Trends'],
  ['alerts', 'Alerts'],
  ['assistant', 'AI example'],
] as const;

const history: AnalyticsBucket[] = [24, 25, 26, 28, 34, 27].map(
  (temperature, index) => ({
    bucketStart: new Date(Date.UTC(2025, 0, 15, 8 + index)).toISOString(),
    readingCount: 12,
    avgTemperatureC: temperature,
    avgHumidityPct: [68, 66, 64, 62, 57, 63][index] ?? 63,
    avgSoilMoisturePct: [44, 43, 42, 41, 39, 40][index] ?? 40,
    avgLightLux: [3800, 7200, 11400, 13900, 15500, 12840][index] ?? 12840,
  }),
);

const primary =
  'rounded-md bg-emerald-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-900';
const secondary =
  'rounded-md border border-stone-300 bg-white px-4 py-2.5 text-sm font-semibold text-emerald-950 hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-900';
const card = 'rounded-xl border border-stone-200 bg-white p-5';

export function PortfolioDemo() {
  const [view, setView] = useState<(typeof views)[number][0]>('overview');
  const [scenario, setScenario] = useState<
    'baseline' | 'breach' | 'acknowledged' | 'recovered'
  >('baseline');
  const [showReport, setShowReport] = useState(false);
  const warm = scenario === 'breach' || scenario === 'acknowledged';
  const temperature = warm ? 34 : scenario === 'recovered' ? 27 : 24.6;
  const state = {
    baseline: 'Within range',
    breach: 'Needs acknowledgment',
    acknowledged: 'Acknowledged',
    recovered: 'Resolved',
  }[scenario];

  function nextReading() {
    if (scenario === 'baseline') setScenario('breach');
    else if (scenario === 'recovered') setScenario('baseline');
    else setScenario('recovered');
  }

  return (
    <div className="min-h-dvh bg-stone-50 text-stone-900">
      <header className="bg-emerald-950 text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-5 sm:px-10">
          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="grid size-9 place-items-center rounded-lg bg-lime-200 text-base font-bold text-emerald-950"
            >
              SF
            </span>
            <span className="text-lg font-semibold tracking-tight">
              SmartFarm AI
            </span>
          </div>
          <a
            className="rounded-md border border-emerald-700 px-3 py-2 text-sm font-medium hover:bg-emerald-900"
            href={source}
          >
            View source
          </a>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-5 pt-10 pb-12 sm:px-10 sm:pt-14">
        <div className="flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="mb-2 text-sm font-semibold text-emerald-800">
              Interactive portfolio demo
            </p>
            <h1 className="text-3xl font-semibold tracking-tight text-emerald-950 sm:text-5xl">
              Greenhouse monitoring
            </h1>
            <p className="mt-3 max-w-lg text-sm text-stone-600">
              Explore sample sensor readings, simulate an alert, and review an
              example AI analysis.
            </p>
          </div>
          <span className="rounded-full bg-emerald-100 px-3 py-1.5 text-xs font-semibold text-emerald-900">
            Simulated data
          </span>
        </div>
        <nav
          aria-label="Showcase views"
          className="mt-8 mb-6 flex flex-wrap gap-1 border-b border-stone-200"
        >
          {views.map(([id, name]) => (
            <button
              key={id}
              type="button"
              aria-pressed={view === id}
              onClick={() => setView(id)}
              className="rounded-t-md border-b-2 border-transparent px-3 py-2.5 text-sm font-semibold text-stone-600 hover:bg-stone-100 aria-pressed:border-emerald-800 aria-pressed:text-emerald-950 sm:px-5"
            >
              {name}
            </button>
          ))}
        </nav>
        {view === 'overview' && (
          <>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-xl font-semibold">North Greenhouse</h2>
              <p className="text-xs font-medium text-stone-600">
                Example greenhouse · 1 sensor
              </p>
            </div>
            <dl
              aria-label="Sample readings"
              className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4"
            >
              {[
                ['Temperature', `${temperature} °C`, warm],
                ['Humidity', warm ? '57%' : '68%', false],
                ['Soil moisture', '41%', false],
                ['Light intensity', '12,840 lx', false],
              ].map(([label, value, attention]) => (
                <div
                  key={String(label)}
                  className={`${card} ${attention ? 'border-amber-300 bg-amber-50' : ''}`}
                >
                  <dt className="text-sm font-medium text-stone-600">
                    {label}
                  </dt>
                  <dd className="mt-2 text-2xl font-semibold tracking-tight tabular-nums text-emerald-950 sm:text-3xl">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
            <div className="mt-5 grid gap-4 lg:grid-cols-[1.4fr_1fr]">
              <section className={card}>
                <h3 className="font-semibold">Temperature scenario</h3>
                <p className="mt-2 text-sm text-stone-600">
                  The demo upper limit is 30 °C. Run an example heat event and
                  follow the alert through recovery.
                </p>
                <p role="status" className="mt-4 font-medium text-emerald-950">
                  {state}
                </p>
                <div className="mt-4 flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={nextReading}
                    className={primary}
                  >
                    {scenario === 'baseline'
                      ? 'Simulate heat event'
                      : scenario === 'recovered'
                        ? 'Reset scenario'
                        : 'Simulate recovery'}
                  </button>
                  {scenario !== 'baseline' && (
                    <button
                      type="button"
                      onClick={() => setView('alerts')}
                      className={secondary}
                    >
                      View alert
                    </button>
                  )}
                </div>
              </section>
              <section className={card}>
                <h3 className="font-semibold">Greenhouse sensor</h3>
                <dl className="mt-4 grid gap-3 text-sm">
                  <div className="flex justify-between gap-3">
                    <dt className="text-stone-600">Device identity</dt>
                    <dd className="font-mono">north-demo-01</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-stone-600">Device status</dt>
                    <dd className="font-medium text-emerald-800">
                      Online (simulated)
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-stone-600">Telemetry protocol</dt>
                    <dd className="font-medium">MQTT</dd>
                  </div>
                </dl>
              </section>
            </div>
          </>
        )}
        {view === 'trends' && (
          <section aria-label="Sample trends">
            <h2 className="mb-1 text-xl font-semibold">Sensor trends</h2>
            <p className="mb-4 text-sm text-stone-600">
              72 sample readings across six hourly buckets.
            </p>
            <Suspense fallback={<p role="status">Loading charts…</p>}>
              <AnalyticsCharts buckets={history} unit="hour" />
            </Suspense>
          </section>
        )}
        {view === 'alerts' && (
          <section className={card} aria-label="Simulated alerts">
            <h2 className="text-xl font-semibold">Alerts</h2>
            {scenario === 'baseline' ? (
              <>
                <p className="mt-2 mb-4 text-sm text-stone-600">
                  No alerts in this scenario yet.
                </p>
                <button type="button" onClick={nextReading} className={primary}>
                  Simulate heat event
                </button>
              </>
            ) : (
              <article className="mt-4 rounded-lg border border-stone-200 bg-stone-50 p-4">
                <h3 className="font-semibold">Temperature above limit</h3>
                <p className="mt-2 text-sm text-stone-600">
                  The simulated sensor reached 34 °C, above the 30 °C limit.
                </p>
                <p
                  role="status"
                  className="mt-2 text-sm font-semibold text-emerald-950"
                >
                  {state}
                </p>
                {scenario === 'recovered' && (
                  <p className="mt-2 text-sm text-stone-600">
                    Resolved when the sample temperature reached 27 °C.
                  </p>
                )}
                <div className="mt-4 flex flex-wrap gap-3">
                  {scenario === 'breach' && (
                    <button
                      type="button"
                      className={primary}
                      onClick={() => setScenario('acknowledged')}
                    >
                      Acknowledge alert
                    </button>
                  )}
                  <button
                    type="button"
                    className={secondary}
                    onClick={nextReading}
                  >
                    {scenario === 'recovered'
                      ? 'Reset scenario'
                      : 'Simulate recovery'}
                  </button>
                </div>
              </article>
            )}
          </section>
        )}
        {view === 'assistant' && (
          <section className={card} aria-label="Example AI analysis">
            <h2 className="text-xl font-semibold">AI Farming Assistant</h2>
            <p className="mt-2 text-sm text-stone-600">
              This showcase loads a saved example report. It makes no AI API
              calls.
            </p>
            {!showReport ? (
              <button
                type="button"
                className={`mt-4 ${primary}`}
                onClick={() => setShowReport(true)}
              >
                View example report
              </button>
            ) : (
              <article className="mt-4 rounded-lg border border-stone-200 bg-stone-50 p-4">
                <h3 className="font-semibold">
                  Check ventilation during the warmest hour
                </h3>
                <p className="mt-2 text-sm text-stone-700">
                  Inspect vent operation and compare the sensor with a nearby
                  thermometer before adjusting the greenhouse settings.
                </p>
                <h4 className="mt-4 text-sm font-semibold">
                  Supporting evidence
                </h4>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-stone-700">
                  <li>
                    At 12:00 UTC, the sample hourly average was 34 °C across 12
                    readings.
                  </li>
                  <li>The example greenhouse upper threshold is 30 °C.</li>
                </ul>
                <p className="mt-4 text-sm text-stone-600">
                  Hourly averages do not establish why the temperature rose.
                </p>
              </article>
            )}
          </section>
        )}
        <footer className="mt-9 border-t border-stone-200 pt-4 text-xs text-stone-600">
          The full-stack source uses React, Express, Supabase, MQTT, and OpenAI.
        </footer>
      </main>
    </div>
  );
}
