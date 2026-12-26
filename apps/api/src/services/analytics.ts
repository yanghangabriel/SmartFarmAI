import { analyticsBucketsSchema } from '@smartfarm/contracts';
import type { AnalyticsBucketUnit } from '@smartfarm/contracts';
import type { SupabaseClient } from '@supabase/supabase-js';

export async function loadAnalyticsBuckets(
  supabase: SupabaseClient,
  greenhouseId: string,
  filters: {
    from: string;
    to: string;
    bucket: AnalyticsBucketUnit;
    deviceId?: string;
  },
) {
  const { data, error } = await supabase
    .rpc('greenhouse_analytics', {
      target_greenhouse: greenhouseId,
      range_start: filters.from,
      range_end: filters.to,
      bucket_unit: filters.bucket,
      target_device: filters.deviceId ?? null,
    })
    .select(
      `
    bucketStart:bucket_start, readingCount:reading_count, avgTemperatureC:avg_temperature_c,
    avgHumidityPct:avg_humidity_pct, avgSoilMoisturePct:avg_soil_moisture_pct, avgLightLux:avg_light_lux
  `,
    )
    .order('bucket_start');

  if (error) throw error;
  return analyticsBucketsSchema.parse(data);
}
