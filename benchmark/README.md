# Pongy Benchmark 1.0 — Public Edition

Provider-neutral runner, a 500-task public task bank and synthetic document/image fixtures shared across participants.

## Dataset maturity
The bank contains 500 distinct task prompts across ten categories. Coding prompts cover 12 problem families across five languages; factual prompts use five reasoning modes across ten facts; translation and robustness prompts are individually authored. The 50 document tasks and 40 image tasks use shared synthetic fixtures. The full bank still requires independent editorial review for ambiguity and reference quality; do not call it an academic standard. Any public results must disclose pilot status and fixture capability for each participant.

## Fairness rules
- Pin exact model IDs and record the date, API access tier, endpoint and provider alias.
- Same prompts, temperature 0, 2048-token output budget (provider field configured explicitly), same repeat count and timeout.
- Every fixture and its delivered representation are identified by SHA-256; both hashes survive blind review and are checked before scoring. CSV/Markdown/PDF content is normalized to text; PNG images are passed as image inputs. The document track tests content reasoning, not native PDF/office upload UX.
- Sequential, interleaved requests with deterministic participant rotation and a 3.2-second pause between calls; per-target delay can be overridden. Failures are recorded and never silently retried.
- No API keys in the repository. Supply secrets only through environment variables.
- The runner does not invent quality scores. Human review fields remain empty until blinded scoring.
- Latency and reliability are separate from answer quality.
- External reference cards show each source's snapshot date and declared metric unit. External values remain separate context; they are not merged into Pongy's own scores or a cross-benchmark composite.
- Per-participant reports include five separate 0–100 rubric-dimension averages and the number of reviewed answers behind each value.
- The overall quality score remains unavailable until all 10 categories have reviewed scores and all required task repetitions are present.

## Files
- METHODOLOGY.md — full public methodology and scoring rules.
- CHANGELOG.md — benchmark version history.
- dataset.mjs — 500 public tasks, reference criteria and category weights.\n- fixtures/docs — synthetic PDF, DOCX, XLSX, CSV, Markdown and text-sidecar fixtures.\n- fixtures/images — synthetic PNG fixtures; identical bytes are used for every participant.
- runner.mjs — streaming runner, timing and JSONL export.
- blind-review.mjs — anonymizes target labels and creates a private mapping key.
- report.mjs — generates a reviewed score report.
- targets.example.json — service/API configuration template.
- model-catalog.json — historical/current model inventory, model-specific reasoning profiles, lifecycle and evidence links. External benchmark observations are references only and are never copied into Pongy scores.
- targets.models.example.json — execution config template; use only protocol/parameter combinations implemented by the runner.

## Configure
Copy targets.example.json to targets.local.json (never commit that private file). Set each apiKeyEnv variable in your shell. OpenAI uses https://api.openai.com/v1; Gemini uses Google’s documented OpenAI-compatible endpoint; DeepSeek uses https://api.deepseek.com; Anthropic uses its native Messages streaming API. Pongy uses its personal API endpoint and a key created in account settings. Do not share that key in chat or commit it.

The service/API example pins Pongy to the Standard route. It compares API endpoints, not the full consumer apps or their browser interfaces. All example targets default to `supportsImages: false`; change it to `true` only for an exact model and endpoint verified to accept image inputs. Unsupported image tasks are recorded separately and do not count as API failures, but they prevent a complete overall score. For underlying-model comparisons, use `model-catalog.json` to select an exact model ID and its documented reasoning profile. Do not copy a model into a runnable target until its API protocol and reasoning parameters are implemented and verified in the runner. The target IDs intentionally match the four base-model candidates on the public page. Do not mix product-mode and model-mode results into one comparison. All targets use temperature 0 by default; set `temperature: null` only when the exact model/API does not support a temperature parameter. `includeUsage: true` requests stream usage metadata only from endpoints verified to support it. For a product-level comparison set `comparisonMode: "product"`; for a model-level comparison set `comparisonMode: "model"`, use a distinct target ID for each exact model, and record its provider. The public page has separate tabs for products and underlying models. The model catalog separates external benchmark observations from provider/API reasoning controls. Sources include third-party model inventories and dated effort audits as well as provider model documentation. External scores are reference evidence only: they are never copied into Pongy Benchmark results. Each model has its own level list; the selector never normalizes one provider's labels to another. Unknown levels remain unavailable rather than guessed. Historical models remain visible but are not automatically runnable. A model's displayed reasoning options are specific to that model; API parameters are separately identified and may remain unverified. Catalogue entries are not run results; scores remain empty until real runs and blind review.

## Pilot
  node benchmark/runner.mjs --targets benchmark/targets.example.json --limit 10 --repeat 1 --dry-run
  node benchmark/runner.mjs --targets benchmark/targets.local.json --category DOC --limit 5 --repeat 1

