# MVP UI reference

The MVP screens are the "Medwise UI mock": https://claude.ai/artifact/CjbTQiEBgDwQrUq43nRwQG (version 1798457960-d756, read on 2026-12-29).

The mock uses fictional data and simulated permissions. Use it for the screens, fields and flows. Where it differs from the PRD, the PRD governs ([ADR 0008](adr/0008-ui-mock-reference.md)).

Before you build an API, open its screen in the mock and return what the screen shows and accepts.

## Screens and backend

API: ✅ covers the screen, 🟡 covers part of it, ⬜ none yet. Requirement detail is in the [MVP checklist](mvp-checklist.md).

| Menu group | Screen | Route | API |
| --- | --- | --- | :-: |
| | Sign in | `/signin` | 🟡 no SMS provider |
| | Home | `/` | ⬜ |
| Transactions | Billing counter | `/billing` | ⬜ |
| Transactions | Invoice management | `/bills` | ⬜ |
| Transactions | Customers | `/customers` | ⬜ |
| Transactions | Doctors | `/doctors` | ⬜ |
| Transactions | Appointments | `/appointments` | ⬜ |
| Purchases | Purchase entry | `/purchases` | ⬜ |
| Purchases | Purchase orders | `/orders` | ⬜ |
| Purchases | Suppliers | `/suppliers` | ⬜ |
| Inventory | Medicine catalogue | `/catalogue` | ⬜ |
| Inventory | Stock by batch | `/stock` | ⬜ |
| Inventory | Stock adjustment and count | `/adjust` | ⬜ |
| Inventory | Opening stock import | `/opening` | ⬜ |
| Inventory | Near expiry and expired | `/expiry` | ⬜ |
| Compliance | Schedule H1 register | `/h1` | ⬜ |
| Reports | Reports | `/reports` | ⬜ |
| Reports | Owner dashboard | `/dashboard` | ⬜ |
| Reports | Data export | `/export` | ⬜ |
| Users | Users | `/users` | ✅ |
| Users | Roles and permissions | `/roles` | ✅ |
| Users | Audit log | `/audit` | 🟡 role history only |
| Setup | Store profile | `/store` | ✅ |
| Setup | Menu labels | `/labels` | ✅ |
| Platform | Customer console | `/console` | ⬜ |
| | Patient portal | `/portal` | ⬜ |

## Differences found in the screens that have an API

Seen in the text of the mock. Nothing in the backend was changed for them.

| Topic | Mock | Backend now |
| --- | --- | --- |
| Who edits the store profile and settings | A role with the edit right on User management | Owner only |
| Who edits menu labels | A role with the edit right on Permission matrix | Owner only |
| Expiry warning days | 7 to 180 | 1 to 365 |
| H1 register retention | At least 3 years | 1 to 20 years |
| Thermal receipt width | 80 mm option | 48 to 120 mm |
| Wrong sign-in codes | Wait 15 minutes | Locked for 5 minutes |
| PIN set by an admin | User changes it on first use | No forced change |
