import { readdirSync, readFileSync } from 'node:fs';
import type { INestApplication, Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Client } from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { OtpSender } from '../../src/modules/auth/application/otp-sender.js';

// Needs a PostgreSQL superuser, e.g. TEST_ADMIN_DATABASE_URL=postgresql://postgres:secret@localhost:5432/postgres
export const adminUrl = process.env.TEST_ADMIN_DATABASE_URL;

/** Starts the app on a new database with the schema loaded. stop() drops it again. */
export async function startApp(database: string, controllers: Type[] = []) {
  const logins = {
    app: [`${database}_app`, 'pharmacy_app'],
    auth: [`${database}_auth`, 'pharmacy_auth'],
    platform: [`${database}_platform`, 'pharmacy_platform'],
  };
  const urlFor = (target: string, user?: string) => {
    const url = new URL(adminUrl!);
    url.pathname = `/${target}`;
    if (user) {
      url.username = user;
      url.password = 'e2e';
    }
    return url.toString();
  };
  const admin = async (sql: string) => {
    const client = new Client({ connectionString: adminUrl });
    await client.connect();
    await client.query(sql).finally(() => client.end());
  };

  await admin(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
  await admin(`CREATE DATABASE ${database}`);
  const db = new Client({ connectionString: urlFor(database) });
  await db.connect();
  for (const file of readdirSync('database/migrations').sort()) {
    await db.query(readFileSync(`database/migrations/${file}`, 'utf8'));
  }
  for (const [login, role] of Object.values(logins)) {
    await db.query(`DROP ROLE IF EXISTS ${login}`);
    await db.query(`CREATE ROLE ${login} LOGIN PASSWORD 'e2e' IN ROLE ${role}`);
  }

  process.env.DATABASE_URL = urlFor(database, logins.app[0]);
  process.env.AUTH_DATABASE_URL = urlFor(database, logins.auth[0]);
  process.env.PLATFORM_DATABASE_URL = urlFor(database, logins.platform[0]);
  process.env.AUTH_RATE_LIMIT_PER_MINUTE = '1000';
  const { AppModule } = await import('../../src/app.module.js');
  const { configureApp } = await import('../../src/app.setup.js');
  const sent = new Map<string, string>();
  const notices: [string, string][] = [];
  const module = await Test.createTestingModule({
    imports: [AppModule],
    controllers,
  })
    .overrideProvider(OtpSender)
    .useValue({
      assertConfigured: () => undefined,
      notify: async (to: string, text: string) => void notices.push([to, text]),
      send: async (_channel: string, to: string, code: string) =>
        void sent.set(to, code),
    })
    .compile();
  const app: INestApplication<App> = module.createNestApplication();
  app.enableShutdownHooks();
  configureApp(app);
  await app.init();

  const api = () => request(app.getHttpServer());

  return {
    db,
    sent,
    notices,
    api,
    /** An invited person confirms the mobile number and sets a PIN. */
    async accept(mobile: string, pin = '1234') {
      const contact = { type: 'mobile', value: mobile };
      await api()
        .post('/api/v1/auth/invitation/start')
        .send(contact)
        .expect(200);
      await api()
        .post('/api/v1/auth/invitation/verify')
        .send({ ...contact, code: sent.get(mobile), pin })
        .expect(204);
    },
    async signIn(mobile: string) {
      await api().post('/api/v1/auth/code').send({ mobile }).expect(200);
      const { body } = await api()
        .post('/api/v1/auth/verify')
        .send({ mobile, code: sent.get(mobile) })
        .expect(200);
      return body as { token: string; storeId: string | null };
    },
    async stop() {
      await app.close();
      await db.end();
      await admin(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
      for (const [login] of Object.values(logins)) {
        await admin(`DROP ROLE IF EXISTS ${login}`);
      }
    },
  };
}

export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
