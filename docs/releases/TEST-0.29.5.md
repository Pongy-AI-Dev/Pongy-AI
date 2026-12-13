# Pongy AI 0.29.5 — release verification

Verification record updated: 2026-12-12. PR #62 merged as `458b90e7dde2ad57914e4cb0a8a36a686c285326`; latest required CI run `48954751846` passed all 8 jobs on PR HEAD `31a4167cb6c3fb90d4347e26287d2cab38f30719`. This report separates repository/CI evidence from checks that still require real devices or external accounts.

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
