# Arrow Superapp

**The app:** [`app/`](app/), live at [app.arrowair.com](https://app.arrowair.com). Two workspaces: Longshot, Arrow's battery pack (BMS, charging, Quiver and Spearhead integration, a 3D model of PT1), and Quiver: working zones for attachments, software, the next Dev Kit and selling; Reddit-style threads with weighted votes; decisions into a numbered register; bounties and grants funded from decisions; a retro pool split at each version freeze. Sign in with your flights.arrowair.com account (GitHub or email). How it works, how to run it, and how the database is set up: [`app/README.md`](app/README.md).

The earlier Spearhead example workspace ([`prototypes/spec-threads`](prototypes/spec-threads/PRODUCT-WORKSPACE.md)) was retired on 2026-11-04; specs.arrowair.com and the old superapp-beta.arrowair.com and superapp.arrowair.com addresses now forward to the superapp at app.arrowair.com.

Working notes and prototypes for how Arrow could coordinate, decide, and fund work as one continuous loop.

**Thesis so far:** building is cheap once scoped. Deciding what to build, and rewarding the people who figure that out, is the bottleneck. Arrow's state lives in GitHub, Discord, calls, and people's heads. We want one place to see what's happening, decide at every layer, and route $ARROW to real signal.

Nothing here is decided. Everything is a hypothesis until it lands in `DECISIONS.md`.

## Layout

| Path | What goes there |
|---|---|
| `ideas/` | One file per idea. Same template each time (see below). This is the main body of the repo. |
| `OPEN-QUESTIONS.md` | The questions we haven't answered, numbered, with pointers to where they were discussed. |
| `DECISIONS.md` | Things we've actually agreed on, dated, with a one-line rationale. Short by design. |
| `meetings/YYYY-MM-DD/` | Notes and transcript per call. Raw material, not curated. |
| `sources/` | Original inputs: journal scans, diagrams, one-pagers. Never edited after the fact. |
| `references/` | Notes on existing tools we're borrowing from (Snapshot, Coordinape, Dework, etc.) and what each does well or badly for us. |
| `app/` | The app (Vue 3 + Vite on the shared Arrow Supabase). Deployed from `main`. |
| `prototypes/` | Throwaway builds. One folder per experiment, each with its own README saying what it tests. Branches welcome. |

## Checks

Pull requests need green CI before they merge, and `main` requires it: the **App**, **Checker** and **SolidCraft upgrade gate** jobs in [`.github/workflows/ci.yml`](.github/workflows/ci.yml). Merges to `main` deploy app.arrowair.com. To run the same checks locally, see [Checks](app/scripts/cad/README.md#checks) in the CAD README.

## Idea template

Every file in `ideas/` follows this shape so they're comparable:

```
# Title
Status: seed | exploring | prototyping | adopted | dropped
Raised by: who, where (meeting date or source)

## The idea
Two or three sentences.

## Why it matters
What problem it solves for Arrow specifically.

## How it might work
Mechanics, sketches, references to existing tools.

## Risks and tensions
What could go wrong. Which other ideas it conflicts with.

## Open questions
Link to OPEN-QUESTIONS.md numbers.
```

## Working agreements

- Add ideas freely. Editing someone else's idea file is fine; note it in the commit.
- Meeting notes get filed within a day. Recordings stay off the repo.
- A prototype is a question with code around it. Say the question in its README.
- When something is decided, move it to `DECISIONS.md` and update the idea's status. Don't leave decisions buried in meeting notes.
- Apply the test: is the new tool a demonstrable improvement over what we have, or just one more place to look?

## Next call

No date set. The superapp at [app.arrowair.com](https://app.arrowair.com) is the one place to try things now; file reactions as ideas or questions.
