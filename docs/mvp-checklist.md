# MVP checklist

Every requirement of the Final MVP PRD v1.4 (with ORG-06 and BIL-20), section 8, and where it stands. The PRD governs; this file only tracks progress. It covers this backend; screens belong to the frontend.

Last updated: 2026-12-31 (rechecked: build, lint, 25 unit, 56 end-to-end and 94 database checks passed)

## Development done so far

### Backend (this project)

| Area | Built |
| --- | --- |
| Project | NestJS 12, PostgreSQL with row-level security, migrations 0001 to 0010 (51 tables), Swagger at `/api/docs` |
| Sign-in | Email or mobile code, attempt limits, idle timeout, store choice, PIN switch, counter lock |
| Roles and permissions | Three default roles and Cashier, 12 permission modules, custom roles, delegation limits, change history, safe deactivation |
| Users | Add, edit, disable, reset PIN, search, roles for each store |
| Store | Profile with logo and licence numbers, settings, account switches, label words, add store (also the first one) |
| Audit | 4 | 2 | 2 | 0 | 0 |
| Structure | Standard module layout checked by a test (ADR 0013) |
| Suppliers and doctors | List, add, change, switch off; doctor times for each store |
| Patients | 11 | 2 | 1 | 7 | 1 |
| Medicine catalogue | 10 | 8 | 1 | 0 | 1 |

### Screens (`medwise-web`)

The frontend tracker records every screen as built on sample data. Only the first four call this backend, and the Product Owner checked them in the browser on 29 December 2026.

| Screen | Connected | Tested in the UI | Left |
| --- | --- | --- | --- |
| Sign in and store choice | Yes | Yes, 29 Dec | SMS |
| Roles and permissions | Yes | Yes, 29 Dec | |
| Users | Yes | Yes, 29 Dec | |
| Store profile and settings | Yes | Yes, 29 Dec | Frontend cannot send the logo and other licence numbers yet |
| Suppliers, doctors, patients, catalogue | No | No | API is ready (`docs/api-master-data.md`); the frontend needs adapters |

### Not started as APIs

Catalogue import, inventory, purchase, billing, prescription, reports, OPD appointments, patient portal, Logicwise console.

## How to read it

- ✅ Done: works through the API (or is fully enforced by the database where no API is needed).
- 🟡 Partly: some of it works; the last column says what is left.
- 🗄️ Database only: the tables or rules exist in the migrations, but there is no API yet. Treat as pending.
- ⬜ Not started. ⏸ Later: tier C or D, not part of 5 February 2027.
- Tier A is must, B is committed (both due 5 February 2027), C is deferred, D is future.

"Done" means built, not signed off: the PRD also asks for each requirement to pass its acceptance criteria (section 10) in the QA report.

When a requirement is finished or changed, update its row, the totals and the date.

## Totals for tier A and B (due 5 February 2027)

| | Total | ✅ Done | 🟡 Partly | 🗄️ Database only | ⬜ Not started |
| --- | --: | --: | --: | --: | --: |
| Tier A | 104 | 32 | 17 | 41 | 14 |
| Tier B | 32 | 10 | 2 | 12 | 8 |
| **A and B** | 136 | 42 | 19 | 53 | 22 |

## By module (tier A and B)

| | Total | ✅ Done | 🟡 Partly | 🗄️ Database only | ⬜ Not started |
| --- | --: | --: | --: | --: | --: |
| Platform | 7 | 2 | 4 | 1 | 0 |
| Authentication | 7 | 6 | 1 | 0 | 0 |
| Permission matrix | 9 | 7 | 2 | 0 | 0 |
| Audit | 4 | 1 | 3 | 0 | 0 |
| Customer console | 5 | 0 | 2 | 1 | 2 |
| Organisation and store | 6 | 4 | 2 | 0 | 0 |
| User management | 6 | 6 | 0 | 0 | 0 |
| Medicine catalogue | 10 | 0 | 0 | 9 | 1 |
| Suppliers | 2 | 2 | 0 | 0 | 0 |
| Doctors and OPD appointments | 5 | 3 | 0 | 2 | 0 |
| Patients | 11 | 0 | 0 | 10 | 1 |
| Inventory | 14 | 0 | 0 | 13 | 1 |
| Purchase | 5 | 0 | 0 | 4 | 1 |
| Billing | 16 | 0 | 2 | 11 | 3 |
| Prescription and compliance | 8 | 0 | 0 | 8 | 0 |
| Reports | 11 | 0 | 0 | 6 | 5 |
| Non-functional | 10 | 0 | 2 | 0 | 8 |

