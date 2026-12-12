# Security hardening follow-up — Pongy AI 0.29.5

Status: merged into `main` and deployed to Render production on 2026-12-12. Merge commit: `775ecf4cb5bd6038dfac786caf341ddb76c6e921`; Render deploy: `dep-dcepm1vb9u1s73cu7q5g` (`live`). This is a security-hardening follow-up within version **0.29.5**, not a new numbered release. No GitHub Release was created.

## Implemented in this change

- Developer identities are no longer embedded in runtime source. `PONGY_DEVELOPER_EMAILS` is parsed at server startup, normalized and bounded; developer access still requires a verified account email and an explicit allowlist match.
- Production startup fails closed if the private developer allowlist is missing. This prevents accidentally exposing developer-only operations when the secret configuration has not been migrated.
- Public support contacts no longer expose internal developer email identities.
- Client-supplied `developer`, `admin`, `isAdmin`, `role` and permission fields cannot elevate a session. Verified developer accounts are protected from moderation actions through the admin HTTP API; a dedicated regression test covers both boundaries.
- Deletion of a chat, note or reminder owned by another account now returns the same `404` response as a nonexistent object.
- HTTP regression coverage exercises cross-account project, library, chat, note, reminder and file boundaries using separate test accounts.
- Payment tests simulate YooKassa and Stripe. They verify that client-supplied prices, quantities, discounts, promo fields and paid-status flags are ignored; the server computes amount and quantity; another account cannot inspect an order; a mismatched provider amount cannot grant access; and a valid provider-confirmed payment grants exactly once.
- A high-confidence secret scanner checks text files in the worktree and reachable Git history. It suppresses matched values and reports only file, line and rule. It is not a substitute for provider-side credential inventory, revocation or a full secret-scanning service.
- GitHub Actions now runs the secret scan before dependency audit.
- HTTP regression tests verify that role claims embedded in account requests do not elevate access, a user message claiming secret developer status cannot change the authenticated role, developer navigation is server-verified, and saved chat text remains untrusted reference data. Files, webpages, titles and tool results are also treated as untrusted data. The model is not an authorization boundary.

## Production configuration (deployed)

`PONGY_DEVELOPER_EMAILS` is now present in the production Render service's Environment configuration; the Render API confirms the key's presence but does not expose its value. The deployed server also requires each allowlisted account to have a verified email (`email_verified = true`) before developer access is granted. Keep the value private; do not commit it to Git or include it in public documentation. Maintain the allowlist and Firebase email-verification state through the private operator consoles.

The PR did not change production environment variables; the private developer allowlist was configured separately in Render before deployment. No payment provider was enabled. Payment tests use synthetic credentials and mocked provider responses only.

## Verification scope and limitations

Unit, HTTP integration and browser tests provide repeatable regression evidence, not proof that no vulnerabilities exist. The secret scanner uses high-confidence signatures and can miss unrecognized or custom-formatted credentials. Prompt injection cannot be eliminated by prompt text alone: privileged operations remain protected by server authorization and explicit route-level validation.

This work does not claim end-to-end encryption, a completed independent penetration test, multi-instance quota consistency, or a zero-data-loss recovery guarantee. Production deployment, live OAuth, real payment processing and physical-device verification remain separate operational checks.

## Release controls

Keep version **0.29.5**. No GitHub Release was created. PR #66 passed its required CI matrix before merge and the resulting commit reached Render production (`live`). Continue to require green CI and an explicit operator approval for future production changes.
