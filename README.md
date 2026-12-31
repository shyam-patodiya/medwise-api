# Medwise API

Backend for the Pharmacy Operations platform. NestJS 12, Node.js 24, PostgreSQL 18.

## Set up

1. Install packages: `npm install`
2. Create the database (you are asked for the `postgres` password):
   `createdb -U postgres pharmacy`
3. Load the schema (43 tables): run each file in `database/migrations/` once, in order:
   `psql -U postgres -d pharmacy -v ON_ERROR_STOP=1 -f database/migrations/0001_schema.sql`
   `psql -U postgres -d pharmacy -v ON_ERROR_STOP=1 -f database/migrations/0002_doctor_schedule_prescription_email.sql`
   `psql -U postgres -d pharmacy -v ON_ERROR_STOP=1 -f database/migrations/0003_counter_lock_licences_return_approval.sql`
   `psql -U postgres -d pharmacy -v ON_ERROR_STOP=1 -f database/migrations/0004_master_data_fields.sql`
   `psql -U postgres -d pharmacy -v ON_ERROR_STOP=1 -f database/migrations/0005_money_permission_modules.sql`
   `psql -U postgres -d pharmacy -v ON_ERROR_STOP=1 -f database/migrations/0006_pharmacist_pin.sql`
   `psql -U postgres -d pharmacy -v ON_ERROR_STOP=1 -f database/migrations/0007_tax_status.sql`
   `psql -U postgres -d pharmacy -v ON_ERROR_STOP=1 -f database/migrations/0008_legal_name_change.sql`
   `psql -U postgres -d pharmacy -v ON_ERROR_STOP=1 -f database/migrations/0009_account_security.sql`
   `psql -U postgres -d pharmacy -v ON_ERROR_STOP=1 -f database/migrations/0010_invitation_approval.sql`
   `psql -U postgres -d pharmacy -v ON_ERROR_STOP=1 -f database/migrations/0011_plus_addresses.sql`

   For the Logicwise console (the tax evidence check), create its database login, add `PLATFORM_DATABASE_URL` to `.env` and add a System Administrator:

   `CREATE ROLE platform_login LOGIN PASSWORD 'choose-one' IN ROLE pharmacy_platform;`

   `INSERT INTO app_user (name, mobile, is_platform) VALUES ('Logicwise admin', '<mobile>', true);`
4. Create the login the API uses. psql asks for its new password:
   `psql -U postgres -d pharmacy -c "CREATE ROLE api_login LOGIN IN ROLE pharmacy_app" -c "\password api_login"`
5. Create the login for sign-in in the same way:
   `psql -U postgres -d pharmacy -c "CREATE ROLE auth_login LOGIN IN ROLE pharmacy_auth" -c "\password auth_login"`
6. Copy `.env.example` to `.env` and put the two passwords in `DATABASE_URL` and `AUTH_DATABASE_URL`.
7. To try the API, add a demo owner, store and the three default roles to an empty database:
   `psql -U postgres -d pharmacy -v ON_ERROR_STOP=1 -f database/seed-dev.sql`
8. Start: `npm run start:dev`
9. Open http://localhost:3000/api/health/ready. It shows `"status":"ok"`. API documents are at http://localhost:3000/api/docs.

Never connect the API as `postgres`: a superuser bypasses the rules that keep owners apart.

## Try sign-in

1. Open http://localhost:3000/api/docs.
2. `POST /api/v1/auth/code` with `{"mobile":"9800000001"}`. No SMS provider is set yet, so a mobile code cannot be sent and no code is printed anywhere. Use `{"email":"..."}`, with `SMTP_USER` and `SMTP_PASSWORD` set in `.env` (see `.env.example`). Give your Owner user an email address first.
3. `POST /api/v1/auth/verify` with the mobile and the code. Copy `token`.
4. Press **Authorize**, paste the token, then call `GET /api/v1/auth/me`.

## Commands

| Command | Does |
| --- | --- |
| `npm run start:dev` | Runs the API and restarts on change |
| `npm run build` | Builds into `dist/` |
| `npm run lint` | Checks the code |
| `npm test` | Unit tests |
| `npm run test:e2e` | API tests. The sign-in tests run only when `TEST_ADMIN_DATABASE_URL` holds a superuser connection; they create and drop their own database |

## Database checks

`database/test.sql` runs 94 checks of the database rules. It leaves test rows behind, so run it on a throwaway database:

```
createdb -U postgres pharmacy_test
psql -U postgres -d pharmacy_test -q -v ON_ERROR_STOP=1 -f database/migrations/0001_schema.sql
psql -U postgres -d pharmacy_test -q -v ON_ERROR_STOP=1 -f database/migrations/0002_doctor_schedule_prescription_email.sql
psql -U postgres -d pharmacy_test -q -v ON_ERROR_STOP=1 -f database/migrations/0003_counter_lock_licences_return_approval.sql
psql -U postgres -d pharmacy_test -q -v ON_ERROR_STOP=1 -f database/migrations/0004_master_data_fields.sql
psql -U postgres -d pharmacy_test -q -v ON_ERROR_STOP=1 -f database/migrations/0005_money_permission_modules.sql
psql -U postgres -d pharmacy_test -q -v ON_ERROR_STOP=1 -f database/migrations/0006_pharmacist_pin.sql
psql -U postgres -d pharmacy_test -q -v ON_ERROR_STOP=1 -f database/migrations/0007_tax_status.sql
psql -U postgres -d pharmacy_test -q -v ON_ERROR_STOP=1 -f database/migrations/0008_legal_name_change.sql
psql -U postgres -d pharmacy_test -q -v ON_ERROR_STOP=1 -f database/migrations/0009_account_security.sql
psql -U postgres -d pharmacy_test -q -v ON_ERROR_STOP=1 -f database/migrations/0010_invitation_approval.sql
psql -U postgres -d pharmacy_test -q -v ON_ERROR_STOP=1 -f database/migrations/0011_plus_addresses.sql
psql -U postgres -d pharmacy_test -f database/test.sql
dropdb -U postgres pharmacy_test
```

## Folders

| Folder | Holds |
| --- | --- |
| `src/config` | Settings from `.env`, checked at start-up |
| `src/common` | The shared error shape and hashing |
| `src/database` | Connection pool and `withContext`, the transaction every query runs in |
| `src/health` | Live and ready checks |
| `src/modules` | One folder per feature, with `api` and `application`; `auth`, `store`, `user` and `role` are built |
| `database/migrations` | Numbered SQL files |
| `database/test.sql` | Checks of the database rules |
| `docs` | Status, architecture and decisions |

## Rules

- Read and write owner data only inside `DatabaseService.withContext`. It sets the owner, user and stores for row-level security.
- Money is whole paise. Stock is whole single units.
- Only the inventory module writes stock.
- Refuse a request with `ApiException`, so every error has `code`, `field` and `message`.
- Later database changes are new numbered files. Never edit one that has already run.

## Build order

1. Foundation: sign-in, sessions, permission check, audit
2. Setup: owners, stores, users, medicines, suppliers, doctors, customers
3. Stock: opening import, purchases, orders, expiry, adjustments
4. Billing: save, approval, prescription, park
5. After the sale: cancel, return, credit
6. Oversight: H1 register, reports, exports, audit viewer

OPD appointments and the patient portal are in the database but have no place in the handoff's build order yet.
