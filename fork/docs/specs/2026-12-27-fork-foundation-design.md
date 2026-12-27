# PhoneAgent fork foundation and identity: design

- **Sub-project:** A (fork foundation and identity)
- **Status:** Approved 2026-12-27. The owner approved §1 and §2 and delegated the remaining decisions.
- **Work ID prefix:** `PA-FND`
- **Repository:** https://github.com/utkarshq/phoneagent, a GitHub fork of `a-ghorbani/pocketpal-ai`
- **Upstream base:** `ae0e9438` (v1.25.1, versionCode 163)
- **Replaces:** the private derivative `utkarshq/pocketpal-loyal` (branch `loyal-android`, release `v1.25.1-loyal.2`)

## Goal

Turn the private PocketPal derivative into a public fork that stays cheap to sync with upstream, carries its own identity, and publishes signed APKs. The fork keeps upstream's app intact and adds the Loyal runtime patch, a rebrand, and its own build and release pipeline.

Later sub-projects build on this one, each with its own spec:

| ID | Sub-project | Depends on |
|---|---|---|
| A | Fork foundation and identity (this spec) | none |
| B | Phone agent: calendar, contacts, files, notifications, email, Termux bridge, with a permission and confirmation model | A |
| C | Runtime profiles, benchmarks, alternate engines | A |
| D | Device verification: Loyal on the Galaxy Tab S9+, a small-model baseline on the Pixel 10a | the owner's devices |

## Non-goals

