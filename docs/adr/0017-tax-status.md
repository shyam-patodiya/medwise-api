# ADR 0017: Tax status records and the console connection

Date: 2026-12-30

## Context

ORG-06 lets a store post bills only under a verified tax status, and Logicwise does the check. The server had no console side.

## Decision

- Five tables: `legal_entity`, `legal_entity_name`, `gst_registration`, `store_tax_profile`, `legal_name_change`. A store is Pending when no checked period covers today. The database refuses overlapping periods.
- Other modules ask `TaxRecordsService.posting()` before they save a bill or money entry. The copy each entry keeps is added with billing.
- Console calls connect as the `pharmacy_platform` role through `PLATFORM_DATABASE_URL`. Without it they answer 503.
- The server refuses what is not decided: an unregistered store cannot post, and a suspended or cancelled registration cannot be put in use (Q-56).
- The picture of a certificate is kept in the database, up to about 230 KB.

## Consequences

Until a System Administrator checks it, every store is Pending. Billing will need that check in each environment.
