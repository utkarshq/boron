# ADR 0008: App name Boron

- Status: Accepted, 2026-12-30
- Supersedes the app-name decision in [ADR 0005](0005-codename-and-package-id.md)

## Context

The former name PhoneAgent was already used by another GitHub project and an app on Google Play. The owner wanted a name in the spirit of GrapheneOS's browser Vanadium, an element used to harden steel.

## Decision

Name the app Boron. Boron control rods keep strong nuclear reactions in check and boron can stop them quickly; boron is also the p-type dopant used in silicon chips.

## Consequences

- The permanent package ID `io.github.utkarshq.phoneagent` and the signing key stay unchanged, so installed copies update in place.
- The repository is renamed to `utkarshq/boron`, with redirects from the old URL.
- Future release APKs use the `boron-` prefix; previously published release assets keep their original names.
- The brand gate remains in force, including the final icon and other checks before the first stable release.

## Rejected alternatives

- Wieldy, Askling, Handley, Europium, and Indium: considered but not selected in favor of Boron's control and silicon associations.
