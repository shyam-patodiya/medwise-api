# 0018. A person alone controls their sign-in contacts and PIN

Date: 2026-12-31. Status: accepted. PRD: DEC-53, DEC-54, DEC-55, USR-02, USR-06, AUT-02, AUT-06.

## Context

An administrator could change a colleague's sign-in email, receive the code and sign in as them, and could choose a colleague's PIN.

## Decision

- The user update no longer changes `mobile` or `email`. `contact_phone` is the editable phone.
- Nobody chooses a PIN for another person. A reset only clears it.
- A contact change needs a code to a confirmed contact and then to the new one, in a session that began with a code.
- A recovery is started by the Owner and finished by the person: with their PIN, or with a second approver.
- New staff are `invited`, with no access, until they confirm a contact and set a PIN.
- A code opens an account only through a confirmed contact. Codes have a purpose, so a code of one flow serves no other.
- Completion ends sessions and codes. Audit contacts are masked. No code is written to a log.

## Consequences

- Migration 0009 clears every PIN, ends every session and makes all active staff invited. The Owner stays active. It stops if active staff have no email.
- Correcting and approving invitations: ADR 0019.
- A new user needs an email address until SMS codes can be sent.
- Without an SMS provider, a mobile number cannot receive a code. Staff need an email address to accept an invitation.
- The development fallback that printed codes is removed, so local sign-in needs the mail settings.
- Limits are in `account-policy.ts`. DEC-55 (b1), (b2), (c), (e) and (f) wait for the Product Owner.
