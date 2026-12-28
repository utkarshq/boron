# ADR 0004: Rebrand at bundle time

- Status: Accepted, 2026-12-27
- Decision D4 of the [foundation spec](../specs/2026-12-27-fork-foundation-design.md)

## Context

"PocketPal" appears in locale strings across many languages, in a few source literals, and in the open-source notices. Users should see PhoneAgent everywhere the app names itself.

## Decision

Metro applies three overlays when it bundles the app: locale entries (`rename`, `rewrite`, or `keep`, each recorded against upstream's English), exact source-literal replacements with expected counts, and notice sections prepended to the open-source notices. Source files, Jest tests, and internal identifiers stay upstream's. The brand guard and the bundle guard catch drift.

## Consequences

- Syncs rarely conflict on branding. When upstream changes an overlaid string, the brand guard names it.
- Jest keeps testing upstream's text.
- Internal identifiers that users never see, such as the Kotlin namespace `com.pocketpal` and storage keys, keep upstream's names.
- The overlay depends on Metro and on upstream's Babel transformer; the transformer wrapper refuses to start when upstream changes that transformer.

## Rejected alternatives

- Find-and-replace in source: conflicts on every sync that touches those lines, and breaks upstream's tests.
- Renaming internal identifiers: a large diff that breaks data compatibility and gives users nothing.
