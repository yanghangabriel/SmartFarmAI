import OpenAI, { APIConnectionTimeoutError, APIError } from 'openai';
import { zodTextFormat } from 'openai/helpers/zod';
import { z } from 'zod';
import { farmingReportSchema } from '@smartfarm/contracts';
import type { AnalysisEvidence, FarmingReport } from '@smartfarm/contracts';
import { ApiProblem } from '../middleware/errors.js';

const modelOutput = z.object({
  recommendations: z.array(
    z.object({
      title: z.string(),
      action: z.string(),
      evidenceIds: z.array(z.string()),
    }),
  ),
  limitations: z.array(z.string()),
});

const instructions = [
  'You are a greenhouse-monitoring assistant. Use only the supplied evidence and suggest advisory checks or conservative actions for a human operator.',
  'Each recommendation must cite at least one hourly observation ID and may cite a configured threshold ID. Return at most four recommendations with concise titles and distinct actions. Do not invent measurements, devices, crop targets, weather, causes, or sensor diagnoses.',
  'An hourly average does not prove a sustained breach or confirm that an alert fired. Missing hours are unknown. Avoid numeric treatment doses and instructions to actuate equipment. Return an empty recommendation list if no grounded action is warranted.',
  'Return at most three brief limitations grounded in coverage or the supplied data. Crop and growth stage are unavailable. Cite at most four evidence IDs per recommendation.',
].join(' ');

export type AnalysisInput = {
  windowStart: string;
  windowEnd: string;
  readingCount: number;
  occupiedHours: number;
  evidence: AnalysisEvidence[];
};
export type AnalysisProvider = {
  model: string;
  analyze(
    input: AnalysisInput,
  ): Promise<{ model: string; report: FarmingReport }>;
};

export function createOpenAiProvider(options: {
  apiKey: string;
  model: string;
  timeout: number;
  fetch?: typeof fetch;
}): AnalysisProvider {
  const client = new OpenAI({
    apiKey: options.apiKey,
    baseURL: 'https://api.openai.com/v1',
    maxRetries: 0,
    timeout: options.timeout,
    fetch: options.fetch,
  });

  return {
    model: options.model,
    async analyze(input) {
      const deadline = AbortSignal.timeout(options.timeout);
      try {
        const result = await client.responses.parse(
          {
            model: options.model,
            instructions,
            input: JSON.stringify(input),
            text: {
              format: zodTextFormat(modelOutput, 'greenhouse_recommendations'),
            },
            max_output_tokens: 2200,
            store: false,
          },
          { signal: deadline },
        );

        if (result.status !== 'completed' || !result.output_parsed) {
          throw new Error('Incomplete or refused analysis');
        }

        const output = result.output_parsed;
        const byId = new Map(input.evidence.map((item) => [item.id, item]));
        const cited = new Set<string>();
        for (const recommendation of output.recommendations) {
          if (
            new Set(recommendation.evidenceIds).size !==
              recommendation.evidenceIds.length ||
            !recommendation.evidenceIds.some(
              (id) => byId.get(id)?.kind === 'readings',
            )
          ) {
            throw new Error(
              'Recommendations require distinct citations and a sensor observation',
            );
          }
          for (const id of recommendation.evidenceIds) {
            if (!byId.has(id))
              throw new Error('Analysis cited unknown evidence');
            cited.add(id);
          }
        }

        const report = farmingReportSchema.parse({
          recommendations: output.recommendations,
          limitations: [
            ...output.limitations,
            'Crop and growth-stage information was unavailable.',
          ],
          evidence: input.evidence.filter((item) => cited.has(item.id)),
        });
        return { model: z.string().min(1).parse(result.model), report };
      } catch (error) {
        if (deadline.aborted || error instanceof APIConnectionTimeoutError) {
          throw new ApiProblem(
            504,
            'PROVIDER_TIMEOUT',
            'The AI service timed out. Try again in a moment.',
          );
        }

        if (error instanceof APIError) {
          console.warn('OpenAI analysis request failed', {
            status: error.status,
            requestId: error.requestID,
          });
        } else {
          console.warn('OpenAI analysis result could not be validated');
        }
        throw new ApiProblem(
          502,
          'PROVIDER_ERROR',
          'The AI service could not return a usable analysis. Try again later.',
        );
      }
    },
  };
}
