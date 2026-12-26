import cors from 'cors';
import express from 'express';
import type { ApiEnv } from './config/env.js';
import { handleError, notFound } from './middleware/errors.js';
import { createDeviceRouter } from './routes/devices.js';
import { createFarmingAssistantRouter } from './routes/farming-assistant.js';
import { createGreenhouseRouter } from './routes/greenhouses.js';
import { healthRouter } from './routes/health.js';
import { createSensorDataRouter } from './routes/sensor-data.js';
import { createThresholdAlertsRouter } from './routes/threshold-alerts.js';
import type { AnalysisProvider } from './services/openai-analysis.js';

export function createApp(
  config: ApiEnv,
  options: { analysisProvider?: AnalysisProvider } = {},
) {
  const app = express();

  app.disable('x-powered-by');
  app.use(cors({ origin: config.CORS_ORIGIN }));
  app.use(healthRouter);
  app.use(createGreenhouseRouter(config));
  app.use(createDeviceRouter(config));
  app.use(createSensorDataRouter(config));
  app.use(createThresholdAlertsRouter(config));
  app.use(createFarmingAssistantRouter(config, options.analysisProvider));
  app.use(notFound);
  app.use(handleError);

  return app;
}
