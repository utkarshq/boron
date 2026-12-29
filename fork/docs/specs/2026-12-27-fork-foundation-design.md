# PhoneAgent fork foundation and identity: design

- **Sub-project:** A (fork foundation and identity)
- **Status:** Approved 2026-12-27. The owner approved §1 and §2 and delegated the remaining decisions. Revised after cross-family review rounds 1 and 2, and amended after the whole-branch review (round 3; see [Review log](#review-log)).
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
- Renaming internal identifiers: JS modules, the Kotlin namespace `com.pocketpal` (sources under `com/pocketpalai/`), the React component name, storage keys, and database names.
- Upstream's E2E suite. The `e2e` flavor keeps upstream's identity, and fork CI does not run it.
- Automated pushes to the fork's `main` branch.

## Decisions

Each decision gets an ADR in `fork/docs/decisions/` during implementation.

| # | Decision | Rejected alternatives |
|---|---|---|
| D1 | Public GitHub fork | Private standalone repo: no fork link, no Sync button, metered Actions minutes |
| D2 | `main` mirrors upstream; `app` carries the product | Product on `main`; a patch series applied to a pinned upstream checkout |
| D3 | Fork code lives in fork-owned files; upstream files receive small hooks, listed in an inventory that CI enforces | Editing upstream files wherever convenient |
| D4 | Full visible rebrand, applied at bundle time through curated locale keys and exact source-literal replacements; source files, Jest tests, and internal names stay upstream's | Find-and-replace in source; renaming internals |
| D5 | Codename `phoneagent`; permanent package ID `io.github.utkarshq.phoneagent` for the `prod` flavor | Keeping `com.pocketpalai.loyal`, which sits in upstream's namespace |
| D6 | One permanent release key. Gradle never signs release builds; a separate CI job signs release tags and is the only job that can read the key. The owner keeps a backup that survives loss of the build PC | Gradle signing with secrets in the build environment; manual local signing for every release |
| D7 | Merge upstream into `app` with merge commits; never squash, rebase, or force-push | Rebasing `app` onto upstream |

## 1. Repository, branches, and sync

### Branches

| Branch | Purpose | Who updates it |
|---|---|---|
| `main` | Exact mirror of `a-ghorbani/pocketpal-ai@main` | Only Sync fork, or `gh repo sync utkarshq/phoneagent --branch main` |
| `app` | Default branch and the product; release tags live here | Pull requests only |
| `feature/PA-<TRACK>-<NNN>-<slug>` | Fork work | Branch from `app` |
| `sync/<upstream-version>` | Every upstream sync | Branch from `app`, merge `origin/main` into it |
| `upstream/<slug>` | Contributions to upstream | Branch from `main` |

### GitHub settings

- Default branch `app`. Issues on, so fork users report bugs here rather than upstream. Wiki and Projects off.
- Description: "Unofficial fork of PocketPal AI: private on-device AI for Android. Not affiliated with PocketPal AI."
- Actions enabled through the API (forks start with Actions off), with read-only default `GITHUB_TOKEN` permissions. Disable upstream's workflows with `gh workflow disable`: `CI Pipeline` (`ci.yml`), `E2E Android Build (manual)` (`e2e-tests.yml`), `Upload translations to Weblate` (`l10n-upload.yml`), and `Release Workflow` (`release.yml`). Their files stay in the tree, so syncs never conflict on them. `fork/DELTA.md` lists them, and the delta guard fails when a sync brings a workflow file that is neither fork-owned nor listed, so new upstream workflows get disabled before they run.
- Upstream's `.gitignore` ignores `workflows/`, which also matches `.github/workflows/`. Add each new fork workflow with `git add -f` once; Git tracks later edits normally.
- Label `upstream-sync`, used by the watch workflow.
- Rulesets:
  - `app`: require a pull request (zero approvals, since one person owns the repo); allow only merge commits; block force pushes and deletion. The required status checks `checks` and `apk` are added after both have reported success once (bootstrap order in §4).
  - `main`: block force pushes and deletion.
  - Tags `refs/tags/v*`: block updates, force pushes, and deletion. Creating a tag stays allowed.

Merge commits matter: a squash-merged sync drops upstream's ancestry, so the next sync conflicts on every file. Blocking force pushes matters too: `gh repo sync --force` against the default branch would reset `app` to upstream.

### Sync procedure

A weekly workflow (§4) opens or updates one issue labeled `upstream-sync` when upstream `main` moves ahead of the fork's `main`. Every sync then goes through a sync branch, because most syncs need fork-side changes (version, patch, strings) that must never land on `main`:

1. Fetch upstream and list incoming workflow changes: `git fetch upstream`, then `git diff --name-status origin/main upstream/main -- .github/workflows/`. Review every new or changed workflow. If a new one runs on `push` or on a schedule, disable Actions for the repository during steps 2 and 3, disable the new workflow, then enable Actions again (procedure in `fork/docs/maintaining.md`).
2. Run `gh repo sync utkarshq/phoneagent --branch main`. Never pass `--force`.
3. Run `git fetch origin` and check that `origin/main` equals `upstream/main`. `gh repo sync` updates GitHub, not local tracking refs.
4. Create `sync/<upstream-version>` from `origin/app` and merge `origin/main` into it with a merge commit.
5. Resolve conflicts. Then adapt the fork: update `fork/version.properties` if upstream changed its version (reset `forkRevision` to 1); refresh the fork patch if upstream changed `llama.rn` (procedure in `fork/docs/maintaining.md`); update `fork/brand/` entries the brand guard flags; update `fork/DELTA.md`; list any newly disabled upstream workflow.
6. Push the branch and open a pull request into `app`. CI runs `checks` and always runs the full `apk` build for `sync/*` branches.
7. Merge with a merge commit. Tag a release if wanted.

Commands that read a branch use its full ref name, such as `refs/remotes/origin/main`, because a tag or a local branch with the short name would replace it. The short names in this document denote those branches.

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
  DELTA.md                  every upstream file the fork touches, and the disabled upstream workflows
  NOTICE.md                 attributions
  .gitattributes            LF for shell scripts; patches stay byte-exact
  .gitignore                ignores generated/ and key files
  version.properties        upstreamVersionName, upstreamVersionCode, forkRevision
  metro.js                  Metro wrapper: generates overlays, redirects JSON, installs the transformer
  metro-transformer.js      applies code overlays, then calls upstream's Babel transformer
  brand/brand.json          display name and URLs
  brand/strings.json        locale overrides: rename, rewrite, keep
  brand/code.json           exact source-literal replacements with expected counts
  brand/overlay.js          pure overlay functions shared by Metro and the guards
  licenses/                 notice sections prepended to the in-app open-source notices
  android/app.gradle        app-module overrides
  android/root.gradle       root-project overrides
  android/res/              launcher name and icon overlay
  patches/llama.rn+0.13.0-rc.11.patch   the Loyal explicit-post hunks
  scripts/postinstall.mjs   applies fork patches and checks the marker
  scripts/test.mjs          runs every fork/**/*.test.mjs; fails when there are none
  scripts/check-delta.mjs   delta guard
  scripts/check-brand.mjs   brand guard
  scripts/check-bundle.mjs  bundle guard
  scripts/check-release.mjs release guard
  scripts/verify-apk.sh     APK guard
  scripts/key-restore-check.ps1  the owner's key backup drill
  docs/specs/  docs/plans/  docs/decisions/
  docs/maintaining.md  docs/building.md  docs/device-testing.md  docs/privacy.md
  handoffs/active/
```

Modules that Metro loads are CommonJS `.js` files and pass upstream's `yarn lint`. Scripts and tests are Node ESM `.mjs` files: upstream's Jest only matches `.js`/`.ts` test files and upstream's ESLint only lints `.js`, so neither configuration changes. `node fork/scripts/test.mjs` runs the fork tests.

### Hooks in upstream files

This table is the complete list, and `fork/DELTA.md` mirrors it.

| Upstream file | Hook | Upstream PR? |
|---|---|---|
| `android/app/build.gradle` | Append `apply from: file("../../fork/android/app.gradle")` | No |
| `android/build.gradle` | Append `apply from: file("../fork/android/root.gradle")` | No |
| `scripts/postinstall.sh` | Append `node fork/scripts/postinstall.mjs \|\| exit 1` | No |
| `metro.config.js` | Append `module.exports = require('./fork/metro')(module.exports);` | No |
| `android/app/src/main/java/com/pocketpalai/MainApplication.kt` | About 6 lines in `getPackages()`: remove `ReactNativeFirebaseAppCheckPackage` when `FirebaseApp.getApps(this@MainApplication)` has no default app | Yes, first candidate |
| `AGENTS.md` | Prepend one line: agents working on the fork read `fork/AGENTS.md` first | No |

The App Check hook checks at runtime instead of reading a fork flag, so it helps any build without `google-services.json` and can go upstream unchanged. RNFirebase's App Check module requests the default Firebase app when React Native creates it, before any JS runs, so the hook must check for the default app specifically.

### Fallbacks

Each fallback adds a row to `fork/DELTA.md` if used.

- If Metro cannot redirect the JSON imports, add a one-line hook in `src/locales/index.ts`.
- If a future Google Services plugin drops `missingGoogleServicesStrategy`, guard upstream's `apply plugin: "com.google.gms.google-services"` line with a check for `google-services.json`.

### What `fork/android/app.gradle` does

Gradle resolves `file()` paths in this script against `android/app/`; the script reaches fork files through `new File(rootDir, "../fork")`.

- Sets the `prod` flavor's `applicationId` to `io.github.utkarshq.phoneagent`. The `e2e` flavor keeps `com.pocketpalai.e2e`, so upstream's E2E helpers keep working. The React Native CLI reads the application ID from upstream's Gradle file, so fork debug runs use `yarn android --appId io.github.utkarshq.phoneagent` (documented in `fork/docs/building.md`).
- Raises `minSdkVersion` to 26, so every supported device shows the adaptive icon. Android 7 devices cannot run the models this fork targets.
- Sets versionCode and versionName from `fork/version.properties` (§4).
- Clears the inherited ABI filters and adds only `arm64-v8a`. React Native adds the architectures from `reactNativeArchitectures` again, so release builds also pass `-PreactNativeArchitectures=arm64-v8a`.
- Enables legacy JNI packaging, so the same APK also runs under emulator ARM translation.
- Leaves release builds unsigned: sets `buildTypes.release.signingConfig` to `null`. Upstream otherwise falls back to the debug key.
- Sets the Google Services extension's `missingGoogleServicesStrategy` to `IGNORE`. Plugin 4.4.4 supports it, so builds without `google-services.json` pass and Firebase stays uninitialized.
- Adds `fork/android/res` to the `prod` source set, which upstream leaves empty.
- Registers `fork/brand/`, `fork/licenses/`, `fork/metro*.js`, `src/locales/*.json`, `src/assets/licenses/phononThirdPartyNotices.json`, and the root `LICENSE` as inputs of the React Native bundle task, so incremental builds rebundle after changes to any overlay input.
- Fails `preProdReleaseBuild` unless `-PrnllamaBuildFromSource=true` and `-PreactNativeArchitectures=arm64-v8a` come from the command line. Prebuilt `llama.rn` libraries lack the Loyal patch. Other variants, including debug builds, stay unrestricted.

`fork/android/root.gradle` pins every Android library subproject to `rootProject.ext.ndkVersion`, so CI builds with the preinstalled NDK.

### Guards

| Guard | Where | Fails when |
|---|---|---|
| Delta | `checks` job | The upstream paths changed between `merge-base(origin/main, HEAD)` and `HEAD` (`--no-renames`) differ from the paths in `fork/DELTA.md`, in either direction; or a workflow file is neither fork-owned nor listed as a disabled upstream workflow |
| Patch | `yarn install` (postinstall) | patch-package, run with `--patch-dir fork/patches --error-on-fail`, can neither apply a fork patch nor detect it as already applied; or the `explicit-post` marker is missing afterwards. The script exits with patch-package's status. The message names the patch, the installed `llama.rn` version, and the refresh procedure |
| Source | Gradle, `preProdReleaseBuild` | A production release build would use prebuilt `llama.rn` libraries or other architectures |
| Version | Gradle configuration | Upstream's versionName or versionCode differs from `fork/version.properties`, or `forkRevision` is outside 1–99 |
| Brand | `checks` job | Upstream changed the English text a locale entry was written against; a curated key disappeared; a code literal's occurrence count changed; a value in any locale mentions PocketPal (any spacing) under an unclassified key; or a non-comment line in `src/` (tests excluded) mentions PocketPal without a code-overlay entry |
| Bundle | `checks` job | The release JS bundle lacks the display name, the rewritten attribution, the fork notices, or the fork URLs; or it still contains a retired upstream URL, or the original English of a renamed value at least 20 characters long. "PocketPal AI" alone is not checked, because attribution keeps it; the brand guard's tests cover the heading replacement |
| APK | `apk` job | Wrong package ID; a launcher label in any locale that is not the display name; any ABI besides `arm64-v8a`; an embedded JS bundle that is missing, empty, or lacks the fork's privacy URL, welcome line, or patch notice; the Plus store-gate marker in that bundle; a core library in the variant list (`rnllama`, `rnllama_v8_2_dotprod`) or its JNI library missing; any other `librnllama*.so`; no `explicit-post` marker in a core library; any `.gguf` or `assets/ggml-hexagon/` entry; a version mismatch; or a signature present |
| Release | `release-check` and `release` jobs | The tag differs from `v<versionName>`; the tagged commit is not on the first-parent history of `refs/remotes/origin/app`; the versionCode is not greater than every published fork release's; the certificate fingerprint in `.github/README.md` at the tagged commit differs from `RELEASE_CERT_SHA256` or from the README's fingerprint at any other published release's tag; or the signed APK's certificate differs from `RELEASE_CERT_SHA256` |

## 3. Identity

### Codename phase

- Display name: **PhoneAgent**, everywhere users see the app's name.
- Package ID: `io.github.utkarshq.phoneagent`. It never changes, whatever the final brand.
- Icon: an original placeholder. `fork/android/res` overrides the three resources upstream's adaptive icon uses: `drawable/ic_launcher_foreground` (vector), `drawable/ic_launcher_monochrome` (vector, for themed icons), and `color/ic_launcher_background`. Upstream's legacy PNG icons stay in the APK unused, because minSdk 26 devices always pick the adaptive icon.

### Bundle-time overlays

Metro applies three overlays when it bundles the app. Source files stay identical to upstream, so Jest keeps testing upstream's text.

1. **Locale overlay** (`fork/brand/strings.json`). Every entry records the upstream English text it was written against.
   - `rename`: keys where "PocketPal" names the app. In every locale, the overlay replaces "PocketPal AI", "PocketPal", and "Pocket Pal" with the display name. An entry may list `dropLocales`, whose translation is deleted instead, so it falls back to English (for wordplay on the old name).
   - `rewrite`: keys whose meaning changes in the fork, such as support and attribution text. The fork supplies English text and deletes the key from other locales, so the existing English merge in `src/locales/index.ts` shows the fork's English.
   - `keep`: keys left unchanged, each with a reason. PocketPal Plus copy belongs here: `isPlusAvailable()` in `src/services/plus/gate.ts` requires `__PLUS_STORE_GATE__`, which fork builds never set, so no Plus screen can open.
2. **Code overlay** (`fork/brand/code.json`). Exact string replacements in named source files, each with the expected occurrence count:
   - `src/screens/AboutScreen/AboutScreen.tsx`: the "PocketPal AI" heading becomes the display name; the privacy-policy and terms links point to `fork/docs/privacy.md` and `LICENSE` in the fork repository.
   - `src/utils/exportUtils.ts`: the share message "PocketPal AI Chat Export".
   - `src/services/localApiServer/chatCompletion.ts` and `connection.ts`: two error messages that local API clients see.

   A `keep` list records the remaining source mentions with reasons: the Hugging Face User-Agent (`src/utils/hfUserAgent.ts`), the internal function name `convertJsonSchemaToPocketPal`, and E2E-only text in `src/__automation__/`.
3. **Notices overlay** (`fork/licenses/`). The fork prepends sections to the in-app open-source notices (`src/assets/licenses/phononThirdPartyNotices.json`): a fork notice, PocketPal AI's MIT license (from the root `LICENSE`), and the Loyal patch's Apache-2.0 notice with a statement of the fork's changes and the license text. A `rewrite` entry for `about.phononNoticesCredit` mentions both.

`fork/metro.js` writes the overlaid JSON files to `fork/generated/` (gitignored) when Metro loads its config, before Metro indexes files. Its resolver resolves each request normally, then swaps the result when the absolute path is an overlaid file. Its Babel transformer wrapper applies the code overlay and then calls upstream's transformer with the same arguments, only `src` replaced. The wrapper refuses to start unless upstream's transformer is still `react-native-svg-transformer/react-native`. It exports `getCacheKey()` built from the contents of `fork/brand/overlay.js`, `fork/metro-transformer.js`, `fork/brand/code.json`, and `fork/brand/brand.json`, so a warm Metro cache never serves an obsolete overlay.

Implementation audits every locale. Each value that mentions PocketPal gets an entry in `rename`, `rewrite`, or `keep`. Today that means the 21 English mentions, plus `components.chatEmptyPlaceholder.gettingReadyDescription` in Spanish and `voiceMode.teaserBody` in Portuguese, which mention the brand where English does not.

### Attribution

- The App Info screen shows the PhoneAgent heading and a rewritten support paragraph. The paragraph names the app as an unofficial fork of PocketPal AI by a-ghorbani (MIT). The GitHub button keeps pointing at upstream's repository (`REPO_URL` stays unchanged), which supports the original project.
- The open-source notices on the same screen carry the PocketPal AI MIT license and the Loyal Apache-2.0 notice, so every APK includes the required notices.
- `.github/README.md` states that the fork is unofficial and unaffiliated, explains installation and certificate verification, and credits upstream.
- `fork/NOTICE.md` credits PocketPal AI (MIT) and the Loyal runtime patch (Apache-2.0, LoyalAI, Hugging Face commit `5a1e0aadca6e25468146e0ef18e1f191102de693`, adapted to the `llama.cpp` vendored by `llama.rn` 0.13.0-rc.11).
- Upstream's `LICENSE` stays untouched.

### Upstream services in fork builds

| Service | Behavior | Requirement |
|---|---|---|
| Firebase App Check, benchmark upload, feedback and error reports | Unavailable: Firebase is not configured | Each entry point fails gracefully; otherwise hide it with a hook listed in `fork/DELTA.md` |
| PocketPal Plus features | Unlocked, as in upstream source builds; the Plus screen never opens | Fork CI never sets `PLUS_STORE_GATE` |
| Store purchases | Unavailable: not a store build. The app still asks Google Play for earlier purchases at each start and each return to the foreground | Listed in `fork/docs/privacy.md` |
| PalsHub | Runs without backend keys | Audit and record the behavior |
| Privacy policy and terms links | Point to the fork's `fork/docs/privacy.md` and `LICENSE` | Code overlay |
| `pocketpal://hub` deep links | Both apps claim them when both are installed | Accepted for A |
| Outbound identities: the Hugging Face User-Agent (JS and the native downloader), `owned_by` in the local API's model list, the You.com integration token, and the Firecrawl origin | Still name PocketPal | Accepted for A; decide each at the brand gate |

### Brand gate

Before the first stable (non-prerelease) release:

1. Choose a final name and icon and check them for collisions with existing AI apps.
2. Update `fork/brand/brand.json` and the icon, and rename the repository (GitHub redirects the old URL). The package ID stays.
3. The owner completes the key backup drill (§4).
4. Decide for each outbound identity in the table above whether it keeps naming PocketPal, and replace or keep the splash and welcome artwork.

## 4. Build, CI, signing, versioning, and releases

### Workflows

| Workflow | Jobs (required checks in bold) | Triggers | Does |
|---|---|---|---|
| `fork-checks.yml` | **`checks`** | Pull requests to `app`; pushes to `app` | Install with `--frozen-lockfile` (runs the patch guard); rerun the fork postinstall to prove it is idempotent; `yarn lint`; `yarn typecheck`; `yarn test`; `node fork/scripts/test.mjs`; delta guard; brand guard; bundle the release JS and run the bundle guard |
| `fork-apk.yml` | **`apk`**, `release-check`, `release` | Pull requests to `app`; manual dispatch; tags `v*` | `apk` decides its scope, builds the arm64 `prodRelease` APK from source, runs the APK guard, and uploads it. On tags, `release-check` validates the release from a full-history checkout, and `release` signs and publishes after the owner approves |
| `fork-upstream-watch.yml` | `watch` | Weekly; manual dispatch | Opens or updates the `upstream-sync` issue when upstream `main` is ahead; never pushes |

`checks` checks out with `fetch-depth: 0`, so the delta guard can compute the merge base against `origin/main` from the pull request's merge commit.

`apk` always runs, so a required check never waits on a filtered-out workflow. Its first step decides whether the build is needed, and a failure in that step fails the job instead of skipping it. It builds for tags, manual runs, pull requests from `sync/*`, and any pull request that touches `src/specs/**` (React Native codegen inputs, which compile into native code). On other pull requests it builds unless every changed file matches this skip list: `*.md` anywhere, `docs/**`, `fork/docs/**`, `fork/handoffs/**`, `src/**`, `__mocks__/**`, `jest/**`, `e2e/**`, `fork/**/*.test.mjs`, `fork/scripts/check-*.mjs`, `fork/scripts/test.mjs`, `.github/workflows/fork-checks.yml`, and `.github/workflows/fork-upstream-watch.yml`. JS-only changes still get the bundle check in `checks`.

The APK build ports the steps of the old `loyal-apk.yml` with new triggers; the old repository and branch conditions do not carry over. It frees runner disk space, checks the hosted toolchain, installs CMake 3.22.1 with a checksum check, bundles the JS first to fail fast, then assembles `prodRelease` with `-PrnllamaBuildFromSource=true -PreactNativeArchitectures=arm64-v8a -PrnllamaVariants=rnllama,rnllama_v8_2_dotprod -Pandroid.builder.sdkDownload=false -x :app:syncRNLlamaHtpAssets`.

### Bootstrap order

1. Commit the spec and plan directly to `app` before any ruleset exists.
2. Enable Actions, set the default branch, disable upstream workflows, create the `upstream-sync` label, and create the `main`, `app` (without required checks), and tag rulesets.
3. Land the remaining work through pull requests. Once `checks` and `apk` have each reported success, add them as required checks on the `app` ruleset.
4. Confirm the watch workflow is enabled. GitHub disables scheduled workflows in public repositories after 60 days without activity; `fork/docs/maintaining.md` explains how to re-enable it.

### Signing (D6)

- One RSA-4096 key in a PKCS#12 keystore, alias `phoneagent`, valid for 10,000 days, subject `CN=utkarshq`, with a random 32-character password. Generated once on the owner's PC.
- **No working copy:** the key was generated in `%LOCALAPPDATA%\phoneagent\release\`, where the keystore lies beside its password, encrypted with Windows DPAPI for the current user. Every process of that user can decrypt it, including builds and agents. Once the drill has proven the owner's backup, the owner deletes the keystore and `password.dpapi` from that folder and from every backup of it. From then on only CI signs releases, rehearsals use throwaway keys, and agents never read that folder. Until the owner has deleted it, the working copy exists, and no install or build runs on that account.
- **Owner backup:** the keystore file (encrypted by its password) plus the password, stored by the owner where they survive loss of this PC, such as a password manager entry with the file attached. `fork/scripts/key-restore-check.ps1` reads a keystore copy, prompts for the password, and compares the certificate's SHA-256 with `RELEASE_CERT_SHA256`. The owner runs it against the backup, from a fresh detached checkout of the reviewed `app` commit: right after creating the backup, again before the first stable release, and once a year after that. Prereleases may ship earlier; losing the key in that window forces prerelease users to reinstall.
- **CI copy:** GitHub environment `release` holds the secrets `RELEASE_KEYSTORE_B64` and `RELEASE_KEYSTORE_PASSWORD`. It deploys only from tags matching `v*` and requires the owner's approval for every deployment. GitHub runs the workflow file from the tagged commit, so no check inside the workflow can authorize a release; the owner's approval in GitHub is the boundary. Agents never approve `release` deployments. They are to work with a credential that has no write access to Administration, Environments, Secrets, Variables, or Deployments, so that it can neither approve one nor change what protects the key; until the owner gives them such a credential, agents create no tag and change no deployment, environment, secret, variable, or ruleset. The owner approves in the browser, after checking that the run's commit is the reviewed merge commit on `app` and that the fingerprint in the release notes equals the one in `.github/README.md`. The certificate's SHA-256 fingerprint goes in the repository variable `RELEASE_CERT_SHA256`, which is public by design.
- Only the `release` job uses the environment. It runs no install or build step: it checks out the tag shallowly for `fork/scripts/verify-apk.sh` and downloads the APK and release notes from the `apk` and `release-check` jobs of the same run. It is the only job with `contents: write`. Pull request runs never receive the secrets.
- The owner's backup drill also signs and verifies a throwaway JAR with the restored key, proving the private key works and not just the certificate.

### Versioning

- `fork/version.properties` holds `upstreamVersionName=1.25.1`, `upstreamVersionCode=163`, and `forkRevision=1`.
- versionCode = upstreamVersionCode × 100 + forkRevision. For example: 163 × 100 + 1 = 16301.
- versionName = `<upstreamVersionName>-fork.<forkRevision>`. For example: `1.25.1-fork.1`.
- Tag = `v<versionName>`.
- On a new upstream version, reset `forkRevision` to 1. The release guard enforces what matters: each release's versionCode exceeds that of every published fork release (prereleases included), computed from the `fork/version.properties` at each release's tag. The current tag is excluded.

### Releases

Before pushing a tag, follow `### Tag` in `fork/docs/maintaining.md`. It runs `node fork/scripts/check-release.mjs` with the pinned commit and `RELEASE_CERT_SHA256`, the same checks as `release-check`, so a malformed tag is caught before it becomes immutable.

On a tag, `release-check` runs in parallel with `apk`, without privileges: it checks out full history, runs the release guard, extracts the version's section of `fork/CHANGELOG.md`, and passes the expected versionName and versionCode on. `release` waits for both jobs and for the owner's approval. It checks the unsigned APK against the validated versionName and versionCode, aligns it with `zipalign`, signs it once with `apksigner`, verifies the certificate against `RELEASE_CERT_SHA256`, and creates a GitHub prerelease with these assets:

- `phoneagent-<versionName>-arm64-v8a.apk`
- `SHA256SUMS.txt`

The release body combines that version's section of `fork/CHANGELOG.md` with a standard footer: unofficial build, upstream base version, versionCode, and the certificate fingerprint. Releases stay prereleases until the brand gate passes.

If a release fails after its tag exists, the tag stays (tags are immutable). A failure that needs no change to the tagged commit and left no public release (a transient error, a corrected secret or variable, or a run canceled in the queue) may be retried by re-running that run's jobs, after any draft it left is deleted, and each retry needs the owner's approval again. Any other failure leaves the tag without a release: fix the cause, increment `forkRevision`, add a `fork/CHANGELOG.md` section, and tag again.

## 5. Migration from pocketpal-loyal

Port each change by intent, as clean commits instead of cherry-picks.

| Old change on `loyal-android` | New home |
|---|---|
| `.github/workflows/loyal-apk.yml` | `fork-apk.yml`, rewritten with the triggers above; the old repository, visibility, and branch conditions are dropped |
| README "Local Android APK with Loyal support" | `fork/docs/building.md` (including the Windows Git Bash and `SHELLOPTS=igncr` setup) and `.github/README.md` |
| `android/app/build.gradle` edits | `fork/android/app.gradle`, plus the one-line hook |
| `android/build.gradle` NDK pin | `fork/android/root.gradle`, plus the one-line hook |
| App Check removal in `MainApplication.kt` | The runtime-checked hook in §2 |
| Loyal hunks appended to `patches/llama.rn+0.13.0-rc.11.patch` | `fork/patches/llama.rn+0.13.0-rc.11.patch`: lines 1298–1421 of the old file, byte for byte. They patch `llama-context.cpp`, `llama-graph.cpp`, `llama-model.cpp`, and `llama-model.h`, which upstream's patch does not touch |
| Package `com.pocketpalai.loyal` | `io.github.utkarshq.phoneagent` |

The fork patch uses patch-package (`--patch-dir fork/patches --error-on-fail`), the same applier as upstream. patch-package recognizes an already-applied patch by test-applying it in reverse, needs the `<package>+<version>.patch` file name, and writes files without Git's line-ending conversion. Without `--error-on-fail`, patch-package 8 exits successfully after a failed patch outside CI, so the flag is required.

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

1. `utkarshq/phoneagent` has the §1 settings: Actions on with read-only default token permissions, default branch `app`, the `app`, `main`, and tag rulesets, `checks` and `apk` required on `app`, upstream workflows disabled, Issues on, the `upstream-sync` label, and the `release` environment (tags `v*`, owner approval, secrets, `RELEASE_CERT_SHA256`).
2. `app` holds the migrated changes in the §2 layout; the delta guard passes and `fork/DELTA.md` lists exactly the hooks in use.
3. Pull request checks pass on `app`: `checks` (lint, typecheck, Jest, fork tests, delta, brand, and bundle guards) and `apk` (from-source build plus the APK guard).
4. Prerelease `v1.25.1-fork.1` exists with a signed APK and `SHA256SUMS.txt`, and its certificate matches `RELEASE_CERT_SHA256`.
5. On the API 36 emulator, the signed APK installs and cold-starts offline twice without a fatal log entry. Screenshots show the PhoneAgent launcher label and icon, the App Info screen with the PhoneAgent heading and attribution text, and the PocketPal AI license in its open-source notices.
6. Cross-family reviews of every slice have no open CRITICAL or HIGH finding.
7. The docs exist and match behavior: `.github/README.md`, `fork/AGENTS.md`, `fork/STATUS.md`, `fork/CHANGELOG.md`, `fork/DELTA.md`, `fork/NOTICE.md`, `fork/docs/maintaining.md`, `fork/docs/building.md`, `fork/docs/device-testing.md`, `fork/docs/privacy.md`, and ADRs D1–D7.
8. `utkarshq/pocketpal-loyal` is archived.

These remain with the owner: the Tab S9+ inference test (D), choosing the brand, approving the first upstream pull request, the key backup drill, retiring the working copy of the key, and giving agents a credential that cannot approve a release.

## 8. Risks

| Risk | Mitigation |
|---|---|
| A future Google Services plugin drops `missingGoogleServicesStrategy` | The build fails visibly; fallback in §2 |
| Metro cannot redirect JSON imports | Fallback in §2: a one-line hook in `src/locales/index.ts` |
| Upstream changes its Babel transformer or the overlaid source literals | The transformer wrapper refuses to start; the brand guard checks literal counts |
| Line-ending conversion corrupts the patch or shell scripts on Windows | `fork/.gitattributes`; patch-package instead of `git apply`; the documented Git Bash setup for upstream's CRLF postinstall |
| An APK build takes 45–60 minutes, so sync pull requests wait | Accepted; the `apk` job skips its build on pull requests that cannot affect native code |
| The hosted runner's NDK or platform versions change | The toolchain check fails fast and names the missing file |
| The release key is lost | The owner's backup and the restore drill; the README publishes the certificate fingerprint |
| The release key or an approving credential is taken from the development PC | No working copy of the key once the drill has proven the backup, and a credential for agents that cannot approve a deployment or change what protects the key; until both are in place, no install or build runs on that account. The owner checks the commit and the fingerprint before approving, and the release guard requires one certificate across releases. Residual risk: the owner's signed-in browser session on that PC, which the owner either accepts or removes by moving builds and agents to a separate Windows account or VM |
| A tag points at unreviewed code | Owner approval on the `release` environment; `release-check` requires the commit on the first-parent history of `app`; the tag ruleset keeps published tags immutable |
| A new upstream workflow runs in the fork when `main` syncs | Pre-sync workflow inspection (§1); read-only default token permissions; the delta guard requires listing it |
| Users mistake the fork for PocketPal AI | Unofficial notice now; a distinct name and icon before any stable release |

## Review log

**Round 1** (cross-family, 2026-12-27): 8 HIGH, 7 MEDIUM, 1 LOW. Resolved in this revision:

| Finding | Resolution |
|---|---|
| Sync PRs from `main` deadlock on version bumps | Every sync goes through `sync/<upstream-version>` (§1) |
| `node --test fork/` fails on Node 22 | `fork/scripts/test.mjs` passes an explicit, nonempty file list |
| `.gitignore` hides `.github/workflows/` | `git add -f` for new workflows (§1) |
| App Check hook used the wrong receiver | `this@MainApplication`; checks for the default app (§2) |
| Two signing stages | Gradle never signs; one `release` job signs (§2, §4) |
| Tags carry no provenance | Tag ruleset; release guard requires the commit on `app`; credential job runs no build (§1, §4) |
| DPAPI copy is not a backup | Owner backup plus restore drill before the first stable release (§4). Prereleases are not blocked: the risk is a reinstall for prerelease users |
| About screen hard-codes brand and links | Code overlay; attribution lives on App Info (§3) |
| Old workflow predicate; APK path list too narrow | Workflow rewritten; skip list instead of an include list; bundle check in `checks` (§4) |
| Delta guard checkout semantics | `fetch-depth: 0`, `origin/main`, `--no-renames` (§2, §4) |
| Windows install path | Git Bash and `SHELLOPTS=igncr` documented; `.gitattributes`; Node postinstall (§2, §5) |
| Locale audit covered English only | Brand guard scans all locales (§2, §3) |
| Bundle task ignores JSON inputs | Inputs registered (§2) |
| Version guard too weak | `upstreamVersionCode` recorded; release guard checks monotonic versionCodes (§4). Revision-reset transitions are not enforced: monotonic codes cover the real risk |
| Package ID change breaks E2E and `yarn android` | `applicationId` set on the `prod` flavor; `--appId` documented (§2) |
| APKs lack license notices | Notices overlay (§3) |
| Bootstrap order | §4 |

Reviewer recommendations adopted: clear ABI filters; scope the source guard to `preProdReleaseBuild`; generate overlays before Metro indexes files; `fork/.gitignore`. Not adopted: `git apply` for the fork patch, because Git applies `core.autocrlf` conversion when writing working-tree files on Windows; patch-package gives the same already-applied detection without it.

**Round 2** (cross-family, 2026-12-27): the reviewer accepted both round-1 pushbacks and raised 4 HIGH, 5 MEDIUM, and 1 LOW new findings. Resolved in this revision:

| Finding | Resolution |
|---|---|
| Unrestricted tag creation; the tagged commit's workflow runs, so in-workflow guards are not a boundary | Owner approval required on the `release` environment; agents never approve; first-parent check (§4) |
| `release` lacks history for its checks | Unprivileged `release-check` job with a full-history checkout passes validated metadata and notes to `release` (§4) |
| Bundle guard would reject required "PocketPal AI" attribution | Negative checks limited to retired URLs and long renamed sentences; heading covered by brand-guard tests (§2) |
| `gh repo sync` leaves local refs stale | `git fetch origin` and a SHA check before branching (§1) |
| Bundle inputs miss `LICENSE` and the notices JSON | Registered (§2) |
| Transformer cache invalidation | `getCacheKey()` over overlay code and inputs (§3) |
| `src/specs/**` feeds native codegen | Always builds the APK (§4) |
| Failed or mistyped tags consume versionCodes | Compare with published releases; local pre-tag check; recovery procedure (§4) |
| patch-package needs `--error-on-fail` | Required and propagated (§2, §5) |
| New upstream workflows can run before the guard | Pre-sync inspection and handling procedure; read-only default token permissions (§1) |
| More hard-coded user-visible brand strings | Code overlay covers the chat export and local API messages; a source scan requires every mention to be replaced or kept with a reason (§2, §3) |

**Round 3** (whole-branch review of `ae0e9438..055581d0` by two reviewers of different model families, 2026-12-29). Addressed in this amendment:

| Finding | Resolution |
|---|---|
| The development account could reach the release key through the working copy and through the owner's token | Owner actions: retire the working copy once the drill has proven the backup, and give agents a credential that cannot approve or administer; until then, no install or build on that account; the owner's checks before approval (§4, §8) |
| Nothing enforced one certificate across releases | The release guard compares the README's fingerprint with the variable and with every published release (§2) |
| The APK guard checked the bundle's name only and missed extra `llama.rn` libraries and localized labels | Bundle content, library, and label checks (§2) |
| A tag could replace a short branch name such as `origin/app` | Full ref names in commands (§1, §2) |
| The store purchases row hid the purchase check at each start | Recorded, and listed in the privacy notice (§3) |
| Outbound identities beyond the Hugging Face User-Agent, and upstream's in-app artwork | Listed; decided at the brand gate (§3) |
| The retry rule contradicted the release procedure | A retry without a change to the tagged commit is allowed, with a new approval (§4) |
