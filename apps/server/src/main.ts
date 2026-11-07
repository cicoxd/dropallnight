import { buildApp } from './app.js';
import { config } from './config.js';
import { prisma } from './db.js';
import { scheduler } from './jobs/scheduler.js';
import { mailWatcher } from './mail/watcher.js';
import { logger } from './logger.js';

const app = await buildApp();
await app.listen({ port: config.port, host: config.host });
scheduler.start();
mailWatcher.start();
logger.info({ port: config.port, cors: config.corsOrigin }, 'DropAllNight server up');

const shutdown = async () => {
  scheduler.stop();
  mailWatcher.stop();
  await app.close();
  await prisma.$disconnect();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
