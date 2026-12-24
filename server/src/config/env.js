import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const serverDirectory = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(serverDirectory, '../../.env') });

const nodeEnv = process.env.NODE_ENV || 'development';
const jwtSecret = process.env.JWT_SECRET || 'dev-insecure-secret-change-in-production';

if (
  nodeEnv === 'production' &&
  (!process.env.JWT_SECRET || jwtSecret === 'dev-insecure-secret-change-in-production')
) {
  throw new Error('JWT_SECRET must be set to a private production secret.');
}

export const env = {
  port: Number(process.env.PORT || 4000),
  nodeEnv,
  corsOrigin:
    process.env.CLIENT_URL ||
    process.env.CORS_ORIGIN ||
    'http://localhost:5173',
  databaseUrl:
    process.env.DATABASE_URL ||
    'postgresql://postgres:postgres@localhost:5432/invoice_manager',
  databaseSsl: process.env.DATABASE_SSL === 'true',
  jwtSecret,
  devBypassAuth:
    process.env.DEV_BYPASS_AUTH === 'true' &&
    process.env.NODE_ENV !== 'production',
  companyName: process.env.COMPANY_NAME || 'Ma Société',
  companyAddress: process.env.COMPANY_ADDRESS || '',
  companyLogoPath: process.env.COMPANY_LOGO_PATH || '',
  uploadsDir: process.env.UPLOADS_DIR || './uploads',
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.MAIL_FROM || process.env.SMTP_FROM || '',
  },
};
