# ADR 0004: Who may manage users and roles

Status: Accepted; the Cashier, preset and default-role points are replaced by ADR 0005
Date: 2026-12-28

The rules of the handoff are in `modules/role/application/grant-policy.ts`. Where the handoff did not say, we chose:

- A person who is not the Owner may change only a user whose stores are all theirs and whose roles they could give. So a Store Admin cannot reset a pharmacist's PIN and then switch in as them.
- They can still set the PIN or mobile of a Cashier, and so could sign in with billing rights they do not have. The handoff allows giving the Cashier role; review this.
- One person has one role for the chosen stores. The tables allow more; no screen asks for it.
- A reason is required whenever the rights of a role change. The handoff says "differs from its preset", and no presets are stored.
- The role rights in `database/seed-dev.sql` are our reading of the handoff's screen table (DEC-07 is not approved). Creating a real owner needs the console.
- The Owner can change their own details and PIN, but not their role or stores.
