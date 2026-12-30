# Project status

Last updated: 2026-12-30

## Built

- NestJS 12 project (ESM, TypeScript 6, Vitest, oxlint).
- Schema: migrations 0001 to 0007 (48 tables), with 94 rule checks in `database/test.sql`.
- Database access with `withContext`, one error shape, health routes, Swagger at `/api/docs`.
- Sign-in (`auth`): code by mobile or email, sessions, store choice, PIN switch, counter lock (ADR 0011), rate limits, permission guard and audit entries. 
- Setup: store profile, settings and labels (`store`, Owner only; the Owner also adds stores and sets account switches), users (`user`) and roles (`role`), with audit entries and the Store Administrator limits, following PRD v1.4 (ADR 0010). The profile holds the logo and further licence numbers (ADR 0012). A Store Administrator edits a role only if they manage every store that uses it (ADR 0009).
- Master data: suppliers, doctors with times for each store, patients with consent, and the medicine catalogue with barcode and typo search (`docs/api-master-data.md`, ADR 0014). The frontend does not call these yet.
- Audit log list and CSV export for the Owner. An Owner with no store signs in and adds the first one. Permission modules for dues and advances, with the Cashier role (ADR 0015). The user list takes a search and gives a total.
- The other module folders are empty.

## Not built

- Catalogue import (CAT-05), and the patient portal account and bill list.
- Frontend adapters for suppliers, doctors, patients and medicines.
- The Logicwise console (creating owners and stores). `database/seed-dev.sql` makes demo data instead.
- The frontend calls for a pharmacist's own PIN and PIN reset (`POST /auth/pin`, `POST /users/:id/pin/reset`): the server has them (ADR 0016).
- Tax status (ORG-06) is partly built: legal name change and the copy kept on each bill are not. Order of the other modules and open decisions: `docs/api-contract-review.md`.
- A session in an HttpOnly cookie: it needs a change in the frontend at the same time.
- The v1.4 return workflows (DEC-39 to DEC-42): they come with billing and need new tables.
- Store suspension and a console to change plans.
- An SMS provider. Email codes go by SMTP (ADR 0007). An SMS code is logged in development and refused with 503 in production.

## Next

Inventory (stock ledger) and purchase entry.
