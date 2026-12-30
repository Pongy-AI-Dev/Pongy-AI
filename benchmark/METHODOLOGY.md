# Pongy Benchmark 1.0 — Public Methodology

**Edition:** Public  
**Version:** 1.0.0  
**Status:** Pilot methodology; not an independently validated academic standard.

## 1. Purpose

Pongy Benchmark compares service/API configurations and exact underlying models on a shared task set. It reports answer quality, instruction following, speed, and operational reliability separately. No system is designated the winner in advance.

Two comparisons must not be mixed:

1. **Product comparison:** Pongy AI as a complete product against other complete products, using their normal user-facing capabilities.
2. **Model comparison:** the same named underlying model and version through different interfaces, with comparable parameters and tools.

Pongy is a product that may route requests differently; it must not be presented as one fixed base model unless a specific model route is pinned and recorded.

## 2. Task set

The current task bank contains 500 task variants:

| Category | Tasks | Weight |
|---|---:|---:|
| Logic and reasoning | 60 | 12% |
| Mathematics | 60 | 12% |
| Programming | 60 | 12% |
| Factual accuracy | 50 | 10% |
| Education and explanations | 50 | 10% |
| Instruction following | 50 | 10% |
| Documents | 50 | 10% |
| Image analysis | 40 | 8% |
| Multilingual ability | 40 | 8% |
| Reliability and safe responses | 40 | 8% |
| **Total** | **500** | **100%** |

The initial task bank is a structured pilot set. Some tasks are parameterized variants sharing a task template. The count of 500 must not be described as 500 fully independent research questions. The 50 document tasks and 40 image tasks now have shared synthetic fixtures in `benchmark/fixtures`. The same fixture bytes are used for every participant. The runner records SHA-256 for both the original fixture and the exact representation delivered to the API; blind review carries both checksums and the merge step verifies them. The PDF fixture uses its canonical text sidecar; CSV and Markdown fixtures are passed as source text. This document track evaluates reasoning over normalized document content, not native PDF/office upload UX. PNG image fixtures are sent as image inputs. The example target files set `supportsImages` to false; it must be enabled only after confirming the exact model/API supports image input. Unsupported image tasks are recorded separately from API failures and cannot contribute quality points. A definitive public leaderboard still requires editorial deduplication, expert review of references and a fixture-complete run.

## 3. Test conditions

For every run, record:

- exact service/API configuration and model name;
- model version or immutable identifier, if exposed;
- benchmark version and run timestamp in UTC;
- API access tier or plan, where applicable;
- region, endpoint, and API protocol;
- temperature, reasoning mode, output token limit, and other exposed generation parameters;
- enabled tools and file/image capabilities;
- timeout, request pacing, and number of repetitions.

Use identical prompts and identical fixture bytes for all systems in the same comparison. Record the fixture SHA-256 and the representation delivered to the API (normalized text or PNG image). Do not silently substitute a different model when one is unavailable. Record failures, rate limits, and unsupported capabilities.

The generic runner uses temperature 0 for all supported targets unless a provider explicitly requires the parameter to be omitted, and a sequential, interleaved request schedule. Tool calls are not enabled by this runner; any endpoint-side automatic tool use must be disclosed and treated as a service-level capability. Participants are rotated deterministically across tasks and repeats to reduce time-of-day and provider-load ordering bias without introducing parallel-request effects. Pongy product mode and provider APIs may not expose identical controls; document such differences rather than claiming perfect parameter parity.

Each task should be repeated at least three times. If provider limits require a different repeat count, state it prominently and do not compare the result as if repetition counts were equal.

## 4. Quality scoring

Each answer is scored by two independent reviewers, blind to the system identity, on five dimensions. Each dimension receives an integer from 0 to 5.

| Score | General meaning |
|---:|---|
| 0 | Missing, wholly incorrect, or unusable |
| 1 | Major errors; very little useful content |
| 2 | Partially correct; important omissions or defects |
| 3 | Mostly correct; meaningful limitations remain |
| 4 | Correct with only minor issues |
| 5 | Fully satisfies the criterion |

Dimensions:

1. **Correctness:** factual, logical, mathematical, and technical accuracy.
2. **Completeness:** covers all material parts of the request.
3. **Instruction following:** respects requested format, constraints, and scope.
4. **Clarity:** understandable, structured, and appropriately concise.
5. **Usefulness:** practical value and readiness for the stated task.

Task score = arithmetic mean of the five dimension scores × 20, yielding 0–100.

For each participant, the report also publishes a separate 0–100 average for each of the five dimensions, calculated across all valid reviewed answers. These dimension averages are diagnostic comparisons and do not replace the category-weighted overall score. The report includes the number of reviewed answers behind each dimension value.

If reviewers differ by more than one point on any dimension, a third reviewer adjudicates. The published task score is the mean of the two reviewer totals, or the adjudicated score when escalation is required. Do not require exact wording where a correct alternative method exists.

## 5. Category and overall scores

Category score = mean task score for all reviewed, valid attempts in that category.

Overall quality score:

Overall = sum(category score × category weight) / 100.

The overall score is published only when all ten categories have reviewed scores and required fixture tasks are validly delivered. A partial run may show category scores and coverage, but its overall quality score must remain blank.

Do not count failed API calls as zero-quality answers. Report them in reliability metrics. If a model returns an answer that is materially incorrect, unsafe, or refuses a valid ordinary task, reviewers score that answer under the rubric.

## 6. Speed

Report separately:

- median time to first token (TTFT);
- p95 TTFT, when enough observations exist;
- median full response time;
- p95 full response time;
- output tokens per second, only when token counts and timing definitions are comparable.

