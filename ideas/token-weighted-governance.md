# Token-weighted governance in the app
Status: building (the wallet link); the votes wait on five answers from Thomas
Raised by: Thomas, Kompakt voice, 2026-12-03 07:10

## The idea
Thomas, condensed: let people link their ARROW to their account, with wallet sign-in as an option but also a one-time signed attestation, "so nobody needs a wallet at hand all the time". Use token weight to vote on engineering decisions and on what to fund. Move away from projects with set budgets (AIP-006) to something more autonomous, where token holders vote on what to build, which engineering choices to make and what work to fund. Manufacturers hold a lot of ARROW and should have a bigger say. "I want this really functional for us."

This sharpens `weighted-voting.md`. On 2026-09-18 Thomas put it as "token for funds flow, signal for engineering"; now token weight covers engineering too. The design keeps the old signal visible rather than dropping it (below).

## Facts that shape it (checked 2026-12-03)
- **What binds today.** The Jan 2024 "Restructuring of Arrow Air DAO" vote made the Wyoming UNA the legal wrapper and set the rules: 15,000 ARROW to propose, a 2,000,000 quorum, a 1-day delay and a 7-day vote, on Snapshot. Directors are the 3-of-5 treasury Safe signers. AIP-006 makes a project lead "the ultimate authority", engineering calls included, and funds projects by monthly caps.
- **How Snapshot counts.** The arrowair.eth space's strategies: `erc20-balance-of` on Ethereum (0x7366…6241), `erc20-balance-of` on Optimism (0x78b3…256f) and `arrow-vesting` (factory 0xB934…411a). No delegation.
- **Who votes.** 14 distinct addresses voted in the 20 governance-critical votes of 2024–2026. Turnout peaked around 6M. (arrow-tokenomics research, Oct 12.)
- **Who holds.** About 76M ARROW sits in the treasury Safe. Thomas held about 12M in April (10.67M on Optimism plus the 1.33M OTC purchase): roughly half of all ARROW outside the treasury.
- **The precedent.** Hex's Oct 2026 governance research found founder dominance to be the largest legitimacy risk (ENS 2026: a founder voting about half of active supply decided lawfully and set off a crisis). For small DAOs funding engineering, its evidence favors accountable leads with bounded budgets plus holder objection and veto rights, over holders actively allocating everything.

## Built: the wallet link (phase 1, on hex/two-seat)
- **One signature.** From Your Arrow, the wallet signs a Sign in with Ethereum message whose statement names the account and carries a one-time code. Supabase Auth (GoTrue) checks the signature. The wallet's identity then moves onto the account, so Sign in with Ethereum opens that account from then on. `supabase/migrations/20261203000000_sa_wallets.sql` has the flow and the reasons for each step.
- **A wallet that isn't in the browser.** A hardware wallet, a phone, or a key kept offline: the app shows the message to sign there and takes the signature back within 10 minutes.
- **Weight is read, not frozen.** A vote will read the wallet's ARROW when it opens, through Snapshot's scorer with the space's own strategies. Your Arrow shows the same number now. Moving tokens moves their vote, and nothing counts twice.
- **Public and checkable.** Links (open and closed) are public, with the signed message and signature. Anyone can check them; Your Arrow does it in the browser.
- **Not yet.** Safe smart-contract wallets (EIP-1271) can't link: GoTrue checks ordinary signatures only. Delegation isn't built.
- **Tested.**
  - `e2e/wallet.cjs` (demo).
  - `e2e/wallet-local.cjs`, the API against a local Supabase: 39 checks.
  - `e2e/wallet-local-ui.cjs`, the browser against the same local stack.

## Proposed: the votes (phase 2, after Thomas's answers)
Five choices are on Thomas's Kompakt (2026-12-03). My pick is first in each. Answered so far: 4.

