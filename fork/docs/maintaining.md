# Maintaining the fork

Procedures for keeping Boron in sync with PocketPal AI and releasing it. Agent rules are in `fork/AGENTS.md`; the design is `fork/docs/specs/2026-12-27-fork-foundation-design.md`.

In the commands below, `$bash` is Git Bash, as the [Windows setup](building.md#windows-setup) sets it. Run that setup first.

## Sync with upstream

The upstream watch (`.github/workflows/fork-upstream-watch.yml`) runs every Monday and opens or updates one issue labeled `upstream-sync` when upstream `main` is ahead of the fork's `main`. Every sync goes through a `sync/<upstream-version>` branch, because most syncs need fork changes that must never land on `main`.

The watch's issue is a reminder, not evidence. Until PA-FND-016 reworks the watch, the issue can mix two upstream revisions, miss a workflow that was renamed, and be an issue that someone else opened. Read upstream yourself, as step 1 does.

Commands that read a branch use its full ref name, because a tag or a local branch named like the short form would replace it. Step 1 pins the commits, and every later command uses `$main`, `$up`, and `$app` instead of a branch name. Steps 2 and 4 are the owner's: turning Actions off and on needs Administration write, which the credential for agents is not to have ([Retire the working copy](#retire-the-working-copy)).

1. Fetch both remotes, pin the commits, and check the incoming workflows. The `upstream` remote is part of the [requirements](building.md#requirements).

   ```powershell
   git fetch upstream
   if ($LASTEXITCODE -ne 0) { throw 'git fetch upstream failed' }
   git fetch origin
   if ($LASTEXITCODE -ne 0) { throw 'git fetch origin failed' }
   $main = git rev-parse --verify 'refs/remotes/origin/main^{commit}'
   $up = git rev-parse --verify 'refs/remotes/upstream/main^{commit}'
   $app = git rev-parse --verify 'refs/remotes/origin/app^{commit}'
   if (-not ($main -and $up -and $app)) { throw 'A branch did not resolve to a commit' }
   git diff --name-status $main $up -- .github/workflows/
   if ($LASTEXITCODE -ne 0) { throw 'git diff failed' }
   ```

   Read every added or changed workflow and its `on:` triggers, and tell the owner about each new one. No trigger list makes a workflow safe by itself: a filter limited to `main` still fires on the sync push, and on any pull request that targets the fork's `main`. This procedure relies on Actions being off during the sync and on every upstream workflow being disabled. For `schedule`, `pull_request_target`, `issues`, and any `push` or `pull_request` trigger with no branch filter or with a filter that names another branch, stop and ask the owner before step 2.
2. The owner updates the fork's `main` with Actions off, so that no upstream workflow runs on the push that `gh repo sync` makes. The sync runs only after GitHub confirms that Actions are off. Never pass `--force`:

   ```powershell
   gh api -X PUT repos/utkarshq/boron/actions/permissions -F enabled=false
   if ($LASTEXITCODE -ne 0) { throw 'Turning Actions off failed; nothing was synced' }
   $enabled = gh api repos/utkarshq/boron/actions/permissions --jq .enabled
   if ($LASTEXITCODE -ne 0 -or $enabled -ne 'false') { throw "Actions are not off (enabled: $enabled); nothing was synced" }
   gh repo sync utkarshq/boron --branch main
   if ($LASTEXITCODE -ne 0) { throw 'gh repo sync failed, and Actions are still off' }
   ```

   If the block stops, Actions may be off. A stop before `gh repo sync` leaves `main` unchanged; after a failed `gh repo sync`, step 3 shows whether `main` changed, and if it did, continue with step 3. Otherwise fix the cause and run the block again, or, if you give up on the sync, turn Actions back on with the command in step 4.

3. Fetch again and compare with the commit that step 1 inspected:

   ```powershell
   git fetch origin
   if ($LASTEXITCODE -ne 0) { throw 'git fetch origin failed' }
   $now = git rev-parse --verify 'refs/remotes/origin/main^{commit}'
   if ($LASTEXITCODE -ne 0) { throw 'The fork''s main did not resolve to a commit' }
   if ($now -ne $up) { throw "Upstream moved: the fork's main is $now, but step 1 inspected $up" }
   ```

   The two must be equal: `gh repo sync` does not update local refs. Read what the block throws. Only `Upstream moved`, which it throws after both commits resolved and differ, leads to the recovery below. For any other throw, such as a failed fetch or a commit that did not resolve, fix the cause and run this step again. After `Upstream moved`, keep Actions off and keep the original `$up`. Inspect what came in since step 1; repeating step 1 would compare the new commit with itself:

   ```powershell
   git fetch upstream
   if ($LASTEXITCODE -ne 0) { throw 'git fetch upstream failed' }
   $upNow = git rev-parse --verify 'refs/remotes/upstream/main^{commit}'
   if ($LASTEXITCODE -ne 0) { throw 'Upstream''s main did not resolve to a commit' }
   if ($upNow -ne $now) { throw "Upstream's main is $upNow, not $now; run step 3 again" }
   git diff --name-status $up $now -- .github/workflows/
   if ($LASTEXITCODE -ne 0) { throw 'git diff failed' }
   ```

   Read the new workflows as in step 1, and only then set `$up = $now`.
4. The owner runs the [check of the upstream workflows](#check-the-upstream-workflows). Only when it passes, the owner turns Actions on: `gh api -X PUT repos/utkarshq/boron/actions/permissions -F enabled=true -f allowed_actions=all`. Events from while Actions were off never run. Run the check again right after.
5. Read upstream's version and create the sync branch from the commits that steps 1 and 3 pinned:

   ```powershell
   git show "${up}:android/app/build.gradle" | Select-String 'versionCode|versionName'
   git switch -c sync/<versionName> $app
   git merge --no-ff $up -m "Merge upstream <versionName> into app"
   ```

   If upstream's version did not change since the last sync, name the branch `sync/<versionName>-<yyyymmdd>`.
6. Resolve conflicts, then adapt the fork:
   - If upstream changed its version, set `upstreamVersionName` and `upstreamVersionCode` in `fork/version.properties`, reset `forkRevision` to `1`, and add a `## <upstreamVersionName>-fork.1` section at the top of `fork/CHANGELOG.md` with at least `- Based on PocketPal AI <upstreamVersionName>.` Gradle fails until the versions match, and the fork tests fail without a non-empty section for the current version.
   - Install: on Windows, the [Windows install](building.md#install); elsewhere `corepack yarn install --frozen-lockfile --non-interactive`. If the patch guard fails, [refresh the fork patch](#refresh-the-fork-patch). Until the owner has retired the working copy of the release key and removed their own credential from the development account, no install and no Gradle or Metro build runs there: use another account, or let CI do it ([Retire the working copy](#retire-the-working-copy) states the rule).
   - Run `node fork/scripts/check-brand.mjs` and update `fork/brand/strings.json` or `fork/brand/code.json` for each finding: the new English text, a new count, or a new `rename`, `rewrite`, or `keep` entry.
   - Commit, then run `node fork/scripts/check-delta.mjs` and update `fork/DELTA.md`, listing each new upstream workflow under `## Disabled upstream workflows`.
   - If the merge changed a file named in the last column of [Upstream services in fork builds](#upstream-services-in-fork-builds), recheck that row and run the emulator smoke test with `-CheckServices` ([device-testing.md](device-testing.md#emulator-smoke-test)).
   - Recheck the three resource names that the icon override relies on, in upstream's adaptive-icon files: `@color/ic_launcher_background`, `@drawable/ic_launcher_foreground`, and `@drawable/ic_launcher_monochrome`. If upstream renamed one, the icon override in `fork/android/` stops working.
   - Compare `buildToolsVersion`, `compileSdkVersion`, and `ndkVersion` in upstream's `android/build.gradle` with the toolchain check in `.github/workflows/fork-apk.yml`, and change the check when they differ: it copies upstream's versions.
   - Run `corepack yarn lint`, `corepack yarn typecheck`, `corepack yarn test`, and `node fork/scripts/test.mjs`. They use tools that the lockfile already installed, which that rule allows; nothing newly downloaded.
7. Push the branch and open a pull request into `app` whose body says `Closes #<issue number>`. CI runs `checks` and always builds the APK for `sync/*` branches.
8. Merge with `gh pr merge <number> --repo utkarshq/boron --merge --delete-branch`. Never squash. Then [check the upstream workflows](#check-the-upstream-workflows) a third time: a new workflow can register once it reaches `app`, the default branch, and every workflow must be disabled before anything else happens. [Release](#release) if wanted.

### Check the upstream workflows

The check runs three times in a sync: before Actions come back on (step 4), right after, and after step 8.

```powershell
if (-not $up) { throw 'Run step 1 first: $up is not set' }
$listed = @(gh api --paginate "repos/utkarshq/boron/actions/workflows?per_page=100" --jq '.workflows[] | [.path, .state] | @tsv')
if ($LASTEXITCODE -ne 0) { throw 'Listing the workflows failed' }
$entries = @($listed | ForEach-Object { $path, $state = $_ -split "`t", 2; [pscustomobject]@{ Path = $path; State = $state } })
$files = @(git ls-tree --name-only $up .github/workflows/)
if ($LASTEXITCODE -ne 0) { throw 'git ls-tree failed' }
if ($files.Count -eq 0) { throw 'The list of upstream workflows is empty' }
$problems = @(foreach ($file in $files) {
  $match = @($entries | Where-Object { $_.Path -ceq $file })
  if ($match.Count -ne 1) { "${file}: listed $($match.Count) times" }
  elseif ($match[0].State -cnotlike 'disabled_*') { "${file}: $($match[0].State)" }
})
if ($problems.Count -gt 0) { $problems; throw 'An upstream workflow is missing, listed more than once, or not disabled' }
'Every upstream workflow is listed once and disabled.'
```

`--paginate` reads every page; the default is one page of 30. Every upstream workflow, that is every file that `git ls-tree` lists, must appear in the GitHub list exactly once, with a state that starts with `disabled_`, also when an earlier run of the check showed it disabled. Paths and states are compared as written, case included, and a file name is never a pattern. The block throws, after printing each problem, instead of printing a list. Disable each workflow that shows `active` with `gh workflow disable <file name> --repo utkarshq/boron`, then run the block again.

A workflow that the GitHub list does not show, or that is not `disabled_` after the second run, stops the sync with Actions off, and the owner decides how to go on. Leaving Actions off is no way through, because the pull request into `app` needs the `checks` and `apk` runs. GitHub can run a workflow on a push before the workflow reaches the default branch, so an unlisted workflow can run on the sync branch. If the check finds such a workflow after Actions are back on, the owner turns Actions off again with `gh api -X PUT repos/utkarshq/boron/actions/permissions -F enabled=false`, and the sync stops there.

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

1. Increment `forkRevision` in `fork/version.properties` only if the current version already has a tag. A sync that reset it to `1`, and a version that was never tagged, keep their value. To see whether the version has a tag, run the command below: it throws if `git ls-remote` fails, because an empty answer from a failed command does not mean that the tag is absent.

   ```powershell
   $tagged = git ls-remote --tags origin 'refs/tags/v<versionName>'
   if ($LASTEXITCODE -ne 0) { throw 'git ls-remote failed' }
   if ($tagged) { 'The version already has a tag: increment forkRevision' } else { 'No tag: keep forkRevision' }
   ```

2. Write the release's bullets in the `## <versionName>` section at the top of `fork/CHANGELOG.md`. If the section exists, add the bullets there: a sync, or an earlier preparation, may have added it. Otherwise add the section. Move the bullets under `## Unreleased` into that section and remove the `## Unreleased` heading. A version has exactly one section; the release tests fail on a second one. The release notes are that section plus a standard footer.
3. Land both through a pull request. Then pin the commit that everything below uses, once, from that pull request's merge commit. A later merge into `app` does not change it, and the release guard still checks that the commit lies on the first-parent history of `app`:

   ```powershell
   $sha = gh pr view <number> --repo utkarshq/boron --json mergeCommit --jq .mergeCommit.oid
   if ($LASTEXITCODE -ne 0) { throw 'gh pr view failed' }
   if ($sha -notmatch '^[0-9a-f]{40}$') { throw "The pull request has no merge commit: '$sha'" }
   git fetch origin --tags
   if ($LASTEXITCODE -ne 0) { throw 'git fetch failed' }
   git rev-parse --verify --quiet "$sha^{commit}"
   if ($LASTEXITCODE -ne 0) { throw 'The merge commit is not in the local repository after the fetch' }
   ```

   Check that the `checks` run for the push of `$sha` succeeded. If it is still running, wait and run only this block again; it fetches and pins nothing, so a newer merge cannot replace `$sha`. Windows PowerShell 5.1 sends a top-level JSON array down the pipeline as one object, so the block deserializes first and filters afterwards:

   ```powershell
   $raw = gh run list --repo utkarshq/boron --workflow fork-checks.yml --branch app --event push --commit $sha --limit 5 --json status,conclusion,headSha
   if ($LASTEXITCODE -ne 0) { throw 'gh run list failed' }
   $rows = $raw | ConvertFrom-Json
   $runs = @($rows | Where-Object { $_.headSha -ceq $sha })
   if ($runs.Count -ne 1) { throw "Expected one checks run for $sha, found $($runs.Count)" }
   if ($runs[0].status -cne 'completed') { "The checks run for $sha is $($runs[0].status): wait" }
   elseif ($runs[0].conclusion -cne 'success') { throw "The checks run for $sha ended with $($runs[0].conclusion)" }
   else { "The checks run for $sha succeeded" }
   ```

   `$sha` is the only commit this release uses: never name a branch again, and never pin a second time.

### Tag

A tag matching `v*` can never be moved or deleted, so every check comes before the tag. Until the owner has given agents a credential that cannot approve a deployment or change what protects the key, agents create no tag: the owner tags. Use the `$sha` from step 3 of [Prepare a release](#prepare-a-release). If your session lost it, run the first block of that step again: it reads the same value from the same pull request, and a later merge into `app` does not change it.

1. The tag exists neither locally nor on GitHub. This block throws if either lookup fails or finds the tag:

   ```powershell
   $local = git rev-parse --verify --quiet 'refs/tags/v<versionName>'
   if ($LASTEXITCODE -notin 0, 1) { throw 'git rev-parse failed' }
   $remote = git ls-remote --tags origin 'refs/tags/v<versionName>'
   if ($LASTEXITCODE -ne 0) { throw 'git ls-remote failed' }
   if ($local -or $remote) { throw 'The tag already exists' }
   ```

2. Check out `$sha` in a new detached worktree, so that the reviewed release guard runs, and run the rest from there:

   ```powershell
   $work = Join-Path $env:TEMP "opencode\release-$(Get-Date -Format yyyyMMdd-HHmmss)"
   git worktree add --detach $work $sha
   if ($LASTEXITCODE -ne 0) { throw 'git worktree add failed' }
   Push-Location -LiteralPath $work -ErrorAction Stop
   if ((git rev-parse HEAD) -ne $sha) { throw 'The worktree is not at the pinned commit' }
   ```

3. The owner checks what protects the key. The owner runs this check: a credential without administration access does not get `can_admins_bypass` or `bypass_actors`, and a missing field fails the check. Each request has an exit check, and each rule has an assertion that throws:

   ```powershell
   function Get-Json([string] $Path) {
     $raw = gh api $Path
     if ($LASTEXITCODE -ne 0) { throw "gh api $Path failed" }
     $raw | ConvertFrom-Json
   }
   function Assert-That([bool] $Ok, [string] $Message) { if (-not $Ok) { throw "Settings check failed: $Message" } }
   $repo = 'repos/utkarshq/boron'
   $environment = Get-Json "$repo/environments/release"
   Assert-That ($environment.can_admins_bypass -eq $false) 'can_admins_bypass is not false'
   Assert-That (($environment.deployment_branch_policy.custom_branch_policies -eq $true) -and ($environment.deployment_branch_policy.protected_branches -eq $false)) 'the deployment branch policy is not custom'
   $review = @($environment.protection_rules | Where-Object { $_.type -ceq 'required_reviewers' })
   Assert-That (($review.Count -eq 1) -and ($review[0].prevent_self_review -eq $false) -and (@($review[0].reviewers).Count -eq 1) -and ($review[0].reviewers[0].reviewer.login -ceq 'utkarshq')) 'utkarshq is not the only required reviewer'
   Assert-That (@($environment.protection_rules | Where-Object { $_.type -ceq 'branch_policy' }).Count -eq 1) 'the branch_policy rule is missing'
   $policies = Get-Json "$repo/environments/release/deployment-branch-policies"
   Assert-That (($policies.total_count -eq 1) -and (@($policies.branch_policies).Count -eq 1) -and ($policies.branch_policies[0].name -ceq 'v*') -and ($policies.branch_policies[0].type -ceq 'tag')) 'the only deployment policy is not the tag pattern v*'
   $names = (@((Get-Json "$repo/environments/release/secrets").secrets.name) | Sort-Object) -join ','
   Assert-That ($names -ceq 'RELEASE_KEYSTORE_B64,RELEASE_KEYSTORE_PASSWORD') "the environment secrets are: $names"
   Assert-That ((Get-Json "$repo/actions/secrets").total_count -eq 0) 'a repository-level secret exists'
   $expected = @{
     'app' = @{ target = 'branch'; ref = 'refs/heads/app'; rules = 'deletion,non_fast_forward,pull_request,required_status_checks' }
     'main' = @{ target = 'branch'; ref = 'refs/heads/main'; rules = 'deletion,non_fast_forward' }
     'release-tags' = @{ target = 'tag'; ref = 'refs/tags/v*'; rules = 'deletion,non_fast_forward,update' }
   }
   function Get-Rule($ruleset, [string] $Type) { @($ruleset.rules | Where-Object { $_.type -ceq $Type }) }
   function Assert-Ruleset($ruleset) {
     $name = [string] $ruleset.name
     $want = $expected[$name]
     Assert-That ($null -ne $want) "unexpected ruleset $name"
     Assert-That ($ruleset.enforcement -ceq 'active') "$name is not active"
     Assert-That (($ruleset.PSObject.Properties.Name -ccontains 'bypass_actors') -and (@($ruleset.bypass_actors).Count -eq 0)) "$name has bypass actors, or the field is missing"
     $ref = $ruleset.conditions.ref_name
     Assert-That (($ruleset.target -ceq $want.target) -and (@($ref.include).Count -eq 1) -and ($ref.include[0] -ceq $want.ref)) "$name targets the wrong refs"
     Assert-That (@($ref.exclude).Count -eq 0) "$name excludes refs"
     Assert-That (((@($ruleset.rules.type) | Sort-Object) -join ',') -ceq $want.rules) "$name has other rules than $($want.rules)"
     if ($name -ceq 'app') {
       $pull = @(Get-Rule $ruleset 'pull_request')
       Assert-That (($pull.Count -eq 1) -and ((@($pull[0].parameters.allowed_merge_methods) -join ',') -ceq 'merge')) 'app allows other merge methods than merge'
       $status = @(Get-Rule $ruleset 'required_status_checks')
       Assert-That (($status.Count -eq 1) -and ($status[0].parameters.do_not_enforce_on_create -eq $false)) 'app does not enforce its status checks on create'
       $checks = @($status[0].parameters.required_status_checks)
       Assert-That ($checks.Count -eq 2) "app requires $($checks.Count) status checks, not 2"
       foreach ($context in 'checks', 'apk') {
         $found = @($checks | Where-Object { $_.context -ceq $context })
         Assert-That (($found.Count -eq 1) -and ($found[0].integration_id -eq 15368)) "app does not require $context exactly once from integration 15368"
       }
     }
     if ($name -ceq 'release-tags') {
       $update = @(Get-Rule $ruleset 'update')
       Assert-That (($update.Count -eq 1) -and ($update[0].parameters.update_allows_fetch_and_merge -eq $false)) 'release-tags lets an update fetch and merge'
     }
   }
   $ids = @(gh api --paginate "$repo/rulesets?per_page=100" --jq '.[].id')
   if ($LASTEXITCODE -ne 0) { throw 'Listing the rulesets failed' }
   Assert-That ($ids.Count -eq 3) "there are $($ids.Count) rulesets, not 3"
   $seen = @()
   foreach ($id in $ids) {
     $ruleset = Get-Json "$repo/rulesets/$id"
     Assert-Ruleset $ruleset
     $seen += $ruleset.name
   }
   Assert-That ((($seen | Sort-Object) -join ',') -ceq 'app,main,release-tags') 'the rulesets are not app, main, and release-tags'
   'Settings check passed.'
   ```

   Stop on any failure. This check does not show that agents lack an approving credential; that is an owner action ([Retire the working copy](#retire-the-working-copy)).
4. Run the release guard from the worktree, with the notes in a new folder. Reading the variable needs a credential that can read the repository's variables; being signed in to `gh` is not enough:

   ```powershell
   $cert = gh variable get RELEASE_CERT_SHA256 --repo utkarshq/boron
   if ($LASTEXITCODE -ne 0) { throw 'Reading RELEASE_CERT_SHA256 failed' }
   $notes = New-Item -ItemType Directory -Path (Join-Path $env:TEMP "opencode\release-notes-$(Get-Date -Format yyyyMMdd-HHmmss)")
   node fork/scripts/check-release.mjs --tag v<versionName> --commit $sha --cert-sha256 $cert --notes-out (Join-Path $notes.FullName 'release-notes.md')
   "release guard exit code: $LASTEXITCODE"
   Get-Content (Join-Path $notes.FullName 'release-notes.md')
   ```

   The guard applies the rules of the `release-check` job. Continue only after exit code `0` and `Release guard passed.`, and only if the notes read right.
5. Tag and push, with a check after each command:

   ```powershell
   git tag -a v<versionName> -m "Boron <versionName>" $sha
   if ($LASTEXITCODE -ne 0) { throw 'git tag failed' }
   git push origin refs/tags/v<versionName>
   if ($LASTEXITCODE -ne 0) { throw 'git push failed' }
   ```

6. The tag on GitHub points at `$sha`. This prints `$sha`, then the ref, and throws if it prints something else:

   ```powershell
   $peeled = git ls-remote --tags origin 'refs/tags/v<versionName>^{}'
   if ($LASTEXITCODE -ne 0) { throw 'git ls-remote failed' }
   $peeled
   if (-not ("$peeled".StartsWith($sha))) { throw 'The tag on GitHub does not point at the pinned commit' }
   Pop-Location
   git worktree remove $work
   ```

### Approve and publish

The tag starts `fork-apk.yml`: `apk` builds the APK in 45–60 minutes, `release-check` validates the tag, and `release` waits for approval. Tag runs share one concurrency group, so a second tag's run waits until the first finishes. A run that waits for approval holds the group too: before tagging again, the owner rejects the waiting deployment of an abandoned tag (**Review deployments**, select `release`, then **Reject**).

1. Find the run, and compare three commits with `$sha`, the merge commit that `checks` passed on. Keep `$sha`: do not read it again from the tag, because that would only show that the tag and the run agree with each other. If your session lost it, read it from the pull request as in [Tag](#tag). The local tag's commit, the remote tag's commit, and the run's commit must all equal `$sha`, and exactly one run must match:

   ```powershell
   $local = git rev-parse --verify 'refs/tags/v<versionName>^{commit}'
   if ($LASTEXITCODE -ne 0) { throw 'The local tag did not resolve to a commit' }
   $peeled = git ls-remote --tags origin 'refs/tags/v<versionName>^{}'
   if ($LASTEXITCODE -ne 0) { throw 'git ls-remote failed' }
   $remote = ("$peeled" -split '\s+')[0]
   $raw = gh run list --repo utkarshq/boron --workflow fork-apk.yml --event push --limit 20 --json databaseId,headBranch,headSha
   if ($LASTEXITCODE -ne 0) { throw 'gh run list failed' }
   $rows = $raw | ConvertFrom-Json
   $runs = @($rows | Where-Object { $_.headBranch -ceq 'v<versionName>' -and $_.headSha -ceq $sha })
   if (($local -cne $sha) -or ($remote -cne $sha) -or ($runs.Count -ne 1)) { throw "The local tag ($local), the remote tag ($remote), and the run's commit must equal $sha, with one matching run (found $($runs.Count))" }
   $run = $runs[0].databaseId
   if (($run -is [array]) -or (-not $run)) { throw 'The run ID is not a single value' }
   "https://github.com/utkarshq/boron/actions/runs/$run"
   ```

2. Once `apk` and `release-check` have succeeded, the owner checks two things before approving: the run's commit is `$sha`, and the fingerprint in the `phoneagent-release-notes` artifact equals the one in `.github/README.md`. The owner approves in the browser: **Review deployments**, select `release`, then **Approve and deploy**. Agents never approve; the credential that the owner is to give them cannot ([Retire the working copy](#retire-the-working-copy)).
3. `release-check` fails before any notes exist when the variable `RELEASE_CERT_SHA256` differs from the fingerprint in `.github/README.md` at the tag, or when the README at any other published release's tag shows another fingerprint. `release` then checks that no release was published since `release-check` ran and that the notes name the current `RELEASE_CERT_SHA256`. Then it checks the unsigned APK, signs it, checks the certificate against `RELEASE_CERT_SHA256`, and publishes a prerelease with `boron-<versionName>-arm64-v8a.apk` and `SHA256SUMS.txt`, whose notes are the artifact the owner read.

### Check a published release

Use a new folder for every attempt, and check the exit code of every native command. These commands apply to releases after the rename. For an earlier release, use its original APK filename and run both `verify-apk.sh` and `emulator-smoke.ps1` from a detached worktree of that release's tag: both scripts read `fork/brand/brand.json` beside them. Reading `RELEASE_CERT_SHA256` needs a credential that can read the repository's variables ([Tag](#tag) step 4):

```powershell
$dir = (Join-Path $env:TEMP "opencode\release-check-$(Get-Date -Format yyyyMMdd-HHmmss)") -replace '\\', '/'
New-Item -ItemType Directory -Path $dir -ErrorAction Stop | Out-Null
gh release download v<versionName> --repo utkarshq/boron -D $dir
if ($LASTEXITCODE -ne 0) { throw 'gh release download failed' }
Push-Location $dir
& $bash -c 'sha256sum -c SHA256SUMS.txt'
$sums = $LASTEXITCODE
Pop-Location
if ($sums -ne 0) { throw "sha256sum failed with exit code $sums" }
$cert = gh variable get RELEASE_CERT_SHA256 --repo utkarshq/boron
if ($LASTEXITCODE -ne 0) { throw 'Reading RELEASE_CERT_SHA256 failed' }
& $bash fork/scripts/verify-apk.sh --apk "$dir/boron-<versionName>-arm64-v8a.apk" --version-name <versionName> --version-code <versionCode> --cert-sha256 $cert
if ($LASTEXITCODE -ne 0) { throw "APK guard failed with exit code $LASTEXITCODE" }
```

Expected: `sha256sum -c` prints `boron-<versionName>-arm64-v8a.apk: OK`, then `APK guard passed`. Then run the [emulator smoke test](device-testing.md#emulator-smoke-test) on the downloaded APK. For an earlier release, run it from the detached worktree of that release's tag, as with the APK guard above.

### When a release fails

Tags are immutable. A failure that needs no change to the tagged commit and left no public release may be retried on the same run, after any draft it left is deleted, and each retry needs the owner's approval again. Any other failure needs a new version. First, look at what the failed run left:

```powershell
gh release view v<versionName> --repo utkarshq/boron --json isDraft,isPrerelease,assets --jq '{isDraft, isPrerelease, assets: [.assets[].name]}'
```

- `release not found`: the run published nothing.
- `isDraft` true: publishing stopped part-way, and only maintainers can see a draft. Delete it with `gh release delete v<versionName> --repo utkarshq/boron --yes`, which keeps the tag, then continue below.
- `isDraft` false with both assets: [check the published release](#check-a-published-release). If `sha256sum -c` and the APK guard with the certificate pass, the release is complete: keep it and re-run nothing. If a check fails, stop and ask the owner.
- `isDraft` false with an asset missing: a public release is incomplete. Stop and ask the owner.

Never delete or edit a published release on your own; only the owner decides what happens to one.

Then, by cause. The retries below, all but the last bullet, apply only after `release not found`, or after you deleted a draft; with a public release, follow the bullets above instead.

- A transient failure, such as a network error, or a wrong secret that you have fixed: choose **Re-run failed jobs** on the run, and the owner approves again.
- `release-check` failed with `RELEASE_CERT_SHA256 (<hex>) differs from the fingerprint in .github/README.md (<hex>)`. No notes exist yet. If the variable is the wrong value, fix it and choose **Re-run all jobs**. If the fingerprint committed in `.github/README.md` is wrong, the tagged commit must change: see the last bullet. The message `.github/README.md publishes no certificate fingerprint` or `.github/README.md publishes more than one certificate fingerprint` also needs a new commit. For `The fingerprint in .github/README.md (<hex>) differs from <hex> at the published release <tag>`, stop and ask the owner: another certificate means another key, and a new key needs a pull request that changes the one-certificate rule.
- A variable changed after `release-check` ran: the notes carry the old fingerprint, so `release` stops with "The notes from release-check name certificate". Choose **Re-run all jobs**.
- `release` stopped with "The published releases changed after release-check ran": another release was published in between. Choose **Re-run all jobs**, which builds the APK again and checks the tag against the current releases.
- A run canceled because a newer tag's run replaced it in the queue: choose **Re-run all jobs** once the queue is free.
- Any other failure: the tagged commit must change. Fix the cause through a pull request, increment `forkRevision` (the failed version has a tag, so [Prepare a release](#prepare-a-release) step 1 applies), add a `fork/CHANGELOG.md` section, and tag the new version. The failed tag stays without a release, and the release guard ignores it. Before you tag, the owner rejects the run of the abandoned tag if it still waits: **Review deployments**, then **Reject**.

### Rehearse signing locally

Only the `release` job signs with the real key. Once the owner has retired the working copy, no copy of that key exists on a PC. To test changes to `fork/scripts/sign-apk.sh` or `fork/scripts/verify-apk.sh`, sign any unsigned APK from CI with a throwaway key that uses the release alias. The `apk` job runs the same two scripts with a throwaway key on every build, so this rehearsal is for changes you have not pushed yet. Use a new folder for every attempt, and stop at the first failing native command:

```powershell
$work = (Join-Path $env:TEMP "opencode\sign-rehearsal-$(Get-Date -Format yyyyMMdd-HHmmss)") -replace '\\', '/'
New-Item -ItemType Directory -Path $work -ErrorAction Stop | Out-Null
gh run download <run ID> --repo utkarshq/boron -n phoneagent-unsigned-apk -D $work
if ($LASTEXITCODE -ne 0) { throw 'gh run download failed' }
$env:RELEASE_KEYSTORE_PASSWORD = 'throwaway-rehearsal-key'
try {
  & "$env:JAVA_HOME\bin\keytool.exe" -genkeypair -keystore "$work/throwaway.p12" -storetype PKCS12 -alias phoneagent -keyalg RSA -keysize 4096 -validity 2 -dname CN=phoneagent-rehearsal -storepass:env RELEASE_KEYSTORE_PASSWORD
  if ($LASTEXITCODE -ne 0) { throw 'keytool -genkeypair failed' }
  & "$env:JAVA_HOME\bin\keytool.exe" -exportcert -keystore "$work/throwaway.p12" -storetype PKCS12 -alias phoneagent -storepass:env RELEASE_KEYSTORE_PASSWORD -file "$work/throwaway.der"
  if ($LASTEXITCODE -ne 0) { throw 'keytool -exportcert failed' }
  $cert = (Get-FileHash "$work/throwaway.der" -Algorithm SHA256).Hash.ToLowerInvariant()
  & $bash fork/scripts/sign-apk.sh --in "$work/app-prod-release-unsigned.apk" --out "$work/signed.apk" --keystore "$work/throwaway.p12"
  if ($LASTEXITCODE -ne 0) { throw "sign-apk.sh failed with exit code $LASTEXITCODE" }
  & $bash fork/scripts/verify-apk.sh --apk "$work/signed.apk" --version-name <versionName> --version-code <versionCode> --cert-sha256 $cert
  if ($LASTEXITCODE -ne 0) { throw "verify-apk.sh failed with exit code $LASTEXITCODE" }
} finally {
  Remove-Item Env:\RELEASE_KEYSTORE_PASSWORD -ErrorAction SilentlyContinue
}
```

## Key backup drill

The table below shows the state once the owner has created the backup, proven it with the drill, and deleted the working copy. Until then, the working copy on the build PC remains as well ([Retire the working copy](#retire-the-working-copy)).

Then the release key exists in two places:

| Copy | Where | The owner can restore from it |
|---|---|---|
| Owner's backup | A password manager entry with `phoneagent-release.p12` attached, and its password | Yes |
| CI copy | The `release` environment's secrets `RELEASE_KEYSTORE_B64` and `RELEASE_KEYSTORE_PASSWORD` | No: GitHub never shows a secret again |

The key was generated on the owner's PC, and its working copy lies there until the owner deletes it. The backup is proven when the drill, run on the keystore saved from the backup and not on the working copy, ends with `Key backup check passed.` and exit code `0`.

Run the drill right after creating the backup, again before the first stable release, and once a year after that. The drill, and any script that reads the key or uploads a secret, runs from a fresh detached checkout of the reviewed `app` commit, so that the script is the one that was reviewed and not whatever the working tree holds. Use one PowerShell window for all of it. First, check out the commit and make a folder for the keystore outside `%TEMP%\opencode`:

```powershell
git fetch origin
if ($LASTEXITCODE -ne 0) { throw 'git fetch failed' }
$sha = git rev-parse --verify 'refs/remotes/origin/app^{commit}'
if ($LASTEXITCODE -ne 0) { throw 'The fork''s app branch did not resolve to a commit' }
$work = Join-Path $env:TEMP "opencode\drill-$(Get-Date -Format yyyyMMdd-HHmmss)"
git worktree add --detach $work $sha
if ($LASTEXITCODE -ne 0) { throw 'git worktree add failed' }
Push-Location -LiteralPath $work -ErrorAction Stop
if ((git rev-parse HEAD) -ne $sha) { Pop-Location; git worktree remove --force $work; throw 'The worktree is not at the reviewed commit' }
$key = New-Item -ItemType Directory -Path (Join-Path $env:TEMP "phoneagent-drill-key-$(Get-Date -Format yyyyMMdd-HHmmss)") -ErrorAction Stop
```

Then:

1. Save the keystore from the backup as `phoneagent-release.p12` into the folder in `$key`.
2. With JDK 17 in `JAVA_HOME`, run the script from the checkout by its absolute path, and type the password from the backup when asked. The block tries to remove the keystore copy and the checkout whatever the result. A drill failure still throws unchanged afterwards, and after a passing drill, a failed cleanup throws; a wrapper must not catch either and go on:

   ```powershell
   $cleanup = @()
   try {
     powershell -NoProfile -File (Join-Path $work 'fork/scripts/key-restore-check.ps1') -Keystore (Join-Path $key.FullName 'phoneagent-release.p12') -ExpectedSha256 <fingerprint from .github/README.md>
     if ($LASTEXITCODE -ne 0) { throw "The drill failed with exit code $LASTEXITCODE" }
   } finally {
     Remove-Item -LiteralPath $key.FullName -Recurse -Force -ErrorAction SilentlyContinue
     if (Test-Path -LiteralPath $key.FullName) { $cleanup += "the keystore copy is still in $($key.FullName); delete it by hand" }
     Pop-Location
     git worktree remove --force $work
     if ($LASTEXITCODE -ne 0) { $cleanup += "git worktree remove failed for $work" }
     foreach ($problem in $cleanup) { Write-Warning "Cleanup: $problem" }
   }
   if ($cleanup.Count -gt 0) { throw 'The drill passed, but its cleanup failed: fix that before you retire the working copy' }
   ```

   Without `-ExpectedSha256`, the script compares with `RELEASE_CERT_SHA256`, which needs `gh` signed in with a credential that can read the repository's variables ([Tag](#tag) step 4); with the fingerprint from `.github/README.md` it works without `gh`. Note which of the two you used. A new Windows installation blocks `-File` scripts until its execution policy allows them. To allow this one run and nothing else, add `-ExecutionPolicy Bypass` after `-NoProfile`.
3. Expected: `Key backup check passed.` and exit code `0`. The script compared the certificate with the expected fingerprint, then signed and verified a throwaway JAR, which proves that the private key works. It verifies the JAR without `-strict`, because the certificate is self-signed. Any other result, an error, or a run on another file than the saved keystore proves nothing. After a cleanup warning, check with `Test-Path` that the keystore copy is gone before anything else happens. A failed drill never retires the working copy and never touches the password manager entry: fix the cause, then start again from the first block.

If every copy is lost, there is no recovery: Android installs updates only when they are signed with the same key. A new key needs a new `RELEASE_CERT_SHA256`, new environment secrets, and a new fingerprint in `.github/README.md`, and every user must uninstall Boron, which deletes its data, before installing a build signed with it. The release guard requires the same certificate in every release, so a new key also needs a pull request that changes that rule.

### Retire the working copy

The key was generated in `%LOCALAPPDATA%\phoneagent\release\`. The keystore lies there beside `password.dpapi`, which Windows encrypts for the current user. Every process of that Windows user can decrypt the password there, including builds and agents.

Until the owner has deleted the working copy, and the owner's own credential (a `gh` login or token that can approve deployments or change the settings that protect the key) is no longer stored on that Windows account, no install, no Gradle or Metro build, and no newly downloaded tool runs on that account. CI on GitHub's runners is the gate. Tools that the lockfile already installed may run. Until the owner gives agents a credential that cannot approve a deployment or change what protects the key, agents create no tag and change no deployment, environment, secret, variable, or ruleset. The owner also decides what to do about the signed-in browser session on that PC, which can approve deployments: accept the risk, or move builds and agents to a separate Windows account or VM.

If the working copy still exists, create the backup first. The owner does this alone, at the build PC's own screen, never through an agent, a remote session, or a screen share, and never while anything records the screen, such as a screen recorder or Windows Recall, because the password signs every release. Attach `%LOCALAPPDATA%\phoneagent\release\phoneagent-release.p12` to a password manager entry. Then open a new PowerShell window and show the password in a message box; this block never writes it to the terminal, the clipboard, or a file, and its `finally` removes the variables even when a command fails:

```powershell
try {
  Add-Type -AssemblyName System.Security, PresentationFramework
  $bytes = [IO.File]::ReadAllBytes("$env:LOCALAPPDATA\phoneagent\release\password.dpapi")
  $password = [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect($bytes, $null, 'CurrentUser'))
  [void][Windows.MessageBox]::Show(($password -replace '(.{4})(?!$)', '$1 '), 'Boron release password')
} finally {
  Remove-Variable password, bytes -ErrorAction SilentlyContinue
}
```

The window shows the 32 characters in groups of four. Type them into the password manager entry without the spaces, then close the message box and the PowerShell window. The password leaves out `I`, `O`, `l`, `0`, and `1`, which are easy to misread, and the drill above shows whether you typed it correctly. Do not copy it from the window: Ctrl+C there puts the password on the clipboard, which Windows can keep in its history and sync to your other devices.

Once the drill has proven the backup, as defined above, the owner deletes the keystore and `password.dpapi` from that folder and from every other copy of that folder, such as a copy of the Windows profile, a synced folder, or a disk image. The password manager entry is the backup and stays. Afterwards only CI signs releases, and rehearsals use throwaway keys. This command shows that the folder holds neither file; the owner runs it, and agents never open that folder:

```powershell
foreach ($name in 'phoneagent-release.p12', 'password.dpapi') { "$name present: $(Test-Path -LiteralPath (Join-Path $env:LOCALAPPDATA "phoneagent\release\$name"))" }
```

Expected: `present: False` twice.

## Brand gate

Before the first stable (non-prerelease) release:

1. Verify the name and choose the final icon. Search app stores, GitHub, and trademark registers for AI apps with the same or a similar name.
2. Update `displayName` in `fork/brand/brand.json`, `app_name` in `fork/android/res/values/strings.xml`, the icon in `fork/android/res/drawable/` and `fork/android/res/values/ic_launcher_background.xml`, and `.github/README.md`. Replace or keep the in-app splash and welcome artwork, which is still upstream's (`src/assets/onboarding/illustrations.ts`), and check the splash and welcome screens in screenshots of the renamed build. Run the brand and bundle guards.
3. Boron and the repository name are already chosen. If they change again, update `fork/brand/brand.json` and the current repository URLs. GitHub redirects the old URL. The package ID `io.github.utkarshq.phoneagent` never changes.
4. The owner completes the [key backup drill](#key-backup-drill).
5. Decide for each outbound identity in the [services table](#upstream-services-in-fork-builds) whether it keeps naming PocketPal, after you check each provider's requirements (a provider may require the token or the origin as it is). The table lists them: the Hugging Face User-Agent (JS and the native downloader), `owned_by` in the local API's model list, the You.com integration token, and the Firecrawl origin.
6. Remove `--prerelease` from the `release` job in `.github/workflows/fork-apk.yml`.

## Contribute a hook upstream

Hooks marked "Yes" in `fork/DELTA.md` are worth offering to PocketPal AI.

1. Sync `main`, then branch from the fork's `main` by its full ref name: `git switch -c upstream/<slug> refs/remotes/origin/main`. Make one logical change and follow the root `AGENTS.md`: `corepack yarn lint`, `corepack yarn typecheck`, and `corepack yarn test` pass, and the pull request says how the change was verified.
2. Push the branch to this repository. The owner approves before anyone opens the pull request against `a-ghorbani/pocketpal-ai`.
3. After upstream merges it and the fork syncs, the file no longer differs from upstream. Delete the hook's row from `fork/DELTA.md` in that sync pull request; the delta guard then passes.

## Re-enable the upstream watch

GitHub disables scheduled workflows in public repositories after 60 days without activity. `gh workflow list --all --repo utkarshq/boron` then shows `disabled_inactivity` for `Fork upstream watch`. Re-enable it and run it once:

```powershell
gh workflow enable fork-upstream-watch.yml --repo utkarshq/boron
gh workflow run fork-upstream-watch.yml --repo utkarshq/boron --ref app
```

## Google Services fallback

`fork/android/app.gradle` sets the Google Services plugin's `missingGoogleServicesStrategy` to `IGNORE`, so builds pass without `google-services.json`. If a plugin update removes the `googleServices` extension, Gradle stops with an error that points here. If only the setting is gone, the extension still exists and Gradle fails at that line of `fork/android/app.gradle`, without the pointer; the steps below apply to both. Then:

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
| Connectivity check | A `HEAD` request to `https://www.google.com` before each of the four reporting features below. It sends no report; it only decides whether the feature shows its no-connection error | `src/utils/network.ts` |
| Benchmark sharing | Shows "App verification failed. Benchmark sharing is only available for official builds from Google Play Store." No report is uploaded | `src/api/benchmark.ts`; `src/screens/BenchmarkScreen/BenchmarkScreen.tsx` |
| Feedback | Shows an alert with the App Check error for feedback. No report is uploaded | `submitFeedback` in `src/api/feedback.ts`; `src/screens/AboutScreen/AboutScreen.tsx` |
| Model load error reports | Shows the sheet's general error alert. No report is uploaded | `submitModelLoadErrorReport` in `src/api/feedback.ts`; `src/components/ModelErrorReportSheet/ModelErrorReportSheet.tsx` |
| Content reports | Shows the sheet's general error alert. No report is uploaded | `submitContentReport` in `src/api/feedback.ts`; `src/components/ContentReportSheet/ContentReportSheet.tsx` |
| PalsHub | Hub listings stay empty without an error state; sign-in cannot work because the API base URL and Supabase keys are unset | `src/services/palshub/apiBase.ts`, `supabase.ts`, `AuthService.ts`; `searchPalsHubPals` in `src/store/PalStore.ts` |
| PocketPal Plus | Plus features are unlocked, as in upstream source builds; the Plus screen and drawer item never appear | `isPlusAvailable()` and `isPlusUnlocked()` in `src/services/plus/gate.ts` |
| Store purchases | Unavailable: fork builds are not store builds. The app still asks Google Play for earlier purchases at each start and each return to the foreground | `isStoreBuild()` in `src/services/plus/gate.ts`; `App.tsx`, `src/store/PurchaseStore.ts`, and `src/services/iap/NativeStore.ts` |
| Device rules | Online, the app downloads the device rules PocketPal AI publishes, from cdn.jsdelivr.net; offline it uses the bundled rules | `src/services/deviceRules/rules.ts` and `rulesUrls.ts` |
| Internet Search | You.com works without an API key, so a search with that provider goes out although the user entered no key; the other providers need the user's key | `src/services/search/index.ts` and `src/services/search/providers/you.ts` |
| URL reader | A provider without a reader sends the page address to r.jina.ai, which needs no key | `src/services/search/index.ts` |
| Outbound identities | Model search and downloads on Hugging Face work. Five places still name PocketPal: the Hugging Face User-Agent in JS and in the native downloader, `owned_by` in the local API's model list, the You.com integration token, and the Firecrawl origin | `src/utils/hfUserAgent.ts` (a `keep` entry in `fork/brand/code.json`); `android/app/src/main/java/com/pocketpalai/download/DownloadEngine.kt`; `owned_by` in `src/services/localApiServer/connection.ts`; `src/services/search/providers/you.ts`; `src/services/search/providers/firecrawl.ts` |
| Privacy policy and terms links | Point to `fork/docs/privacy.md` and `LICENSE` in this repository | `fork/brand/code.json` |
| `pocketpal://hub` links | Boron and PocketPal AI both claim them when both are installed; Android asks which app opens the link | `android/app/src/main/AndroidManifest.xml` |

Only benchmark sharing and feedback show the underlying error. The two report sheets show their general alert, online and offline. Offline, each feature stops at the connectivity check, before App Check.

Accepted for sub-project A: the store wording in the App Check errors, the empty PalsHub listings, the outbound identities (decide each at the [brand gate](#brand-gate)), and the shared deep link.
