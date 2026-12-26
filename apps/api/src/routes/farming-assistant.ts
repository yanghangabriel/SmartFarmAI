import {
  ANALYSES_SUFFIX,
  GREENHOUSE_PATH,
  MIN_ANALYSIS_HOURS,
  MIN_ANALYSIS_READINGS,
  UTC_DAY_MS,
  analysisHistorySchema,
  analysisResultSchema,
  savedAnalysisSchema,
  sensorMetricSchema,
} from '@smartfarm/contracts';
import type { AnalysisEvidence } from '@smartfarm/contracts';
import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Router } from 'express';
import { z } from 'zod';
import type { ApiEnv } from '../config/env.js';
import { createAuth } from '../middleware/auth.js';
import { ApiProblem } from '../middleware/errors.js';
import { loadAnalyticsBuckets } from '../services/analytics.js';
import {
  readGreenhouseId,
  readMembership,
} from '../services/greenhouse-access.js';
import { createOpenAiProvider } from '../services/openai-analysis.js';
import type { AnalysisProvider } from '../services/openai-analysis.js';

const path = `${GREENHOUSE_PATH}${ANALYSES_SUFFIX}`;
const historyColumns =
  'id,windowStart:window_start,windowEnd:window_end,readingCount:reading_count,occupiedHours:occupied_hours,createdAt:created_at,model,report';
const thresholds = z.array(
  z.object({
    metric: sensorMetricSchema,
    lowerBound: z.number().nullable(),
    upperBound: z.number().nullable(),
    breachSeconds: z.number().int().nonnegative(),
  }),
);

async function loadAnalysisInput(client: SupabaseClient, greenhouseId: string) {
  const now = Date.now();
  const windowStart = new Date(now - UTC_DAY_MS).toISOString();
  const windowEnd = new Date(now).toISOString();
  const buckets = await loadAnalyticsBuckets(client, greenhouseId, {
    from: windowStart,
    to: windowEnd,
    bucket: 'hour',
  });
  const occupied = buckets.filter((bucket) => bucket.readingCount > 0);
  const coverage = {
    windowStart,
    windowEnd,
    readingCount: occupied.reduce(
      (total, bucket) => total + bucket.readingCount,
      0,
    ),
    occupiedHours: occupied.length,
  };
  return { coverage, occupied };
}

export function createFarmingAssistantRouter(
  config: ApiEnv,
  provided?: AnalysisProvider,
) {
  const router = Router();
  const authenticate = createAuth(config);
  const provider =
    provided ??
    (config.OPENAI_API_KEY && config.OPENAI_MODEL
      ? createOpenAiProvider({
          apiKey: config.OPENAI_API_KEY,
          model: config.OPENAI_MODEL,
          timeout: config.OPENAI_TIMEOUT_MS,
        })
      : undefined);
  const writer =
    config.SUPABASE_URL && config.SUPABASE_SECRET_KEY
      ? createClient(config.SUPABASE_URL, config.SUPABASE_SECRET_KEY, {
          auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false,
          },
        })
      : undefined;

  router.get(path, async (request, response) => {
    const { supabase, userId } = await authenticate(request, response);
    const greenhouseId = readGreenhouseId(request.params.id);
    await readMembership(supabase, userId, greenhouseId);

    const { data, error } = await supabase
      .from('ai_analyses')
      .select(historyColumns)
      .eq('greenhouse_id', greenhouseId)
      .eq('status', 'completed')
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(20);
    if (error) throw error;
    response.json(analysisHistorySchema.parse(data));
  });

  router.post(path, async (request, response) => {
    const { supabase, userId } = await authenticate(request, response);
    const greenhouseId = readGreenhouseId(request.params.id);
    if ((await readMembership(supabase, userId, greenhouseId)) === 'viewer') {
      throw new ApiProblem(
        403,
        'FORBIDDEN',
        'Only owners and operators can run analyses.',
      );
    }

    const { coverage, occupied } = await loadAnalysisInput(
      supabase,
      greenhouseId,
    );
    if (
      coverage.readingCount < MIN_ANALYSIS_READINGS ||
      coverage.occupiedHours < MIN_ANALYSIS_HOURS
    ) {
      response.json(
        analysisResultSchema.parse({
          status: 'insufficient_data',
          ...coverage,
        }),
      );
      return;
    }

    if (!provider || !writer) {
      throw new ApiProblem(
        503,
        'SERVICE_UNAVAILABLE',
        'The AI assistant is not configured on this server.',
      );
    }

    const { data: rules, error: rulesError } = await supabase
      .from('threshold_rules')
      .select(
        'metric,lowerBound:lower_bound,upperBound:upper_bound,breachSeconds:breach_seconds',
      )
      .eq('greenhouse_id', greenhouseId)
      .eq('enabled', true)
      .order('metric');
    if (rulesError) throw rulesError;

    const evidence: AnalysisEvidence[] = [
      ...occupied.map((item, index) => ({
        id: `R${index + 1}`,
        kind: 'readings' as const,
        hour: item.bucketStart,
        count: item.readingCount,
        temperatureC: z.number().parse(item.avgTemperatureC),
        humidityPct: z.number().parse(item.avgHumidityPct),
        soilMoisturePct: z.number().parse(item.avgSoilMoisturePct),
        lightLux: z.number().parse(item.avgLightLux),
      })),
      ...thresholds.parse(rules).map((rule, index) => ({
        id: `T${index + 1}`,
        kind: 'threshold' as const,
        ...rule,
      })),
    ];

    const { data: reservation, error: reservationError } = await writer.rpc(
      'reserve_ai_analysis',
      {
        target_greenhouse: greenhouseId,
        actor: userId,
        start_at: coverage.windowStart,
        end_at: coverage.windowEnd,
        sample_count: coverage.readingCount,
        sampled_hours: coverage.occupiedHours,
        requested_model: provider.model,
      },
    );
    if (reservationError?.code === 'PT429') {
      throw new ApiProblem(
        429,
        'RATE_LIMITED',
        'This greenhouse can run one analysis every 30 seconds and up to five per hour.',
      );
    }
    if (reservationError?.code === 'PT403')
      throw new ApiProblem(403, 'FORBIDDEN', 'Analysis access was revoked.');
    if (reservationError?.code === 'PT404')
      throw new ApiProblem(404, 'NOT_FOUND', 'Greenhouse not found.');
    if (reservationError) throw reservationError;
    const id = z.uuid().parse(reservation);

    try {
      const { model, report } = await provider.analyze({
        ...coverage,
        evidence,
      });
      const { data, error } = await writer
        .from('ai_analyses')
        .update({ status: 'completed', model, report })
        .eq('id', id)
        .eq('status', 'pending')
        .select(historyColumns)
        .single();
      if (error) throw error;
      response.status(201).json(
        analysisResultSchema.parse({
          status: 'completed',
          analysis: savedAnalysisSchema.parse(data),
        }),
      );
    } catch (error) {
      const { error: statusError } = await writer
        .from('ai_analyses')
        .update({ status: 'failed' })
        .eq('id', id)
        .eq('status', 'pending');
      if (statusError)
        console.error('Could not finalize analysis status', {
          id,
          code: statusError.code,
        });
      throw error;
    }
  });

  return router;
}
