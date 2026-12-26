import {
  GREENHOUSES_PATH,
  THRESHOLDS_SUFFIX,
  thresholdMetrics,
  thresholdRuleSchema,
  thresholdRulesSchema,
  thresholdSettingsSchema,
} from '@smartfarm/contracts';
import type { GreenhouseMembership, ThresholdRule } from '@smartfarm/contracts';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { requestApi } from '../../lib/api';
import { useApiQuery } from '../dashboard/use-api-query';

const inputClass =
  'w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-stone-900 disabled:bg-stone-100';

function ThresholdForm({
  rule,
  path,
  token,
  canManage,
}: {
  rule: ThresholdRule;
  path: string;
  token: string;
  canManage: boolean;
}) {
  const details = thresholdMetrics[rule.metric];
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<{
    error: boolean;
    message: string;
  }>();

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage || pending) return;
    const fields = new FormData(event.currentTarget);
    function optionalNumber(name: string) {
      const text = String(fields.get(name) ?? '').trim();
      return text === '' ? null : Number(text);
    }

    const body = thresholdSettingsSchema(rule.metric).safeParse({
      enabled: fields.has('enabled'),
      lowerBound: optionalNumber('lower'),
      upperBound: optionalNumber('upper'),
      breachSeconds: Number(fields.get('duration')),
      recoveryMargin: Number(fields.get('margin')),
    });
    if (!body.success) {
      setFeedback({
        error: true,
        message:
          body.error.issues[0]?.message ?? 'Check the threshold settings.',
      });
      return;
    }

    setPending(true);
    setFeedback(undefined);
    try {
      await requestApi(`${path}/${rule.metric}`, token, thresholdRuleSchema, {
        method: 'PUT',
        body: JSON.stringify(body.data),
      });
      setFeedback({ error: false, message: 'Threshold saved.' });
    } catch (failure) {
      setFeedback({
        error: true,
        message:
          failure instanceof Error
            ? failure.message
            : 'Could not save the threshold.',
      });
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      aria-label={`${details.name} threshold`}
      onSubmit={save}
      className="rounded-xl border border-stone-200 bg-white p-5"
    >
      <h3 className="font-semibold">{details.name}</h3>
      <fieldset disabled={!canManage || pending} className="mt-4 grid gap-4">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" name="enabled" defaultChecked={rule.enabled} />{' '}
          Enable alerts
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="grid gap-1 text-sm font-medium">
            Lower limit ({details.unit})
            <input
              className={inputClass}
              name="lower"
              type="number"
              step="any"
              min={details.min}
              max={details.max}
              defaultValue={rule.lowerBound ?? ''}
            />
          </label>
          <label className="grid gap-1 text-sm font-medium">
            Upper limit ({details.unit})
            <input
              className={inputClass}
              name="upper"
              type="number"
              step="any"
              min={details.min}
              max={details.max}
              defaultValue={rule.upperBound ?? ''}
            />
          </label>
          <label className="grid gap-1 text-sm font-medium">
            Breach duration (seconds)
            <input
              className={inputClass}
              name="duration"
              type="number"
              min={0}
              max={86400}
              required
              defaultValue={rule.breachSeconds}
            />
          </label>
          <label className="grid gap-1 text-sm font-medium">
            Recovery margin ({details.unit})
            <input
              className={inputClass}
              name="margin"
              type="number"
              step="any"
              min={0}
              max={1000000}
              required
              defaultValue={rule.recoveryMargin}
            />
          </label>
        </div>
        {canManage && (
          <button
            type="submit"
            className="justify-self-start rounded-md bg-emerald-900 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
          >
            {pending ? 'Saving…' : 'Save threshold'}
          </button>
        )}
      </fieldset>
      {feedback && (
        <p
          role={feedback.error ? 'alert' : 'status'}
          className={
            feedback.error
              ? 'mt-3 text-sm text-red-800'
              : 'mt-3 text-sm text-emerald-900'
          }
        >
          {feedback.message}
        </p>
      )}
    </form>
  );
}

export function ThresholdSettings({
  greenhouse,
  token,
}: {
  greenhouse: GreenhouseMembership;
  token: string;
}) {
  const path = `${GREENHOUSES_PATH}/${greenhouse.id}${THRESHOLDS_SUFFIX}`;
  const result = useApiQuery(path, token, thresholdRulesSchema);
  const canManage = greenhouse.role !== 'viewer';

  return (
    <section aria-label="Threshold settings">
      <h2 className="text-xl font-semibold">Threshold settings</h2>
      <p className="mt-2 mb-5 max-w-2xl text-sm text-stone-600">
        {canManage
          ? 'Set one or both limits. The recovery margin is how far a reading must move back inside a limit to resolve an alert. Changing a rule closes its active alerts and starts tracking again.'
          : 'Owners and operators can change these thresholds.'}
      </p>
      {!result && <p role="status">Loading thresholds…</p>}
      {result?.error && (
        <p role="alert" className="text-red-800">
          {result.error}
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        {result?.data?.map((rule) => (
          <ThresholdForm
            key={rule.metric}
            rule={rule}
            path={path}
            token={token}
            canManage={canManage}
          />
        ))}
      </div>
    </section>
  );
}
