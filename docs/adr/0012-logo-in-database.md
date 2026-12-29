# ADR 0012: The store logo is kept in the database

Date: 2026-12-29

## Context

ORG-01 needs a logo of up to 200 KB on each store. No file storage is set up.

## Decision

The logo is sent and stored as a data URL (PNG, JPEG or WebP) in `store.logo_url`. The JSON body limit is 400 KB. The audit log records that there is a picture, not the picture.

## Consequences

- No file server or signed links are needed, and a backup holds the logos.
- `GET /store` returns the logo each time. Move to file storage if more pictures are needed.