## Suggested order of pending work

Follows PRD section 21 (module dependencies).

1. Frontend adapters for suppliers, doctors, patients and catalogue; then catalogue import.
2. Inventory (stock ledger) and purchase entry.
3. GST calculation and bill lifecycle, then billing.
4. Prescription and compliance.
5. Reports and OPD appointments.
6. Console API (create Owner accounts), audit viewer, patient portal.
7. SMS provider, hosting, backup, monitoring, security and speed tests.

## Requirements

### Platform

| ID | Requirement | Tier | Status | What is there or left |
| --- | --- | :-: | --- | --- |
| PLT-01 | Tenant hierarchy | A | ✅ Done | Owner and store keys on the tables |
| PLT-02 | Database tenant isolation | A | 🟡 Partly | Row-level security, rule checks and one cross-owner test. Left: full cross-owner and cross-store suite run on every build |
| PLT-03 | Store-level scope | A | ✅ Done | Roles are per user per store |
| PLT-04 | System Administrator access to customer data | A | 🗄️ Database only | Consent date and a logged patient view. Left: Logicwise console |
| PLT-05 | Settings, not hard-coded values | A | 🟡 Partly | Store settings API with defaults. Left: age-restricted list (age limits are set per medicine, no catalogue API) |
| PLT-06 | Menu, home page and label dictionary | B | 🟡 Partly | Label words API, used by the Names tab. Left: home page figures from real data, account ID and account filter in console |
| PLT-07 | No hard deletes | A | 🟡 Partly | Users and roles are only deactivated; database refuses bill delete. Left: apply in each new module |
| PLT-08 | Theme presets and theme import | D | ⏸ Later |  |

### Authentication

| ID | Requirement | Tier | Status | What is there or left |
| --- | --- | :-: | --- | --- |
| AUT-01 | Mobile number and one-time code sign-in | A | 🟡 Partly | Code sign-in works. Left: SMS provider |
| AUT-02 | Code attempt limits | A | ✅ Done | Expiry, 3 tries, resend and hourly limits; the screen is told how long to wait |
| AUT-03 | Idle timeout | A | ✅ Done | Idle timeout from store settings, sent to the screen with the PIN length |
| AUT-04 | Personal PIN to switch users | A | ✅ Done | PIN switch, PIN lock and counter lock held by the server (ADR 0011) |
| AUT-05 | Immediate disable | A | ✅ Done | Disabled user loses sessions at once. Account suspension has no console yet |
| AUT-06 | Email one-time code | B | ✅ Done | Email code by SMTP, to confirmed contacts only. SMS has no provider, so mobile codes are not sent |
| AUT-07 | Invitation link and customer self-setup | D | ⏸ Later |  |
| AUT-08 | Sign-in events logged | A | ✅ Done | Sign-in, failure, PIN switch and lock are logged |
| AUT-09 | Business-email default | C | ✅ Done | Email or mobile accepted |

### Permission matrix

| ID | Requirement | Tier | Status | What is there or left |
| --- | --- | :-: | --- | --- |
| RBA-01 | Modules by actions | A | ✅ Done | 12 modules by 6 actions, with the money modules of DEC-45 to DEC-48 |
| RBA-02 | Default role templates | A | 🟡 Partly | Default values of PRD v1.4 (Owner approves on Billing) are in code, dev seed and migration 0003. Left: create them when an Owner account is created |
| RBA-03 | Create and update custom roles | A | ✅ Done | Copy, create and update roles |
| RBA-04 | Delegation limits | A | ✅ Done | Delegation limits, including shared roles (ADR 0009); refusals logged |
| RBA-05 | Locked rules | A | 🟡 Partly | No hard delete and audit hold; Schedule X and approval are database rules. Left: billing API |
| RBA-06 | Server-side permission check | A | ✅ Done | Guard checks every built route. Keep for new routes |
| RBA-07 | Matrix editor screen | B | ✅ Done | Role and history APIs; grid screen in medwise-web, checked in the UI |
| RBA-08 | Change history | A | ✅ Done | Role changes keep who, when, reason, before and after |
| RBA-09 | Reason for deviating from preset | B | ✅ Done | Reason up to 100 characters |
| RBA-10 | Safe role deactivation | C | ✅ Done | Role in use cannot be deactivated |

