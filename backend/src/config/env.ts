import 'dotenv/config';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: Number(process.env.PORT ?? 3000),
  databaseUrl: required('DATABASE_URL'),
  accessSecret: required('JWT_ACCESS_SECRET'),
  refreshSecret: required('JWT_REFRESH_SECRET'),
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
  autoCloseDays: Number(process.env.AUTO_CLOSE_DAYS ?? 14),
};

if (!Number.isInteger(env.port) || env.port < 1 || env.port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535');
}
if (env.accessSecret.length < 32 || env.refreshSecret.length < 32) {
  throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must each be at least 32 characters');
}
if (env.accessSecret === env.refreshSecret) {
  throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different values');
}
if (!Number.isInteger(env.autoCloseDays) || env.autoCloseDays < 1) {
  throw new Error('AUTO_CLOSE_DAYS must be a positive integer');
}
