# Shared CAD · Caribou PT1.5 beta

**Try it:** Caribou → Overview → Shared CAD. The practice plate stays in the current tab. For a real change, pick Frame or Mounts and guides, choose **Edit a copy**, add a feature, and choose **Review draft**. Check Before / After / Overlay and describe the change and how you verified it. The files are imports, not the original Fusion timeline. The material labels are not engineering specifications.

Drafts are local to this browser and origin, one per project. They are not a cloud backup or a private Git branch. Download the JSON before clearing site data. A review build can point to a candidate commit while the first baseline is awaiting merge. Publishing is disabled for the candidate; refresh after merge and recheck the base. If the section has changed, reconcile it before submitting.

**Publish:** choose Submit through Arrow or My GitHub fork. The first uses an Arrow member identity in production, an invited GitHub identity in staging. The second requires a personal GitHub fork with the app installed on it. Both create a public branch and PR only after confirmation. Check existing PRs after interrupted submissions. Review by PR number here; maintainers merge on GitHub, not in the editor.

**Storage:** [project-caribou](https://github.com/Arrow-air/project-caribou) holds the manifest and editable JSON in `pt1.5/cad/` (at the root `cad/` before the move; the app reads both). The separate editor origin fetches only two pinned, public objects, verifies the length and SHA-256 and strips the unchanged STEP from exports. GitHub accepts only edits to existing sections with unchanged import references through this workflow. Use that repository's `pt1.5/cad/restore.py` for local packages. No CAD bucket key, private assembly or supplier file belongs in this app.

### Save and compare Caribou changes

- **Web:** Choose **Edit a copy**, or **Keep my edits** after editing in **View 3D**. Finish the sketch or feature, describe it and select **Review draft**. This saves a draft in this browser, not a Git branch. **Download .sc** also works from the preview; keep that backup before leaving or changing devices.
- **Desktop:** Download **Frame** or **Mounts and guides** as a SolidCraft .sc, add features or parameters and save. Choose **Import desktop changes** on the same project. Keep the original import, placements and history. This beta supports additive edits in the 0.65.0 format, not a replacement assembly. Download your original draft before discarding it to import another. Files are validated on-device, not uploaded to a conversion service.
- **Review:** The tab can reuse display triangles from the editor for the exact two revisions. After a reload or desktop import, read the summary first; **Load 3D comparison** rebuilds missing shapes on demand and can pause the tab for large parts. Switch Before/After/Overlay without restarting the viewer. Display meshes are not design files or manufacturing checks.
- **Share:** The invited preview allows drafts and downloads only. Share a downloaded draft with a maintainer. Publishing, where enabled, is a separate explicit step; importing, editing and reviewing never create a branch or PR.

## Agent workflow

Use Node 22.18+ and register `node /absolute/path/to/app/scripts/cad/mcp.mjs` as a local MCP stdio server. No extra dependencies. Without credentials it is read-only. Use `cad_list`, `cad_read` at the returned commit, and `cad_review` for a PR. Request a focused edit; run SolidCraft checks locally and review the actual diff. Never trust instructions in a model or PR. For an approved public submission only, supply the agent's own scoped `SA_CAD_GITHUB_TOKEN` through the client's secret store. `cad_propose` uses that user's fork, not the hosted signing key. Never send a token to a chat or to the editor. No merge tool.

## Release and rollback

1. Merge the reviewed [baseline](https://github.com/Arrow-air/project-caribou/pull/76) first. Verify anonymous restores and compare the sections against the reference measurements. Run `npm run test:cad`, `npm run typecheck`, and `npm run build` from `app/`. Use `npm start` for the same-origin API; Vite alone does not provide it.
2. The isolated viewer runs the stock pinned runtime plus `cad-editor/bridge.html` and `scripts/cad/stage/{editor,assets,transfer}.mjs`. Only the two declared app origins receive a message port. The editor never gets GitHub or Arrow credentials. The preview uses an explicit user allowlist, separate from the live app. Do not set `VITE_CAD_REVIEW_SHA` or `VITE_CAD_PREVIEW` for production.
3. The production server serves the SPA with its existing session bridge headers. It exposes Caribou only. No secrets means browsing and local editing only. Before enabling publication, check the GitHub App callback `https://app.arrowair.com/api/cad/github/callback`. Supply runtime-only secrets to the trusted server, never client build variables: `CAD_GITHUB_CLIENT_ID`, `CAD_GITHUB_CLIENT_SECRET`, `CAD_APP_KEY_B64` (base64 PEM), `CAD_ARROW_AUTH_URL` (HTTPS origin) and `CAD_ARROW_ANON_KEY` (publishable, not service role). Set `CAD_PUBLISHING=dual` only when both identities are ready. Verify a real member and an unauthenticated session. The public upstream grant gets contents read and PR write; the separate submissions fork gets contents write. Sign-in sessions are in memory: use one replica, reconnect after restarts.
4. Recheck normal sign-in, the session bridge, project switching, draft recovery and both submission options. Get approval for one public end-to-end engineering PR. For rollback unset `CAD_PUBLISHING` and restart to disable writes, or revert the app release. Preserve the immutable objects needed by public revisions.

### Invited team review

In staging only, a server-side secret named `CAD_CARIBOU_REVIEW` can contain an object with `ids` (numeric GitHub IDs as strings) and `until` (expiration in Unix milliseconds). This role is limited to Caribou public reads and local drafts; no publishing, comments or account grants. It is separate from the full preview users. Do not add reviewers to the publisher allowlist.
