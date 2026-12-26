import {
  DEVICES_SUFFIX,
  GREENHOUSE_PATH,
  editDeviceSchema,
  managedDeviceSchema,
  managedDevicesSchema,
  registerDeviceSchema,
} from '@smartfarm/contracts';
import { Router, json } from 'express';
import { z } from 'zod';
import type { ApiEnv } from '../config/env.js';
import { createAuth } from '../middleware/auth.js';
import { ApiProblem } from '../middleware/errors.js';
import {
  deviceNotFound,
  readGreenhouseId,
  readMembership,
} from '../services/greenhouse-access.js';

const devicePath = `${GREENHOUSE_PATH}${DEVICES_SUFFIX}`;
const deviceColumns =
  'id, name, mqttIdentity:mqtt_identity, enabled, firmwareVersion:firmware_version, lastHeartbeatAt:last_heartbeat_at';

function checkCanManage(role: unknown) {
  if (role !== 'owner' && role !== 'operator') {
    throw new ApiProblem(
      403,
      'FORBIDDEN',
      'Only owners and operators can manage devices.',
    );
  }
}

export function createDeviceRouter(config: ApiEnv) {
  const router = Router();
  const authenticate = createAuth(config);
  const parseBody = json({ limit: '4kb' });

  router.get(devicePath, async (request, response) => {
    const { supabase, userId } = await authenticate(request, response);
    const greenhouseId = readGreenhouseId(request.params.id);
    await readMembership(supabase, userId, greenhouseId);

    const { data, error } = await supabase
      .from('devices')
      .select(deviceColumns)
      .eq('greenhouse_id', greenhouseId)
      .order('name')
      .order('id');
    if (error) throw error;
    response.json(managedDevicesSchema.parse(data));
  });

  router.post(devicePath, parseBody, async (request, response) => {
    const { supabase, userId } = await authenticate(request, response);
    const greenhouseId = readGreenhouseId(request.params.id);
    checkCanManage(await readMembership(supabase, userId, greenhouseId));

    const device = registerDeviceSchema.safeParse(request.body);
    if (!device.success) {
      throw new ApiProblem(
        400,
        'BAD_REQUEST',
        'Provide a name and a valid MQTT identity.',
      );
    }

    const { name, mqttIdentity, enabled } = device.data;
    const { data, error } = await supabase
      .from('devices')
      .insert({
        greenhouse_id: greenhouseId,
        name,
        mqtt_identity: mqttIdentity,
        enabled,
      })
      .select(deviceColumns)
      .single();

    if (error?.code === '23505')
      throw new ApiProblem(
        409,
        'CONFLICT',
        'That MQTT identity is already registered.',
      );
    if (error?.code === '42501')
      throw new ApiProblem(
        403,
        'FORBIDDEN',
        'Device registration is forbidden.',
      );
    if (error) throw error;

    response.status(201).json(managedDeviceSchema.parse(data));
  });

  router.patch(
    `${devicePath}/:deviceId`,
    parseBody,
    async (request, response) => {
      const { supabase, userId } = await authenticate(request, response);
      const greenhouseId = readGreenhouseId(request.params.id);
      checkCanManage(await readMembership(supabase, userId, greenhouseId));
      const deviceId = z.uuid().safeParse(request.params.deviceId);
      const update = editDeviceSchema.safeParse(request.body);
      if (!deviceId.success || !update.success) {
        throw new ApiProblem(
          400,
          'BAD_REQUEST',
          'Provide a valid device ID and update its name or enabled status.',
        );
      }

      const { data, error } = await supabase
        .from('devices')
        .update(update.data)
        .eq('id', deviceId.data)
        .eq('greenhouse_id', greenhouseId)
        .select(deviceColumns)
        .maybeSingle();
      if (error?.code === '42501')
        throw new ApiProblem(403, 'FORBIDDEN', 'Device editing is forbidden.');
      if (error) throw error;
      if (!data) throw deviceNotFound();

      response.json(managedDeviceSchema.parse(data));
    },
  );

  return router;
}
