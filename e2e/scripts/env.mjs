/**
 * The isolated environment every E2E run uses. Values set here win over
 * server/.env (dotenv never overrides a variable that is already set), so the
 * run can never reach the developer's Atlas database or a real external
 * service: a throw-away local database, its own ports, and every SMS, email,
 * push, CAPTCHA, cloud-upload and AI provider switched off.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const E2E_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ROOT = path.resolve(E2E_DIR, '..');
export const SERVER_DIR = path.join(ROOT, 'server');
export const CLIENT_DIR = path.join(ROOT, 'client');
export const DATA_DIR = path.join(E2E_DIR, '.data');

export const API_PORT = 5055;
export const WEB_PORT = 5174;
export const WEB_URL = `http://localhost:${WEB_PORT}`;
export const DB_NAME = 'cmp_e2e';
export const PASSWORD = 'Password@123';

export const serverEnv = {
  NODE_ENV: 'development',
  PORT: String(API_PORT),
  DB_TARGET: 'local',
  MONGO_URI: `mongodb://127.0.0.1:27017/${DB_NAME}`,
  MONGO_URI_ATLAS: '',
  CLIENT_URL: WEB_URL,
  APP_URL: WEB_URL,
  FORCE_HTTPS: 'false',
  TURNSTILE_SITE_KEY: '',
  TURNSTILE_SECRET: '',
  OTP_SMS_ENABLED: 'false',
  SMS_API_KEY: '',
  SMTP_HOST: '',
  RESEND_API_KEY: '',
  SECURITY_ALERT_TO: '',
  GROQ_API_KEY: '',
  LOCAL_AI_ENABLED: 'false',
  // One browser on 127.0.0.1 runs every role's session: lift the per-IP API cap for the suite.
  API_RATE_LIMIT: '100000',
  CLOUDINARY_CLOUD_NAME: '',
  CLOUDINARY_API_KEY: '',
  CLOUDINARY_API_SECRET: '',
  FCM_SERVICE_ACCOUNT_FILE: '',
  FCM_SERVICE_ACCOUNT: '',
  EXPO_ACCESS_TOKEN: '',
  ROUTING_OSRM_URL: '',
  CONSOLE_ALLOWED_NETWORKS: '127.0.0.1,::1',
  PLATFORM_MODE_OVERRIDE: '',
  UPLOAD_DIR: path.join(DATA_DIR, 'uploads'),
  SKILL_WALLET_PRIVATE_DIR: path.join(DATA_DIR, 'private'),
  BACKUP_STATUS_FILE: '',
};

/** Refuse to run if anything points at a non-local database. */
export function assertLocalDb(env = serverEnv) {
  if (!/^mongodb:\/\/127\.0\.0\.1:27017\/cmp_e2e$/.test(env.MONGO_URI) || env.DB_TARGET !== 'local' || env.MONGO_URI_ATLAS) {
    throw new Error('E2E must run against the local cmp_e2e database only');
  }
}
