import { config } from './config.js';
import { openDb } from './db/index.js';
import { createApp } from './app.js';
import { seedDemo } from './db/seed.js';
import { startSmsDispatcher } from './services/sms.js';

const db = openDb(config.dbFile);

if (!db.get('SELECT 1 FROM schools LIMIT 1')) {
  console.log('[sms] empty database — loading demo data for the two pilot schools…');
  seedDemo(db);
}

startSmsDispatcher(db);

const app = createApp(db);
const server = app.listen(config.port, () => {
  console.log(`[sms] Pathshala360 School Management System API on http://localhost:${config.port}`);
});

const shutdown = () => {
  server.close(() => {
    db.close();
    process.exit(0);
  });
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
