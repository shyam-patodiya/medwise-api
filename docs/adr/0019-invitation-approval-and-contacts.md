# 0019. Owner approval of invitations and one holder for each contact

Date: 2026-12-31. Status: accepted. Decisions of the Product Owner on DEC-56 and DEC-55 (d).

## Context

An administrator could invite a person who does not exist, and a cancelled or mistyped invitation held its contacts for ever.

## Decision

- An invitation made by anyone but an Owner is `pending_approval`: no code, no access. The Owner approves it and records how the person was checked.
- Each version of an invitation has an `invitationId`. Approval and codes belong to one version. Changing the name, mobile, email, licence, role or stores makes a new version; unless an Owner made the change, it waits for approval again.
- Only the approve call approves. Switching on a cancelled invitation makes it wait for approval again.
- The inviter or an Owner corrects the contacts of an invitation that was never used. After that only the person changes them.
- `contact_reservation` holds each contact for one account or open invitation. A database trigger keeps it, so every write reserves and releases in the same transaction. Cancellation releases at once; an expired invitation holds nothing.
- The same contact: `+word` is ignored, and dots are ignored for Gmail only. (`+word` changed by ADR 0020.)

## Consequences

- `app_user.mobile` and `email` are no longer unique by themselves: released contacts can appear on a cancelled user.
- A user who has used the account and is then switched off keeps their email and mobile (decided 31 December 2026). Nobody else can take them.
- An Owner is the approver, so an Owner can still point an unused invitation at an address of their own.
- Approval binds the role, not the rights inside it. Someone who may edit a custom role can still change what it allows afterwards, within their own rights.
- Expired reservations are removed when someone else asks for the contact; no scheduled job is needed.