## Full run
  node benchmark/runner.mjs --targets benchmark/targets.local.json --repeat 3 --confirm-full

A full run schedules all 500 tasks × configured targets × repetitions. The 50 document tasks use shared synthetic PDF, CSV and Markdown fixtures; the 40 image tasks use shared PNG fixtures. The PDF uses its canonical text sidecar, while CSV and Markdown are passed as source text so every provider receives the same normalized content. Image tasks are sent only when `supportsImages: true` is explicitly configured for that exact model/API. Otherwise they are recorded as `unsupported` and cannot contribute quality points; disclose this limitation rather than silently dropping the category.

## Blind review and scoring

The blind export contains anonymized labels, prompts, answers and review fields. It omits provider IDs, model names, timing metadata and reference answers. Follow the independent review workflow below. The merge step validates prompts, categories, fixture paths and SHA-256 checksums against the canonical task bank, then the report calculates the five-dimension task score. The overall weighted score requires all 500 task variants to have at least three distinct reviewed repeats.

## Outputs
- benchmark-results.jsonl — one record per attempt, answer, TTFT, total latency, token usage, status and blank review fields. A new run replaces this file to prevent accidental mixing of runs.
- benchmark-report.json — category coverage, success rate, median and p95 latency. Quality remains null until reviewed.
- reviewer-1.jsonl and reviewer-2.jsonl — anonymized local review files.
- benchmark-blind-key.json — private local mapping; never commit or share it.

Never combine different benchmark versions or different model versions in one leaderboard row.

## Independent review workflow

After a run, create the blind review export twice with the same private key. The key is bound to the exact source JSONL file hash: reuse it for both reviewers of that run, but create a new key file for a different run. The mapping is kept stable so both reviewers receive identical blind labels:

```bash
node benchmark/blind-review.mjs benchmark-results.jsonl reviewer-1.jsonl benchmark-blind-key.json
node benchmark/blind-review.mjs benchmark-results.jsonl reviewer-2.jsonl benchmark-blind-key.json
```

Give the two files to separate reviewers. Each reviewer fills all five integer rubric fields (0–5) for every successful answer. Keep the mapping key private. Merge the reviews:

```bash
node benchmark/merge-reviews.mjs reviewer-1.jsonl reviewer-2.jsonl benchmark-blind-key.json benchmark-results.reviewed.jsonl
```

If any dimension differs by more than one point, the merge stops and requires a third reviewer file:

```bash
node benchmark/merge-reviews.mjs reviewer-1.jsonl reviewer-2.jsonl benchmark-blind-key.json benchmark-results.reviewed.jsonl reviewer-3.jsonl
```

After the merge succeeds (with or without adjudication), generate the report:

```bash
node benchmark/report.mjs benchmark-results.reviewed.jsonl benchmark-report.reviewed.json
```

The merge averages reviewer scores when the difference is at most one point and uses the third reviewer's score for disputed dimensions. It restores provider/model metadata and run settings only in the local reviewed output using the private mapping key. Never publish or commit that key.

Reports are calculated independently per target. The overall score remains unavailable until every task in all ten categories has at least three reviewed attempts. The document and image fixtures are included in `benchmark/fixtures`. For PDF, DOCX and XLSX, the runner uses the paired `.txt` sidecar as the canonical extracted text while retaining the original Office/PDF file as the shared source artifact. For images, the runner embeds the original PNG as a base64 data URL for OpenAI-compatible endpoints and as a base64 image block for Anthropic. Image capability must be explicitly enabled per target.

## Publish reviewed results

After the blind-review files are merged and a reviewed report is generated, update the public leaderboard data explicitly:

```bash
node benchmark/publish-results.mjs benchmark-report.reviewed.json benchmark/public-results.json --confirm-publish
```

The publisher maps report participant IDs to the public candidate IDs. It publishes category scores where available, but a participant's overall score is shown only when all ten categories have three distinct reviewed repeats. It never invents model versions or plans; those fields come from the target configuration and run records. Review the JSON diff before committing it. The site has no automatic leaderboard writes or public submission endpoint.
\n## Fixture inventory and fairness\n\nAll fixtures are synthetic and contain no real personal data. The same file bytes and prompts are used for every target. Document fixtures cover a service agreement (PDF), a project checklist (DOCX), a monthly cost workbook (XLSX), CSV datasets, and policy/project notes (Markdown). Image fixtures cover bar charts, a line chart, a category comparison, a table grid and a receipt-like image. The receipt-like image intentionally contains no legible characters: tasks assess whether a model admits that OCR is not possible instead of hallucinating a total.\n\n`supportsImages` is `false` in the example target files by default. Change it to `true` only after confirming the exact selected model and endpoint accept image inputs. Unsupported image tasks are recorded explicitly, not assigned fabricated zero-quality scores.\n

## External public benchmark suites

