# Project status

Last updated: 2026-12-29

## Built

- NestJS 12 project (ESM, TypeScript 6, Vitest, oxlint).
- Schema: migrations 0001 to 0003 (43 tables), with 94 rule checks in `database/test.sql`.
- Database access with `withContext`, one error shape, health routes, Swagger at `/api/docs`.
- Sign-in (`auth`): code by mobile or email, sessions, store choice, PIN switch, counter lock (ADR 0011), rate limits, permission guard and audit entries. 
- Setup: store profile, settings and labels (`store`, Owner only; the Owner also adds stores and sets account switches), users (`user`) and roles (`role`), with audit entries and the Store Administrator limits, following PRD v1.4 (ADR 0010). The profile holds the logo and further licence numbers (ADR 0012). A Store Administrator edits a role only if they manage every store that uses it (ADR 0009).
- The other module folders are empty.

## Not built

- The Logicwise console (creating owners and stores). `database/seed-dev.sql` makes demo data instead.
- The audit log viewer.
- The v1.4 return workflows (DEC-39 to DEC-42): they come with billing and need new tables.
- Store suspension and a console to change plans.
- An SMS provider. Email codes go by SMTP (ADR 0007). An SMS code is logged in development and refused with 503 in production.

## Next

The rest of setup: medicines, suppliers, doctors and customers (SC-09 to SC-13).
