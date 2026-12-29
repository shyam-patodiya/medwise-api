# ADR 0006: Schedule per store, prescription per bill, unique email

Status: Accepted
Date: 2026-12-28

PRD v1.3, as updated on 28 December, lists `doctor_schedule` as store data and `prescription` beside `prescription_line`. Migration 0002 adds them.

## Decisions

- `doctor_schedule` holds days, hours and slot length for one doctor at one store. The columns leave `doctor`. Saved hours are copied to every store of the owner.
- `prescription` holds doctor, registration number, date and photo once per bill, and cannot be changed. `prescription_line` keeps the pharmacist approval and must use the prescription of its own bill.
- An email belongs to one user, ignoring capitals, so the email code finds one person.
- A doctor still cannot be booked twice for the same time, at any store.
