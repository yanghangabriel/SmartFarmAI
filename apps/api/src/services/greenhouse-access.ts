import { greenhouseIdSchema } from '@smartfarm/contracts';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ApiProblem } from '../middleware/errors.js';

export function readGreenhouseId(input: unknown) {
  const result = greenhouseIdSchema.safeParse(input);
  if (!result.success)
    throw new ApiProblem(400, 'BAD_REQUEST', 'Invalid greenhouse ID.');
  return result.data;
}

export function greenhouseNotFound() {
  return new ApiProblem(404, 'NOT_FOUND', 'Greenhouse not found.');
}

export function deviceNotFound() {
  return new ApiProblem(
    404,
    'NOT_FOUND',
    'Device not found in this greenhouse.',
  );
}

export async function readMembership(
  supabase: SupabaseClient,
  userId: string,
  greenhouseId: string,
) {
  const { data, error } = await supabase
    .from('greenhouse_members')
    .select('role')
    .eq('greenhouse_id', greenhouseId)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw greenhouseNotFound();
  return data.role;
}

export async function requireGreenhouseDevice(
  supabase: SupabaseClient,
  greenhouseId: string,
  deviceId: string,
) {
  const { data, error } = await supabase
    .from('devices')
    .select('id')
    .eq('greenhouse_id', greenhouseId)
    .eq('id', deviceId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw deviceNotFound();
}
