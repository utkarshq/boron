# ADR 0006: One release key, used only by the release job

- Status: Accepted, 2026-12-27
- Decision D6 of the [foundation spec](../specs/2026-12-27-fork-foundation-design.md)

## Context

Every update must be signed with the same key, forever. Build steps run third-party code: npm packages, Gradle plugins, and native build scripts.

## Decision

One RSA-4096 key in a PKCS#12 keystore, alias `phoneagent`, valid for 10,000 days. Gradle never signs release builds. The `release` job in `fork-apk.yml` is the only job that can read the key: the `release` environment allows only `v*` tags and requires the owner's approval. The job runs no install or build step. The certificate's SHA-256 is public in `.github/README.md` and the variable `RELEASE_CERT_SHA256`. The owner keeps a backup that survives loss of the build PC and checks it with `fork/scripts/key-restore-check.ps1`.

## Consequences

- Every release waits for the owner's approval in GitHub; agents never approve.
- A tag runs the workflow file of the tagged commit, so no check inside the workflow can authorize a release. The approval is the boundary; `release-check` also requires the tagged commit on the first-parent history of `app`.
- Pull request runs never receive the key.
- Losing every copy of the key forces each user to uninstall and reinstall, which deletes their data.

## Rejected alternatives

- Gradle signing with secrets in the build environment: every build step, including third-party code, could read the key.
- Manual signing on a PC for each release: the key would live on one machine, and releases would lack CI provenance.
