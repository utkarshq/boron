# ADR 0007: Merge commits only

- Status: Accepted, 2026-12-27
- Decision D7 of the [foundation spec](../specs/2026-12-27-fork-foundation-design.md)

## Context

The fork merges upstream again and again. Git can only skip upstream commits it has already merged if the fork's history contains them.

## Decision

Upstream changes enter `app` by merging `origin/main` into a sync branch with a merge commit, and every pull request into `app` merges with a merge commit. Nobody squashes, rebases, or force-pushes `app` or `main`.

## Consequences

- Each sync merges only new upstream commits.
- The history of `app` is not linear.
- The `app` ruleset allows only merge commits and blocks force pushes; the release guard relies on the first-parent history of `app`.

## Rejected alternatives

- Rebasing `app` onto upstream: it rewrites published history, needs force pushes, resolves the same conflicts again on every sync, and breaks the first-parent check for tags.
- Squash merges: they drop upstream's ancestry, so the next sync conflicts on every file upstream changed.
