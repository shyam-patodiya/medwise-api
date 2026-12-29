# ADR 0013: Folders and names follow the textile ERP backend

Date: 2026-12-29

## Context

The Product Owner wants this backend laid out like the textile dyeing mill ERP backend, so a developer can move between the two.

## Decision

Use its folders (`modules/<name>/api`, `api/dto`, `application`, `<name>-lookup`), plural names for controllers and main services, one DTO per file, response DTOs, and Swagger descriptions on every route.

Keep this project's own technical choices: `pg` with SQL migrations and row-level security (ADR 0002), the current routes and methods, and the error shape `{code, field, message}`. The frontend and the database design depend on them.

## Consequences

- No route, request field or response field changed.
- There is no `prisma/` folder; `database/` takes its place.
- Lists stay `GET` with a cursor, not the textile `POST` search with page numbers.
