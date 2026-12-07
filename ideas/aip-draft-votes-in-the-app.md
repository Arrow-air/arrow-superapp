---
AIP: XXX
title: Arrow's votes move to app.arrowair.com
description: Moves the DAO's binding votes from Snapshot to the Arrow app, with the same thresholds and voting power, and no account counting for more than a third of a vote.
author: Thomas Garrison (@thomasgarrison)
discussions-to:
status: Draft
type: Governance
created: 2026-12-03
---

<!-- Draft by Hex for Thomas (Dec 3 2026), from what the branch hex/arrow-dao builds. The cap (2.4) and the ratification venue were decided Dec 6 (hex/arrow-dao-cap builds the cap). The bracketed item waits on his choice. Not posted. -->

## Abstract

Snapshot no longer accepts proposals from the arrowair.eth space, so the DAO currently has no way to vote. This AIP moves Arrow's binding votes to the Arrow app (app.arrowair.com). The thresholds set by the January 2024 restructuring vote and the three voting-power strategies stay the same. One rule is new: no account counts for more than a third of the voting power counted on a proposal. Holders link wallets to their Arrow account once, with a signed message. Anyone a vote pays sits it out.

## Motivation

Snapshot's sequencer now refuses proposals from free spaces whose strategies use a network outside its premium list. It rejects them with "space is using a non-premium network". Two of the arrowair.eth space's three strategies read Optimism, where most non-treasury ARROW is held. The last proposal Snapshot accepted was on 2026-09-03. Keeping Snapshot would mean paying per proposal and per vote, or dropping Optimism holders from the vote.

The Arrow app already holds the DAO's threads, decisions and contributor registry. Voting there puts proposals next to the work they decide.

## Specification

### 1. Venue
1. Arrow's binding votes, previously held on Snapshot under the January 2024 restructuring vote, SHALL be held on app.arrowair.com.
2. Every proposal, its two snapshot blocks, every counted wallet's balance at those blocks, and every ballot SHALL be public. Each proposal's results SHALL be exportable.
3. When a vote closes, its ballots and result SHOULD be published to a public archive outside the app's database.

### 2. Voting power
1. A wallet's voting power is the sum of:
   - ARROW on Ethereum (0x736609D310B5F925531B5ad895925CB0586F6241);
   - ARROW on Optimism (0x78b3C724A2F663D11373C4a1978689271895256f);
   - vested ARROW not yet claimed from the Optimism vesting escrows of factory 0xB93427b83573C8F27a08A909045c3e809610411a, counted for escrows whose start time has passed.

   These are the arrowair.eth Snapshot space's strategies.
2. When a proposal is made, the app SHALL record the latest Ethereum block and the Optimism block at the same moment. It SHALL read every linked wallet's power at those blocks.
3. An account's vote counts the wallets linked to it when the proposal was made. A wallet counts for one account at a time.
4. No account counts for more than one third of the voting power counted on a proposal; an account with more counts as exactly one third. Precisely: leave out the accounts that sit out (section 5), and sort the accounts that voted by voting power. Take the smallest k (0, 1 or 2) such that, when each of the k largest accounts counts L = (the voting power of every other account that voted) ÷ (3 − k), no other account holds more than L. Those k accounts count L each, L rounded to 18 decimals, and every other account counts in full; with k = 0 nobody is capped. Each capped account then holds exactly one third of the total counted. With fewer than three accounts voting, every vote counts 0, so the vote can't reach quorum. Quorum and the result (section 4) use the voting power counted after this cap.
5. [OPEN: bonded ARROW counting more on build and engineering votes.]

### 3. Linking wallets
1. A holder links a wallet by signing one Sign in with Ethereum (EIP-4361) message that names their Arrow account. The holder doesn't need the wallet again to vote.
2. A wallet moves to another account only by a new signature from that wallet.
3. Links and the signed messages SHALL be public.
4. Smart-contract wallets (EIP-1271) MAY be supported later.

### 4. Proposals and votes
1. Making a proposal requires 15,000 ARROW of voting power.
2. Voting opens one day after a proposal is made and runs seven days.
3. The quorum is 2,000,000 ARROW of voting power counted after the cap (2.4), across every choice including Abstain.
4. A For/Against/Abstain proposal passes when, with quorum, For exceeds Against. With named choices, the choice with the most voting power wins, with quorum.
5. A voter MAY change their vote while voting is open.
6. A proposal's author MAY withdraw it before voting opens. A lead MAY withdraw it before voting closes, stating the reason publicly. The board's members SHALL hold the app's lead role.

### 5. Conflicts
1. Anyone a proposal pays, or whose company it pays, SHALL NOT vote on it. Their voting power SHALL NOT count on it.
2. Each proposal SHALL name whom and which companies it pays. Members SHALL list the companies they are part of.

### 6. Execution
1. The board, as the treasury Safe's signers, SHALL execute proposals that pass, as with Snapshot votes. AIP-010's per-sale votes still apply.

### 7. Fallback
1. If the app can't hold a vote for more than seven days, the board MAY run a vote on Snapshot under the same rules, paying for it as needed.

## Ratification
Voted in the app under section 4's rules.

## Security Considerations
1. **Who reads the chain.** The app's database reads the chains through public RPC nodes. A faulty node could misreport balances. Because each proposal publishes its blocks and every wallet's numbers, anyone can check them against the chain.
2. **Admin access.** The app's database administrators could alter rows. Live public data and archives published at close make any change detectable.
3. **Locked or vesting tokens.** Vesting ARROW counts only once it has vested and is claimable, as on Snapshot.

## Copyright
Copyright and related rights waived via CC0.
