# Account security: contracts and approach (built 31 December 2026)

31 December 2026. Basis: PRD v1.4, DEC-51, DEC-53, DEC-54, DEC-55. Built as ADR 0018. The table of findings describes the server before the change.

The web copy on this computer (branch 29-dec-2026, commit 1242380, and origin/dev) has no DEC-53 or DEC-54 code. It has only `users.setPin(id, pin)` and `users.resetPin(id)`. These contracts follow the PRD and must be compared with the newer web code once it is pushed.

## What the server does today

| Request point | Finding |
| --- | --- |
| 1. Contact change in `PUT /users/{id}` | Open. The Owner, or an administrator for staff they manage, changes the mobile or email. Sessions continue |
| 2, 3. Own contact change | Does not exist |
| 4. Owner-started recovery | Does not exist |
| 5. Own PIN | An administrator chooses the PIN when adding staff, and again with `POST /users/{id}/pin`. Only approvers are protected. A cashier cannot set their own PIN |
| 6. Revoking | Nothing is revoked on a contact or PIN change. A code is tied to a contact, not to a person or a purpose |
| 7. Notices | None |
| 8. Audit log | The full mobile and email are kept, in the changed values and in the text of failed sign-ins. PIN hashes are not logged. In development without mail settings, the code is printed to the server log |
| 9. Same user ID | Already true: users are never deleted |
| 10. Old PINs | `app_user.pin_own = false` marks most. Migration 0006 marked the existing PINs of approvers as their own, although an administrator may have chosen them |

Not in the list, and needed: a new user's contacts are typed by an administrator and count at once. An administrator can add staff with a second address of their own and sign in as them. DEC-54 (5) closes this with invitations (stage 4).

**Blocker:** only email codes can be sent. There is no SMS sender, and production refuses mobile codes. A mobile number cannot be confirmed until an SMS provider is chosen.

## Contracts

Base `/api/v1`. Errors keep `{ code, field, message }`. Contacts are always returned masked.

### Stage 1: close the open doors (no new screens)

| Call | Change |
| --- | --- |
| `PUT /users/{id}` | A different `mobile` or `email` is refused and logged; the present value is accepted. New field `contactPhone`, the "phone" of USR-06 |
| `POST /users` | A `pin` is refused and logged. `email` is required until SMS codes can be sent |
| `POST /users/{id}/pin` | Always refused and logged |
| `POST /users/{id}/pin/reset` | For all staff: users edit right; a pharmacist by the Owner only. Ends the person's sessions and codes |
| `POST /auth/pin` `{ pin }` | For everyone without a PIN, only in a session that began with their own code |
| `PUT /auth/pin` `{ currentPin, pin }` | New. Change my own PIN |
| `POST /users/{id}/invitation`, `DELETE` | Open the invitation again (its contacts never change), or cancel |
| `GET /users`, session | `pinWaiting` and `mustSetPin` apply to everyone |

Audit: contacts masked (`r•••@example.com`, `••••••3210`), no contact in action text, existing rows masked when shown and exported. No code in any log.

### Stage 2: I change my sign-in contact

Needs a session that began with my own code. A PIN switch is not enough.

| Call | Body | Reply |
| --- | --- | --- |
| `GET /auth/contacts` | | `[{ type: 'mobile'\|'email', masked, confirmed }]` |
| `POST /auth/contact-change` | `{ type, value, currentType }` | `200 { requestId, sentTo }`, code to the confirmed current contact |
| `POST /auth/contact-change/{id}/verify-current` | `{ code }` | `{ sentTo }`, code to the new contact |
| `POST /auth/contact-change/{id}/verify-new` | `{ code }` | `204`. All sessions and codes end, the previous contact is told |
| `DELETE /auth/contact-change/{id}` | | `204` |

No route takes a user id, so nobody can do this for another person.

### Stage 3: access recovery

| Call | Who | Body and result |
| --- | --- | --- |
| `POST /users/{id}/recovery` | Owner | No contact. `200 { recoveryId, reference, expiresAt }`, 24 hours at most |
| `DELETE /users/{id}/recovery` | Owner | Cancels |
| `POST /auth/recovery/start` | The person, open | `{ reference, type, value }`, code to the new contact. Once a contact is confirmed it cannot be swapped |
| `POST /auth/recovery/verify` | The person, open | `{ reference, code, pin? }`. With the right PIN it completes. Without a PIN it waits for the second approver |
| `GET /recoveries`, `POST /recoveries/{recoveryId}/approve` | Second approver (DEC-55 b) | `{ howChecked, newContact }`, where `newContact` is the masked contact shown in the list |
| `POST /auth/recovery/pin` | The person, open | `{ reference, code, newPin }`, after the approval |

On completion: same user ID and history, all sessions and codes end, previous contacts are told.

The Owner's own emergency recovery (DEC-54 (8)) stays a written Logicwise procedure without a call.

### Stage 4: invitations for new staff

`POST /users` makes the user `invited`, with no access. The person confirms a contact with a code and sets a PIN (`POST /auth/invitation/start` with `{ type, value }`, `/verify` with `{ type, value, code, pin }`). Resend and cancel by whoever may add users (`POST`, `DELETE /users/{id}/invitation`). Valid 7 days.

## Old PINs (point 10)

Migration 0009 clears every PIN, ends every session and code, and takes the confirmation of all staff contacts away; active staff become `invited` for 7 days. Owners stay active. It stops, naming them, if an active staff member has no email.

## Waiting for a decision

| Item | State | In the code |
| --- | --- | --- |
| DEC-55 (a): 3 tries, waits of 1, 5, 15, 60 minutes, invitations 7 days | Approved provisionally | One configuration file |
| DEC-55 (b): conditions of the second approver | Decided | Enforced |
| DEC-55 (b1): approver's account 7 days old | **Pending** | Setting, value not approved |
| DEC-55 (b2): code 5 minutes and 5 tries, 5 codes in 15 minutes | **Pending** | Settings. Sign-in today allows 3 tries |
| DEC-55 (c): the other contact stops working after a recovery | Principle decided, wording **pending** | Built to the principle |
| DEC-55 (d): one contact for one user, `+word` and Gmail dots | Decided 31 December | Built (ADR 0019) |
| DEC-55 (e), (f): Owner contacts and emergency recovery | **Pending**, (f) also the adviser | Not built |
| DEC-56: Owner approves an invited person | Decided 31 December | Built (ADR 0019) |

Invitations: see `handover-account-security.md`.

Still needed: an SMS provider, and the newer web code to compare.
