import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { env } from './config/env.js';
import { getDbEngineName } from './config/db.js';
import { runSeed } from './scripts/seed.js';

import authRoutes from './routes/auth.js';
import adminRoutes from './routes/admin.js';
import cavesRoutes from './routes/caves.js';
import catalogRoutes from './routes/catalog.js';
import partiesRoutes from './routes/parties.js';
import inventoryRoutes from './routes/inventory.js';
import packagingRoutes from './routes/packaging.js';
import purchasesRoutes from './routes/purchases.js';
import salesRoutes from './routes/sales.js';
import treasuryRoutes from './routes/treasury.js';
import accountingRoutes from './routes/accounting.js';
import hrRoutes from './routes/hr.js';
import reportsRoutes from './routes/reports.js';

const app = express();

app.use(helmet());
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      const allowed = [
        env.frontendUrl,
        'http://localhost:5173',
        'http://127.0.0.1:5173',
      ].filter(Boolean);
      if (allowed.includes(origin) || origin.endsWith('.vercel.app') || origin.endsWith('.onrender.com')) {
        return callback(null, true);
      }
      return callback(null, true);
    },
    credentials: true,
  })
);
app.use(express.json({ limit: '5mb' }));

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Trop de tentatives. Patientez quelques minutes.' },
});

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    company: 'CAVE BENEBOTORE PALING-WENDE SARL',
    country: 'Burkina Faso',
    database: getDbEngineName(),
    secef_mode: env.secef.mode,
    timestamp: new Date().toISOString(),
  });
});

app.use('/api/auth', authLimiter, authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/caves', cavesRoutes);
app.use('/api/catalog', catalogRoutes);
app.use('/api/parties', partiesRoutes);
app.use('/api/inventory', inventoryRoutes);
app.use('/api/packaging', packagingRoutes);
app.use('/api/purchases', purchasesRoutes);
app.use('/api/sales', salesRoutes);
app.use('/api/treasury', treasuryRoutes);
app.use('/api/accounting', accountingRoutes);
app.use('/api/hr', hrRoutes);
app.use('/api/reports', reportsRoutes);

app.use((_req, res) => {
  res.status(404).json({ error: 'Route API introuvable.' });
});

app.use((err, _req, res, _next) => {
  console.error('[SERVER_ERROR]', err);
  res.status(500).json({ error: 'Erreur interne du serveur.' });
});

async function start() {
  await runSeed();
  app.listen(env.port, () => {
    console.log(
      `🚀 API CAVE BENEBOTORE PALING-WENDE SARL démarrée sur http://localhost:${env.port} (${getDbEngineName()})`
    );
  });
}

start().catch((err) => {
  console.error('[STARTUP_ERROR]', err);
  process.exit(1);
});
