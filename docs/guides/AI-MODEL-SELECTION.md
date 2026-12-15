# AI model selection and routing

This note describes the model picker and routing profiles added to Pongy AI 0.29.5 in PR #70.

## Built-in profiles

The chat model picker exposes several profiles:

- **Pongy 2 Free** — general automatic routing.
- **Pongy 2.1 Flash** — favors smaller or faster free candidates.
- **Pongy Reasoning** — favors candidates whose provider metadata advertises reasoning support and that fit complex tasks.
- **Pongy Code** — prioritizes programming-capable candidates and applies the larger bounded coding response budget.
- **Pongy Vision** — requires advertised image input support when the request contains images.
- **Pongy 2.1.5 Pro** — Plus-gated profile; it does not bypass the free-provider policy.
- **Pongy 1.9 Free** — legacy compatibility profile.

These are routing profiles, not promises that every profile maps to one fixed model or vendor. The selected profile ranks compatible candidates. The independent reasoning-level control is stored per profile.

## Live free-model catalogue

Signed-in users can expand **More free models** in the picker. The server retrieves OpenRouter model metadata and returns at most 64 entries that the provider currently marks as free and text-compatible.

Displayed metadata is limited to public model information: provider model ID, display name, short description, context size, advertised reasoning/vision/tool support, and a coarse local availability state. API keys and provider credentials are never sent to the browser.

The catalogue is dynamic. Provider metadata and pricing can change without notice; a zero-price listing is not a guarantee of uptime, quota, latency, or future free access. A model marked “not tested” has not necessarily completed a successful request from this service.

## Selecting a concrete model

A concrete model choice is saved as an account preference and mirrored into the local history settings/backup. The browser sends the model ID as a preference, not as executable configuration.

Before using it, the server checks the current eligible free catalogue and request requirements:
- image requests need image-input support;
- tool calls exclude models explicitly marked as not supporting function tools;
- minimum context and per-model cooldowns are respected;
- only IDs present in the current free catalogue may be preferred.

If the choice is missing, paid, in cooldown, incompatible, or unavailable, the request returns to the automatic free routing path. The app should show that the pinned choice is unavailable rather than imply that the pinned model handled the request. Switching to another model cannot bypass a shared provider quota.

## Troubleshooting

If the catalogue does not load, use a built-in automatic profile. The catalogue requires an authenticated session and a configured, currently available OpenRouter provider. Guest sessions do not expose the per-model catalogue.

If a selected model stops being free or is removed by the provider, its ID remains a saved preference until changed, but the server will not dispatch it outside the eligible free catalogue. Select another model or clear the preference by choosing one of the built-in Pongy profiles.

A provider throttle or shared quota may still prevent completion even when a model appears in the catalogue. The status field is informational and is not a real-time guarantee.

## API and security boundary

The signed-in read-only route `GET /api/ai/models` returns the public catalogue with `Cache-Control: no-store`. `PUT /api/preferences` stores only allowlisted model IDs and reasoning-level settings. Every chat request is independently validated on the server; browser state is not trusted as authorization or provider configuration.

The route does not expose a user key, service key, Firebase token, raw provider error, or arbitrary endpoint. The catalogue is advisory; the model selection, compatibility filters, quotas and provider fallback are enforced by the server.
