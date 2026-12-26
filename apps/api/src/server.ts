import { createApp } from './app.js';
import { readEnv } from './config/env.js';

function start(): void {
  const config = readEnv(process.env);
  const server = createApp(config).listen(config.PORT, config.HOST, () => {
    console.info('SmartFarm API listening', {
      host: config.HOST,
      port: config.PORT,
      environment: config.NODE_ENV,
    });
  });

  server.on('error', (error) => {
    console.error('SmartFarm API server error', error);
    process.exitCode = 1;
  });

  function shutdown(): void {
    server.close((error) => {
      if (error) {
        console.error('SmartFarm API shutdown failed', error);
        process.exitCode = 1;
      }
    });
  }

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

try {
  start();
} catch (error) {
  console.error(
    error instanceof Error ? error.message : 'SmartFarm API failed to start.',
  );
  process.exitCode = 1;
}
