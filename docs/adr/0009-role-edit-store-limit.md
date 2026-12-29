# ADR 0009: A shared role is edited only by someone who manages all its stores

Date: 2026-12-29

## Context

PRD v1.3 section 7 (MVP-RBA-04) says a Store Administrator acts only in assigned stores. A role belongs to the owner and can be held in several stores, so editing it changes what people can do in each of them.

## Decision

A person who is not the Owner can edit a custom role only when they hold the permission matrix edit right in every store where the role is held now. Otherwise the request is refused with 403 and logged. A role that nobody holds can be edited.

## Consequences

- The Owner can always edit.
- A Store Administrator who needs different rights for their own store creates a new role by copying.
