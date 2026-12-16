# AI model selection and routing

The model picker uses branded Pongy profile names. These are selection tiers, not claims that a single fixed upstream model or vendor is used for every request.

## User-facing models

- **Pongy 1.9 Boson** — legacy compatibility profile.
- **Pongy 2 Lattice** — default general-purpose free profile.
- **Pongy 2.1 Flux** — faster-response profile that favors compatible lightweight candidates.
- **Pongy 2.1.5 Photon** — Plus-gated profile.
- **Pongy 2.2 Plasmon** — developer-only profile. It is visible to every signed-in user, but is unavailable and cannot be selected by non-developers.
- **Pongy 2.3** — announced as coming soon; it is a disabled placeholder and cannot route requests.

Access to Plasmon is enforced by the authenticated server-side developer allowlist, not by the browser's disabled state. The API key is never returned by /api/config, /api/ai/models, or any client response.

## Pongy 2.2 Plasmon API setup

Plasmon is connected to Tooken Club through its HTTPS OpenAI-compatible API. The defaults are already set in Pongy:

| Setting | Value |
| --- | --- |
| API root | `https://tooken.club/v1` |
| Public model ID | `gpt-6.3-astra` |
| Chat endpoint | `POST /chat/completions` |
| API key | Render variable `PONGY_22_PLASMON_API_KEY` |
| Optional timeout override | `PONGY_22_PLASMON_TIMEOUT_MS` (10 seconds by default; clamped to 3–30 seconds) |

Only the API key must be added to Render to activate this integration. The base URL and model ID can still be overridden with `PONGY_22_PLASMON_BASE_URL` and `PONGY_22_PLASMON_MODEL` if Tooken changes its public API contract. Never place the API key in browser code, repository files, logs, or chat messages.

Tooken Club bills requests according to actual model usage. Plasmon is therefore not counted as a free model. When its bounded first attempt fails, Pongy can move to eligible free fallback models; it does not silently retry through another paid provider.

## Plasmon-first failover

When a verified developer selects Plasmon, the server attempts the configured Plasmon API first. Its initial-response budget is short. Network failures, timeouts, upstream errors, an empty/incomplete response, or a provider refusal without any emitted answer mark that route as unsuccessful and move to the next eligible candidate.

The fallback pool is selected for the actual task (general, coding, reasoning, or vision constraints) from compatible free routes. It does not silently fall back to the separately billable direct DeepSeek API. Fallback candidates are tried in ranked order, with up to eight total attempts for a Plasmon request and a shorter first-token budget for fallback models. Once a response has begun, Pongy preserves the partial answer rather than replaying the prompt and risking duplicated side effects.

A provider-wide credential or shared-quota failure cools down that provider so Pongy does not waste time retrying every model behind the same failed key/pool. A refusal by one model alone does not terminate the request while another eligible route remains.

## Free model catalogue

Signed-in users can expand the live free-model catalogue. The server returns public provider metadata only: model ID, display name, short description, context size, advertised reasoning/vision/tool support, and coarse local availability. API keys and private provider settings are never sent to the browser.

The catalogue is dynamic. Provider metadata and pricing can change; a zero-price listing is not a guarantee of uptime, quota, latency, or future free access. A model marked “not tested” has not necessarily completed a successful request from this service.

## Selecting a concrete model

A concrete catalogue choice is saved as an account preference and revalidated by the server before dispatch. Image requests require advertised image-input support; tool requests exclude models explicitly marked as not supporting function tools. If a preference becomes unavailable or incompatible, Pongy returns to the eligible automatic route.
