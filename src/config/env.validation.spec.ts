import { validateEnv } from './env.validation.js';

const url = 'postgresql://user:secret@localhost:5432/pharmacy';

describe('validateEnv', () => {
  it('fills in defaults', () => {
    expect(validateEnv({ DATABASE_URL: url, AUTH_DATABASE_URL: url })).toEqual({
      NODE_ENV: 'development',
      PORT: 3000,
      DATABASE_URL: url,
      AUTH_DATABASE_URL: url,
      PLATFORM_DATABASE_URL: '',
      DATABASE_POOL_MAX: 10,
      CORS_ORIGINS: [],
      SWAGGER_ENABLED: true,
      AUTH_RATE_LIMIT_PER_MINUTE: 20,
      SMTP_HOST: 'smtp.gmail.com',
      SMTP_PORT: 465,
      SMTP_SECURE: true,
      SMTP_USER: '',
      SMTP_PASSWORD: '',
      MAIL_FROM: '',
    });
  });

  it('names every wrong setting', () => {
    expect(() => validateEnv({ PORT: 'abc' })).toThrow('PORT');
    expect(() => validateEnv({ PORT: 'abc' })).toThrow('DATABASE_URL');
  });

  it('keeps Swagger off in production', () => {
    const env = validateEnv({
      DATABASE_URL: url,
      AUTH_DATABASE_URL: url,
      NODE_ENV: 'production',
    });
    expect(env.SWAGGER_ENABLED).toBe(false);
  });
});
