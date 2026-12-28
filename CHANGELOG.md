# Changelog

## 1.1.0 — 2026-12-29

License and provenance update; no functional behavior changes.

- Relicense this and future releases under GNU AGPL-3.0-only. The previously published v1.0.0 was MIT-licensed; its Release, tag, and public Git history were subsequently withdrawn on 2026-12-29. Copies already distributed remain under MIT.
- Add copyright and `SPDX-License-Identifier: AGPL-3.0-only` headers to all original source, test, CLI, client, and viewer files.
- Expand NOTICE and README with author, original-project, and modified-distribution attribution requirements.
- Add TRADEMARK.md with brand and attribution rules, and add automated tests for the license and origin headers.

## 1.0.0 — 2026-12-29

First public release.

- DSH bundle with the **@gongch/Tripo3D Creator** agent mode and the `tripo-cli-workbench` skill.
- Generation: text-to-3D, image-to-3D, and 2–4 view image reconstruction.
- Processing: re-texture, format conversion, decimation, UV unwrap, rig-check, rig, preset animation retargeting, segmentation, mesh completion, and smart segmentation.
- Free local dry-run quotes, explicit native approval, one-shot submission, balance/expiry/account checks, content-policy rejection details, and uncertain-submission reconciliation.
- Honest cost states: estimated, free, unknown, and official-docs; unknown costs and documented list prices are clearly labelled (see README for exact semantics).
- Session-scoped in-conversation quote/task card, Tripo device-login flow, automatic background sync/download, and right-side 3D viewer.
- Before-edit preview of the source GLB, with result switching after success.
- Ledger-backed diagnostics for rig-check and smart-segmentation results.
- 36 automated tests with a deterministic local mock CLI; real Tripo CLI dry-run and real paid-generation verification documented in the README.
