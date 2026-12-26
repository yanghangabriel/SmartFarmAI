import { HEALTH_PATH, type HealthResponse } from '@smartfarm/contracts';
import { Router } from 'express';
import type { Request, Response } from 'express';

export const healthRouter = Router();

healthRouter.get(
  HEALTH_PATH,
  (_request: Request, response: Response<HealthResponse>) => {
    response.set('Cache-Control', 'no-store').json({
      status: 'ok',
      service: 'smartfarm-api',
      timestamp: new Date().toISOString(),
    });
  },
);
