export interface Env {
  NODE_ENV: 'development' | 'test' | 'production';
  PORT: number;
  DATABASE_URL: string;
  AUTH_DATABASE_URL: string;
  /** Empty until the Logicwise console is set up. */
  PLATFORM_DATABASE_URL: string;
  AUTH_RATE_LIMIT_PER_MINUTE: number;
  DATABASE_POOL_MAX: number;
  CORS_ORIGINS: string[];
  SWAGGER_ENABLED: boolean;
  SMTP_HOST: string;
  SMTP_PORT: number;
  SMTP_SECURE: boolean;
  /** Email is on only when both the user and the password are set. */
  SMTP_USER: string;
  SMTP_PASSWORD: string;
  MAIL_FROM: string;
}

const NODE_ENVS = ['development', 'test', 'production'] as const;

/** Checks the settings at start-up, so a wrong value stops the app with a clear message. */
export function validateEnv(raw: Record<string, unknown>): Env {
  const problems: string[] = [];

  const read = (key: string, fallback = ''): string => {
    const value = raw[key];
    return typeof value === 'string' && value.trim() ? value.trim() : fallback;
  };
  const readInteger = (key: string, fallback: number, max: number): number => {
    const value = Number(read(key, String(fallback)));
    if (!Number.isInteger(value) || value < 1 || value > max) {
      problems.push(`${key} must be a whole number from 1 to ${max}`);
    }
    return value;
  };

  const nodeEnv = NODE_ENVS.find((e) => e === read('NODE_ENV', 'development'));
  if (!nodeEnv)
    problems.push(`NODE_ENV must be one of ${NODE_ENVS.join(', ')}`);

  const databaseUrl = read('DATABASE_URL');
  if (!/^postgres(ql)?:\/\//.test(databaseUrl)) {
    problems.push('DATABASE_URL must start with postgresql://');
  }

  const authDatabaseUrl = read('AUTH_DATABASE_URL');
  if (!/^postgres(ql)?:\/\//.test(authDatabaseUrl)) {
    problems.push('AUTH_DATABASE_URL must start with postgresql://');
  }

  const platformDatabaseUrl = read('PLATFORM_DATABASE_URL');
  if (platformDatabaseUrl && !/^postgres(ql)?:\/\//.test(platformDatabaseUrl)) {
    problems.push('PLATFORM_DATABASE_URL must start with postgresql://');
  }

  const smtpUser = read('SMTP_USER');
  const smtpPassword = read('SMTP_PASSWORD');
  if (!smtpUser !== !smtpPassword) {
    problems.push('Set both SMTP_USER and SMTP_PASSWORD, or neither');
  }
  const smtpPort = readInteger('SMTP_PORT', 465, 65535);
  const smtpSecure = read('SMTP_SECURE', String(smtpPort === 465));
  if (smtpSecure !== 'true' && smtpSecure !== 'false') {
    problems.push('SMTP_SECURE must be true or false');
  }

  const env: Env = {
    SMTP_HOST: read('SMTP_HOST', 'smtp.gmail.com'),
    SMTP_PORT: smtpPort,
    SMTP_SECURE: smtpSecure === 'true',
    SMTP_USER: smtpUser,
    SMTP_PASSWORD: smtpPassword,
    MAIL_FROM: read('MAIL_FROM', smtpUser),
    NODE_ENV: nodeEnv ?? 'development',
    PORT: readInteger('PORT', 3000, 65535),
    DATABASE_URL: databaseUrl,
    AUTH_DATABASE_URL: authDatabaseUrl,
    PLATFORM_DATABASE_URL: platformDatabaseUrl,
    AUTH_RATE_LIMIT_PER_MINUTE: readInteger(
      'AUTH_RATE_LIMIT_PER_MINUTE',
      20,
      10_000,
    ),
    DATABASE_POOL_MAX: readInteger('DATABASE_POOL_MAX', 10, 200),
    CORS_ORIGINS: read('CORS_ORIGINS')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    // Swagger is on outside production. In production it is off until this is true.
    SWAGGER_ENABLED:
      read('SWAGGER_ENABLED') === 'true' ||
      (nodeEnv !== 'production' && read('SWAGGER_ENABLED') !== 'false'),
  };

  if (problems.length > 0) {
    throw new Error(`Check your .env file:\n- ${problems.join('\n- ')}`);
  }
  return env;
}
