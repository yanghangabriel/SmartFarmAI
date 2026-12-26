import {
  ALERTS_SUFFIX,
  GREENHOUSE_PATH,
  THRESHOLDS_SUFFIX,
  alertEventSchema,
  alertListSchema,
  alertStateSchema,
  sensorMetricSchema,
  thresholdRuleSchema,
  thresholdRulesSchema,
  thresholdSettingsSchema,
} from '@smartfarm/contracts';
import { Router, json } from 'express';
import { z } from 'zod';
import type { ApiEnv } from '../config/env.js';
import { createAuth } from '../middleware/auth.js';
import { ApiProblem } from '../middleware/errors.js';
import {
  readGreenhouseId,
  readMembership,
} from '../services/greenhouse-access.js';

const thresholdsPath = `${GREENHOUSE_PATH}${THRESHOLDS_SUFFIX}`;
const alertsPath = `${GREENHOUSE_PATH}${ALERTS_SUFFIX}`;
const thresholdColumns = [
  'metric',
  'enabled',
  'lowerBound:lower_bound',
  'upperBound:upper_bound',
  'breachSeconds:breach_seconds',
  'recoveryMargin:recovery_margin',
  'updatedAt:updated_at',
].join(',');
const alertColumns = [
  'id',
  'deviceId:device_id',
  'metric',
  'direction',
  'thresholdValue:threshold_value',
  'openingValue:opening_value',
  'breachedSince:breached_since',
  'openedAt:opened_at',
  'acknowledgedAt:acknowledged_at',
  'acknowledgedBy:acknowledged_by',
  'resolvedAt:resolved_at',
  'resolutionReason:resolution_reason',
].join(',');
const alertFilters = z
  .object({ state: alertStateSchema.default('active') })
  .strict();

export function createThresholdAlertsRouter(config: ApiEnv) {
  const router = Router();
  const authenticate = createAuth(config);

  router.get(thresholdsPath, async (request, response) => {
    const { supabase, userId } = await authenticate(request, response);
    const greenhouseId = readGreenhouseId(request.params.id);
    await readMembership(supabase, userId, greenhouseId);

    const { data, error } = await supabase
      .from('threshold_rules')
      .select(thresholdColumns)
      .eq('greenhouse_id', greenhouseId)
      .order('metric');
    if (error) throw error;
    response.json(thresholdRulesSchema.parse(data));
  });

  router.put(
    `${thresholdsPath}/:metric`,
    json({ limit: '4kb' }),
    async (request, response) => {
      const { supabase, userId } = await authenticate(request, response);
      const greenhouseId = readGreenhouseId(request.params.id);
      if ((await readMembership(supabase, userId, greenhouseId)) === 'viewer') {
        throw new ApiProblem(
          403,
          'FORBIDDEN',
          'Only owners and operators can change thresholds.',
        );
      }

      const metric = sensorMetricSchema.safeParse(request.params.metric);
      if (!metric.success)
        throw new ApiProblem(
          400,
          'BAD_REQUEST',
          'Choose a valid sensor metric.',
        );
      const settings = thresholdSettingsSchema(metric.data).safeParse(
        request.body,
      );
      if (!settings.success) {
        throw new ApiProblem(
          400,
          'BAD_REQUEST',
          settings.error.issues[0]?.message ?? 'Check the threshold settings.',
        );
      }

      const { enabled, lowerBound, upperBound, breachSeconds, recoveryMargin } =
        settings.data;
      const { data, error } = await supabase
        .from('threshold_rules')
        .update({
          enabled,
          lower_bound: lowerBound,
          upper_bound: upperBound,
          breach_seconds: breachSeconds,
          recovery_margin: recoveryMargin,
        })
        .eq('greenhouse_id', greenhouseId)
        .eq('metric', metric.data)
        .select(thresholdColumns)
        .maybeSingle();

      if (error?.code === '23514')
        throw new ApiProblem(
          400,
          'BAD_REQUEST',
          'Check the threshold limits and recovery margin.',
        );
      if (error) throw error;
      if (!data)
        throw new ApiProblem(404, 'NOT_FOUND', 'Threshold rule not found.');
      response.json(thresholdRuleSchema.parse(data));
    },
  );

  router.get(alertsPath, async (request, response) => {
    const { supabase, userId } = await authenticate(request, response);
    const greenhouseId = readGreenhouseId(request.params.id);
    await readMembership(supabase, userId, greenhouseId);
    const filters = alertFilters.safeParse(request.query);
    if (!filters.success)
      throw new ApiProblem(
        400,
        'BAD_REQUEST',
        'Filter for active or resolved alerts.',
      );

    const query = supabase
      .from('alert_events')
      .select(`${alertColumns},device:devices!inner(name)`)
      .eq('greenhouse_id', greenhouseId);
    const active = filters.data.state === 'active';
    const { data, error } = await (
      active
        ? query.is('resolved_at', null)
        : query.not('resolved_at', 'is', null)
    )
      .order(active ? 'opened_at' : 'resolved_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(100);

    if (error) throw error;
    response.json(alertListSchema.parse(data));
  });

  router.post(
    `${alertsPath}/:alertId/acknowledge`,
    async (request, response) => {
      const { supabase } = await authenticate(request, response);
      const greenhouseId = readGreenhouseId(request.params.id);
      const id = z.uuid().safeParse(request.params.alertId);
      if (!id.success)
        throw new ApiProblem(400, 'BAD_REQUEST', 'Invalid alert ID.');

      const { data, error } = await supabase
        .rpc('acknowledge_greenhouse_alert', {
          target_greenhouse: greenhouseId,
          target_alert: id.data,
        })
        .select(alertColumns)
        .single();
      if (error?.code === 'PT403')
        throw new ApiProblem(
          403,
          'FORBIDDEN',
          'Only owners and operators can acknowledge alerts.',
        );
      if (error?.code === 'PT404')
        throw new ApiProblem(
          404,
          'NOT_FOUND',
          'Alert or greenhouse not found.',
        );
      if (error?.code === 'PT409')
        throw new ApiProblem(
          409,
          'CONFLICT',
          'This alert has already resolved.',
        );
      if (error) throw error;
      response.json(alertEventSchema.parse(data));
    },
  );

  return router;
}
