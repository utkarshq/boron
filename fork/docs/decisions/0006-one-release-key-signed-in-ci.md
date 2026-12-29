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

## Amendment, 2026-12-29

The whole-branch review found that the development account could reach the key in two ways: through the working copy on the owner's PC, where every process of that Windows user can decrypt the password, and through a token that can approve deployments. The decision stays, with these changes:

- The working copy is to be retired: once the key backup drill has proven the owner's backup, the owner deletes it. Until then, and until the next point holds, no install or build runs on the development account.
- Agents are to work with a credential that can neither approve a deployment nor change the environment, its secrets, the variable, or the rulesets, and the owner's own credential is to leave the development account. Until then, agents create no tag and change none of those settings.
- The owner checks the run's commit and the certificate fingerprint before approving.
- The release guard requires one certificate across releases: the fingerprint in `.github/README.md` must equal `RELEASE_CERT_SHA256` and the fingerprint at every other published release.
- The owner's signed-in browser session on the development PC remains a risk. The owner either accepts it or moves builds and agents to a separate Windows account or VM.
