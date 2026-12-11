# Production availability monitoring

The GitHub Actions workflow `Production availability monitor` performs a read-only GET to both the Render origin hostname and the configured Pongy custom hostname every 15 minutes. It retries transient connection failures twice and accepts only an HTTP success response containing `{"status":"ok"}`.

When either endpoint fails, the workflow opens one issue titled `[monitor] Pongy production health check failed`. It does not create repeated issues while the incident remains open. After both probes recover, it closes the open incident automatically. The probe does not send account data, request bodies, IP addresses or credentials.

The alert is a GitHub issue and Actions failure. Notifications depend on the repository's GitHub notification settings; this is not an on-call paging service, an uptime SLA, or a substitute for provider-level monitoring. Keep Render's deploy-failure notifications enabled and review CPU/memory, request latency and backup diagnostics in the Render dashboard.
