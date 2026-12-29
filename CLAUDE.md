# Medwise pharmacy operations API

NestJS 12, PostgreSQL 18 with row-level security, `pg`. Multi-tenant: the owner (organisation) is the tenant and has many stores.

Read `docs/status.md` and `docs/architecture/overview.md` before you explore the code.

Rules for every task:

- Follow the layout and naming in `docs/architecture/overview.md` (the same as the textile ERP backend).
- A module owns its tables. Another module never queries them; it calls the exported service.
- Change the database only with a new numbered file in `database/migrations/`. Never edit one that has run.
- Every query on owner data runs in `DatabaseService.withContext()`. The owner, user and stores come from the session, never from the request.
- Every route needs a session. Add `@Public()` only for a route that must be open, with the reason beside it. Protect a business route with `@RequirePermission(module, action)`.
- Refuse a request with `ApiException`, so every error has `code`, `field` and `message`.
- Money is whole paise. Stock is whole single units. Only the inventory module writes stock.
- Every text file uses LF line endings.
- Before you build an API, check its screen in `docs/ui-reference.md`. The PRD governs where they differ.
- Record each real decision as an ADR in `docs/adr/`, and update `docs/status.md` and `docs/mvp-checklist.md` (rows, totals, date) after the code works.
