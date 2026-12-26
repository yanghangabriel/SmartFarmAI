import {
  ANALYSES_SUFFIX,
  GREENHOUSES_PATH,
  MIN_ANALYSIS_HOURS,
  MIN_ANALYSIS_READINGS,
  analysisHistorySchema,
  analysisResultSchema,
  thresholdMetrics,
} from '@smartfarm/contracts';
import type {
  AnalysisEvidence,
  AnalysisResult,
  GreenhouseMembership,
  SavedAnalysis,
} from '@smartfarm/contracts';
import { useState } from 'react';
import { requestApi } from '../../lib/api';
import { useApiQuery } from '../dashboard/use-api-query';

const times = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});
const numbers = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const date = (value: string) => times.format(new Date(value));

function Evidence({ item }: { item: AnalysisEvidence }) {
  if (item.kind === 'threshold') {
    const metric = thresholdMetrics[item.metric];
    const range = [
      item.lowerBound === null
        ? ''
        : `lower ${numbers.format(item.lowerBound)} ${metric.unit}`,
      item.upperBound === null
        ? ''
        : `upper ${numbers.format(item.upperBound)} ${metric.unit}`,
    ]
      .filter(Boolean)
      .join(' · ');
    return (
      <li>
        {metric.name} threshold · {range} · {item.breachSeconds}s breach
        duration
      </li>
    );
  }

  return (
    <li>
      Hour beginning <time dateTime={item.hour}>{date(item.hour)}</time> ·{' '}
      {item.count.toLocaleString()} readings
      <span className="block text-stone-600">
        {numbers.format(item.temperatureC)} °C ·{' '}
        {numbers.format(item.humidityPct)}% humidity ·{' '}
        {numbers.format(item.soilMoisturePct)}% soil moisture ·{' '}
        {numbers.format(item.lightLux)} lx
      </span>
    </li>
  );
}

function Report({ analysis }: { analysis: SavedAnalysis }) {
  const evidence = new Map(
    analysis.report.evidence.map((item) => [item.id, item]),
  );
  return (
    <section
      aria-label="Analysis report"
      className="rounded-xl border border-stone-200 bg-white p-5"
    >
      <h3 className="font-semibold">Recommendations</h3>
      <p className="mt-2 text-sm text-stone-600">
        {date(analysis.windowStart)} to {date(analysis.windowEnd)} ·{' '}
        {analysis.readingCount.toLocaleString()} readings across{' '}
        {analysis.occupiedHours} hourly buckets
      </p>
      <p className="mt-1 text-xs text-stone-600">Model {analysis.model}</p>
      {analysis.report.recommendations.length === 0 && (
        <p className="mt-4 text-sm">
          No recommendations were supported by this window.
        </p>
      )}
      <div className="mt-4 grid gap-4">
        {analysis.report.recommendations.map((recommendation, index) => (
          <article
            key={`${index}-${recommendation.title}`}
            className="rounded-lg border border-stone-200 p-4"
          >
            <h4 className="font-semibold text-emerald-950">
              {recommendation.title}
            </h4>
            <p className="mt-2 text-sm text-stone-800">
              {recommendation.action}
            </p>
            <h5 className="mt-3 text-xs font-semibold text-stone-700">
              Supporting evidence
            </h5>
            <ul className="mt-1 list-disc space-y-1 pl-4 text-sm">
              {recommendation.evidenceIds.map((id) => {
                const item = evidence.get(id);
                return item && <Evidence key={item.id} item={item} />;
              })}
            </ul>
          </article>
        ))}
      </div>
      <h4 className="mt-5 text-sm font-semibold">Limitations</h4>
      <ul className="mt-1 list-disc space-y-1 pl-4 text-sm text-stone-600">
        {analysis.report.limitations.map((item, index) => (
          <li key={`${index}-${item}`}>{item}</li>
        ))}
      </ul>
    </section>
  );
}

