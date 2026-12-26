import {
  DASHBOARD_SUFFIX,
  GREENHOUSES_PATH,
  GREENHOUSE_PATH,
  dashboardSnapshotSchema,
  greenhouseListSchema,
  greenhouseSchema,
  renameGreenhouseSchema,
} from '@smartfarm/contracts';
import { Router, json } from 'express';
import type { ApiEnv } from '../config/env.js';
import { createAuth } from '../middleware/auth.js';
import { ApiProblem } from '../middleware/errors.js';
import {
  greenhouseNotFound,
  readGreenhouseId,
  readMembership,
} from '../services/greenhouse-access.js';

export function createGreenhouseRouter(config: ApiEnv) {
  const router = Router();
  const authenticate = createAuth(config);

  router.get(GREENHOUSES_PATH, async (request, response) => {
    const { supabase, userId } = await authenticate(request, response);
    const { data, error } = await supabase
      .from('greenhouse_members')
      .select('role, greenhouse:greenhouses!inner(id, name, timezone)')
      .eq('user_id', userId)
      .order('greenhouse_id');

    if (error) throw error;

    response.json(
      greenhouseListSchema.parse(
        data.map(({ greenhouse, role }) => ({ ...greenhouse, role })),
      ),
    );
  });

  router.get(
    `${GREENHOUSE_PATH}${DASHBOARD_SUFFIX}`,
    async (request, response) => {
      const { supabase } = await authenticate(request, response);
      const id = readGreenhouseId(request.params.id);
      const { data, error } = await supabase
        .from('greenhouses')
        .select(
          `
        id, name, timezone,
        devices (
          id, name, enabled, lastHeartbeatAt:last_heartbeat_at,
          latestReading:device_latest (
            observedAt:observed_at, receivedAt:received_at, temperatureC:temperature_c,
            humidityPct:humidity_pct, soilMoisturePct:soil_moisture_pct, lightLux:light_lux
          )
        )
      `,
        )
        .eq('id', id)
        .order('name', { referencedTable: 'devices' })
        .maybeSingle();

      if (error) throw error;
      if (!data) throw greenhouseNotFound();

      response.json(
        dashboardSnapshotSchema.parse({
          greenhouse: data,
          devices: data.devices,
        }),
      );
    },
  );

  router.patch(
    GREENHOUSE_PATH,
    json({ limit: '4kb' }),
    async (request, response) => {
      const { supabase, userId } = await authenticate(request, response);
      const id = readGreenhouseId(request.params.id);
      if ((await readMembership(supabase, userId, id)) === 'viewer') {
        throw new ApiProblem(
          403,
          'FORBIDDEN',
          'Only owners and operators can rename a greenhouse.',
        );
      }

      const rename = renameGreenhouseSchema.safeParse(request.body);
      if (!rename.success) {
        throw new ApiProblem(
          400,
          'BAD_REQUEST',
          'Provide a name between 1 and 100 characters.',
        );
      }

      const { data, error } = await supabase
        .from('greenhouses')
        .update(rename.data)
        .eq('id', id)
        .select('id, name, timezone')
        .maybeSingle();

      if (error) throw error;
      if (!data) throw greenhouseNotFound();

      response.json(greenhouseSchema.parse(data));
    },
  );

  return router;
}