1. **One account's weight.** Cap any one account at a third of the votes cast. The alternatives are just under half, or no cap (1 ARROW = 1 vote). Uncapped, Thomas decides every vote alone. A cap only binds an honest holder: a holder who wants around it can split tokens across accounts. As a public pre-commitment it still does what matters here.
2. **Engineering calls.** The token vote picks among a thread's options, and the lead may block one only for safety, in writing (the existing override flag, with its reason). The alternatives are no veto, or AIP-006 as now (the lead decides, the vote advises). On a crewed aircraft the manufacturer signs the statement of compliance (21.190(d)), so a vote shouldn't overrule an airworthiness call.
3. **Funding without set budgets.** Full 7-day votes for what to build: a project, its lead and its total budget. Inside a project, each grant or bounty passes in 3 days unless 500K ARROW (0.5% of supply, Lido's Easy Track level) objects; an objection makes it a full vote. The alternatives are a full vote on everything (it stalls at 3 to 10 voters), or keeping monthly caps.
4. **Votes that pay the voter. Decided (Thomas, Dec 3): they sit out.** Anyone a vote pays, or whose company it pays, sits out, in code, for everyone. Every funding vote names its payee, and the app keeps who is affiliated with which company (JPL, JW and so on): a member's own statement, which a lead can add to. Thomas already sat these out by habit; the 2025 OTC vote still counted the buyer's own tokens.
5. **When it binds.** Run the app's votes as advice for a month, with the signers paying what passes by convention, then write the AIP from what worked. The alternative is drafting the AIP now.

Mechanics I'd use under any answers:
- **How a vote runs.** A vote opens on a thread's top-level options. It records the Ethereum block it opened at and reads every linked wallet's ARROW at that block once, storing it so the tally can be reproduced. It counts the ARROW each account had linked at that moment, and runs 7 days with a 2M quorum, as Snapshot does.
- **Two tallies.** The weighted arrows contributors already use (role, verified expertise, intent to build) stay visible beside the ARROW tally as the contributor signal, and a split between the two is flagged. That keeps Thomas's September principle as information without diluting token weight.
- **Treasury ARROW never votes.** The treasury Safe and project Safes can't link (Safes can't sign in), and their addresses are excluded by name anyway.
- **Big money still goes to Snapshot.** Treasury moves above a threshold also get a Snapshot vote, signed by wallets, until the AIP says otherwise.

## Money and regulation: a plain view
- **Securities law isn't the main risk.** The SEC/CFTC joint interpretation of 2026-03-17 (Release 33-11412) makes the test what an issuer promises buyers about managerial efforts and profits. A token that lets members vote on what to build is not, by that alone, an investment contract. The CLARITY Act is not law: Senate cloture failed 49-50 on 2026-09-15. What would raise the risk is selling ARROW, or the votes, as a way to profit from what Arrow funds. AIP-010 already says ARROW carries no profit right, and that should stay true in how the app talks about votes.
- **Concentration is the main risk.** One holder, also a director, a Safe signer, a manufacturer (JPL) and a customer (JW), deciding where treasury money goes is self-dealing in practice. It cuts against the UNA's nonprofit posture ("non-inurement, no distributions to holders ever"), and it is the fact pattern that turned ENS's vote into a crisis. The cap and the recusal rule fix it cheaply.
- **Binding.** The app's votes move no money until an AIP adopts them. Until then they are advice, and the Safe signers decide.
- **Liability.** The UNA gives members limited liability. Without a wrapper, a 2024 ruling let a claim proceed that Lido DAO is a general partnership, its active members jointly liable. Keep the votes UNA member votes under its bylaws.
- **Safety.** On the two-seat, airworthiness calls stay with whoever signs the compliance statement. Holders choose among options that person has cleared.

## Open questions
- The five above.
- Delegation: holders lending their weight to an active contributor would help turnout. Snapshot's space has none today.
- Safe wallets: Supabase Auth checks EOA signatures only. Linking a Safe needs an EIP-1271 check of our own.
- Privacy: the account-to-wallet map is public by design. Anyone who wants their holdings private can't vote here with them.