export function FarmingAssistant({
  greenhouse,
  token,
}: {
  greenhouse: GreenhouseMembership;
  token: string;
}) {
  const [selected, setSelected] = useState<SavedAnalysis>();
  const [sparse, setSparse] =
    useState<Extract<AnalysisResult, { status: 'insufficient_data' }>>();
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [revision, setRevision] = useState(0);
  const path = `${GREENHOUSES_PATH}/${greenhouse.id}${ANALYSES_SUFFIX}`;
  const history = useApiQuery(
    path,
    token,
    analysisHistorySchema,
    undefined,
    revision,
  );

  async function analyze() {
    if (pending) return;
    setPending(true);
    setSparse(undefined);
    setError('');
    try {
      const result = await requestApi(path, token, analysisResultSchema, {
        method: 'POST',
        signal: AbortSignal.timeout(40_000),
      });
      if (result.status === 'insufficient_data') {
        setSelected(undefined);
        setSparse(result);
      } else {
        setSelected(result.analysis);
        setRevision((previous) => previous + 1);
      }
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : 'The analysis could not be completed.',
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-label="AI Farming Assistant">
      <h2 className="text-xl font-semibold">AI Farming Assistant</h2>
      <p className="mt-2 text-sm text-stone-600">
        Review advisory recommendations based on the last 24 hours of greenhouse
        readings.
      </p>
      {greenhouse.role !== 'viewer' ? (
        <button
          type="button"
          disabled={pending}
          onClick={() => void analyze()}
          className="mt-4 rounded-md bg-emerald-900 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
        >
          {pending ? 'Analyzing…' : 'Run analysis'}
        </button>
      ) : (
        <p className="mt-3 text-sm text-stone-600">
          Owners and operators can run a new analysis.
        </p>
      )}
      {pending && (
        <p role="status" className="mt-3 text-sm text-stone-600">
          Analyzing greenhouse observations…
        </p>
      )}
      {error && (
        <p role="alert" className="mt-4 text-sm text-red-800">
          {error}
        </p>
      )}
      {sparse && (
        <div
          role="status"
          className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950"
        >
          <p className="font-semibold">More sensor data is needed.</p>
          <p className="mt-1">
            Found {sparse.readingCount} readings across {sparse.occupiedHours}{' '}
            hourly buckets. An analysis needs at least {MIN_ANALYSIS_READINGS}{' '}
            readings across {MIN_ANALYSIS_HOURS} different hourly buckets in the
            last 24 hours.
          </p>
        </div>
      )}
      <div
        className={
          selected
            ? 'mt-6 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_17rem]'
            : 'mt-6'
        }
      >
        {selected && <Report analysis={selected} />}
        <aside className="rounded-xl border border-stone-200 bg-white p-4">
          <h3 className="font-semibold">Analysis history</h3>
          {!history && (
            <p role="status" className="mt-2 text-sm text-stone-600">
              Loading history…
            </p>
          )}
          {history?.error && (
            <p role="alert" className="mt-2 text-sm text-red-800">
              {history.error}
            </p>
          )}
          {history?.data?.length === 0 && (
            <p className="mt-2 text-sm text-stone-600">
              No analyses saved yet.
            </p>
          )}
          <ul className="mt-2 grid gap-1">
            {history?.data?.map((analysis) => (
              <li key={analysis.id}>
                <button
                  type="button"
                  aria-pressed={selected?.id === analysis.id}
                  className="w-full rounded-md px-2 py-2 text-left text-sm hover:bg-stone-100 aria-pressed:bg-emerald-100"
                  onClick={() => {
                    setSelected(analysis);
                    setSparse(undefined);
                    setError('');
                  }}
                >
                  <time dateTime={analysis.createdAt}>
                    {date(analysis.createdAt)}
                  </time>
                  <span className="block text-xs text-stone-600">
                    {analysis.readingCount.toLocaleString()} readings
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </section>
  );
}
