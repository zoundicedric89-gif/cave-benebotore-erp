import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

export const env = {
  port: Number(process.env.PORT || 4000),
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction: process.env.NODE_ENV === 'production',
  jwtSecret:
    process.env.JWT_SECRET ||
    'dev-cave-benebotore-secret-change-in-production-2026-bf',
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
  databaseUrl: (process.env.DATABASE_URL || '').trim(),
  pgSsl: process.env.PG_SSL === 'true',
  sqlitePath:
    process.env.SQLITE_PATH ||
    path.resolve(__dirname, '../../data/cave_erp.sqlite'),
  owner: {
    fullName: process.env.OWNER_FULL_NAME || 'Directeur Général',
    email: (process.env.OWNER_EMAIL || 'directeur@cave-benebotore.bf').toLowerCase(),
    phone: process.env.OWNER_PHONE || '+226 70 00 00 00',
    password: process.env.OWNER_PASSWORD || 'ChangezMoi!2026',
  },
  secef: {
    mode: process.env.SECEF_MODE || 'local_unverified',
    isf: process.env.SECEF_ISF || '',
    apiUrl: process.env.SECEF_API_URL || '',
    apiKey: process.env.SECEF_API_KEY || '',
  },
};