### Audit

| ID | Requirement | Tier | Status | What is there or left |
| --- | --- | :-: | --- | --- |
| AUD-01 | Append-only audit log | A | 🟡 Partly | Sign-in, user, role, store, settings, blocked. Left: price, GST, schedule, stock, bill and approval events |
| AUD-02 | Blocked attempts logged | A | 🟡 Partly | Permission and delegation refusals. Left: Schedule X and age refusals |
| AUD-03 | Audit viewer and export | B | ✅ Done | Filtered list and CSV export for the Owner. The frontend does not call it yet; Logicwise view comes with the console |
| AUD-04 | Audit retention | A | ✅ Done | Log cannot be changed and nothing removes it |
| AUD-05 | Audit roll-ups | D | ⏸ Later |  |

### Customer console

| ID | Requirement | Tier | Status | What is there or left |
| --- | --- | :-: | --- | --- |
| SAC-01 | Create Owner account | A | 🗄️ Database only | Account table. Left: console API; dev seed makes demo accounts |
| SAC-02 | Create and suspend stores | A | 🟡 Partly | Owner creates stores. Left: suspend a store, Logicwise creates stores |
| SAC-03 | Plan and store limit | A | 🟡 Partly | Store limit enforced with message. Left: console to set plan, limit, renewal date |
| SAC-04 | Onboarding runbook | A | ⬜ Not started |  |
| SAC-05 | Time-boxed support access | C | ⏸ Later |  |
| SAC-06 | Operating cost per Owner | C | ⏸ Later |  |
| SAC-07 | Platform health | C | ⏸ Later |  |
| SAC-08 | Subscription renewal alerts | C | ⏸ Later |  |
| SAC-09 | Customer console screen | B | ⬜ Not started | Screen |

### Organisation and store

| ID | Requirement | Tier | Status | What is there or left |
| --- | --- | :-: | --- | --- |
| ORG-01 | Store profile | A | ✅ Done | Profile API with logo and licence numbers (ADR 0012). Printing them comes with billing |
| ORG-02 | Licence data validity | A | 🟡 Partly | GSTIN format checked. Left: licence required before printing a bill |
| ORG-03 | Store attributes | B | ✅ Done | State, city, opening date, store code |
| ORG-04 | Store switcher | A | ✅ Done | Store choice API; showing the active store is a screen task |
| ORG-05 | Structured store ID | B | ✅ Done | Codes like MH-PUN-R-001. Official city code list still to come (DEC-26) |
| ORG-06 | Legal entity and store tax profile | A | 🟡 Partly | Legal entity, GST registrations, status check, posting state and legal name change. The copy on bills comes with billing. The frontend does not call it yet |

### User management

| ID | Requirement | Tier | Status | What is there or left |
| --- | --- | :-: | --- | --- |
| USR-01 | Owner creates Store Administrator | A | ✅ Done |  |
| USR-02 | Staff users | A | ✅ Done | Added as an invitation: no access until they confirm a contact and set a PIN; the Owner approves invitations made by others (DEC-54, DEC-56, ADR 0018 and 0019). The frontend does not show invitations yet |
| USR-03 | Pharmacist role control | A | ✅ Done | Only the Owner; licence number required and its history kept (DEC-51). The licence on each approval comes with billing |
| USR-04 | Staff list | A | ✅ Done | With role, status, last sign-in |
| USR-05 | Reassign stores | A | ✅ Done |  |
| USR-06 | Reset PIN and edit user | A | ✅ Done | Sign-in contacts and PIN belong to the person; contact change and recovery built (DEC-53, DEC-54, ADR 0018). The frontend does not call these yet |
| USR-07 | Attendant IDs without access | D | ⏸ Later |  |

### Medicine catalogue

