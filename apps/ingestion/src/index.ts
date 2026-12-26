import { readIngestionConfig } from './config.js';
import { startWorker } from './worker.js';

try {
  const stop = startWorker(readIngestionConfig(process.env));
  function shutdown() {
    void stop().catch((error: unknown) => {
      console.error('Ingestion shutdown failed', error);
      process.exitCode = 1;
    });
  }
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
} catch (error) {
  console.error(
    error instanceof Error
      ? error.message
      : 'Ingestion worker failed to start.',
  );
  process.exitCode = 1;
}
