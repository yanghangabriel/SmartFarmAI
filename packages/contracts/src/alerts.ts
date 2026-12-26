import { z } from 'zod';

export const THRESHOLDS_SUFFIX = '/thresholds';
export const ALERTS_SUFFIX = '/alerts';

export const sensorMetricSchema = z.enum([
  'temperature',
  'humidity',
  'soil_moisture',
  'light',
]);
export type SensorMetric = z.infer<typeof sensorMetricSchema>;

export const thresholdMetrics = {
  temperature: { name: 'Temperature', unit: '°C', min: -100, max: 100 },
  humidity: { name: 'Humidity', unit: '%', min: 0, max: 100 },
  soil_moisture: { name: 'Soil moisture', unit: '%', min: 0, max: 100 },
  light: { name: 'Light intensity', unit: 'lx', min: 0, max: 1_000_000 },
} as const;

const thresholdFields = z
  .object({
    enabled: z.boolean(),
    lowerBound: z.number().nullable(),
    upperBound: z.number().nullable(),
    breachSeconds: z.number().int().min(0).max(86_400),
    recoveryMargin: z.number().min(0).max(1_000_000),
  })
  .strict();

const timestamp = z.iso.datetime({ offset: true });

export const thresholdRuleSchema = thresholdFields.extend({
  metric: sensorMetricSchema,
  updatedAt: timestamp,
});
export const thresholdRulesSchema = z.array(thresholdRuleSchema);
export type ThresholdRule = z.infer<typeof thresholdRuleSchema>;

export function thresholdSettingsSchema(metric: SensorMetric) {
  const { min, max } = thresholdMetrics[metric];
  return thresholdFields.superRefine((rule, context) => {
    const { lowerBound, upperBound, enabled, recoveryMargin } = rule;
    if (enabled && lowerBound === null && upperBound === null) {
      context.addIssue({
        code: 'custom',
        message: 'Set a lower or upper limit before enabling this rule.',
      });
    }
    for (const bound of [lowerBound, upperBound]) {
      if (bound !== null && (bound < min || bound > max)) {
        context.addIssue({
          code: 'custom',
          message: `Limits must be between ${min} and ${max}.`,
        });
        break;
      }
    }
    if (
      lowerBound !== null &&
      upperBound !== null &&
      lowerBound >= upperBound
    ) {
      context.addIssue({
        code: 'custom',
        message: 'The lower limit must be below the upper limit.',
      });
    }
    if (
      (lowerBound !== null && lowerBound + recoveryMargin > max) ||
      (upperBound !== null && upperBound - recoveryMargin < min) ||
      (lowerBound !== null &&
        upperBound !== null &&
        lowerBound + recoveryMargin > upperBound - recoveryMargin)
    ) {
      context.addIssue({
        code: 'custom',
        message: 'The recovery margin leaves no valid recovery range.',
      });
    }
  });
}

export const alertStateSchema = z.enum(['active', 'resolved']);
export type AlertState = z.infer<typeof alertStateSchema>;

export const alertEventSchema = z.object({
  id: z.uuid(),
  deviceId: z.uuid(),
  metric: sensorMetricSchema,
  direction: z.enum(['low', 'high']),
  thresholdValue: z.number(),
  openingValue: z.number(),
  breachedSince: timestamp,
  openedAt: timestamp,
  acknowledgedAt: timestamp.nullable(),
  acknowledgedBy: z.uuid().nullable(),
  resolvedAt: timestamp.nullable(),
  resolutionReason: z.enum(['recovered', 'rule_changed']).nullable(),
});
export const alertListSchema = z.array(
  alertEventSchema.extend({
    device: z.object({ name: z.string() }),
  }),
);
