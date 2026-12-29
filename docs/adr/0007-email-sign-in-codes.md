# ADR 0007: Email sign-in codes by SMTP

Status: Accepted
Date: 2026-12-28

Sign-in codes for an email address are sent by SMTP with nodemailer, as in our textile project. Mail is on when `SMTP_USER` and `SMTP_PASSWORD` are set. No SMS provider is chosen yet.

## Decisions

- The request does not wait for the mail server, and a failed send is only logged. The answer must not show who is registered.
- A code sent by email is never written to the log.
- With no way to deliver, development prints the code and production refuses with 503.
