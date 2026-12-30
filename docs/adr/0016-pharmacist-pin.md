# ADR 0016: A pharmacist's own PIN, and who changes doctors

Date: 2026-12-30

## Context

DEC-51: nobody but the pharmacist may know the PIN that approves. DEC-52: doctors are added and changed only by the Owner and the Pharmacist.

## Decision

- An approver is a person who holds a role with Approve on Compliance in any store.
- `app_user.pin_own` says the person set the PIN themself. A PIN that is not their own is ignored for an approver: not listed at the counter, and the person is asked to set one. This also covers a role that gains the approve right later.
- `POST /auth/pin` sets the own PIN, only in a session that began with a one-time code. `POST /users/:id/pin/reset` (Owner) clears it and ends the person's sessions.
- Approvers who already had a PIN when migration 0006 ran keep it. The Owner can reset any of them.
- Licence changes are kept in `user_licence_history`, and only the Owner makes them.
- Adding and changing a doctor needs Create or Edit on the catalogue, which the Owner and the Pharmacist hold and the Cashier does not.

## Consequences

A custom role given those catalogue rights can also change doctors.
