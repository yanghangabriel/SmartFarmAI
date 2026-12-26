import { z } from 'zod';
import { sensorMetricSchema } from './alerts.js';

export const ANALYSES_SUFFIX = '/analyses';
export const MIN_ANALYSIS_READINGS = 3;
export const MIN_ANALYSIS_HOURS = 2;

const timestamp = z.iso.datetime({ offset: true });
const coverageFields = {
  windowStart: timestamp,
  windowEnd: timestamp,
  readingCount: z.number().int().nonnegative(),
  occupiedHours: z.number().int().nonnegative(),
};

export const analysisEvidenceSchema = z.discriminatedUnion('kind', [
  z.object({
    id: z.string(),
    kind: z.literal('readings'),
    hour: timestamp,
    count: z.number().int().positive(),
    temperatureC: z.number(),
    humidityPct: z.number(),
    soilMoisturePct: z.number(),
    lightLux: z.number(),
  }),
  z.object({
    id: z.string(),
    kind: z.literal('threshold'),
    metric: sensorMetricSchema,
    lowerBound: z.number().nullable(),
    upperBound: z.number().nullable(),
    breachSeconds: z.number().int().nonnegative(),
  }),
]);

export const farmingReportSchema = z.object({
  recommendations: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(100),
        action: z.string().trim().min(1).max(500),
        evidenceIds: z.array(z.string()).min(1).max(4),
      }),
    )
    .max(4),
  limitations: z.array(z.string().trim().min(1).max(300)).max(4),
  evidence: z.array(analysisEvidenceSchema).max(16),
});

export const savedAnalysisSchema = z.object({
  id: z.uuid(),
  ...coverageFields,
  createdAt: timestamp,
  model: z.string().min(1),
  report: farmingReportSchema,
});
export const analysisHistorySchema = z.array(savedAnalysisSchema);
export const analysisResultSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('completed'), analysis: savedAnalysisSchema }),
  z.object({ status: z.literal('insufficient_data'), ...coverageFields }),
]);

export type AnalysisEvidence = z.infer<typeof analysisEvidenceSchema>;
export type FarmingReport = z.infer<typeof farmingReportSchema>;
export type SavedAnalysis = z.infer<typeof savedAnalysisSchema>;
export type AnalysisResult = z.infer<typeof analysisResultSchema>;