| ID | Requirement | Tier | Status | What is there or left |
| --- | --- | :-: | --- | --- |
| CAT-01 | Medicine record | A | ✅ Done | Catalogue API with age limits and MRP |
| CAT-02 | Owner-level catalogue | A | ✅ Done | One catalogue for all stores of the owner |
| CAT-03 | Search | A | 🟡 Partly | Search by brand and generic with spelling mistakes. Left: speed check on a large catalogue |
| CAT-04 | Barcode lookup | A | ✅ Done | A barcode in the search finds its item; one barcode for each item |
| CAT-05 | Import | A | ⬜ Not started | CSV or Excel import |
| CAT-06 | Edit control | A | ✅ Done | Permission check; schedule, GST and MRP changes are logged |
| CAT-07 | Deactivate | A | ✅ Done | Switched off, never deleted |
| CAT-08 | Store-level price override | C | ⏸ Later |  |
| CAT-09 | Item type | B | ✅ Done | Medicine, other product, lab test, consultation |
| CAT-10 | Lab tests as items | B | ✅ Done | Lab tests in the catalogue. Billing them comes with billing |
| CAT-11 | Doctor time as an item | B | ✅ Done | Consultation linked to its doctor |
| CAT-12 | Manufacturer master, supplier portal and AI substitute suggestion | D | ⏸ Later |  |

### Suppliers

| ID | Requirement | Tier | Status | What is there or left |
| --- | --- | :-: | --- | --- |
| SUP-01 | Supplier master | A | ✅ Done | Supplier API |
| SUP-02 | Edit and deactivate supplier | A | ✅ Done | Edit and deactivate |
| SUP-03 | Rate contracts and credit terms | D | ⏸ Later |  |

### Doctors and OPD appointments

| ID | Requirement | Tier | Status | What is there or left |
| --- | --- | :-: | --- | --- |
| DOC-01 | Doctor master | A | ✅ Done | Doctor API |
| DOC-02 | Shared doctor master | A | ✅ Done | One doctor master for all stores of the owner |
| DOC-03 | Doctor add approval and commission | C | ⏸ Later |  |
| OPD-01 | Doctor schedule | B | ✅ Done | Days and slots for each store. The check against booked visits comes with booking |
| OPD-02 | Appointment booking | B | 🗄️ Database only |  |
| OPD-03 | OPD bill and day list | B | 🗄️ Database only |  |

### Patients

| ID | Requirement | Tier | Status | What is there or left |
| --- | --- | :-: | --- | --- |
| CUS-01 | Patient register | A | 🟡 Partly | Register, search and edit. Left: speed check on many patients |
| CUS-02 | Consent record | A | ✅ Done | Consent with date and person; details are refused without it |
| CUS-03 | Edit patient | A | ✅ Done | Name, address, age or date of birth |
| CUS-04 | Walk-in patient | A | 🗄️ Database only |  |
| CUS-05 | Merge and removal on request | C | ⏸ Later |  |
| CUS-06 | Portal sign-up and sign-in | B | 🗄️ Database only | Patient portal |
| CUS-07 | Portal password reset | B | ⬜ Not started | Patient portal |
| CUS-08 | Past bills | B | 🗄️ Database only | Patient portal. PDF download not started |
| CUS-09 | Prescriptions on file | B | 🗄️ Database only | Patient portal |
| CUS-10 | Family members | B | 🗄️ Database only | Patient portal |
| CUS-11 | Profile and photo | B | 🗄️ Database only | Patient portal |
| CUS-12 | Portal privacy | B | 🗄️ Database only | Patient portal |
| CUS-13 | Insurer sharing and insurer switch | D | ⏸ Later |  |

### Inventory

