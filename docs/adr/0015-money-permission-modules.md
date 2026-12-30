# ADR 0015: Money permission modules, and rights a screen does not send

Date: 2026-12-30

## Context

DEC-45 to DEC-48 add three permission modules: payments of dues, apply advances and refund advances. `medwise-web` does not send them yet, and a role change sends the whole list of rights.

## Decision

- The server has 12 modules: `payment`, `advance` and `refund` are added, with a ready-made custom role, Cashier.
- A role change replaces the rights, except that a money module which is not sent keeps its rights. An empty list removes them.
- `advance` and `refund` have no view right of their own.

## Consequences

The role screen of today cannot remove money rights by accident. When the frontend sends all 12 modules, the exception has no effect and can go.
