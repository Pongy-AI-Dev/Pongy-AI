# Pongy AI 0.29.5 — release verification

Verification record updated: 2026-12-15. Historical release-integrity baseline: PR #62 merged as `458b90e7dde2ad57914e4cb0a8a36a686c285326`; CI run `48954751846` passed all 8 jobs on PR HEAD `31a4167cb6c3fb90d4347e26287d2cab38f30719`. The later production rollout and validation evidence for PR #70 is recorded below. This report separates repository/CI evidence from checks that still require real devices or external accounts.

## Version matrix

| Component | Version | Status |
| --- | --- | --- |
| Web application and API | 0.29.5 | Current project version in package.json and package-lock.json. |
| Windows desktop shell and MSI | 0.29.5 | Release artifact exists; MSI is unsigned and must not be represented as a trusted-publisher installer. |
| Android | 0.29.5 / versionCode 2905 | Existing release APK retains the established signing identity; CI verifies package ID, version, certificate and manifest digest. |
| Pongy Wake Focus | 0.29.5 | ZIP is generated from extension source files; the release test compares archive entries byte-for-byte with source. |
| PongX | 0.1.1 | Separate product version; intentionally not tied to Pongy AI versioning. |

## Version alignment

- package.json, package-lock.json, Android build metadata and the public download manifest identify Pongy AI 0.29.5.
- Windows native resource metadata and Smart PC HTTP User-Agent identify 0.29.5.
- Frontend cache-busting references and service-worker shell cache use 0.29.5.
- Wake Focus manifest, download link and ZIP archive use 0.29.5.
- Previous release entries remain historical and are not rewritten.

## Build and verification policy

- Android signing identity must remain the established certificate. Do not generate a replacement key to make a build pass.
- Windows MSI remains unsigned until a publicly trusted Authenticode certificate is configured. Do not publish it as signed or verified-publisher software.
- SHA-256 values in public/downloads/releases.json describe the committed artifacts. Change them only when the corresponding binary is replaced and independently hashed.
- No GitHub Release is created by this version-alignment change.

## Verified checks from the current production line

- Release documentation and artifact integrity tests verify version strings, package IDs, file names, byte counts and SHA-256 digests.
- The extension test verifies every ZIP entry against the matching source file and checks the extension's minimal permissions and allowed origin.
- PR #62 CI run `48954751846` completed with success for all 8 jobs: files/syntax, dependency audit, unit/integration, Chromium, Firefox, WebKit, deep browser isolation and aggregate result.
- The post-merge Render deploy for `458b90e7dde2ad57914e4cb0a8a36a686c285326` reached `live` at `2026-12-12T09:10:54Z`. Both origin and custom-host `/healthz` returned HTTP 200; `/privacy`, `/terms`, `/security`, `/guide` and `/support` also returned HTTP 200. The main page reports 0.29.5. The GitHub Actions monitor continues checking both hostnames every 15 minutes.
- Staging GET-only `/healthz` load test completed 84 requests with concurrency up to 5, all HTTP 200 and 0% errors; p95 during the five-client soak was about 366 ms. This does not establish AI/API capacity or multi-instance quota consistency.
- A verified Firestore snapshot was restored on the 2026-12-11 startup. After the 2026-12-12 deploy, a new encrypted `snapshot_created` event was logged: 528,384 bytes, two parts, SHA-256 `5063e41cbe7edc7dccbaa7379aa370b994a0ac3566072239e05f7e0098e9cd6c`. A post-deploy `snapshot_verified` event was not observed in the inspected log window; this is upload evidence, not a new restore/read-back confirmation. Render Free local storage remains ephemeral and the five-minute snapshot interval is not zero-data-loss protection.

## Appearance and voice follow-up — 2026-12-12

- The default appearance is light and labelled «По умолчанию». Legacy seasonal theme values are normalized to light during startup, account preference updates and AI setting actions; the seasonal theme option and stylesheet have been removed.
- Five base accent colors are persisted in device-local display preferences. A legacy account color is imported once only when the device has no saved palette. Subsequent choices no longer compete with account preference refreshes.
- Manual hue, saturation and lightness sliders have been removed. The standard and expanded preset palettes remain available according to the existing Early Access setting.
- Browser tests cover legacy theme migration, available theme options, the preset palette and persistence after reload. Voice UI and offline speech regression suites remain part of the CI matrix.

## Production guest voice smoke — 2026-12-13

