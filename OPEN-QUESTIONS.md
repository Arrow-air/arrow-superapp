# Open questions

Numbered so ideas and notes can point at them. Add, don't renumber. Mark answered ones with the decision date.

| # | Question | Raised | Discussed in |
|---|---|---|---|
| Q1 | Should token votes decide a spec itself, or decide who owns the spec? | Thomas journal 9/10 | 2026-09-17 call (~44:00) |
| Q2 | How does a project lead's final say coexist with distributed expertise and weighted votes? Does a lead have to be a compromiser, and is that good? | Gavin, 2026-09-17 | ~45:30 |
| Q3 | Can AI agents vote as delegates, or only brief, draft, and match? | Thomas journal 9/12 | ~40:30, ~41:30 |
| Q4 | If everyone's agent is the same base model with a different memory file, are they distinct enough to represent us? | Thomas, 2026-09-17 | ~33:30 |
| Q5 | How do we retroactively score a long careful contribution vs. a short decisive edit to it? Who gets paid? | Gavin, 2026-09-17 | ~48:40 |
| Q6 | How do we weight a thoughtful contribution over a quick one without a popularity contest? | Thomas journal 9/10 | ~47:40 |
| Q7 | What does "diligent about not funding slop" look like in practice for retro grants? | Thomas journal 9/12 | |
| Q8 | How autonomous should a streaming $ARROW budget be on day one? Per project? | Thomas journal 9/12 | ~48:10 |
| Q9 | How do we verify someone is who they say they are without an AI interview as the front door? | Thomas, 2026-09-17 | ~21:30, ~27:00 |
| Q10 | Is a ranking or level system (e.g. "level one researcher") the right trust ladder? What feeds it? | Gavin, 2026-09-17 | ~20:15 |
| Q11 | Blacklist or strike mechanism for repeated low-value contributions? | Rusk Fanatic (chat), 2026-09-17 | ~59:15 |
| Q12 | Which pieces do we build and which do we wire together from existing tools? | Thomas journal 9/12 | |
| Q13 | What is the minimum version to build first? | Thomas, 2026-09-17 | ~54:00 |
| Q14 | Should we replace Snapshot with our own governance system, or layer on top of it? | Gavin, 2026-09-17 | ~04:35 |
| Q15 | Should decision threads live in a separate app, or attach to the work itself (CAD part, PCB region, code line) and render wherever that work is shown? What is a stable anchor for each kind of artifact? | Thomas, 2026-09-18 (reviewing prototype 1) | `ideas/discussion-at-the-work.md` |
| Q16 | Is the primary output of a thread a codified decision in a project register, with bounties as one downstream use? What are the first ten decisions worth registering for Quiver or Spearhead? | Thomas, 2026-09-18 (discussions #7, #11) | `ideas/decision-register.md` |
| Q17 | Two rounds: a direction round, then a funded proposal round only when needed. Does every thread need the lead at both steps? | Thomas, 2026-09-18 (discussion #11) | `ideas/spec-thread-to-bounty.md` |
| Q18 | How do we keep $ARROW worth buying for say in decisions without letting it dominate? Log with cap, square root, or staking on positions? | Thomas, 2026-09-18 (discussion #3) | `ideas/weighted-voting.md` |
| Q19 | How is builder intent verified: build or flight history, a token bond, or reputation strikes? | Thomas, 2026-09-18 (discussion #5) | `ideas/weighted-voting.md` |
| Q20 | Should the system be headless first, with the app, Discord, the CAD viewer, and agent-made views as renderers? Where do people actually want decisions to reach them? | Thomas, 2026-09-18 (discussion #10) | `ideas/discussion-at-the-work.md` |
| Q21 | Which moments matter most to get right first: a decision reaching you in Discord, commenting from inside the CAD or a board, co-writing a bounty spec, the lead's decision screen, the register for newcomers, the funds view, or catch-up? | Thomas, 2026-09-18 | `ideas/ux-moments.md` |
| Q22 | How are spec authors rewarded? A spec pool on each bounty, split by attributed contribution and corrected by peer allocation and lead sign-off? | Thomas, 2026-09-18 | `ideas/retro-rewards-reddit-coordinape.md` |
| Q23 | What is the token's full role: funding rounds, staking, streaming budgets, rewards? (With Erick.) | Thomas, 2026-09-18 | `ideas/weighted-voting.md` |
| Q24 | For a single-aircraft app (Quiver): which sections earn their place, and what would Quiver's leads and reviewers actually open every week? | Thomas, 2026-09-18 | `ideas/quiver-app.md` |
| Q25 | Would you let your personal agent vote on your behalf? Call answers: probably no (Thomas), only with a well-tended soul file (Gavin), never (Alperen). Agreed as the test for how far agents go. | 2026-09-22 call | `ideas/agent-delegates.md` |
| Q26 | One discussions database with an API, embedded everywhere: build it, or keep GitHub Discussions underneath with weighting on our side? | Thomas, Gavin, 2026-09-22 | `ideas/discussions-store.md` |
| Q27 | How do competing design candidates (forks of a part or an attachment interface) sit side by side and get compared, now that forking is replacing commenting? Proposed 2026-09-28: each candidate is a Git ref, the app compares and decides, GitHub merges. | Thomas, 2026-09-22 | `ideas/cad-anchored-discussion.md` |
| Q28 | Onboarding quests with token rewards: which steps deserve pay, and does paying attract farmers? | Gavin, 2026-09-22 | `ideas/sleety-app-shell.md`; answered for now 2026-11-11: no ARROW for onboarding steps (DECISIONS) |
| Q29 | Slop defence in practice: weighted votes, team-only upvotes, a slop button with negative reputation, agent judges? | Alperen, 2026-09-22 | `ideas/weighted-voting.md` |
| Q30 | Loose discussion → fundable grant: who writes the final text? The lead's agent from the thread, the idea's author for a small fee, or the thread by construction? | Thomas, Alperen, 2026-09-23 | `ideas/spec-thread-to-bounty.md` |
| Q31 | Retro tiers: how are ideas that shaped a decision but were not adopted rewarded, and is a per-system split of the bucket the right frame? | Gavin, Thomas, 2026-09-23 | `ideas/retro-rewards-reddit-coordinape.md` |
| Q32 | Dogfooding the tools on Spearhead mid-build: how much distraction is acceptable, and who calls it? | Gavin, 2026-09-23 | `meetings/2026-09-23/notes.md` |
| Q33 | If everyone works through their own agent and custom UI, what is the shared layer (schema, store, write rules), and which moments must stay shared and identical for everyone? | Thomas, 2026-09-26 | `ideas/agent-per-person.md` |
| Q34 | Which PRs need a discussion in the app? Proposed 2026-09-28: only those that decide or change the spec. PRs that implement a settled decision get a quality review and merge in GitHub. Who flags a PR as touching the spec, and does the lead's call settle it? | Thomas, 2026-09-28 | `ideas/github-and-the-spec.md` |
| Q41 | In Gavin's frame, are the top tabs (Design, Building, Manufacturing, Testing) filters over one set of records or separate sections, and is Discussion a place or a layer that renders at the work? Where do decisions, money, and people live in a lifecycle frame? | Gavin, Thomas, Hex, 2026-09-28 | `ideas/shell-contract.md` |
| Q42 | Do Store and Manufacturing belong in the contributor workspace, or on a separate surface that reads the same API? Which parts of manufacturing are contributor work (candidate reviews, DFM, qualified manufacturers) and which are production (orders, lots, serials, QA)? | Thomas, 2026-09-29 | `ideas/shell-contract.md` |
| Q43 | Is a PDM (solidcraft-pdm) where CAD work in progress lives, with the superapp for coordination and GitHub for history? Is the CAD section the lock unit? | KBM, 2026-12-21 | `ideas/cad-pdm.md` |
| Q44 | Should wallet login (Sign-In-With-Ethereum) be enabled on Arrow's Supabase, for the PDM and the superapp alike, and should the wallet be the credit identity for CAD work? | KBM, 2026-12-21 | `ideas/cad-pdm.md` |
| Q45 | Who owns testing the PDM's Windows and macOS desktop clients, and is a macOS package worth contributing upstream? | KBM, 2026-12-21 | `ideas/cad-pdm.md` |
| Q46 | The SolidCraft plugin is the first-priority desktop client, but plugins have no network access. Do we bridge through a local companion (PDM desktop/CLI) or push upstream for a scoped network permission (tangency-labs/solidcraft#22311)? | KBM, 2026-12-21 | `ideas/cad-pdm.md` |
