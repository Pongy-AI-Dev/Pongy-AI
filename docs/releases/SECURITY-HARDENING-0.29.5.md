# Security hardening follow-up — Pongy AI 0.29.5

Status: prepared on a separate Git branch for review. This is not a new numbered release. `main` and production are unchanged until the PR is reviewed, merged and explicitly approved for deployment.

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

## Required production configuration before deployment

The current Render production service did not have `PONGY_DEVELOPER_EMAILS` at the time this change was prepared. Before deploying this branch, the operator must add the exact verified developer email identities in the Render Environment field. The values must not be committed to Git or copied into public documentation. Do not remove or rotate the existing account identities until this private configuration is confirmed.

No production environment variable was read or changed as part of this source change. No payment provider was enabled. Payment tests use synthetic credentials and mocked provider responses only.

## Verification scope and limitations

Unit, HTTP integration and browser tests provide repeatable regression evidence, not proof that no vulnerabilities exist. The secret scanner uses high-confidence signatures and can miss unrecognized or custom-formatted credentials. Prompt injection cannot be eliminated by prompt text alone: privileged operations remain protected by server authorization and explicit route-level validation.

This work does not claim end-to-end encryption, a completed independent penetration test, multi-instance quota consistency, or a zero-data-loss recovery guarantee. Production deployment, live OAuth, real payment processing and physical-device verification remain separate operational checks.

## Release controls

Keep version **0.29.5**. Do not create a GitHub Release or change production until the pull request has passed the required CI matrix and the operator has explicitly approved merge and deployment.
