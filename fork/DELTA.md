# Upstream delta

Every upstream file the fork changes, and every upstream workflow it disables. `node fork/scripts/check-delta.mjs` compares this file with the branch and fails when they disagree. Fork-owned paths (`fork/**`, `.github/README.md`, `.github/workflows/fork-*.yml`) are not listed.

## Hooks in upstream files

| File | Hook | Upstream PR |
|---|---|---|
| `AGENTS.md` | Prepends one line that points agents to `fork/AGENTS.md` | No |
| `metro.config.js` | Appends `module.exports = require('./fork/metro')(module.exports);` | No |
| `scripts/postinstall.sh` | Appends `node fork/scripts/postinstall.mjs \|\| exit 1` | No |
| `android/app/build.gradle` | Appends `apply from: file("../../fork/android/app.gradle")` | No |
| `android/build.gradle` | Appends `apply from: file("../fork/android/root.gradle")` | No |
| `android/app/src/main/java/com/pocketpalai/MainApplication.kt` | Leaves out the App Check package when there is no default Firebase app | Yes, first candidate |

## Disabled upstream workflows

Disabled with `gh workflow disable`. The files stay in the tree, so syncs never conflict on them.

| Workflow file | Name | Why it is disabled |
|---|---|---|
| `.github/workflows/ci.yml` | CI Pipeline | Targets upstream's `main`; fork CI is `fork-checks.yml` and `fork-apk.yml` |
| `.github/workflows/e2e-tests.yml` | E2E Android Build (manual) | Needs upstream's device farm and secrets; the fork does not run E2E |
| `.github/workflows/l10n-upload.yml` | Upload translations to Weblate | Would upload strings to upstream's Weblate project |
| `.github/workflows/release.yml` | Release Workflow | Upstream's store release; the fork releases through `fork-apk.yml` |