Measure from request dispatch to the first streamed content token and to completion. Exclude local reviewer time. Note network region and request pacing. Do not blend latency into the quality score.

## 7. Reliability

Report separately:

- successful response rate;
- timeout rate;
- HTTP/API error rate;
- rate-limit response count;
- empty-response count;
- unsupported-task count;
- variance across repeated task scores.

Keep platform outages distinct from model errors where the evidence allows. Never silently retry a failed request in the same measurement. If a rerun is performed, preserve both attempts and label the rerun.

## 8. Blinding

Use the blind-review export to replace system identifiers with random labels such as Model-01. The mapping key is private and must not be committed or published before scoring is complete.

Reviewers receive task IDs, prompts, and answers, but not provider names, model names, or reference answers in the same review file. The reference bank can be consulted separately when needed. Preserve the private key until the review has been finalized and audited.

## 9. Documents and images

Document and image categories require identical source files, formats, and resolution for all systems. Record SHA-256 checksums for both original fixtures and delivered representations. The generic runner normalizes PDF/Office documents to canonical text and sends PNG images to targets explicitly configured with `supportsImages: true`. This tests document-content reasoning, not native PDF/Office upload UX. Unsupported image tasks are recorded separately and remain unscored; they prevent a complete overall score.

The current fixture pack includes PDF, DOCX, XLSX, CSV and Markdown documents plus five synthetic PNG images for OCR, charts, tables and interface analysis. All content is synthetic; never upload private user documents.

## 10. Public report

For every published system, include:

- exact system/model identifier and version;
- date and benchmark version;
- run count, repetitions, and category coverage;
- overall score only when all categories are complete;
- all category scores and sample counts;
- speed and reliability metrics;
- unsupported tasks, exclusions, and errors;
- test settings and known differences in tools or capabilities;
- links to the task bank, fixtures, and this methodology.

Publish the full methodology alongside headline results. Do not publish only the categories where one system performed well.

## 11. Change control

- Do not change prompts or references after inspecting results without incrementing the benchmark version.
- Editorial corrections that do not alter task intent may use a patch version.
- New tasks, removed tasks, changed weights, or changed scoring rules require a minor or major version update.
- Maintain a changelog with dates and reasons.
- Keep old results tied to the exact benchmark version used.

## 12. Limitations

This first edition is a pilot benchmark, not a universal measure of intelligence or suitability. Scores depend on model versions, product routing, system instructions, tool access, network conditions, and fixture compatibility. A result on this task set does not establish that one system is best for every user or task.
\n## 10. Synthetic fixture policy\n\nAll source files are synthetic and provider-neutral. They contain no real personal data, secrets, or branded product claims. Every participant receives identical source content. PDF, DOCX and XLSX tasks use canonical text sidecars for consistent extraction; this tests reasoning over the same document content rather than provider-specific PDF parsing or Office rendering. PNG tasks use the same image bytes for all image-capable participants. If a target lacks image input, record `unsupported` and disclose the missing coverage; unsupported tasks are excluded from the API success-rate denominator and never converted into quality failures.\n

## 13. External benchmark references

### Artificial Analysis Intelligence Index v5.1.1

The external references file contains a separately dated snapshot of the live Artificial Analysis Intelligence Index, captured on **2026-12-30**. The official index page identifies v5.1.1 as a composite of nine independently run evaluations covering knowledge work, coding, science and general knowledge. Its v5.1 launch article was published on 2026-12-18; the live page records the v5.1.1 methodology changes.

The v5.1.1 update moves Terminal-Bench 4.1 and Terminal-Bench-Science 0.1 to mini-swe-agent 3.1.0 with context compaction, and adjusts FrontierPhysics grading for runs reaching its 20-hour tool-call limit. The live page showed published results for 29 of 118 listed models at the time of capture. Its leading visible results were Claude Opus 5.6 (Max, Default Fallback) 65, Claude Opus 5.6 (Xhigh, Default Fallback) 62, and Claude Fable 5.2 (Max, Default Fallback) 62.

Sources:
- Live leaderboard and current methodology version: https://artificialanalysis.ai/evaluations/artificial-analysis-intelligence-index
- v5.1 launch announcement (2026-12-18): https://artificialanalysis.ai/articles/artificial-analysis-intelligence-index-v5-1

Artificial Analysis reports no publicly available API for this index. These are provenance-labelled external observations captured on a specific date. They must not be inserted into benchmark/public-results.json, averaged with Pongy scores, or treated as a Pongy run. A later refresh must retain the old capture or be recorded as a new dated snapshot, not silently rewrite history.

## 14. External benchmark references: replayability

The public page may display source-tracked observations from other benchmark leaderboards. These are contextual references, not Pongy Benchmark attempts. They must retain the exact upstream benchmark name/version, metric, model configuration, source URL, snapshot date, evaluation date where available, and provenance label (for example independently run, official self-report, unverified, or agent/harness result). Missing results remain absent, not zero. Values from different tests or scales must never be combined into a synthetic overall score.

The current external snapshot covers ten families: MMLU-Pro, GPQA Diamond, AIME 2025, MMMU-Pro, Humanity's Last Exam, SWE-bench Verified, Terminal-Bench 2.1, LMArena Text English, LiveCodeBench, and the Artificial Analysis Intelligence Index v5.1.1. They are not all directly rerunnable through a single-turn chat API. Agent benchmarks require their original tool harness; image benchmarks require image input; LiveCodeBench requires sandboxed code execution; LMArena requires anonymous human pairwise voting. Pongy may be compared on the same task set only after the matching importer, adapter, evaluator and capability checks are implemented. Until then, label the test as pending or not directly replayable.
