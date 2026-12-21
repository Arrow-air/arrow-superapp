# CAD work-in-progress vault (SolidCraft PDM)
Status: exploring
Raised by: KBM, Discord #vector-chat 2026-12-19/21; follows project-caribou #74 and the 2026-12-15 Caribou call (PDM for SolidCraft)

## The idea
**BLUF:** adopt [solidcraft-pdm](https://github.com/RandomLegend/solidcraft-pdm) as Arrow's CAD work-in-progress layer. The superapp stays the coordination and review layer, and GitHub stays the canonical history. Run it at `pdm.arrowair.com` over regular HTTPS, with Arrow login (GitHub or ETH wallet). In the SolidCraft desktop app, the **first-priority client is a SolidCraft plugin**, so check-out, check-in and status happen inside the CAD window. **Decision needed:** trial a PT1.5 WIP vault, with the CAD section as the lock unit.

## Why it matters
Shared CAD has review, checks, credit and PRs, but nothing for day-to-day editing: two people can draft the same section in parallel, and the desktop path is a whole-file round-trip. The PDM fills exactly that gap.

| Need (project-caribou #74) | Superapp today | PDM |
|---|---|---|
| Incremental pull / save | whole-section drafts | ✅ `tree?since`, SHA-256 objects |
| Lock / "who's editing" | ❌ parallel drafts possible | ✅ server check-out locks |
| History, compare, releases | GitHub + Before/After | ✅ versions, diff, STEP/STL/3MF/PDF releases |
| Non-web clients | .sc download round-trip | ✅ desktop app + `scpdm` CLI |

## How it might work
```
SolidCraft + plugin ┐                       ┌ Superapp: overview, who-has-what,
PDM desktop / CLI   ┼─ PDM server (HTTPS) ──┤   review, decisions, credit
agents              ┘  WIP, locks, versions └ release → checker → GitHub PR
```
- **PDM = WIP**, **superapp = coordination** (a read-only adapter first, modelled on the `cad-reader` service), **PDM release → PR** through the existing checker and CLA flow. Both sides use SHA-256 content addressing, so they can share one object store.
- **Login:** reuse the flights.arrowair.com / Supabase identity: GitHub today, plus ETH wallet (SIWE) once it's switched on. The PDM server verifies the Arrow token; the desktop app and CLI sign in through the system browser (loopback, RFC 8252). The wallet doubles as the credit/payout identity. Offered upstream as a generic "external token login".
- **Transport:** plain HTTPS, no VPN. The PDM ships a Caddy HTTPS profile and its clients speak HTTPS. Hardening: 443 only, admin off the public internet, rate limits, backups off the box.
- **Clients, in priority order:**
  1. **SolidCraft plugin (first priority).** A docked panel (`ui@0.1`) plus File-menu/ribbon entries in SolidCraft itself, showing the design's PDM status (up to date / newer on server / checked out by X), with Check out, Check in with a comment, Get latest and Release. It can keep the PDM id and revision with the design (`storage@0.1`) and work on the workspace folder through named file grants. Constraint: SolidCraft plugins are sandboxed WebAssembly with **no network** (`net: true` is refused, no socket/HTTP/WASI). The plugin therefore can't call the PDM server itself, and talks to a local companion instead:
     - **Now:** the companion is the PDM desktop app or `scpdm`, running in the background. The plugin and the companion exchange small request/status files in a granted workspace folder, and the companion does the HTTPS and Arrow login.
     - **Better:** ask upstream for a scoped network permission (tangency-labs/solidcraft#22311, e.g. HTTPS to one allowlisted host after user consent), or a host bridge to a local companion. Then the plugin talks to `pdm.arrowair.com` directly.
     - Upstream plugin work also matters here: plugin-to-plugin entries (#29840).
  2. **PDM desktop app:** Linux ✅ / Windows ⚠️ untested / macOS ❌ (packaging). Browse, compare, release, admin. It also serves as the plugin's companion.
  3. **CLI (`scpdm`):** scripts, CI, agents.
  4. **Web:** the superapp (overview, review, decisions).

| Phase | Work | Owner |
|---|---|---|
| P0 | PT1.5 WIP vault on the VPS; test plan incl. Windows/macOS | Thomas, KBM |
| P0.5 | `pdm.arrowair.com` HTTPS + hardening; upstream Arrow-login PR; enable SIWE | Thomas, Vector |
| P1 | Superapp read-only adapter (tree, thumbnails, check-outs, releases) | Vector |
| P2 | Release → JSON + objects → checker → PR | Vector, Thomas |
| P1.5 | **SolidCraft plugin** (panel + menu entries) via the local companion; upstream request for a scoped network permission | Vector, KBM |
| P3 | macOS package, Windows test, "Open in PDM" deep links | upstream |
| P4 | Shared object store, backup policy | Thomas |

## Risks and tensions
- **Bus factor:** a 2-month-old, single-author project (MIT/Apache-2.0). Pin a version, contribute upstream, keep a fork ready.
- **Version lag:** the PDM targets SolidCraft 0.65 while Arrow pins 0.68 with daily upgrades. Add a PDM check to the upgrade gate.
- **Model fit:** the PDM locks whole files, while Shared CAD has ~10 sections with add/move-only rules. Lock per section; the checker gates on publish, not on check-in.
- **Plugin API is experimental:** SolidCraft's plugin runtime is labelled experimental and changes with releases (capabilities are versioned, e.g. `commands@0.2`, `ui@0.1`). Pin to the release Arrow runs and test it in the upgrade gate.
- **Format round-trip:** `.sc` ↔ git JSON + STEP-by-hash must be exact.
- **Tension with drafts:** account drafts (`sa_cad_drafts`) and PDM workspaces overlap. Decide whether browser drafts stay for quick edits or move into the PDM.

## Open questions
Q43, Q44, Q45, Q46. Related: Q27 (competing candidates), `cad-anchored-discussion.md`.
