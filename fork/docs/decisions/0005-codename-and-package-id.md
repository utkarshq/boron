# ADR 0005: Codename and permanent package ID

- Status: Accepted, 2026-12-27
- App-name decision superseded by [ADR 0008](0008-app-name-boron.md); the package ID decision remains in force.
- Decision D5 of the [foundation spec](../specs/2026-12-27-fork-foundation-design.md)

## Context

Android ties updates to the package ID and the signing key. The old build used `com.pocketpalai.loyal`, which sits in upstream's namespace, and the final brand is not chosen yet.

## Decision

The codename is `phoneagent` and the display name is PhoneAgent until the brand gate. The `prod` flavor's package ID is `io.github.utkarshq.phoneagent`, permanently. The `e2e` flavor keeps `com.pocketpalai.e2e`.

## Consequences

- PhoneAgent installs beside PocketPal AI and the old Loyal build, so users import their models again.
- A later rename changes the display name, icon, and repository URL, never the package ID.
- Upstream's E2E helpers keep their package ID. Fork debug runs pass `--appId io.github.utkarshq.phoneagent` to `yarn android`.

## Rejected alternatives

- Keeping `com.pocketpalai.loyal`: it claims upstream's namespace for an app upstream does not publish.
