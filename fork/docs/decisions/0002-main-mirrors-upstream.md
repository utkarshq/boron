# ADR 0002: `main` mirrors upstream; `app` carries the product

- Status: Accepted, 2026-12-27
- Decision D2 of the [foundation spec](../specs/2026-12-27-fork-foundation-design.md)

## Context

The fork needs a branch that equals upstream, for syncs and upstream contributions, and a branch for the product.

## Decision

`main` mirrors `a-ghorbani/pocketpal-ai@main` and changes only through `gh repo sync` without `--force`. `app` is the default branch, changes only through pull requests, and holds the release tags. Each sync goes through a `sync/<upstream-version>` branch.

## Consequences

- Upstream contributions branch from `main` and carry no fork code.
- The delta guard compares `app` with `merge-base(origin/main, HEAD)`.
- Rulesets block force pushes to both branches, so a mistaken `gh repo sync --force` cannot reset `app`.
- Version, patch, and brand updates happen on the sync branch, never on `main`.

## Rejected alternatives

- The product on `main`: syncs would merge into the branch that GitHub's Sync button resets, and upstream pull requests would carry fork commits.
- A patch series applied to a pinned upstream checkout: it rebuilds merge machinery that Git already has, and conflicts surface as failed patch applications without history.
