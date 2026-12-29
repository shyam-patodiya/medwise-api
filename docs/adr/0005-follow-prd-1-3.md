# ADR 0005: PRD v1.3 governs

Status: Accepted
Date: 2026-12-28

The Final MVP PRD v1.3 is the source for behaviour. The handoff and the prototype fill gaps only. The database already matched version 3 of the design, so there is no new migration.

## Changed to match

- Three default roles (Owner, Store Administrator, Pharmacist), with the rights of section 7 (DEC-05, DEC-07, DEC-37).
- Only the Owner gives a role that can add or edit users.
- A new user needs a PIN.
- A reason is needed when a role departs from the preset of its template. A copy keeps the template.
- The Owner adds stores up to the plan limit (DEC-22), and switches returns and loose sale for the account.
- The store profile holds company name, city, district, state and opening date.
- Failed sign-ins carry the number entered, and lockouts are logged (AUT-08).

## Our choice where the PRD is silent

- Codes: 4 in 30 minutes, then one each 5 minutes (from the prototype).
- An unknown mobile gets the same answer as a known one. The prototype says the number is unknown.
- A Store Administrator cannot change a pharmacist, so cannot reset their PIN and switch in as them.
- The Owner can change their own details and PIN. The prototype leaves the Owner account to Logicwise.
- The bill prefix of a new store is three letters of the city, then PU2, PU3.