- Phone-agent tools (B), runtime benchmarks (C), and on-device Loyal inference (D).
- iOS builds.
- The final brand name and icon. See [Brand gate](#brand-gate).
- Renaming internal identifiers: JS modules, the Kotlin namespace `com.pocketpalai`, storage keys, and database names.
- Automated pushes to the fork's `main` branch.

## Decisions

Each decision gets an ADR in `fork/docs/decisions/` during implementation.

| # | Decision | Rejected alternatives |
|---|---|---|
| D1 | Public GitHub fork | Private standalone repo: no fork link, no Sync button, metered Actions minutes |
| D2 | `main` mirrors upstream; `app` carries the product | Product on `main`; a patch series applied to a pinned upstream checkout |
| D3 | Fork code lives in fork-owned files; upstream files receive small hooks, listed in an inventory that CI enforces | Editing upstream files wherever convenient |
| D4 | Full visible rebrand, applied at bundle time through curated string keys; internal names stay | Find-and-replace in source; renaming internals |
| D5 | Codename `phoneagent`; permanent package ID `io.github.utkarshq.phoneagent` | Keeping `com.pocketpalai.loyal`, which sits in upstream's namespace |
| D6 | One permanent release key; CI signs release tags from a protected environment; the owner keeps an encrypted local backup | Manual local signing for every release |
| D7 | Merge upstream into `app` with merge commits; never squash, rebase, or force-push | Rebasing `app` onto upstream |

## 1. Repository, branches, and sync

### Branches

| Branch | Purpose | Who updates it |
|---|---|---|
| `main` | Exact mirror of `a-ghorbani/pocketpal-ai@main` | Only Sync fork, or `gh repo sync utkarshq/phoneagent --branch main` |
| `app` | Default branch and the product; release tags live here | Pull requests only |
| `feature/PA-<TRACK>-<NNN>-<slug>` | Fork work | Branch from `app` |
| `sync/<upstream-version>` | Conflict resolution for a sync | Branch from `app`, merge `main` into it |
| `upstream/<slug>` | Contributions to upstream | Branch from `main` |

### GitHub settings

- Default branch `app`. Issues on, so fork users report bugs here rather than upstream. Wiki and Projects off.
- Description: "Unofficial fork of PocketPal AI: private on-device AI for Android. Not affiliated with PocketPal AI."
- Actions on. Disable upstream's workflows with `gh workflow disable`: `CI Pipeline` (`ci.yml`), `E2E Android Build (manual)` (`e2e-tests.yml`), `Upload translations to Weblate` (`l10n-upload.yml`), and `Release Workflow` (`release.yml`). Their files stay in the tree, so syncs never conflict on them.
- Ruleset for `app`: require a pull request (zero approvals, since one person owns the repo); require the status checks `checks` and `apk`; allow only merge commits; block force pushes and deletion.
- Ruleset for `main`: block force pushes and deletion.

Merge commits matter: a squash-merged sync drops upstream's ancestry, so the next sync conflicts on every file. Blocking force pushes matters too: `gh repo sync --force` against the default branch would reset `app` to upstream.

### Sync procedure

A weekly workflow (§4) opens or updates one issue labeled `upstream-sync` when upstream `main` moves ahead of the fork's `main`. Then:

1. Run `gh repo sync utkarshq/phoneagent --branch main`. Never pass `--force`.
2. Run `gh pr create --repo utkarshq/phoneagent --base app --head main --title "Sync upstream <version>"`.
3. CI runs `checks` and always runs the full `apk` build for sync pull requests.
4. On conflicts, create `sync/<version>` from `app`, merge `main` into it, resolve, and open that branch's pull request instead.
5. If upstream changed `llama.rn`, refresh the fork patch (procedure in `fork/docs/maintaining.md`).
6. If upstream changed its versionName, reset `forkRevision` to 1 and update `upstreamVersionName` in `fork/version.properties`. The build fails until both values match.
7. Merge with a merge commit. Tag a release if wanted.

The sync stays manual on purpose: the token GitHub gives workflows cannot push commits that modify `.github/workflows/`, so an automated sync would fail whenever upstream changes its CI.

### Upstream contributions

Branch `upstream/<slug>` from `main` and follow upstream's `AGENTS.md`. The owner approves each pull request before anyone opens it against `a-ghorbani/pocketpal-ai`. After upstream merges a contribution and the fork syncs, delete the fork's equivalent hook and its row in `fork/DELTA.md`. The first candidate is the App Check hook in §2.

## 2. Where the changes live

### Fork-owned paths

The delta guard exempts these paths; everything else counts as upstream.

- `fork/**`
- `.github/README.md`, which GitHub shows instead of the root README
- `.github/workflows/fork-*.yml`

```
fork/
  AGENTS.md                 agent rules for fork work, at most 120 lines
  STATUS.md                 work board: IDs, owner, branch, state, blockers
  CHANGELOG.md              fork-only changes per release; the source of release notes
  DELTA.md                  every upstream file the fork touches, and why
  NOTICE.md                 attributions
  version.properties        upstreamVersionName and forkRevision
  metro.js                  bundle-time string overlay
  android/app.gradle        app-module overrides
  android/root.gradle       root-project overrides
  android/res/              launcher name and icon overlay
  brand/brand.json          display name and links
  brand/strings.json        curated string overrides
  patches/.gitattributes    keeps patches byte-exact (no CRLF conversion)
  patches/llama.rn-explicit-post.patch
  scripts/postinstall.sh    applies and verifies fork patches
  scripts/check-delta.mjs   delta guard
  scripts/check-strings.mjs string drift check
  scripts/verify-apk.sh     APK assertions
  docs/specs/  docs/plans/  docs/decisions/
  docs/maintaining.md  docs/building.md  docs/device-testing.md
  handoffs/active/
```

Fork scripts and their tests use plain Node ESM (`*.mjs`) and run with `node --test fork/`. Upstream's Jest ignores `.mjs` files, so its configuration stays untouched. Fork JavaScript must still pass upstream's `yarn lint`.

### Hooks in upstream files

This table is the complete list, and `fork/DELTA.md` mirrors it.

| Upstream file | Hook | Upstream PR? |
|---|---|---|
| `android/app/build.gradle` | Append `apply from: file("../../fork/android/app.gradle")` | No |
| `android/build.gradle` | Append `apply from: file("../fork/android/root.gradle")` | No |
| `scripts/postinstall.sh` | Append a line that runs `fork/scripts/postinstall.sh` and exits on failure | No |
| `metro.config.js` | Append a line that wraps `module.exports` with `fork/metro.js` | No |
| `android/app/src/main/java/com/pocketpalai/MainApplication.kt` | About 5 lines: skip the App Check package when `FirebaseApp.getApps(this)` is empty | Yes, first candidate |
| `AGENTS.md` | Prepend one line: agents working on the fork read `fork/AGENTS.md` first | No |

The App Check hook checks at runtime instead of reading a fork flag, so it helps any build without `google-services.json` and can go upstream unchanged.

### Fallbacks

Each fallback adds a row to `fork/DELTA.md` if used.

- If disabling the Google Services processing tasks from `fork/android/app.gradle` does not let the build pass without `google-services.json`, guard upstream's `apply plugin: "com.google.gms.google-services"` line with a check for that file.
- If Metro cannot redirect the locale JSON imports, add a one-line hook in `src/locales/index.ts`.

### What `fork/android/app.gradle` does

- Sets `applicationId` to `io.github.utkarshq.phoneagent`.
- Raises `minSdkVersion` to 26, so adaptive vector icons cover every supported device. Android 7 devices cannot run the models this fork targets.
- Sets versionCode and versionName from `fork/version.properties` (§4).
- Restricts the ABI to `arm64-v8a` and enables legacy JNI packaging, so the same APK also runs under emulator ARM translation.
- Signs release builds when the release-key environment variables exist; otherwise leaves them unsigned.
- Disables the Google Services processing tasks when `google-services.json` is absent.
- Adds `fork/android/res` to the `prod` source set, which upstream leaves empty.
- Fails release builds unless `-PrnllamaBuildFromSource=true` and `-PreactNativeArchitectures=arm64-v8a` come from the command line. Prebuilt `llama.rn` libraries lack the Loyal patch. Debug builds stay unrestricted for JS development.

`fork/android/root.gradle` pins every Android library subproject to `rootProject.ext.ndkVersion`, so CI builds with the preinstalled NDK.

### Guards

| Guard | Where | Fails when |
|---|---|---|
| Delta | `checks` job | The set of upstream paths changed between `merge-base(main, HEAD)` and `HEAD` differs from the paths in `fork/DELTA.md`, in either direction |
| Patch | `yarn install` (postinstall) | A fork patch neither applies nor is already applied; the message names the patch, the installed `llama.rn` version, and the refresh procedure |
| Source | Gradle configuration | A release build would use prebuilt `llama.rn` libraries |
| Version | Gradle configuration | Upstream's versionName differs from `upstreamVersionName`, or `forkRevision` is outside 1–99 |
| Strings | `checks` job | Upstream changed the English text a curated override was written against, or a curated key disappeared |
| APK | `apk` job | Wrong package ID, any ABI besides `arm64-v8a`, no embedded JS bundle, a core library in `$VARIANTS` (`rnllama`, `rnllama_v8_2_dotprod`) or its JNI library missing, no `explicit-post` marker in a core library, any `.gguf` or `assets/ggml-hexagon/` entry, a version mismatch, or a signed APK whose certificate differs from `RELEASE_CERT_SHA256` |

## 3. Identity

### Codename phase

- Display name: **PhoneAgent**, everywhere users see the app's name.
- Package ID: `io.github.utkarshq.phoneagent`. It never changes, whatever the final brand.
- Icon: an original placeholder adaptive icon with a vector foreground, a solid background, and a monochrome layer for themed icons. It overrides every launcher resource upstream defines, plus any notification icon that carries the PocketPal mark.

### String overlay

`fork/brand/strings.json` lists curated keys in two groups:

- **`rename`:** keys where "PocketPal" names the app. In every locale, the overlay replaces "PocketPal AI" and "PocketPal" in these values with the display name.
- **`rewrite`:** keys whose meaning changes in the fork, such as support or attribution text. The fork supplies English text. The overlay deletes these keys from the other locales, so the existing English merge in `src/locales/index.ts` shows the fork's English instead of an upstream translation that is now wrong.

Every entry records the upstream English text it was written against; the strings guard fails when that text changes. Keys that only store builds show, such as PocketPal Plus and purchases, stay untouched because fork builds never set `PLUS_STORE_GATE`.

`fork/metro.js` writes the merged locale files to `fork/.generated/locales/` (gitignored) and points Metro's resolution of `src/locales/<lang>.json` at them. Source files stay identical to upstream; Jest keeps testing upstream's text.

Implementation audits all 21 "PocketPal" mentions in `src/locales/en.json` and any user-visible hard-coded strings, then records a decision for each: `rename`, `rewrite`, untouched (store-only), or a known gap.

### Attribution

- A rewritten Settings string credits PocketPal AI (MIT, by a-ghorbani) and names the fork as unofficial.
- `.github/README.md` states that the fork is unofficial and unaffiliated, explains installation and certificate verification, and credits upstream.
- `fork/NOTICE.md` credits PocketPal AI (MIT) and the Loyal runtime patch (Apache-2.0, LoyalAI, Hugging Face commit `5a1e0aadca6e25468146e0ef18e1f191102de693`).
- Upstream's `LICENSE` stays untouched.

### Upstream services in fork builds

| Service | Behavior | Requirement |
|---|---|---|
| Firebase App Check, benchmark upload, feedback and error reports | Unavailable: Firebase is not configured | Each entry point fails gracefully; otherwise hide it with a hook listed in `fork/DELTA.md` |
| PocketPal Plus features | Included, as in upstream source builds | Fork CI never sets `PLUS_STORE_GATE` |
| Store purchases | Unavailable: not a store build | None |
| PalsHub | Runs without backend keys | Audit and record the behavior |
| Hugging Face User-Agent | Still says PocketPal | Accepted for A; revisit at the brand gate |

### Brand gate

Before the first stable (non-prerelease) release: choose a final name and icon and check them for collisions with existing AI apps, update `fork/brand/brand.json` and the icon, and rename the repository (GitHub redirects the old URL). The package ID stays.

## 4. Build, CI, signing, versioning, and releases

### Workflows

| Workflow | Job (required check) | Triggers | Does |
|---|---|---|---|
| `fork-checks.yml` | `checks` | Pull requests to `app`; pushes to `app` | Install with `--frozen-lockfile` (which also runs the patch guard), `yarn lint`, `yarn typecheck`, `yarn test`, `node --test fork/`, delta guard, strings guard |
| `fork-apk.yml` | `apk` | Pull requests to `app`; manual dispatch; tags `v*` | Builds the arm64 release APK from source, runs the APK guard, uploads the artifact; on tags, signs and publishes |
| `fork-upstream-watch.yml` | none | Weekly; manual dispatch | Opens or updates the `upstream-sync` issue when upstream `main` is ahead; never pushes |

On pull requests, `apk` runs for sync pull requests (head `main` or `sync/*`) and when a pull request touches `android/`, `patches/`, `package.json`, `yarn.lock`, `metro.config.js`, `scripts/postinstall.sh`, `fork/android/`, `fork/patches/`, `fork/metro.js`, `fork/brand/`, `fork/version.properties`, `fork/scripts/verify-apk.sh`, or `.github/workflows/fork-apk.yml`. Otherwise the job skips, and GitHub counts a skipped required job as passing.

The APK build ports the steps of the old `loyal-apk.yml`: free runner disk space, check the hosted toolchain, install CMake 3.22.1 with a checksum check, bundle the JS first to fail fast, then assemble `prodRelease` with `-PrnllamaBuildFromSource=true -PreactNativeArchitectures=arm64-v8a -PrnllamaVariants=rnllama,rnllama_v8_2_dotprod -Pandroid.builder.sdkDownload=false -x :app:syncRNLlamaHtpAssets`.

### Signing (D6)

- One RSA-4096 key in a PKCS#12 keystore, alias `phoneagent`, valid for 10,000 days, subject `CN=utkarshq`.
- Generated once on the owner's PC with a random 32-character password.
- Local copy in `%LOCALAPPDATA%\phoneagent\release\`: the keystore and its password, encrypted with Windows DPAPI for the current user. Never inside the repository. The owner copies both to offline storage, because losing the key blocks every future update.
- CI copy in the GitHub environment `release`, which only tags matching `v*` can use: secrets `RELEASE_KEYSTORE_B64` and `RELEASE_KEYSTORE_PASSWORD`. The certificate's SHA-256 fingerprint goes in the repository variable `RELEASE_CERT_SHA256`, which is public by design.
- Pull request and branch runs never receive the secrets.

### Versioning

- `fork/version.properties` holds `upstreamVersionName=1.25.1` and `forkRevision=1`.
- versionCode = upstream versionCode × 100 + forkRevision. For example: 163 × 100 + 1 = 16301.
- versionName = `<upstreamVersionName>-fork.<forkRevision>`. For example: `1.25.1-fork.1`.
- Tag = `v<versionName>`. A tag run fails if the tag differs from the versionName Gradle computes.

### Releases

Tag runs zipalign and sign the APK, verify the certificate against `RELEASE_CERT_SHA256`, and create a GitHub prerelease with these assets:

- `phoneagent-<versionName>-arm64-v8a.apk`
- `SHA256SUMS.txt`

The release body combines that version's section of `fork/CHANGELOG.md` with a standard footer: unofficial build, upstream base version, and the certificate fingerprint. Releases stay prereleases until the brand gate passes.

## 5. Migration from pocketpal-loyal

Port each change by intent, as clean commits instead of cherry-picks.

| Old change on `loyal-android` | New home |
|---|---|
| `.github/workflows/loyal-apk.yml` | `fork-apk.yml`, with the repository check set to `utkarshq/phoneagent` and the private-repository guard removed |
| README "Local Android APK with Loyal support" | `fork/docs/building.md` and `.github/README.md` |
| `android/app/build.gradle` edits | `fork/android/app.gradle`, plus the one-line hook |
| `android/build.gradle` NDK pin | `fork/android/root.gradle`, plus the one-line hook |
| App Check removal in `MainApplication.kt` | The runtime-checked hook in §2 |
| Loyal hunks appended to `patches/llama.rn+0.13.0-rc.11.patch` | `fork/patches/llama.rn-explicit-post.patch` |
| Package `com.pocketpalai.loyal` | `io.github.utkarshq.phoneagent` |

**Parity with `v1.25.1-loyal.2`:** the same variants (`rnllama`, `rnllama_v8_2_dotprod`) carry `explicit-post`; the APK targets only `arm64-v8a` and embeds the JS bundle; Firebase stays off; the app cold-starts offline.

After the first fork prerelease passes the emulator smoke test, archive `utkarshq/pocketpal-loyal`; its releases stay downloadable. Leave the Copilot worktree untouched.

On devices, the new package installs beside the old app. The owner re-imports models, then uninstalls `com.pocketpalai.loyal`.

## 6. How it gets built

### Roles

Model IDs were verified against the OpenCode catalog on 2026-12-27; re-verify them at the start of each run. The repository records roles, not model IDs.

| Role | Model |
|---|---|
| Orchestrator and planner | `github-copilot/claude-opus-5.5` (the session) |
| Recon | `github-copilot/claude-haiku-5.5#medium` |
| Builder: Gradle, CI, shell | `github-copilot/gpt-6.1-terra#high` |
| Builder: TypeScript, Kotlin, tests | `github-copilot/claude-sonnet-5.5#high` |
| Reviewer of Anthropic-authored work | `github-copilot/gpt-6.3-astra#xhigh` |
| Reviewer of GPT-authored work | `github-copilot/claude-fable-5.2#high` |
| Visual verifier for emulator screenshots | `github-copilot/gemini-4-neon#high` |

### Rules

- No model family approves work written by its own family.
- Each slice passes its gates in order: deterministic checks, then cross-family review with no open CRITICAL or HIGH finding, then runtime or visual checks where relevant.
- The same failure twice escalates to a stronger model. After four fix cycles on one defect, stop and report the evidence and options.
- One implementation session per worktree.

### Coordination files

- `fork/AGENTS.md`: rules, commands, and boundaries, at most 120 lines.
- `fork/STATUS.md`: one row per work ID (`PA-<TRACK>-<NNN>`) with owner, branch, state, and blockers.
- `fork/handoffs/active/`: one file per unfinished cross-session contract; delete it once consumed.
- `fork/CHANGELOG.md`: the delivery log and release-note source.
- `fork/docs/decisions/`: ADRs for D1–D7.

## 7. Exit criteria

Sub-project A is done when all of these hold, each backed by fresh command output or a link:

1. `utkarshq/phoneagent` has the §1 settings: default branch `app`, both rulesets, upstream workflows disabled, Issues on.
2. `app` holds the migrated changes in the §2 layout; the delta guard passes and `fork/DELTA.md` lists exactly the hooks in use.
3. Pull request checks pass on `app`: `checks` (lint, typecheck, Jest, fork tests, delta and strings guards) and `apk` (from-source build plus the APK guard).
4. Prerelease `v1.25.1-fork.1` exists with a signed APK and `SHA256SUMS.txt`, and its certificate matches `RELEASE_CERT_SHA256`.
5. On the API 36 emulator, the signed APK installs, cold-starts offline twice without a fatal log entry, and screenshots show the PhoneAgent launcher label and icon and the attribution text in Settings.
6. Cross-family reviews of every slice have no open CRITICAL or HIGH finding.
7. The docs exist and match behavior: `.github/README.md`, `fork/AGENTS.md`, `fork/STATUS.md`, `fork/CHANGELOG.md`, `fork/DELTA.md`, `fork/NOTICE.md`, `fork/docs/maintaining.md`, `fork/docs/building.md`, `fork/docs/device-testing.md`, and ADRs D1–D7.
8. `utkarshq/pocketpal-loyal` is archived.

These remain with the owner: the Tab S9+ inference test (D), choosing the brand, approving the first upstream pull request, and the offline backup of the release key.

## 8. Risks

| Risk | Mitigation |
|---|---|
| Disabling the Google Services tasks breaks the build or startup | Fallback in §2: guard upstream's `apply plugin` line |
| Metro cannot redirect JSON imports | Fallback in §2: a one-line hook in `src/locales/index.ts` |
| Line-ending conversion corrupts the patch on Windows | `fork/patches/.gitattributes` keeps patch files byte-exact |
| An APK build takes 45–60 minutes, so sync pull requests wait | Accepted; the `apk` job skips on pull requests that cannot affect the APK |
| The hosted runner's NDK or platform versions change | The toolchain check fails fast and names the missing file |
| The release key is lost | The owner keeps an offline backup; the README publishes the certificate fingerprint |
| Users mistake the fork for PocketPal AI | Unofficial notice now; a distinct name and icon before any stable release |
