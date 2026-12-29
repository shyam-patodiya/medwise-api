# ADR 0001: Modular monolith

Status: Accepted
Date: 2026-12-28

## Decision

One NestJS application and one PostgreSQL database, split into business modules.

## Why

Saving a bill changes stock, payment, number and audit log in one transaction. The team is small.
