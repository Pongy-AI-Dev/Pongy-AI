# Free hosting migration assessment for Pongy AI

**Status: research and pre-migration plan only. No hosting account, Render service, DNS record, production secret, or user database has been changed.**

## Requirements derived from the current application

Pongy is not a static landing page. Its deployment needs a Node.js 22 runtime, native `better-sqlite3`, an explicitly persistent data path, long-running HTTP/SSE responses, file processing, scheduled/background work, secure environment variables, and connectivity to the existing Firebase/Firestore and Redis dependencies. A hosting offer that only serves static assets or sleeps on every idle period is not a drop-in replacement.

## Leading candidate: Northflank Sandbox

The current Northflank pricing page describes a free Sandbox with up to two services, two jobs, one database, up to $20/month of Northflank Cloud resources, and no service sleeping. A valid payment method is required. Public HTTP ports receive an automatically generated HTTPS hostname under `code.run`; no project-owned DNS record is needed for that platform hostname. Northflank volumes can persist files across restarts.

A rough illustration at published list rates for a 30-day month is: 0.1 vCPU (about $1.22), 0.5 GB RAM (about $3.04), and a 5 GiB persistent disk (about $0.58), before network egress. That is approximately $4.84/month of resource consumption, which is within the stated $20 Sandbox resource allowance at these assumed settings. This is an estimate, not a quote: actual usage, deployment sizing, add-ons, disk IOPS, egress, taxes, and plan terms must be checked in the account. A payment method is required, so this is not a no-card option; confirm spending/overage controls before creating resources.

Why it is the first migration candidate:
- It can run the existing Node.js application rather than forcing a rewrite to an edge runtime.
- A single-replica persistent volume can hold SQLite and local durable state across restarts.
- It provides a generated `code.run` HTTPS address without access to the `devs.surf` DNS zone.
- Its no-sleep Sandbox is a better availability fit than free plans that spin containers down.

Limitations:
- The free Sandbox is a resource allowance, not a production SLA or a guarantee of permanent free capacity.
- A mounted volume is single-writer storage; keep the application at one replica unless the persistence model is deliberately redesigned.
- Redis and Firestore connectivity, outbound email, OAuth callback registration, and the complete backup/restore flow still need end-to-end testing.
- If the account requires a payment method the user cannot provide, this candidate is not usable.

## Other options

| Platform | Relevant free offer | Why it is not the first fit |
| --- | --- | --- |
| Railway | $5 monthly usage, up to 0.5 GB RAM per service and a 0.5 GB volume; no card | Container services sleep after 5–10 minutes without outbound activity. When the allowance is consumed, services stop until the next cycle. Useful for testing, not the always-on target. |
| Oracle Cloud Always Free | Up to 2 Ampere OCPUs, 12 GB RAM, and 200 GB combined block-volume storage in the home region | Strongest raw compute/storage for $0, but registration requires card verification. Capacity is not always available, and Oracle may reclaim Always Free VMs that meet its seven-day idle thresholds. Operations, patching, backups, TLS, firewalling and monitoring become our responsibility. |
| Cloudflare Workers Free | 100,000 requests/day, 128 MB memory and 10 ms CPU per HTTP request | Not compatible with the current Node/SQLite server as-is. Native modules and the current process model would require a major redesign around Workers-compatible storage and runtime APIs. |
| Koyeb Free | 0.1 vCPU, 512 MB RAM, 2 GB SSD | No persistent volumes for the free instance; scales to zero after one hour without traffic. Koyeb says the free instance is for testing/hobby use, not production. |

## Existing domain: a hard constraint

The production hostname is `pongy-ai.devs.surf`. A platform-generated `code.run` hostname is a different origin. Replacing the custom hostname at the new host requires access to the DNS zone (for example, updating the relevant CNAME/A/AAAA records). Without the DNS owner's cooperation, that exact hostname cannot be moved.

The app can be trialled on a platform-generated HTTPS hostname without DNS access, but this changes the public origin. Firebase authorized domains, GitHub OAuth callback URLs, cookie/origin checks, CORS allowlists, and canonical/indexing URLs then need a coordinated update. The existing hostname must remain on the current host until that migration is deliberately approved.

## Data-safe migration sequence

1. Create a separate staging service on the candidate platform, using one replica and a persistent volume. Do not connect it to the live user database for the first boot.
2. Build the image with the repository's Node.js 22 runtime and test native SQLite, file storage, HTTP streaming, uploads, background tasks, memory limits, and graceful shutdown.
3. Restore a verified Firestore SQLite snapshot into an isolated scratch database. Compare row counts, integrity checks, encryption/decryption, and application-level reads. Do not overwrite the current database.
4. Connect staging to non-production Firebase/OAuth settings first. Verify sign-in, history, file operations, rate limits, Redis and scheduled tasks.
5. Validate persistent-volume behaviour across restarts and redeploys. Verify backup creation and restoration before considering any production cutover.
6. Only after every check passes, decide whether to use the generated host or ask the DNS owner to point the existing hostname to the new platform. Preserve the existing Render service and verified backups throughout the migration window.

**Decision:** Northflank is the most promising near-drop-in candidate to test first, but not approved as production and not yet deployed. If no payment method is available, Oracle Always Free is the next infrastructure experiment, subject to its registration, capacity, idle-reclamation, and operational constraints. None of these options solves the custom-domain DNS ownership problem.
