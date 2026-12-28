# Licensing draft: AGPL-3.0-or-later, upstream MIT kept, SPDX plan

- **Status:** draft for the owner. It is on branch `chore/license-draft` with no PR, and nothing here is merged.
- **Date:** 2026-12-28
- **Fork point:** upstream MonitoRSS `main` at `b373a89b594c1cb16f01454b2f3cc31353f57c24` (26 Dec 2026), forked 27 Dec 2026.

## What this branch adds

| File | What it is |
|---|---|
| `LICENSE` | The AGPL-3.0 text, exactly as served by gnu.org/licenses/agpl-3.0.txt on 28 Dec 2026 (661 lines). GitHub detects the licence from this file. |
| `LICENSES/MIT-MonitoRSS.txt` | Upstream's root `LICENSE.md`, moved with `git mv` and unchanged (`Copyright (c) 2023`). |
| `LICENSES/MIT-monitorss-logger.txt` | Byte-for-byte copy of `packages/logger/LICENSE` (`Copyright (c) 2021 MonitoRSS`). |
| `LICENSES/MIT-discord-rest.txt` | Byte-for-byte copy of `packages/discord-rest/LICENSE` (`Copyright (c) 2020 Michael T`). |
| `LICENSES/README.md` | An index: which notice covers what. |
| `NOTICE` | The fork statement (upstream URL, fork commit and date), the licensing relationship and the credit. |
| `README.md` | A closing *Licence* section with the same facts in short. Nothing else in the README changes; the brand rename handles the rest. |
| `docs/licensing/spdx-plan.md` | This file. `.gitignore` gets a `!docs/licensing` exception next to `!docs/decisions`. |

## The relationship, stated plainly

- Upstream MonitoRSS is MIT. The MIT License lets anyone use, modify, sublicense and distribute the code, including inside a work under another licence, as long as the copyright and permission notice goes with it.
- IceSignal does that. The combined work, and every change made after the fork point, is under AGPL-3.0-or-later. The upstream notices are kept verbatim in `LICENSES/`.
- The MIT terms still cover the upstream code as received, and anyone can still get that code under MIT from upstream. IceSignal can't take MIT away from it, and doesn't try to.
- The AGPL's network clause (section 13) applies to IceSignal as a whole. Anyone who runs a modified IceSignal as a service must offer its users the corresponding source.

## Where the files stand (main at `70db514`, plus this branch)

| Group | Files | Licence |
|---|---|---|
| Upstream, unchanged since the fork point | about 1,770 | MIT (`LICENSES/MIT-MonitoRSS.txt`); part of the AGPL whole |
| Upstream, modified by IceSignal | 85 | MIT for the upstream part, AGPL-3.0-or-later for IceSignal's changes |
| New in IceSignal (`docs/decisions`, `docs/fork-audit`, `docs/development-plan.md`, `docs/LAB.md`, `scripts/ci`, `scripts/docker`, `scripts/lab.sh`, `scripts/pii-scan.mjs`, `tools/fork-audit`, `.icesuite.json`, `lab.env`, `.npmrc`, `LICENSES/README.md`, `NOTICE`) | about 20 | AGPL-3.0-or-later. `tools/fork-audit/fork-audit.mjs` already carries the header. |
| `packages/discord-rest` (vendored) | 32 | MIT, `Copyright (c) 2020 Michael T` (see question 4) |
| `packages/logger` | — | MIT, `Copyright (c) 2021 MonitoRSS` (see question 4) |

## SPDX plan (proposed, not applied)

1. **New files IceSignal writes** get a two-line header in the file's comment style:
   ```
   SPDX-License-Identifier: AGPL-3.0-or-later
   SPDX-FileCopyrightText: <year> <IceSignal copyright holder>
   ```
   The holder is question 1. `tools/fork-audit/fork-audit.mjs` already has the first line.
2. **Upstream files are not edited just to add headers.** That would touch about 1,850 files, add noise to every upstream merge, and say nothing `LICENSES/` and `NOTICE` don't already say. Instead, add one `REUSE.toml` at the root with path annotations:
   - Every path present at the fork point gets `MIT AND AGPL-3.0-or-later`, with `SPDX-FileCopyrightText = "MonitoRSS contributors"` plus the IceSignal holder for later changes.
   - `packages/discord-rest/**` gets `MIT` and `2020 Michael T`. `packages/logger/**` gets `MIT` and `2021 MonitoRSS`.
   - Precedence is "closest", so a file's own header wins.
3. **Package manifests:** after the owner decides, set `"license"` in IceSignal's own manifests: the root, `services/*`, `e2e` and `services/backend-api/client`. Today they say `MIT` or nothing. The packages follow question 4.
4. **Checking:** run `reuse lint` (fsfe/reuse) in CI once the headers and `REUSE.toml` are in, so a new file without a licence fails the build. The `LICENSES/` names would then move to REUSE's form: `LICENSES/MIT.txt` and `LICENSES/AGPL-3.0-or-later.txt`, with the copyright lines carried by `REUSE.toml`. That rename is part of this step, not this draft.

## Open questions for the owner

1. **Copyright holder for IceSignal's own work:** your legal name, a handle, or "IceSignal contributors"? Nothing here names anyone yet.
2. **Upstream's root notice has no holder:** it reads only `Copyright (c) 2023`. It's kept verbatim. Should `NOTICE` also credit "MonitoRSS contributors (2017–2026)"? Upstream's history begins in January 2017.
3. **Upstream files IceSignal modifies:** is the per-path `MIT AND AGPL-3.0-or-later` in `REUSE.toml` enough, or do you want a header added whenever IceSignal edits an upstream file?
4. **The shared packages:**
   - Should `packages/contracts`, `packages/logger` and `packages/discord-rest` stay MIT, IceSignal's changes included, so they stay reusable on their own terms? Or should changes to them be AGPL like the rest?
   - Their manifests say `MIT` today. `packages/contracts` has no `LICENSE` file; it inherits the root one.
5. **Docs licence:** should `docs/` (the plan, decisions and audits) be AGPL like the code, or under a docs licence such as CC-BY-4.0?
6. **Files whose licence I'm not sure of** (not guessed):
   - `services/backend-api/client/public/mockServiceWorker.js` is generated by Mock Service Worker 2.7.1 (mswjs/msw, MIT upstream). It has no notice. Should a notice be added to `LICENSES/`, or should the file be generated at build time instead of committed?
   - `services/feed-requests/src/test/data/feed.xml` is a test fixture that carries `Copyright 2022 The New York Times Company`. It looks like a copy of a real third-party feed, so it's third-party content under neither licence. It should be replaced with a synthetic feed.
   - `services/backend-api/client/src/logo.svg`, `favicon.svg` and `images/favicon.ico` are upstream's branding. They're MIT as committed, but a logo can also be a trademark. The brand rename should replace them.
7. **REUSE adoption:** do you want the `REUSE.toml` and `reuse lint` route (plan steps 2 and 4), or only `LICENSE`, `LICENSES/` and `NOTICE`?
