# Pongy Benchmark — Changelog

## 1.0.0 — 2026-11-29

- First public pilot edition with a dedicated benchmark page.
- 500 parameterized task variants across ten weighted categories.
- Service/API and exact base-model comparison modes.
- Public 0–100 overall and per-category scales, plus per-criterion comparisons for all five rubric dimensions.
- Leaderboard separates service/API configurations from exact base-model comparisons.
- Example target matrices use a shared 2048-token output budget with provider-specific parameter selection.
- Streaming API runner with timing, token usage, reproducible run settings, interleaved request pacing, and detailed failure classification.
- Blind double review with third-reviewer adjudication for large score differences and canonical task/prompt integrity checks.
- Per-participant category and rubric-dimension reports, reliability breakdowns, and guarded public-results publishing.
- Document and image tasks remain excluded from generic runs until identical fixture adapters are available.
- No public scores are claimed until real runs and human reviews are completed.

This is a pilot release, not an independently validated academic benchmark. Changes to tasks, weights, or scoring rules must be recorded here and reflected in the benchmark version.


## External leaderboard snapshot — 2026-11-29

- Added a separate reference panel with nine public benchmark/leaderboard snapshots and source links.
- Kept external model scores separate from Pongy Benchmark results; no cross-benchmark composite score is calculated.
- Added explicit Pongy rerun readiness notes for dataset importers, image input, code sandbox and agent harness requirements.


## Reference display maintenance — 2026-12-29

- External benchmark cards now display each source snapshot date directly, so freshness is visible at the point of comparison.
- Displayed values use the unit declared by the source dataset instead of assuming every metric is a percentage.
- External observations remain contextual references and are not combined with Pongy scores or one another.

- Added a separately labeled OpenRouter weekly usage snapshot through 2026-12-28 under CC BY 4.0 attribution. It is an adoption signal, not a model-quality score, and remains outside Pongy results and cross-benchmark totals.
