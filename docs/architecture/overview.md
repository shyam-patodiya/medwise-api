# Architecture overview

One NestJS application and one PostgreSQL database, split into business modules.

## Layout

```
src/
  main.ts, app.setup.ts, app.module.ts, swagger.ts
  common/       shared code with no business rules
  config/       env.validation.ts
  database/     pool and withContext
  health/       /api/health/live and /api/health/ready
  modules/<name>/
    <name>.module.ts
    api/          <plural>.controller.ts, guards and decorators
    api/dto/      one DTO per file
    application/  <plural>.service.ts, <name>-errors.ts, with .spec.ts files beside them
  modules/<name>-lookup/  what other modules may ask; no routes
database/migrations/   numbered SQL files
test/                  end-to-end tests
```

## Modules

auth, platform, store, user, role, medicine, supplier, doctor, customer, inventory, purchase, purchase-order, billing, credit-note, appointment, patient-portal, compliance, report, audit.

## Sign-in

Every request passes `AuthGuard`. It reads the session with the sign-in database role (`withAuth`), then loads stores and rights with the application role (`withContext`).

## Naming and API code

The layout and naming follow the textile ERP backend (ADR 0013).

| Thing | Name | Example |
| --- | --- | --- |
| Folder of a module | singular | `modules/store` |
| Controller, main service | plural | `stores.controller.ts`, `StoresService` |
| Create and change DTO | `create-<thing>.dto.ts`, `update-<thing>.dto.ts` | `CreateUserDto` |
| List query | `list-<things>.dto.ts` | `ListUsersDto` |
| Response | `<thing>-item.dto.ts`, `<thing>-response.dto.ts` | `UserItemDto` |

`auth` and `audit` keep a singular name. Every route has `@ApiOperation`, a success response with its DTO, and a response for each error status. A new route that returns data gets a response DTO.

## The rules are tested

`src/architecture.spec.ts` runs with `npm test`. It fails when a file is in the wrong place or has the wrong name, a helper module has routes, a module queries another module's table, or modules import each other in a circle.

## Module rules

- A module owns its tables. Another module calls its exported service.
- Dependencies point inward: `api`, then `application`.
- When only a question about another module's data is needed and importing it would make a circle, add a small `<name>-lookup` module with no routes. A small write that would make a circle gets its own module in the same way (`session-revoke`).
