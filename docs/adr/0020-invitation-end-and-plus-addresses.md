# 0020. The end of an invitation, and `+word` addresses while testing

Date: 2026-12-31. Status: accepted. Decisions of the Product Owner. Changes ADR 0019.

## Decision

- Sending an invitation again does not move its end. Earlier codes stop working.
- An invitation that waits for the Owner is not sent again.
- After the end, sending it again makes a new invitation for 7 days. It waits for the Owner, unless the Owner renews one that was approved.
- `name+word@` counts as an address of its own at every provider, Gmail too, so that one mailbox can serve several test accounts. Dots are still ignored for Gmail.

## Consequences

- Migration 0011 changes `contact_key` and the contacts that are held now.
- With `+word` one person can hold several accounts through one mailbox. The approval of the Owner (DEC-56) is what stands against invented people.
- Before real customers: decide whether `+word` is ignored for Gmail again. That can fail while two accounts share a mailbox.
- Still as before: a change by a Store Administrator while an invitation waits gives it 7 new days.
