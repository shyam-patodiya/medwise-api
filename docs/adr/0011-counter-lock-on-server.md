# ADR 0011: The server holds the counter lock

Date: 2026-12-29

## Context

AUT-04 lets people on a shared counter switch by PIN. A lock that exists only in the browser ends with a reload, and the session behind it stays usable.

## Decision

`POST /auth/session/lock` marks the session. Until a PIN switch or a new sign-in, only `auth/me`, `signout`, `counter-users`, `switch` and the lock itself answer. Every other route returns 403 `COUNTER_LOCKED`.

## Consequences

- A route is closed while locked unless it is marked `@AllowWhenLocked()`.
- The idle timeout still ends a locked session.
- A person with no PIN signs in with a code instead.
