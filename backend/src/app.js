import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { config, ROOT_DIR } from './config.js';
import { loadUser, csrfGuard } from './middleware/auth.js';
import { errorHandler } from './utils/errors.js';
import { pool } from './db.js';
import authRoutes from './routes/auth.js';
import publicRoutes from './routes/public.js';
import meRoutes from './routes/me.js';
import adminRoutes from './routes/admin/index.js';
import integrationRoutes from './routes/integrations.js';

export function createApp() {
  const app = express();
  if (config.trustProxy) app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'same-site' },
      contentSecurityPolicy: {
        directives: {
          // Uniquement derrière un proxy HTTPS : en HTTP local, cette directive
          // empêcherait l'enregistrement du service worker.
          upgradeInsecureRequests: config.trustProxy ? [] : null,
          // Affiches des tournois importés hébergées par start.gg + aperçu blob: lors d'un upload
          imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        },
      },
    }),
  );
  app.use(cors({ origin: config.appUrl, credentials: true }));
  app.use(express.json({ limit: '200kb' }));
  app.use(cookieParser());

  app.use('/uploads', express.static(config.uploadDir, { maxAge: '7d', fallthrough: false }));

  const api = express.Router();
  api.use(rateLimit({ windowMs: 60 * 1000, limit: 300, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Trop de requêtes.' } }));
  api.use(csrfGuard);
  api.use(loadUser);
  // Santé : vérifie aussi la base (503 si elle ne répond pas) → utilisable par Railway et UptimeRobot
  api.get('/health', async (req, res) => {
    try {
      await pool.query('SELECT 1');
      res.json({ ok: true, db: true, time: new Date().toISOString() });
    } catch {
      res.status(503).json({ ok: false, db: false, time: new Date().toISOString() });
    }
  });
  api.use('/auth', authRoutes);
  api.use('/me', meRoutes);
  api.use('/admin', adminRoutes);
  api.use('/integrations', integrationRoutes);
  api.use('/', publicRoutes);
  api.use((req, res) => res.status(404).json({ error: 'Ressource introuvable.' }));
  app.use('/api', api);

  // En production, l'API peut servir le build du frontend (même origine, HTTPS via le proxy)
  const dist = path.resolve(ROOT_DIR, '../frontend/dist');
  if (config.isProd && fs.existsSync(dist)) {
    app.use(express.static(dist, { index: false, maxAge: '1h', setHeaders: (res, p) => {
      if (p.endsWith('sw.js') || p.endsWith('index.html')) res.setHeader('Cache-Control', 'no-cache');
    } }));
    app.get('*', (req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  app.use(errorHandler);
  return app;
}
