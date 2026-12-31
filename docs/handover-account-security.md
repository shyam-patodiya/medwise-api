# Handover to the web app: accounts and invitations

31 December 2026. Server behaviour, enforced by `medwise-api` (not yet deployed or committed). The web app's sample behaviour is separate and enforces nothing.

## User list (`GET /users`)

`status`: `pending_approval`, `invited`, `active`, `disabled`. New fields: `invitationId`, `invitedById`, `invitedByName`, `approvedByName`, `approvedAt`, `invitedUntil`, `neverUsed`, `contactPhone`.

## Invitations

| Call | Who | Body |
| --- | --- | --- |
| `POST /users` | users create | No `pin`. `email` required. Made by an Owner: `invited`. Otherwise `pending_approval` |
| `POST /users/{id}/invitation/approve` | Owner | `{ invitationId, howChecked }`. 409 when the invitation changed: reload and check again |
| `PUT /users/{id}/invitation` | Inviter or Owner, only while `neverUsed` | As `PUT /users/{id}`, with `mobile` and `email` allowed. Sends `rowVersion` |
| `POST /users/{id}/invitation` | users create | Sends it again; earlier codes stop. The end stays the same while it is open, and one that waits for the Owner answers 409. After the end it is a new invitation for 7 days, which waits for the Owner unless the Owner renews an approved one (ADR 0020) |
| `DELETE /users/{id}/invitation` | users create | Cancels and releases the contacts |
| `POST /auth/invitation/start` | The person, no session | `{ type, value }`. Same reply when nothing is open or approval is missing |
| `POST /auth/invitation/verify` | The person, no session | `{ type, value, code, pin }`, then sign in as usual |

Screens to add: "Waiting for Owner approval" with an Owner's approve step showing name, contacts, role and stores; correct and cancel on a pending invitation; accept an invitation.

A contact already held answers 409 `DUPLICATE` with `field` `mobile` or `email`.

## Other account calls

Contact change, recovery and PIN calls: see `account-security-proposal.md` and Swagger.

## Left for the web repository

`TRACKER.md`, the DEC-55 and DEC-56 records there, sample services, invitation screens, unit and browser tests.

## Proposed wording for the PRD (not applied)

- DEC-56: Decided. The Owner approves each invitation made by another person before it can be activated; a change to identity, contacts, role or store assignment needs a new approval.
- DEC-55 (d): Decided. One sign-in contact serves one active user or open invitation. A cancelled or expired invitation releases it; a switched-off user keeps it. `+word` is ignored; dots are ignored for Gmail only.
- USR-02: add "An invitation made by anyone but the Owner gives no access until the Owner approves it."

Decided 31 December: a switched-off user who has used the account keeps their email and mobile. Only cancelled and expired invitations release them.