- Production /healthz returned HTTP 200 and the served frontend JavaScript included the guest Voice Mode access fix.
- A browser smoke test completed guest entry and Voice Mode open/pause/resume/close transitions with a controlled SpeechRecognition stub. It does not verify a physical microphone or a live speech-provider transaction.
- The GitHub OAuth start endpoint returned HTTP 302 with the registered callback URI, state parameter and read:user user:email scopes.
- A callback with an intentionally invalid state was rejected with OAUTH_STATE_INVALID and did not issue a pongy_session cookie. A real user consent and token exchange remain unverified.
## Main-branch updates — 2026-12-13

- PR #68 merged as 96f13a02f9f3dd4cd867e5a29511be49620c7680; PR CI 49106699188 and post-merge main CI 49107886392 passed. The production frontend includes the guest Voice Mode access fix.
- PR #52 merged as eb205569d10e8900bf23c32bdced4f6946fe08c3; PR CI 49109429953 and post-merge main CI 49111639405 passed. The change adds regression tests for GitHub OAuth state mismatch and replay rejection; it does not change production OAuth implementation or secrets.
- PR #51 merged as 2122fe590b7ffea534389013dd24a42df3a873e8; required PR CI run 49111768955 passed all 8 jobs. Specialist handoff preserves the active user request, selected extension metadata/instructions and a hard 48,000-character serialized budget. Local full Node suite on the final PR tree: 1,178 passed, 0 failed, 1 skipped.
- Post-merge main CI run 49113096428 checked commit 2122fe590b7ffea534389013dd24a42df3a873e8 and completed successfully across all 8 required jobs: unit/integration, Chromium, Firefox, WebKit, files/syntax, deep browser isolation, secret/dependency audit and aggregate check.
- Production remained healthy during post-merge checks: /healthz returned HTTP 200, /api/config reported version 0.29.5 with Google and GitHub sign-in enabled, and the served frontend asset still contained the guest Voice Mode allowlist.
- OAuth verification remains scoped: the start route returned HTTP 302 with the configured callback and state; an invalid-state callback was rejected with OAUTH_STATE_INVALID without creating a session. A complete interactive user consent/token exchange was not performed.

## Production rollout after PR #70 — 2026-12-15

- PR #70 merged into `main` as `bd9dd52126562adc930514e533ee0933128d4819`; the required PR workflow run `49579680982` succeeded on HEAD `cfdc93f`: server unit/integration (1,230/1,230), Chromium, Firefox, WebKit, files/syntax and release manifest, secret/dependency audit, deep browser isolation and aggregate result.
- Render deploy `dep-dcgm703tqb8s73b3hi30` built successfully and reached `live` for the merge commit. Build logs show `npm ci` added 260 packages and reported zero vulnerabilities. The server restored a previously verified encrypted SQLite snapshot (561,152 bytes), started successfully, and created a new verified snapshot after startup.
- Production smoke after rollout: custom hostname and Render origin `/healthz` each returned HTTP 200 with `status: ok`; homepage returned HTTP 200 and declared app version 0.29.5. The versioned frontend JS and CSS assets returned HTTP 200 and contain the newly deployed model-catalogue styles/logic. Unauthenticated `GET /api/ai/models` returns HTTP 401, confirming the model catalogue is protected by authentication.
- This smoke does not validate an authenticated user's live OpenRouter catalogue contents or a successful model completion. Real provider balance/quota, interactive GitHub OAuth, SMTP delivery and device-level voice/install checks remain separate. Snapshot startup restore is not the same as a disaster-recovery exercise into a separate scratch database.

## Not yet independently verified

- Production Focus ZIP download returned HTTP 200 and 9,207 bytes; its SHA-256 matched the committed `MANIFEST.sha256` entry.
- `/auth/github` starts with HTTP 302 and the registered callback URI; a full interactive consent/token exchange remains unverified.
- Physical installation and upgrade on Windows 11 and Android devices.
- Completed interactive GitHub OAuth login.
- Live Fish Audio TTS/STT provider transactions and real microphone sessions.
- Full Smart PC end-to-end execution on the target Windows installation.
- Multi-instance Redis counter consistency and a sustained production capacity baseline.
- Disaster recovery into an isolated scratch database and an independent external security audit.
- Customer-managed WAF/CAPTCHA/ASN/country controls; the domain's DNS/CDN account is not under project control.

Successful automated checks are evidence for the tested paths only. They are not a guarantee that the software is bug-free, an SLA, a security certification or a substitute for real-device testing.

## Versioning rule

The release line remains pinned to 0.29.5 until a separately reviewed version change updates the package metadata, native metadata, public download links, release notes, checksums and regression tests together. Cache-busting tokens are treated as active release metadata, not historical release records.
