import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { config } from './config.js';
import { securityHeaders, csrfGuard, errorHandler } from './middleware.js';
import { buildApi } from './routes.js';

export function createApp(db) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');
  app.locals.db = db;

  app.use(securityHeaders);
  app.use('/api', express.json({ limit: '300kb' }), csrfGuard);
  app.get('/api/health', (req, res) => res.json({ ok: true, time: new Date().toISOString() }));
  app.use('/api', buildApi());

  // Serve the built React app (production). In development Vite serves it on :5173.
  if (fs.existsSync(path.join(config.clientDist, 'index.html'))) {
    app.use(express.static(config.clientDist, { maxAge: '7d', index: false }));
    app.get(/^\/(?!api\/).*/, (req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(config.clientDist, 'index.html'));
    });
  }

  app.use(errorHandler);
  return app;
}
