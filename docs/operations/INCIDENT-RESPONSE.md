# Incident response runbook

## Severity

- SEV-1: suspected cross-account exposure, credential compromise, destructive data loss, remote code execution or broad outage.
- SEV-2: major feature outage, repeated authentication failures, abnormal provider spend, moderation bypass or sustained elevated errors.
- SEV-3: isolated UI defect or limited degradation with a workaround.

## First response

1. Record UTC start time, reporter, environment, commit SHA, affected service and symptoms.
2. Preserve relevant logs/request IDs; redact passwords, tokens, API keys, verification codes, cookies, prompts and personal data.
3. Assign one incident lead and maintain one chronological log.
4. For compromise: restrict affected route/integration, revoke exposed credentials at provider, rotate affected secrets, invalidate sessions where appropriate and preserve evidence.
5. For overload: disable only affected expensive feature or enable maintenance; apply edge controls through infrastructure owner. Do not raise limits to hide overload.
6. For suspected corruption: stop affected writes, verify last known-good encrypted backup, restore to isolated copy and validate integrity before production recovery.

Tell affected users what is known, data categories potentially involved, recommended actions and next update time. Do not speculate or disclose another user's data. Follow applicable legal notification timelines with qualified counsel.

Patch on a dedicated branch, require full CI, validate in staging, restore minimum service, monitor errors/latency/isolation and keep rollback available. Within five business days where practical, record timeline, root cause, impact, data categories, recovery time, backup recovery point, detection gaps and corrective actions with owners/due dates.
