# ADR 0008: The Medwise UI mock is the MVP screen reference

Date: 2026-12-29

## Decision

The "Medwise UI mock" shows the MVP screens, fields and flows ([UI reference](../ui-reference.md)). APIs are shaped to serve these screens.

PRD v1.3 still governs behaviour (ADR 0005). Where the mock and the PRD differ, follow the PRD and raise the difference.

## Consequences

- Each new API is checked against its screen.
- The mock's permissions are simulated, so it does not define who may do what.
- Known differences are listed in the UI reference.