| ID | Requirement | Tier | Status | What is there or left |
| --- | --- | :-: | --- | --- |
| INV-01 | Batch stock | A | 🗄️ Database only |  |
| INV-02 | Append-only dated stock ledger | A | 🗄️ Database only | Stock movement ledger |
| INV-03 | Pack and loose units | A | 🗄️ Database only |  |
| INV-04 | Batch picking | A | 🗄️ Database only | Batch expiry index. Left: pick earliest expiry first |
| INV-05 | Expiry control | A | 🗄️ Database only |  |
| INV-06 | Adjustments and counts | A | 🗄️ Database only |  |
| INV-07 | Negative stock | A | 🗄️ Database only |  |
| INV-08 | Opening stock import | A | 🗄️ Database only | Opening movement type. Left: CSV or Excel import |
| INV-09 | Store separation | A | 🗄️ Database only |  |
| INV-10 | Expiry lists | A | 🗄️ Database only | Batch expiry dates. Left: expiry lists |
| INV-11 | Stock status | B | 🗄️ Database only | Low-stock level on the item. Left: status and alerts |
| INV-12 | Stock breakup | B | ⬜ Not started |  |
| INV-13 | Central master and city godowns | D | ⏸ Later |  |
| INV-14 | Transfers between stores | D | ⏸ Later |  |
| INV-15 | Reversal with replay | A | 🗄️ Database only | Reversal rule in database. Left: replay logic |
| INV-16 | Expiry-triggered workflow | D | ⏸ Later |  |
| INV-17 | Nearby-store stock view | D | ⏸ Later |  |
| INV-18 | Items without stock | B | 🗄️ Database only |  |

### Purchase

| ID | Requirement | Tier | Status | What is there or left |
| --- | --- | :-: | --- | --- |
| PUR-01 | Purchase entry | A | 🗄️ Database only |  |
| PUR-02 | Stock-in posting | A | 🗄️ Database only | Ledger takes purchase movements. Left: post them on save |
| PUR-03 | Scanner on stock-in | A | ⬜ Not started | Scanner on purchase screen |
| PUR-04 | Edit and cancel purchase | A | 🗄️ Database only | Cancel fields and reversal movements. Left: correct or cancel |
| PUR-05 | Purchase order and partial receipts | B | 🗄️ Database only |  |
| PUR-06 | Procurement indent and approval chains | D | ⏸ Later |  |
| PUR-10 | Quality inspection at receiving | D | ⏸ Later |  |
| PUR-11 | System-to-system receiving | D | ⏸ Later |  |

### Billing

| ID | Requirement | Tier | Status | What is there or left |
| --- | --- | :-: | --- | --- |
| BIL-01 | Bill builder | A | 🗄️ Database only | Bill tables. Left: bill builder |
| BIL-02 | Pricing and discount | A | 🗄️ Database only | Left: price and discount calculation |
| BIL-03 | GST | A | 🗄️ Database only | Left: GST calculation |
| BIL-04 | Bill content | A | 🗄️ Database only |  |
| BIL-05 | Bill numbering | A | 🗄️ Database only | Number series |
| BIL-06 | Payments | A | 🗄️ Database only |  |
| BIL-07 | Printing | A | 🟡 Partly | Store bill format setting. Left: printing |
| BIL-08 | Park and resume | A | 🗄️ Database only |  |
| BIL-09 | Cancel (Reversal) bill | A | 🗄️ Database only |  |
| BIL-10 | Patient return | A | 🗄️ Database only | Credit note and quarantine. PRD v1.4 (DEC-39, DEC-40) adds pharmacy error returns: tables still to add |
| BIL-11 | Patient credit ledger | B | 🗄️ Database only |  |
| BIL-12 | Atomic save | A | 🗄️ Database only | Repeat request cannot make a second bill. Left: one-transaction save |
| BIL-13 | Column show or hide | B | ⬜ Not started | Screen |
| BIL-14 | Per-counter series | C | ⏸ Later |  |
| BIL-15 | WhatsApp bill | C | ⏸ Later |  |
| BIL-16 | UPI QR on bill | D | ⏸ Later |  |
| BIL-17 | Delivery and pickup | D | ⏸ Later |  |
| BIL-18 | Return and cancellation policy switch | B | 🟡 Partly | Account switch API. Left: enforce it in returns and cancel |
| BIL-20 | Store credit | B | ⬜ Not started | Needs new tables, with billing |
| BIL-19 | Logo and footer on the bill | B | ⬜ Not started | Logo and footer on the bill |

### Prescription and compliance

