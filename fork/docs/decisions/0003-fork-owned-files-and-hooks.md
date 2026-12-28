# ADR 0003: Fork-owned files and small hooks

- Status: Accepted, 2026-12-27
- Decision D3 of the [foundation spec](../specs/2026-12-27-fork-foundation-design.md)

## Context

A sync costs roughly as much as the number of upstream lines the fork changes.

## Decision

Fork code lives in fork-owned paths: `fork/**`, `.github/README.md`, and `.github/workflows/fork-*.yml`. Upstream files receive six small hooks, listed in `fork/DELTA.md`. The delta guard fails when that list and the branch disagree, and when a workflow file is neither fork-owned nor listed as a disabled upstream workflow.

## Consequences

- A sync conflicts only where upstream edits a hooked line.
- A new hook needs a reason in its pull request and a row in `fork/DELTA.md`.
- The App Check hook is the first candidate for upstream; once upstream merges it, the fork drops the hook.

## Rejected alternatives

- Editing upstream files wherever convenient: every sync would conflict wherever upstream touched the same files, and nothing would list the fork's changes.
