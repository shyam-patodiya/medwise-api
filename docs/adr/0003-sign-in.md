# ADR 0003: Sign-in and sessions

Status: Accepted; the code limits are now as in ADR 0005
Date: 2026-12-28

## Decisions

- The session is a random token in the `Authorization: Bearer` header. Only its SHA-256 hash is stored. No cookie, so no cross-site request forgery.
- Sign-in uses its own database role, `pharmacy_auth`, as the schema intends, because the owner is not yet known.
- PINs and codes are hashed with Argon2id from Node.
- A code lasts 5 minutes with 3 tries, then locks for 5 minutes. One destination gets 5 codes in 30 minutes, 30 seconds apart. The handoff says "at most 4 times" without a window; the 30 minutes is our choice.
- An unknown mobile gets the same answer as a known one.
- Refusals are audited in their own transaction.

## Open

- Choose an SMS and email provider.
- The per-address rate limit is kept in memory, so each instance counts alone. It reads the connection address; set up proxy trust before running behind a load balancer.
