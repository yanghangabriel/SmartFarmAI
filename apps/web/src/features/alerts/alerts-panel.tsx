import {
  ALERTS_SUFFIX,
  GREENHOUSES_PATH,
  alertEventSchema,
  alertListSchema,
  thresholdMetrics,
} from '@smartfarm/contracts';
import type { AlertState, GreenhouseMembership } from '@smartfarm/contracts';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useCallback, useState } from 'react';
import { requestApi } from '../../lib/api';
import { watchRealtime } from '../../lib/watch-realtime';
import { useApiQuery } from '../dashboard/use-api-query';

const alertTime = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});

export function AlertsPanel({
  greenhouse,
  client,
  token,
}: {
  greenhouse: GreenhouseMembership;
  client: SupabaseClient;
  token: string;
}) {
  const [state, setState] = useState<AlertState>('active');
  const [revision, setRevision] = useState(0);
  const [pending, setPending] = useState<string>();
  const [feedback, setFeedback] = useState<{
    error: boolean;
    message: string;
  }>();
  const [live, setLive] = useState(false);
  const path = `${GREENHOUSES_PATH}/${greenhouse.id}${ALERTS_SUFFIX}`;
  const watch = useCallback(
    (refresh: () => void) =>
      watchRealtime(
        client,
        `alerts:${greenhouse.id}`,
        refresh,
        (channel, invalidate) => {
          const filter = `greenhouse_id=eq.${greenhouse.id}`;
          channel
            .on(
              'postgres_changes',
              {
                event: 'INSERT',
                schema: 'public',
                table: 'alert_events',
                filter,
              },
              invalidate,
            )
            .on(
              'postgres_changes',
              {
                event: 'UPDATE',
                schema: 'public',
                table: 'alert_events',
                filter,
              },
              invalidate,
            );
        },
        setLive,
      ),
    [client, greenhouse.id],
  );
  const result = useApiQuery(
    `${path}?state=${state}`,
    token,
    alertListSchema,
    watch,
    revision,
  );

  async function acknowledge(id: string) {
    setPending(id);
    setFeedback(undefined);
    try {
      await requestApi(`${path}/${id}/acknowledge`, token, alertEventSchema, {
        method: 'POST',
      });
      setFeedback({ error: false, message: 'Alert acknowledged.' });
    } catch (failure) {
      setFeedback({
        error: true,
        message:
          failure instanceof Error
            ? failure.message
            : 'Could not acknowledge the alert.',
      });
    } finally {
      setPending(undefined);
      setRevision((value) => value + 1);
    }
  }

  return (
    <section aria-label="Greenhouse alerts">
      <h2 className="text-xl font-semibold">Alerts</h2>
      <p className="mt-2 text-sm text-stone-600" role="status">
        {live
          ? 'Live alert updates connected'
          : 'Checking for alert updates periodically'}
      </p>
      <div aria-label="Alert status" role="group" className="my-4 flex gap-2">
        {(['active', 'resolved'] as const).map((filter) => (
          <button
            key={filter}
            type="button"
            aria-pressed={state === filter}
            onClick={() => setState(filter)}
            className="rounded-md border border-stone-200 bg-white px-3 py-2 text-sm font-medium aria-pressed:bg-emerald-900 aria-pressed:text-white"
          >
            {filter === 'active' ? 'Active' : 'Resolved'}
          </button>
        ))}
      </div>
      {feedback && (
        <p
          role={feedback.error ? 'alert' : 'status'}
          className={
            feedback.error
              ? 'mb-3 text-sm text-red-800'
              : 'mb-3 text-sm text-emerald-900'
          }
        >
          {feedback.message}
        </p>
      )}
      {!result && <p role="status">Loading alerts…</p>}
      {result?.error && (
        <p role="alert" className="text-red-800">
          {result.error}
        </p>
      )}
      {result?.data?.length === 0 && (
        <p className="text-stone-600">No {state} alerts.</p>
      )}
      <ul className="grid gap-3">
        {result?.data?.map((alert) => {
          const metric = thresholdMetrics[alert.metric];
          const title = `${metric.name} ${alert.direction === 'high' ? 'above' : 'below'} limit`;
          return (
            <li
              key={alert.id}
              className="rounded-xl border border-stone-200 bg-white p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="font-semibold">{title}</h3>
                  <p className="mt-1 text-sm text-stone-600">
                    {alert.device.name} · {alert.openingValue.toLocaleString()}{' '}
                    {metric.unit} at opening · Limit{' '}
                    {alert.thresholdValue.toLocaleString()} {metric.unit}
                  </p>
                </div>
                <span
                  className={
                    alert.resolvedAt
                      ? 'rounded-full bg-stone-100 px-3 py-1 text-xs font-medium text-stone-700'
                      : 'rounded-full bg-amber-100 px-3 py-1 text-xs font-medium text-amber-950'
                  }
                >
                  {alert.resolvedAt
                    ? 'Resolved'
                    : alert.acknowledgedAt
                      ? 'Acknowledged'
                      : 'Needs acknowledgment'}
                </span>
              </div>
              <p className="mt-3 text-sm text-stone-600">
                Opened{' '}
                <time dateTime={alert.openedAt}>
                  {alertTime.format(new Date(alert.openedAt))}
                </time>
                {alert.acknowledgedAt && (
                  <>
                    {' '}
                    · Acknowledged{' '}
                    <time dateTime={alert.acknowledgedAt}>
                      {alertTime.format(new Date(alert.acknowledgedAt))}
                    </time>
                  </>
                )}
                {alert.resolvedAt && (
                  <>
                    {' '}
                    · Resolved{' '}
                    <time dateTime={alert.resolvedAt}>
                      {alertTime.format(new Date(alert.resolvedAt))}
                    </time>
                  </>
                )}
                {alert.resolutionReason === 'rule_changed' &&
                  ' · Threshold updated'}
              </p>
              {greenhouse.role !== 'viewer' &&
                !alert.resolvedAt &&
                !alert.acknowledgedAt && (
                  <button
                    type="button"
                    onClick={() => void acknowledge(alert.id)}
                    disabled={pending !== undefined}
                    className="mt-4 rounded-md border border-emerald-800 px-3 py-2 text-sm font-medium text-emerald-900 hover:bg-emerald-50 disabled:opacity-60"
                  >
                    {pending === alert.id ? 'Acknowledging…' : 'Acknowledge'}
                  </button>
                )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
