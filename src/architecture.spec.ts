import { readdirSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';

// The structure rules of docs/architecture/overview.md (ADR 0013), checked on every test run.

const ROOT = 'src/modules';

/** The module that owns each table. Add a table here with the first code that uses it. */
const OWNER: Record<string, string> = {
  account_request: 'auth',
  app_user: 'user',
  contact_reservation: 'user',
  user_licence_history: 'user',
  audit_log: 'audit',
  customer: 'customer',
  doctor: 'doctor',
  doctor_schedule: 'doctor',
  medicine: 'medicine',
  medicine_barcode: 'medicine',
  organisation: 'store',
  otp_code: 'auth',
  role: 'role',
  role_permission: 'role',
  store: 'store',
  store_setting: 'store',
  supplier: 'supplier',
  gst_registration: 'tax',
  legal_entity: 'tax',
  legal_entity_name: 'tax',
  legal_name_change: 'tax',
  store_tax_profile: 'tax',
  user_session: 'auth',
  user_store_role: 'role',
};

/** Small modules that work on the tables of another module. */
const HELPS: Record<string, string> = {
  'session-revoke': 'auth',
  'user-lookup': 'user',
};

const modules = readdirSync(ROOT);
const files = readdirSync(ROOT, { recursive: true, encoding: 'utf8' })
  .map((file) => file.replaceAll('\\', '/'))
  .filter((file) => file.endsWith('.ts'));
const read = (file: string) => readFileSync(`${ROOT}/${file}`, 'utf8');
const moduleOf = (file: string) => file.split('/')[0];

const ALLOWED = [
  /^([a-z-]+)\/\1\.module\.ts$/,
  /^[a-z-]+\/api\/[a-z-]+\.(controller|guard|decorator)(\.spec)?\.ts$/,
  /^[a-z-]+\/api\/dto\/[a-z-]+\.dto(\.spec)?\.ts$/,
  /^[a-z-]+\/application\/[a-z-]+(\.service)?(\.spec)?\.ts$/,
];

describe('structure of src/modules', () => {
  it('has one module file in each folder, named after the folder', () => {
    for (const name of modules) {
      expect(files).toContain(`${name}/${name}.module.ts`);
    }
  });

  it('keeps every file in its place with its kind of name', () => {
    const wrong = files.filter((f) => !ALLOWED.some((p) => p.test(f)));
    expect(wrong).toEqual([]);
  });

  it('gives a helper module no routes', () => {
    const wrong = files.filter(
      (f) => HELPS[moduleOf(f)] && f.includes('/api/'),
    );
    expect(wrong).toEqual([]);
  });

  it('lets a module query only its own tables', () => {
    const wrong: string[] = [];
    for (const file of files.filter((f) => !f.endsWith('.spec.ts'))) {
      const own = HELPS[moduleOf(file)] ?? moduleOf(file);
      // SQL keywords are written in capitals.
      for (const [, table] of read(file).matchAll(
        /\b(?:FROM|JOIN|INTO|UPDATE)\s+([a-z_]+)\b/g,
      )) {
        if (OWNER[table] && OWNER[table] !== own) {
          wrong.push(`${file} uses ${table} of ${OWNER[table]}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  it('has no circle of modules', () => {
    const imports = new Map(
      modules.map((name) => [
        name,
        [...read(`${name}/${name}.module.ts`).matchAll(/from '(\.[^']+)'/g)]
          .map(([, to]) => posix.join(name, to))
          .filter((to) => to.endsWith('.module.js') && !to.startsWith('..'))
          .map(moduleOf)
          .filter((to) => to !== name),
      ]),
    );
    const circles: string[] = [];
    const walk = (name: string, seen: string[]) => {
      if (seen.includes(name)) {
        circles.push([...seen, name].join(' > '));
        return;
      }
      for (const next of imports.get(name) ?? []) walk(next, [...seen, name]);
    };
    modules.forEach((name) => walk(name, []));
    expect(circles).toEqual([]);
  });
});
