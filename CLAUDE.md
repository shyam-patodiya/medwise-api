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

## Git rules (override any skill)
- Never commit or push without asking me first. Approval covers that one time only.
- No AI attribution anywhere: no Claude or AI mentions, "Generated with" lines,
  Co-Authored-By trailers or session links in code comments, commit messages or
  pull request descriptions.

## Skills (use without being asked)
- Any feature or fix: incremental-implementation, test-driven-development
- Screen or component: frontend-ui-engineering, accessibility-engineering
- Endpoint or contract: api-and-interface-design
- Sign-in, permissions, tenant data, money, prescriptions: security-and-hardening, doubt-driven-development
- Framework or library usage: source-driven-development
- Something broke: debugging-and-error-recovery
- Before merge: code-review-and-quality
- Slow screen or query: performance-optimization
- CI, deploy, release: ci-cd-and-automation, shipping-and-launch, observability-and-instrumentation, git-workflow-and-versioning
- Decisions: documentation-and-adrs (use docs/adr/)

## Project rules override skills
- Requirements come from the Final MVP PRD:
  https://docs.google.com/document/d/1KqZFjh2gU7duOKGyrX02qTd5x8EALHg3MKpdTDEUeLg/edit
  Do not create SPEC.md or tasks/ files.
- Track progress only in `docs/status.md` and `docs/mvp-checklist.md`. Keep repo docs as .md and update them as part of the work.
- No feature flags unless asked.
- Build nothing that is absent from the PRD. Label extra ideas as suggestions that need my approval.
- Keep the PRD's module names, role names and requirement IDs.
- Do not change scope or an established decision without my approval.
- Enforce permissions, pricing, compliance and data isolation as explicit business rules on the server, never only in the UI.
- Say clearly what is simulated or mock and what works for real with server enforcement.

## Scenario testing
- Before coding a module, list scenarios by PRD ID: success, role refused, other
  owner's or store's data, bad input, double submit, expired session. For stock
  and billing add expired batch, short stock and Schedule H1 without a pharmacist.
- Web: e2e/*.spec.ts. API: test/*.e2e-spec.ts on real PostgreSQL with
  TEST_ADMIN_DATABASE_URL set, or sign-in tests are skipped.
- Report passed, failed and skipped. Never skip or weaken a test to pass.

## Done means
- npm run lint, npm run build, npm test, npm run test:e2e
  (database changes: also database/test.sql on a throwaway database)
