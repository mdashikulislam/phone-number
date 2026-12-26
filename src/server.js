import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createPool, ensureSchema } from './db.js';
import { createPhoneRepository } from './phoneRepository.js';

async function main() {
  const config = loadConfig();
  const pool = createPool(config.db);
  await ensureSchema(pool);

  const app = createApp({ phoneRepository: createPhoneRepository(pool), trustProxy: config.trustProxy });
  const server = app.listen(config.port, config.host, () => {
    console.info(`Phone API listening on http://${config.host}:${config.port}`);
  });

  const shutdown = () => {
    // Open dashboard event streams would otherwise keep the server from closing.
    server.closeAllConnections();
    server.close(() => {
      pool.end().finally(() => process.exit(0));
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((error) => {
  console.error('Failed to start server', error);
  process.exit(1);
});
