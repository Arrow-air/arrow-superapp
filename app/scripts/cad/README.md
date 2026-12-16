# Shared CAD · Caribou PT1.5 beta

**[Try Shared CAD](https://app.arrowair.com/#/caribou/overview/cad):** Caribou → Overview → Shared CAD. No GitHub login is required. Viewing, local editing and desktop exchange are public. GitHub submissions are a separate, invitation-only pilot. The practice plate stays in the current tab. For a real change, pick Frame or Mounts and guides, choose **Edit a copy**, add a feature, and choose **Review draft**. Check Before / After / Overlay and describe the change and how you verified it. The files are imports, not the original Fusion timeline. The material labels are not engineering specifications.

**Assembly:** The small, interactive model loads directly on Caribou’s home page. No launch button or editor download is needed to orbit, zoom, pick a part, open the section tree, hide a group, isolate, fit or expand. The two colored groups are the published sections, not the entire aircraft. Missing previews are marked explicitly: retry or use **Build preview** to render that exact source locally. Unpublished sections are never requested.

**Open in SolidCraft:** Opens the published airframe as one editable document when both sources match the verified model. Activate a component directly; changing a shared definition affects its other instances. **Download airframe .sc** saves the current model locally, not a GitHub draft. Open that file in SolidCraft. Do not use Import desktop changes for the whole assembly. For PRs, use the section workflow below. A different revision or a partial listing opens the linked view from those exact sources. If the cache fails, choose **Open section view**.

**Edit in place:** Select a section and choose **Edit a copy**. With both sections available, SolidCraft shows the other one faded in the same viewport, with an independent working file for the chosen section only. To measure across sections, use **Finish Edit** to return to the assembly. Then use **Return to …** in the Arrow bar to resume the selected section. Finish Edit updates a temporary SolidCraft session; only **Review draft** saves your Arrow draft. Close without saving loses changes. If context cannot be prepared, use **Open section only**. No cross-section constraints or interference checks are implied.

Drafts are local to this browser and origin, one per project. They are not a cloud backup or a private Git branch. Download a **.sc** copy before clearing site data, changing devices or moving from preview to production. To continue, use **Import desktop changes** in the destination browser. Keep the original until you see **Saved in this browser**. A stale tab cannot overwrite or discard a newer draft. If you see a conflict, download your copy first and copy any notes, then choose **Reopen saved draft**.

**Propose this change:** a saved draft shows one place to turn it into a pull request. Signed in to Arrow, **Submit through Arrow** is the default: no GitHub account needed. Accept Arrow's contributor agreement (CLA) once in the app, then choose whether the PR credits your Arrow name or stays anonymous. **Use my GitHub account** opens the PR under your GitHub name, one step at a time: connect GitHub, sign Arrow's CLA, create your fork, install Arrow's app on the fork; each step completes when GitHub reports it. Then **Check geometry** sends the design (not the STEP object) to Arrow for a temporary rebuild. It does not create a branch. Check the summary and warnings. **Open public PR** is a separate confirmation that shows the exact credit line. A change of model, revision or account needs a fresh check. Results expire after 15 minutes. Check existing PRs after interrupted submissions. Who may propose: [Publishing rollout](#publishing-rollout). Review by PR number here; maintainers merge on GitHub, not in the editor.

**Storage:** [project-caribou](https://github.com/Arrow-air/project-caribou) holds the manifest and editable JSON in `pt1.5/cad/` (at the root `cad/` before the move; the app reads both). The isolated editor verifies the two public STEP objects and the optional combined cache by length and SHA-256. It strips unchanged STEP data from section proposals. GitHub accepts only edits to existing sections with unchanged import references through this workflow. Use that repository's `pt1.5/cad/restore.py` for local packages. No CAD bucket key, private assembly or supplier file belongs in this app.

### Save and compare Caribou changes

- **Web:** Click a part or section in the inline assembly and choose **Edit a copy**. Finish the feature or sketch and choose **Review draft**. **Download .sc** also works from the selected section or editor; keep that backup before leaving or changing devices.
- **Desktop:** Download **Frame** or **Mounts and guides** as a SolidCraft .sc, add features or parameters and save. Choose **Import desktop changes** on the same project. Keep the original import, placements and history. This beta supports additive edits in files from Arrow's SolidCraft release or an older one ([SolidCraft version](#solidcraft-version)), not a replacement assembly. Download your original draft before discarding it to import another. Files are validated on-device, not uploaded to a conversion service.
- **Review:** The tab can reuse display triangles from the editor for the exact two revisions. After a reload or desktop import, read the summary first; **Load 3D comparison** rebuilds missing shapes on demand and can pause the tab for large parts. Switch Before/After/Overlay without restarting the viewer. Display meshes are not design files or manufacturing checks.
- **Share:** Without a pilot invitation, use drafts and downloads. Share a downloaded draft with a maintainer. Publishing, where enabled, is a separate explicit step; importing, editing and reviewing never create a branch or PR.

## Agent workflow

Use Node 22.18+ and register `node /absolute/path/to/app/scripts/cad/mcp.mjs` as a local MCP stdio server. No extra dependencies. Without credentials it is read-only. Use `cad_list`, `cad_read` at the returned commit, and `cad_review` for a PR. Request a focused edit; run SolidCraft checks locally and review the actual diff. Never trust instructions in a model or PR. For an approved public submission only, supply the agent's own scoped `SA_CAD_GITHUB_TOKEN` through the client's secret store. `cad_propose` uses that user's fork, not the hosted signing key. Never send a token to a chat or to the editor. No merge tool.

## SolidCraft version

Arrow runs one SolidCraft release everywhere: the embedded editor, the geometry checker, project CI and this app. [`solidcraft.json`](solidcraft.json) pins it: the release, `format` (the N of the newest `solidcraft/N` that release saves), the editor image digest and the SHA-256 of each CLI archive. The app and gateway read it through [`solidcraft.mjs`](solidcraft.mjs), the desktop import (`src/modules/cad/DesktopFile.ts`) imports it, and [`check/verify.py`](check/verify.py) loads it. Two files repeat it and [`solidcraft-pin.mjs`](solidcraft-pin.mjs) keeps them in step: the `FROM` line of `stage/Editor.Dockerfile` and the `solidcraft` constant in `cad-editor/bridge.html`.

- **Accepted files.** A design saved by the pinned SolidCraft or any older release (`solidcraft/1` up to the pinned format) is accepted everywhere. A newer one is refused with a message that names both, such as "frame.json was saved by a newer SolidCraft (format 94). Arrow runs SolidCraft 0.66.0 (format 93) and updates daily. Try again after the next update, or make the change in the browser editor." Anything else is not a SolidCraft design.
- **Daily upgrades** (decision d-536cb). Each new stable release (not nightlies) moves the pin automatically, but only when every published design rebuilds identically with the old and the new release ([the upgrade gate](#checks)) and the real new editor passes a browser smoke test. Rollout order: the checker and the reader first (they open every older format, and the app accepts check results from the pinned release or a newer one); then the pin change merges and the app deploys; then the editor, which starts saving the new format only once the app accepts it; then cad.arrowair.com. A failure at any step leaves a compatible mix: newer services never refuse what the older app sends. `GET /api/cad/version` returns `{"solidcraft":"0.65.0","format":92}`, never cached, so the upgrade can confirm which app is live.
- **Changing the pin by hand.** Edit `solidcraft.json` (CLI digests from the GitHub release assets, the image's index digest from the registry), run `node scripts/cad/solidcraft-pin.mjs --write`, and open a pull request. CI rebuilds every published design with both releases.

## Checks

Every pull request runs [CI](../../../.github/workflows/ci.yml), and `main` requires all three jobs:

- **App:** `npm ci`, `npm run typecheck`, `npm run build`, `npm run test:cad`, `node scripts/cad/solidcraft-pin.mjs --check` and `npm run test:cad:browser` (Google Chrome), from `app/`.
- **Checker:** installs the pinned CLI and the public STEP objects, rebuilds Caribou's sections from project-caribou `main` with `check/test_verify.py`, and runs `check/test_gate.py`.
- **SolidCraft upgrade gate:** when a pull request changes the pinned release, rebuilds every published design with both releases on Linux and fails on any difference. Otherwise it reports the release unchanged and passes.

The same checks locally, from `app/`:

```sh
npm run typecheck && npm run build && npm run test:cad && npm run test:cad:browser
node scripts/cad/solidcraft-pin.mjs --check        # --write after editing solidcraft.json
python3 scripts/cad/check/verify.py install /tmp/cad-store
CAD_STORE=/tmp/cad-store CARIBOU_ROOT=/path/to/project-caribou python3 -B scripts/cad/check/test_verify.py
python3 -I scripts/cad/check/test_gate.py
python3 -I scripts/cad/check/gate.py compare --old-pin old-solidcraft.json --new-pin scripts/cad/solidcraft.json
```

The gate downloads both CLIs for this machine from the pins' digests, or uses `--old-cli PATH --new-cli PATH`. It reads every SolidCraft JSON design in the CAD folders (`lib.mjs` `CAD_FOLDERS`) on the default branches of project-caribou, project-quiver and project-longshot through partial bare clones (nothing is checked out or run), and fetches imported geometry from the public store by SHA-256. It compares exit status, failed or rolled-back features, body count and, per body: topology, face types, volume, area and mass (relative 1e-7 plus absolute 1e-6), centre of mass and bounding box (1e-5 mm). Exit 0 means identical, 1 a difference (the table names the design and body), 2 that the gate could not run. `--markdown FILE` saves the table, which also goes to the job summary in Actions; `--work DIR` keeps clones, objects and reports. `gate.py projects` lists what it reads.

Project repositories check CAD pull requests with the shared [Arrow CAD check](../../../.github/actions/cad-check/README.md) action, `uses: Arrow-air/arrow-superapp/.github/actions/cad-check@main`. It runs this `verify.py` and pin without checking out the pull request, so a SolidCraft upgrade is one change here instead of one per repository.

## Release and rollback

1. The [baseline](https://github.com/Arrow-air/project-caribou/pull/76) is merged. Verify anonymous restores and compare both sections against the reference. Run `npm run test:cad`, `npm run typecheck`, `npm run build` and `npm run test:cad:browser` from `app/` (CI runs them on every pull request: [Checks](#checks)). The last test uses local Chrome and a fresh, offline profile with mock CAD responses. Also test the real editor, desktop import/export and sign-in bridge on the target environment.
2. Deploy the production editor independently at `https://cad-editor.arrowair.com` using `scripts/cad/stage/Editor.Dockerfile`, the bridge and pinned runtime scripts. Set its `CAD_ORIGIN=https://app.arrowair.com` and `CAD_EDITOR_ORIGIN=https://cad-editor.arrowair.com`. The editor must not receive GitHub or Arrow credentials. Keep the invited preview, its build flags and its editor separate; never set `VITE_CAD_PREVIEW` or `VITE_CAD_REVIEW_SHA` in production.
3. Deploy the read service separately at `https://cad-reader.arrowair.com` using `scripts/cad/stage/Reader.Dockerfile` and only `scripts/cad/{reader,read-cache,github,lib,solidcraft}.mjs` with the pin `scripts/cad/solidcraft.json`. The reader alone receives `CAD_READ_SIGNING_KEY_B64` (base64 PEM). Grants must be read-only and scoped to the public Caribou repository. Set `CAD_FRAME_ENABLED=1` for both approved sections; unset to restrict to Mounts and guides. Share a secret 32-byte, lower-case hex `CAD_READER_TOKEN` only between the reader and the app server. Never set these as client build variables. The service groups simultaneous reads and caches a verified catalog for 90 seconds. If GitHub fails, it may return the last complete snapshot for up to 24 hours, marked stale and without PRs. Status and review data aren't reused. An unavailable reader or missing relay secret fails closed; it never falls back to unauthenticated GitHub requests.
4. Run `npm start` for the same-origin API, session bridge headers and SPA; Vite alone does not provide the API. Leave `CAD_PUBLISHING` and publisher credentials unset. Check the public route in a clean browser: both sections, preview to draft, reload, .sc exchange, and no GitHub write controls. Test recovery with a new tab. For rollback, restore the previous app deployment, retain public immutable objects and leave browser storage intact.

### Editable airframe cache

For the two public sources at project-caribou 5aae00fa, the cache is a self-contained SolidCraft 0.65.0 file with two internal imports, 83 closed bodies and no external links. The source JSONs remain canonical. When rebuilding, preserve repeated components, STEP-local indices, offsets and shared coordinates; remap document IDs and rigid group references. Check every body against both originals and rehearse an edit and reopen. Publish only the verified derivative under its SHA-256 in the same immutable store. Update the two source pins in assembly.ts, and the artifact hash, byte length, counts and timeline checks in assembly.ts, editor.mjs and bridge.html together. Deploy the matching editor before the app. A miss must use the revision-specific linked view, never a stale editable cache.

### Fast view and validation

Deploy the isolated editor with the matching `cad-editor/bridge.html` before rolling out the app. While upgrading, a bridge without the assembly operation offers the single-section fallback. The bridge only accepts the two approved imports. It generates temporary filenames itself; no caller supplies paths or arbitrary SolidCraft commands. The editing session is scoped to one document. Finishing an edit switches to the parent: export, preview capture and download must not take their data from that document. Re-entry requires the original section, import digest and matching active document ID. Rehearse cold start, native Finish Edit, return, draft recovery, and a wrong-tab save rejection in Chrome before shipping.

The inline assembly uses precomputed display data only when the SHA-256 of the complete source document matches a known revision. The browser verifies the compressed payload too. These meshes are generated from the isolated editor, not a substitute for the STEP source. Confirm every body against the CLI bounds when refreshing the pins. If a revision is not cached or the asset fails verification, choose **Build preview** in the library or open the full editor instead. Editing and measuring always require SolidCraft.

The checker and CI share [verify.py](check/verify.py). It reads the SolidCraft pin from `solidcraft.json` next to itself (deployed) or one folder up (this repository). Run `python3 scripts/cad/check/verify.py install /path/to/store` on Linux or an Apple silicon Mac, then `CAD_STORE=/path/to/store CARIBOU_ROOT=/path/to/project-caribou python3 -B scripts/cad/check/test_verify.py`. Rebuilds use the release SHA-256 for the CLI, the original objects and a fresh temporary working directory. The worker checks closed bodies, finite volume, bounds and timeline errors. Warnings are counted, not hidden. This is not a fit or engineering review.

Deploy the **check/** directory, with `scripts/cad/solidcraft.json` copied next to `verify.py` (its Dockerfile expects it there), as its own service on port 8083 at `https://cad-check.arrowair.com`. `/healthz` returns the SolidCraft version and format it runs. It takes one secret `CAD_CHECK_TOKEN` (32 bytes, lower-case hex) shared only with the app server. No GitHub credentials or storage keys. Never use an untrusted PR build for this service. A valid receipt is held in server memory only and tied to the actor, section, base and exact bytes. The server rechecks the current GitHub base before committing.

### Publishing rollout

`CAD_PUBLISHING` decides who can propose changes from the app:

- **unset** (or any other value): read-only. Viewing, local drafts and downloads only.
- **`pilot`**: only the identities in `CAD_PILOT_ACTORS`, under the same rules as `open`. This is production today.
- **`open`**: everyone the rules below allow. Decision d-86f23: only once Phase 1 of the Shared CAD plan is done. `dual`, the earlier name, means the same.

Identities (in `CAD_PILOT_ACTORS` and `CAD_BLOCKED_ACTORS`, comma-separated): `github:<numeric GitHub ID>` (`gh api users/<login> --jq .id`) or `member:<16 hex tag>`, the tag in an "Arrow member <tag>" credit. A reviewer invitation is not a publishing invitation.

The rules, in every mode:

- **Submit through Arrow** (decision d-90416): signed in to Arrow, a workspace member (`sa_members`), and an acceptance of the current CLA text on the account. The app shows the pinned text ([`src/modules/cad/cla/`](../../src/modules/cad/cla/), with its source and SHA-256 in `cla.json`) and records the acceptance with `sa_cad_accept_cla` (migration `20261217003000_sa_cad_cla.sql`). The PR credits the member's Arrow display name, or "Arrow member <tag>" if they choose to stay anonymous. A display name that is still the account's email default is never published; those members are credited by tag. A new CLA text needs a new migration as well as new `cla.json` and `cla.mjs` values (`test/cla.test.mjs` keeps them in step).
- **Use my GitHub account**: a connected GitHub account on Arrow's CLA list (`https://www.arrowair.com/api/v1/cla?checkContributor=<login>`, the list cla-bot reads), a public fork named `<login>/project-<project>`, and Arrow's GitHub App installed on that fork with contents write. The server asks the CLA list itself (5 s timeout; a signature is reused for 10 minutes, a refusal for 10 seconds). If the list doesn't answer, nothing is submitted.
- What can change: Caribou's Frame, Mounts and guides, and Landing gear once it is on project-caribou `main` (Caribou #79). Existing sections only, each after a passing geometry check.
- At most 10 geometry checks and submissions per identity an hour (in memory), and at most 3 open CAD PRs per person on the upstream repository, counted before anything is written. Through Arrow, a member's PRs are the ones from the submissions fork that carry their hidden marker: an HMAC, keyed from `CAD_APP_KEY_B64`, of their identity and the branch. Only this server can match it, so it doesn't link a member's named and anonymous PRs. With your own GitHub account, your PRs are the ones you opened from a `cad/` branch.
- Every PR says "Proposed by <credit> via Arrow Shared CAD", and so does its commit. Neither ever holds an email address. Right after GitHub numbers the PR, its description gets "Review in 3D: https://app.arrowair.com/#/<project>/overview/cad?pr=<n>", and Arrow's installation adds the `cad` label (both covered by the app's `pull_requests: write`). Neither is required: the PR stands without them. GitHub creates the label on first use if it doesn't exist; create it on the repository beforehand to choose its colour.
- `CAD_BLOCKED_ACTORS` is refused on every route: a blocked GitHub account can't connect to Shared CAD, an existing session ends on its next request, and a blocked member can't see the options, accept the CLA, check or publish.

Before the first deploy of this version:

1. Take a database backup, run `supabase/tests/sa_cad_cla_test.sql` with the migration in one rolled-back transaction (the command is at the top of the test), then apply `supabase/migrations/20261217003000_sa_cad_cla.sql`. Without the table, Submit through Arrow reports that it can't check the agreement and submits nothing.
2. Check the GitHub App callback `https://app.arrowair.com/api/cad/github/callback`. Supply runtime-only secrets to the trusted server, never client build variables: `CAD_GITHUB_CLIENT_ID`, `CAD_GITHUB_CLIENT_SECRET`, `CAD_APP_KEY_B64` (base64 PEM), `CAD_ARROW_AUTH_URL` (HTTPS origin), `CAD_ARROW_ANON_KEY` (publishable, not service role) and `CAD_CHECK_TOKEN`. The public upstream grant gets contents read and PR write; the separate submissions fork gets contents write. Sign-in sessions and the hourly limits are in memory: keep a single replica; people reconnect GitHub after a restart.
3. Recheck normal sign-in, the session bridge, project switching, draft recovery and both ways to propose.

**Pilot:** `CAD_PUBLISHING=pilot` and `CAD_PILOT_ACTORS`. The pilot supports explicit proposals, not in-app review writes.

**Opening up (after Phase 1):**

1. Set `CAD_PUBLISHING=open`. `CAD_PILOT_ACTORS` is then ignored; keep `CAD_BLOCKED_ACTORS` (empty is fine). Redeploy.
2. In a clean browser: signed out, Submit through Arrow asks you to sign in; a member who hasn't accepted the CLA sees the agreement; a GitHub account that isn't on the CLA list stops at the CLA step. Then one real proposal from an account without write access to the project, through to a merged PR.

**Rollback:** set `CAD_PUBLISHING=pilot` again (with `CAD_PILOT_ACTORS`), or unset it for read-only, and redeploy. New proposals stop at once; open PRs stay on GitHub; drafts are untouched. To undo this version entirely, revert the app release. The CLA table can stay: nothing else reads it.

#### Handling spam

1. Close the PR on GitHub with a one-line reason. Lock the conversation if it keeps going.
2. Block the account on GitHub (Arrow-air organization settings → Moderation → Blocked users), so it can't open PRs or comment anywhere in Arrow-air. For a wave, set temporary interaction limits on the repository.
3. Add its identity to `CAD_BLOCKED_ACTORS` and redeploy: `github:<id>` for a PR opened with someone's own GitHub account, `member:<tag>` for one submitted through Arrow. An anonymous credit shows the tag. For a named credit, a lead can compute it from the member's account: `select 'member:' || left(encode(sha256(convert_to('arrow-cad/member/' || user_id::text, 'UTF8')), 'hex'), 16) from sa_members where display_name = '<name>';`

### Invited team review

In staging only, a server-side secret named `CAD_CARIBOU_REVIEW` can contain an object with `ids` (numeric GitHub IDs as strings) and `until` (expiration in Unix milliseconds). This role is limited to Caribou public reads and local drafts; no publishing, comments or account grants. It is separate from the full preview users. Do not add reviewers to the publisher allowlist.
