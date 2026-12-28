# Maintaining the fork

Procedures for keeping PhoneAgent in sync with PocketPal AI and releasing it. Agent rules are in `fork/AGENTS.md`; the design is `fork/docs/specs/2026-12-27-fork-foundation-design.md`.

In the commands below, `$bash` is Git Bash, as the [Windows setup](building.md#windows-setup) sets it. Run that setup first.

## Sync with upstream

The upstream watch (`.github/workflows/fork-upstream-watch.yml`) runs every Monday and opens or updates one issue labeled `upstream-sync` when upstream `main` is ahead of the fork's `main`. Every sync goes through a `sync/<upstream-version>` branch, because most syncs need fork changes that must never land on `main`.

1. Check the incoming workflows:

   ```powershell
   git fetch upstream
   git fetch origin
   git diff --name-status origin/main upstream/main -- .github/workflows/
   ```

   Read every added or changed workflow and its `on:` triggers. A new workflow is safe to bring in only when its triggers are `workflow_dispatch`, or `push` and `pull_request` limited to `main`: those never fire on fork branches. For any other trigger (another branch filter, no branch filter, `schedule`, `pull_request_target`, `issues`, and so on), stop and ask the owner before step 2.
2. Update the fork's `main` with Actions off, so that no upstream workflow runs on the push that `gh repo sync` makes. The sync runs only after GitHub confirms that Actions are off. Never pass `--force`:

   ```powershell
   gh api -X PUT repos/utkarshq/phoneagent/actions/permissions -F enabled=false
   if ($LASTEXITCODE -ne 0) { throw 'Turning Actions off failed; nothing was synced' }
   $enabled = gh api repos/utkarshq/phoneagent/actions/permissions --jq .enabled
   if ($LASTEXITCODE -ne 0 -or $enabled -ne 'false') { throw "Actions are not off (enabled: $enabled); nothing was synced" }
   gh repo sync utkarshq/phoneagent --branch main
   if ($LASTEXITCODE -ne 0) { throw 'gh repo sync failed, and Actions are still off' }
   ```

   If the block stops, Actions may be off. A stop before `gh repo sync` leaves `main` unchanged; after a failed `gh repo sync`, step 3 shows whether `main` changed, and if it did, continue with step 3. Otherwise fix the cause and run the block again, or, if you give up on the sync, turn Actions back on with the command in step 4.

3. `git fetch origin`, then `git rev-parse origin/main upstream/main`. The two hashes must be equal; `gh repo sync` does not update local refs.
4. [Check the upstream workflows](#check-the-upstream-workflows). Only when that check passes, turn Actions on: `gh api -X PUT repos/utkarshq/phoneagent/actions/permissions -F enabled=true -f allowed_actions=all`. Events from while Actions were off never run.
5. Read upstream's version and create the sync branch:

   ```powershell
   git show origin/main:android/app/build.gradle | Select-String 'versionCode|versionName'
   git switch -c sync/<versionName> origin/app
   git merge --no-ff origin/main -m "Merge upstream <versionName> into app"
   ```

   If upstream's version did not change since the last sync, name the branch `sync/<versionName>-<yyyymmdd>`.
6. Resolve conflicts, then adapt the fork:
   - If upstream changed its version, set `upstreamVersionName` and `upstreamVersionCode` in `fork/version.properties`, reset `forkRevision` to `1`, and add a `## <upstreamVersionName>-fork.1` section at the top of `fork/CHANGELOG.md` with at least `- Based on PocketPal AI <upstreamVersionName>.` Gradle fails until the versions match, and the fork tests fail without a non-empty section for the current version.
   - Install: on Windows, the [Windows install](building.md#install); elsewhere `corepack yarn install --frozen-lockfile --non-interactive`. If the patch guard fails, [refresh the fork patch](#refresh-the-fork-patch).
   - Run `node fork/scripts/check-brand.mjs` and update `fork/brand/strings.json` or `fork/brand/code.json` for each finding: the new English text, a new count, or a new `rename`, `rewrite`, or `keep` entry.
   - Commit, then run `node fork/scripts/check-delta.mjs` and update `fork/DELTA.md`, listing each new upstream workflow under `## Disabled upstream workflows`.
   - If the merge changed a file named in the last column of [Upstream services in fork builds](#upstream-services-in-fork-builds), recheck that row and run the emulator smoke test with `-CheckServices` ([device-testing.md](device-testing.md#emulator-smoke-test)).
   - Run `corepack yarn lint`, `corepack yarn typecheck`, `corepack yarn test`, and `node fork/scripts/test.mjs`.
7. Push the branch and open a pull request into `app` whose body says `Closes #<issue number>`. CI runs `checks` and always builds the APK for `sync/*` branches.
8. Merge with `gh pr merge <number> --repo utkarshq/phoneagent --merge --delete-branch`. Never squash. Then [check the upstream workflows](#check-the-upstream-workflows) again: a new workflow registers once it reaches `app`, the default branch, and must be disabled before anything else happens. [Release](#release) if wanted.

### Check the upstream workflows

```powershell
gh api repos/utkarshq/phoneagent/actions/workflows --jq '.workflows[] | [.path, .state] | @tsv'
git ls-tree --name-only origin/main .github/workflows/
```

Every upstream workflow, that is every file in the second list, must appear in the first list in a `disabled_` state. Disable each one that shows `active` with `gh workflow disable <file name> --repo utkarshq/phoneagent`, then list again. A workflow that GitHub has not listed yet cannot be disabled; that is acceptable only for a new workflow whose triggers step 1 found safe, and step 8 disables it. In any other case, leave Actions off and ask the owner.

## Refresh the fork patch

`fork/patches/llama.rn+<version>.patch` carries the Loyal runtime patch for the `llama.rn` version in upstream's lockfile. When upstream moves to another `llama.rn` version, the install fails with a message that names the patch, its version, the installed version, and this section. Port the patch on the sync branch:

1. Move the old patch out of `fork/patches/`, then install: on Windows, the [Windows install](building.md#install); elsewhere, `corepack yarn install --frozen-lockfile --non-interactive`. Upstream's patches apply; the fork postinstall then fails because the `explicit-post` marker is missing, which is expected here, so on Windows the install ends with `postinstall failed with exit code 1`.

   ```powershell
   New-Item -ItemType Directory -Force fork/generated | Out-Null
   Move-Item (Get-ChildItem fork/patches -Filter 'llama.rn+*.patch').FullName fork/generated/old-fork.patch
   ```

2. Apply the old patch to the new sources from the repository root, then check that no hunk failed:

   ```powershell
   & $bash -c 'patch -p1 --forward --fuzz=3 -i fork/generated/old-fork.patch'
   ```

   Port failed hunks by hand from the `.rej` files. The original change is `runtime/llama-cpp-explicit-post.patch` in [LoyalAI/loyal-6gb at commit 5a1e0aad](https://huggingface.co/LoyalAI/loyal-6gb/blob/5a1e0aadca6e25468146e0ef18e1f191102de693/runtime/llama-cpp-explicit-post.patch); keep only its changes to `src/llama-context.cpp`, `src/llama-graph.cpp`, `src/llama-model.cpp`, and `src/llama-model.h`. Delete the `.orig` and `.rej` files and `fork/generated/old-fork.patch` afterwards.
3. Let patch-package write the new patch, then inspect it before it goes into `fork/patches/`. Patch-package runs `yarn` to download a clean copy of `llama.rn`, so put Corepack's shims on `PATH` first. It matches `--include` against paths with the platform's separator, so the pattern accepts both:

   ```powershell
   $shims = Join-Path $env:TEMP 'opencode\corepack-shims'
   New-Item -ItemType Directory -Force $shims | Out-Null
   corepack enable --install-directory $shims
   $env:Path = "$shims;$env:Path"
   node node_modules/patch-package/index.js llama.rn --patch-dir fork/generated/patch-refresh --include 'vendor[\\/]llama\.cpp[\\/]src[\\/]llama-(context\.cpp|graph\.cpp|model\.cpp|model\.h)$'
   $new = Get-ChildItem fork/generated/patch-refresh -Filter 'llama.rn+*.patch'
   $new.Name
   Select-String -Path $new.FullName -Pattern '^diff --git' | ForEach-Object Line
   (Get-FileHash $new.FullName -Algorithm SHA256).Hash.ToLower()
   ```

   Expected: one file named for the installed `llama.rn` version, and exactly four `diff --git` lines, for `llama-context.cpp`, `llama-graph.cpp`, `llama-model.cpp`, and `llama-model.h`. Read the patch and record its hash in the pull request; then `Move-Item $new.FullName fork/patches/`.
4. Prove the new patch from a clean `llama.rn`: delete `node_modules/llama.rn`, then install with `--check-files` added to the install command (on Windows, to the first line of the [Windows install](building.md#install)), and run:

   ```powershell
   node fork/scripts/postinstall.mjs
   node fork/scripts/test.mjs
   ```

   Expected: both postinstall runs end with `the explicit-post marker is present`, and the patch tests pass: the patch has LF line endings, touches exactly the four files, and does not overlap upstream's patch.
5. Update the `llama.rn` version and the patch file name in `fork/licenses/20-loyal-runtime-patch.md` and `fork/NOTICE.md`.
6. The sync pull request's `apk` job proves that the built libraries carry the marker.

## Release

Releases stay prereleases until the [brand gate](#brand-gate) passes. Only the owner approves `release` deployments; agents never do.

### Prepare a release

1. Increment `forkRevision` in `fork/version.properties`, unless a sync just reset it to `1`.
2. Write the release's bullets in the `## <versionName>` section at the top of `fork/CHANGELOG.md`. After a sync that reset `forkRevision`, the sync already added that section: add the bullets there. Otherwise add the section. A version has exactly one section; the release tests fail on a second one. The release notes are that section plus a standard footer.
3. Land both through a pull request, then wait until the `checks` run for the merge succeeds:

   ```powershell
   gh run list --repo utkarshq/phoneagent --workflow fork-checks.yml --branch app --event push --limit 1 --json headSha,conclusion
   git fetch origin --tags
   git rev-parse origin/app
   ```

   `headSha` must equal `origin/app`, and `conclusion` must be `success`.

### Tag

Check first:

```powershell
$cert = gh variable get RELEASE_CERT_SHA256 --repo utkarshq/phoneagent
node fork/scripts/check-release.mjs --tag v<versionName> --commit origin/app --cert-sha256 $cert --notes-out "$env:TEMP\opencode\release-notes.md"
"release guard exit code: $LASTEXITCODE"
Get-Content "$env:TEMP\opencode\release-notes.md"
```

The pre-tag check applies the rules of the `release-check` job. Continue only if the exit code is `0` and the notes read right: tags matching `v*` can never be moved or deleted. Then tag and push:

```powershell
git tag -a v<versionName> -m "PhoneAgent <versionName>" origin/app
git push origin v<versionName>
```

### Approve and publish

The tag starts `fork-apk.yml`: `apk` builds the APK in 45–60 minutes, `release-check` validates the tag, and `release` waits for approval. Tag runs share one concurrency group, so a second tag's run waits until the first finishes.

1. Find the run for this tag and commit, then open it:

   ```powershell
   $sha = git rev-list -n 1 v<versionName>
   $run = ((gh run list --repo utkarshq/phoneagent --workflow fork-apk.yml --event push --limit 20 --json databaseId,headBranch,headSha | Out-String | ConvertFrom-Json) | Where-Object { $_.headBranch -eq 'v<versionName>' -and $_.headSha -eq $sha } | Select-Object -First 1).databaseId
   "https://github.com/utkarshq/phoneagent/actions/runs/$run"
   ```

2. Once `apk` and `release-check` have succeeded, the owner reads the `phoneagent-release-notes` artifact, chooses **Review deployments**, selects `release`, and approves.
3. `release` first checks that no release was published since `release-check` ran and that the notes name the current `RELEASE_CERT_SHA256`. Then it checks the unsigned APK, signs it, checks the certificate against `RELEASE_CERT_SHA256`, and publishes a prerelease with `phoneagent-<versionName>-arm64-v8a.apk` and `SHA256SUMS.txt`, whose notes are the artifact the owner read.

### Check a published release

```powershell
$dir = (Join-Path $env:TEMP 'opencode\release-check') -replace '\\', '/'
gh release download v<versionName> --repo utkarshq/phoneagent -D $dir --clobber
Push-Location $dir
& $bash -c 'sha256sum -c SHA256SUMS.txt'
Pop-Location
& $bash fork/scripts/verify-apk.sh --apk "$dir/phoneagent-<versionName>-arm64-v8a.apk" --version-name <versionName> --version-code <versionCode> --cert-sha256 (gh variable get RELEASE_CERT_SHA256 --repo utkarshq/phoneagent)
```

Expected: `OK` and `APK guard passed`. Then run the [emulator smoke test](device-testing.md#emulator-smoke-test) on the downloaded APK.

### When a release fails

Tags are immutable, so a failed release never reuses its tag. First, look at what the failed run left:

```powershell
gh release view v<versionName> --repo utkarshq/phoneagent --json isDraft,isPrerelease,assets --jq '{isDraft, isPrerelease, assets: [.assets[].name]}'
```

- `release not found`: the run published nothing.
- `isDraft` true: publishing stopped part-way, and only maintainers can see a draft. Delete it with `gh release delete v<versionName> --repo utkarshq/phoneagent --yes`, which keeps the tag, then continue below.
- `isDraft` false with both assets: [check the published release](#check-a-published-release). If `sha256sum -c` and the APK guard with the certificate pass, the release is complete: keep it and re-run nothing. If a check fails, stop and ask the owner.
- `isDraft` false with an asset missing: a public release is incomplete. Stop and ask the owner.

Never delete or edit a published release on your own; only the owner decides what happens to one.

Then, by cause:

- A transient failure, such as a network error, or a wrong secret that you have fixed: choose **Re-run failed jobs** on the run, and the owner approves again.
- A wrong `RELEASE_CERT_SHA256`: fix the variable, then choose **Re-run all jobs**. The notes from `release-check` carry the old fingerprint, so a re-run of only `release` stops with "The notes from release-check name certificate".
- `release` stopped with "The published releases changed after release-check ran": another release was published in between. Choose **Re-run all jobs**, which builds the APK again and checks the tag against the current releases.
- A run canceled because a newer tag's run replaced it in the queue: choose **Re-run all jobs** once the queue is free.
- Any other failure: fix the cause through a pull request, increment `forkRevision`, add a `fork/CHANGELOG.md` section, and tag the new version. The failed tag stays without a release, and the release guard ignores it.

### Rehearse signing locally

Only the `release` job signs with the real key. To test changes to `fork/scripts/sign-apk.sh` or `fork/scripts/verify-apk.sh`, sign any unsigned APK from CI with a throwaway key that uses the release alias:

```powershell
$work = (Join-Path $env:TEMP 'opencode\sign-rehearsal') -replace '\\', '/'
New-Item -ItemType Directory -Force $work | Out-Null
gh run download <run ID> --repo utkarshq/phoneagent -n phoneagent-unsigned-apk -D $work
$env:RELEASE_KEYSTORE_PASSWORD = 'throwaway-rehearsal-key'
& "$env:JAVA_HOME\bin\keytool.exe" -genkeypair -keystore "$work/throwaway.p12" -storetype PKCS12 -alias phoneagent -keyalg RSA -keysize 2048 -validity 2 -dname CN=phoneagent-rehearsal -storepass:env RELEASE_KEYSTORE_PASSWORD
& "$env:JAVA_HOME\bin\keytool.exe" -exportcert -keystore "$work/throwaway.p12" -storetype PKCS12 -alias phoneagent -storepass:env RELEASE_KEYSTORE_PASSWORD -file "$work/throwaway.der"
$cert = (Get-FileHash "$work/throwaway.der" -Algorithm SHA256).Hash.ToLowerInvariant()
& $bash fork/scripts/sign-apk.sh --in "$work/app-prod-release-unsigned.apk" --out "$work/signed.apk" --keystore "$work/throwaway.p12"
& $bash fork/scripts/verify-apk.sh --apk "$work/signed.apk" --version-name <versionName> --version-code <versionCode> --cert-sha256 $cert
Remove-Item Env:\RELEASE_KEYSTORE_PASSWORD
```

## Key backup drill

The release key exists in three places:

| Copy | Where | Survives loss of the build PC |
|---|---|---|
| Owner's backup | A password manager entry with `phoneagent-release.p12` attached, and its password | Yes |
| Working copy | `%LOCALAPPDATA%\phoneagent\release\`: the keystore, and `password.dpapi`, which only this Windows user can decrypt | No |
| CI copy | The `release` environment's secrets `RELEASE_KEYSTORE_B64` and `RELEASE_KEYSTORE_PASSWORD`, which GitHub never shows again | No |

Create the backup once. The owner does this alone, at the build PC's own screen, never through an agent, a remote session, or a screen share, and never while anything records the screen, such as a screen recorder or Windows Recall, because the password signs every release. Attach `%LOCALAPPDATA%\phoneagent\release\phoneagent-release.p12` to a password manager entry. Then show the password in a window; this block never writes it to the terminal, the clipboard, or a file:

```powershell
Add-Type -AssemblyName System.Security, PresentationFramework
$bytes = [IO.File]::ReadAllBytes("$env:LOCALAPPDATA\phoneagent\release\password.dpapi")
$password = [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect($bytes, $null, 'CurrentUser'))
[void][Windows.MessageBox]::Show(($password -replace '(.{4})(?!$)', '$1 '), 'PhoneAgent release password')
Remove-Variable password, bytes
```

The window shows the 32 characters in groups of four. Type them into the password manager entry without the spaces, then close the window. The password leaves out `I`, `O`, `l`, `0`, and `1`, which are easy to misread, and the drill below shows whether you typed it correctly. Do not copy it from the window: Ctrl+C there puts the password on the clipboard, which Windows can keep in its history and sync to your other devices.

Then run the drill right away to prove the backup, again before the first stable release, and once a year after that:

1. Save the keystore from the backup to a temporary folder.
2. With JDK 17 in `JAVA_HOME`, run `powershell -NoProfile -File fork/scripts/key-restore-check.ps1 -Keystore <saved keystore>` and type the password from the backup when asked.
3. Expected: `Key backup check passed.` The script compared the certificate with `RELEASE_CERT_SHA256`, then signed and verified a throwaway JAR, which proves that the private key works.
4. Delete the temporary copy.

If every copy is lost, there is no recovery: Android installs updates only when they are signed with the same key. A new key needs a new `RELEASE_CERT_SHA256`, new environment secrets, and a new fingerprint in `.github/README.md`, and every user must uninstall PhoneAgent, which deletes its data, before installing a build signed with it.

## Brand gate

Before the first stable (non-prerelease) release:

1. Choose the final name and icon. Search app stores, GitHub, and trademark registers for AI apps with the same or a similar name.
2. Update `displayName` in `fork/brand/brand.json`, `app_name` in `fork/android/res/values/strings.xml`, the icon in `fork/android/res/drawable/` and `fork/android/res/values/ic_launcher_background.xml`, and `.github/README.md`. Run the brand and bundle guards.
3. Rename the repository with `gh repo rename <new name> --repo utkarshq/phoneagent`; GitHub redirects the old URL. Update the URLs in `fork/brand/brand.json` and every `utkarshq/phoneagent` in `fork/` and `.github/`. The package ID `io.github.utkarshq.phoneagent` never changes.
4. The owner completes the [key backup drill](#key-backup-drill).
5. Decide whether the Hugging Face User-Agent should still say PocketPal ([services table](#upstream-services-in-fork-builds)).
6. Remove `--prerelease` from the `release` job in `.github/workflows/fork-apk.yml`.

## Contribute a hook upstream

Hooks marked "Yes" in `fork/DELTA.md` are worth offering to PocketPal AI.

1. Sync `main`, then `git switch -c upstream/<slug> origin/main`. Make one logical change and follow the root `AGENTS.md`: `corepack yarn lint`, `corepack yarn typecheck`, and `corepack yarn test` pass, and the pull request says how the change was verified.
2. Push the branch to this repository. The owner approves before anyone opens the pull request against `a-ghorbani/pocketpal-ai`.
3. After upstream merges it and the fork syncs, the file no longer differs from upstream. Delete the hook's row from `fork/DELTA.md` in that sync pull request; the delta guard then passes.

## Re-enable the upstream watch

GitHub disables scheduled workflows in public repositories after 60 days without activity. `gh workflow list --all --repo utkarshq/phoneagent` then shows `disabled_inactivity` for `Fork upstream watch`. Re-enable it and run it once:

```powershell
gh workflow enable fork-upstream-watch.yml --repo utkarshq/phoneagent
gh workflow run fork-upstream-watch.yml --repo utkarshq/phoneagent --ref app
```

## Google Services fallback

`fork/android/app.gradle` sets the Google Services plugin's `missingGoogleServicesStrategy` to `IGNORE`, so builds pass without `google-services.json`. If a plugin update removes that setting, Gradle stops with an error that points here. Then:

1. In `android/app/build.gradle`, wrap upstream's `apply plugin: "com.google.gms.google-services"` line:

   ```groovy
   if (file("google-services.json").exists()) {
       apply plugin: "com.google.gms.google-services"
   }
   ```

2. Remove the `googleServices` lines from `fork/android/app.gradle`.
3. Describe both changes in the `android/app/build.gradle` row of `fork/DELTA.md`.

## Upstream services in fork builds

Fork builds ship without `google-services.json`, PalsHub keys, or store configuration, and never set `PLUS_STORE_GATE`. This table records what each upstream service does in a fork build and which code decides it. After a sync that changes a file in the last column, recheck the row and run the emulator smoke test with `-CheckServices` (`fork/docs/device-testing.md`).

| Service | Fork behavior | Decided by |
|---|---|---|
| Firebase and App Check | Firebase has no default app. The App Check native package is left out at startup, so the app starts instead of crashing | `MainApplication.kt` hook; `missingGoogleServicesStrategy` in `fork/android/app.gradle` |
| Benchmark sharing | Shows "App verification failed. Benchmark sharing is only available for official builds from Google Play Store." Nothing is uploaded | `src/api/benchmark.ts`; `src/screens/BenchmarkScreen/BenchmarkScreen.tsx` |
| Feedback | Shows an alert with the App Check error for feedback. Nothing is sent | `submitFeedback` in `src/api/feedback.ts`; `src/screens/AboutScreen/AboutScreen.tsx` |
| Model load error reports | Shows the sheet's error alert. Nothing is sent | `submitModelLoadErrorReport` in `src/api/feedback.ts`; `src/components/ModelErrorReportSheet/ModelErrorReportSheet.tsx` |
| Content reports | Shows the sheet's error alert. Nothing is sent | `submitContentReport` in `src/api/feedback.ts`; `src/components/ContentReportSheet/ContentReportSheet.tsx` |
| PalsHub | Hub listings stay empty without an error state; sign-in cannot work because the API base URL and Supabase keys are unset | `src/services/palshub/apiBase.ts`, `supabase.ts`, `AuthService.ts`; `searchPalsHubPals` in `src/store/PalStore.ts` |
| PocketPal Plus | Plus features are unlocked, as in upstream source builds; the Plus screen and drawer item never appear | `isPlusAvailable()` and `isPlusUnlocked()` in `src/services/plus/gate.ts` |
| Store purchases | Unavailable: fork builds are not store builds | `isStoreBuild()` in `src/services/plus/gate.ts` |
| Device rules | Online, the app downloads the device rules PocketPal AI publishes, from cdn.jsdelivr.net; offline it uses the bundled rules | `src/services/deviceRules/rules.ts` and `rulesUrls.ts` |
| Hugging Face | Model search and downloads work; the User-Agent still says PocketPal | `src/utils/hfUserAgent.ts` (a `keep` entry in `fork/brand/code.json`) |
| Privacy policy and terms links | Point to `fork/docs/privacy.md` and `LICENSE` in this repository | `fork/brand/code.json` |
| `pocketpal://hub` links | PhoneAgent and PocketPal AI both claim them when both are installed; Android asks which app opens the link | `android/app/src/main/AndroidManifest.xml` |

Offline, the four reporting features show their no-connection error before they reach App Check.

Accepted for sub-project A: the store wording in the App Check errors, the empty PalsHub listings, the Hugging Face User-Agent (revisit at the brand gate), and the shared deep link.
