# ADR 0001: Public GitHub fork

- Status: Accepted, 2026-12-27
- Decision D1 of the [foundation spec](../specs/2026-12-27-fork-foundation-design.md)

## Context

The Loyal build lived in a private standalone repository, `utkarshq/pocketpal-loyal`. The owner wants public APK releases, an easy path for fixes to reach PocketPal AI, and cheap syncs with it.

## Decision

`utkarshq/phoneagent` is a public GitHub fork of `a-ghorbani/pocketpal-ai`.

## Consequences

- GitHub's Sync fork button, `gh repo sync`, and the compare API work across both repositories, and pull requests to upstream come from the fork network.
- Public repositories get free Actions minutes, which the 45–60 minute APK builds need.
- Forks start with Actions off and with upstream's workflows in the tree, so Task 1 enables Actions and disables those workflows.
- Everything in the repository is public. The signing key and its password are to live only in the owner's backup and in the `release` environment's secrets. Until the owner has proven the backup with the drill and deleted the working copy on the build PC, the working copy remains there as well.

## Rejected alternatives

- A private standalone repository: no fork link or Sync button, metered Actions minutes, and upstream pull requests would need a second fork.