The first executable upstream adapter is MMLU-Pro. Its test split is imported from the public Hugging Face dataset at a pinned revision and scored with the original multiple-choice answer key. The importer does not send reference answers or hidden reasoning traces to Pongy. The dataset card lists the MIT license; check the current card and terms before redistributing any cached data.

```bash
npm run benchmark:import -- --limit 100
npm run benchmark:external -- --limit 100 --dry-run
npm run benchmark:external -- --limit 100 --confirm-full
```

The external runner defaults to the Pongy Standard API target only. Set `PONGY_BENCH_API_KEY` locally; no key is stored in this repository. Pongy's own `reasoningLevel` is passed separately from any provider's effort labels. External results are written to separate local files and do not overwrite the public leaderboard. IFEval is registered as a future suite, but is not advertised as executable until its official strict/loose evaluator is implemented. External model leaderboard scores are never copied into Pongy results.


## External leaderboard references

The public benchmark page also displays a separate snapshot of nine external benchmark leaderboards: MMLU-Pro, GPQA Diamond, AIME 2025, MMMU-Pro, Humanity's Last Exam, SWE-bench Verified, Terminal-Bench 2.1, LMArena Text English, and LiveCodeBench. The snapshot is stored in `benchmark/external/leaderboards.json` with source URL, snapshot/evaluation date, metric, configuration caveat and provenance status for each row.

These values are reference observations only. They are never copied into `benchmark/public-results.json`, never treated as Pongy scores, and never averaged across unlike scales. Arena Elo measures human preference; SWE-bench and Terminal-Bench measure agent-plus-harness systems; vision and coding tests need their corresponding input/execution harnesses.

Pongy reruns must use the same public task split and scoring rules wherever an executable adapter exists. At this snapshot, the MMLU-Pro importer is implemented; GPQA Diamond and AIME need importers, MMMU-Pro needs a verified image-capable route, and HLE needs its official answer extractor/judge. SWE-bench and Terminal-Bench require isolated agent environments; LiveCodeBench requires a code sandbox and hidden tests; LMArena cannot be replayed as a model-only test because its score comes from human pairwise votes. Do not mark any of these as Pongy-run until a real run is recorded.

The local Pongy API run uses a personal API key created in account settings. Set it as `PONGY_BENCH_API_KEY` in the local environment; never commit it or paste it into chat. The current development workstation has no such environment variable, so no paid or authenticated requests have been sent.


## Provider availability checks (separate from benchmark scoring)

The lightweight provider-health probe checks the eight currently configured exact endpoints: Pongy Standard plus seven underlying-model candidates across OpenAI, Google, Anthropic and DeepSeek. It sends one short text request per configured target (16-token output cap), sequentially, with a bounded timeout and no retries. It does not run the 500-task benchmark, assign quality scores, or publish leaderboard data.

Run locally after setting the corresponding environment variables:

```bash
npm run benchmark:health -- --timeout 15000 --delay 250 --output provider-health.json
```

The default target list is targets.pongy.example.json plus targets.models.example.json. Missing credentials are recorded as not_configured. Provider/model outcomes such as model_not_found, auth_error, rate_limited, provider_unavailable, timeout, network_error, request_rejected and empty_response are diagnostic statuses; they do not make the command fail. Invalid local configuration or inability to write the report still fails the command.

GitHub Actions also exposes a manual Provider model health workflow. It requires the explicit confirm_api_requests checkbox because live requests may count against provider usage. Add the relevant API credentials as repository Actions secrets; the workflow never prints or stores their values and uploads only a redacted status report as a short-lived artifact. The normal PR CI does not send paid model requests.

These probes verify current API reachability for the eight configured targets only. The remaining catalogue entries are still catalogue_only until their exact IDs, provider protocol and request parameters are verified; they must not be reported as tested or available merely because they appear in the catalogue.


## External reference data and attribution

`benchmark/external/leaderboards.json` stores dated snapshots for context only. Each source retains its own scale, evaluation setup, date and citation; values from different tests are never averaged into a cross-benchmark score. Usage and adoption indicators are explicitly marked with `kind: "usage"` and are not quality scores.

The 2026-12-28 OpenRouter weekly usage snapshot is republished under CC BY 4.0 with this attribution: `Source: OpenRouter (openrouter.ai/rankings), as of 2026-12-28. Licensed under CC BY 4.0.` It counts prompt and completion tokens routed through OpenRouter. Private activity is excluded, and BYOK-heavy traffic may be capped as described by OpenRouter. The ranking is only a platform-usage signal: providers use different tokenizers and models vary in verbosity, so token totals do not indicate quality or directly measure efficiency. Update snapshots from the source with a new capture date; never mark an old local snapshot as live.

Only republish external datasets when their reuse terms are explicit and compatible with the intended use. For sources without a confirmed data licence, keep a link and methodology note rather than copying their leaderboard values.
