# WinGet submission draft

Proposed package ID: `PongyAI.PongyAI`.

The current 0.29.6 MSI metadata, ProductCode and SHA-256 were read from the generated installer. The three YAML files under `manifests/p/PongyAI/PongyAI/0.29.6/` are a submission draft for the separate `microsoft/winget-pkgs` repository; they are not a WinGet reservation or an accepted listing.

Before submission:

1. Merge and publish the Pongy AI 0.29.6 application release.
2. Confirm that the exact HTTPS installer URL in the installer manifest returns the 0.29.6 MSI and that the file SHA-256 still matches.
3. Confirm that the official download host is stable and controlled by the publisher. The current `devs.surf` subdomain is not controlled by the project owner, so long-term hosting should be reviewed before submitting a permanent package URL.
4. Run `winget validate` against this folder and test install, upgrade and uninstall in Windows Sandbox.
5. Submit this one-version, three-file manifest set to `microsoft/winget-pkgs` as a separate PR. Do not submit a GitHub Release; WinGet reads the MSI from the public installer URL.

The MSI is per-user x64 and its WiX package supports major upgrades. The MSI currently has no trusted Authenticode signature; the publisher has explicitly accepted this for the current release. Microsoft may still apply its own validation policies.
