# ADR 0014: Master data APIs follow the finished screens

Date: 2026-12-30

## Context

`medwise-web` has screens for suppliers, doctors, patients and the catalogue, on sample data. Its handover document names the operations and fields, and leaves URLs and methods to the backend.

## Decision

- Field names and values are those of the screens. The API translates where the database uses other words: `product` is `other`, `consultation` is `consult`, `NARC` is `NDPS`.
- Money is rupees with up to two decimals in the API, and whole paise in the database.
- Lists take `search`, `page`, `pageSize`, `sortKey`, `sortDirection` and answer `items` and `total`.
- Errors keep `{code, field, message}`.
- One patient for each phone number of an owner, as the database design says. The sample service of the frontend also allows another name on the same phone. The Product Owner has not decided this.
- These records have no `rowVersion`, because the screens send none: the last save wins.

## Consequences

The frontend needs one adapter for each module.
