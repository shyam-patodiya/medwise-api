# ADR 0002: SQL migrations and `pg`, not an ORM

Status: Accepted
Date: 2026-12-28

## Decision

The schema is SQL in `database/migrations/`, and services query it with `pg`.

## Why

The rules live in the database: row-level security, triggers, deferred checks and partitions. The schema file states all of them in one place.

## Consequences

Query results need TypeScript types written by hand. The technology stack report proposed Prisma; revisit this if that cost grows. The reference project (textile ERP) uses Prisma.