| ID | Requirement | Tier | Status | What is there or left |
| --- | --- | :-: | --- | --- |
| RXC-01 | Schedule drives the bill screen | A | 🗄️ Database only |  |
| RXC-02 | Pharmacist PIN approval | A | 🗄️ Database only | Database checks the approver. Left: PIN approval |
| RXC-03 | Prescription details | A | 🗄️ Database only | Left: also photo upload |
| RXC-04 | H1 register entry | A | 🗄️ Database only |  |
| RXC-05 | Schedule X and narcotic block | A | 🗄️ Database only | Left: block and log in the API |
| RXC-06 | H1 register view and export | A | 🗄️ Database only | Left: view and export. Retention setting exists |
| RXC-07 | Age checks | A | 🗄️ Database only |  |
| RXC-08 | Cannot be skipped | A | 🗄️ Database only |  |
| RXC-09 | Compliance AI agent | D | ⏸ Later |  |
| RXC-10 | E-prescription | D | ⏸ Later |  |
| RXC-11 | Schedule X licence setting | D | ⏸ Later |  |
| RXC-12 | Doctor details from the prescription image | D | ⏸ Later |  |

### Reports

| ID | Requirement | Tier | Status | What is there or left |
| --- | --- | :-: | --- | --- |
| REP-01 | Daily sales | A | 🗄️ Database only |  |
| REP-02 | GST summary | A | 🗄️ Database only |  |
| REP-03 | Stock report | A | 🗄️ Database only |  |
| REP-04 | Expiry reports | A | 🗄️ Database only | Batch expiry dates. Left: report |
| REP-05 | Date filters and Excel export | A | ⬜ Not started |  |
| REP-06 | Reports menu by permission | A | ⬜ Not started |  |
| REP-07 | Multi-store filter and PDF export | B | ⬜ Not started |  |
| REP-08 | Server-side report permission | A | ⬜ Not started |  |
| REP-09 | Aggregated all-stores owner view | A | 🗄️ Database only |  |
| REP-10 | Configurable owner dashboard | A | 🗄️ Database only | Layout table. Left: API and screen |
| EXP-01 | Owner data export | B | ⬜ Not started |  |

### Non-functional

| ID | Requirement | Tier | Status | What is there or left |
| --- | --- | :-: | --- | --- |
| NFR-01 | Counter speed | A | ⬜ Not started | Speed targets not measured |
| NFR-02 | Concurrency | A | ⬜ Not started |  |
| NFR-03 | Security baseline | A | 🟡 Partly | Hashed codes, attempt limits, row security. Left: HTTPS, encryption at rest, OWASP checks |
| NFR-04 | Backup and restore | A | ⬜ Not started |  |
| NFR-05 | Hosting and environments | A | ⬜ Not started |  |
| NFR-06 | Availability | A | ⬜ Not started |  |
| NFR-07 | Monitoring and alerts | A | ⬜ Not started | Only health routes exist |
| NFR-08 | Devices | A | ⬜ Not started | Screen and printer testing |
| NFR-09 | Language | D | ⏸ Later |  |
| NFR-10 | Operational runbook | A | ⬜ Not started |  |
| NFR-11 | Data protection (DPDP) | A | 🟡 Partly | Consent fields in database. Left: notice, access, erasure, breach steps |
| NFR-12 | Offline billing | D | ⏸ Later |  |

## Completion conditions (PRD 24.1)

- [ ] FC-01 Every tier A and B requirement passes its acceptance criteria
- [ ] FC-02 Five core flows pass end to end on staging
- [ ] FC-03 Zero cross-owner and cross-store reads in the automated suite
- [ ] FC-04 Every cell of the permission matrix tested
- [ ] FC-05 Stock on hand equals the sum of movements
- [ ] FC-06 Bills and GST match the hand-calculated dataset
- [ ] FC-07 Every audited event has a test; the log cannot be edited
- [ ] FC-08 Approval workflows tested for every refusal
- [ ] FC-09 No open critical or high defect
- [ ] FC-10 Deployed by pipeline, smoke test passes, rollback rehearsed
- [ ] FC-11 Restore from backup passes a data check
- [ ] FC-12 First customer's catalogue and opening stock load; runbook complete
- [ ] FC-13 Product Owner and QA lead sign go/no-go

Production readiness (PRD 24.2: load test, availability, live SMS, pilot and so on) comes after these.
