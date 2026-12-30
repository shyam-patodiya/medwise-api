# API contract review

Date: 2026-12-30. Source of rules: Final MVP PRD v1.4 (a working candidate, not signed off). Compared: the handover document "Medwise MVP - Frontend to Backend Handover", `medwise-web` at 1242380, and this backend. Read from documents and code; the screens were not run against the server.

## Mismatches

| # | Mismatch | State |
| --- | --- | --- |
| 1 | Store profile and settings could be read by the Owner only; the contract lets every person of the store read them | Fixed |
| 2 | No Logicwise (console) side existed, so no store's tax status could be checked | Started: tax checks only. Accounts and support access are not built |
| 3 | The Owner can still type a GSTIN on the store and account. ORG-01 and ORG-06 take it from the GST registration. A typed GSTIN does not change the tax status | Open: needs the screen to stop sending it |
| 4 | A suspended or cancelled registration: the PRD allows it with a CA's confirmation, the screen always refuses | Refused, as the screen does (Q-56) |
| 5 | Screens export with `pageSize` up to 100000; the server allows 100 | Open: use server export calls |
| 6 | `PUT /auth/pin`, PIN reset and the tax calls are not called by the screen yet | Frontend work |
| 7 | Session token in the browser instead of an HttpOnly cookie (NFR-03) | Open: needs both sides together |
| 8 | OPD cancel uses the Edit right in the contract; the permission matrix has Cancel | Decide before OPD |
| 9 | A repeated request key with other content must be refused; the screen's sample service does so for dues, refunds and store credit only | To build into billing and money calls |

## Decided

- 2026-12-30: one patient for each phone number in an account, as the server does now. The sample service of the screen allows another name on the same number and has to follow.

## Not to be built as listed

`AuditService.record` (the server writes the log), `DuesService.check`, `CatalogueImportService.items` and `saveItem` (same as the catalogue calls), `AuthService.discard` (browser only). Chargebacks rest on DEC-49 alone, with no requirement ID.

## Requirements with no operation in the contract

PLT-04 (consent for Logicwise access), NFR-11 (access and erasure), REP-05, REP-07 and RXC-06 server export, CUS-08 (PDF download), INV-11 (low stock alert). PLT-06: a pharmacist cannot call the daily report that the home page uses.

## Open decisions

| Item | What stays blocked or configurable |
| --- | --- |
| Q-56 | Advances, store credit, posting at an unregistered store |
| Q-57 | Money of an earlier GST registration |
| Q-54, DEC-32, Q-50 | Credit notes, return figures, GST split and rounding |
| Q-55 | Returned goods never go back to saleable stock |
| DEC-31 | How long patient and register data is kept |
| DEC-23, DEC-26, DEC-30 | Print formats, city codes, hosting location |
| DEC-18 | The PRD puts SMS in the MVP; only email works |
| ORG-06 | Where certificate pictures are stored; correcting a wrong PAN or a wrong check; closing a legal entity |

## Module order

| # | Module | Requirements | Depends on | State |
| --- | --- | --- | --- | --- |
| 1 | Legal entity and tax status | ORG-06, BR-36 | Stores | Status, check and legal name change built. The copy on bills comes with billing |
| 2 | Inventory and stock | INV-01 to INV-15 | Medicines | Next |
| 3 | Purchases | PUR-01 to PUR-05 | 1, 2 | |
| 4 | Billing and compliance | BIL, RXC | 1, 2 | |
| 5 | Dues, returns, refunds, store credit | BR-31 to BR-43 | 4 | |
| 6 | Reports | REP, EXP-01 | 4 | |
| 7 | Appointments, patient portal | OPD, CUS-06 to CUS-12 | 4 | |
| 8 | System Administrator console | SAC | 1 | |
