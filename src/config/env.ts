import path from 'node:path';

import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const str = (key: string, fallback = ''): string => (process.env[key] ?? fallback).trim();

const isProduction = str('NODE_ENV', 'development') === 'production';

const jwtSecret = str('JWT_SECRET');
if (isProduction && (!jwtSecret || jwtSecret === 'change-me')) {
  throw new Error('Set a real JWT_SECRET before running in production.');
}

export const env = {
  isProduction,
  port: Number(str('PORT', '5000')),
  mongoUri: str('MONGODB_URI', 'mongodb://127.0.0.1:27017/plumbdirect'),

  jwtSecret: jwtSecret || 'dev-only-secret',
  jwtExpire: str('JWT_EXPIRE', '30d'),

  adminPhones: str('ADMIN_PHONES')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  /** Outside production every plumber is approved, like the Firebase emulator was. */
  autoApprovePlumbers: !isProduction || str('AUTO_APPROVE_PLUMBERS') === 'true',
  runJobsInProcess: str('RUN_JOBS_IN_PROCESS', 'true') === 'true',

  twilio: {
    accountSid: str('TWILIO_ACCOUNT_SID'),
    authToken: str('TWILIO_AUTH_TOKEN'),
    from: str('TWILIO_FROM'),
  },
  resend: {
    apiKey: str('RESEND_API_KEY'),
    from: str('EMAIL_FROM', 'Plumb Direct <onboarding@resend.dev>'),
  },
  firebaseServiceAccountPath: str('FIREBASE_SERVICE_ACCOUNT_PATH'),

  uploadDir: path.resolve(process.cwd(), str('UPLOAD_DIR', 'uploads')),
};
