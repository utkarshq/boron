# PhoneAgent fork foundation and identity: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn `utkarshq/phoneagent` into a maintained public fork of PocketPal AI that builds, guards, and publishes a signed, rebranded arm64 APK carrying the Loyal runtime patch, while staying cheap to sync with upstream.

**Architecture:** Fork code lives in fork-owned paths (`fork/**`, `.github/README.md`, `.github/workflows/fork-*.yml`). Upstream files get six small hooks, inventoried in `fork/DELTA.md` and enforced by a delta guard. The rebrand happens at bundle time in Metro (locale, code, and notices overlays), Gradle overrides come from `fork/android/*.gradle`, and two CI workflows build, guard, and release.

**Tech Stack:** React Native 0.87.1, Metro, Gradle (AGP 9.2.1 with upstream's `android.builtInKotlin=false` and `android.newDsl=false` opt-outs, Groovy DSL), Node 22 ESM scripts with `node:test`, Bash, PowerShell, GitHub Actions, `gh` CLI, patch-package 8.

**Spec:** `fork/docs/specs/2026-12-27-fork-foundation-design.md` (v3, approved). Read it before any task; this plan argues from it.

> **Status, 2026-12-29:** Tasks 1 to 11 are done and merged. Task 12 is done through Step 10; the run for `v1.25.1-fork.1` waits for the owner's approval, so Step 11 is open. Task 13 has not started, except Step 4: the branch `upstream/app-check-without-firebase` is pushed. PA-FND-015 and PA-FND-016 apply the findings of the whole-branch review. Where this plan and the maintained documents differ, the documents win.

## Global Constraints

- Repository `utkarshq/phoneagent`; upstream `a-ghorbani/pocketpal-ai`; upstream base `ae0e9438` (v1.25.1, versionCode 163).
- Fork-owned paths: `fork/**`, `.github/README.md`, `.github/workflows/fork-*.yml`. Every other changed path is an upstream hook and must have a row in `fork/DELTA.md`.
- The six hooks, and no others: `android/app/build.gradle` (append `apply from: file("../../fork/android/app.gradle")`), `android/build.gradle` (append `apply from: file("../fork/android/root.gradle")`), `scripts/postinstall.sh` (append `node fork/scripts/postinstall.mjs || exit 1`), `metro.config.js` (append `module.exports = require('./fork/metro')(module.exports);`), `android/app/src/main/java/com/pocketpalai/MainApplication.kt` (App Check removal when no default Firebase app), `AGENTS.md` (prepend one pointer line).
- Display name **PhoneAgent**. Package ID `io.github.utkarshq.phoneagent` on the `prod` flavor only; `e2e` keeps `com.pocketpalai.e2e`. The Kotlin namespace stays `com.pocketpal`.
- Versioning: versionCode = upstreamVersionCode × 100 + forkRevision; versionName = `<upstreamVersionName>-fork.<forkRevision>`; tag = `v<versionName>`. First release: 16301, `1.25.1-fork.1`, `v1.25.1-fork.1`.
- Release APKs: minSdk 26, `arm64-v8a` only, legacy JNI packaging, built unsigned with `-PrnllamaBuildFromSource=true -PreactNativeArchitectures=arm64-v8a -PrnllamaVariants=rnllama,rnllama_v8_2_dotprod -Pandroid.builder.sdkDownload=false -x :app:syncRNLlamaHtpAssets`. Only the `release` job signs.
- Branches: `main` mirrors upstream (changes only via `gh repo sync utkarshq/phoneagent --branch main`, never `--force`); `app` is the default branch and changes only through pull requests merged with merge commits. Never squash, rebase, or force-push. Feature branches: `feature/PA-FND-<NNN>-<slug>` from `origin/app`.
- Module formats: modules Metro loads are CommonJS `.js` and pass `corepack yarn lint` (Prettier: single quotes, `bracketSpacing: false`, trailing commas, `arrowParens: 'avoid'`). Scripts and tests are Node ESM `.mjs`; tests are `fork/**/*.test.mjs`, run by `node fork/scripts/test.mjs`. CLIs always run their main code; no `import.meta` main guard. Only `fork/scripts/lib/paths.mjs` reads `import.meta.url`.
- No new dependencies: `package.json` and `yarn.lock` stay upstream's. Fork scripts use Node built-ins only.
- Line endings: LF. This clone uses `core.autocrlf=false`. Patches stay byte-exact.
- Upstream's `.gitignore` ignores `workflows/`: add each new fork workflow once with `git add -f`.
- Pinned actions: checkout `d23441a48e516b6c34aea4fa41551a30e30af803` (v6), setup-node `249970729cb0ef3589644e2896645e5dc5ba9c38` (v6), setup-java `b6effb05e454b25005698d916606bdc6ffcbf961` (v5), upload-artifact `b7c566a772e6b6bfb58ed0dc250532a479d7789f` (v6), download-artifact `9000827ccba6bdab643e8b6fd33ac0654aef8333` (v8.0.2).
- Never commit the signing key, its password, `google-services.json`, or model weights. Agents never approve `release` deployments. Fork builds never set `PLUS_STORE_GATE`.
- Never edit `src/locales/*.json`; branding goes through `fork/brand/`.
- Licenses: PocketPal AI is MIT (root `LICENSE`, untouched). The Loyal runtime patch is Apache-2.0 (LoyalAI, `https://huggingface.co/LoyalAI/loyal-6gb`, commit `5a1e0aadca6e25468146e0ef18e1f191102de693`).

## Local environment (Windows)

The owner's PC runs Windows. Run the environment block once per PowerShell session before installs or Gradle. `$env:LOCALAPPDATA` paths are the owner's toolchain locations.

```powershell
git config core.autocrlf false   # once per clone; already set in this clone
$env:JAVA_HOME = "$env:LOCALAPPDATA\Programs\PocketPalToolchain\jdk-17.0.21.1+2"
$env:Path = "$env:JAVA_HOME\bin;$env:Path"          # the default java on PATH is a JRE 8
$env:SHELLOPTS = 'igncr'                              # upstream's postinstall.sh has CRLF on some checkouts
$env:HUSKY = '0'
$env:RNLLAMA_SKIP_POSTINSTALL = '1'
$bash = "$env:LOCALAPPDATA\hermes\git\bin\bash.exe"
```

**Windows install.** Every step on this PC that installs dependencies runs this block after the environment block:

```powershell
corepack yarn install --frozen-lockfile --non-interactive --ignore-scripts
if ($LASTEXITCODE -ne 0) { throw 'yarn install failed' }
$savedPath = $env:Path
$env:Path = "$env:SystemRoot\System32;$savedPath"     # Windows tar; Git's GNU tar reads C: as a host name
$env:INIT_CWD = (Get-Location).Path
node node_modules/react-native-enriched-markdown/postinstall.mjs
$env:Path = $savedPath
Remove-Item Env:\INIT_CWD
foreach ($asset in 'tree-sitter/src/lib.c', 'grammars/.stamp') {
  if (-not (Test-Path "node_modules/react-native-enriched-markdown/cpp/highlight/vendor/$asset")) { throw "enriched-markdown asset vendor/$asset is missing; run the Windows install again" }
}
$env:npm_config_script_shell = $bash
corepack yarn run postinstall
$code = $LASTEXITCODE
Remove-Item Env:\npm_config_script_shell
if ($code -ne 0) { throw "postinstall failed with exit code $code" }
```

Expected: Yarn ends with `Done`, the asset step ends with `postinstall complete.`, patch-package marks every patch `✔`, and nothing throws. Verified on this PC on 2026-12-27 against upstream `ae0e9438`.

- Yarn 1 runs the root `postinstall` lifecycle through `cmd.exe` on Windows and ignores `script-shell` there, and `cmd.exe` cannot run `scripts/postinstall.sh`. So the install skips lifecycle scripts, and the block replays the two that matter: `react-native-enriched-markdown` downloads its native assets (upstream CI reruns it the same way; it prints `postinstall complete.` and exits 0 even when a download fails, hence the two `Test-Path` checks: the tree-sitter runtime, and `vendor/grammars/.stamp`, which it writes only after every grammar downloaded and which its Gradle build requires, because upstream's `package.json` enables code highlighting), then the root `postinstall` runs in Git Bash. The other dependency scripts stay skipped on purpose: `llama.rn` would download prebuilt libraries the fork builds from source, `@firebase/util` acts only when `FIREBASE_WEBAPP_CONFIG` is set, `protobufjs` only warns, and `postinstall-postinstall` only reruns the root `postinstall`.
- Never leave `npm_config_script_shell` set. Yarn hands it Windows paths for commands such as `corepack yarn prettier`, and Bash strips their backslashes (`command not found`, exit 127).
- Bundle locally with `node node_modules/react-native/cli.js bundle`, not `corepack yarn react-native bundle`.
- CI runs on Linux and needs only `corepack yarn install --frozen-lockfile --non-interactive`.
- `yarn` is not on PATH; always use `corepack yarn`. Node is v22; Python is `py`.
- Git Bash for `.sh` scripts: `& $bash <script> <args>`.
- `ANDROID_HOME` is set (build-tools 36.0.0 and 37.0.0, NDK 27.3.13750724, CMake 3.22.1).
- PowerShell quirks: pipe `gh api` JSON through `Out-String | ConvertFrom-Json`; inline `node -e` with quotes breaks, so write temporary scripts to `$env:TEMP\opencode\`. `>` redirection re-encodes bytes; use Node or `[IO.File]` for binary or exact output.
- `node --test fork/` fails on Node 22; always run `node fork/scripts/test.mjs`.

## Execution protocol

Every task from Task 2 on lands through its own pull request. Task 1 runs before any ruleset exists, right after this plan is committed to `app`.

1. **Branch:** `git fetch origin`, then `git switch -c feature/PA-FND-<NNN>-<slug> origin/app`.
2. **Build:** the task's builder role implements the steps in order. Code steps are test-first where the task gives tests.
3. **Gates, in order:** the task's deterministic checks; then cross-family review of the committed work, `git diff origin/app...<reviewed commit>`, against the task text and the spec, until no CRITICAL or HIGH finding is open; then runtime or visual checks where the task lists them. `<reviewed commit>` is the full SHA of the commit the reviewer last read. Every fix, including one that a runtime check forces, is committed and reviewed again, and that commit becomes the reviewed commit.
4. **Bookkeeping in the same branch:** set the task's row in `fork/STATUS.md` to `done`, add the task's `fork/CHANGELOG.md` bullet if it lists one, run `node fork/scripts/check-delta.mjs` once it exists, and commit. Commits after the reviewed commit may touch only `fork/STATUS.md` and `fork/CHANGELOG.md`; any other change goes back to review. `git status --porcelain` prints nothing before you push.
5. **Pull request:** `git push -u origin HEAD`, then `gh pr create --repo utkarshq/phoneagent --base app --title "PA-FND-<NNN>: <title>" --body-file <file>`. The body lists what changed, every command run with its result, and how the change was verified, and ends with the review record below. A task may open its pull request before its review, for example so that CI runs; until a review finishes, its block holds the single line `Pending`. Never claim a check that did not run.
6. **CI:** once workflows exist, `gh pr checks <number> --repo utkarshq/phoneagent --watch` must end green.
7. **Record each review:** after every review and re-review, write the result into the body file and run `gh pr edit <number> --repo utkarshq/phoneagent --body-file <file>`. Before the merge, the [review-record check](#review-record-check) with `-Number <number>` must end with `all required blocks present and valid`.
8. **Merge:** `gh pr merge <number> --repo utkarshq/phoneagent --merge --delete-branch`. Merge commits only.

Every fork `gh pr` command names `--repo utkarshq/phoneagent`. In this clone, `gh` resolves unqualified commands to upstream `a-ghorbani/pocketpal-ai`; Task 1 sets the clone's default repository, and the explicit flag stays anyway.

**Review record.** Every pull request body ends with a `## Review` section, with no other heading of level 1 or 2 after it. The section holds exactly one block per review scope of its task, in this form:

```markdown
## Review

### Task 3

- Reviewed commit: <full 40-character SHA>
- Author: <role>, <model ID> (<family>)
- Reviewer: <model ID> (<family>)
- Verdict: Approved, no open CRITICAL or HIGH finding
- Blocking findings: none | <severity>: <finding> -> <fixing commit>
```

| Pull request | Blocks, with author family and reviewer family |
|---|---|
| PA-FND-002 | `Task 1 settings` and `Task 2`: Anthropic, OpenAI |
| PA-FND-003, 004, 005, 011, 013 | `Task <N>`: Anthropic, OpenAI |
| PA-FND-006, 007, 008, 010 | `Task <N>`: OpenAI, Anthropic |
| PA-FND-009 | `Task 9 hook and docs`: Anthropic, OpenAI; `Task 9 emulator-smoke.ps1`: OpenAI, Anthropic |
| PA-FND-012 | `Task 12 key-restore-check.ps1`: OpenAI, Anthropic; `Task 12 credentials and README`: Anthropic, OpenAI |
| PA-FND-014 and later | `PA-FND-<NNN>`: any two different families |

- `<family>` is `Anthropic`, `OpenAI`, or `Google`, and the model ID must belong to it. Ignoring any `<provider>/` prefix, a name that starts with `claude-` is Anthropic, `gpt-` or `o` and a digit is OpenAI, and `gemini-` is Google. Write the record only from the reviewer's actual report.
- `Task 1 settings` has no commit: its reviewed commit reads `settings output`, and each fixed finding ends in `-> Step <n> rerun`.
- Blocking findings are the CRITICAL and HIGH ones, one finding per item, separated by `; ` (a semicolon and one space). So a finding's text has no semicolon and no second severity label. Each ends in ` -> ` and the commit that fixed it, which is in the reviewed commit's history.
- After a block's reviewed commit, the later commits may touch only `fork/STATUS.md` and `fork/CHANGELOG.md`, with that exact case. The check reads every later commit, not only the net change, and counts a rename as a deletion plus an addition. In PA-FND-009 and PA-FND-012, each script's block covers only that script, and the other block covers every other file.
- A fix to a task that has already merged gets the next free PA-FND number, its own row in `fork/STATUS.md`, and one block named after that number.

**Roles** (`fork/AGENTS.md` maps roles to model families; re-verify model IDs at session start):

| Role | Tasks |
|---|---|
| Orchestrator (Anthropic, the session) | 1, 12 (credentials), 13, and the runtime gates in 9 and 13 |
| Builder: TypeScript, Kotlin, tests (Anthropic) | 2, 3, 4, 5, 9 (hook and docs), 11 |
| Builder: Gradle, CI, shell (GPT) | 6, 7, 8, 9 (`emulator-smoke.ps1`), 10, `key-restore-check.ps1` in 12 |
| Reviewer of Anthropic-authored work (GPT) | reviews 1, 2, 3, 4, 5, 9 (hook and docs), 11, 12 (credentials and README), 13 |
| Reviewer of GPT-authored work (Anthropic, different model from the builder) | reviews 6, 7, 8, 9 (`emulator-smoke.ps1`), 10, and the script in 12 |
| Visual verifier (Google) | screenshots in 13 |

**Escalation:** the same failure twice goes to a stronger model. After four fix cycles on one defect, stop and report the evidence and options to the owner.

### Review-record check

The orchestrator saves this script once, before the first merge, as `$env:TEMP\opencode\check-review-records.ps1`. It is the orchestrator's tool and stays out of the repository. Run it from the repository root: `powershell -NoProfile -File $env:TEMP\opencode\check-review-records.ps1 -Number <n>` checks one pull request before its merge; without `-Number`, it checks every merged PA-FND pull request and that PA-FND-002 through PA-FND-012 each merged exactly once (Task 13 Step 6). It runs `git fetch origin` first, so that reviewed and fixing commits resolve.

```powershell
param(
  [int] $Number = 0,
  [string] $Repo = 'utkarshq/phoneagent'
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 3.0
[Console]::OutputEncoding = [Text.Encoding]::UTF8

# ID|block|author family|reviewer family|files the block covers: +only this file, -every file but this one
$known = @(
  'PA-FND-002|Task 1 settings|Anthropic|OpenAI|',
  'PA-FND-002|Task 2|Anthropic|OpenAI|',
  'PA-FND-003|Task 3|Anthropic|OpenAI|',
  'PA-FND-004|Task 4|Anthropic|OpenAI|',
  'PA-FND-005|Task 5|Anthropic|OpenAI|',
  'PA-FND-006|Task 6|OpenAI|Anthropic|',
  'PA-FND-007|Task 7|OpenAI|Anthropic|',
  'PA-FND-008|Task 8|OpenAI|Anthropic|',
  'PA-FND-009|Task 9 hook and docs|Anthropic|OpenAI|-fork/scripts/emulator-smoke.ps1',
  'PA-FND-009|Task 9 emulator-smoke.ps1|OpenAI|Anthropic|+fork/scripts/emulator-smoke.ps1',
  'PA-FND-010|Task 10|OpenAI|Anthropic|',
  'PA-FND-011|Task 11|Anthropic|OpenAI|',
  'PA-FND-012|Task 12 key-restore-check.ps1|OpenAI|Anthropic|+fork/scripts/key-restore-check.ps1',
  'PA-FND-012|Task 12 credentials and README|Anthropic|OpenAI|-fork/scripts/key-restore-check.ps1',
  'PA-FND-013|Task 13|Anthropic|OpenAI|'
) | ForEach-Object {
  $f = $_ -split '\|'
  [pscustomobject]@{ Id = $f[0]; Scope = $f[1]; Author = $f[2]; Reviewer = $f[3]; Files = $f[4] }
}
$bookkeeping = @('fork/STATUS.md', 'fork/CHANGELOG.md')
$fieldNames = @('Reviewed commit', 'Author', 'Reviewer', 'Verdict', 'Blocking findings')

function Invoke-Git {
  param([string[]] $Arguments)
  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $output = @(& git @Arguments 2>$null)
    $code = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $previous
  }
  return [pscustomobject]@{ Code = $code; Output = $output }
}

function Test-Commit {
  param([string] $Sha)
  return (Invoke-Git @('cat-file', '-e', "$Sha^{commit}")).Code -eq 0
}

function Test-Ancestor {
  param([string] $Ancestor, [string] $Descendant)
  return (Invoke-Git @('merge-base', '--is-ancestor', $Ancestor, $Descendant)).Code -eq 0
}

function Get-ModelFamily {
  param([string] $Model)
  $name = $Model.Substring($Model.LastIndexOf('/') + 1)
  if ($name -cmatch '^claude-') { return 'Anthropic' }
  if ($name -cmatch '^(gpt-|o\d)') { return 'OpenAI' }
  if ($name -cmatch '^gemini-') { return 'Google' }
  return ''
}

function Get-Rules {
  param([string] $Id)
  $rules = @($known | Where-Object { $_.Id -ceq $Id })
  if ($rules.Count -eq 0 -and [int]$Id.Substring(7) -ge 14) {
    $rules = @([pscustomobject]@{ Id = $Id; Scope = $Id; Author = ''; Reviewer = ''; Files = '' })
  }
  return $rules
}

function Test-Record {
  param($Pr, $Rules)
  $problems = New-Object System.Collections.Generic.List[string]
  $parts = [regex]::Split("$($Pr.body)", '(?m)^## Review[ \t]*\r?$')
  if ($parts.Count -ne 2) {
    $problems.Add("the body needs exactly one '## Review' heading, not $($parts.Count - 1)")
    return $problems
  }
  $section = $parts[1]
  foreach ($heading in [regex]::Matches($section, '(?m)^#{1,2}[ \t].*$')) {
    $problems.Add("the review section must end the body, but '$($heading.Value.Trim())' follows it")
  }
  $chunks = @([regex]::Split($section, '(?m)^### '))
  if ($chunks[0].Trim()) { $problems.Add("text before the first block: $($chunks[0].Trim())") }
  $seen = @{}
  foreach ($chunk in @($chunks | Select-Object -Skip 1)) {
    $lines = @($chunk -split '\r?\n')
    $scope = $lines[0].Trim()
    $rule = @($Rules | Where-Object { $_.Scope -ceq $scope }) | Select-Object -First 1
    if ($null -eq $rule) { $problems.Add("unexpected block '$scope'"); continue }
    if ($seen.ContainsKey($scope)) { $problems.Add("duplicate block '$scope'"); continue }
    $seen[$scope] = $true
    $field = @{}
    foreach ($line in @($lines | Select-Object -Skip 1)) {
      if (-not $line.Trim()) { continue }
      if ($line -cmatch '^- (Reviewed commit|Author|Reviewer|Verdict|Blocking findings): (.+?)\s*$') {
        if ($field.ContainsKey($Matches[1])) { $problems.Add("${scope}: field '$($Matches[1])' appears twice") }
        $field[$Matches[1]] = $Matches[2]
      } else {
        $problems.Add("${scope}: unexpected line '$($line.Trim())'")
      }
    }
    $missing = @($fieldNames | Where-Object { -not $field.ContainsKey($_) })
    if ($missing.Count -gt 0) { $problems.Add("${scope}: missing $($missing -join ', ')"); continue }

    $authorFamily = ''
    if ($field['Author'] -cmatch '^.+, (\S+) \((Anthropic|OpenAI|Google)\)$') {
      $authorModel = $Matches[1]
      $authorFamily = $Matches[2]
      if ((Get-ModelFamily $authorModel) -cne $authorFamily) { $problems.Add("${scope}: the model '$authorModel' is not a known $authorFamily model") }
    } else {
      $problems.Add("${scope}: Author '$($field['Author'])' is not '<role>, <model ID> (<family>)'")
    }
    $reviewerFamily = ''
    if ($field['Reviewer'] -cmatch '^(\S+) \((Anthropic|OpenAI|Google)\)$') {
      $reviewerModel = $Matches[1]
      $reviewerFamily = $Matches[2]
      if ((Get-ModelFamily $reviewerModel) -cne $reviewerFamily) { $problems.Add("${scope}: the model '$reviewerModel' is not a known $reviewerFamily model") }
    } else {
      $problems.Add("${scope}: Reviewer '$($field['Reviewer'])' is not '<model ID> (<family>)'")
    }
    if ($authorFamily -and $reviewerFamily) {
      if ($authorFamily -ceq $reviewerFamily) { $problems.Add("${scope}: the author and the reviewer are both $authorFamily") }
      if ($rule.Author -and $authorFamily -cne $rule.Author) { $problems.Add("${scope}: the author family is $authorFamily, expected $($rule.Author)") }
      if ($rule.Reviewer -and $reviewerFamily -cne $rule.Reviewer) { $problems.Add("${scope}: the reviewer family is $reviewerFamily, expected $($rule.Reviewer)") }
    }
    if ($field['Verdict'] -cne 'Approved, no open CRITICAL or HIGH finding') { $problems.Add("${scope}: verdict '$($field['Verdict'])'") }

    $reviewed = ''
    $commit = $field['Reviewed commit']
    if ($scope -ceq 'Task 1 settings') {
      if ($commit -cne 'settings output') { $problems.Add("${scope}: the reviewed commit must read 'settings output'") }
    } elseif ($commit -cnotmatch '^[0-9a-f]{40}$') {
      $problems.Add("${scope}: reviewed commit '$commit' is not a full 40-character SHA")
    } elseif (-not (Test-Commit $commit)) {
      $problems.Add("${scope}: reviewed commit $commit does not exist in this clone")
    } elseif (-not (Test-Ancestor $commit $Pr.headRefOid)) {
      $problems.Add("${scope}: reviewed commit $commit is not in the pull request's history")
    } else {
      $reviewed = $commit
      $net = Invoke-Git @('diff', '--no-renames', '--name-only', $reviewed, $Pr.headRefOid)
      $each = Invoke-Git @('log', '--no-renames', '--diff-merges=first-parent', '--format=', '--name-only', "$reviewed..$($Pr.headRefOid)")
      if ($net.Code -ne 0 -or $each.Code -ne 0) { $problems.Add("${scope}: listing the files changed after $reviewed failed") }
      $changed = @(@($net.Output) + @($each.Output) | Where-Object { $_ -and $bookkeeping -cnotcontains $_ } | Select-Object -Unique)
      if ($rule.Files.StartsWith('+')) { $changed = @($changed | Where-Object { $_ -ceq $rule.Files.Substring(1) }) }
      if ($rule.Files.StartsWith('-')) { $changed = @($changed | Where-Object { $_ -cne $rule.Files.Substring(1) }) }
      if ($changed.Count -gt 0) { $problems.Add("${scope}: changed after the reviewed commit: $($changed -join ', ')") }
    }

    $findings = $field['Blocking findings']
    if ($findings -cne 'none') {
      if ($findings -cmatch ';(?! \S)') { $problems.Add("${scope}: separate blocking findings with '; ', a semicolon and one space") }
      foreach ($item in @($findings -split ';' | ForEach-Object { $_.Trim() })) {
        if ($item -cnotmatch '^(CRITICAL|HIGH): (\S.*) -> (\S.*)$') {
          $problems.Add("${scope}: blocking finding '$item' is not '<CRITICAL or HIGH>: <finding> -> <fix>'")
          continue
        }
        $text = $Matches[2]
        $fix = $Matches[3]
        if ($text -cmatch '\b(CRITICAL|HIGH|MEDIUM|LOW):') {
          $problems.Add("${scope}: blocking finding '$item' holds more than one finding; separate them with '; '")
          continue
        }
        if ($scope -ceq 'Task 1 settings') {
          if ($fix -cnotmatch '^Step \d+ rerun$') { $problems.Add("${scope}: the fix '$fix' must read 'Step <n> rerun'") }
        } elseif ($fix -cnotmatch '^[0-9a-f]{7,40}$') {
          $problems.Add("${scope}: the fix '$fix' is not a commit SHA")
        } elseif (-not (Test-Commit $fix)) {
          $problems.Add("${scope}: fixing commit $fix does not exist in this clone")
        } elseif ($reviewed -and -not (Test-Ancestor $fix $reviewed)) {
          $problems.Add("${scope}: fixing commit $fix is not in the reviewed commit's history")
        }
      }
    }
  }
  foreach ($rule in $Rules) {
    if (-not $seen.ContainsKey($rule.Scope)) { $problems.Add("missing block '$($rule.Scope)'") }
  }
  return $problems
}

if ((Invoke-Git @('fetch', 'origin', '--quiet')).Code -ne 0) { throw 'git fetch origin failed' }
$jsonFields = 'number,title,body,headRefOid,baseRefName'
if ($Number -gt 0) {
  $json = gh pr view $Number --repo $Repo --json $jsonFields | Out-String
} else {
  $json = gh pr list --repo $Repo --state merged --base app --limit 200 --json $jsonFields | Out-String
}
if ($LASTEXITCODE -ne 0) { throw "gh failed with exit code $LASTEXITCODE" }
$prs = @(($json | ConvertFrom-Json))

$failures = 0
$found = @{}
foreach ($pr in $prs) {
  $label = "#$($pr.number)"
  if ("$($pr.title)" -cmatch '^(PA-FND-\d{3}): ') {
    $id = $Matches[1]
  } else {
    if ($Number -gt 0) { Write-Host "${label}: the title does not start with 'PA-FND-<NNN>: '"; $failures++ }
    continue
  }
  if ("$($pr.baseRefName)" -cne 'app') { Write-Host "$label ${id}: the base branch is $($pr.baseRefName), not app"; $failures++; continue }
  $rules = @(Get-Rules $id)
  if ($rules.Count -eq 0) { Write-Host "$label ${id}: no review blocks are defined for this ID"; $failures++; continue }
  if ($found.ContainsKey($id)) { Write-Host "${id}: more than one merged pull request (#$($found[$id]) and #$($pr.number))"; $failures++; continue }
  $found[$id] = $pr.number
  $problems = @(Test-Record $pr $rules)
  if ($problems.Count -eq 0) { Write-Host "$label ${id}: ok" }
  foreach ($problem in $problems) { Write-Host "$label ${id}: $problem"; $failures++ }
}
if ($Number -eq 0) {
  foreach ($n in 2..12) {
    $id = 'PA-FND-{0:D3}' -f $n
    if (-not $found.ContainsKey($id)) { Write-Host "${id}: no merged pull request"; $failures++ }
  }
}
if ($failures -gt 0) {
  Write-Host "Review records: $failures problem(s)."
  exit 1
}
Write-Host 'Review records: all required blocks present and valid.'
```

Rehearsed on 2026-12-28 under Windows PowerShell 5.1, against a scratch repository and a stub `gh`, in 43 cases. 8 valid records and one complete merged set pass: LF and CRLF bodies, both split tasks, a follow-up ID, two findings with their fixes, and a finding that names `WORKFLOW:`. 34 broken cases fail, among them:

- a missing Reviewer or Verdict;
- an abbreviated or foreign reviewed commit;
- a duplicate, unknown, or lowercase block;
- a same-family review, or a model ID of another family than the one written;
- a finding without a fix or with a fix outside the reviewed history;
- two findings joined without `; `;
- a heading after the review section;
- a change after the reviewed commit, including one reverted later, one in a path that differs only in case, and a rename onto a bookkeeping path;
- a `Pending` block;
- a missing or duplicated pull request.

## File structure

| Path | Responsibility | Task |
|---|---|---|
| `AGENTS.md` (hook) | One pointer line to `fork/AGENTS.md` | 2 |
| `fork/AGENTS.md`, `fork/STATUS.md`, `fork/handoffs/` | Agent rules, work board, handoff contracts | 2 |
| `fork/DELTA.md` | Inventory of hooks and disabled upstream workflows | 2 (rows added by 5, 6, 7, 9) |
| `fork/CHANGELOG.md` | Release notes source | 2 (bullets added later) |
| `fork/.gitattributes`, `fork/.gitignore` | LF and byte-exact patches; ignore `generated/` | 2 |
| `fork/scripts/lib/paths.mjs` | `repoRoot`, `forkDir` | 3 |
| `fork/scripts/lib/git.mjs` | `git()`, `splitNul()` | 3 |
| `fork/scripts/test.mjs` | Runs every `fork/**/*.test.mjs` | 3 |
| `fork/scripts/lib/delta.mjs`, `fork/scripts/check-delta.mjs` | Delta guard | 3 |
| `.github/workflows/fork-checks.yml` | `checks` job | 3 (steps added by 4, 5, 6) |
| `fork/brand/brand.json`, `strings.json`, `code.json` | Brand data | 4 |
| `fork/brand/overlay.js` | Pure overlay functions shared by Metro and guards | 4 |
| `fork/licenses/*.md`, `fork/licenses/apache-2.0.txt` | Notice sections | 4 |
| `fork/android/res/values/strings.xml` | Launcher label | 4 |
| `fork/scripts/lib/brand-check.mjs`, `fork/scripts/check-brand.mjs` | Brand guard | 4 |
| `metro.config.js` (hook), `fork/metro.js`, `fork/metro-transformer.js` | Metro integration | 5 |
| `fork/scripts/lib/bundle.mjs`, `fork/scripts/check-bundle.mjs` | Bundle guard | 5 |
| `fork/patches/llama.rn+0.13.0-rc.11.patch` | Loyal explicit-post hunks | 6 |
| `scripts/postinstall.sh` (hook), `fork/scripts/postinstall.mjs`, `fork/scripts/lib/patches.mjs` | Patch guard | 6 |
| `android/app/build.gradle`, `android/build.gradle` (hooks), `fork/android/app.gradle`, `fork/android/root.gradle` | Gradle overrides | 7 |
| `fork/version.properties` | Version inputs | 7 |
| `fork/android/res/values/ic_launcher_background.xml`, `fork/android/res/drawable/ic_launcher_*.xml` | Placeholder icon | 7 |
| `fork/scripts/lib/version.mjs`, `fork/scripts/version.mjs` | Version math for CI | 8 |
| `fork/scripts/lib/apk-scope.mjs`, `fork/scripts/apk-scope.mjs` | Whether `apk` builds | 8 |
| `fork/scripts/verify-apk.sh` | APK guard | 8 |
| `.github/workflows/fork-apk.yml` | `apk` job | 8 (release jobs added by 10) |
| `MainApplication.kt` (hook) | App Check removal | 9 |
| `fork/docs/maintaining.md` | Maintenance procedures and the services audit | 9 (completed by 11) |
| `fork/docs/device-testing.md` | Emulator smoke test and device checks | 9 (completed by 11) |
| `fork/scripts/lib/release.mjs`, `fork/scripts/check-release.mjs`, `fork/scripts/sign-apk.sh` | Release guard and signing | 10 |
| `.github/workflows/fork-upstream-watch.yml` | Weekly upstream check | 11 |
| `.github/README.md`, `fork/NOTICE.md`, `fork/docs/*.md`, `fork/docs/decisions/*.md` | Docs and ADRs D1–D7 | 11 |
| `fork/docs/links.test.mjs` | Relative links and anchors in the fork docs | 11 |
| `fork/scripts/key-restore-check.ps1` | Owner's key backup drill | 12 |
| `fork/scripts/emulator-smoke.ps1` | Emulator smoke test and release screenshots | 9 |
| `fork/docs/screenshots/v1.25.1-fork.1/*.png` | Screens the first release was checked against | 13 |
| `fork/handoffs/active/PA-UP-001-app-check.md` | Handoff for the upstream App Check pull request | 13 |

---

### Task 1: Repository settings and rulesets (PA-FND-001)

Runs after this plan is committed to `app` and before any other task. Nothing in the tree changes, so there is no pull request; the results go into the PA-FND-002 pull request body.

**Files:**
- Create (outside the repo): `$env:TEMP\opencode\ruleset-app.json`, `ruleset-main.json`, `ruleset-release-tags.json`

**Interfaces:**
- Consumes: the plan commit on `origin/app`.
- Produces: default branch `app`; rulesets named `app`, `main`, `release-tags`; label `upstream-sync`; read-only default `GITHUB_TOKEN`. Task 8 updates the `app` ruleset by name.

- [ ] **Step 1: Preflight**

```powershell
gh auth status
git fetch origin
git log --oneline -1 origin/app -- fork/docs/plans/2026-12-27-fork-foundation-plan.md
gh api repos/utkarshq/phoneagent/rulesets --jq 'length'
gh repo set-default utkarshq/phoneagent
gh repo set-default --view
gh repo view --json nameWithOwner --jq .nameWithOwner
```

Expected: logged in as `utkarshq`; the log line shows the plan commit; the ruleset count is `0`; the last two commands print `utkarshq/phoneagent` (before this step they resolved to `a-ghorbani/pocketpal-ai`).

- [ ] **Step 2: Repository settings**

```powershell
gh repo edit utkarshq/phoneagent --default-branch app --description "Unofficial fork of PocketPal AI: private on-device AI for Android. Not affiliated with PocketPal AI." --enable-issues --enable-wiki=false --enable-projects=false --enable-merge-commit --enable-squash-merge=false --enable-rebase-merge=false --delete-branch-on-merge
gh api repos/utkarshq/phoneagent --jq '{default_branch, description, has_issues, has_wiki, has_projects, allow_merge_commit, allow_squash_merge, allow_rebase_merge, delete_branch_on_merge}'
```

Expected: `default_branch` `app`, the description above, `has_issues` true, `has_wiki` false, `has_projects` false, `allow_merge_commit` true, `allow_squash_merge` false, `allow_rebase_merge` false, `delete_branch_on_merge` true.

- [ ] **Step 3: Actions and token permissions**

```powershell
gh api -X PUT repos/utkarshq/phoneagent/actions/permissions -F enabled=true -f allowed_actions=all
gh api -X PUT repos/utkarshq/phoneagent/actions/permissions/workflow -f default_workflow_permissions=read -F can_approve_pull_request_reviews=false
gh api repos/utkarshq/phoneagent/actions/permissions/workflow
```

Expected: `{"default_workflow_permissions":"read","can_approve_pull_request_reviews":false}`.

- [ ] **Step 4: Disable upstream workflows**

```powershell
gh api repos/utkarshq/phoneagent/actions/workflows --jq '.workflows[] | [.path, .state] | @tsv'
```

For each of `.github/workflows/ci.yml`, `e2e-tests.yml`, `l10n-upload.yml`, and `release.yml` whose state is `active`, run `gh workflow disable <file name> --repo utkarshq/phoneagent`. The states `disabled_fork` and `disabled_manually` are acceptable; `active` is not.

On 2026-12-27 the list was empty: GitHub had not registered the fork's workflows. If it is still empty, note "upstream workflows not registered yet" in the PA-FND-002 pull request body and rerun this step after Task 2 merges and again during Task 3. If GitHub registers workflows in the `disabled_fork` state, fork workflows may start in that state too; Task 3 enables them.

- [ ] **Step 5: Label**

```powershell
gh label create upstream-sync --repo utkarshq/phoneagent --color 0E8A16 --description "Upstream main is ahead of the fork's main" --force
```

- [ ] **Step 6: Write the ruleset payloads**

```powershell
$dir = Join-Path $env:TEMP 'opencode'
[IO.File]::WriteAllText("$dir\ruleset-app.json", @'
{
  "name": "app",
  "target": "branch",
  "enforcement": "active",
  "bypass_actors": [],
  "conditions": {"ref_name": {"include": ["refs/heads/app"], "exclude": []}},
  "rules": [
    {"type": "deletion"},
    {"type": "non_fast_forward"},
    {
      "type": "pull_request",
      "parameters": {
        "required_approving_review_count": 0,
        "dismiss_stale_reviews_on_push": false,
        "require_code_owner_review": false,
        "require_last_push_approval": false,
        "required_review_thread_resolution": false,
        "allowed_merge_methods": ["merge"]
      }
    }
  ]
}
'@)
[IO.File]::WriteAllText("$dir\ruleset-main.json", @'
{
  "name": "main",
  "target": "branch",
  "enforcement": "active",
  "bypass_actors": [],
  "conditions": {"ref_name": {"include": ["refs/heads/main"], "exclude": []}},
  "rules": [{"type": "deletion"}, {"type": "non_fast_forward"}]
}
'@)
[IO.File]::WriteAllText("$dir\ruleset-release-tags.json", @'
{
  "name": "release-tags",
  "target": "tag",
  "enforcement": "active",
  "bypass_actors": [],
  "conditions": {"ref_name": {"include": ["refs/tags/v*"], "exclude": []}},
  "rules": [{"type": "update"}, {"type": "deletion"}, {"type": "non_fast_forward"}]
}
'@)
```

- [ ] **Step 7: Create or update the rulesets**

```powershell
$existing = gh api repos/utkarshq/phoneagent/rulesets | Out-String | ConvertFrom-Json
foreach ($name in 'app', 'main', 'release-tags') {
  $file = Join-Path $dir "ruleset-$name.json"
  $match = $existing | Where-Object name -eq $name
  if ($match) { gh api -X PUT "repos/utkarshq/phoneagent/rulesets/$($match.id)" --input $file --jq '{id, name, enforcement}' }
  else { gh api -X POST repos/utkarshq/phoneagent/rulesets --input $file --jq '{id, name, enforcement}' }
}
```

Expected: three objects with `"enforcement":"active"`.

- [ ] **Step 8: Verify the effective rules**

```powershell
gh api repos/utkarshq/phoneagent/rules/branches/app --jq '[.[].type] | sort'
(gh api repos/utkarshq/phoneagent/rules/branches/app | Out-String | ConvertFrom-Json) | Where-Object type -eq 'pull_request' | ForEach-Object { $_.parameters | ConvertTo-Json -Compress }
gh api repos/utkarshq/phoneagent/rules/branches/main --jq '[.[].type] | sort'
gh api repos/utkarshq/phoneagent/rulesets --jq '.[] | {name, target, enforcement}'
```

Expected: `["deletion","non_fast_forward","pull_request"]`; `required_approving_review_count` 0 and `allowed_merge_methods` `["merge"]`; `["deletion","non_fast_forward"]`; `release-tags` with target `tag`.

- [ ] **Step 9: Review**

Give the GPT reviewer the output of Steps 1–8 and spec §1 "GitHub settings". Fix any CRITICAL or HIGH finding and rerun the affected step. Keep the reviewer's report: its verdict and findings become the `Task 1 settings` block of the PA-FND-002 review record, with the reviewed commit `settings output` and each fixed finding ending in `-> Step <n> rerun`.

---

### Task 2: Coordination scaffolding (PA-FND-002)

**Files:**
- Modify: `AGENTS.md` (prepend one line; first hook)
- Create: `fork/AGENTS.md`, `fork/STATUS.md`, `fork/DELTA.md`, `fork/CHANGELOG.md`, `fork/handoffs/README.md`, `fork/handoffs/active/.gitkeep`, `fork/.gitattributes`, `fork/.gitignore`

**Interfaces:**
- Produces: the `fork/DELTA.md` format that Task 3's `parseDelta()` reads: rows `| \`<path>\` | ... |` under the exact headings `## Hooks in upstream files` and `## Disabled upstream workflows`. The `fork/CHANGELOG.md` heading `## 1.25.1-fork.1` that Task 10's `extractChangelogSection()` reads. The `fork/STATUS.md` table every later task updates.

- [ ] **Step 1: Create the branch**

```powershell
git fetch origin
git switch -c feature/PA-FND-002-scaffolding origin/app
```

- [ ] **Step 2: Prepend the pointer to `AGENTS.md`**

Insert this as the new first line, directly above `# Agent Instructions`, with no blank line between them:

```markdown
> PhoneAgent fork: read [fork/AGENTS.md](fork/AGENTS.md) first. It overrides this file where they differ.
```

Run `git diff origin/main -- AGENTS.md`. Expected: exactly one added line and no removed lines.

- [ ] **Step 3: Write `fork/AGENTS.md`**

````markdown
# PhoneAgent fork: agent rules

Read this file before any work on the fork. It overrides the root `AGENTS.md` where they differ. Follow the root file for anything sent upstream.

## The repository

- `utkarshq/phoneagent` is an unofficial public fork of `a-ghorbani/pocketpal-ai`, released as PhoneAgent.
- `main` mirrors upstream exactly. `app` is the default branch and the product.
- Specs: `fork/docs/specs/`. Plans: `fork/docs/plans/`. Decisions: `fork/docs/decisions/`.
- Work board: `fork/STATUS.md`. Open cross-session contracts: `fork/handoffs/active/`.
- Sync, patch refresh, and release procedures: `fork/docs/maintaining.md`. Building, including Windows setup: `fork/docs/building.md`.

## Where changes go

- Fork-owned paths: `fork/**`, `.github/README.md`, `.github/workflows/fork-*.yml`. Put fork code there.
- Upstream files get small hooks only, each with a row in `fork/DELTA.md`. The delta guard fails when the rows and the branch disagree. Add a hook only when no fork-owned alternative exists, and say why in the pull request.
- Branding never edits upstream source or `src/locales/*.json`. Change `fork/brand/strings.json` or `fork/brand/code.json`; Metro applies them when it bundles.
- Modules that Metro loads are CommonJS `.js` and must pass `corepack yarn lint`. Scripts and tests are Node ESM `.mjs`; tests are named `*.test.mjs`.
- No new dependencies. `package.json` and `yarn.lock` stay upstream's; fork scripts use Node built-ins only.
- Upstream's `.gitignore` ignores `workflows/`. Add a new fork workflow once with `git add -f`.
- Keep LF line endings. Never edit `fork/patches/*.patch` by hand; regenerate it (`fork/docs/maintaining.md`).

## Branches and pull requests

- Work IDs are `PA-<TRACK>-<NNN>`; `FND` is the foundation track. Branch from `origin/app` as `feature/PA-<TRACK>-<NNN>-<slug>`.
- Every change reaches `app` through a pull request merged with a merge commit. Never squash, rebase, or force-push.
- Never push to `main`. It changes only through `gh repo sync utkarshq/phoneagent --branch main`, never with `--force`.
- Upstream syncs use a `sync/<upstream-version>` branch and the procedure in `fork/docs/maintaining.md`.
- Contributions to upstream branch from `main` as `upstream/<slug>` and follow the root `AGENTS.md`. The owner approves each one before anyone opens it.

## Commands

Run from the repository root.

| Purpose | Command |
|---|---|
| Install; applies and checks the fork patch | `corepack yarn install --frozen-lockfile` on Linux and CI; on Windows, the Windows install in `fork/docs/building.md` |
| Upstream checks | `corepack yarn lint`, `corepack yarn typecheck`, `corepack yarn test` |
| Fork tests | `node fork/scripts/test.mjs` |
| Delta guard | `node fork/scripts/check-delta.mjs` |
| Brand guard | `node fork/scripts/check-brand.mjs` |
| Bundle guard | `node fork/scripts/check-bundle.mjs <bundle>` after `react-native bundle` (see `fork/docs/building.md`) |
| Fork version | `node fork/scripts/version.mjs` |
| Pre-tag check | `node fork/scripts/check-release.mjs --tag v<versionName>` |

## Gates for every change

1. Deterministic checks pass: the commands above that apply, plus the task's own.
2. A reviewer from a different model family than the author finds no open CRITICAL or HIGH issue.
3. Runtime or visual checks pass where users would see the change.

- The same failure twice: escalate to a stronger model. After four fix cycles on one defect, stop and report the evidence and options to the owner.
- One implementation session per worktree.
- Never claim a check you did not run. Pull request descriptions list each command and its result.

## Roles

The repository records roles, not model IDs. Re-verify model IDs at the start of each session.

| Role | Model family |
|---|---|
| Orchestrator and planner | Anthropic |
| Recon | Anthropic, small model |
| Builder: Gradle, CI, shell | GPT |
| Builder: TypeScript, Kotlin, tests | Anthropic |
| Reviewer of Anthropic-authored work | GPT |
| Reviewer of GPT-authored work | Anthropic, not the builder's model |
| Visual verifier for screenshots | Google |

No model family approves work written by its own family.

## Never

- Commit signing keys, passwords, `google-services.json`, or model weights.
- Approve deployments of the `release` environment. Only the owner approves them.
- Sign release APKs in Gradle or on a PC. Only the `release` job signs.
- Change the package ID `io.github.utkarshq.phoneagent`.
- Move or delete tags matching `v*`.
- Set `PLUS_STORE_GATE` in fork builds.

## Handoffs

- One file per unfinished cross-session contract in `fork/handoffs/active/`, named `<work ID>-<slug>.md`, in the format in `fork/handoffs/README.md`.
- The pull request that completes the work deletes the file.
````

- [ ] **Step 4: Write `fork/handoffs/README.md` and `fork/handoffs/active/.gitkeep`**

```markdown
# Handoffs

A handoff is a contract between sessions: work one session leaves for another. Open handoffs live in `active/`, one file each, named `<work ID>-<slug>.md`. The pull request that completes the work deletes the file.

Each file has these sections:

- **Work ID and title**
- **From and to:** the role that wrote it and the role that picks it up
- **State:** what is done, with commit SHAs or pull request links
- **Next:** the exact next steps
- **Pass/fail contract:** the commands or observations that prove the work is done
- **Blockers:** what waits on the owner or on another work ID
```

`fork/handoffs/active/.gitkeep` is an empty file.

- [ ] **Step 5: Write `fork/STATUS.md`**

```markdown
# Status

Work board for the PhoneAgent fork: one row per work ID. States: `todo`, `in progress`, `in review`, `done`, `blocked`. Update the row in the same pull request as the work.

| ID | Work | Owner (role) | Branch | State | Blockers |
|---|---|---|---|---|---|
| PA-FND-001 | Repository settings and rulesets | Orchestrator | none | done | none |
| PA-FND-002 | Coordination scaffolding | Builder: TS, Kotlin, tests | `feature/PA-FND-002-scaffolding` | done | none |
| PA-FND-003 | Fork tests, delta guard, `checks` workflow | Builder: TS, Kotlin, tests | | todo | |
| PA-FND-004 | Brand data, overlays, brand guard | Builder: TS, Kotlin, tests | | todo | |
| PA-FND-005 | Metro integration and bundle guard | Builder: TS, Kotlin, tests | | todo | |
| PA-FND-006 | Fork patch and postinstall | Builder: Gradle, CI, shell | | todo | |
| PA-FND-007 | Gradle overrides, version, launcher icon | Builder: Gradle, CI, shell | | todo | |
| PA-FND-008 | `apk` workflow and APK guard | Builder: Gradle, CI, shell | | todo | |
| PA-FND-009 | App Check hook and services audit | Builder: TS, Kotlin, tests | | todo | |
| PA-FND-010 | Release guard and release jobs | Builder: Gradle, CI, shell | | todo | |
| PA-FND-011 | Upstream watch, docs, ADRs | Builder: TS, Kotlin, tests | | todo | |
| PA-FND-012 | Signing key, release environment, first prerelease | Orchestrator | | todo | Owner approves the `release` deployment |
| PA-FND-013 | Emulator smoke test, archive, close-out | Orchestrator | | todo | |
```

- [ ] **Step 6: Write `fork/DELTA.md`**

```markdown
# Upstream delta

Every upstream file the fork changes, and every upstream workflow it disables. `node fork/scripts/check-delta.mjs` compares this file with the branch and fails when they disagree. Fork-owned paths (`fork/**`, `.github/README.md`, `.github/workflows/fork-*.yml`) are not listed.

## Hooks in upstream files

| File | Hook | Upstream PR |
|---|---|---|
| `AGENTS.md` | Prepends one line that points agents to `fork/AGENTS.md` | No |

## Disabled upstream workflows

Disabled with `gh workflow disable`. The files stay in the tree, so syncs never conflict on them.

| Workflow file | Name | Why it is disabled |
|---|---|---|
| `.github/workflows/ci.yml` | CI Pipeline | Targets upstream's `main`; fork CI is `fork-checks.yml` and `fork-apk.yml` |
| `.github/workflows/e2e-tests.yml` | E2E Android Build (manual) | Needs upstream's device farm and secrets; the fork does not run E2E |
| `.github/workflows/l10n-upload.yml` | Upload translations to Weblate | Would upload strings to upstream's Weblate project |
| `.github/workflows/release.yml` | Release Workflow | Upstream's store release; the fork releases through `fork-apk.yml` |
```

- [ ] **Step 7: Write `fork/CHANGELOG.md`**

```markdown
# Changelog

Fork-only changes, newest release first. The release job publishes the section whose heading matches the release's versionName, so every release needs a section here before its tag. Upstream changes are in [PocketPal AI's releases](https://github.com/a-ghorbani/pocketpal-ai/releases).

## 1.25.1-fork.1

First PhoneAgent prerelease, based on PocketPal AI 1.25.1.
```

- [ ] **Step 8: Write `fork/.gitattributes` and `fork/.gitignore`**

`fork/.gitattributes`:

```gitattributes
* text=auto eol=lf
*.patch -text
*.png binary
*.jar binary
*.p12 binary
```

`fork/.gitignore`:

```gitignore
generated/
```

- [ ] **Step 9: Verify**

```powershell
(Get-Content fork/AGENTS.md).Count
git check-attr text eol -- fork/scripts/verify-apk.sh fork/patches/llama.rn+0.13.0-rc.11.patch
git check-ignore -v fork/generated/src/locales/en.json
git diff --stat origin/app
```

Expected: a line count of at most 120; `verify-apk.sh: text: auto`, `verify-apk.sh: eol: lf`, `...patch: text: unset`; the ignore rule `fork/.gitignore:1:generated/`; changes only in `AGENTS.md` and `fork/`.

- [ ] **Step 10: Commit, rerun Task 1 Step 4, and open the pull request**

```powershell
git add AGENTS.md fork
git commit -m "chore(fork): add agent rules, status board, delta inventory, and changelog"
git push -u origin HEAD
```

Rerun Task 1 Step 4. Open the pull request with the Task 1 results (Steps 2–8 output) and this task's verification output in the body, follow the execution protocol, and merge.

---

### Task 3: Fork test runner, delta guard, and the `checks` workflow (PA-FND-003)

**Files:**
- Create: `fork/scripts/lib/paths.mjs`, `fork/scripts/lib/paths.test.mjs`, `fork/scripts/lib/git.mjs`, `fork/scripts/lib/git.test.mjs`, `fork/scripts/test.mjs`, `fork/scripts/lib/delta.mjs`, `fork/scripts/lib/delta.test.mjs`, `fork/scripts/check-delta.mjs`, `.github/workflows/fork-checks.yml`
- Modify: `fork/STATUS.md`

**Interfaces:**
- Consumes: the `fork/DELTA.md` format from Task 2.
- Produces:
  - `paths.mjs`: `export const forkDir: string`, `export const repoRoot: string` (absolute, no trailing separator).
  - `git.mjs`: `git(args: string[], {cwd = repoRoot, allowFailure = false} = {}): string | null` (stdout; `null` only when `allowFailure` and git fails), `splitNul(output: string): string[]`.
  - `delta.mjs`: `isForkOwned(path: string): boolean`, `parseDelta(markdown: string): {hooks: string[], disabledWorkflows: string[]}`, `checkDelta({changedPaths, workflowFiles, delta}): string[]` (failure messages; empty means pass).
  - `fork-checks.yml` with job `checks`. Tasks 4, 5, and 6 add steps to it.

- [ ] **Step 1: Branch and install dependencies**

```powershell
git fetch origin
git switch -c feature/PA-FND-003-checks origin/app
```

Then run the environment block and the Windows install block from "Local environment (Windows)". Expected: as stated there. Later tasks need `node_modules` for lint, Prettier, Metro, and Gradle.

- [ ] **Step 2: Write `fork/scripts/lib/paths.mjs`**

```js
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

export const forkDir = resolve(fileURLToPath(new URL('../..', import.meta.url)));
export const repoRoot = resolve(forkDir, '..');
```

- [ ] **Step 3: Write the failing tests for `paths.mjs` and `git.mjs`**

`fork/scripts/lib/paths.test.mjs`:

```js
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {basename, join} from 'node:path';
import {test} from 'node:test';
import {forkDir, repoRoot} from './paths.mjs';

test('forkDir is the fork directory inside repoRoot', () => {
  assert.equal(basename(forkDir), 'fork');
  assert.equal(join(repoRoot, 'fork'), forkDir);
  assert.ok(existsSync(join(repoRoot, 'package.json')));
});
```

`fork/scripts/lib/git.test.mjs`:

```js
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {test} from 'node:test';
import {git, splitNul} from './git.mjs';
import {repoRoot} from './paths.mjs';

test('splitNul drops empty entries', () => {
  assert.deepEqual(splitNul('a\0b c\0\0'), ['a', 'b c']);
  assert.deepEqual(splitNul(''), []);
});

test('git runs in the repository root', () => {
  assert.equal(resolve(git(['rev-parse', '--show-toplevel']).trim()), repoRoot);
});

test('git throws with stderr, or returns null when allowed to fail', () => {
  assert.throws(() => git(['rev-parse', '--verify', 'refs/heads/no-such-branch']), /git rev-parse --verify .* failed/);
  assert.equal(git(['rev-parse', '--verify', 'refs/heads/no-such-branch'], {allowFailure: true}), null);
});
```

- [ ] **Step 4: Write `fork/scripts/test.mjs` and confirm the tests fail**

```js
import {spawnSync} from 'node:child_process';
import {readdirSync} from 'node:fs';
import {join, relative, sep} from 'node:path';
import {forkDir, repoRoot} from './lib/paths.mjs';

const SKIPPED_DIRECTORIES = new Set(['generated', 'node_modules']);

function findTests(directory) {
  const found = [];
  for (const entry of readdirSync(directory, {withFileTypes: true})) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRECTORIES.has(entry.name)) {
        found.push(...findTests(path));
      }
    } else if (entry.name.endsWith('.test.mjs')) {
      found.push(relative(repoRoot, path).split(sep).join('/'));
    }
  }
  return found;
}

const files = findTests(forkDir).sort();
if (files.length === 0) {
  console.error('fork/scripts/test.mjs: found no fork/**/*.test.mjs files');
  process.exit(1);
}
console.log(`Running ${files.length} fork test file(s):\n  ${files.join('\n  ')}`);
const result = spawnSync(process.execPath, ['--test', ...files], {
  cwd: repoRoot,
  stdio: 'inherit',
});
process.exit(result.status ?? 1);
```

Run: `node fork/scripts/test.mjs`. Expected: FAIL, because `git.mjs` does not exist yet (`ERR_MODULE_NOT_FOUND`).

- [ ] **Step 5: Write `fork/scripts/lib/git.mjs` and run the tests**

```js
import {execFileSync} from 'node:child_process';
import {repoRoot} from './paths.mjs';

export function git(args, {cwd = repoRoot, allowFailure = false} = {}) {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    if (allowFailure) {
      return null;
    }
    const detail = error.stderr ? String(error.stderr).trim() : error.message;
    throw new Error(`git ${args.join(' ')} failed: ${detail}`);
  }
}

export function splitNul(output) {
  return output.split('\0').filter(Boolean);
}
```

Run: `node fork/scripts/test.mjs`. Expected: PASS, 2 files.

- [ ] **Step 6: Write the failing delta tests**

`fork/scripts/lib/delta.test.mjs`:

```js
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {test} from 'node:test';
import {checkDelta, isForkOwned, parseDelta} from './delta.mjs';
import {git, splitNul} from './git.mjs';
import {forkDir} from './paths.mjs';

const DELTA = [
  '# Upstream delta',
  '',
  '## Hooks in upstream files',
  '',
  '| File | Hook | Upstream PR |',
  '|---|---|---|',
  '| `AGENTS.md` | pointer | No |',
  '| `metro.config.js` | wrapper | No |',
  '',
  '## Disabled upstream workflows',
  '',
  '| Workflow file | Name | Why it is disabled |',
  '|---|---|---|',
  '| `.github/workflows/ci.yml` | CI Pipeline | fork CI |',
  '',
].join('\n');

const base = {
  changedPaths: ['AGENTS.md', 'metro.config.js', 'fork/STATUS.md', '.github/workflows/fork-checks.yml'],
  workflowFiles: ['.github/workflows/ci.yml', '.github/workflows/fork-checks.yml'],
};

test('isForkOwned covers exactly the fork-owned paths', () => {
  assert.equal(isForkOwned('fork/DELTA.md'), true);
  assert.equal(isForkOwned('.github/README.md'), true);
  assert.equal(isForkOwned('.github/workflows/fork-apk.yml'), true);
  assert.equal(isForkOwned('.github/workflows/ci.yml'), false);
  assert.equal(isForkOwned('.github/workflows/nested/fork-x.yml'), false);
  assert.equal(isForkOwned('forked/file.js'), false);
  assert.equal(isForkOwned('README.md'), false);
});

test('parseDelta reads both tables', () => {
  assert.deepEqual(parseDelta(DELTA), {
    hooks: ['AGENTS.md', 'metro.config.js'],
    disabledWorkflows: ['.github/workflows/ci.yml'],
  });
});

test('parseDelta rejects a missing section and duplicate rows', () => {
  assert.throws(() => parseDelta('## Hooks in upstream files\n'), /Disabled upstream workflows/);
  assert.throws(() => parseDelta(DELTA.replace('| `metro.config.js`', '| `AGENTS.md`')), /twice/);
});

test('checkDelta passes when hooks and workflows match', () => {
  assert.deepEqual(checkDelta({...base, delta: parseDelta(DELTA)}), []);
});

test('checkDelta reports an unlisted upstream change', () => {
  const changedPaths = [...base.changedPaths, 'src/App.tsx'];
  assert.deepEqual(checkDelta({...base, changedPaths, delta: parseDelta(DELTA)}), [
    'src/App.tsx differs from upstream but is not listed in fork/DELTA.md',
  ]);
});

test('checkDelta reports a listed hook that no longer differs', () => {
  assert.deepEqual(checkDelta({...base, changedPaths: ['AGENTS.md'], delta: parseDelta(DELTA)}), [
    'metro.config.js is listed in fork/DELTA.md but does not differ from upstream',
  ]);
});

test('checkDelta reports an unlisted upstream workflow and a stale disabled entry', () => {
  const workflowFiles = ['.github/workflows/new.yml', '.github/workflows/fork-checks.yml'];
  const failures = checkDelta({...base, workflowFiles, delta: parseDelta(DELTA)});
  assert.equal(failures.length, 2);
  assert.match(failures[0], /^\.github\/workflows\/new\.yml is an upstream workflow/);
  assert.match(failures[1], /^\.github\/workflows\/ci\.yml is listed as a disabled workflow but is not in the tree/);
});

test('checkDelta rejects fork-owned paths listed as hooks', () => {
  const delta = {hooks: ['fork/AGENTS.md'], disabledWorkflows: []};
  assert.deepEqual(checkDelta({changedPaths: ['fork/AGENTS.md'], workflowFiles: [], delta}), [
    'fork/AGENTS.md is fork-owned and must not be listed as a hook',
  ]);
});

test('the committed fork/DELTA.md lists exactly the upstream workflows in the tree', () => {
  const delta = parseDelta(readFileSync(join(forkDir, 'DELTA.md'), 'utf8'));
  assert.ok(delta.hooks.includes('AGENTS.md'));
  const upstreamWorkflows = splitNul(git(['ls-tree', '-r', '--name-only', '-z', 'HEAD', '--', '.github/workflows']))
    .filter(path => !isForkOwned(path))
    .sort();
  assert.ok(upstreamWorkflows.length > 0);
  assert.deepEqual([...delta.disabledWorkflows].sort(), upstreamWorkflows);
});
```

Run: `node fork/scripts/test.mjs`. Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `delta.mjs`.

- [ ] **Step 7: Write `fork/scripts/lib/delta.mjs` and run the tests**

```js
const FORK_WORKFLOW = /^\.github\/workflows\/fork-[^/]+\.yml$/;
const SECTIONS = new Map([
  ['## Hooks in upstream files', 'hooks'],
  ['## Disabled upstream workflows', 'disabledWorkflows'],
]);
const ROW = /^\|\s*`([^`]+)`\s*\|/;

export function isForkOwned(path) {
  return path.startsWith('fork/') || path === '.github/README.md' || FORK_WORKFLOW.test(path);
}

export function parseDelta(markdown) {
  const result = {hooks: [], disabledWorkflows: []};
  const seen = new Set();
  let section = null;
  for (const line of markdown.split(/\r?\n/)) {
    if (line.startsWith('## ')) {
      section = SECTIONS.get(line.trim()) ?? null;
      if (section) {
        seen.add(section);
      }
      continue;
    }
    const row = section ? ROW.exec(line) : null;
    if (row) {
      if (result[section].includes(row[1])) {
        throw new Error(`fork/DELTA.md lists ${row[1]} twice`);
      }
      result[section].push(row[1]);
    }
  }
  for (const [heading, key] of SECTIONS) {
    if (!seen.has(key)) {
      throw new Error(`fork/DELTA.md is missing the "${heading}" section`);
    }
  }
  return result;
}

export function checkDelta({changedPaths, workflowFiles, delta}) {
  const failures = [];
  const changedUpstream = new Set(changedPaths.filter(path => !isForkOwned(path)));
  const hooks = new Set(delta.hooks);
  for (const path of [...changedUpstream].sort()) {
    if (!hooks.has(path)) {
      failures.push(`${path} differs from upstream but is not listed in fork/DELTA.md`);
    }
  }
  for (const path of [...hooks].sort()) {
    if (isForkOwned(path)) {
      failures.push(`${path} is fork-owned and must not be listed as a hook`);
    } else if (!changedUpstream.has(path)) {
      failures.push(`${path} is listed in fork/DELTA.md but does not differ from upstream`);
    }
  }
  const disabled = new Set(delta.disabledWorkflows);
  const workflows = new Set(workflowFiles);
  for (const path of [...workflows].sort()) {
    if (!isForkOwned(path) && !disabled.has(path)) {
      failures.push(
        `${path} is an upstream workflow that fork/DELTA.md does not list as disabled; disable it with gh workflow disable and list it`,
      );
    }
  }
  for (const path of [...disabled].sort()) {
    if (!workflows.has(path)) {
      failures.push(`${path} is listed as a disabled workflow but is not in the tree`);
    }
  }
  return failures;
}
```

Run: `node fork/scripts/test.mjs`. Expected: PASS, 3 files.

- [ ] **Step 8: Write `fork/scripts/check-delta.mjs`**

```js
import {checkDelta, parseDelta} from './lib/delta.mjs';
import {git, splitNul} from './lib/git.mjs';

const args = process.argv.slice(2);
let baseRef = 'origin/main';
if (args.length > 0) {
  if (args.length !== 2 || args[0] !== '--base') {
    console.error('usage: node fork/scripts/check-delta.mjs [--base <ref>]');
    process.exit(2);
  }
  baseRef = args[1];
}

const mergeBase = git(['merge-base', baseRef, 'HEAD']).trim();
const changedPaths = splitNul(git(['diff', '--name-only', '--no-renames', '-z', mergeBase, 'HEAD']));
const workflowFiles = splitNul(git(['ls-tree', '-r', '--name-only', '-z', 'HEAD', '--', '.github/workflows']));
const delta = parseDelta(git(['show', 'HEAD:fork/DELTA.md']));
const failures = checkDelta({changedPaths, workflowFiles, delta});

console.log(
  `Delta guard: merge-base ${mergeBase.slice(0, 12)} with ${baseRef}; ${changedPaths.length} changed path(s); ` +
    `${delta.hooks.length} hook(s); ${delta.disabledWorkflows.length} disabled upstream workflow(s).`,
);
if (failures.length > 0) {
  for (const failure of failures) {
    console.error(`::error::${failure}`);
  }
  process.exit(1);
}
console.log('Delta guard passed.');
```

The guard reads committed state (`HEAD`), so commit before running it.

- [ ] **Step 9: Write `.github/workflows/fork-checks.yml`**

```yaml
name: Fork checks

on:
  pull_request:
    branches: [app]
  push:
    branches: [app]

permissions:
  contents: read

concurrency:
  group: fork-checks-${{ github.event.pull_request.number || github.ref }}
  cancel-in-progress: true

jobs:
  checks:
    runs-on: ubuntu-24.04
    timeout-minutes: 45
    defaults:
      run:
        shell: bash
    env:
      HUSKY: '0'
      RNLLAMA_SKIP_POSTINSTALL: '1'
    steps:
      - uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6
        with:
          fetch-depth: 0
          persist-credentials: false

      - uses: actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38 # v6
        with:
          node-version-file: .nvmrc

      - name: Install dependencies
        run: corepack yarn install --frozen-lockfile --non-interactive

      - name: Lint
        run: corepack yarn lint

      - name: Typecheck
        run: corepack yarn typecheck

      - name: Jest
        run: corepack yarn test --ci

      - name: Fork tests
        run: node fork/scripts/test.mjs

      - name: Delta guard
        run: node fork/scripts/check-delta.mjs
```

- [ ] **Step 10: Commit and run the guards locally**

```powershell
git add fork/scripts
git add -f .github/workflows/fork-checks.yml
git commit -m "ci(fork): add fork test runner, delta guard, and checks workflow"
node fork/scripts/test.mjs
node fork/scripts/check-delta.mjs
node fork/scripts/check-delta.mjs --base ae0e9438~1
corepack yarn typecheck
```

Expected: tests PASS; the delta guard passes against `origin/main` (one hook, `AGENTS.md`); against `ae0e9438~1` it FAILS and lists the files of upstream commit `ae0e9438` as unlisted (proof that it detects upstream-path changes); typecheck passes with the new `.mjs` files in the tree. If typecheck reports `import.meta` in `paths.mjs`, replace both exports with a `git rev-parse --show-toplevel` lookup (`execFileSync`), keep the same names, and rerun.

- [ ] **Step 11: Push, open the pull request, and make sure `checks` runs**

Update `fork/STATUS.md` (PA-FND-003 `done`, branch name), commit, push, and open the pull request. Within five minutes, `gh run list --repo utkarshq/phoneagent --workflow fork-checks.yml --limit 1` must show a run. If it does not:

1. `gh api repos/utkarshq/phoneagent/actions/workflows --jq '.workflows[] | [.path, .state] | @tsv'`.
2. If `fork-checks.yml` shows `disabled_fork`, run `gh workflow enable fork-checks.yml --repo utkarshq/phoneagent`, then `gh pr close <n> --repo utkarshq/phoneagent` and `gh pr reopen <n> --repo utkarshq/phoneagent` to trigger it.
3. If no workflows are listed at all, stop and ask the owner to open `https://github.com/utkarshq/phoneagent/actions` and enable workflows for the fork. Then repeat step 2.

Then rerun Task 1 Step 4: all four upstream workflows must be in a non-`active` state before this pull request merges.

- [ ] **Step 12: Gate**

`checks` is green on the pull request. Review, merge, and confirm the post-merge `checks` run on `app` is green.

---

### Task 4: Brand data, overlay functions, and the brand guard (PA-FND-004)

Pure data and functions; nothing is wired into Metro until Task 5.

**Files:**
- Create: `fork/brand/brand.json`, `fork/brand/strings.json`, `fork/brand/code.json`, `fork/brand/overlay.js`, `fork/brand/overlay.test.mjs`, `fork/licenses/00-phoneagent.md`, `fork/licenses/10-pocketpal-ai.md`, `fork/licenses/20-loyal-runtime-patch.md`, `fork/licenses/apache-2.0.txt`, `fork/android/res/values/strings.xml`, `fork/scripts/lib/brand-check.mjs`, `fork/scripts/lib/brand-check.test.mjs`, `fork/scripts/check-brand.mjs`
- Modify: `.github/workflows/fork-checks.yml`, `fork/STATUS.md`

**Interfaces:**
- Consumes: `forkDir`, `repoRoot` from `fork/scripts/lib/paths.mjs`.
- Produces, from `fork/brand/overlay.js` (CommonJS; ESM files import it by name):
  - `BRAND_PATTERN: RegExp` (`/pocket\s*pal/i`), `NOTICES_FILE: string` (`'src/assets/licenses/phononThirdPartyNotices.json'`)
  - `readJson(file: string): any`, `loadBrand(forkDir: string): Brand` where `Brand = {displayName, repoUrl, privacyUrl, termsUrl}` (strings)
  - `render(template: string, brand: Brand): string` (replaces `{{displayName}}`, `{{repoUrl}}`, `{{privacyUrl}}`, `{{termsUrl}}`)
  - `getPath(data: object, dottedKey: string): any`
  - `overlayLocale(locale: string, data: object, strings: Strings, brand: Brand): object` (new object)
  - `overlayNotices(notices: string[], sections: string[]): string[]`
  - `renderNoticeSections(repoRoot: string, brand: Brand): string[]` (sorted `fork/licenses/*.md`, rendered, `{{include:<repo-relative path>}}` expanded)
  - `countOccurrences(text: string, literal: string): number`
  - `applyCodeOverlay(file: string, source: string, code: Code, brand: Brand): string` (throws when a count differs)
  - `buildOverlayFiles(repoRoot: string): Map<string, string>` (repo-relative source path → overlaid file content, for every `src/locales/*.json` and `NOTICES_FILE`)
- Produces, from `fork/scripts/lib/brand-check.mjs`: `checkStrings({strings, locales})`, `checkOverlay({strings, locales, brand})`, `checkCode({code, readSource})`, `checkSourceMentions({code, sources})`, `checkAndroidLabel({stringsXml, brand})`, each returning `string[]`; `isScannedSource(file: string): boolean`. `locales` is `Map<localeName, object>`, `readSource(file)` returns the text or `null`, `sources` is `Array<{file, text}>`.
- Data shapes: `strings.json` is `{rename: {[key]: {en, dropLocales?, reason?}}, rewrite: {[key]: {en, text}}, keep: {[key]: {en, reason}}}`. `code.json` is `{replace: [{file, from, to, count, reason}], keep: [{file, literal, count, reason}]}`.

- [ ] **Step 1: Branch**

```powershell
git fetch origin
git switch -c feature/PA-FND-004-brand origin/app
```

- [ ] **Step 2: Write the brand data**

`fork/brand/brand.json`:

```json
{
  "displayName": "PhoneAgent",
  "repoUrl": "https://github.com/utkarshq/phoneagent",
  "privacyUrl": "https://github.com/utkarshq/phoneagent/blob/app/fork/docs/privacy.md",
  "termsUrl": "https://github.com/utkarshq/phoneagent/blob/app/LICENSE"
}
```

`fork/brand/strings.json` (non-ASCII punctuation is written as JSON escapes on purpose; the guard compares parsed values):

```json
{
  "rename": {
    "settings.internetSearch.description": {
      "en": "Let Pals search the web with their own tools. Bring your own API key \u2014 PocketPal never holds your keys or routes your queries."
    },
    "settings.internetSearch.consentDescription": {
      "en": "When a Pal searches the web, your query is sent to the selected provider over the internet. When a Pal reads a page, the URL and page content may instead be sent to a default reader service (r.jina.ai) if the selected provider has no native reader. Keys and queries are never sent to PocketPal."
    },
    "about.tourDescription": {
      "en": "Replay the welcome screens to see what PocketPal AI offers."
    },
    "feedback.description": {
      "en": "Your voice matters! Tell us how PocketPal AI is helping you and what we can do to make it even more useful."
    },
    "feedback.useCase.label": {
      "en": "What are you using PocketPal AI for?"
    },
    "feedback.usageFrequency.label": {
      "en": "How often do you use PocketPal AI? (Optional)"
    },
    "components.chatEmptyPlaceholder.noModelsDescription": {
      "en": "Download a model to start chatting with PocketPal"
    },
    "components.chatEmptyPlaceholder.gettingReadyDescription": {
      "en": "We\u2019ll let you know the moment your pal can chat. Tap the banner up top to see how it\u2019s going.",
      "dropLocales": ["es"],
      "reason": "The Spanish text explains the PocketPal name as wordplay (tu amigo de bolsillo), so Spanish falls back to English."
    },
    "components.modelErrorReportSheet.privacyNote": {
      "en": "Help us improve PocketPal by sharing details about this error. Review below what will be shared - you can deselect any items you prefer not to include."
    },
    "components.modelErrorReportSheet.success.message": {
      "en": "Thank you for helping us improve PocketPal. Your report will help us fix this issue."
    },
    "camera.permissionMessage": {
      "en": "PocketPal needs camera access to analyze images"
    },
    "video.permissionMessage": {
      "en": "PocketPal needs camera access for video analysis"
    },
    "voiceAndSpeech.speakingNotificationTitle": {
      "en": "PocketPal is speaking"
    },
    "voiceMode.teaserBody": {
      "en": "Talk hands-free. It answers aloud.",
      "reason": "English does not mention the brand; the Portuguese translation does."
    },
    "onboarding.splash.brand": {
      "en": "PocketPal"
    },
    "onboarding.screen1.eyebrow": {
      "en": "Welcome to PocketPal"
    }
  },
  "rewrite": {
    "about.supportProjectDescription": {
      "en": "If you enjoy using PocketPal AI, please consider supporting the project by:",
      "text": "{{displayName}} is an unofficial fork of PocketPal AI by a-ghorbani, used under the MIT license. If you enjoy it, please consider supporting the original project by:"
    },
    "about.phononNoticesCredit": {
      "en": "Phonon voice model and voices by Gradium, licensed under Apache-2.0. Built on Pocket TTS and the Mimi codec by Kyutai.",
      "text": "{{displayName}} includes PocketPal AI by a-ghorbani (MIT) and the Loyal runtime patch by LoyalAI (Apache-2.0). Phonon voice model and voices by Gradium, licensed under Apache-2.0. Built on Pocket TTS and the Mimi codec by Kyutai."
    }
  },
  "keep": {
    "voiceMode.startLockedLabel": {
      "en": "Hands-free voice, PocketPal Plus",
      "reason": "Plus copy: isPlusAvailable() needs __PLUS_STORE_GATE__, which fork builds never set, so no Plus screen or locked state appears."
    },
    "plus.eyebrow": {
      "en": "PocketPal Plus",
      "reason": "Plus copy: isPlusAvailable() needs __PLUS_STORE_GATE__, which fork builds never set, so no Plus screen or locked state appears."
    },
    "plus.subline": {
      "en": "Plus keeps PocketPal free and open source. The extra features are our thanks.",
      "reason": "Plus copy: isPlusAvailable() needs __PLUS_STORE_GATE__, which fork builds never set, so no Plus screen or locked state appears."
    },
    "plus.unsupportedSubline": {
      "en": "Plus features don't run on this phone yet. You can still support PocketPal.",
      "reason": "Plus copy: isPlusAvailable() needs __PLUS_STORE_GATE__, which fork builds never set, so no Plus screen or locked state appears."
    },
    "plus.thanksHeadline": {
      "en": "Thank you for keeping PocketPal going.",
      "reason": "Plus copy: isPlusAvailable() needs __PLUS_STORE_GATE__, which fork builds never set, so no Plus screen or locked state appears."
    },
    "plus.sidebar.title": {
      "en": "PocketPal Plus",
      "reason": "Plus copy: isPlusAvailable() needs __PLUS_STORE_GATE__, which fork builds never set, so no Plus screen or locked state appears."
    }
  }
}
```

`fork/brand/code.json`:

```json
{
  "replace": [
    {
      "file": "src/screens/AboutScreen/AboutScreen.tsx",
      "from": "PocketPal AI",
      "to": "{{displayName}}",
      "count": 1,
      "reason": "App Info heading"
    },
    {
      "file": "src/screens/AboutScreen/AboutScreen.tsx",
      "from": "'https://pocketpal.dev/privacy-policy'",
      "to": "'{{privacyUrl}}'",
      "count": 1,
      "reason": "Privacy policy link"
    },
    {
      "file": "src/screens/AboutScreen/AboutScreen.tsx",
      "from": "'https://pocketpal.dev/terms'",
      "to": "'{{termsUrl}}'",
      "count": 1,
      "reason": "Terms link"
    },
    {
      "file": "src/utils/exportUtils.ts",
      "from": "'PocketPal AI Chat Export'",
      "to": "'{{displayName}} Chat Export'",
      "count": 1,
      "reason": "Share sheet message for chat exports"
    },
    {
      "file": "src/services/localApiServer/chatCompletion.ts",
      "from": "'No local model is loaded in PocketPal'",
      "to": "'No local model is loaded in {{displayName}}'",
      "count": 1,
      "reason": "Error that local API clients see"
    },
    {
      "file": "src/services/localApiServer/connection.ts",
      "from": "in PocketPal, Local API server.",
      "to": "in {{displayName}}, Local API server.",
      "count": 1,
      "reason": "Error that local API clients see"
    }
  ],
  "keep": [
    {
      "file": "src/utils/hfUserAgent.ts",
      "literal": "PocketPal/",
      "count": 1,
      "reason": "Hugging Face User-Agent; revisit at the brand gate"
    },
    {
      "file": "src/utils/palshub-template-parser.ts",
      "literal": "convertJsonSchemaToPocketPal",
      "count": 2,
      "reason": "Internal function name, never shown"
    },
    {
      "file": "src/__automation__/ttsAutomation.ts",
      "literal": "PocketPal runs language models on your phone, fully offline.",
      "count": 1,
      "reason": "E2E automation sample text, not part of user flows"
    }
  ]
}
```

`fork/android/res/values/strings.xml` (Gradle picks it up in Task 7; the brand guard checks it now):

```xml
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">PhoneAgent</string>
</resources>
```

- [ ] **Step 3: Write the notice sections**

Download the Apache License 2.0 text and check its hash:

```powershell
New-Item -ItemType Directory -Force fork/licenses | Out-Null
Invoke-WebRequest https://www.apache.org/licenses/LICENSE-2.0.txt -UseBasicParsing -OutFile fork/licenses/apache-2.0.txt
(Get-FileHash fork/licenses/apache-2.0.txt -Algorithm SHA256).Hash.ToLower()
```

Expected: `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30` (11,358 bytes).

`fork/licenses/00-phoneagent.md`:

```markdown
# {{displayName}}: unofficial fork notice

{{displayName}} is an unofficial fork of PocketPal AI by a-ghorbani. It is not affiliated with or endorsed by the PocketPal AI project. Source code: {{repoUrl}}

The next two sections give the licenses of PocketPal AI and of the Loyal runtime patch that {{displayName}} adds. The notices after them come from PocketPal AI.
```

`fork/licenses/10-pocketpal-ai.md`:

```markdown
# PocketPal AI (MIT License)

{{displayName}} is based on PocketPal AI (https://github.com/a-ghorbani/pocketpal-ai), distributed under the MIT License:

{{include:LICENSE}}
```

`fork/licenses/20-loyal-runtime-patch.md`:

```markdown
# Loyal runtime patch (Apache License 2.0)

{{displayName}} applies the Loyal runtime patch by LoyalAI: runtime/llama-cpp-explicit-post.patch from https://huggingface.co/LoyalAI/loyal-6gb at commit 5a1e0aadca6e25468146e0ef18e1f191102de693, licensed under the Apache License, Version 2.0. The LICENSE file of that repository carries the notice "Copyright 2026 Alibaba Cloud".

Changes made by {{displayName}}: it uses only the patch's changes to src/llama-context.cpp, src/llama-graph.cpp, src/llama-model.cpp, and src/llama-model.h, adapted to the llama.cpp sources vendored by llama.rn 0.13.0-rc.11, and leaves out its changes to the model conversion script and the CUDA backend. The adapted patch is fork/patches/llama.rn+0.13.0-rc.11.patch in {{repoUrl}}

{{include:fork/licenses/apache-2.0.txt}}
```

- [ ] **Step 4: Write the failing overlay tests**

`fork/brand/overlay.test.mjs`:

```js
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {forkDir, repoRoot} from '../scripts/lib/paths.mjs';
import {
  NOTICES_FILE,
  applyCodeOverlay,
  buildOverlayFiles,
  countOccurrences,
  getPath,
  loadBrand,
  overlayLocale,
  overlayNotices,
  readJson,
  render,
  renderNoticeSections,
} from './overlay.js';

const brand = {
  displayName: 'PhoneAgent',
  repoUrl: 'https://example.com/repo',
  privacyUrl: 'https://example.com/privacy',
  termsUrl: 'https://example.com/terms',
};

const strings = {
  rename: {
    'a.title': {en: 'Welcome to PocketPal'},
    'a.list': {en: ['Pocket Pal AI helps', 'other']},
    'b.pun': {en: 'Your pal is ready', dropLocales: ['es']},
  },
  rewrite: {'a.support': {en: 'Support PocketPal AI', text: '{{displayName}} is a fork.'}},
  keep: {'c.plus': {en: 'PocketPal Plus', reason: 'never shown'}},
};

const en = {
  a: {title: 'Welcome to PocketPal', support: 'Support PocketPal AI', list: ['Pocket Pal AI helps', 'other']},
  b: {pun: 'Your pal is ready'},
  c: {plus: 'PocketPal Plus'},
};

function tempRepo(files) {
  const root = mkdtempSync(join(tmpdir(), 'phoneagent-overlay-'));
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(join(root, file, '..'), {recursive: true});
    writeFileSync(join(root, file), content);
  }
  return root;
}

test('render fills brand variables and rejects unknown ones', () => {
  assert.equal(render('{{displayName}} at {{repoUrl}}', brand), 'PhoneAgent at https://example.com/repo');
  assert.throws(() => render('{{nope}}', brand), /Unknown template variable \{\{nope\}\}/);
});

test('overlayLocale renames, rewrites, and keeps in English without mutating input', () => {
  const before = JSON.stringify(en);
  const result = overlayLocale('en', en, strings, brand);
  assert.equal(JSON.stringify(en), before);
  assert.equal(result.a.title, 'Welcome to PhoneAgent');
  assert.deepEqual(result.a.list, ['PhoneAgent helps', 'other']);
  assert.equal(result.a.support, 'PhoneAgent is a fork.');
  assert.equal(result.b.pun, 'Your pal is ready');
  assert.equal(result.c.plus, 'PocketPal Plus');
});

test('overlayLocale drops listed locales, deletes rewrites, and renames any spelling', () => {
  const es = {a: {title: 'Bienvenido a pocketpal', support: 'Apoya PocketPal'}, b: {pun: 'Tu PocketPal'}};
  const result = overlayLocale('es', es, strings, brand);
  assert.equal(result.a.title, 'Bienvenido a PhoneAgent');
  assert.equal(getPath(result, 'a.support'), undefined);
  assert.equal(getPath(result, 'b.pun'), undefined);
});

test('overlayLocale leaves locales without the keys unchanged', () => {
  assert.deepEqual(overlayLocale('fr', {}, strings, brand), {});
});

test('overlayNotices puts fork sections first', () => {
  assert.deepEqual(overlayNotices(['upstream'], ['fork-a', 'fork-b']), ['fork-a', 'fork-b', 'upstream']);
});

test('loadBrand rejects values that are unsafe in JS string literals', () => {
  const root = tempRepo({'brand/brand.json': JSON.stringify({...brand, displayName: "Bad'Name"})});
  assert.throws(() => loadBrand(root), /displayName must use only/);
});

test('renderNoticeSections renders sorted .md files and expands includes', () => {
  const root = tempRepo({
    'LICENSE': 'MIT text\n',
    'fork/licenses/10-b.md': '# {{displayName}} B\n\n{{include:LICENSE}}\n',
    'fork/licenses/00-a.md': '# A\n',
    'fork/licenses/notes.txt': 'ignored',
  });
  assert.deepEqual(renderNoticeSections(root, brand), ['# A', '# PhoneAgent B\n\nMIT text']);
});

test('renderNoticeSections refuses includes outside the repository', () => {
  const root = tempRepo({'fork/licenses/00-a.md': '{{include:../outside.txt}}'});
  assert.throws(() => renderNoticeSections(root, brand), /outside the repository/);
});

test('applyCodeOverlay replaces exact literals and checks counts', () => {
  const code = {replace: [{file: 'src/x.ts', from: "'PocketPal AI'", to: "'{{displayName}}'", count: 1}], keep: []};
  assert.equal(applyCodeOverlay('src/x.ts', "const a = 'PocketPal AI';", code, brand), "const a = 'PhoneAgent';");
  assert.equal(applyCodeOverlay('src/y.ts', "'PocketPal AI'", code, brand), "'PocketPal AI'");
  assert.throws(() => applyCodeOverlay('src/x.ts', 'nothing', code, brand), /expected 1 occurrence/);
});

test('the real code overlay replaces the App Info heading and links', () => {
  const realBrand = loadBrand(forkDir);
  const code = readJson(join(forkDir, 'brand', 'code.json'));
  const file = 'src/screens/AboutScreen/AboutScreen.tsx';
  const result = applyCodeOverlay(file, readFileSync(join(repoRoot, file), 'utf8'), code, realBrand);
  assert.ok(!result.includes('PocketPal AI'));
  assert.ok(!result.includes('pocketpal.dev'));
  assert.ok(result.includes(realBrand.displayName));
  assert.ok(result.includes(`'${realBrand.privacyUrl}'`));
  assert.ok(result.includes(`'${realBrand.termsUrl}'`));
});

test('buildOverlayFiles overlays every locale and the notices', () => {
  const realBrand = loadBrand(forkDir);
  const files = buildOverlayFiles(repoRoot);
  const enResult = JSON.parse(files.get('src/locales/en.json'));
  assert.equal(enResult.onboarding.screen1.eyebrow, `Welcome to ${realBrand.displayName}`);
  const esResult = JSON.parse(files.get('src/locales/es.json'));
  assert.equal(getPath(esResult, 'components.chatEmptyPlaceholder.gettingReadyDescription'), undefined);
  const notices = JSON.parse(files.get(NOTICES_FILE));
  const upstream = readJson(join(repoRoot, NOTICES_FILE));
  assert.equal(notices.length, upstream.length + 3);
  assert.ok(notices[0].startsWith(`# ${realBrand.displayName}`));
  assert.ok(notices[1].includes(readFileSync(join(repoRoot, 'LICENSE'), 'utf8').trimEnd()));
  assert.ok(notices[2].includes(readFileSync(join(forkDir, 'licenses', 'apache-2.0.txt'), 'utf8').trimEnd()));
  assert.ok(notices[2].includes(`Changes made by ${realBrand.displayName}:`));
});

test('countOccurrences counts non-overlapping matches and rejects an empty literal', () => {
  assert.equal(countOccurrences('aaa', 'aa'), 1);
  assert.equal(countOccurrences('PocketPal and PocketPal', 'PocketPal'), 2);
  assert.throws(() => countOccurrences('abc', ''), /empty literal/);
});
```

Run: `node fork/scripts/test.mjs`. Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `overlay.js`.

- [ ] **Step 5: Write `fork/brand/overlay.js` and run the tests**

```js
'use strict';

const fs = require('fs');
const path = require('path');

const BRAND_PATTERN = /pocket\s*pal/i;
const RENAME_PATTERN = /pocket\s*pal(?:\s+ai\b)?/gi;
const TEMPLATE_KEYS = ['displayName', 'repoUrl', 'privacyUrl', 'termsUrl'];
const SAFE_VALUE = /^[A-Za-z0-9 ._:/-]+$/;
const NOTICES_FILE = 'src/assets/licenses/phononThirdPartyNotices.json';

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function loadBrand(forkDir) {
  const brand = readJson(path.join(forkDir, 'brand', 'brand.json'));
  for (const key of TEMPLATE_KEYS) {
    if (typeof brand[key] !== 'string' || !SAFE_VALUE.test(brand[key])) {
      throw new Error(
        `fork/brand/brand.json: ${key} must use only letters, digits, spaces, and . _ : / -`,
      );
    }
  }
  return brand;
}

function render(template, brand) {
  return template.replace(/\{\{(\w+)\}\}/g, (match, key) => {
    if (!TEMPLATE_KEYS.includes(key)) {
      throw new Error(`Unknown template variable ${match}`);
    }
    return brand[key];
  });
}

function getPath(data, key) {
  let node = data;
  for (const part of key.split('.')) {
    if (!isObject(node)) {
      return undefined;
    }
    node = node[part];
  }
  return node;
}

function setPath(data, key, value) {
  const parts = key.split('.');
  const last = parts.pop();
  let node = data;
  for (const part of parts) {
    if (!isObject(node[part])) {
      node[part] = {};
    }
    node = node[part];
  }
  node[last] = value;
}

function deletePath(data, key) {
  const parts = key.split('.');
  const last = parts.pop();
  const parent = parts.length > 0 ? getPath(data, parts.join('.')) : data;
  if (isObject(parent)) {
    delete parent[last];
  }
}

function renameValue(value, displayName) {
  if (typeof value === 'string') {
    return value.replace(RENAME_PATTERN, displayName);
  }
  if (Array.isArray(value)) {
    return value.map(item => renameValue(item, displayName));
  }
  return value;
}

function overlayLocale(locale, data, strings, brand) {
  const result = JSON.parse(JSON.stringify(data));
  for (const [key, entry] of Object.entries(strings.rename)) {
    const value = getPath(result, key);
    if (value === undefined) {
      continue;
    }
    if ((entry.dropLocales || []).includes(locale)) {
      deletePath(result, key);
    } else {
      setPath(result, key, renameValue(value, brand.displayName));
    }
  }
  for (const [key, entry] of Object.entries(strings.rewrite)) {
    if (locale === 'en') {
      setPath(result, key, render(entry.text, brand));
    } else {
      deletePath(result, key);
    }
  }
  return result;
}

function overlayNotices(notices, sections) {
  return [...sections, ...notices];
}

function renderNotice(template, repoRoot, brand) {
  return render(template, brand)
    .replace(/\{\{include:([^}]+)\}\}/g, (match, includePath) => {
      const file = path.resolve(repoRoot, includePath);
      const fromRoot = path.relative(repoRoot, file);
      if (fromRoot.startsWith('..') || path.isAbsolute(fromRoot)) {
        throw new Error(`${match} points outside the repository`);
      }
      return fs.readFileSync(file, 'utf8').trimEnd();
    })
    .trimEnd();
}

function renderNoticeSections(repoRoot, brand) {
  const directory = path.join(repoRoot, 'fork', 'licenses');
  return fs
    .readdirSync(directory)
    .filter(name => name.endsWith('.md'))
    .sort()
    .map(name =>
      renderNotice(
        fs.readFileSync(path.join(directory, name), 'utf8'),
        repoRoot,
        brand,
      ),
    );
}

function countOccurrences(text, literal) {
  if (typeof literal !== 'string' || literal === '') {
    throw new Error('countOccurrences: empty literal; check fork/brand/code.json');
  }
  let count = 0;
  let index = text.indexOf(literal);
  while (index !== -1) {
    count += 1;
    index = text.indexOf(literal, index + literal.length);
  }
  return count;
}

function applyCodeOverlay(file, source, code, brand) {
  let result = source;
  for (const entry of code.replace) {
    if (entry.file !== file) {
      continue;
    }
    const found = countOccurrences(result, entry.from);
    if (found !== entry.count) {
      throw new Error(
        `fork/brand/code.json: expected ${entry.count} occurrence(s) of ${JSON.stringify(entry.from)} in ${file}, found ${found}`,
      );
    }
    result = result.split(entry.from).join(render(entry.to, brand));
  }
  return result;
}

function buildOverlayFiles(repoRoot) {
  const forkDir = path.join(repoRoot, 'fork');
  const brand = loadBrand(forkDir);
  const strings = readJson(path.join(forkDir, 'brand', 'strings.json'));
  const files = new Map();
  const localesDir = path.join(repoRoot, 'src', 'locales');
  const localeFiles = fs
    .readdirSync(localesDir)
    .filter(name => name.endsWith('.json'))
    .sort();
  for (const name of localeFiles) {
    const locale = path.basename(name, '.json');
    const data = readJson(path.join(localesDir, name));
    const result = overlayLocale(locale, data, strings, brand);
    files.set(`src/locales/${name}`, `${JSON.stringify(result, null, 2)}\n`);
  }
  const notices = readJson(path.join(repoRoot, NOTICES_FILE));
  const sections = renderNoticeSections(repoRoot, brand);
  files.set(
    NOTICES_FILE,
    `${JSON.stringify(overlayNotices(notices, sections), null, 2)}\n`,
  );
  return files;
}

module.exports = {
  BRAND_PATTERN,
  NOTICES_FILE,
  applyCodeOverlay,
  buildOverlayFiles,
  countOccurrences,
  getPath,
  loadBrand,
  overlayLocale,
  overlayNotices,
  readJson,
  render,
  renderNoticeSections,
};
```

Run: `node fork/scripts/test.mjs`. Expected: PASS. Then `corepack yarn prettier --write fork/brand/overlay.js` and `corepack yarn eslint fork/brand/overlay.js`. Expected: no errors.

- [ ] **Step 6: Write the failing brand-guard tests**

`fork/scripts/lib/brand-check.test.mjs`:

```js
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
  checkAndroidLabel,
  checkCode,
  checkOverlay,
  checkSourceMentions,
  checkStrings,
  isScannedSource,
} from './brand-check.mjs';

const brand = {
  displayName: 'PhoneAgent',
  repoUrl: 'https://example.com/repo',
  privacyUrl: 'https://example.com/privacy',
  termsUrl: 'https://example.com/terms',
};

const strings = {
  rename: {'a.title': {en: 'Welcome to PocketPal'}, 'b.pt': {en: 'Talk aloud.'}},
  rewrite: {'a.support': {en: 'Support PocketPal AI', text: '{{displayName}} is a fork of PocketPal AI.'}},
  keep: {'c.plus': {en: 'PocketPal Plus', reason: 'never shown'}},
};

const locales = () =>
  new Map([
    ['en', {a: {title: 'Welcome to PocketPal', support: 'Support PocketPal AI'}, b: {pt: 'Talk aloud.'}, c: {plus: 'PocketPal Plus'}, d: {plain: 'Hello'}}],
    ['pt', {a: {title: 'Bem-vindo ao PocketPal'}, b: {pt: 'O PocketPal fala.'}, c: {plus: 'PocketPal Plus'}}],
  ]);

test('checkStrings passes when every mention is classified and English matches', () => {
  assert.deepEqual(checkStrings({strings, locales: locales()}), []);
});

test('checkStrings reports English drift and missing keys', () => {
  const data = locales();
  data.get('en').a.title = 'Welcome aboard PocketPal';
  delete data.get('en').c.plus;
  const failures = checkStrings({strings, locales: data});
  assert.equal(failures.length, 2);
  assert.match(failures[0], /upstream changed the English text of a\.title/);
  assert.match(failures[1], /keep key c\.plus no longer exists/);
});

test('checkStrings reports an unclassified mention in any locale', () => {
  const data = locales();
  data.get('pt').d = {plain: 'Ola do PocketPal'};
  assert.deepEqual(checkStrings({strings, locales: data}), [
    'src/locales/pt.json: d.plain mentions PocketPal but has no rename, rewrite, or keep entry in fork/brand/strings.json',
  ]);
});

test('checkStrings reports duplicates, missing text or reason, and unknown drop locales', () => {
  const broken = {
    rename: {'a.title': {en: 'Welcome to PocketPal', dropLocales: ['xx']}},
    rewrite: {'a.title': {en: 'Welcome to PocketPal'}},
    keep: {'c.plus': {en: 'PocketPal Plus'}},
  };
  const failures = checkStrings({strings: broken, locales: locales()}).join('\n');
  assert.match(failures, /a\.title drops unknown locale xx/);
  assert.match(failures, /a\.title is in both rename and rewrite/);
  assert.match(failures, /rewrite key a\.title needs a "text"/);
  assert.match(failures, /keep key c\.plus needs a "reason"/);
});

test('checkOverlay passes for a working overlay and reports residue', () => {
  assert.deepEqual(checkOverlay({strings, locales: locales(), brand}), []);
  const nested = {...strings, rename: {...strings.rename, 'a.group': {en: {x: 'PocketPal'}}}};
  const data = locales();
  data.get('en').a.group = {x: 'PocketPal'};
  assert.deepEqual(checkOverlay({strings: nested, locales: data, brand}), [
    'src/locales/en.json: a.group still mentions PocketPal after the overlay',
  ]);
});

test('checkCode verifies counts, files, and reasons', () => {
  const code = {
    replace: [{file: 'src/a.ts', from: "'PocketPal AI'", to: "'{{displayName}}'", count: 1, reason: 'title'}],
    keep: [{file: 'src/b.ts', literal: 'PocketPal/', count: 2, reason: 'user agent'}],
  };
  const files = {'src/a.ts': "x = 'PocketPal AI';", 'src/b.ts': 'PocketPal/ PocketPal/'};
  const readSource = file => files[file] ?? null;
  assert.deepEqual(checkCode({code, readSource}), []);
  files['src/a.ts'] = "x = 'PocketPal AI'; y = 'PocketPal AI';";
  delete files['src/b.ts'];
  assert.deepEqual(checkCode({code, readSource}), [
    `fork/brand/code.json: expected 1 occurrence(s) of "'PocketPal AI'" in src/a.ts, found 2`,
    'fork/brand/code.json: src/b.ts no longer exists',
  ]);
  const noReason = {replace: [], keep: [{file: 'src/a.ts', literal: 'x', count: 1}]};
  assert.match(checkCode({code: noReason, readSource}).join('\n'), /needs a "reason"/);
});

test('isScannedSource covers app source and skips tests', () => {
  assert.equal(isScannedSource('src/utils/a.ts'), true);
  assert.equal(isScannedSource('src/screens/B.tsx'), true);
  assert.equal(isScannedSource('src/utils/__tests__/a.test.ts'), false);
  assert.equal(isScannedSource('src/utils/a.test.ts'), false);
  assert.equal(isScannedSource('src/__mocks__/x.ts'), false);
  assert.equal(isScannedSource('src/locales/en.json'), false);
  assert.equal(isScannedSource('e2e/x.ts'), false);
});

test('checkSourceMentions requires an entry for every non-comment mention', () => {
  const code = {replace: [{file: 'src/a.ts', from: "'PocketPal AI'"}], keep: [{file: 'src/b.ts', literal: 'PocketPal/'}]};
  const sources = [
    {file: 'src/a.ts', text: "// PocketPal comment\nconst t = 'PocketPal AI';\n"},
    {file: 'src/b.ts', text: '  * Pocket Pal docs\nconst ua = `PocketPal/1`;\nconst other = "PocketPal";\n'},
  ];
  assert.deepEqual(checkSourceMentions({code, sources}), [
    'src/b.ts:3 mentions PocketPal without a replace or keep entry in fork/brand/code.json',
  ]);
});

test('checkSourceMentions checks what is left of a line after its classified literals', () => {
  const code = {replace: [{file: 'src/a.ts', from: "'PocketPal AI Chat Export'"}], keep: []};
  const sources = [
    {file: 'src/a.ts', text: "const t = 'PocketPal AI Chat Export';\nconst u = 'PocketPal AI Chat Export'; const v = 'PocketPal';\n"},
    {file: 'src/c.ts', text: "const w = 'Pocket  Pal';\n"},
  ];
  assert.deepEqual(checkSourceMentions({code, sources}), [
    'src/a.ts:2 mentions PocketPal without a replace or keep entry in fork/brand/code.json',
    'src/c.ts:1 mentions PocketPal without a replace or keep entry in fork/brand/code.json',
  ]);
});

test('checkAndroidLabel compares the launcher label with the display name', () => {
  const xml = name => `<resources><string name="app_name">${name}</string></resources>`;
  assert.deepEqual(checkAndroidLabel({stringsXml: xml('PhoneAgent'), brand}), []);
  assert.match(checkAndroidLabel({stringsXml: xml('PocketPal'), brand})[0], /sets app_name to PocketPal/);
  assert.match(checkAndroidLabel({stringsXml: null, brand})[0], /must define app_name/);
});
```

Run: `node fork/scripts/test.mjs`. Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `brand-check.mjs`.

- [ ] **Step 7: Write `fork/scripts/lib/brand-check.mjs` and run the tests**

```js
import {BRAND_PATTERN, countOccurrences, getPath, overlayLocale, render} from '../../brand/overlay.js';

const SECTIONS = ['rename', 'rewrite', 'keep'];
const COMMENT_LINE = /^\s*(\/\/|\/\*|\*|\{\/\*)/;
const SOURCE_MENTION = /Pocket\s*Pal/;
const SCANNED_SOURCE = /\.[jt]sx?$/;
const TEST_SOURCE = /(^|\/)(__tests__|__mocks__)\/|\.(test|spec)\.[jt]sx?$/;

function* stringsIn(node, key = '') {
  if (typeof node === 'string') {
    yield [key, node];
  } else if (Array.isArray(node)) {
    for (const item of node) {
      yield* stringsIn(item, key);
    }
  } else if (node && typeof node === 'object') {
    for (const [child, value] of Object.entries(node)) {
      yield* stringsIn(value, key ? `${key}.${child}` : child);
    }
  }
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function checkStrings({strings, locales}) {
  const failures = [];
  const en = locales.get('en');
  const classified = new Map();
  for (const section of SECTIONS) {
    for (const [key, entry] of Object.entries(strings[section] ?? {})) {
      if (classified.has(key)) {
        failures.push(`fork/brand/strings.json: ${key} is in both ${classified.get(key)} and ${section}`);
      }
      classified.set(key, section);
      const current = getPath(en, key);
      if (current === undefined) {
        failures.push(`fork/brand/strings.json: ${section} key ${key} no longer exists in src/locales/en.json`);
      } else if (!same(current, entry.en)) {
        failures.push(
          `fork/brand/strings.json: upstream changed the English text of ${key}; review the entry, then set "en" to ${JSON.stringify(current)}`,
        );
      }
      if (section === 'rewrite' && typeof entry.text !== 'string') {
        failures.push(`fork/brand/strings.json: rewrite key ${key} needs a "text"`);
      }
      if (section === 'keep' && !entry.reason) {
        failures.push(`fork/brand/strings.json: keep key ${key} needs a "reason"`);
      }
      for (const locale of entry.dropLocales ?? []) {
        if (!locales.has(locale)) {
          failures.push(`fork/brand/strings.json: ${key} drops unknown locale ${locale}`);
        }
      }
    }
  }
  for (const [locale, data] of locales) {
    for (const [key, value] of stringsIn(data)) {
      if (BRAND_PATTERN.test(value) && !classified.has(key)) {
        failures.push(
          `src/locales/${locale}.json: ${key} mentions PocketPal but has no rename, rewrite, or keep entry in fork/brand/strings.json`,
        );
      }
    }
  }
  return failures;
}

export function checkOverlay({strings, locales, brand}) {
  const failures = [];
  for (const [locale, data] of locales) {
    const result = overlayLocale(locale, data, strings, brand);
    for (const key of Object.keys(strings.rename)) {
      const value = getPath(result, key);
      if (value !== undefined && BRAND_PATTERN.test(JSON.stringify(value))) {
        failures.push(`src/locales/${locale}.json: ${key} still mentions PocketPal after the overlay`);
      }
    }
    for (const [key, entry] of Object.entries(strings.rewrite)) {
      const expected = locale === 'en' ? render(entry.text, brand) : undefined;
      if (getPath(result, key) !== expected) {
        failures.push(`src/locales/${locale}.json: the rewrite of ${key} did not apply`);
      }
    }
  }
  return failures;
}

export function checkCode({code, readSource}) {
  const failures = [];
  const entries = [
    ...code.replace.map(entry => ({...entry, literal: entry.from, kind: 'replace'})),
    ...code.keep.map(entry => ({...entry, kind: 'keep'})),
  ];
  for (const entry of entries) {
    const source = readSource(entry.file);
    if (source === null) {
      failures.push(`fork/brand/code.json: ${entry.file} no longer exists`);
      continue;
    }
    const found = countOccurrences(source, entry.literal);
    if (found !== entry.count) {
      failures.push(
        `fork/brand/code.json: expected ${entry.count} occurrence(s) of ${JSON.stringify(entry.literal)} in ${entry.file}, found ${found}`,
      );
    }
    if (!entry.reason) {
      failures.push(`fork/brand/code.json: the ${entry.kind} entry for ${JSON.stringify(entry.literal)} needs a "reason"`);
    }
  }
  return failures;
}

export function isScannedSource(file) {
  return file.startsWith('src/') && SCANNED_SOURCE.test(file) && !TEST_SOURCE.test(file);
}

export function checkSourceMentions({code, sources}) {
  const literals = new Map();
  const add = (file, literal) => literals.set(file, [...(literals.get(file) ?? []), literal]);
  code.replace.forEach(entry => add(entry.file, entry.from));
  code.keep.forEach(entry => add(entry.file, entry.literal));
  const failures = [];
  for (const {file, text} of sources) {
    const fileLiterals = (literals.get(file) ?? []).filter(Boolean);
    text.split(/\r?\n/).forEach((line, index) => {
      if (COMMENT_LINE.test(line)) {
        return;
      }
      const rest = fileLiterals.reduce((masked, literal) => masked.split(literal).join('#'), line);
      if (SOURCE_MENTION.test(rest)) {
        failures.push(`${file}:${index + 1} mentions PocketPal without a replace or keep entry in fork/brand/code.json`);
      }
    });
  }
  return failures;
}

export function checkAndroidLabel({stringsXml, brand}) {
  const match = /<string name="app_name">([^<]*)<\/string>/.exec(stringsXml ?? '');
  if (!match) {
    return ['fork/android/res/values/strings.xml must define app_name'];
  }
  if (match[1] !== brand.displayName) {
    return [`fork/android/res/values/strings.xml sets app_name to ${match[1]}, but fork/brand/brand.json says ${brand.displayName}`];
  }
  return [];
}
```

Run: `node fork/scripts/test.mjs`. Expected: PASS.

- [ ] **Step 8: Write `fork/scripts/check-brand.mjs`**

```js
import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {join, relative, sep} from 'node:path';
import {buildOverlayFiles, loadBrand, readJson} from '../brand/overlay.js';
import {
  checkAndroidLabel,
  checkCode,
  checkOverlay,
  checkSourceMentions,
  checkStrings,
  isScannedSource,
} from './lib/brand-check.mjs';
import {forkDir, repoRoot} from './lib/paths.mjs';

function listFiles(directory) {
  return readdirSync(directory, {withFileTypes: true}).flatMap(entry => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? listFiles(path) : [path];
  });
}

function readSource(file) {
  const path = join(repoRoot, file);
  return existsSync(path) ? readFileSync(path, 'utf8') : null;
}

const brand = loadBrand(forkDir);
const strings = readJson(join(forkDir, 'brand', 'strings.json'));
const code = readJson(join(forkDir, 'brand', 'code.json'));
const localesDir = join(repoRoot, 'src', 'locales');
const locales = new Map(
  readdirSync(localesDir)
    .filter(name => name.endsWith('.json'))
    .sort()
    .map(name => [name.slice(0, -'.json'.length), readJson(join(localesDir, name))]),
);
const sources = listFiles(join(repoRoot, 'src'))
  .map(path => relative(repoRoot, path).split(sep).join('/'))
  .filter(isScannedSource)
  .map(file => ({file, text: readSource(file)}));

const failures = [
  ...checkStrings({strings, locales}),
  ...checkOverlay({strings, locales, brand}),
  ...checkCode({code, readSource}),
  ...checkSourceMentions({code, sources}),
  ...checkAndroidLabel({stringsXml: readSource('fork/android/res/values/strings.xml'), brand}),
];
try {
  buildOverlayFiles(repoRoot);
} catch (error) {
  failures.push(`Building the overlays failed: ${error.message}`);
}

console.log(
  `Brand guard: ${locales.size} locale files, ${sources.length} source files, ` +
    `${Object.keys(strings.rename).length} rename, ${Object.keys(strings.rewrite).length} rewrite, ` +
    `${Object.keys(strings.keep).length} keep, ${code.replace.length} code replacements, ${code.keep.length} code keeps.`,
);
if (failures.length > 0) {
  for (const failure of failures) {
    console.error(`::error::${failure}`);
  }
  process.exit(1);
}
console.log('Brand guard passed.');
```

- [ ] **Step 9: Run the guard and prove it fails on drift**

```powershell
node fork/scripts/check-brand.mjs
```

Expected: `Brand guard: 25 locale files, ... 16 rename, 2 rewrite, 6 keep, 6 code replacements, 3 code keeps.` and `Brand guard passed.` If the guard reports an `en` mismatch, copy the exact value it prints into `fork/brand/strings.json`; never edit the locale file.

Then two mutations, each restored afterwards:

1. In `fork/brand/strings.json`, change the `en` of `onboarding.splash.brand` to `PocketPalX`. Run the guard. Expected: FAIL naming `onboarding.splash.brand`. Restore with `git checkout -- fork/brand/strings.json` (or undo the edit if the file is not committed yet).
2. Append `export const probe = 'PocketPal';` to `src/utils/exportUtils.ts`. Run the guard. Expected: FAIL with `src/utils/exportUtils.ts:<line> mentions PocketPal without a replace or keep entry`. Restore with `git checkout -- src/utils/exportUtils.ts`.

- [ ] **Step 10: Add the brand guard to `checks`**

In `.github/workflows/fork-checks.yml`, append after the `Delta guard` step:

```yaml
      - name: Brand guard
        run: node fork/scripts/check-brand.mjs
```

- [ ] **Step 11: Gate, commit, and open the pull request**

```powershell
corepack yarn prettier --write fork/brand/overlay.js
corepack yarn lint
node fork/scripts/test.mjs
node fork/scripts/check-brand.mjs
git add fork .github/workflows/fork-checks.yml
git commit -m "feat(fork): add brand data, overlay functions, notices, and the brand guard"
node fork/scripts/check-delta.mjs
```

Expected: lint passes; tests PASS; both guards pass; `git status` is clean apart from `fork/STATUS.md`. Update `fork/STATUS.md`, commit, push, open the pull request, and follow the execution protocol.

---

### Task 5: Metro integration and the bundle guard (PA-FND-005)

**Files:**
- Modify: `metro.config.js` (append one line; hook), `fork/DELTA.md`, `.github/workflows/fork-checks.yml`, `fork/CHANGELOG.md`, `fork/STATUS.md`
- Create: `fork/metro.js`, `fork/metro.test.mjs`, `fork/metro-transformer.js`, `fork/metro-transformer.test.mjs`, `fork/scripts/lib/bundle.mjs`, `fork/scripts/lib/bundle.test.mjs`, `fork/scripts/check-bundle.mjs`

**Interfaces:**
- Consumes: `buildOverlayFiles`, `applyCodeOverlay`, `loadBrand`, `readJson`, `render`, `renderNoticeSections`, `BRAND_PATTERN` from `fork/brand/overlay.js`.
- Produces:
  - `fork/metro.js`: `module.exports = function withFork(config): config`. Writes `fork/generated/<repo-relative path>` for every overlaid file, swaps resolved absolute paths in `resolveRequest`, and installs `fork/metro-transformer.js`.
  - `fork/metro-transformer.js`: `transform(args)` (Metro Babel transformer API) and `getCacheKey(): string`.
  - `fork/scripts/lib/bundle.mjs`: `encodings(text): string[]`, `bundleIncludes(bundle, text): boolean`, `bundleExpectations({brand, strings, code, noticeSections, licenses: {mit, apache}}): {required: Array<{label, text}>, forbidden: Array<{label, text}>}` (`mit` and `apache` are the texts of `LICENSE` and `fork/licenses/apache-2.0.txt`), `checkBundle(bundle, expectations): string[]`.

- [ ] **Step 1: Branch**

```powershell
git fetch origin
git switch -c feature/PA-FND-005-metro origin/app
```

- [ ] **Step 2: Write the failing Metro tests**

`fork/metro.test.mjs`:

```js
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {test} from 'node:test';
import {forkDir, repoRoot} from './scripts/lib/paths.mjs';

const require = createRequire(join(forkDir, 'metro.test.mjs'));
const withFork = require('./metro.js');
const svgTransformer = require.resolve('react-native-svg-transformer/react-native');
const {displayName} = JSON.parse(readFileSync(join(forkDir, 'brand', 'brand.json'), 'utf8'));
const baseConfig = () => ({resolver: {sourceExts: ['ts']}, transformer: {babelTransformerPath: svgTransformer}});
const generatedEn = join(forkDir, 'generated', 'src', 'locales', 'en.json');

test('withFork refuses an unexpected upstream transformer', () => {
  assert.throws(
    () => withFork({resolver: {}, transformer: {babelTransformerPath: '/elsewhere.js'}}),
    /babelTransformerPath/,
  );
});

test('withFork writes the overlays and installs the fork transformer', () => {
  const config = withFork(baseConfig());
  assert.equal(config.transformer.babelTransformerPath, require.resolve('./metro-transformer.js'));
  assert.deepEqual(config.resolver.sourceExts, ['ts']);
  assert.ok(existsSync(generatedEn));
  assert.ok(readFileSync(generatedEn, 'utf8').includes(`Welcome to ${displayName}`));
});

test('the resolver swaps overlaid files and passes everything else through', () => {
  const config = withFork(baseConfig());
  const enPath = join(repoRoot, 'src', 'locales', 'en.json');
  const appPath = join(repoRoot, 'App.tsx');
  const context = {
    resolveRequest: (_context, name) => ({type: 'sourceFile', filePath: name === './en.json' ? enPath : appPath}),
  };
  assert.equal(config.resolver.resolveRequest(context, './en.json', 'android').filePath, generatedEn);
  assert.equal(config.resolver.resolveRequest(context, './App', 'android').filePath, appPath);
  const empty = {resolveRequest: () => ({type: 'empty'})};
  assert.deepEqual(config.resolver.resolveRequest(empty, 'x', 'android'), {type: 'empty'});
});

test('the resolver chains an upstream resolveRequest', () => {
  const calls = [];
  const upstream = (_context, name) => {
    calls.push(name);
    return {type: 'empty'};
  };
  const config = withFork({...baseConfig(), resolver: {resolveRequest: upstream}});
  config.resolver.resolveRequest({}, 'module-name', 'android');
  assert.deepEqual(calls, ['module-name']);
});
```

`fork/metro-transformer.test.mjs` (stubs upstream's transformer through the CommonJS cache, so Babel never runs):

```js
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {test} from 'node:test';
import {forkDir, repoRoot} from './scripts/lib/paths.mjs';

const require = createRequire(join(forkDir, 'metro-transformer.test.mjs'));
const upstreamPath = require.resolve('react-native-svg-transformer/react-native');
const calls = [];
require.cache[upstreamPath] = {
  id: upstreamPath,
  filename: upstreamPath,
  loaded: true,
  exports: {
    transform: args => {
      calls.push(args);
      return {ast: null};
    },
  },
};
const transformer = require('./metro-transformer.js');
const {displayName} = JSON.parse(readFileSync(join(forkDir, 'brand', 'brand.json'), 'utf8'));
const options = {projectRoot: repoRoot};

test('applies the code overlay to listed files only', () => {
  transformer.transform({filename: 'src/utils/exportUtils.ts', src: "x({message: 'PocketPal AI Chat Export'});", options, plugins: []});
  assert.equal(calls.at(-1).src, `x({message: '${displayName} Chat Export'});`);
  assert.deepEqual(calls.at(-1).plugins, []);
  transformer.transform({filename: 'src/other.ts', src: "'PocketPal AI Chat Export'", options});
  assert.equal(calls.at(-1).src, "'PocketPal AI Chat Export'");
});

test('accepts absolute file names', () => {
  const filename = join(repoRoot, 'src', 'utils', 'exportUtils.ts');
  transformer.transform({filename, src: "'PocketPal AI Chat Export'", options});
  assert.equal(calls.at(-1).src, `'${displayName} Chat Export'`);
});

test('fails loudly when an overlaid literal changed upstream', () => {
  assert.throws(
    () => transformer.transform({filename: 'src/utils/exportUtils.ts', src: 'nothing', options}),
    /expected 1 occurrence/,
  );
});

test('getCacheKey is a stable SHA-256 hex digest', () => {
  const key = transformer.getCacheKey();
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.equal(transformer.getCacheKey(), key);
});
```

Run: `node fork/scripts/test.mjs`. Expected: FAIL; `fork/metro.js` and `fork/metro-transformer.js` do not exist.

- [ ] **Step 3: Write `fork/metro.js`**

```js
'use strict';

const fs = require('fs');
const path = require('path');
const {buildOverlayFiles} = require('./brand/overlay');

const repoRoot = path.resolve(__dirname, '..');
const generatedDir = path.join(__dirname, 'generated');
const upstreamTransformer = require.resolve(
  'react-native-svg-transformer/react-native',
);

function writeOverlays() {
  const redirects = new Map();
  for (const [file, content] of buildOverlayFiles(repoRoot)) {
    const parts = file.split('/');
    const target = path.join(generatedDir, ...parts);
    fs.mkdirSync(path.dirname(target), {recursive: true});
    if (!fs.existsSync(target) || fs.readFileSync(target, 'utf8') !== content) {
      fs.writeFileSync(target, content);
    }
    redirects.set(path.join(repoRoot, ...parts), target);
  }
  return redirects;
}

module.exports = function withFork(config) {
  const transformer = config.transformer || {};
  if (transformer.babelTransformerPath !== upstreamTransformer) {
    throw new Error(
      `fork/metro.js expects upstream's babelTransformerPath to be ${upstreamTransformer}, found ${transformer.babelTransformerPath}. Update fork/metro-transformer.js for the new transformer first.`,
    );
  }
  const redirects = writeOverlays();
  const resolver = config.resolver || {};
  const upstreamResolve = resolver.resolveRequest;
  return {
    ...config,
    resolver: {
      ...resolver,
      resolveRequest(context, moduleName, platform) {
        const resolution = upstreamResolve
          ? upstreamResolve(context, moduleName, platform)
          : context.resolveRequest(context, moduleName, platform);
        if (resolution && resolution.type === 'sourceFile') {
          const target = redirects.get(path.normalize(resolution.filePath));
          if (target) {
            return {...resolution, filePath: target};
          }
        }
        return resolution;
      },
    },
    transformer: {
      ...transformer,
      babelTransformerPath: require.resolve('./metro-transformer'),
    },
  };
};
```

- [ ] **Step 4: Write `fork/metro-transformer.js` and run the tests**

```js
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const {applyCodeOverlay, loadBrand, readJson} = require('./brand/overlay');

const repoRoot = path.resolve(__dirname, '..');
const upstreamPath = require.resolve('react-native-svg-transformer/react-native');
const upstream = require(upstreamPath);
const brand = loadBrand(__dirname);
const code = readJson(path.join(__dirname, 'brand', 'code.json'));
const overlaidFiles = new Set(code.replace.map(entry => entry.file));
const cacheInputs = [
  path.join(__dirname, 'brand', 'overlay.js'),
  path.join(__dirname, 'metro-transformer.js'),
  path.join(__dirname, 'brand', 'code.json'),
  path.join(__dirname, 'brand', 'brand.json'),
  upstreamPath,
];

function toRepoPath(filename, projectRoot) {
  const absolute = path.isAbsolute(filename)
    ? filename
    : path.join(projectRoot || repoRoot, filename);
  return path.relative(repoRoot, absolute).split(path.sep).join('/');
}

function transform(args) {
  const projectRoot = args.options && args.options.projectRoot;
  const file = toRepoPath(args.filename, projectRoot);
  if (!overlaidFiles.has(file)) {
    return upstream.transform(args);
  }
  const src = applyCodeOverlay(file, args.src, code, brand);
  return upstream.transform({...args, src});
}

function getCacheKey() {
  const hash = crypto.createHash('sha256');
  for (const file of cacheInputs) {
    hash.update(fs.readFileSync(file));
  }
  if (typeof upstream.getCacheKey === 'function') {
    hash.update(String(upstream.getCacheKey()));
  }
  return hash.digest('hex');
}

module.exports = {getCacheKey, transform};
```

Run: `node fork/scripts/test.mjs`. Expected: PASS.

- [ ] **Step 5: Append the hook to `metro.config.js`**

Add this as the last line of the file, after `module.exports = mergeConfig(getDefaultConfig(__dirname), config);`:

```js
module.exports = require('./fork/metro')(module.exports);
```

Add the row to the hooks table in `fork/DELTA.md`:

```markdown
| `metro.config.js` | Appends `module.exports = require('./fork/metro')(module.exports);` | No |
```

- [ ] **Step 6: Write the failing bundle-guard tests**

`fork/scripts/lib/bundle.test.mjs`:

```js
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {test} from 'node:test';
import {loadBrand, readJson, renderNoticeSections} from '../../brand/overlay.js';
import {bundleExpectations, bundleIncludes, checkBundle, encodings} from './bundle.mjs';
import {forkDir, repoRoot} from './paths.mjs';

const brand = {
  displayName: 'PhoneAgent',
  repoUrl: 'https://example.com/repo',
  privacyUrl: 'https://example.com/privacy',
  termsUrl: 'https://example.com/terms',
};

const licenses = {
  mit: 'MIT License\n\nCopyright (c) 2024 Someone\n\nPermission is hereby granted, free of charge, to any person\n',
  apache: '   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION\n\n   END OF TERMS AND CONDITIONS\n',
};
const realLicenses = () => ({
  mit: readFileSync(join(repoRoot, 'LICENSE'), 'utf8'),
  apache: readFileSync(join(forkDir, 'licenses', 'apache-2.0.txt'), 'utf8'),
});

test('encodings cover raw, JSON-escaped, and \\u-escaped forms', () => {
  assert.deepEqual(encodings('a \u2014 "b"'), ['a \u2014 "b"', 'a \u2014 \\"b\\"', 'a \\u2014 \\"b\\"']);
  assert.deepEqual(encodings('\u00e9'), ['\u00e9', '\\u00e9', '\\u00E9']);
  assert.ok(bundleIncludes('x="it\\u2019s"', 'it\u2019s'));
  assert.ok(!bundleIncludes('x="its"', 'it\u2019s'));
});

test('bundleExpectations forbids retired URLs and long branded originals only', () => {
  const strings = {
    rename: {
      'a.long': {en: 'Download a model to start chatting with PocketPal'},
      'a.short': {en: 'PocketPal'},
      'a.unbranded': {en: 'We will let you know when your pal can chat.'},
    },
    rewrite: {'a.support': {en: 'If you enjoy using PocketPal AI, please support it', text: '{{displayName}} is a fork.'}},
    keep: {},
  };
  const code = {
    replace: [
      {file: 'src/A.tsx', from: 'PocketPal AI', to: '{{displayName}}'},
      {file: 'src/A.tsx', from: "'https://pocketpal.dev/terms'", to: "'{{termsUrl}}'"},
      {file: 'src/b.ts', from: "'PocketPal AI Chat Export'", to: "'{{displayName}} Chat Export'"},
    ],
    keep: [],
  };
  const {required, forbidden} = bundleExpectations({
    brand,
    strings,
    code,
    noticeSections: ['# PhoneAgent notice\n\nbody'],
    licenses,
  });
  assert.deepEqual(
    required.map(item => item.text),
    [
      'PhoneAgent',
      'https://example.com/privacy',
      'https://example.com/terms',
      'PhoneAgent is a fork.',
      '# PhoneAgent notice',
      'Copyright (c) 2024 Someone',
      'Permission is hereby granted, free of charge, to any person',
      'TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION',
      'END OF TERMS AND CONDITIONS',
      'Changes made by PhoneAgent:',
    ],
  );
  assert.deepEqual(
    forbidden.map(item => item.text),
    [
      'https://pocketpal.dev/terms',
      'PocketPal AI Chat Export',
      'Download a model to start chatting with PocketPal',
      'If you enjoy using PocketPal AI, please support it',
    ],
  );
});

test('checkBundle reports missing required and present forbidden strings', () => {
  const expectations = {
    required: [{label: 'display name', text: 'PhoneAgent'}],
    forbidden: [{label: 'retired URL', text: 'https://pocketpal.dev/terms'}],
  };
  assert.deepEqual(checkBundle('var a="PhoneAgent";', expectations), []);
  assert.deepEqual(checkBundle('var a="https://pocketpal.dev/terms";', expectations), [
    'The bundle lacks the display name: "PhoneAgent"',
    'The bundle still contains the retired URL: "https://pocketpal.dev/terms"',
  ]);
});

test('checkBundle requires the license texts, not just the notice headings', () => {
  const realBrand = loadBrand(forkDir);
  const noticeSections = renderNoticeSections(repoRoot, realBrand);
  const expectations = bundleExpectations({
    brand: realBrand,
    strings: {rename: {}, rewrite: {}, keep: {}},
    code: {replace: [], keep: []},
    noticeSections,
    licenses: realLicenses(),
  });
  const headingsOnly = JSON.stringify([
    realBrand.displayName,
    realBrand.privacyUrl,
    realBrand.termsUrl,
    ...noticeSections.map(section => section.split('\n')[0]),
  ]);
  const failures = checkBundle(headingsOnly, expectations).join('\n');
  assert.match(failures, /lacks the PocketPal AI copyright notice/);
  assert.match(failures, /lacks the MIT permission notice/);
  assert.match(failures, /lacks the Apache License terms/);
  assert.match(failures, /lacks the Loyal patch modification statement/);
  assert.deepEqual(checkBundle(JSON.stringify(noticeSections.concat(realBrand.privacyUrl, realBrand.termsUrl)), expectations), []);
});

test('bundleExpectations fails loudly when a license text lacks its marker line', () => {
  assert.throws(
    () => bundleExpectations({brand, strings: {rename: {}, rewrite: {}, keep: {}}, code: {replace: [], keep: []}, noticeSections: [], licenses: {mit: 'MIT License\n', apache: licenses.apache}}),
    /LICENSE has no line starting with "Copyright"/,
  );
});

test('the real expectations reject upstream text', () => {
  const realBrand = loadBrand(forkDir);
  const expectations = bundleExpectations({
    brand: realBrand,
    strings: readJson(join(forkDir, 'brand', 'strings.json')),
    code: readJson(join(forkDir, 'brand', 'code.json')),
    noticeSections: renderNoticeSections(repoRoot, realBrand),
    licenses: realLicenses(),
  });
  const upstreamText = [
    readFileSync(join(repoRoot, 'src', 'locales', 'en.json'), 'utf8'),
    readFileSync(join(repoRoot, 'src', 'screens', 'AboutScreen', 'AboutScreen.tsx'), 'utf8'),
  ].join('\n');
  const failures = checkBundle(upstreamText, expectations).join('\n');
  assert.match(failures, /lacks the display name/);
  assert.match(failures, /lacks the Apache License terms/);
  assert.match(failures, /still contains the retired URL/);
  assert.match(failures, /still contains the original English of onboarding\.screen1\.eyebrow/);
});
```

Run: `node fork/scripts/test.mjs`. Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `bundle.mjs`.

- [ ] **Step 7: Write `fork/scripts/lib/bundle.mjs` and run the tests**

```js
import {BRAND_PATTERN, render} from '../../brand/overlay.js';

const MIN_FORBIDDEN_LENGTH = 20;

export function encodings(text) {
  const json = JSON.stringify(text).slice(1, -1);
  const escaped = upper =>
    json.replace(/[\u007f-\uffff]/g, char => {
      const hex = char.charCodeAt(0).toString(16).padStart(4, '0');
      return `\\u${upper ? hex.toUpperCase() : hex}`;
    });
  return [...new Set([text, json, escaped(false), escaped(true)])];
}

export function bundleIncludes(bundle, text) {
  return encodings(text).some(form => bundle.includes(form));
}

const unquote = literal => literal.replace(/^'([^']*)'$/, '$1');

function lineStartingWith(text, prefix, source) {
  const line = text
    .split(/\r?\n/)
    .map(item => item.trim())
    .find(item => item.startsWith(prefix));
  if (!line) {
    throw new Error(`${source} has no line starting with ${JSON.stringify(prefix)}`);
  }
  return line;
}

export function bundleExpectations({brand, strings, code, noticeSections, licenses}) {
  const required = [
    {label: 'display name', text: brand.displayName},
    {label: 'privacy URL', text: brand.privacyUrl},
    {label: 'terms URL', text: brand.termsUrl},
    ...Object.entries(strings.rewrite).map(([key, entry]) => ({label: `rewritten ${key}`, text: render(entry.text, brand)})),
    ...noticeSections.map((section, index) => ({label: `notice section ${index + 1}`, text: section.split('\n')[0]})),
    {label: 'PocketPal AI copyright notice', text: lineStartingWith(licenses.mit, 'Copyright', 'LICENSE')},
    {label: 'MIT permission notice', text: lineStartingWith(licenses.mit, 'Permission is hereby granted', 'LICENSE')},
    {
      label: 'Apache License terms',
      text: lineStartingWith(licenses.apache, 'TERMS AND CONDITIONS FOR USE', 'fork/licenses/apache-2.0.txt'),
    },
    {
      label: 'Apache License end of terms',
      text: lineStartingWith(licenses.apache, 'END OF TERMS AND CONDITIONS', 'fork/licenses/apache-2.0.txt'),
    },
    {label: 'Loyal patch modification statement', text: `Changes made by ${brand.displayName}:`},
  ];
  const forbidden = [];
  for (const entry of code.replace) {
    const literal = unquote(entry.from);
    if (/^https?:\/\//.test(literal)) {
      forbidden.push({label: `retired URL from ${entry.file}`, text: literal});
    } else if (literal.length >= MIN_FORBIDDEN_LENGTH && BRAND_PATTERN.test(literal)) {
      forbidden.push({label: `replaced text from ${entry.file}`, text: literal});
    }
  }
  for (const section of ['rename', 'rewrite']) {
    for (const [key, entry] of Object.entries(strings[section])) {
      if (typeof entry.en === 'string' && entry.en.length >= MIN_FORBIDDEN_LENGTH && BRAND_PATTERN.test(entry.en)) {
        forbidden.push({label: `original English of ${key}`, text: entry.en});
      }
    }
  }
  return {required, forbidden};
}

export function checkBundle(bundle, {required, forbidden}) {
  const failures = [];
  for (const {label, text} of required) {
    if (!bundleIncludes(bundle, text)) {
      failures.push(`The bundle lacks the ${label}: ${JSON.stringify(text)}`);
    }
  }
  for (const {label, text} of forbidden) {
    if (bundleIncludes(bundle, text)) {
      failures.push(`The bundle still contains the ${label}: ${JSON.stringify(text)}`);
    }
  }
  return failures;
}
```

Run: `node fork/scripts/test.mjs`. Expected: PASS.

- [ ] **Step 8: Write `fork/scripts/check-bundle.mjs`**

```js
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {loadBrand, readJson, renderNoticeSections} from '../brand/overlay.js';
import {bundleExpectations, checkBundle} from './lib/bundle.mjs';
import {forkDir, repoRoot} from './lib/paths.mjs';

const bundlePath = process.argv[2];
if (!bundlePath || process.argv.length !== 3) {
  console.error('usage: node fork/scripts/check-bundle.mjs <bundle file>');
  process.exit(2);
}

const brand = loadBrand(forkDir);
const expectations = bundleExpectations({
  brand,
  strings: readJson(join(forkDir, 'brand', 'strings.json')),
  code: readJson(join(forkDir, 'brand', 'code.json')),
  noticeSections: renderNoticeSections(repoRoot, brand),
  licenses: {
    mit: readFileSync(join(repoRoot, 'LICENSE'), 'utf8'),
    apache: readFileSync(join(forkDir, 'licenses', 'apache-2.0.txt'), 'utf8'),
  },
});
const failures = checkBundle(readFileSync(bundlePath, 'utf8'), expectations);

console.log(
  `Bundle guard: ${expectations.required.length} required and ${expectations.forbidden.length} forbidden strings checked in ${bundlePath}.`,
);
if (failures.length > 0) {
  for (const failure of failures) {
    console.error(`::error::${failure}`);
  }
  process.exit(1);
}
console.log('Bundle guard passed.');
```

- [ ] **Step 9: Bundle locally and run the guard**

```powershell
$out = Join-Path $env:TEMP 'opencode\phoneagent-bundle'
New-Item -ItemType Directory -Force "$out\assets" | Out-Null
node node_modules/react-native/cli.js bundle --platform android --dev false --minify false --entry-file index.js --bundle-output "$out\index.android.bundle" --assets-dest "$out\assets" --reset-cache
node fork/scripts/check-bundle.mjs "$out\index.android.bundle"
Select-String -Path "$out\index.android.bundle" -SimpleMatch "PhoneAgent Chat Export" | Select-Object -First 1
```

Expected: the bundle builds; `Bundle guard passed.`; the `Select-String` line proves the transformer applied the code overlay. If Metro cannot redirect the JSON imports, use the spec's fallback (a one-line hook in `src/locales/index.ts`, plus a `fork/DELTA.md` row) and record why in the pull request.

Prove the guard catches a missing overlay: comment out the hook line in `metro.config.js`, bundle again with `--reset-cache`, and run the guard. Expected: FAIL with `lacks the display name` and `still contains the retired URL`. Restore the hook line and bundle once more; the guard passes.

- [ ] **Step 10: Add the bundle steps to `checks`**

Append after the `Brand guard` step in `.github/workflows/fork-checks.yml`:

```yaml
      - name: Bundle the release JS
        env:
          NODE_OPTIONS: --max-old-space-size=4096
        run: |
          mkdir -p "$RUNNER_TEMP/bundle-assets"
          corepack yarn react-native bundle --platform android --dev false --minify false \
            --entry-file index.js --bundle-output "$RUNNER_TEMP/index.android.bundle" \
            --assets-dest "$RUNNER_TEMP/bundle-assets"

      - name: Bundle guard
        run: node fork/scripts/check-bundle.mjs "$RUNNER_TEMP/index.android.bundle"
```

- [ ] **Step 11: Changelog, gate, and pull request**

Add to the `## 1.25.1-fork.1` section of `fork/CHANGELOG.md`:

```markdown
- Shows the PhoneAgent name throughout the app. App Info says PhoneAgent is an unofficial fork of PocketPal AI, links to this fork's privacy notice and license, and its open-source notices include the PocketPal AI (MIT) and Loyal runtime patch (Apache-2.0) licenses.
```

```powershell
corepack yarn prettier --write fork/metro.js fork/metro-transformer.js metro.config.js
corepack yarn lint
node fork/scripts/test.mjs
git add metro.config.js fork .github/workflows/fork-checks.yml
git commit -m "feat(fork): apply brand overlays in Metro and add the bundle guard"
node fork/scripts/check-delta.mjs
node fork/scripts/check-brand.mjs
```

Expected: all pass; the delta guard reports two hooks. Update `fork/STATUS.md` and commit it (`git status --porcelain` prints nothing), then push, open the pull request, and follow the execution protocol.

---

### Task 6: Fork patch and postinstall (PA-FND-006)

**Files:**
- Create: `fork/patches/llama.rn+0.13.0-rc.11.patch`, `fork/scripts/lib/patches.mjs`, `fork/scripts/lib/patches.test.mjs`, `fork/scripts/postinstall.mjs`
- Modify: `scripts/postinstall.sh` (append one line; hook), `fork/DELTA.md`, `.github/workflows/fork-checks.yml`, `fork/CHANGELOG.md`, `fork/STATUS.md`

**Interfaces:**
- Consumes: `forkDir`, `repoRoot` from `paths.mjs`.
- Produces: `fork/scripts/lib/patches.mjs` with `MARKER = 'explicit-post'`, `MARKER_FILE = 'node_modules/llama.rn/vendor/llama.cpp/src/llama-model.cpp'`, `REFRESH_DOC = 'fork/docs/maintaining.md#refresh-the-fork-patch'`, `parsePatchFileName(fileName): {fileName, name, version}`, `patchTargets(patchText): string[]`, `patchFailureMessage(patches: Array<{fileName, name, version, installed}>): string`. Task 11 writes the `refresh-the-fork-patch` section of `fork/docs/maintaining.md`.

- [ ] **Step 1: Branch**

```powershell
git fetch origin
git switch -c feature/PA-FND-006-patch origin/app
```

- [ ] **Step 2: Extract the fork patch byte for byte**

The fork patch is everything in the old Loyal patch after upstream's patch, which is a byte-identical prefix of it (old file lines 1298–1421). Commit `18728b48cd568811058bf02efeceec9051eac939` is `v1.25.1-loyal.2` on the `loyal` remote. Write `$env:TEMP\opencode\extract-fork-patch.cjs`:

```js
const {execFileSync} = require('child_process');
const crypto = require('crypto');
const fs = require('fs');

const show = ref => execFileSync('git', ['show', ref], {maxBuffer: 64 * 1024 * 1024});
const loyal = show('18728b48cd568811058bf02efeceec9051eac939:patches/llama.rn+0.13.0-rc.11.patch');
const upstream = show('ae0e9438:patches/llama.rn+0.13.0-rc.11.patch');
if (!loyal.subarray(0, upstream.length).equals(upstream)) {
  throw new Error("Upstream's patch is not a byte prefix of the Loyal patch");
}
const fork = loyal.subarray(upstream.length);
fs.mkdirSync('fork/patches', {recursive: true});
fs.writeFileSync('fork/patches/llama.rn+0.13.0-rc.11.patch', fork);
console.log(crypto.createHash('sha256').update(fork).digest('hex'), fork.length);
```

Run from the repository root: `node $env:TEMP\opencode\extract-fork-patch.cjs`. Expected: `20fae7a78dd1b807aa8fffc5239ee785dd63d7ce54fc85391b10dd79d145eff6 7055`. If `git show` cannot find the commit, run `git fetch loyal` first.

- [ ] **Step 3: Write the failing patch tests**

`fork/scripts/lib/patches.test.mjs`:

```js
import assert from 'node:assert/strict';
import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {test} from 'node:test';
import {MARKER, parsePatchFileName, patchFailureMessage, patchTargets} from './patches.mjs';
import {forkDir, repoRoot} from './paths.mjs';

const patchNames = readdirSync(join(forkDir, 'patches')).filter(name => name.endsWith('.patch'));
const llamaPatch = patchNames.find(name => name.startsWith('llama.rn+'));

test('parsePatchFileName reads package and version', () => {
  assert.deepEqual(parsePatchFileName('llama.rn+0.13.0-rc.11.patch'), {
    fileName: 'llama.rn+0.13.0-rc.11.patch',
    name: 'llama.rn',
    version: '0.13.0-rc.11',
  });
  assert.equal(parsePatchFileName('@scope+pkg+1.2.3.patch').name, '@scope/pkg');
  assert.throws(() => parsePatchFileName('notes.txt'), /<package>\+<version>\.patch/);
});

test('patchFailureMessage names the patch, both versions, and the refresh procedure', () => {
  const message = patchFailureMessage([
    {fileName: 'llama.rn+0.13.0-rc.11.patch', name: 'llama.rn', version: '0.13.0-rc.11', installed: '0.13.1'},
  ]);
  assert.match(message, /llama\.rn\+0\.13\.0-rc\.11\.patch targets llama\.rn 0\.13\.0-rc\.11; installed: 0\.13\.1/);
  assert.match(message, /fork\/docs\/maintaining\.md#refresh-the-fork-patch/);
});

test('every file in fork/patches is a correctly named patch', () => {
  assert.deepEqual(readdirSync(join(forkDir, 'patches')), patchNames);
  for (const name of patchNames) {
    assert.doesNotThrow(() => parsePatchFileName(name));
  }
});

test('the llama.rn patch is LF-only, carries the marker, and touches the four Loyal files', () => {
  const text = readFileSync(join(forkDir, 'patches', llamaPatch), 'latin1');
  assert.ok(!text.includes('\r'));
  assert.ok(text.includes(MARKER));
  assert.deepEqual(patchTargets(text), [
    'node_modules/llama.rn/vendor/llama.cpp/src/llama-context.cpp',
    'node_modules/llama.rn/vendor/llama.cpp/src/llama-graph.cpp',
    'node_modules/llama.rn/vendor/llama.cpp/src/llama-model.cpp',
    'node_modules/llama.rn/vendor/llama.cpp/src/llama-model.h',
  ]);
});

test("fork patches never touch files that upstream's patch for the same version changes", () => {
  for (const name of patchNames) {
    const upstreamFile = join(repoRoot, 'patches', name);
    if (!existsSync(upstreamFile)) {
      continue;
    }
    const upstream = new Set(patchTargets(readFileSync(upstreamFile, 'latin1')));
    const overlap = patchTargets(readFileSync(join(forkDir, 'patches', name), 'latin1')).filter(file => upstream.has(file));
    assert.deepEqual(overlap, [], `${name} overlaps upstream's patch`);
  }
});
```

Run: `node fork/scripts/test.mjs`. Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `patches.mjs`.

- [ ] **Step 4: Write `fork/scripts/lib/patches.mjs` and run the tests**

```js
export const MARKER = 'explicit-post';
export const MARKER_FILE = 'node_modules/llama.rn/vendor/llama.cpp/src/llama-model.cpp';
export const REFRESH_DOC = 'fork/docs/maintaining.md#refresh-the-fork-patch';

export function parsePatchFileName(fileName) {
  const match = /^(.+)\+([^+]+)\.patch$/.exec(fileName);
  if (!match) {
    throw new Error(`${fileName} is not named <package>+<version>.patch`);
  }
  return {fileName, name: match[1].replace(/\+/g, '/'), version: match[2]};
}

export function patchTargets(patchText) {
  return [...patchText.matchAll(/^diff --git a\/(\S+) b\/\S+$/gm)].map(match => match[1]);
}

export function patchFailureMessage(patches) {
  return [
    'fork postinstall: a fork patch could not be applied, or its marker is missing.',
    ...patches.map(patch => `  ${patch.fileName} targets ${patch.name} ${patch.version}; installed: ${patch.installed}`),
    `Refresh the patch for the installed version: ${REFRESH_DOC}`,
  ].join('\n');
}
```

Run: `node fork/scripts/test.mjs`. Expected: PASS.

- [ ] **Step 5: Write `fork/scripts/postinstall.mjs`**

```js
import {spawnSync} from 'node:child_process';
import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {MARKER, MARKER_FILE, parsePatchFileName, patchFailureMessage} from './lib/patches.mjs';
import {forkDir, repoRoot} from './lib/paths.mjs';

function installedVersion(name) {
  const manifest = join(repoRoot, 'node_modules', ...name.split('/'), 'package.json');
  return existsSync(manifest) ? JSON.parse(readFileSync(manifest, 'utf8')).version : 'not installed';
}

const patches = readdirSync(join(forkDir, 'patches'))
  .filter(name => name.endsWith('.patch'))
  .sort()
  .map(name => {
    const patch = parsePatchFileName(name);
    return {...patch, installed: installedVersion(patch.name)};
  });

if (patches.some(patch => patch.installed !== patch.version)) {
  console.error('fork postinstall: a fork patch was made for a different version than the installed package.');
  console.error(patchFailureMessage(patches));
  process.exit(1);
}

const result = spawnSync(
  process.execPath,
  [join(repoRoot, 'node_modules', 'patch-package', 'index.js'), '--patch-dir', 'fork/patches', '--error-on-fail'],
  {cwd: repoRoot, stdio: 'inherit'},
);
if (result.status !== 0) {
  if (result.error) {
    console.error(`fork postinstall: could not run patch-package: ${result.error.message}`);
  }
  console.error(patchFailureMessage(patches));
  process.exit(result.status ?? 1);
}

const markerPath = join(repoRoot, MARKER_FILE);
if (!existsSync(markerPath) || !readFileSync(markerPath, 'utf8').includes(MARKER)) {
  console.error(`fork postinstall: ${MARKER_FILE} lacks the "${MARKER}" marker after patching.`);
  console.error(patchFailureMessage(patches));
  process.exit(1);
}
console.log(`fork postinstall: ${patches.length} fork patch(es) applied; the ${MARKER} marker is present.`);
```

- [ ] **Step 6: Append the hook to `scripts/postinstall.sh`**

Append as the last line (if the file does not end with a newline, add one first; end the new line with a newline):

```bash
node fork/scripts/postinstall.mjs || exit 1
```

Add the row to the hooks table in `fork/DELTA.md`:

```markdown
| `scripts/postinstall.sh` | Appends `node fork/scripts/postinstall.mjs \|\| exit 1` | No |
```

Check the bytes: `git diff origin/main -- scripts/postinstall.sh` shows only the added line, and the file still has no CR bytes.

- [ ] **Step 7: Run the postinstall through yarn, then prove idempotence and failure**

```powershell
$bash = "$env:LOCALAPPDATA\hermes\git\bin\bash.exe"
$env:npm_config_script_shell = $bash
corepack yarn run postinstall
$code = $LASTEXITCODE
Remove-Item Env:\npm_config_script_shell
"yarn run postinstall exit code: $code"
node fork/scripts/postinstall.mjs
Select-String -Path node_modules/llama.rn/vendor/llama.cpp/src/llama-model.cpp -SimpleMatch explicit-post | Select-Object -First 1
```

Expected: exit code 0; both runs end with `fork postinstall: 1 fork patch(es) applied; the explicit-post marker is present.` and exit 0; the marker line prints.

Failure proof: rename `node_modules/llama.rn/vendor/llama.cpp/src/llama-graph.cpp` to `llama-graph.cpp.bak`, run `node fork/scripts/postinstall.mjs; $LASTEXITCODE`. Expected: patch-package reports the failure, the message names `llama.rn+0.13.0-rc.11.patch`, the installed version `0.13.0-rc.11`, and `fork/docs/maintaining.md#refresh-the-fork-patch`, and the exit code is not 0. Rename the file back and rerun; it passes again.

Version proof: rename `fork/patches/llama.rn+0.13.0-rc.11.patch` to `llama.rn+0.13.0-rc.12.patch`, run `node fork/scripts/postinstall.mjs; $LASTEXITCODE`. Expected: `a fork patch was made for a different version`, the line `llama.rn+0.13.0-rc.12.patch targets llama.rn 0.13.0-rc.12; installed: 0.13.0-rc.11`, and a non-zero exit code, before patch-package runs. Rename it back, then check the restored file; the patch stays untracked until Step 9 commits it:

```powershell
Test-Path fork/patches/llama.rn+0.13.0-rc.11.patch
Test-Path fork/patches/llama.rn+0.13.0-rc.12.patch
(Get-FileHash fork/patches/llama.rn+0.13.0-rc.11.patch -Algorithm SHA256).Hash.ToLowerInvariant()
```

Expected: `True`, `False`, and Step 2's hash, `20fae7a78dd1b807aa8fffc5239ee785dd63d7ce54fc85391b10dd79d145eff6`.

- [ ] **Step 8: Add the idempotence check to `checks`**

In `.github/workflows/fork-checks.yml`, insert after the `Install dependencies` step:

```yaml
      - name: Rerun the fork postinstall (must be idempotent)
        run: node fork/scripts/postinstall.mjs
```

- [ ] **Step 9: Changelog, gate, and pull request**

Add to the `## 1.25.1-fork.1` section of `fork/CHANGELOG.md`:

```markdown
- Applies LoyalAI's runtime patch to the bundled llama.cpp, so models that need the `explicit-post` Hadamard sign mode, such as Loyal 6GB, load and run.
```

```powershell
node fork/scripts/test.mjs
git add scripts/postinstall.sh fork .github/workflows/fork-checks.yml
git commit -m "feat(fork): apply the Loyal runtime patch on install and guard it"
node fork/scripts/check-delta.mjs
```

Expected: tests PASS; the delta guard reports three hooks. Update `fork/STATUS.md` and commit it (`git status --porcelain` prints nothing), then push, open the pull request, and follow the execution protocol. CI proves the install-time patch guard on Linux.

---

### Task 7: Gradle overrides, version, and launcher icon (PA-FND-007)

**Files:**
- Create: `fork/android/app.gradle`, `fork/android/root.gradle`, `fork/version.properties`, `fork/android/res/values/ic_launcher_background.xml`, `fork/android/res/drawable/ic_launcher_foreground.xml`, `fork/android/res/drawable/ic_launcher_monochrome.xml`
- Modify: `android/app/build.gradle` (append one line; hook), `android/build.gradle` (append one line; hook), `fork/DELTA.md`, `fork/CHANGELOG.md`, `fork/STATUS.md`

**Interfaces:**
- Consumes: `fork/android/res/values/strings.xml` from Task 4.
- Produces: `fork/version.properties` with keys `upstreamVersionName`, `upstreamVersionCode`, `forkRevision` (Task 8's `parseVersionProperties()` reads it, `#` lines are comments). The `prodRelease` APK at `android/app/build/outputs/apk/prod/release/app-prod-release-unsigned.apk` with package `io.github.utkarshq.phoneagent`, versionCode 16301, versionName `1.25.1-fork.1`, minSdk 26, ABI `arm64-v8a`, label PhoneAgent.

- [ ] **Step 1: Branch**

```powershell
git fetch origin
git switch -c feature/PA-FND-007-gradle origin/app
```

- [ ] **Step 2: Write `fork/version.properties`**

```properties
# PhoneAgent version inputs. versionCode = upstreamVersionCode * 100 + forkRevision.
# versionName = <upstreamVersionName>-fork.<forkRevision>. Reset forkRevision to 1 for each new upstream version.
upstreamVersionName=1.25.1
upstreamVersionCode=163
forkRevision=1
```

- [ ] **Step 3: Write `fork/android/app.gradle`**

```groovy
// PhoneAgent fork: app-module overrides, applied by the last line of android/app/build.gradle.
// file() here resolves against android/app/, so fork paths start from rootDir (android/).
def forkDir = new File(rootDir, "../fork").canonicalFile
def repoDir = forkDir.parentFile

def forkVersion = new Properties()
new File(forkDir, "version.properties").withInputStream { forkVersion.load(it) }
def forkProperty = { String name ->
    def value = forkVersion.getProperty(name)?.trim()
    if (!value) {
        throw new GradleException("fork/version.properties is missing ${name}")
    }
    return value
}
def upstreamVersionName = forkProperty("upstreamVersionName")
def upstreamVersionCode = forkProperty("upstreamVersionCode").toInteger()
def forkRevision = forkProperty("forkRevision").toInteger()

if (android.defaultConfig.versionName != upstreamVersionName ||
        android.defaultConfig.versionCode != upstreamVersionCode) {
    throw new GradleException(
        "Upstream's android/app/build.gradle sets ${android.defaultConfig.versionName} (${android.defaultConfig.versionCode}), " +
        "but fork/version.properties records ${upstreamVersionName} (${upstreamVersionCode}). " +
        "Update fork/version.properties and reset forkRevision to 1 (fork/docs/maintaining.md).")
}
if (forkRevision < 1 || forkRevision > 99) {
    throw new GradleException("fork/version.properties: forkRevision must be between 1 and 99, found ${forkRevision}")
}

android {
    defaultConfig {
        minSdkVersion 26
        versionCode upstreamVersionCode * 100 + forkRevision
        versionName "${upstreamVersionName}-fork.${forkRevision}".toString()
        ndk {
            abiFilters.clear()
            abiFilters.add("arm64-v8a")
        }
    }
    productFlavors {
        prod {
            applicationId "io.github.utkarshq.phoneagent"
        }
    }
    packaging {
        jniLibs {
            // The same APK also runs under an emulator's ARM translation.
            useLegacyPackaging = true
        }
    }
    buildTypes {
        release {
            // Release APKs stay unsigned; only the release job in fork-apk.yml signs.
            signingConfig = null
        }
    }
    sourceSets {
        prod {
            res.srcDir(new File(forkDir, "android/res"))
        }
    }
}

def googleServices = extensions.findByName("googleServices")
if (googleServices == null) {
    throw new GradleException(
        "The Google Services plugin no longer provides the googleServices extension; use the fallback in fork/docs/maintaining.md.")
}
googleServices.missingGoogleServicesStrategy =
    Enum.valueOf(googleServices.missingGoogleServicesStrategy.declaringClass, "IGNORE")

def cliProperties = gradle.startParameter.projectProperties
def fromSourceOnCli = cliProperties["rnllamaBuildFromSource"] == "true" &&
    cliProperties["reactNativeArchitectures"] == "arm64-v8a"

tasks.configureEach { task ->
    if (task.name ==~ /createBundle.+JsAndAssets/) {
        task.inputs.dir(new File(forkDir, "brand"))
            .withPropertyName("forkBrand").withPathSensitivity(PathSensitivity.RELATIVE)
        task.inputs.dir(new File(forkDir, "licenses"))
            .withPropertyName("forkLicenses").withPathSensitivity(PathSensitivity.RELATIVE)
        task.inputs.files(fileTree(forkDir) { include "metro*.js" })
            .withPropertyName("forkMetro").withPathSensitivity(PathSensitivity.RELATIVE)
        task.inputs.files(fileTree(new File(repoDir, "src/locales")) { include "*.json" })
            .withPropertyName("forkLocaleInputs").withPathSensitivity(PathSensitivity.RELATIVE)
        task.inputs.file(new File(repoDir, "src/assets/licenses/phononThirdPartyNotices.json"))
            .withPropertyName("forkNoticesInput").withPathSensitivity(PathSensitivity.RELATIVE)
        task.inputs.file(new File(repoDir, "LICENSE"))
            .withPropertyName("forkLicenseInput").withPathSensitivity(PathSensitivity.RELATIVE)
    }
    if (task.name == "preProdReleaseBuild") {
        task.doFirst {
            if (!fromSourceOnCli) {
                throw new GradleException(
                    "prodRelease builds need -PrnllamaBuildFromSource=true and -PreactNativeArchitectures=arm64-v8a " +
                    "on the command line: prebuilt llama.rn libraries lack the Loyal patch (fork/docs/building.md).")
            }
        }
    }
}
```

If Gradle reports `Ambiguous method overloading for method ...setSigningConfig` on `signingConfig = null`, replace that line with `signingConfig = (com.android.build.gradle.internal.dsl.SigningConfig) null`, rerun Step 7, and note it in the pull request.

- [ ] **Step 4: Write `fork/android/root.gradle`**

```groovy
// PhoneAgent fork: root-project overrides, applied by the last line of android/build.gradle.
// Pin every Android library subproject to the app's NDK, so CI uses the NDK preinstalled on the runner.
subprojects { library ->
    library.pluginManager.withPlugin("com.android.library") {
        library.extensions.getByName("androidComponents").finalizeDsl { dsl ->
            dsl.ndkVersion = rootProject.ext.ndkVersion
        }
    }
}
```

- [ ] **Step 5: Write the placeholder icon**

An original placeholder: a rounded phone outline with a `>_` prompt, stroke `#FF6A13` on `#111214`, inside the adaptive icon's 66 dp safe zone.

`fork/android/res/values/ic_launcher_background.xml`:

```xml
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#111214</color>
</resources>
```

`fork/android/res/drawable/ic_launcher_foreground.xml`:

```xml
<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <path
        android:name="phone"
        android:strokeColor="#FF6A13"
        android:strokeWidth="3.5"
        android:strokeLineJoin="round"
        android:pathData="M45,31 H63 A6,6 0 0 1 69,37 V71 A6,6 0 0 1 63,77 H45 A6,6 0 0 1 39,71 V37 A6,6 0 0 1 45,31 Z" />
    <path
        android:name="speaker"
        android:strokeColor="#FF6A13"
        android:strokeWidth="2.5"
        android:strokeLineCap="round"
        android:pathData="M50,36.5 H58" />
    <path
        android:name="prompt"
        android:strokeColor="#FF6A13"
        android:strokeWidth="3.5"
        android:strokeLineCap="round"
        android:strokeLineJoin="round"
        android:pathData="M45.5,49 L51.5,55 L45.5,61" />
    <path
        android:name="cursor"
        android:strokeColor="#FF6A13"
        android:strokeWidth="3.5"
        android:strokeLineCap="round"
        android:pathData="M55,61 H62.5" />
</vector>
```

`fork/android/res/drawable/ic_launcher_monochrome.xml`: the same file with every `#FF6A13` replaced by `#FFFFFF`.

- [ ] **Step 6: Append the hooks**

Last line of `android/app/build.gradle`:

```groovy
apply from: file("../../fork/android/app.gradle")
```

Last line of `android/build.gradle`:

```groovy
apply from: file("../fork/android/root.gradle")
```

Add both rows to the hooks table in `fork/DELTA.md`:

```markdown
| `android/app/build.gradle` | Appends `apply from: file("../../fork/android/app.gradle")` | No |
| `android/build.gradle` | Appends `apply from: file("../fork/android/root.gradle")` | No |
```

- [ ] **Step 7: Verify configuration, manifest, and resources**

Run in the local environment from `android/`:

```powershell
.\gradlew.bat --no-daemon -q help
.\gradlew.bat --no-daemon :app:processProdDebugManifestForPackage :app:mergeProdDebugResources
Get-ChildItem -Recurse app/build/intermediates -Filter AndroidManifest.xml | Where-Object FullName -match 'prodDebug' | Select-String -Pattern 'package="|android:versionCode|android:versionName|android:minSdkVersion' | Select-Object -First 8
Get-ChildItem -Recurse app/build/intermediates -Filter values.xml | Where-Object FullName -match 'prodDebug' | Select-String -Pattern 'name="app_name"|name="ic_launcher_background"' | Select-Object -First 4
.\gradlew.bat --no-daemon -q :app:signingReport
```

Expected: configuration succeeds; the manifest shows `package="io.github.utkarshq.phoneagent"`, `android:versionCode="16301"`, `android:versionName="1.25.1-fork.1"`, `android:minSdkVersion="26"`; the merged values show `PhoneAgent` and `#111214`; the signing report shows no signing config for `prodRelease`. If the manifest task name differs in this AGP version, run `.\gradlew.bat :app:tasks --all` and use the `processProdDebug*Manifest*` task that writes the packaged manifest.

- [ ] **Step 8: Prove the version, source, and Google Services guards**

From `android/`:

1. Set `upstreamVersionCode=162` in `fork/version.properties`; run `.\gradlew.bat --no-daemon -q help`. Expected: FAIL with `Upstream's android/app/build.gradle sets 1.25.1 (163), but fork/version.properties records 1.25.1 (162)`. Restore. Set `forkRevision=0`; expected: FAIL with `forkRevision must be between 1 and 99`. Restore.
2. `.\gradlew.bat --no-daemon :app:preProdReleaseBuild`. Expected: FAIL with `prodRelease builds need -PrnllamaBuildFromSource=true`.
3. `.\gradlew.bat --no-daemon -PrnllamaBuildFromSource=true -PreactNativeArchitectures=arm64-v8a :app:preProdReleaseBuild :app:preProdDebugBuild`. Expected: BUILD SUCCESSFUL.
4. `.\gradlew.bat --no-daemon :app:processProdDebugGoogleServices`. Expected: BUILD SUCCESSFUL with no `google-services.json` present.

- [ ] **Step 9: Prove the bundle-task inputs**

From `android/`:

```powershell
.\gradlew.bat --no-daemon :app:createBundleProdReleaseJsAndAssets
.\gradlew.bat --no-daemon :app:createBundleProdReleaseJsAndAssets
```

Expected: the second run reports the task `UP-TO-DATE`. Add one word to the first paragraph of `fork/licenses/00-phoneagent.md`, run the task once more with `--info`, and confirm the output says it is out of date because input property `forkLicenses` changed. Revert the edit.

- [ ] **Step 10: Changelog, gate, and pull request**

Add to the `## 1.25.1-fork.1` section of `fork/CHANGELOG.md`:

```markdown
- Installs as `io.github.utkarshq.phoneagent` with the PhoneAgent launcher name and a placeholder icon, so it sits beside PocketPal AI. Needs Android 8.0 or later on a 64-bit ARM device.
```

```powershell
node fork/scripts/test.mjs
node fork/scripts/check-brand.mjs
git add android/app/build.gradle android/build.gradle fork
git commit -m "feat(fork): set the PhoneAgent package, version, icon, and release build rules"
node fork/scripts/check-delta.mjs
```

Expected: all pass; the delta guard reports five hooks. Update `fork/STATUS.md` and commit it (`git status --porcelain` prints nothing), then push, open the pull request, and follow the execution protocol. The full APK build first runs in Task 8.

---

### Task 8: The `apk` workflow and the APK guard (PA-FND-008)

**Files:**
- Create: `fork/scripts/lib/version.mjs`, `fork/scripts/lib/version.test.mjs`, `fork/scripts/version.mjs`, `fork/scripts/lib/apk-scope.mjs`, `fork/scripts/lib/apk-scope.test.mjs`, `fork/scripts/apk-scope.mjs`, `fork/scripts/verify-apk.sh`, `.github/workflows/fork-apk.yml`
- Modify: `fork/STATUS.md`; the `app` ruleset (adds required checks)

**Interfaces:**
- Consumes: `fork/version.properties` (Task 7), `git`/`splitNul` (Task 3), `fork/brand/brand.json` (Task 4).
- Produces:
  - `version.mjs` (lib): `parseVersionProperties(text): Record<string, string>`, `computeVersion(values): {upstreamVersionName: string, upstreamVersionCode: number, forkRevision: number, versionCode: number, versionName: string}`.
  - `fork/scripts/version.mjs` (CLI): prints `version-name=`, `version-code=`, `upstream-version-name=` lines; with `--github-output` also appends them to `$GITHUB_OUTPUT`.
  - `apk-scope.mjs` (lib): `isSkippable(path): boolean`, `decideApkScope({eventName, headRef, changedPaths}): {build: boolean, reason: string}`.
  - `fork/scripts/apk-scope.mjs` (CLI): reads `EVENT_NAME` and `HEAD_REF`, writes `build=true|false` to `$GITHUB_OUTPUT`.
  - `verify-apk.sh --apk PATH --version-name NAME --version-code CODE [--package ID] [--cert-sha256 HEX]`: exit 0 on pass, 1 on a failed check (message starts with `::error::Expected ...` or names the missing item), 2 on bad usage. Uses `ANDROID_BUILD_TOOLS` (default `$ANDROID_HOME/build-tools/37.0.0`) and `FORK_VARIANTS` (default `rnllama,rnllama_v8_2_dotprod`); needs `java`, `node`, `unzip`.
  - `fork-apk.yml` with job `apk`, which uploads the artifact `phoneagent-unsigned-apk` containing `app-prod-release-unsigned.apk`. Task 10 adds `release-check` and `release` jobs to this file.

- [ ] **Step 1: Branch**

```powershell
git fetch origin
git switch -c feature/PA-FND-008-apk origin/app
```

- [ ] **Step 2: Write the failing version tests**

`fork/scripts/lib/version.test.mjs`:

```js
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {test} from 'node:test';
import {forkDir, repoRoot} from './paths.mjs';
import {computeVersion, parseVersionProperties} from './version.mjs';

const good = {upstreamVersionName: '1.25.1', upstreamVersionCode: '163', forkRevision: '1'};

test('parseVersionProperties reads keys and skips comments and blank lines', () => {
  const text = '# note\n\nupstreamVersionName=1.25.1\r\nupstreamVersionCode = 163\nforkRevision=1\n';
  assert.deepEqual(parseVersionProperties(text), good);
  assert.throws(() => parseVersionProperties('nonsense'), /malformed line/);
});

test('computeVersion derives versionCode and versionName', () => {
  assert.deepEqual(computeVersion(good), {
    upstreamVersionName: '1.25.1',
    upstreamVersionCode: 163,
    forkRevision: 1,
    versionCode: 16301,
    versionName: '1.25.1-fork.1',
  });
  assert.equal(computeVersion({...good, upstreamVersionCode: '170', forkRevision: '12'}).versionCode, 17012);
});

test('computeVersion rejects bad inputs', () => {
  assert.throws(() => computeVersion({...good, forkRevision: '0'}), /forkRevision/);
  assert.throws(() => computeVersion({...good, forkRevision: '100'}), /forkRevision/);
  assert.throws(() => computeVersion({...good, forkRevision: '1.5'}), /forkRevision/);
  assert.throws(() => computeVersion({...good, upstreamVersionCode: 'x'}), /upstreamVersionCode/);
  assert.throws(() => computeVersion({...good, upstreamVersionName: '1.25'}), /upstreamVersionName/);
});

test("fork/version.properties matches upstream's android/app/build.gradle", () => {
  const version = computeVersion(parseVersionProperties(readFileSync(join(forkDir, 'version.properties'), 'utf8')));
  const gradle = readFileSync(join(repoRoot, 'android', 'app', 'build.gradle'), 'utf8');
  assert.equal(version.upstreamVersionCode, Number(/^\s*versionCode (\d+)\s*$/m.exec(gradle)[1]));
  assert.equal(version.upstreamVersionName, /^\s*versionName "([^"]+)"\s*$/m.exec(gradle)[1]);
});
```

Run: `node fork/scripts/test.mjs`. Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `version.mjs`.

- [ ] **Step 3: Write `fork/scripts/lib/version.mjs`, then the CLI, and run the tests**

```js
const INTEGER = /^\d+$/;

export function parseVersionProperties(text) {
  const values = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) {
      continue;
    }
    const separator = line.indexOf('=');
    if (separator < 1) {
      throw new Error(`fork/version.properties: malformed line "${line}"`);
    }
    values[line.slice(0, separator).trim()] = line.slice(separator + 1).trim();
  }
  return values;
}

export function computeVersion(values) {
  const {upstreamVersionName = '', upstreamVersionCode = '', forkRevision = ''} = values;
  if (!/^\d+\.\d+\.\d+$/.test(upstreamVersionName)) {
    throw new Error(`fork/version.properties: upstreamVersionName must look like 1.25.1, found "${upstreamVersionName}"`);
  }
  if (!INTEGER.test(upstreamVersionCode) || Number(upstreamVersionCode) < 1) {
    throw new Error(`fork/version.properties: upstreamVersionCode must be a positive integer, found "${upstreamVersionCode}"`);
  }
  if (!INTEGER.test(forkRevision) || Number(forkRevision) < 1 || Number(forkRevision) > 99) {
    throw new Error(`fork/version.properties: forkRevision must be an integer from 1 to 99, found "${forkRevision}"`);
  }
  const code = Number(upstreamVersionCode);
  const revision = Number(forkRevision);
  return {
    upstreamVersionName,
    upstreamVersionCode: code,
    forkRevision: revision,
    versionCode: code * 100 + revision,
    versionName: `${upstreamVersionName}-fork.${revision}`,
  };
}
```

`fork/scripts/version.mjs`:

```js
import {appendFileSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {forkDir} from './lib/paths.mjs';
import {computeVersion, parseVersionProperties} from './lib/version.mjs';

const version = computeVersion(parseVersionProperties(readFileSync(join(forkDir, 'version.properties'), 'utf8')));
const lines = [
  `version-name=${version.versionName}`,
  `version-code=${version.versionCode}`,
  `upstream-version-name=${version.upstreamVersionName}`,
];
console.log(lines.join('\n'));
if (process.argv.includes('--github-output')) {
  if (!process.env.GITHUB_OUTPUT) {
    console.error('--github-output needs the GITHUB_OUTPUT environment variable');
    process.exit(2);
  }
  appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join('\n')}\n`);
}
```

Run: `node fork/scripts/test.mjs` (expected PASS) and `node fork/scripts/version.mjs` (expected `version-name=1.25.1-fork.1`, `version-code=16301`, `upstream-version-name=1.25.1`).

- [ ] **Step 4: Write the failing scope tests**

`fork/scripts/lib/apk-scope.test.mjs`:

```js
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {decideApkScope, isSkippable} from './apk-scope.mjs';

const pr = changedPaths => ({eventName: 'pull_request', headRef: 'feature/PA-FND-999-x', changedPaths});

test('isSkippable follows the skip list in the spec', () => {
  const skippable = [
    'README.md', 'android/NOTES.md', 'docs/a/b.txt', 'fork/docs/x.json', 'fork/handoffs/active/a.md',
    'src/App.tsx', '__mocks__/x.js', 'jest/setup.ts', 'e2e/specs/a.ts', 'fork/brand/overlay.test.mjs',
    'fork/scripts/check-brand.mjs', 'fork/scripts/test.mjs', '.github/workflows/fork-checks.yml',
    '.github/workflows/fork-upstream-watch.yml',
  ];
  const relevant = [
    'android/app/build.gradle', 'fork/android/app.gradle', 'fork/brand/strings.json', 'fork/scripts/lib/brand-check.mjs',
    'fork/scripts/verify-apk.sh', '.github/workflows/fork-apk.yml', 'package.json', 'fork/scripts/check-x/y.mjs',
  ];
  for (const path of skippable) {
    assert.equal(isSkippable(path), true, path);
  }
  for (const path of relevant) {
    assert.equal(isSkippable(path), false, path);
  }
});

test('non-pull-request events always build', () => {
  assert.equal(decideApkScope({eventName: 'push'}).build, true);
  assert.equal(decideApkScope({eventName: 'workflow_dispatch'}).build, true);
});

test('sync branches always build', () => {
  assert.equal(decideApkScope({...pr(['README.md']), headRef: 'sync/1.26.0'}).build, true);
});

test('codegen specs always build even though src/ is skippable', () => {
  const decision = decideApkScope(pr(['src/App.tsx', 'src/specs/NativeFoo.ts']));
  assert.equal(decision.build, true);
  assert.match(decision.reason, /src\/specs\/NativeFoo\.ts/);
});

test('pull requests that touch only skippable files skip the build', () => {
  assert.deepEqual(decideApkScope(pr(['fork/docs/a.md', 'src/App.tsx', 'fork/scripts/check-brand.mjs'])), {
    build: false,
    reason: 'all 3 changed files are on the skip list',
  });
});

test('one APK-relevant file makes a pull request build', () => {
  const decision = decideApkScope(pr(['src/App.tsx', 'fork/android/app.gradle']));
  assert.equal(decision.build, true);
  assert.match(decision.reason, /fork\/android\/app\.gradle/);
});

test('an empty pull request diff builds to be safe', () => {
  assert.equal(decideApkScope(pr([])).build, true);
});

test('a missing event name is an error', () => {
  assert.throws(() => decideApkScope({eventName: ''}), /eventName/);
});
```

Run: `node fork/scripts/test.mjs`. Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `apk-scope.mjs`.

- [ ] **Step 5: Write `fork/scripts/lib/apk-scope.mjs`, then the CLI, and run the tests**

```js
const SKIP_PREFIXES = ['docs/', 'fork/docs/', 'fork/handoffs/', 'src/', '__mocks__/', 'jest/', 'e2e/'];
const SKIP_FILES = new Set([
  'fork/scripts/test.mjs',
  '.github/workflows/fork-checks.yml',
  '.github/workflows/fork-upstream-watch.yml',
]);
const ALWAYS_BUILD_PREFIXES = ['src/specs/'];

export function isSkippable(path) {
  return (
    path.endsWith('.md') ||
    SKIP_FILES.has(path) ||
    (path.startsWith('fork/') && path.endsWith('.test.mjs')) ||
    /^fork\/scripts\/check-[^/]+\.mjs$/.test(path) ||
    SKIP_PREFIXES.some(prefix => path.startsWith(prefix))
  );
}

export function decideApkScope({eventName, headRef = '', changedPaths = []}) {
  if (!eventName) {
    throw new Error('decideApkScope needs an eventName');
  }
  if (eventName !== 'pull_request') {
    return {build: true, reason: `${eventName} runs always build`};
  }
  if (headRef.startsWith('sync/')) {
    return {build: true, reason: `sync branch ${headRef}`};
  }
  const codegen = changedPaths.find(path => ALWAYS_BUILD_PREFIXES.some(prefix => path.startsWith(prefix)));
  if (codegen) {
    return {build: true, reason: `${codegen} feeds native codegen`};
  }
  if (changedPaths.length === 0) {
    return {build: true, reason: 'no changed files were found, so build to be safe'};
  }
  const relevant = changedPaths.find(path => !isSkippable(path));
  if (relevant) {
    return {build: true, reason: `${relevant} can change the APK`};
  }
  return {build: false, reason: `all ${changedPaths.length} changed files are on the skip list`};
}
```

`fork/scripts/apk-scope.mjs` (on a pull request the checkout is GitHub's merge commit, so `HEAD^1` is the base branch tip):

```js
import {appendFileSync} from 'node:fs';
import {decideApkScope} from './lib/apk-scope.mjs';
import {git, splitNul} from './lib/git.mjs';

const eventName = process.env.EVENT_NAME;
const headRef = process.env.HEAD_REF ?? '';
const changedPaths =
  eventName === 'pull_request'
    ? splitNul(git(['diff', '--name-only', '--no-renames', '-z', 'HEAD^1', 'HEAD']))
    : [];
const decision = decideApkScope({eventName, headRef, changedPaths});
console.log(`APK build needed: ${decision.build} (${decision.reason})`);
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `build=${decision.build}\n`);
}
```

Run: `node fork/scripts/test.mjs`. Expected: PASS.

- [ ] **Step 6: Write `fork/scripts/verify-apk.sh`**

```bash
#!/usr/bin/env bash
# APK guard for PhoneAgent release APKs.
# Usage: verify-apk.sh --apk PATH --version-name NAME --version-code CODE [--package ID] [--cert-sha256 HEX]
# Without --cert-sha256 the APK must be unsigned; with it, exactly one signer with that certificate.
set -euo pipefail

apk=''
version_name=''
version_code=''
package='io.github.utkarshq.phoneagent'
cert_sha256=''

usage() {
  echo "usage: $0 --apk PATH --version-name NAME --version-code CODE [--package ID] [--cert-sha256 HEX]" >&2
  exit 2
}

fail() {
  echo "::error::$*"
  exit 1
}

while [[ $# -gt 0 ]]; do
  [[ $# -ge 2 ]] || usage
  case "$1" in
    --apk) apk=$2 ;;
    --version-name) version_name=$2 ;;
    --version-code) version_code=$2 ;;
    --package) package=$2 ;;
    --cert-sha256) cert_sha256=$2 ;;
    *) usage ;;
  esac
  shift 2
done
[[ -n "$apk" && -n "$version_name" && -n "$version_code" ]] || usage
[[ -f "$apk" ]] || fail "APK not found: $apk"

script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
tools=${ANDROID_BUILD_TOOLS:-$ANDROID_HOME/build-tools/37.0.0}
variants=${FORK_VARIANTS:-rnllama,rnllama_v8_2_dotprod}
label=$(node -e 'process.stdout.write(require(process.argv[1]).displayName)' "$script_dir/../brand/brand.json")
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

badging=$("$tools/aapt" dump badging "$apk" | tr -d '\r')
grep -E '^(package|native-code|application-label):' <<< "$badging" || true
actual_package=$(sed -n "s/^package: name='\([^']*\)'.*/\1/p" <<< "$badging")
actual_code=$(sed -n "s/^package: .* versionCode='\([^']*\)'.*/\1/p" <<< "$badging")
actual_name=$(sed -n "s/^package: .* versionName='\([^']*\)'.*/\1/p" <<< "$badging")
[[ "$actual_package" == "$package" ]] || fail "Expected package $package, found $actual_package"
[[ "$actual_code" == "$version_code" ]] || fail "Expected versionCode $version_code, found $actual_code"
[[ "$actual_name" == "$version_name" ]] || fail "Expected versionName $version_name, found $actual_name"
grep -Eq "^native-code:[[:space:]]+'arm64-v8a'[[:space:]]*$" <<< "$badging" || fail "Expected only the arm64-v8a ABI"
grep -Fxq "application-label:'$label'" <<< "$badging" || fail "Expected the launcher label $label"

signer_log="$work/apksigner.txt"
if [[ -z "$cert_sha256" ]]; then
  if java -jar "$tools/lib/apksigner.jar" verify "$apk" > "$signer_log" 2>&1 ||
     ! grep -Fq 'Missing META-INF/MANIFEST.MF' "$signer_log"; then
    cat "$signer_log"
    fail "Expected an unsigned APK"
  fi
else
  if ! java -jar "$tools/lib/apksigner.jar" verify --print-certs "$apk" > "$signer_log" 2>&1; then
    cat "$signer_log"
    fail "apksigner could not verify the signed APK"
  fi
  digests=$(sed -n 's/^Signer #[0-9]* certificate SHA-256 digest: //p' "$signer_log" | tr -d '\r')
  expected=$(tr -d ':' <<< "${cert_sha256,,}")
  [[ "$digests" == "$expected" ]] || fail "Expected exactly one signer with certificate SHA-256 $expected, found: ${digests:-none}"
fi

entries="$work/entries.txt"
unzip -Z1 "$apk" > "$entries"
grep -Fxq assets/index.android.bundle "$entries" || fail "Missing the embedded JS bundle"
if grep -Eiq '\.gguf$|^assets/ggml-hexagon/' "$entries"; then
  fail "Found model weights or prebuilt DSP assets"
fi
if grep -E '^lib/' "$entries" | grep -v '^lib/arm64-v8a/' > /dev/null; then
  fail "Found native libraries outside lib/arm64-v8a"
fi
IFS=, read -r -a variant_list <<< "$variants"
for variant in "${variant_list[@]}"; do
  core="lib/arm64-v8a/lib$variant.so"
  jni="lib/arm64-v8a/lib${variant/rnllama/rnllama_jni}.so"
  grep -Fxq "$core" "$entries" || fail "Missing core library $core"
  grep -Fxq "$jni" "$entries" || fail "Missing JNI library $jni"
  unzip -p "$apk" "$core" | grep -aF explicit-post > /dev/null || fail "Core library $core lacks the explicit-post marker"
done
echo "APK guard passed: $apk"
```

Mark it executable and check the syntax and usage paths with Git Bash:

```powershell
git add --chmod=+x fork/scripts/verify-apk.sh
$bash = "$env:LOCALAPPDATA\hermes\git\bin\bash.exe"
& $bash -n fork/scripts/verify-apk.sh
& $bash fork/scripts/verify-apk.sh; $LASTEXITCODE
& $bash fork/scripts/verify-apk.sh --apk missing.apk --version-name x --version-code 1; $LASTEXITCODE
```

Expected: no syntax errors; exit code 2 with the usage line; `::error::APK not found: missing.apk` and exit code 1.

- [ ] **Step 7: Write `.github/workflows/fork-apk.yml`**

```yaml
name: Fork APK

on:
  pull_request:
    branches: [app]
  workflow_dispatch:
  push:
    tags: ['v*']

permissions:
  contents: read

concurrency:
  group: ${{ startsWith(github.ref, 'refs/tags/v') && 'fork-apk-release' || format('fork-apk-{0}', github.event.pull_request.number || github.ref) }}
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}

jobs:
  apk:
    runs-on: ubuntu-24.04
    timeout-minutes: 90
    defaults:
      run:
        shell: bash
    env:
      HUSKY: '0'
      RNLLAMA_SKIP_POSTINSTALL: '1'
      FORK_VARIANTS: rnllama,rnllama_v8_2_dotprod
      UNSIGNED_APK: android/app/build/outputs/apk/prod/release/app-prod-release-unsigned.apk
    steps:
      - uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6
        with:
          fetch-depth: 2
          persist-credentials: false

      - uses: actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38 # v6
        with:
          node-version-file: .nvmrc

      - name: Decide whether this run needs the APK
        id: scope
        env:
          EVENT_NAME: ${{ github.event_name }}
          HEAD_REF: ${{ github.head_ref }}
        run: node fork/scripts/apk-scope.mjs

      - name: Read the fork version
        id: version
        run: node fork/scripts/version.mjs --github-output

      - if: steps.scope.outputs.build == 'true'
        uses: actions/setup-java@b6effb05e454b25005698d916606bdc6ffcbf961 # v5
        with:
          distribution: temurin
          java-version: '17'

      - name: Free build space on the hosted runner
        if: steps.scope.outputs.build == 'true'
        run: |
          test "$RUNNER_ENVIRONMENT" = github-hosted
          df -h "$GITHUB_WORKSPACE"
          sudo rm -rf -- /usr/local/.ghcup/ghc /usr/share/dotnet/sdk /usr/share/dotnet/packs /usr/share/swift/usr
          df -h "$GITHUB_WORKSPACE"

      - name: Check the hosted toolchain
        if: steps.scope.outputs.build == 'true'
        run: |
          ndk="$ANDROID_HOME/ndk/27.3.13750724"
          for required in \
            "$ANDROID_HOME/platforms/android-37.0/android.jar" \
            "$ANDROID_HOME/build-tools/37.0.0/source.properties" \
            "$ndk/source.properties"
          do
            if [[ ! -f "$required" ]]; then
              echo "::error::Missing preinstalled Android toolchain file: $required"
              exit 1
            fi
          done

          # The speech libraries require CMake 3.22.1, which the runner no longer includes.
          bundle=cmake-3.22.1-linux-x86_64
          archive="$RUNNER_TEMP/$bundle.tar.gz"
          curl -fsSL --retry 3 "https://github.com/Kitware/CMake/releases/download/v3.22.1/$bundle.tar.gz" -o "$archive"
          printf '%s  %s\n' 73565c72355c6652e9db149249af36bcab44d9d478c5546fd926e69ad6b43640 "$archive" | sha256sum --check
          tar -xzf "$archive" -C "$RUNNER_TEMP"
          ninja=$(command -v ninja)
          ln -s "$ninja" "$RUNNER_TEMP/$bundle/bin/ninja"
          printf 'cmake.dir=%s/%s\n' "$RUNNER_TEMP" "$bundle" > android/local.properties

      - name: Install and patch dependencies
        if: steps.scope.outputs.build == 'true'
        run: |
          corepack yarn install --frozen-lockfile --non-interactive
          corepack yarn cache clean

      - name: Assemble the unsigned prodRelease APK
        if: steps.scope.outputs.build == 'true'
        working-directory: android
        env:
          NODE_OPTIONS: --max-old-space-size=4096
        run: |
          gradle_args=(--no-daemon --console=plain --max-workers=2
            -PrnllamaBuildFromSource=true -PreactNativeArchitectures=arm64-v8a "-PrnllamaVariants=$FORK_VARIANTS"
            -Pandroid.builder.sdkDownload=false -x :app:syncRNLlamaHtpAssets)
          # Fail on bundling before the expensive native compilation.
          ./gradlew "${gradle_args[@]}" :app:createBundleProdReleaseJsAndAssets
          ./gradlew "${gradle_args[@]}" :app:assembleProdRelease

      - name: APK guard
        if: steps.scope.outputs.build == 'true'
        env:
          VERSION_NAME: ${{ steps.version.outputs.version-name }}
          VERSION_CODE: ${{ steps.version.outputs.version-code }}
        run: |
          bash fork/scripts/verify-apk.sh --apk "$UNSIGNED_APK" --version-name "$VERSION_NAME" --version-code "$VERSION_CODE"
          # The guard must reject a wrong package ID.
          log="$RUNNER_TEMP/apk-guard-mutation.log"
          if bash fork/scripts/verify-apk.sh --apk "$UNSIGNED_APK" --version-name "$VERSION_NAME" \
              --version-code "$VERSION_CODE" --package com.pocketpalai > "$log" 2>&1; then
            cat "$log"
            echo "::error::The APK guard accepted the wrong package ID"
            exit 1
          fi
          grep -Fq "Expected package com.pocketpalai" "$log"

      - if: steps.scope.outputs.build == 'true'
        uses: actions/upload-artifact@b7c566a772e6b6bfb58ed0dc250532a479d7789f # v6
        with:
          name: phoneagent-unsigned-apk
          path: ${{ env.UNSIGNED_APK }}
          if-no-files-found: error
          compression-level: 0
```

- [ ] **Step 8: Commit, push, and watch the first full build**

```powershell
node fork/scripts/test.mjs
git add fork/scripts
git add -f .github/workflows/fork-apk.yml
git commit -m "ci(fork): build, guard, and upload the unsigned arm64 APK"
node fork/scripts/check-delta.mjs
```

Update `fork/STATUS.md` and commit it (`git status --porcelain` prints nothing), then push and open the pull request. Then:

```powershell
gh pr checks <number> --repo utkarshq/phoneagent --watch --interval 60
```

Expected: `checks` passes; `apk` reports `APK build needed: true (.github/workflows/fork-apk.yml can change the APK)`, builds for 45–60 minutes, prints `APK guard passed`, passes the wrong-package mutation, and uploads `phoneagent-unsigned-apk`. If GitHub shows the new workflow as `disabled_fork`, apply Task 3 Step 11. Build failures follow the escalation rules; fixes land on this branch.

- [ ] **Step 9: Require `checks` and `apk` on `app`**

Only after both have succeeded on this pull request:

```powershell
$dir = Join-Path $env:TEMP 'opencode'
$id = ((gh api repos/utkarshq/phoneagent/rulesets | Out-String | ConvertFrom-Json) | Where-Object name -eq 'app').id
[IO.File]::WriteAllText("$dir\ruleset-app-required.json", @'
{
  "name": "app",
  "target": "branch",
  "enforcement": "active",
  "bypass_actors": [],
  "conditions": {"ref_name": {"include": ["refs/heads/app"], "exclude": []}},
  "rules": [
    {"type": "deletion"},
    {"type": "non_fast_forward"},
    {
      "type": "pull_request",
      "parameters": {
        "required_approving_review_count": 0,
        "dismiss_stale_reviews_on_push": false,
        "require_code_owner_review": false,
        "require_last_push_approval": false,
        "required_review_thread_resolution": false,
        "allowed_merge_methods": ["merge"]
      }
    },
    {
      "type": "required_status_checks",
      "parameters": {
        "strict_required_status_checks_policy": false,
        "do_not_enforce_on_create": false,
        "required_status_checks": [
          {"context": "checks", "integration_id": 15368},
          {"context": "apk", "integration_id": 15368}
        ]
      }
    }
  ]
}
'@)
gh api -X PUT "repos/utkarshq/phoneagent/rulesets/$id" --input "$dir\ruleset-app-required.json" --jq '{name, rules: [.rules[].type]}'
((gh api repos/utkarshq/phoneagent/rules/branches/app | Out-String | ConvertFrom-Json) | Where-Object type -eq 'required_status_checks').parameters.required_status_checks | ConvertTo-Json -Compress
```

Expected: the rule list includes `required_status_checks`, and the last command lists `checks` and `apk` with integration ID 15368. Then review and merge with `gh pr merge <number> --repo utkarshq/phoneagent --merge --delete-branch`.

---

### Task 9: App Check hook, services audit, and the emulator smoke test (PA-FND-009)

The Anthropic builder writes the Kotlin hook and both docs; the GPT builder writes `fork/scripts/emulator-smoke.ps1`. Each part gets the cross-family reviewer for its author. The orchestrator runs the runtime gate (Step 10).

**Files:**
- Modify: `android/app/src/main/java/com/pocketpalai/MainApplication.kt` (hook), `fork/DELTA.md`, `fork/CHANGELOG.md`, `fork/STATUS.md`
- Create: `fork/docs/maintaining.md`, `fork/docs/device-testing.md`, `fork/scripts/emulator-smoke.ps1`

**Interfaces:**
- Consumes: the `phoneagent-unsigned-apk` artifacts (Task 8) of this pull request's `apk` run and, as the control without the hook, of Task 8's pull request; `fork/brand/brand.json` (Task 4).
- Produces:
  - `fork/docs/maintaining.md` with the section `## Upstream services in fork builds`. Task 11 adds the procedures above it.
  - `fork/docs/device-testing.md` with the section `## Emulator smoke test`. Task 11 adds device sections; Task 13 follows it.
  - `fork/scripts/emulator-smoke.ps1 -Apk <signed APK> -Avd <name> [-OutDir <dir>] [-Package <id>] [-Port <n>] [-ApiLevel <n>] [-CheckServices] [-Screenshots] [-ExpectStartupCrash <text>] [-KeepRunning]`: exit 0 and `Smoke test passed.` on success; a thrown error (exit 1) naming the failed step otherwise. `-Screenshots` writes `app-info.png`, `notices-1.png`, `notices-2.png`, and `launcher.png` to `-OutDir`. `-ExpectStartupCrash` replaces the smoke test with a negative control: exit 0 and `Passed: the app died at startup: <crash line>` only when the app is gone 30 seconds after one start and a crash-buffer line contains the text; it writes `control-pid.txt` and `control-crash.txt` to `-OutDir` first.

- [ ] **Step 1: Branch**

```powershell
git fetch origin
git switch -c feature/PA-FND-009-app-check origin/app
```

- [ ] **Step 2: Add the App Check hook**

In `android/app/src/main/java/com/pocketpalai/MainApplication.kt`, add `import com.google.firebase.FirebaseApp` directly after `import com.facebook.soloader.SoLoader`, and `import io.invertase.firebase.appcheck.ReactNativeFirebaseAppCheckPackage` directly after `import com.pocketpal.speech.SpeechPlaybackPackage`. Then insert three statements as the first lines inside `PackageList(this).packages.apply {`, so the block starts like this:

```kotlin
            PackageList(this).packages.apply {
              // App Check needs the default Firebase app when React Native creates its module.
              // Builds without google-services.json have none, so leave App Check out.
              if (FirebaseApp.getApps(this@MainApplication).none { it.name == FirebaseApp.DEFAULT_APP_NAME }) {
                removeAll { it is ReactNativeFirebaseAppCheckPackage }
              }
              // Packages that cannot be autolinked yet can be added manually here, for example:
```

`firebase-common` reaches the app module's compile classpath through upstream's `firebase-appcheck-playintegrity` dependency, and `FirebaseInitProvider` creates the default app before `Application.onCreate`, so the check is reliable in builds with and without Firebase.

Run `git diff origin/main -- android/app/src/main/java/com/pocketpalai/MainApplication.kt`. Expected: 7 added lines (2 imports, 5 hook lines) and no removed lines.

Add the row to the hooks table in `fork/DELTA.md`:

```markdown
| `android/app/src/main/java/com/pocketpalai/MainApplication.kt` | Leaves out the App Check package when there is no default Firebase app | Yes, first candidate |
```

- [ ] **Step 3: Compile the hook locally**

From `android/`, in the local environment:

```powershell
.\gradlew.bat --no-daemon :app:compileProdDebugKotlin
```

Expected: BUILD SUCCESSFUL. An `Unresolved reference: FirebaseApp` means the Firebase artifacts changed; stop and report instead of adding a dependency.

- [ ] **Step 4: Verify the services audit against the code**

Read each file in the "Decided by" column of the table in Step 5 and confirm the behavior column. The facts on 2026-12-27:

- `src/utils/fb.ts`: `initializeAppCheck()` calls `getApp()`, which throws without a default app; the error is rethrown.
- `src/api/benchmark.ts` and the three functions in `src/api/feedback.ts` check connectivity first, then turn any App Check failure into `AppCheckError` with "App verification failed. <Feature> is only available for official builds from Google Play Store." before any request.
- `AboutScreen.tsx` and `BenchmarkScreen.tsx` show `error.message`; `ModelErrorReportSheet.tsx` and `ContentReportSheet.tsx` show their generic error alerts.
- `PalStore.searchPalsHubPals` catches the `PalsHub API not configured` error and returns an empty list with a success state; `supabase.ts` creates no client without `SUPABASE_URL` and `SUPABASE_ANON_KEY`.
- `isPlusAvailable()` returns `__PLUS_STORE_GATE__ && ...`, and `isPlusUnlocked()` returns true when the gate is off.
- `src/services/deviceRules/rules.ts` fetches `rules.android.v2.json` from `cdn.jsdelivr.net/gh/a-ghorbani/pocketpal-device-rules@main` and returns `null` (bundled rules) on any failure.

If a fact no longer holds, write the observed behavior into the table instead, and flag it in the pull request.

- [ ] **Step 5: Write `fork/docs/maintaining.md`**

````markdown
# Maintaining the fork

Procedures for keeping PhoneAgent in sync with PocketPal AI and releasing it. Agent rules are in `fork/AGENTS.md`; the design is `fork/docs/specs/2026-12-27-fork-foundation-design.md`.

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
````

- [ ] **Step 6: Write `fork/docs/device-testing.md`**

````markdown
# Device testing

## Emulator smoke test

`fork/scripts/emulator-smoke.ps1` proves that a signed APK installs, cold-starts twice with no network without a fatal log entry, and shows the PhoneAgent name. Run it on every APK before you release it, and after changes to `MainApplication.kt`, the Gradle files, the fork patch, or `fork/brand/`.

You need Windows PowerShell 5.1 or later, `ANDROID_HOME`, a JDK 17 in `JAVA_HOME`, and an AVD with the Android 16 (API 36) `google_apis` x86_64 image. These images run arm64-only apps through ARM translation, which is why release APKs use legacy JNI packaging. Create an AVD once:

```powershell
$avdmanager = Join-Path $env:ANDROID_HOME 'cmdline-tools\latest\bin\avdmanager.bat'
'no' | & $avdmanager create avd --name PhoneAgentApi36 --package 'system-images;android-36;google_apis;x86_64' --device pixel_tablet
```

### Sign a CI artifact for testing

CI uploads unsigned APKs as the artifact `phoneagent-unsigned-apk`, and Android refuses to install unsigned APKs. Sign a copy with a throwaway key, and use that key for nothing else:

```powershell
$work = Join-Path $env:TEMP 'phoneagent-test'
New-Item -ItemType Directory -Force $work | Out-Null
gh run download <run ID> --repo utkarshq/phoneagent -n phoneagent-unsigned-apk -D $work
$tools = Join-Path $env:ANDROID_HOME 'build-tools\37.0.0'
$env:PHONEAGENT_TEST_KEY_PASSWORD = 'throwaway-test-key'
& "$env:JAVA_HOME\bin\keytool.exe" -genkeypair -keystore "$work\test-key.p12" -storetype PKCS12 -alias test -keyalg RSA -keysize 2048 -validity 2 -dname CN=phoneagent-test -storepass:env PHONEAGENT_TEST_KEY_PASSWORD
& "$tools\zipalign.exe" -P 16 -f 4 "$work\app-prod-release-unsigned.apk" "$work\aligned.apk"
& "$env:JAVA_HOME\bin\java.exe" -jar "$tools\lib\apksigner.jar" sign --ks "$work\test-key.p12" --ks-pass env:PHONEAGENT_TEST_KEY_PASSWORD --out "$work\phoneagent-test.apk" "$work\aligned.apk"
Remove-Item Env:\PHONEAGENT_TEST_KEY_PASSWORD
```

APKs signed with different keys cannot replace each other, so the smoke test uninstalls the package first. That also deletes the app's data on the emulator.

### Run the smoke test

```powershell
powershell -NoProfile -File fork/scripts/emulator-smoke.ps1 -Apk <signed APK> -Avd PhoneAgentApi36
```

- First, the device check: the emulator on the port must run the AVD named by `-Avd` at API level `-ApiLevel` (default 36). Otherwise the script stops before it changes anything, and `device.txt` in `-OutDir` records what it found.
- Without switches: a fresh install, then two cold starts with airplane mode on and Wi-Fi and mobile data off. Before each start the script checks that Android reports no default network and that a ping fails. Each start must show `Welcome to PhoneAgent` on the first onboarding screen and leave no `FATAL EXCEPTION`, Firebase, or SoLoader error in the log and nothing in the crash buffer.
- `-CheckServices`: restores the network settings as they were before the test, skips onboarding, submits the feedback form on App Info and expects the App Check error from the services table in `fork/docs/maintaining.md`, then opens the Pals screen, waits for its bottom action bar, and checks that the app keeps running. It stops with "Inconclusive" when the emulator has no internet access, for example because airplane mode was already on.
- `-Screenshots`: saves `app-info.png`, `notices-1.png`, `notices-2.png`, and `launcher.png`.
- `-ExpectStartupCrash <text>`: a negative control instead of the smoke test, for an APK that must not start. After the device check and a fresh install, the script starts the app once, waits 30 seconds, and saves the app's process ID (`control-pid.txt`) and the crash buffer (`control-crash.txt`). It passes only when the app is no longer running and a crash-buffer line contains the text, then uninstalls the APK. It changes no network setting and cannot be combined with `-CheckServices` or `-Screenshots`.

The script boots the AVD on port 5554 unless an emulator already runs there. To go offline it changes only what is not already offline (airplane mode on, Wi-Fi and mobile data off) and restores exactly those settings afterwards. It shuts down an emulator it started unless you pass `-KeepRunning`. It writes logs, screen dumps, and screenshots to `-OutDir` (default: `phoneagent-smoke` in the temp folder).
````

- [ ] **Step 7: Write `fork/scripts/emulator-smoke.ps1` (GPT builder)**

ASCII only: Windows PowerShell 5.1 reads BOM-less scripts in the ANSI code page.

```powershell
<#
.SYNOPSIS
Smoke-tests a signed PhoneAgent APK on an Android emulator.

.DESCRIPTION
Refuses to touch a device that is not the named AVD at the expected API level. Installs the APK
fresh and cold-starts it twice with every network off (airplane mode, Wi-Fi, and mobile data,
checked before each start). Fails on a fatal log entry, a crash-buffer entry, or a missing
"Welcome to <display name>" onboarding title. -CheckServices also checks how upstream services fail
in fork builds; -Screenshots saves the screens that releases are checked against. -ExpectStartupCrash
runs a negative control instead: it starts the app once and passes only when the app has died 30
seconds later with a crash-buffer line that contains the given text. See fork/docs/device-testing.md.

.EXAMPLE
powershell -NoProfile -File fork/scripts/emulator-smoke.ps1 -Apk phoneagent-test.apk -Avd PhoneAgentApi36 -CheckServices
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)] [string] $Apk,
  [Parameter(Mandatory = $true)] [string] $Avd,
  [string] $OutDir = (Join-Path ([IO.Path]::GetTempPath()) 'phoneagent-smoke'),
  [string] $Package = 'io.github.utkarshq.phoneagent',
  [int] $Port = 5554,
  [int] $ApiLevel = 36,
  [switch] $CheckServices,
  [switch] $Screenshots,
  [string] $ExpectStartupCrash,
  [switch] $KeepRunning
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 3.0

if ($ExpectStartupCrash -and ($CheckServices -or $Screenshots)) {
  throw '-ExpectStartupCrash runs alone; leave out -CheckServices and -Screenshots.'
}
if (-not $env:ANDROID_HOME) { throw 'Set ANDROID_HOME to the Android SDK folder.' }
if (-not (Test-Path -LiteralPath $Apk -PathType Leaf)) { throw "APK not found: $Apk" }
$Apk = (Resolve-Path -LiteralPath $Apk).Path
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$OutDir = (Resolve-Path -LiteralPath $OutDir).Path

$adb = Join-Path $env:ANDROID_HOME 'platform-tools\adb.exe'
$emulator = Join-Path $env:ANDROID_HOME 'emulator\emulator.exe'
$brandFile = Join-Path $PSScriptRoot '..\brand\brand.json'
$displayName = (Get-Content -Raw -Encoding UTF8 -LiteralPath $brandFile | ConvertFrom-Json).displayName
$activity = "$Package/com.pocketpal.MainActivity"
$env:ANDROID_SERIAL = "emulator-$Port"
$script:screenSize = $null
$startedEmulator = $false
$networkBefore = $null

function Invoke-Adb {
  param([string[]] $Arguments, [switch] $AllowFailure)
  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $output = @(& $adb @Arguments 2>&1 | ForEach-Object { "$_" })
    $code = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $previous
  }
  if ($code -ne 0 -and -not $AllowFailure) {
    throw "adb $($Arguments -join ' ') failed with exit code ${code}: $($output -join ' ')"
  }
  return $output
}

function Wait-Until {
  param([scriptblock] $Condition, [int] $TimeoutSeconds, [string] $Message)
  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  while (-not (& $Condition)) {
    if ((Get-Date) -gt $deadline) { throw $Message }
    Start-Sleep -Seconds 3
  }
}

function Get-UiNodes {
  $local = Join-Path $OutDir 'ui.xml'
  Remove-Item -LiteralPath $local -ErrorAction SilentlyContinue
  Invoke-Adb @('shell', 'rm', '-f', '/sdcard/phoneagent-ui.xml') -AllowFailure | Out-Null
  Invoke-Adb @('shell', 'uiautomator', 'dump', '/sdcard/phoneagent-ui.xml') -AllowFailure | Out-Null
  Invoke-Adb @('pull', '/sdcard/phoneagent-ui.xml', $local) -AllowFailure | Out-Null
  if (-not (Test-Path -LiteralPath $local)) { return @() }
  try {
    return @(([xml](Get-Content -Raw -Encoding UTF8 -LiteralPath $local)).SelectNodes('//node'))
  } catch {
    return @()
  }
}

function Test-UiNode {
  param($Node, [string] $Match, [switch] $Contains)
  foreach ($name in 'resource-id', 'text', 'content-desc', 'hint') {
    $value = $Node.GetAttribute($name)
    if ($Contains) {
      if ($value.Contains($Match)) { return $true }
    } elseif ($value -ceq $Match) {
      return $true
    }
  }
  return $false
}

function Invoke-NodeTap {
  param($Node)
  $bounds = @([regex]::Matches($Node.GetAttribute('bounds'), '\d+') | ForEach-Object { [int]$_.Value })
  $x = [int](($bounds[0] + $bounds[2]) / 2)
  $y = [int](($bounds[1] + $bounds[3]) / 2)
  Invoke-Adb @('shell', 'input', 'tap', "$x", "$y") | Out-Null
  Start-Sleep -Seconds 2
}

function Close-PermissionPrompt {
  param($Nodes)
  $deny = $Nodes | Where-Object { $_.GetAttribute('resource-id') -like 'com.android.permissioncontroller:id/permission_deny*' } | Select-Object -First 1
  if ($null -eq $deny) { return $false }
  Invoke-NodeTap $deny
  return $true
}

function Invoke-Swipe {
  if ($null -eq $script:screenSize) {
    $text = (Invoke-Adb @('shell', 'wm', 'size')) -join ' '
    if ($text -notmatch '(\d+)x(\d+)') { throw "Cannot read the screen size from: $text" }
    $script:screenSize = @([int]$Matches[1], [int]$Matches[2])
  }
  $x = [int]($script:screenSize[0] / 2)
  $from = [int]($script:screenSize[1] * 0.75)
  $to = [int]($script:screenSize[1] * 0.35)
  Invoke-Adb @('shell', 'input', 'swipe', "$x", "$from", "$x", "$to", '400') | Out-Null
  Start-Sleep -Seconds 1
}

function Find-UiNode {
  param([string] $Match, [switch] $Contains, [switch] $Scroll, [int] $TimeoutSeconds = 45)
  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  $swipes = 0
  while ((Get-Date) -lt $deadline) {
    $nodes = @(Get-UiNodes)
    if (Close-PermissionPrompt $nodes) { continue }
    $node = $nodes | Where-Object { Test-UiNode $_ $Match -Contains:$Contains } | Select-Object -First 1
    if ($null -ne $node) { return $node }
    if ($Scroll -and $swipes -lt 6) {
      Invoke-Swipe
      $swipes++
    } else {
      Start-Sleep -Seconds 2
    }
  }
  throw "No screen element matched '$Match' within $TimeoutSeconds seconds. Last screen dump: $(Join-Path $OutDir 'ui.xml')"
}

function Invoke-UiTap {
  param([string] $Match, [switch] $Scroll)
  Invoke-NodeTap (Find-UiNode $Match -Scroll:$Scroll)
}

function Save-Screen {
  param([string] $Name)
  $file = Join-Path $OutDir "$Name.png"
  Invoke-Adb @('shell', 'screencap', '-p', '/sdcard/phoneagent-screen.png') | Out-Null
  Invoke-Adb @('pull', '/sdcard/phoneagent-screen.png', $file) | Out-Null
  Write-Host "Saved $file"
}

function Start-App {
  param([string] $Step)
  Invoke-Adb @('shell', 'am', 'force-stop', $Package) | Out-Null
  Invoke-Adb @('logcat', '-c') | Out-Null
  $result = Invoke-Adb @('shell', 'am', 'start', '-W', '-n', $activity)
  $result | ForEach-Object { Write-Host "  $_" }
  if (-not ($result -match '^Status: ok')) { throw "${Step}: am start did not report 'Status: ok'" }
}

function Assert-AppHealthy {
  param([string] $Step)
  $appPid = "$(Invoke-Adb @('shell', 'pidof', $Package) -AllowFailure)".Trim()
  if (-not $appPid) { throw "${Step}: $Package is not running" }
  $log = @(Invoke-Adb @('logcat', '-d'))
  [IO.File]::WriteAllLines((Join-Path $OutDir "logcat-$($Step -replace '\W+', '-').txt"), [string[]]$log)
  $fatal = @($log | Select-String -Pattern 'FATAL EXCEPTION|Default FirebaseApp is not initialized|SoLoaderDSONotFoundError')
  if ($fatal.Count -gt 0) { throw "${Step}: fatal log entries: $($fatal -join ' | ')" }
  $crash = @(Invoke-Adb @('logcat', '-d', '-b', 'crash') | Where-Object { $_.Trim() -and $_ -notmatch '^-+ beginning of' })
  if ($crash.Count -gt 0) { throw "${Step}: the crash log buffer has entries, starting with: $($crash[0])" }
}

function Get-GlobalSetting {
  param([string] $Name)
  return "$(Invoke-Adb @('shell', 'settings', 'get', 'global', $Name) -AllowFailure)".Trim()
}

function Set-Offline {
  $script:networkBefore = @{
    airplane = (Get-GlobalSetting 'airplane_mode_on')
    wifi = (Get-GlobalSetting 'wifi_on')
    data = (Get-GlobalSetting 'mobile_data')
  }
  if ($script:networkBefore.airplane -ne '1') {
    Invoke-Adb @('shell', 'cmd', 'connectivity', 'airplane-mode', 'enable') | Out-Null
  }
  # wifi_on: 1 enabled, 2 enabled in airplane mode, 0 and 3 disabled.
  if ($script:networkBefore.wifi -in '1', '2') { Invoke-Adb @('shell', 'svc', 'wifi', 'disable') -AllowFailure | Out-Null }
  if ($script:networkBefore.data -eq '1') { Invoke-Adb @('shell', 'svc', 'data', 'disable') -AllowFailure | Out-Null }
  Start-Sleep -Seconds 5
}

function Restore-Network {
  if ($null -eq $script:networkBefore) { return }
  if ($script:networkBefore.airplane -ne '1') {
    Invoke-Adb @('shell', 'cmd', 'connectivity', 'airplane-mode', 'disable') -AllowFailure | Out-Null
  }
  if ($script:networkBefore.wifi -in '1', '2') { Invoke-Adb @('shell', 'svc', 'wifi', 'enable') -AllowFailure | Out-Null }
  if ($script:networkBefore.data -eq '1') { Invoke-Adb @('shell', 'svc', 'data', 'enable') -AllowFailure | Out-Null }
  $script:networkBefore = $null
  Start-Sleep -Seconds 5
}

function Assert-Offline {
  param([string] $Step)
  $default = "$(Invoke-Adb @('shell', 'dumpsys', 'connectivity') | Select-String -SimpleMatch 'Active default network:' | Select-Object -First 1)".Trim()
  $probe = (Invoke-Adb @('shell', 'ping', '-c', '1', '-W', '3', '8.8.8.8') -AllowFailure) -join ' '
  if ($default -ne 'Active default network: none' -or $probe -match 'bytes from') {
    throw "${Step}: the emulator still has a usable network ($default; ping: $probe)"
  }
  Write-Host "  ${Step}: $default; ping fails"
}

function Invoke-StartupCrashControl {
  Invoke-Adb @('shell', 'am', 'force-stop', $Package) | Out-Null
  Invoke-Adb @('logcat', '-b', 'all', '-c') | Out-Null
  Invoke-Adb @('shell', 'am', 'start', '-W', '-n', $activity) -AllowFailure | ForEach-Object { Write-Host "  $_" }
  Start-Sleep -Seconds 30
  $appPid = "$(Invoke-Adb @('shell', 'pidof', $Package) -AllowFailure)".Trim()
  [IO.File]::WriteAllText((Join-Path $OutDir 'control-pid.txt'), "pid=$appPid`n")
  $crash = @(Invoke-Adb @('logcat', '-d', '-b', 'crash'))
  [IO.File]::WriteAllLines((Join-Path $OutDir 'control-crash.txt'), [string[]]$crash)
  if ($appPid) {
    throw "Control: $Package is still running (pid $appPid), so it did not die at startup. See $OutDir\control-crash.txt"
  }
  $line = $crash | Where-Object { $_.Contains($ExpectStartupCrash) } | Select-Object -First 1
  if ($null -eq $line) {
    throw "Control: no crash-buffer line contains '$ExpectStartupCrash'. See $OutDir\control-crash.txt"
  }
  Write-Host "Passed: the app died at startup: $($line.Trim())"
  Invoke-Adb @('uninstall', $Package) -AllowFailure | Out-Null
}

try {
  if ("$(Invoke-Adb @('get-state') -AllowFailure)".Trim() -ne 'device') {
    Write-Host "Starting AVD $Avd on port $Port"
    $emulatorArgs = @('-avd', $Avd, '-port', "$Port", '-no-snapshot', '-no-boot-anim', '-no-audio')
    Start-Process -FilePath $emulator -ArgumentList $emulatorArgs -RedirectStandardOutput (Join-Path $OutDir 'emulator.log') -RedirectStandardError (Join-Path $OutDir 'emulator-errors.log')
    $startedEmulator = $true
  }
  Wait-Until { "$(Invoke-Adb @('get-state') -AllowFailure)".Trim() -eq 'device' } 300 "The emulator did not connect within 5 minutes; see $OutDir\emulator.log"
  Wait-Until { "$(Invoke-Adb @('shell', 'getprop', 'sys.boot_completed') -AllowFailure)".Trim() -eq '1' } 600 'The emulator did not finish booting within 10 minutes'

  $avdName = "$(@(Invoke-Adb @('emu', 'avd', 'name')) | Where-Object { $_.Trim() -and $_.Trim() -ne 'OK' } | Select-Object -First 1)".Trim()
  $sdk = "$(Invoke-Adb @('shell', 'getprop', 'ro.build.version.sdk'))".Trim()
  [IO.File]::WriteAllText((Join-Path $OutDir 'device.txt'), "serial=$env:ANDROID_SERIAL avd=$avdName sdk=$sdk`n")
  if ($avdName -ne $Avd) { throw "$env:ANDROID_SERIAL runs AVD '$avdName', not '$Avd'. Nothing was changed on it." }
  if ($sdk -ne "$ApiLevel") { throw "$env:ANDROID_SERIAL runs API level $sdk, not $ApiLevel. Nothing was changed on it." }
  Write-Host "Device: $env:ANDROID_SERIAL, AVD $avdName, API level $sdk"

  Invoke-Adb @('uninstall', $Package) -AllowFailure | Out-Null
  $install = Invoke-Adb @('install', $Apk)
  if (-not ($install -match '^Success')) { throw "adb install did not report Success: $($install -join ' ')" }

  if ($ExpectStartupCrash) {
    Invoke-StartupCrashControl
    return
  }

  Set-Offline
  foreach ($run in 1, 2) {
    $step = "cold start $run"
    Assert-Offline $step
    Start-App $step
    Find-UiNode "Welcome to $displayName" -TimeoutSeconds 120 | Out-Null
    Start-Sleep -Seconds 10
    Assert-AppHealthy $step
    Write-Host "Passed: $step with no network"
  }

  if ($CheckServices -or $Screenshots) {
    Restore-Network
    Start-App 'skip onboarding'
    Invoke-UiTap 'onboarding-skip'
    Find-UiNode 'Open drawer' | Out-Null
  }

  if ($Screenshots) {
    Start-App 'app info'
    Invoke-UiTap 'Open drawer'
    Invoke-UiTap 'App Info'
    Find-UiNode $displayName | Out-Null
    Find-UiNode 'is an unofficial fork of PocketPal AI' -Contains | Out-Null
    Save-Screen 'app-info'
    Invoke-UiTap 'about-open-source-notices' -Scroll
    Find-UiNode "# ${displayName}: unofficial fork notice" -Contains | Out-Null
    Save-Screen 'notices-1'
    Find-UiNode '# PocketPal AI (MIT License)' -Contains -Scroll | Out-Null
    Invoke-Swipe
    Save-Screen 'notices-2'
    Assert-AppHealthy 'screenshots'
  }

  if ($CheckServices) {
    Start-App 'feedback'
    Invoke-UiTap 'Open drawer'
    Invoke-UiTap 'App Info'
    Invoke-UiTap 'Sharing your thoughts' -Scroll
    Invoke-UiTap 'e.g., summarization, roleplay, etc.'
    Invoke-Adb @('shell', 'input', 'text', 'smoketest') | Out-Null
    if (((Invoke-Adb @('shell', 'dumpsys', 'input_method')) -join "`n") -match 'mInputShown=true') {
      Invoke-Adb @('shell', 'input', 'keyevent', 'KEYCODE_BACK') | Out-Null
      Start-Sleep -Seconds 1
    }
    Invoke-UiTap 'Submit Feedback' -Scroll
    $message = (Find-UiNode 'android:id/message' -TimeoutSeconds 60).GetAttribute('text')
    if ($message -like 'No internet connection*') {
      throw "Inconclusive: the emulator has no internet access, so the feedback form never reached App Check: $message"
    }
    if ($message -notlike 'App verification failed.*') { throw "Feedback showed '$message' instead of the App Check error" }
    Write-Host "Passed: feedback fails gracefully: $message"
    Start-App 'pals'
    Invoke-UiTap 'Open drawer'
    Invoke-UiTap 'drawer-item-pals'
    Find-UiNode 'bottom-action-search' -TimeoutSeconds 60 | Out-Null
    Start-Sleep -Seconds 5
    Assert-AppHealthy 'pals'
    Write-Host 'Passed: the Pals screen opens without PalsHub configuration'
  }

  if ($Screenshots) {
    Invoke-Adb @('shell', 'input', 'keyevent', 'KEYCODE_HOME') | Out-Null
    Start-Sleep -Seconds 2
    Invoke-Adb @('shell', 'input', 'keyevent', 'KEYCODE_ALL_APPS') | Out-Null
    Start-Sleep -Seconds 2
    Find-UiNode $displayName -Scroll | Out-Null
    Save-Screen 'launcher'
  }
  Write-Host "Smoke test passed. Output: $OutDir"
} finally {
  Restore-Network
  if ($startedEmulator -and -not $KeepRunning) {
    Invoke-Adb @('emu', 'kill') -AllowFailure | Out-Null
  }
}
```

Static checks:

```powershell
$tokens = $null
$errors = $null
[void][System.Management.Automation.Language.Parser]::ParseFile((Resolve-Path fork/scripts/emulator-smoke.ps1).Path, [ref]$tokens, [ref]$errors)
$errors.Count
[regex]::IsMatch([IO.File]::ReadAllText((Resolve-Path fork/scripts/emulator-smoke.ps1).Path), '[^\x00-\x7F]')
powershell -NoProfile -File fork/scripts/emulator-smoke.ps1 -Apk missing.apk -Avd none; $LASTEXITCODE
powershell -NoProfile -File fork/scripts/emulator-smoke.ps1 -Apk missing.apk -Avd none -ExpectStartupCrash x -Screenshots; $LASTEXITCODE
```

Expected: `0`; `False`; `APK not found: missing.apk` and exit code 1; `-ExpectStartupCrash runs alone; leave out -CheckServices and -Screenshots.` and exit code 1.

- [ ] **Step 8: Changelog, gate, commit, and pull request**

Add to the `## 1.25.1-fork.1` section of `fork/CHANGELOG.md`:

```markdown
- Starts without a Firebase configuration. Benchmark sharing, feedback, and error and content reports need PocketPal AI's official store builds, so they show a verification error and send nothing.
```

```powershell
node fork/scripts/test.mjs
node fork/scripts/check-brand.mjs
git add android/app/src/main/java/com/pocketpalai/MainApplication.kt fork
git commit -m "feat(fork): start without Firebase, record upstream services, add the emulator smoke test"
node fork/scripts/check-delta.mjs
```

Expected: tests and the brand guard pass; the delta guard reports six hooks.

Reviews come next, before anything runs on the emulator: GPT reviews the hook and the docs; the Anthropic reviewer (a different model from the builder's) reviews `emulator-smoke.ps1`, in particular that it changes nothing on a device before the AVD and API checks pass, uninstalls only `-Package`, changes only the network settings that are not already offline and restores exactly those, turning airplane mode off before it turns Wi-Fi back on, for both enabled Wi-Fi states (`wifi_on` 1 and 2), and that `-ExpectStartupCrash` saves the process ID and the crash buffer before it decides, and passes only when the app is gone and a crash line contains the text. Fix CRITICAL and HIGH findings and get them re-reviewed. Then update `fork/STATUS.md` (PA-FND-009 `in review`), commit, push, and open the pull request with both review records.

- [ ] **Step 9: CI**

```powershell
gh pr checks <number> --repo utkarshq/phoneagent --watch --interval 60
```

Expected: `checks` passes; `apk` builds (the hook can change the APK), compiles the hook, passes the APK guard, and uploads `phoneagent-unsigned-apk`.

- [ ] **Step 10: Runtime gate on the emulator (orchestrator)**

Download this pull request's APK and, as a control, the APK that Task 8's merged pull request built without the hook, both selected by head commit, and sign both with a throwaway key:

```powershell
$work = Join-Path $env:TEMP 'opencode\phoneagent-pr9'
Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force "$work\control" | Out-Null
$sha = git rev-parse HEAD
$run = ((gh run list --repo utkarshq/phoneagent --workflow fork-apk.yml --commit $sha --status success --limit 20 --json databaseId,event | Out-String | ConvertFrom-Json) | Where-Object event -eq 'pull_request' | Select-Object -First 1).databaseId
if (-not $run) { throw "No successful apk run for $sha yet" }
gh run download $run --repo utkarshq/phoneagent -n phoneagent-unsigned-apk -D $work
if ($LASTEXITCODE -ne 0) { throw "Downloading the APK of run $run failed" }
$controlSha = ((gh pr list --repo utkarshq/phoneagent --state merged --head feature/PA-FND-008-apk --json number,headRefOid | Out-String | ConvertFrom-Json) | Select-Object -First 1).headRefOid
if (-not $controlSha) { throw 'The merged Task 8 pull request was not found' }
$controlRun = ((gh run list --repo utkarshq/phoneagent --workflow fork-apk.yml --commit $controlSha --status success --limit 20 --json databaseId,event | Out-String | ConvertFrom-Json) | Where-Object event -eq 'pull_request' | Select-Object -First 1).databaseId
if (-not $controlRun) { throw "No successful apk run for Task 8's head $controlSha" }
gh run download $controlRun --repo utkarshq/phoneagent -n phoneagent-unsigned-apk -D "$work\control"
if ($LASTEXITCODE -ne 0) { throw "Downloading the control APK of run $controlRun failed" }
"control: Task 8 head $controlSha, run $controlRun"
$tools = Join-Path $env:ANDROID_HOME 'build-tools\37.0.0'
$env:PHONEAGENT_TEST_KEY_PASSWORD = 'throwaway-test-key'
& "$env:JAVA_HOME\bin\keytool.exe" -genkeypair -keystore "$work\test-key.p12" -storetype PKCS12 -alias test -keyalg RSA -keysize 2048 -validity 2 -dname CN=phoneagent-test -storepass:env PHONEAGENT_TEST_KEY_PASSWORD
& "$tools\zipalign.exe" -P 16 -f 4 "$work\app-prod-release-unsigned.apk" "$work\aligned.apk"
& "$env:JAVA_HOME\bin\java.exe" -jar "$tools\lib\apksigner.jar" sign --ks "$work\test-key.p12" --ks-pass env:PHONEAGENT_TEST_KEY_PASSWORD --out "$work\phoneagent-test.apk" "$work\aligned.apk"
& "$tools\zipalign.exe" -P 16 -f 4 "$work\control\app-prod-release-unsigned.apk" "$work\control\aligned.apk"
& "$env:JAVA_HOME\bin\java.exe" -jar "$tools\lib\apksigner.jar" sign --ks "$work\test-key.p12" --ks-pass env:PHONEAGENT_TEST_KEY_PASSWORD --out "$work\phoneagent-control.apk" "$work\control\aligned.apk"
Remove-Item Env:\PHONEAGENT_TEST_KEY_PASSWORD
Get-ChildItem $work -Filter 'phoneagent-*.apk' | Select-Object Name, Length
```

Expected: the control line names Task 8's head commit and its run; `phoneagent-control.apk` and `phoneagent-test.apk`. Run the smoke test on the owner's API 36 AVD from the earlier Loyal tests. If that kit is gone, create `PhoneAgentApi36` as in `fork/docs/device-testing.md`, use it with the default AVD home, and use that name for `$avd` in both blocks below.

```powershell
$work = Join-Path $env:TEMP 'opencode\phoneagent-pr9'
$kit = "$env:USERPROFILE\.copilot\session-state\7de3e44c-eb2b-447f-8b66-d8eed0bb2491\files\pocketpal-emulator-test"
$env:ANDROID_AVD_HOME = "$kit\avd"
$env:ANDROID_USER_HOME = "$kit\android-user"
$avd = 'PocketPalLoyalApi36'
powershell -NoProfile -File fork/scripts/emulator-smoke.ps1 -Apk "$work\phoneagent-test.apk" -Avd $avd -CheckServices -OutDir "$work\smoke"
"smoke test exit code: $LASTEXITCODE"
```

Expected: `Device: emulator-5554, AVD PocketPalLoyalApi36, API level 36`, `Passed: cold start 1 with no network`, `Passed: cold start 2 with no network`, `Passed: feedback fails gracefully: App verification failed. Feedback submission is only available for official builds from Google Play Store.`, `Passed: the Pals screen opens without PalsHub configuration`, `Smoke test passed.`, and exit code `0`. A script defect goes back to the GPT builder on this branch, and the fix is re-reviewed before the script runs again; an app defect follows the escalation rules. "Inconclusive" means the emulator has no internet; record it in the pull request and rely on Step 4 for that row.

Then the control, as its own run of the script, so the same device check guards it:

```powershell
$work = Join-Path $env:TEMP 'opencode\phoneagent-pr9'
$kit = "$env:USERPROFILE\.copilot\session-state\7de3e44c-eb2b-447f-8b66-d8eed0bb2491\files\pocketpal-emulator-test"
$env:ANDROID_AVD_HOME = "$kit\avd"
$env:ANDROID_USER_HOME = "$kit\android-user"
$avd = 'PocketPalLoyalApi36'
powershell -NoProfile -File fork/scripts/emulator-smoke.ps1 -Apk "$work\phoneagent-control.apk" -Avd $avd -ExpectStartupCrash 'Default FirebaseApp is not initialized in this process io.github.utkarshq.phoneagent' -OutDir "$work\control-run"
"control exit code: $LASTEXITCODE"
Get-Content "$work\control-run\control-pid.txt"
```

Expected: the same `Device:` line; `Passed: the app died at startup:` followed by the crash line, which contains `java.lang.IllegalStateException: Default FirebaseApp is not initialized in this process io.github.utkarshq.phoneagent`; exit code `0`; and `pid=`. That line is the evidence that the fork needs the hook, and PA-UP-001 quotes it. If the control fails, stop and report to the owner with `$work\control-run`, which keeps `control-crash.txt`, `control-pid.txt`, and `device.txt`: the hook's reason in spec §2 did not reproduce.

- [ ] **Step 11: Merge**

Put in the pull request body the smoke-test output and `device.txt`, and the control's output with the control line (Task 8's head commit and run), its `Passed: the app died at startup:` line, and `control-pid.txt`. Then set PA-FND-009 to `done`, commit, push, update the review record if a fix was reviewed again, run the [review-record check](#review-record-check) with `-Number <number>`, and merge with `gh pr merge <number> --repo utkarshq/phoneagent --merge --delete-branch`.

---

### Task 10: Release guard, release jobs, and signing (PA-FND-010)

Nobody pushes a `v*` tag before Task 12 has created the protected `release` environment: GitHub creates a missing environment on first use, without protection rules.

**Files:**
- Create: `fork/scripts/lib/release.mjs`, `fork/scripts/lib/release.test.mjs`, `fork/scripts/check-release.mjs`, `fork/scripts/sign-apk.sh`
- Modify: `.github/workflows/fork-apk.yml` (adds the `release-check` and `release` jobs), `fork/STATUS.md`

**Interfaces:**
- Consumes: `computeVersion`, `parseVersionProperties` (Task 8), `git` (Task 3), the `## <versionName>` headings of `fork/CHANGELOG.md` (Task 2), `verify-apk.sh` and the `phoneagent-unsigned-apk` artifact (Task 8).
- Produces:
  - `release.mjs`: `extractChangelogSection(markdown, versionName): string` (throws when the section is missing, empty, or present more than once), `checkReleaseRules({tag, version, onFirstParent, published}): string[]` where `version` is a `computeVersion()` result and `published` is `Array<{tag, versionCode}>`, `releaseNotes({section, version, certSha256, displayName}): string` (throws unless `certSha256` is 64 lowercase hex characters).
  - `check-release.mjs --tag <tag> [--commit <ref, default HEAD>] [--app-ref <ref, default origin/app>] [--repo <owner/name, default utkarshq/phoneagent>] [--cert-sha256 <hex> --notes-out <file>] [--github-output]`: exit 0 on pass, 1 on a failed rule, 2 on bad usage. `--github-output` appends `version-name`, `version-code`, and `display-name`, and, when it writes notes, `notes-cert-sha256`: the fingerprint in their footer, without colons and in lowercase.
  - `sign-apk.sh --in <unsigned APK> --out <signed APK> --keystore <PKCS#12 file>`, password from `RELEASE_KEYSTORE_PASSWORD`, key alias `phoneagent`.
  - Jobs `release-check` and `release` in `fork-apk.yml`. `release-check` outputs `version-name`, `version-code`, `display-name`, `notes-cert-sha256` (the fingerprint written into the notes' footer), and `published-releases` (a SHA-256 digest of the sorted tag names of the published releases, taken before the release guard reads them), and uploads the artifact `phoneagent-release-notes`. `release` recomputes the digest and stops when it differs, stops when `notes-cert-sha256` differs from `RELEASE_CERT_SHA256` normalized the way `verify-apk.sh` normalizes it, then signs and publishes with those outputs and that notes file. Task 12 creates the `release` environment, its secrets `RELEASE_KEYSTORE_B64` and `RELEASE_KEYSTORE_PASSWORD`, and the variable `RELEASE_CERT_SHA256` (64 lowercase hex characters, apksigner's format). Task 11 writes `fork/docs/maintaining.md#release`.

- [ ] **Step 1: Branch**

```powershell
git fetch origin
git switch -c feature/PA-FND-010-release origin/app
```

- [ ] **Step 2: Write the failing release tests**

`fork/scripts/lib/release.test.mjs`:

```js
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {test} from 'node:test';
import {forkDir} from './paths.mjs';
import {checkReleaseRules, extractChangelogSection, releaseNotes} from './release.mjs';
import {computeVersion, parseVersionProperties} from './version.mjs';

const version = {
  upstreamVersionName: '1.25.1',
  upstreamVersionCode: 163,
  forkRevision: 2,
  versionCode: 16302,
  versionName: '1.25.1-fork.2',
};
const cert = 'ab'.repeat(32);
const CHANGELOG = [
  '# Changelog',
  '',
  'Intro.',
  '',
  '## 1.25.1-fork.2',
  '',
  '- Second.',
  '',
  '### Notes',
  '',
  '- Detail.',
  '',
  '## 1.25.1-fork.1',
  '',
  '- First.',
  '',
].join('\n');

test('extractChangelogSection returns the body up to the next version heading', () => {
  assert.equal(extractChangelogSection(CHANGELOG, '1.25.1-fork.2'), '- Second.\n\n### Notes\n\n- Detail.');
  assert.equal(extractChangelogSection(CHANGELOG, '1.25.1-fork.1'), '- First.');
});

test('extractChangelogSection rejects a missing or empty section', () => {
  assert.throws(() => extractChangelogSection(CHANGELOG, '1.25.1-fork.3'), /no "## 1\.25\.1-fork\.3" section/);
  assert.throws(() => extractChangelogSection('## 1.0.0-fork.1\n\n## 0.9.0-fork.1\n- x\n', '1.0.0-fork.1'), /is empty/);
});

test('extractChangelogSection rejects a version with two sections', () => {
  const twice = '## 1.0.0-fork.1\n\n- From the sync.\n\n## 1.0.0-fork.1\n\n- From the release.\n';
  assert.throws(() => extractChangelogSection(twice, '1.0.0-fork.1'), /has 2 "## 1\.0\.0-fork\.1" sections/);
});

test('the committed changelog has a section for the current version', () => {
  const current = computeVersion(parseVersionProperties(readFileSync(join(forkDir, 'version.properties'), 'utf8')));
  const section = extractChangelogSection(readFileSync(join(forkDir, 'CHANGELOG.md'), 'utf8'), current.versionName);
  assert.ok(section.length > 0);
});

test('checkReleaseRules passes a valid release', () => {
  const published = [{tag: 'v1.25.1-fork.1', versionCode: 16301}];
  assert.deepEqual(checkReleaseRules({tag: 'v1.25.1-fork.2', version, onFirstParent: true, published}), []);
});

test('checkReleaseRules reports a tag mismatch and a commit off the app branch', () => {
  const failures = checkReleaseRules({tag: 'v1.25.1-fork.3', version, onFirstParent: false, published: []});
  assert.deepEqual(failures, [
    'The tag v1.25.1-fork.3 does not match fork/version.properties, which gives v1.25.1-fork.2',
    'The commit to release is not on the first-parent history of the app branch; tag a merge commit of app',
  ]);
});

test('checkReleaseRules ignores the release of the same tag and compares every other one', () => {
  const published = [
    {tag: 'v1.25.1-fork.2', versionCode: 16302},
    {tag: 'v1.26.0-fork.1', versionCode: 16401},
  ];
  assert.deepEqual(checkReleaseRules({tag: 'v1.25.1-fork.2', version, onFirstParent: true, published}), [
    'versionCode 16302 is not greater than 16401 of the published release v1.26.0-fork.1',
  ]);
});

test('with two tags outstanding, the one that publishes second must have the higher versionCode', () => {
  const third = {...version, forkRevision: 3, versionCode: 16303, versionName: '1.25.1-fork.3'};
  const before = [{tag: 'v1.25.1-fork.1', versionCode: 16301}];
  assert.deepEqual(checkReleaseRules({tag: 'v1.25.1-fork.2', version, onFirstParent: true, published: before}), []);
  assert.deepEqual(checkReleaseRules({tag: 'v1.25.1-fork.3', version: third, onFirstParent: true, published: before}), []);
  const afterThird = [...before, {tag: 'v1.25.1-fork.3', versionCode: 16303}];
  assert.deepEqual(checkReleaseRules({tag: 'v1.25.1-fork.2', version, onFirstParent: true, published: afterThird}), [
    'versionCode 16302 is not greater than 16303 of the published release v1.25.1-fork.3',
  ]);
});

test('releaseNotes appends the standard footer', () => {
  const notes = releaseNotes({section: '- Second.', version, certSha256: cert, displayName: 'PhoneAgent'});
  assert.ok(notes.startsWith('- Second.\n\n---\n'));
  assert.match(notes, /Unofficial build: PhoneAgent is a fork of \[PocketPal AI\]/);
  assert.match(notes, /- Upstream base: PocketPal AI 1\.25\.1/);
  assert.match(notes, /- versionCode: 16302/);
  assert.ok(notes.includes(`- Signing certificate SHA-256: \`${cert}\``));
  assert.ok(notes.endsWith('\n'));
});

test('releaseNotes rejects a malformed certificate fingerprint', () => {
  for (const certSha256 of ['', 'AB'.repeat(32), 'ab:cd', undefined]) {
    assert.throws(() => releaseNotes({section: '- x', version, certSha256, displayName: 'PhoneAgent'}), /64 lowercase hex/);
  }
});
```

Run: `node fork/scripts/test.mjs`. Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `release.mjs`.

- [ ] **Step 3: Write `fork/scripts/lib/release.mjs` and run the tests**

```js
const CERT_SHA256 = /^[0-9a-f]{64}$/;

export function extractChangelogSection(markdown, versionName) {
  const lines = markdown.split(/\r?\n/);
  const heading = `## ${versionName}`;
  const starts = lines.flatMap((line, index) => (line.trim() === heading ? [index] : []));
  if (starts.length === 0) {
    throw new Error(`fork/CHANGELOG.md has no "${heading}" section`);
  }
  if (starts.length > 1) {
    throw new Error(`fork/CHANGELOG.md has ${starts.length} "${heading}" sections; merge them into one`);
  }
  const start = starts[0];
  const next = lines.findIndex((line, index) => index > start && /^#{1,2} /.test(line));
  const section = lines
    .slice(start + 1, next === -1 ? lines.length : next)
    .join('\n')
    .trim();
  if (section === '') {
    throw new Error(`The "## ${versionName}" section of fork/CHANGELOG.md is empty`);
  }
  return section;
}

export function checkReleaseRules({tag, version, onFirstParent, published}) {
  const failures = [];
  const expected = `v${version.versionName}`;
  if (tag !== expected) {
    failures.push(`The tag ${tag} does not match fork/version.properties, which gives ${expected}`);
  }
  if (!onFirstParent) {
    failures.push(
      'The commit to release is not on the first-parent history of the app branch; tag a merge commit of app',
    );
  }
  for (const release of published) {
    if (release.tag !== tag && version.versionCode <= release.versionCode) {
      failures.push(
        `versionCode ${version.versionCode} is not greater than ${release.versionCode} of the published release ${release.tag}`,
      );
    }
  }
  return failures;
}

export function releaseNotes({section, version, certSha256, displayName}) {
  if (!CERT_SHA256.test(certSha256 ?? '')) {
    throw new Error('The certificate SHA-256 must be 64 lowercase hex characters without colons');
  }
  return [
    section,
    '',
    '---',
    '',
    `Unofficial build: ${displayName} is a fork of [PocketPal AI](https://github.com/a-ghorbani/pocketpal-ai) and is not affiliated with it.`,
    '',
    `- Upstream base: PocketPal AI ${version.upstreamVersionName}`,
    `- versionCode: ${version.versionCode}`,
    `- Signing certificate SHA-256: \`${certSha256}\``,
    '',
    'Check the download with `sha256sum -c SHA256SUMS.txt` and its signer with `apksigner verify --print-certs`.',
    '',
  ].join('\n');
}
```

Run: `node fork/scripts/test.mjs`. Expected: PASS.

- [ ] **Step 4: Write `fork/scripts/check-release.mjs`**

```js
import {execFileSync} from 'node:child_process';
import {appendFileSync, writeFileSync} from 'node:fs';
import {git} from './lib/git.mjs';
import {checkReleaseRules, extractChangelogSection, releaseNotes} from './lib/release.mjs';
import {computeVersion, parseVersionProperties} from './lib/version.mjs';

const USAGE =
  'usage: node fork/scripts/check-release.mjs --tag <tag> [--commit <ref>] [--app-ref <ref>] [--repo <owner/name>] ' +
  '[--cert-sha256 <hex> --notes-out <file>] [--github-output]';
const VALUE_FLAGS = {
  '--tag': 'tag',
  '--commit': 'commit',
  '--app-ref': 'appRef',
  '--repo': 'repo',
  '--cert-sha256': 'certSha256',
  '--notes-out': 'notesOut',
};

function parseArgs(argv) {
  const options = {commit: 'HEAD', appRef: 'origin/app', repo: 'utkarshq/phoneagent', githubOutput: false};
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (flag === '--github-output') {
      options.githubOutput = true;
    } else if (VALUE_FLAGS[flag] && index + 1 < argv.length && !argv[index + 1].startsWith('--')) {
      options[VALUE_FLAGS[flag]] = argv[index + 1];
      index += 1;
    } else {
      throw new Error(`unknown or incomplete argument: ${flag}`);
    }
  }
  if (!options.tag) {
    throw new Error('--tag is required');
  }
  if (options.notesOut && options.certSha256 === undefined) {
    throw new Error('--notes-out needs --cert-sha256');
  }
  if (options.githubOutput && !process.env.GITHUB_OUTPUT) {
    throw new Error('--github-output needs the GITHUB_OUTPUT environment variable');
  }
  return options;
}

let options;
try {
  options = parseArgs(process.argv.slice(2));
} catch (error) {
  console.error(`${error.message}\n${USAGE}`);
  process.exit(2);
}

const failures = [];
const commit = git(['rev-parse', '--verify', `${options.commit}^{commit}`]).trim();
const versionAt = ref => computeVersion(parseVersionProperties(git(['show', `${ref}:fork/version.properties`])));
const version = versionAt(commit);
const displayName = JSON.parse(git(['show', `${commit}:fork/brand/brand.json`])).displayName;

const tagged = git(['rev-parse', '--verify', '--quiet', `refs/tags/${options.tag}^{commit}`], {allowFailure: true});
if (tagged !== null && tagged.trim() !== commit) {
  failures.push(`The tag ${options.tag} already exists and points at ${tagged.trim()}, not at ${commit}`);
}
const onFirstParent = git(['rev-list', '--first-parent', options.appRef]).split('\n').includes(commit);

const published = [];
try {
  const tags = execFileSync(
    'gh',
    ['api', '--paginate', `repos/${options.repo}/releases?per_page=100`, '--jq', '.[] | select(.draft | not) | .tag_name'],
    {encoding: 'utf8', maxBuffer: 16 * 1024 * 1024},
  )
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);
  for (const tagName of tags.filter(name => name !== options.tag)) {
    try {
      published.push({tag: tagName, versionCode: versionAt(`refs/tags/${tagName}`).versionCode});
    } catch (error) {
      failures.push(`Cannot read fork/version.properties at the published release ${tagName}: ${error.message}`);
    }
  }
} catch (error) {
  failures.push(`Cannot list the published releases with gh: ${error.message}`);
}
failures.push(...checkReleaseRules({tag: options.tag, version, onFirstParent, published}));

let section = '';
try {
  section = extractChangelogSection(git(['show', `${commit}:fork/CHANGELOG.md`]), version.versionName);
} catch (error) {
  failures.push(error.message);
}
let notes = null;
let certSha256 = '';
if (options.notesOut) {
  try {
    certSha256 = options.certSha256.replace(/:/g, '').toLowerCase();
    notes = releaseNotes({section, version, certSha256, displayName});
  } catch (error) {
    failures.push(`${error.message} (RELEASE_CERT_SHA256)`);
  }
}

console.log(
  `Release guard: ${options.tag} at ${commit.slice(0, 12)}; versionName ${version.versionName}, ` +
    `versionCode ${version.versionCode}; ${published.length} other published release(s).`,
);
if (failures.length > 0) {
  for (const failure of failures) {
    console.error(`::error::${failure}`);
  }
  console.error('Release procedure: fork/docs/maintaining.md#release');
  process.exit(1);
}
if (notes !== null) {
  writeFileSync(options.notesOut, notes);
}
if (options.githubOutput) {
  const certOutput = notes === null ? '' : `notes-cert-sha256=${certSha256}\n`;
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    `version-name=${version.versionName}\nversion-code=${version.versionCode}\ndisplay-name=${displayName}\n${certOutput}`,
  );
}
console.log('Release guard passed.');
```

- [ ] **Step 5: Run the release guard locally**

```powershell
git fetch origin --tags
node fork/scripts/check-release.mjs --tag v1.25.1-fork.1 --commit origin/app
node fork/scripts/check-release.mjs --tag v1.25.1-fork.2 --commit origin/app; $LASTEXITCODE
node fork/scripts/check-release.mjs --tag v1.25.1-fork.1 --commit origin/app^2; $LASTEXITCODE
$notes = Join-Path $env:TEMP 'opencode\release-notes.md'
$env:GITHUB_OUTPUT = Join-Path $env:TEMP 'opencode\release-output.txt'
Remove-Item $env:GITHUB_OUTPUT -ErrorAction SilentlyContinue
node fork/scripts/check-release.mjs --tag v1.25.1-fork.1 --commit origin/app --cert-sha256 ('AB:' * 31 + 'AB') --notes-out $notes --github-output
Get-Content $notes
Get-Content $env:GITHUB_OUTPUT
Remove-Item Env:\GITHUB_OUTPUT
node fork/scripts/check-release.mjs --tag v1.25.1-fork.1 --commit origin/app --cert-sha256 abc --notes-out $notes; $LASTEXITCODE
node fork/scripts/check-release.mjs --tag v1.25.1-fork.1 --cert-sha256 --notes-out $notes; $LASTEXITCODE
node fork/scripts/check-release.mjs --notes-out x; $LASTEXITCODE
```

Expected, in order: `Release guard passed.` with `0 other published release(s)`; exit 1 with `does not match fork/version.properties, which gives v1.25.1-fork.1`; exit 1 with `not on the first-parent history` (`origin/app^2` is the feature-branch side of the last merge into `app`); the notes file holds the `1.25.1-fork.1` changelog section, then the footer with `ab` repeated 32 times, and the output file holds `version-name=1.25.1-fork.1`, `version-code=16301`, `display-name=PhoneAgent`, and `notes-cert-sha256=` with the same 64 characters; exit 1 with `64 lowercase hex characters ... (RELEASE_CERT_SHA256)`; exit 2 with `unknown or incomplete argument: --cert-sha256`; exit 2 with `--tag is required`. In CI, bash passes an empty `RELEASE_CERT_SHA256` as an empty argument, which fails the hex check; Windows PowerShell 5.1 drops empty arguments, so these local checks use `abc` and a missing value instead.

- [ ] **Step 6: Write `fork/scripts/sign-apk.sh`**

```bash
#!/usr/bin/env bash
# Aligns and signs a PhoneAgent release APK. Only the release job in fork-apk.yml signs real
# releases; fork/docs/maintaining.md shows a local rehearsal with a throwaway key.
# Usage: sign-apk.sh --in UNSIGNED.apk --out SIGNED.apk --keystore KEYSTORE.p12
# The PKCS#12 keystore holds the key with alias phoneagent. The password comes from
# RELEASE_KEYSTORE_PASSWORD and never appears on a command line.
set -euo pipefail

input=''
output=''
keystore=''

usage() {
  echo "usage: $0 --in UNSIGNED.apk --out SIGNED.apk --keystore KEYSTORE.p12" >&2
  exit 2
}

fail() {
  echo "::error::$*"
  exit 1
}

while [[ $# -gt 0 ]]; do
  [[ $# -ge 2 ]] || usage
  case "$1" in
    --in) input=$2 ;;
    --out) output=$2 ;;
    --keystore) keystore=$2 ;;
    *) usage ;;
  esac
  shift 2
done
[[ -n "$input" && -n "$output" && -n "$keystore" ]] || usage
[[ -f "$input" ]] || fail "Unsigned APK not found: $input"
[[ -f "$keystore" ]] || fail "Keystore not found: $keystore"
[[ -n "${RELEASE_KEYSTORE_PASSWORD:-}" ]] || fail "RELEASE_KEYSTORE_PASSWORD is not set"
[[ ! -e "$output" ]] || fail "Refusing to overwrite $output"

tools=${ANDROID_BUILD_TOOLS:-$ANDROID_HOME/build-tools/37.0.0}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
aligned="$work/aligned.apk"

"$tools/zipalign" -P 16 -f 4 "$input" "$aligned"
"$tools/zipalign" -c -P 16 4 "$aligned"
java -jar "$tools/lib/apksigner.jar" sign \
  --ks "$keystore" --ks-type PKCS12 --ks-key-alias phoneagent \
  --ks-pass env:RELEASE_KEYSTORE_PASSWORD --key-pass env:RELEASE_KEYSTORE_PASSWORD \
  --out "$output" "$aligned"
java -jar "$tools/lib/apksigner.jar" verify "$output"
echo "Signed: $output"
```

```powershell
git add --chmod=+x fork/scripts/sign-apk.sh
$bash = "$env:LOCALAPPDATA\hermes\git\bin\bash.exe"
& $bash -n fork/scripts/sign-apk.sh
& $bash fork/scripts/sign-apk.sh; $LASTEXITCODE
```

Expected: no syntax errors; the usage line and exit code 2.

- [ ] **Step 7: Add the release jobs to `.github/workflows/fork-apk.yml`**

Append under `jobs:`, after the `apk` job. Both jobs run only for pushed `v*` tags; on pull requests and manual runs they show as skipped.

```yaml
  release-check:
    if: github.event_name == 'push' && startsWith(github.ref, 'refs/tags/v')
    runs-on: ubuntu-24.04
    timeout-minutes: 10
    defaults:
      run:
        shell: bash
    outputs:
      version-name: ${{ steps.guard.outputs.version-name }}
      version-code: ${{ steps.guard.outputs.version-code }}
      display-name: ${{ steps.guard.outputs.display-name }}
      notes-cert-sha256: ${{ steps.guard.outputs.notes-cert-sha256 }}
      published-releases: ${{ steps.published.outputs.published-releases }}
    steps:
      - uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6
        with:
          fetch-depth: 0
          persist-credentials: false

      - uses: actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38 # v6
        with:
          node-version-file: .nvmrc

      - name: Record the published releases
        id: published
        env:
          GH_TOKEN: ${{ github.token }}
        run: |
          digest=$(gh api --paginate "repos/$GITHUB_REPOSITORY/releases?per_page=100" --jq '.[] | select(.draft | not) | .tag_name' | LC_ALL=C sort | sha256sum | cut -d ' ' -f 1)
          echo "Published releases digest: $digest"
          echo "published-releases=$digest" >> "$GITHUB_OUTPUT"

      - name: Release guard
        id: guard
        env:
          GH_TOKEN: ${{ github.token }}
          TAG: ${{ github.ref_name }}
          CERT_SHA256: ${{ vars.RELEASE_CERT_SHA256 }}
        run: |
          node fork/scripts/check-release.mjs --tag "$TAG" --app-ref origin/app --repo "$GITHUB_REPOSITORY" \
            --cert-sha256 "$CERT_SHA256" --notes-out "$RUNNER_TEMP/release-notes.md" --github-output

      - uses: actions/upload-artifact@b7c566a772e6b6bfb58ed0dc250532a479d7789f # v6
        with:
          name: phoneagent-release-notes
          path: ${{ runner.temp }}/release-notes.md
          if-no-files-found: error

  release:
    needs: [apk, release-check]
    if: github.event_name == 'push' && startsWith(github.ref, 'refs/tags/v')
    runs-on: ubuntu-24.04
    timeout-minutes: 30
    environment: release
    permissions:
      contents: write
    defaults:
      run:
        shell: bash
    env:
      TAG: ${{ github.ref_name }}
      VERSION_NAME: ${{ needs.release-check.outputs.version-name }}
      VERSION_CODE: ${{ needs.release-check.outputs.version-code }}
      DISPLAY_NAME: ${{ needs.release-check.outputs.display-name }}
      CERT_SHA256: ${{ vars.RELEASE_CERT_SHA256 }}
    steps:
      - name: Check that no release was published since release-check
        env:
          GH_TOKEN: ${{ github.token }}
          EXPECTED: ${{ needs.release-check.outputs.published-releases }}
        run: |
          digest=$(gh api --paginate "repos/$GITHUB_REPOSITORY/releases?per_page=100" --jq '.[] | select(.draft | not) | .tag_name' | LC_ALL=C sort | sha256sum | cut -d ' ' -f 1)
          if [[ -z "$EXPECTED" || "$digest" != "$EXPECTED" ]]; then
            echo "::error::The published releases changed after release-check ran, so its versionCode check is out of date. Choose Re-run all jobs."
            exit 1
          fi
          echo "Published releases unchanged since release-check: $digest"

      - name: Check that the notes name the current certificate
        env:
          NOTES_CERT_SHA256: ${{ needs.release-check.outputs.notes-cert-sha256 }}
        run: |
          expected=$(tr -d ':' <<< "${CERT_SHA256,,}")
          if [[ -z "$NOTES_CERT_SHA256" || "$NOTES_CERT_SHA256" != "$expected" ]]; then
            echo "::error::The notes from release-check name certificate '$NOTES_CERT_SHA256', but RELEASE_CERT_SHA256 is now '$expected'. Choose Re-run all jobs."
            exit 1
          fi
          echo "The notes name the current certificate: $expected"

      - uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6
        with:
          fetch-depth: 1
          persist-credentials: false

      - uses: actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333 # v8.0.2
        with:
          name: phoneagent-unsigned-apk
          path: ${{ runner.temp }}/unsigned

      - uses: actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333 # v8.0.2
        with:
          name: phoneagent-release-notes
          path: ${{ runner.temp }}/notes

      - name: Select the preinstalled JDK 17
        run: |
          test -x "$JAVA_HOME_17_X64/bin/java"
          test -x "$ANDROID_HOME/build-tools/37.0.0/zipalign"
          echo "$JAVA_HOME_17_X64/bin" >> "$GITHUB_PATH"

      - name: Check the unsigned APK
        run: |
          bash fork/scripts/verify-apk.sh --apk "$RUNNER_TEMP/unsigned/app-prod-release-unsigned.apk" \
            --version-name "$VERSION_NAME" --version-code "$VERSION_CODE"

      - name: Sign
        env:
          RELEASE_KEYSTORE_B64: ${{ secrets.RELEASE_KEYSTORE_B64 }}
          RELEASE_KEYSTORE_PASSWORD: ${{ secrets.RELEASE_KEYSTORE_PASSWORD }}
        run: |
          umask 077
          keystore="$RUNNER_TEMP/release.p12"
          trap 'rm -f "$keystore"' EXIT
          printf '%s' "$RELEASE_KEYSTORE_B64" | base64 --decode > "$keystore"
          mkdir -p "$RUNNER_TEMP/dist"
          bash fork/scripts/sign-apk.sh --in "$RUNNER_TEMP/unsigned/app-prod-release-unsigned.apk" \
            --out "$RUNNER_TEMP/dist/phoneagent-$VERSION_NAME-arm64-v8a.apk" --keystore "$keystore"

      - name: Check the signed APK
        run: |
          bash fork/scripts/verify-apk.sh --apk "$RUNNER_TEMP/dist/phoneagent-$VERSION_NAME-arm64-v8a.apk" \
            --version-name "$VERSION_NAME" --version-code "$VERSION_CODE" --cert-sha256 "$CERT_SHA256"

      - name: Publish the prerelease
        env:
          GH_TOKEN: ${{ github.token }}
        run: |
          cd "$RUNNER_TEMP/dist"
          apk="phoneagent-$VERSION_NAME-arm64-v8a.apk"
          sha256sum "$apk" > SHA256SUMS.txt
          cat SHA256SUMS.txt
          gh release create "$TAG" "$apk" SHA256SUMS.txt --repo "$GITHUB_REPOSITORY" --verify-tag --prerelease \
            --title "$DISPLAY_NAME $VERSION_NAME" --notes-file "$RUNNER_TEMP/notes/release-notes.md"
```

Why it is shaped this way (spec §4): `release-check` needs full history and runs without secrets, so a bad tag fails before the owner is asked to approve; it passes the validated versionName, versionCode, and display name on, and its `phoneagent-release-notes` artifact lets the owner read the exact notes that `release` publishes. `release` runs no install or build step, checks out the tag shallowly for the two scripts, is the only job with `contents: write`, and gets the secrets only in the `Sign` step. Tag runs share the concurrency group `fork-apk-release` (Task 8), so one release at a time goes from validation to publication; a third tag pushed while one run waits cancels the older waiting run, which then needs a full re-run. The versionCode rule compares the tag with the releases published when `release-check` ran. `release-check` records a digest of their tag names before the release guard reads them, and `release` recomputes it first, so a re-run of only `release` after another release was published fails instead of publishing out of order; a release published between the digest and the guard also fails, which errs on the safe side. The other release rules depend only on the immutable tag and on `app`, which only moves forward. `check-release.mjs` also outputs the fingerprint it wrote into the notes' footer, and `release` stops unless that equals the current `RELEASE_CERT_SHA256`, normalized the way `verify-apk.sh` normalizes it before it checks the signed APK. So the footer always names the certificate the APK was checked against, and a footer with an older fingerprint, for example after the variable was fixed and only `release` re-ran, never gets published. The owner's approval of the `release` environment is the authorization boundary, because a tag runs the workflow file of the tagged commit.

- [ ] **Step 8: Commit, push, and open the pull request**

```powershell
node fork/scripts/test.mjs
git add fork/scripts .github/workflows/fork-apk.yml
git commit -m "ci(fork): add the release guard, APK signing, and the release jobs"
node fork/scripts/check-delta.mjs
```

Expected: tests PASS (one more test file); the delta guard passes with six hooks. Set PA-FND-010 to `done` in `fork/STATUS.md`, commit, push, and open the pull request. Then:

```powershell
gh pr checks <number> --repo utkarshq/phoneagent --watch --interval 60
```

Expected: `checks` passes; `apk` builds (this pull request changes `fork-apk.yml`), passes the APK guard, and uploads `phoneagent-unsigned-apk`; `release-check` and `release` are skipped. A workflow syntax error shows as a failed run with "Invalid workflow file"; fix it on this branch.

- [ ] **Step 9: Review**

Before anything runs with a key, the Anthropic reviewer (not the builder's model) reviews `git diff origin/app...<reviewed commit>` against this task and spec §4 "Signing", "Releases", and the release-guard row of §2 "Guards", in particular that `release` keeps the shallow checkout, takes its versions and notes from `release-check`, and stops when the published releases changed or the notes name another certificate than `RELEASE_CERT_SHA256`. Fix CRITICAL and HIGH findings and get them re-reviewed; rerun Step 8 for affected files, and record the review in the pull request (execution protocol step 7).

- [ ] **Step 10: Rehearse signing with this pull request's APK**

In the local environment (JDK 17 first on `PATH`), with a throwaway key that uses the release alias:

```powershell
$work = Join-Path $env:TEMP 'opencode\phoneagent-sign-rehearsal'
Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $work | Out-Null
$sha = git rev-parse HEAD
$run = ((gh run list --repo utkarshq/phoneagent --workflow fork-apk.yml --commit $sha --status success --limit 20 --json databaseId,event | Out-String | ConvertFrom-Json) | Where-Object event -eq 'pull_request' | Select-Object -First 1).databaseId
if (-not $run) { throw "No successful apk run for $sha yet" }
gh run download $run --repo utkarshq/phoneagent -n phoneagent-unsigned-apk -D $work
if ($LASTEXITCODE -ne 0) { throw "Downloading the APK of run $run failed" }
$env:RELEASE_KEYSTORE_PASSWORD = 'throwaway-rehearsal-key'
& "$env:JAVA_HOME\bin\keytool.exe" -genkeypair -keystore "$work\throwaway.p12" -storetype PKCS12 -alias phoneagent -keyalg RSA -keysize 2048 -validity 2 -dname CN=phoneagent-rehearsal -storepass:env RELEASE_KEYSTORE_PASSWORD
& "$env:JAVA_HOME\bin\keytool.exe" -exportcert -keystore "$work\throwaway.p12" -storetype PKCS12 -alias phoneagent -storepass:env RELEASE_KEYSTORE_PASSWORD -file "$work\throwaway.der"
$cert = (Get-FileHash "$work\throwaway.der" -Algorithm SHA256).Hash.ToLowerInvariant()
$bash = "$env:LOCALAPPDATA\hermes\git\bin\bash.exe"
$w = $work -replace '\\', '/'
& $bash fork/scripts/sign-apk.sh --in "$w/app-prod-release-unsigned.apk" --out "$w/signed.apk" --keystore "$w/throwaway.p12"
& $bash fork/scripts/verify-apk.sh --apk "$w/signed.apk" --version-name 1.25.1-fork.1 --version-code 16301 --cert-sha256 $cert
& $bash fork/scripts/verify-apk.sh --apk "$w/signed.apk" --version-name 1.25.1-fork.1 --version-code 16301 --cert-sha256 ('0' * 64); $LASTEXITCODE
& $bash fork/scripts/verify-apk.sh --apk "$w/signed.apk" --version-name 1.25.1-fork.1 --version-code 16301; $LASTEXITCODE
& $bash fork/scripts/sign-apk.sh --in "$w/app-prod-release-unsigned.apk" --out "$w/signed.apk" --keystore "$w/throwaway.p12"; $LASTEXITCODE
Remove-Item Env:\RELEASE_KEYSTORE_PASSWORD
```

Expected, in order: `Signed: .../signed.apk` after apksigner's verification; `APK guard passed`; exit 1 with `Expected exactly one signer with certificate SHA-256 000...`; exit 1 with `Expected an unsigned APK`; exit 1 with `Refusing to overwrite`. Put the output in the pull request body. A failure here goes back to the builder on this branch, and the fix is reviewed before the rehearsal runs again.

- [ ] **Step 11: Merge**

Run the [review-record check](#review-record-check) with `-Number <number>`, then merge with `gh pr merge <number> --repo utkarshq/phoneagent --merge --delete-branch`.

---

### Task 11: Upstream watch, documentation, and ADRs (PA-FND-011)

**Files:**
- Create: `.github/workflows/fork-upstream-watch.yml`, `.github/README.md`, `fork/NOTICE.md`, `fork/docs/building.md`, `fork/docs/privacy.md`, `fork/docs/links.test.mjs`, `fork/docs/decisions/0001-public-github-fork.md`, `0002-main-mirrors-upstream.md`, `0003-fork-owned-files-and-hooks.md`, `0004-bundle-time-rebrand.md`, `0005-codename-and-package-id.md`, `0006-one-release-key-signed-in-ci.md`, `0007-merge-commits-only.md`
- Modify: `fork/docs/maintaining.md` (procedures), `fork/docs/device-testing.md` (device sections), `fork/STATUS.md`

**Interfaces:**
- Consumes: `REFRESH_DOC` from `fork/scripts/lib/patches.mjs` (Task 6); the anchors `fork/docs/maintaining.md#release` (Task 10) and `#upstream-services-in-fork-builds` (Task 9); the `upstream-sync` label (Task 1); `fork/brand/brand.json` URLs (Task 4).
- Produces:
  - `fork/docs/maintaining.md` sections `## Sync with upstream`, `## Refresh the fork patch`, `## Release`, `## Key backup drill`, `## Brand gate`, `## Contribute a hook upstream`, `## Re-enable the upstream watch`, `## Google Services fallback`, above Task 9's `## Upstream services in fork builds`.
  - `.github/README.md` with the exact placeholder `` `(published with the first release)` `` for the certificate digest. Task 12 replaces it.
  - `fork/docs/device-testing.md` sections `## Install a release on a device`, `## Galaxy Tab S9+: Loyal 6GB (owner)`, `## Pixel 10a: small-model baseline (owner)`. Task 13 links them from `fork/STATUS.md`.
  - `fork/docs/links.test.mjs`: every relative Markdown link in `.github/README.md` and `fork/**/*.md` (except `fork/docs/plans/` and `fork/docs/specs/`) resolves to a file and, for `.md` targets with `#anchor`, to a heading.
  - `fork-upstream-watch.yml` with job `watch` and the `workflow_dispatch` input `base` (default `main`).

- [ ] **Step 1: Branch**

```powershell
git fetch origin
git switch -c feature/PA-FND-011-docs origin/app
```

- [ ] **Step 2: Write the failing documentation test**

`fork/docs/links.test.mjs`:

```js
import assert from 'node:assert/strict';
import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {dirname, join, relative, resolve} from 'node:path';
import {test} from 'node:test';
import {REFRESH_DOC} from '../scripts/lib/patches.mjs';
import {forkDir, repoRoot} from '../scripts/lib/paths.mjs';

const SKIPPED_DIRECTORIES = new Set(['generated', 'plans', 'specs']);

function markdownFiles(directory) {
  const found = [];
  for (const entry of readdirSync(directory, {withFileTypes: true})) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRECTORIES.has(entry.name)) {
        found.push(...markdownFiles(path));
      }
    } else if (entry.name.endsWith('.md')) {
      found.push(path);
    }
  }
  return found;
}

function slug(heading) {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

function headings(file) {
  return new Set(
    readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .filter(line => /^#{1,6} /.test(line))
      .map(line => slug(line.replace(/^#+ /, ''))),
  );
}

const files = [join(repoRoot, '.github', 'README.md'), ...markdownFiles(forkDir)];

test('slug follows GitHub heading anchors', () => {
  assert.equal(slug('Galaxy Tab S9+: Loyal 6GB (owner)'), 'galaxy-tab-s9-loyal-6gb-owner');
  assert.equal(slug('Upstream services in fork builds'), 'upstream-services-in-fork-builds');
});

test('relative links in the fork docs point at existing files and headings', () => {
  const broken = [];
  for (const file of files) {
    const text = readFileSync(file, 'utf8').replace(/^```[\s\S]*?^```/gm, '');
    for (const match of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      const target = match[1];
      if (/^[a-z][a-z0-9+.-]*:/i.test(target)) {
        continue;
      }
      const [path, anchor] = target.split('#');
      const resolved = path === '' ? file : resolve(dirname(file), decodeURI(path));
      if (!existsSync(resolved)) {
        broken.push(`${relative(repoRoot, file)}: ${target} does not exist`);
      } else if (anchor && resolved.endsWith('.md') && !headings(resolved).has(anchor)) {
        broken.push(`${relative(repoRoot, file)}: ${target} names no heading`);
      }
    }
  }
  assert.deepEqual(broken, []);
});

test('the doc anchors that scripts and workflows print exist', () => {
  const references = [
    REFRESH_DOC,
    'fork/docs/maintaining.md#release',
    'fork/docs/maintaining.md#sync-with-upstream',
    'fork/docs/maintaining.md#upstream-services-in-fork-builds',
  ];
  for (const reference of references) {
    const [path, anchor] = reference.split('#');
    assert.ok(headings(join(repoRoot, path)).has(anchor), reference);
  }
});
```

Run: `node fork/scripts/test.mjs`. Expected: FAIL with `ENOENT` for `.github/README.md` and the missing `#refresh-the-fork-patch`, `#release`, and `#sync-with-upstream` headings.

- [ ] **Step 3: Write `.github/workflows/fork-upstream-watch.yml`**

```yaml
name: Fork upstream watch

on:
  schedule:
    - cron: '17 6 * * 1'
  workflow_dispatch:
    inputs:
      base:
        description: Fork branch or commit to compare with upstream main (tests pass an older commit)
        required: false
        default: main

permissions:
  contents: read
  issues: write

concurrency:
  group: fork-upstream-watch
  cancel-in-progress: false

jobs:
  watch:
    runs-on: ubuntu-24.04
    timeout-minutes: 10
    defaults:
      run:
        shell: bash
    env:
      GH_TOKEN: ${{ github.token }}
      GH_REPO: ${{ github.repository }}
      UPSTREAM_REPO: a-ghorbani/pocketpal-ai
      BASE: ${{ inputs.base || 'main' }}
    steps:
      - name: Compare upstream main with the fork and update the sync issue
        run: |
          set -euo pipefail
          if [[ ! "$BASE" =~ ^[A-Za-z0-9._/-]+$ ]]; then
            echo "::error::Invalid base: $BASE"
            exit 1
          fi
          upstream_head="${UPSTREAM_REPO/\//:}:main"
          compare="$RUNNER_TEMP/compare.json"
          gh api "repos/$GH_REPO/compare/$BASE...$upstream_head" > "$compare"
          ahead=$(jq -r '.ahead_by' "$compare")
          behind=$(jq -r '.behind_by' "$compare")
          echo "Upstream main is $ahead commit(s) ahead of $BASE and $behind behind it."
          if (( behind > 0 )); then
            echo "::warning::$BASE has $behind commit(s) that upstream main lacks; the fork's main must mirror upstream (fork/docs/maintaining.md#sync-with-upstream)."
          fi
          if (( ahead == 0 )); then
            echo "Nothing to sync."
            exit 0
          fi

          upstream_sha=$(gh api "repos/$UPSTREAM_REPO/commits/main" --jq .sha)
          gradle=$(gh api "repos/$UPSTREAM_REPO/contents/android/app/build.gradle?ref=$upstream_sha" --jq .content | base64 --decode)
          version_name=unknown
          version_code=unknown
          name_pattern='versionName "([^"]+)"'
          code_pattern='versionCode ([0-9]+)'
          if [[ "$gradle" =~ $name_pattern ]]; then version_name=${BASH_REMATCH[1]}; fi
          if [[ "$gradle" =~ $code_pattern ]]; then version_code=${BASH_REMATCH[1]}; fi
          workflows=$(jq -r '.files[]? | select(.filename | startswith(".github/workflows/")) | "- \(.status): `\(.filename)`"' "$compare")
          files=$(jq '.files | length' "$compare")

          body="$RUNNER_TEMP/issue.md"
          {
            echo "Upstream main ([$UPSTREAM_REPO](https://github.com/$UPSTREAM_REPO)) is $ahead commit(s) ahead of this fork's \`$BASE\`."
            echo
            echo "- Upstream head: [\`${upstream_sha:0:12}\`](https://github.com/$UPSTREAM_REPO/commit/$upstream_sha), versionName \`$version_name\`, versionCode \`$version_code\`"
            echo "- Compare: https://github.com/$GH_REPO/compare/$BASE...$upstream_head"
            echo
            echo "Incoming workflow changes:"
            echo
            echo "${workflows:-None.}"
            if (( files >= 300 )); then
              echo
              echo "The comparison lists only the first 300 changed files, so check workflow changes locally."
            fi
            echo
            echo "Sync with [the procedure](https://github.com/$GH_REPO/blob/app/fork/docs/maintaining.md#sync-with-upstream). The upstream watch last updated this issue on $(date -u +%Y-%m-%d)."
          } > "$body"
          cat "$body"

          title="Upstream main is $ahead commit(s) ahead"
          number=$(gh issue list --label upstream-sync --state open --json number --jq '.[0].number // empty')
          if [[ -n "$number" ]]; then
            gh issue edit "$number" --title "$title" --body-file "$body"
            echo "Updated issue #$number"
          else
            gh issue create --title "$title" --label upstream-sync --body-file "$body"
          fi
```

The workflow never checks out code and never pushes; `gh repo sync` stays manual (spec §1).

- [ ] **Step 4: Add the procedures to `fork/docs/maintaining.md`**

Insert these sections after the introduction paragraph and before `## Upstream services in fork builds`:

````markdown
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

Superseded: this table described the plan. The current state, and the state after the owner retires the working copy, are in `## Key backup drill` in `fork/docs/maintaining.md`.

The release key exists in three places:

| Copy | Where | Survives loss of the build PC |
|---|---|---|
| Owner's backup | A password manager entry with `phoneagent-release.p12` attached, and its password | Yes |
| Working copy | `%LOCALAPPDATA%\phoneagent\release\`: the keystore, and `password.dpapi`, which only this Windows user can decrypt | No |
| CI copy | The `release` environment's secrets `RELEASE_KEYSTORE_B64` and `RELEASE_KEYSTORE_PASSWORD`, which GitHub never shows again | No |

Creating the backup: see "Retire the working copy" under "Key backup drill" in `fork/docs/maintaining.md`, which holds the current block and its safeguards.

The drill: see "Key backup drill" in `fork/docs/maintaining.md`, which runs it from a fresh detached checkout of the reviewed `app` commit and holds the current commands.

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
````

- [ ] **Step 5: Prove the patch refresh procedure against the current version**

Regenerate the current patch with step 3 of the procedure and compare it with the committed one. In the local environment, with `node_modules` installed (the fork patch is applied):

```powershell
$shims = Join-Path $env:TEMP 'opencode\corepack-shims'
New-Item -ItemType Directory -Force $shims | Out-Null
corepack enable --install-directory $shims
$env:Path = "$shims;$env:Path"
yarn --version
node node_modules/patch-package/index.js llama.rn --patch-dir fork/generated/patch-refresh --include 'vendor[\\/]llama\.cpp[\\/]src[\\/]llama-(context\.cpp|graph\.cpp|model\.cpp|model\.h)$'
Select-String -Path fork/generated/patch-refresh/llama.rn+0.13.0-rc.11.patch -Pattern '^diff --git' | ForEach-Object Line
(Get-FileHash fork/generated/patch-refresh/llama.rn+0.13.0-rc.11.patch -Algorithm SHA256).Hash.ToLower()
```

Expected: a Yarn 1 version; patch-package reports that it created `fork/generated/patch-refresh/llama.rn+0.13.0-rc.11.patch`; exactly four `diff --git` lines, for `llama-context.cpp`, `llama-graph.cpp`, `llama-model.cpp`, and `llama-model.h`; the hash is `20fae7a78dd1b807aa8fffc5239ee785dd63d7ce54fc85391b10dd79d145eff6`, the committed patch's. Patch-package matches `--include` against paths with the platform's separator, which is why the pattern accepts both. If the hash differs, run `git diff --no-index fork/patches/llama.rn+0.13.0-rc.11.patch fork/generated/patch-refresh/llama.rn+0.13.0-rc.11.patch`. Differences only in `index` lines or hunk context are acceptable; record them in the pull request. Different targets or changed lines mean the procedure is wrong: fix the doc and rerun. Delete `fork/generated/patch-refresh` only after the hash matched or the diff is recorded. If a command in steps 3–4 fails on Windows, fix the doc the same way.

- [ ] **Step 6: Write `fork/docs/building.md`**

````markdown
# Building PhoneAgent

CI builds every release from source (`.github/workflows/fork-apk.yml`). Build locally to debug, or to check a change before you push it.

## Requirements

- Node 22 (see `.nvmrc`) with Corepack. Run Yarn as `corepack yarn`.
- JDK 17 and Python 3.
- Android SDK with Platforms 35 and 37, Build Tools 36.0.0 and 37.0.0, NDK 27.3.13750724, CMake 3.22.1, and Platform-Tools.
- On Windows: Git Bash, and a short checkout path, because Ninja fails on long paths.

## Windows setup

Run this in each PowerShell session, with your own paths:

```powershell
$bash = '<Git folder>\bin\bash.exe'
$env:JAVA_HOME = '<JDK 17 folder>'
$env:Path = "$env:JAVA_HOME\bin;$env:Path"
$env:SHELLOPTS = 'igncr'
$env:HUSKY = '0'
$env:RNLLAMA_SKIP_POSTINSTALL = '1'
```

- `SHELLOPTS=igncr` lets Git Bash run upstream's `scripts/postinstall.sh` when Git checked it out with CRLF line endings.
- `HUSKY=0` skips upstream's Git hooks.
- `RNLLAMA_SKIP_POSTINSTALL=1` stops `llama.rn` from downloading prebuilt libraries. Fork builds compile them from source, with the Loyal patch.
- Never set `npm_config_script_shell` for the whole session. Yarn hands that shell Windows paths for commands such as `corepack yarn prettier`, and Bash cannot run them. The Windows install below sets it for one command.

## Install

On Linux and macOS:

```bash
corepack yarn install --frozen-lockfile --non-interactive
```

On Windows, Yarn runs the root `postinstall` script through `cmd.exe`, which cannot run upstream's `scripts/postinstall.sh`. Install without scripts, then run the two that matter:

```powershell
corepack yarn install --frozen-lockfile --non-interactive --ignore-scripts
if ($LASTEXITCODE -ne 0) { throw 'yarn install failed' }
$savedPath = $env:Path
$env:Path = "$env:SystemRoot\System32;$savedPath"
$env:INIT_CWD = (Get-Location).Path
node node_modules/react-native-enriched-markdown/postinstall.mjs
$env:Path = $savedPath
Remove-Item Env:\INIT_CWD
foreach ($asset in 'tree-sitter/src/lib.c', 'grammars/.stamp') {
  if (-not (Test-Path "node_modules/react-native-enriched-markdown/cpp/highlight/vendor/$asset")) { throw "enriched-markdown asset vendor/$asset is missing; run the install again" }
}
$env:npm_config_script_shell = $bash
corepack yarn run postinstall
$code = $LASTEXITCODE
Remove-Item Env:\npm_config_script_shell
if ($code -ne 0) { throw "postinstall failed with exit code $code" }
```

- `react-native-enriched-markdown` downloads its native assets with `tar`. Windows' own `tar` goes first on `PATH` for that step, because Git's `tar` reads `C:` as a host name. The script exits 0 even when a download fails, hence the two checks: the tree-sitter runtime, and `vendor/grammars/.stamp`, which the script writes only after every grammar downloaded. Gradle stops without that stamp, because upstream enables code highlighting.
- The other dependency install scripts stay skipped: `llama.rn`'s would download prebuilt libraries, and the rest do nothing a build needs.
- After you delete a folder in `node_modules`, add `--check-files` to the first line so that Yarn restores it.

Either way, the install applies upstream's patches; then `fork/scripts/postinstall.mjs` applies `fork/patches/` and checks for the Loyal patch's `explicit-post` marker. The last line must be `fork postinstall: 1 fork patch(es) applied; the explicit-post marker is present.` If it fails after an upstream update, [refresh the fork patch](maintaining.md#refresh-the-fork-patch).

## Release APK

```powershell
cd android
.\gradlew.bat --no-daemon -PrnllamaBuildFromSource=true -PreactNativeArchitectures=arm64-v8a "-PrnllamaVariants=rnllama,rnllama_v8_2_dotprod" "-Pandroid.builder.sdkDownload=false" -x :app:syncRNLlamaHtpAssets :app:assembleProdRelease
cd ..
```

The result is `android/app/build/outputs/apk/prod/release/app-prod-release-unsigned.apk`. It is unsigned on purpose, because only the `release` job signs. To install it on an emulator or device, sign a copy with a throwaway key ([device-testing.md](device-testing.md#sign-a-ci-artifact-for-testing)).

`prodRelease` builds fail unless `-PrnllamaBuildFromSource=true` and `-PreactNativeArchitectures=arm64-v8a` are on the command line, because prebuilt `llama.rn` libraries lack the Loyal patch. `-x :app:syncRNLlamaHtpAssets` leaves out Hexagon DSP assets that fork builds do not ship.

Check the APK with the APK guard; `node fork/scripts/version.mjs` prints the expected versionName and versionCode:

```powershell
& $bash fork/scripts/verify-apk.sh --apk android/app/build/outputs/apk/prod/release/app-prod-release-unsigned.apk --version-name <versionName> --version-code <versionCode>
```

## Debug build

Start Metro with `corepack yarn start`. In a second session, with a device or emulator connected:

```powershell
corepack yarn android --appId io.github.utkarshq.phoneagent --extra-params "-PrnllamaBuildFromSource=true -PreactNativeArchitectures=arm64-v8a"
```

The React Native CLI reads the application ID from upstream's Gradle file, so fork debug runs need `--appId`. `--extra-params` builds `llama.rn` from source with the Loyal patch.

## Check the release JS bundle

```powershell
$out = Join-Path $env:TEMP 'phoneagent-bundle'
New-Item -ItemType Directory -Force "$out\assets" | Out-Null
node node_modules/react-native/cli.js bundle --platform android --dev false --minify false --entry-file index.js --bundle-output "$out\index.android.bundle" --assets-dest "$out\assets" --reset-cache
node fork/scripts/check-bundle.mjs "$out\index.android.bundle"
```

## Before a pull request

Run what CI's `checks` job runs: `corepack yarn lint`, `corepack yarn typecheck`, `corepack yarn test`, `node fork/scripts/test.mjs`, `node fork/scripts/check-brand.mjs`, the bundle check above, and, after committing, `node fork/scripts/check-delta.mjs`.
````

- [ ] **Step 7: Check the privacy facts, then write `fork/docs/privacy.md`**

```powershell
(Get-Content -Raw package.json | ConvertFrom-Json).dependencies.PSObject.Properties.Name | Where-Object { $_ -match 'analytic|crash|sentry|bugsnag|amplitude|mixpanel|segment|posthog|appsflyer|admob|mobile-ads' }
git grep -h -o -E "https://[a-zA-Z0-9.-]+" -- src ':!**/__tests__/**' ':!**/__mocks__/**' ':!src/locales/**' ':!src/assets/**' | Sort-Object -Unique
Select-String -Path android/app/src/main/AndroidManifest.xml -Pattern 'android.permission.(CAMERA|RECORD_AUDIO|POST_NOTIFICATIONS)' | ForEach-Object { $_.Line.Trim() }
Select-String -Path android/app/src/main/AndroidManifest.xml -Pattern 'allowBackup|dataExtractionRules|fullBackupContent' | ForEach-Object { $_.Line.Trim() }
Select-String -Path android/app/src/main/res/xml/backup_rules_12_plus.xml, android/app/src/main/res/xml/backup_rules_legacy.xml -Pattern 'cloud-backup|device-transfer|include|exclude' | ForEach-Object { '{0}: {1}' -f $_.Filename, $_.Line.Trim() }
```

Expected on 2026-12-27: no dependency matches. The hosts are the search providers (`api.exa.ai`, `api.firecrawl.dev`, `api.parallel.ai`, `api.search.brave.com`, `api.tavily.com`, `api.you.com`, `ydc-index.io`), `cdn.jsdelivr.net`, `huggingface.co`, `r.jina.ai`, and `www.google.com`, which the table below covers; `github.com`, `palshub.ai`, and `pocketpal.dev` (links the user opens; the code overlay replaces the `pocketpal.dev` ones); `placeholder-firebase-functions.com` (the reporting API's default, never reached without App Check); `raw.githubusercontent.com` (a `$schema` reference in bundled JSON); and `reportaproblem.apple.com` and `www.apple.com` (iOS only). The three permissions are declared. Backup: `android:allowBackup="true"`; on Android 12 and later, cloud backup (`disableIfNoEncryptionCapabilities="true"`) and device transfer take all app data except `models/`, `tts/`, `asr/`, the dev bundles, and `code_cache/`; on older versions the backup includes shared preferences, the databases, and `pocketpalai.db`, each with `requireFlags="clientSideEncryption"`. If anything else appears, find what contacts it and add a row or a sentence before writing the file.

````markdown
# Privacy

This notice covers PhoneAgent, an unofficial fork of PocketPal AI, as built from https://github.com/utkarshq/phoneagent. The App Info screen links here.

PhoneAgent runs language models on your device. Your chats, models, and settings stay on the device, except when you use a feature below that connects to a service you choose, and except for the Android backup described below. PhoneAgent contains no analytics, advertising, or crash-reporting service, and its maintainer receives no data from the app.

## Network connections

| Feature | What is sent | Where |
|---|---|---|
| Model search and downloads | Search terms, file requests, and a User-Agent that names the app; your Hugging Face token, if you add one | Hugging Face (huggingface.co) |
| Device rules | A request for the published rules file | cdn.jsdelivr.net, which serves rules that PocketPal AI publishes |
| Web search by Pals | Your search query and your API key | The search provider you select |
| Web pages read by Pals | The page address, and the page content | The provider you select, or r.jina.ai if it has no reader |
| Remote models | Your messages and the API key you enter | The server you add |
| Local API server | See the current row in `fork/docs/privacy.md`, which replaces this one | |
| Feedback, benchmark sharing, error and content reports | Only a connection check; these features work only in PocketPal AI's store builds, so nothing else is sent | www.google.com |

PalsHub is not configured in PhoneAgent, so the app sends nothing to it.

## Permissions

- Camera: when you take a photo or video for a model to analyze.
- Microphone: for voice input.
- Notifications: for download and speech playback notifications.

Android asks before the app first uses each permission.

## Android backup

PhoneAgent keeps PocketPal AI's backup settings. When backup is on for your device, Android includes PhoneAgent's chats and settings in your Google account backup, and copies them to a new phone during a device transfer. Downloaded models and speech models are never included. Android backs the app up to the cloud only when it can encrypt the backup with your screen lock. The backup is stored in your Google account under Google's terms; PhoneAgent's maintainer cannot read it.

To keep PhoneAgent out of backups, turn off backup for the device in Android's settings.

## Your data

Chats, models, and settings stay in the app's private storage. Deleting a chat or a model in the app removes it from the device, and uninstalling PhoneAgent deletes all of its data on the device. Neither deletes copies in an existing Google backup; delete those in your Google account's backup settings.

## Contact

Open an issue at https://github.com/utkarshq/phoneagent/issues.
````

- [ ] **Step 8: Write `fork/NOTICE.md`**

````markdown
# Notices

PhoneAgent is an unofficial fork of PocketPal AI. It is not affiliated with or endorsed by the PocketPal AI project.

## PocketPal AI

- Project: https://github.com/a-ghorbani/pocketpal-ai
- Author: Asghar Ghorbani (a-ghorbani)
- License: MIT. The full text is the repository's root [LICENSE](../LICENSE), which the fork leaves unchanged.

PhoneAgent's application code is PocketPal AI's, except the fork-owned files (`fork/`, `.github/README.md`, and `.github/workflows/fork-*.yml`) and the hooks listed in [DELTA.md](DELTA.md).

## Loyal runtime patch

- Source: `runtime/llama-cpp-explicit-post.patch` in https://huggingface.co/LoyalAI/loyal-6gb at commit `5a1e0aadca6e25468146e0ef18e1f191102de693`
- Author: LoyalAI. The LICENSE file of that repository carries the notice "Copyright 2026 Alibaba Cloud".
- License: Apache License 2.0 ([licenses/apache-2.0.txt](licenses/apache-2.0.txt))
- Changes: PhoneAgent uses only the patch's changes to `src/llama-context.cpp`, `src/llama-graph.cpp`, `src/llama-model.cpp`, and `src/llama-model.h`, adapted to the llama.cpp sources vendored by `llama.rn` 0.13.0-rc.11, and leaves out its changes to the model conversion script and the CUDA backend. The adapted patch is [patches/llama.rn+0.13.0-rc.11.patch](patches/llama.rn+0.13.0-rc.11.patch).

## In the app

The open-source notices on the App Info screen start with a fork notice, PocketPal AI's MIT license, and the Loyal patch's Apache-2.0 notice ([licenses/](licenses/)), followed by PocketPal AI's notices for the Phonon voice components.

## The fork's own files

The fork's own files are distributed under the same MIT License as PocketPal AI.
````

- [ ] **Step 9: Write `.github/README.md`**

The certificate line keeps the exact placeholder `` `(published with the first release)` ``; Task 12 replaces it. Links are relative to `.github/`.

````markdown
# PhoneAgent

PhoneAgent is an unofficial fork of [PocketPal AI](https://github.com/a-ghorbani/pocketpal-ai), the app that runs language models privately on your phone. It is not affiliated with or endorsed by the PocketPal AI project. PhoneAgent is a working name; the final name and icon come before the first stable release.

PhoneAgent keeps PocketPal AI's features and adds:

- LoyalAI's runtime patch for llama.cpp, so models that need its `explicit-post` Hadamard sign mode, such as [Loyal 6GB](https://huggingface.co/LoyalAI/loyal-6gb), run correctly.
- Its own package ID, `io.github.utkarshq.phoneagent`, so it installs beside PocketPal AI.
- Signed APKs for 64-bit ARM Android devices, built from source by GitHub Actions.

Later releases grow it into an on-device phone agent.

## Install

PhoneAgent needs Android 8.0 or later on a 64-bit ARM device. All releases are prereleases for now.

1. Download `phoneagent-<version>-arm64-v8a.apk` and `SHA256SUMS.txt` from [Releases](https://github.com/utkarshq/phoneagent/releases).
2. Check the download: `sha256sum -c SHA256SUMS.txt` must print `OK`.
3. Check the signer with `apksigner verify --print-certs phoneagent-<version>-arm64-v8a.apk` (Android SDK build-tools). The `certificate SHA-256 digest` must be:

   `(published with the first release)`

4. Open the APK on your device, and allow your browser or file manager to install apps when Android asks.

Every release is signed with the same key, so Android installs updates over the previous version. Android refuses an update signed with another key; such an APK is not a PhoneAgent release.

PhoneAgent and PocketPal AI do not share models or chats. Download or import your models again in PhoneAgent.

## How it differs from PocketPal AI

- Feedback, benchmark sharing, and error and content reports need PocketPal AI's official store builds. In PhoneAgent they show a verification error and send nothing.
- PalsHub listings stay empty, and PalsHub sign-in is unavailable.
- PocketPal Plus features are unlocked, as in PocketPal AI's source builds.

Details: [upstream services in fork builds](../fork/docs/maintaining.md#upstream-services-in-fork-builds). Privacy: [fork/docs/privacy.md](../fork/docs/privacy.md).

## Report a problem

Open an issue in [this repository](https://github.com/utkarshq/phoneagent/issues), not in PocketPal AI's, which does not support this fork.

## Build and contribute

- [Building](../fork/docs/building.md)
- [Rules for agents and contributors](../fork/AGENTS.md)
- [Maintenance: upstream sync, patch refresh, and releases](../fork/docs/maintaining.md)
- [Device testing](../fork/docs/device-testing.md)
- [Design decisions](../fork/docs/decisions/)
- [Changelog](../fork/CHANGELOG.md)

## Credits and license

PhoneAgent is built on [PocketPal AI](https://github.com/a-ghorbani/pocketpal-ai) by Asghar Ghorbani, under the MIT License ([LICENSE](../LICENSE)). The Loyal runtime patch is by LoyalAI, under the Apache License 2.0. See [fork/NOTICE.md](../fork/NOTICE.md). If you enjoy the app, please support the original project.
````

- [ ] **Step 10: Add the device sections to `fork/docs/device-testing.md`**

Append after the `## Emulator smoke test` section:

````markdown
## Install a release on a device

1. Download the APK and `SHA256SUMS.txt` from the release, and check both as `.github/README.md` describes.
2. Install with `adb install phoneagent-<version>-arm64-v8a.apk`, or open the file on the device.
3. PhoneAgent installs beside PocketPal AI and the old PocketPal Loyal build (`com.pocketpalai.loyal`); they share no models or chats. Keep the old app until PhoneAgent runs your models, then uninstall it.

For a signature conflict, see "Install a release on a device" in `fork/docs/device-testing.md`, which holds the current text.

## Galaxy Tab S9+: Loyal 6GB (owner)

Sub-project D: Loyal inference on the device the fork targets.

1. Install the latest release.
2. Import the Loyal 6GB GGUF from [LoyalAI/loyal-6gb at commit 5a1e0aad](https://huggingface.co/LoyalAI/loyal-6gb/tree/5a1e0aadca6e25468146e0ef18e1f191102de693) through **Models → Add Local Model**. The app copies the file into its own storage, so you need free space for a second copy.
3. Start with CPU, zero GPU layers, and a context of 512.
4. Load the model and send three prompts: a greeting, a short factual question, and a request for a 150-word story.
5. Pass: the model loads, each reply is coherent text, and the app does not crash. Repeated tokens or gibberish suggest the runtime patch is missing; check that the release's `apk` job printed `APK guard passed`.
6. Record the result in an issue as "Galaxy Tab S9+: Loyal 6GB (owner)" in `fork/docs/device-testing.md` describes; that text is the current one.

## Pixel 10a: small-model baseline (owner)

A reference point for later runtime work (sub-project C).

1. Install the latest release.
2. In the app, download a 1–2 billion parameter model in Q4_K_M from Hugging Face. Use the same file for every later comparison.
3. Keep the app's default settings and use the three prompts above.
4. Record the same values as for the Tab S9+.
````

- [ ] **Step 11: Write the ADRs**

`fork/docs/decisions/0001-public-github-fork.md`:

Historical: ADR 0001 as first written. The maintained text is `fork/docs/decisions/0001-public-github-fork.md`.

```markdown
# ADR 0001: Public GitHub fork

- Status: Accepted, 2026-12-27
- Decision D1 of the [foundation spec](../specs/2026-12-27-fork-foundation-design.md)

## Context

The Loyal build lived in a private standalone repository, `utkarshq/pocketpal-loyal`. The owner wants public APK releases, an easy path for fixes to reach PocketPal AI, and cheap syncs with it.

## Decision

`utkarshq/phoneagent` is a public GitHub fork of `a-ghorbani/pocketpal-ai`.

## Consequences

- GitHub's Sync fork button, `gh repo sync`, and the compare API work across both repositories, and pull requests to upstream come from the fork network.
- Public repositories get free Actions minutes, which the 45–60 minute APK builds need.
- Forks start with Actions off and with upstream's workflows in the tree, so Task 1 enables Actions and disables those workflows.
- Everything in the repository is public. The signing key and its password live only in the owner's backup, the owner's PC, and environment secrets.

## Rejected alternatives

- A private standalone repository: no fork link or Sync button, metered Actions minutes, and upstream pull requests would need a second fork.
```

`fork/docs/decisions/0002-main-mirrors-upstream.md`:

```markdown
# ADR 0002: `main` mirrors upstream; `app` carries the product

- Status: Accepted, 2026-12-27
- Decision D2 of the [foundation spec](../specs/2026-12-27-fork-foundation-design.md)

## Context

The fork needs a branch that equals upstream, for syncs and upstream contributions, and a branch for the product.

## Decision

`main` mirrors `a-ghorbani/pocketpal-ai@main` and changes only through `gh repo sync` without `--force`. `app` is the default branch, changes only through pull requests, and holds the release tags. Each sync goes through a `sync/<upstream-version>` branch.

## Consequences

- Upstream contributions branch from `main` and carry no fork code.
- The delta guard compares `app` with `merge-base(origin/main, HEAD)`.
- Rulesets block force pushes to both branches, so a mistaken `gh repo sync --force` cannot reset `app`.
- Version, patch, and brand updates happen on the sync branch, never on `main`.

## Rejected alternatives

- The product on `main`: syncs would merge into the branch that GitHub's Sync button resets, and upstream pull requests would carry fork commits.
- A patch series applied to a pinned upstream checkout: it rebuilds merge machinery that Git already has, and conflicts surface as failed patch applications without history.
```

`fork/docs/decisions/0003-fork-owned-files-and-hooks.md`:

```markdown
# ADR 0003: Fork-owned files and small hooks

- Status: Accepted, 2026-12-27
- Decision D3 of the [foundation spec](../specs/2026-12-27-fork-foundation-design.md)

## Context

A sync costs roughly as much as the number of upstream lines the fork changes.

## Decision

Fork code lives in fork-owned paths: `fork/**`, `.github/README.md`, and `.github/workflows/fork-*.yml`. Upstream files receive six small hooks, listed in `fork/DELTA.md`. The delta guard fails when that list and the branch disagree, and when a workflow file is neither fork-owned nor listed as a disabled upstream workflow.

## Consequences

- A sync conflicts only where upstream edits a hooked line.
- A new hook needs a reason in its pull request and a row in `fork/DELTA.md`.
- The App Check hook is the first candidate for upstream; once upstream merges it, the fork drops the hook.

## Rejected alternatives

- Editing upstream files wherever convenient: every sync would conflict wherever upstream touched the same files, and nothing would list the fork's changes.
```

`fork/docs/decisions/0004-bundle-time-rebrand.md`:

```markdown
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
```

`fork/docs/decisions/0005-codename-and-package-id.md`:

```markdown
# ADR 0005: Codename and permanent package ID

- Status: Accepted, 2026-12-27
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
```

`fork/docs/decisions/0006-one-release-key-signed-in-ci.md`:

Historical: ADR 0006 as first written. The maintained text is `fork/docs/decisions/0006-one-release-key-signed-in-ci.md`.

```markdown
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
```

`fork/docs/decisions/0007-merge-commits-only.md`:

```markdown
# ADR 0007: Merge commits only

- Status: Accepted, 2026-12-27
- Decision D7 of the [foundation spec](../specs/2026-12-27-fork-foundation-design.md)

## Context

The fork merges upstream again and again. Git can only skip upstream commits it has already merged if the fork's history contains them.

## Decision

Upstream changes enter `app` by merging `origin/main` into a sync branch with a merge commit, and every pull request into `app` merges with a merge commit. Nobody squashes, rebases, or force-pushes `app` or `main`.

## Consequences

- Each sync merges only new upstream commits.
- The history of `app` is not linear.
- The `app` ruleset allows only merge commits and blocks force pushes; the release guard relies on the first-parent history of `app`.

## Rejected alternatives

- Rebasing `app` onto upstream: it rewrites published history, needs force pushes, resolves the same conflicts again on every sync, and breaks the first-parent check for tags.
- Squash merges: they drop upstream's ancestry, so the next sync conflicts on every file upstream changed.
```

- [ ] **Step 12: Gates, commit, and pull request**

```powershell
node fork/scripts/test.mjs
git add fork .github/README.md
git add -f .github/workflows/fork-upstream-watch.yml
git commit -m "docs(fork): add the upstream watch, README, maintenance and build docs, privacy notice, and ADRs"
node fork/scripts/check-delta.mjs
git diff --stat origin/app
```

Expected: the tests pass, including `fork/docs/links.test.mjs`; the delta guard passes with six hooks; the diff touches only `fork/`, `.github/README.md`, and `.github/workflows/fork-upstream-watch.yml`. Set PA-FND-011 to `done`, commit, push, and open the pull request. In CI, `apk` reports `all ... changed files are on the skip list` and skips its build.

The GPT reviewer checks every document against the behavior it describes: the commands against the scripts and workflows of Tasks 3–10, the services table against Task 9, and the ADRs against spec D1–D7. Fix CRITICAL and HIGH findings, then merge.

- [ ] **Step 13: Test the upstream watch on `app`**

Scheduled and manually dispatched workflows run from the default branch, so this runs after the merge.

```powershell
gh workflow list --all --repo utkarshq/phoneagent
gh workflow run fork-upstream-watch.yml --repo utkarshq/phoneagent --ref app
```

Wait about 20 seconds, then watch the new run:

```powershell
$run = gh run list --repo utkarshq/phoneagent --workflow fork-upstream-watch.yml --limit 1 --json databaseId --jq '.[0].databaseId'
gh run watch $run --repo utkarshq/phoneagent --exit-status
gh run view $run --repo utkarshq/phoneagent --log | Select-String 'commit\(s\) ahead|Nothing to sync|issue'
gh issue list --repo utkarshq/phoneagent --label upstream-sync --state open --json number,title
```

Expected: `Fork upstream watch` is `active`; the run succeeds. On 2026-12-27 upstream `main` was one commit ahead of `ae0e9438`, so expect `Upstream main is 1 commit(s) ahead of main` (or more) and one open `upstream-sync` issue, whose body names the upstream head, its version, and the incoming workflow changes. If upstream is not ahead, expect `Nothing to sync.` and no issue.

Then exercise the other path with an older base:

```powershell
$old = git rev-parse ae0e9438~3
gh workflow run fork-upstream-watch.yml --repo utkarshq/phoneagent --ref app -f base=$old
```

Watch it as above. Expected: success and `ahead of $old`. If the first run created an issue, this run edits it (title and body now name the older base); run the default dispatch once more and confirm the body says `main` again. If the first run found nothing, this run creates an issue; close it with `gh issue close <number> --repo utkarshq/phoneagent --reason "not planned" --comment "Test of fork-upstream-watch.yml against an older base, not a sync request."`. Record the run links for the Task 13 close-out report; a defect goes to a follow-up pull request.

---

### Task 12: Release key, release environment, and the first prerelease (PA-FND-012)

The orchestrator handles every credential step; the GPT builder writes `fork/scripts/key-restore-check.ps1`, and the Anthropic reviewer (not the builder's model) reviews it. Rules for this task:

- Never print, log, commit, or paste the password or the keystore, never put either on a command line, and never write the password to a file other than `password.dpapi`. Commands pass secrets through environment variables that they clear, or through a child process's standard input.
- Every PowerShell block is self-contained, because separate shell calls share no variables.
- Never approve the `release` deployment, in the UI or through the API. Only the owner does.

**Files:**
- Create: `fork/scripts/key-restore-check.ps1`
- Modify: `.github/README.md` (certificate digest), `fork/STATUS.md`
- Outside the repository: `%LOCALAPPDATA%\phoneagent\release\` (`phoneagent-release.p12`, `password.dpapi`, `certificate.der`); the `release` environment and its secrets; the variable `RELEASE_CERT_SHA256`; the tag `v1.25.1-fork.1` and its prerelease.

**Interfaces:**
- Consumes: the `release-check` and `release` jobs (Task 10); the README placeholder and `fork/docs/maintaining.md#key-backup-drill` (Task 11).
- Produces:
  - `key-restore-check.ps1 -Keystore <file> [-ExpectedSha256 <hex>] [-JavaHome <JDK folder>] [-Password <SecureString>]`: prints `Key backup check passed.` and exits 0, or throws (exit 1) naming the failed check. `-ExpectedSha256` defaults to `gh variable get RELEASE_CERT_SHA256 --repo utkarshq/phoneagent`; without `-Password` it prompts.
  - Prerelease `v1.25.1-fork.1` with `phoneagent-1.25.1-fork.1-arm64-v8a.apk` and `SHA256SUMS.txt`. Task 13 tests that APK.

- [ ] **Step 1: Branch**

```powershell
git fetch origin
git switch -c feature/PA-FND-012-release-key origin/app
```

- [ ] **Step 2: Write `fork/scripts/key-restore-check.ps1` (GPT builder)**

ASCII only, like `emulator-smoke.ps1`.

```powershell
<#
.SYNOPSIS
Checks a copy of the PhoneAgent release keystore.

.DESCRIPTION
Reads the keystore with its password and compares the certificate's SHA-256 with the published
RELEASE_CERT_SHA256. Then it signs and verifies a throwaway JAR, which proves that the private key
works. The owner runs it against the key backup; see fork/docs/maintaining.md#key-backup-drill.
The password never appears on a command line.

.EXAMPLE
powershell -NoProfile -File fork/scripts/key-restore-check.ps1 -Keystore D:\restore\phoneagent-release.p12
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)] [string] $Keystore,
  [string] $ExpectedSha256,
  [string] $JavaHome = $env:JAVA_HOME,
  [System.Security.SecureString] $Password
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 3.0

function Invoke-Tool {
  param([string] $Tool, [string[]] $Arguments)
  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $output = @(& $Tool @Arguments 2>&1 | ForEach-Object { "$_" })
    $code = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $previous
  }
  if ($code -ne 0) {
    throw "$(Split-Path -Leaf $Tool) failed with exit code ${code}: $($output -join ' ')"
  }
  return $output
}

if (-not (Test-Path -LiteralPath $Keystore -PathType Leaf)) { throw "Keystore not found: $Keystore" }
$Keystore = (Resolve-Path -LiteralPath $Keystore).Path
if (-not $JavaHome) { throw 'Set JAVA_HOME, or pass -JavaHome, to a JDK 17 folder.' }
$keytool = Join-Path $JavaHome 'bin\keytool.exe'
$jar = Join-Path $JavaHome 'bin\jar.exe'
$jarsigner = Join-Path $JavaHome 'bin\jarsigner.exe'
foreach ($tool in $keytool, $jar, $jarsigner) {
  if (-not (Test-Path -LiteralPath $tool -PathType Leaf)) { throw "$JavaHome is not a JDK: $tool is missing" }
}

if (-not $ExpectedSha256) {
  $ExpectedSha256 = "$(Invoke-Tool 'gh' @('variable', 'get', 'RELEASE_CERT_SHA256', '--repo', 'utkarshq/phoneagent'))".Trim()
}
$expected = ($ExpectedSha256 -replace ':', '').Trim().ToLowerInvariant()
if ($expected -notmatch '^[0-9a-f]{64}$') { throw "The expected SHA-256 must be 64 hex characters, found '$ExpectedSha256'" }

if ($null -eq $Password) { $Password = Read-Host -AsSecureString 'Keystore password' }
$work = Join-Path ([IO.Path]::GetTempPath()) ('phoneagent-key-check-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $work | Out-Null
$pointer = [IntPtr]::Zero
try {
  $pointer = [Runtime.InteropServices.Marshal]::SecureStringToGlobalAllocUnicode($Password)
  $env:PHONEAGENT_KEY_CHECK_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringUni($pointer)

  $certificate = Join-Path $work 'certificate.der'
  Invoke-Tool $keytool @('-exportcert', '-keystore', $Keystore, '-storetype', 'PKCS12', '-alias', 'phoneagent',
    '-storepass:env', 'PHONEAGENT_KEY_CHECK_PASSWORD', '-file', $certificate) | Out-Null
  $actual = (Get-FileHash -LiteralPath $certificate -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($actual -ne $expected) { throw "Certificate SHA-256 $actual does not match the expected $expected" }
  Write-Host "Certificate matches RELEASE_CERT_SHA256: $actual"

  [IO.File]::WriteAllText((Join-Path $work 'payload.txt'), "PhoneAgent key backup drill $(Get-Date -Format o)`n")
  $unsigned = Join-Path $work 'drill.jar'
  $signed = Join-Path $work 'drill-signed.jar'
  Invoke-Tool $jar @('--create', '--file', $unsigned, '-C', $work, 'payload.txt') | Out-Null
  Invoke-Tool $jarsigner @('-keystore', $Keystore, '-storetype', 'PKCS12', '-storepass:env', 'PHONEAGENT_KEY_CHECK_PASSWORD',
    '-signedjar', $signed, $unsigned, 'phoneagent') | Out-Null
  $verify = Invoke-Tool $jarsigner @('-verify', $signed)
  if (-not ($verify -match '^jar verified\.')) { throw "jarsigner did not verify the drill JAR: $($verify -join ' ')" }
  $printed = Invoke-Tool $keytool @('-printcert', '-jarfile', $signed)
  $digests = @($printed | Select-String -Pattern '^\s*SHA256:\s*([0-9A-Fa-f:]+)\s*$' |
    ForEach-Object { ($_.Matches[0].Groups[1].Value -replace ':', '').ToLowerInvariant() })
  if ($digests.Count -ne 1 -or $digests[0] -ne $expected) {
    throw "The drill JAR's signer is '$($digests -join ', ')', not $expected"
  }
  Write-Host 'The private key signed a throwaway JAR, and the signature verifies.'
  Write-Host 'Key backup check passed.'
} finally {
  Remove-Item Env:\PHONEAGENT_KEY_CHECK_PASSWORD -ErrorAction SilentlyContinue
  if ($pointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeGlobalAllocUnicode($pointer) }
  Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
}
```

`jarsigner -verify` stays without `-strict`, because the certificate is self-signed.

Commit the script on its own, so that Step 3 reviews a commit:

```powershell
git add fork/scripts/key-restore-check.ps1
git commit -m "feat(fork): add the key backup drill"
git rev-parse HEAD
```

- [ ] **Step 3: Static checks, a throwaway-key rehearsal, and review (before the real key exists)**

```powershell
$path = (Resolve-Path fork/scripts/key-restore-check.ps1).Path
$tokens = $null
$errors = $null
[void][System.Management.Automation.Language.Parser]::ParseFile($path, [ref]$tokens, [ref]$errors)
$errors.Count
[regex]::IsMatch([IO.File]::ReadAllText($path), '[^\x00-\x7F]')
powershell -NoProfile -File fork/scripts/key-restore-check.ps1 -Keystore missing.p12; $LASTEXITCODE
```

Expected: `0`; `False`; `Keystore not found: missing.p12` and exit code 1.

Then rehearse the drill with a throwaway key that uses the release alias:

```powershell
$env:JAVA_HOME = "$env:LOCALAPPDATA\Programs\PocketPalToolchain\jdk-17.0.21.1+2"
$work = Join-Path $env:TEMP 'opencode\key-drill-rehearsal'
Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $work | Out-Null
$env:PHONEAGENT_REHEARSAL_PASSWORD = 'throwaway-drill-key'
& "$env:JAVA_HOME\bin\keytool.exe" -genkeypair -keystore "$work\throwaway.p12" -storetype PKCS12 -alias phoneagent -keyalg RSA -keysize 2048 -validity 2 -dname CN=phoneagent-rehearsal -storepass:env PHONEAGENT_REHEARSAL_PASSWORD -keypass:env PHONEAGENT_REHEARSAL_PASSWORD
& "$env:JAVA_HOME\bin\keytool.exe" -exportcert -keystore "$work\throwaway.p12" -storetype PKCS12 -alias phoneagent -storepass:env PHONEAGENT_REHEARSAL_PASSWORD -file "$work\throwaway.der"
$secure = ConvertTo-SecureString $env:PHONEAGENT_REHEARSAL_PASSWORD -AsPlainText -Force
Remove-Item Env:\PHONEAGENT_REHEARSAL_PASSWORD
$cert = (Get-FileHash "$work\throwaway.der" -Algorithm SHA256).Hash.ToLowerInvariant()
& .\fork\scripts\key-restore-check.ps1 -Keystore "$work\throwaway.p12" -ExpectedSha256 $cert -Password $secure
try { & .\fork\scripts\key-restore-check.ps1 -Keystore "$work\throwaway.p12" -ExpectedSha256 ('0' * 64) -Password $secure; 'UNEXPECTED PASS' } catch { "Expected failure: $_" }
try { & .\fork\scripts\key-restore-check.ps1 -Keystore "$work\throwaway.p12" -ExpectedSha256 $cert -Password (ConvertTo-SecureString 'wrong-password' -AsPlainText -Force); 'UNEXPECTED PASS' } catch { "Expected failure: $_" }
Remove-Item -Recurse -Force $work
```

Expected: the same three results that Step 5 expects, for the throwaway fingerprint. Then the Anthropic reviewer (a different model from the builder's) reviews `git diff origin/app...<script commit>` and this output. Fixes are new commits, reviewed again with this step rerun. The last approved commit is the reviewed commit of the `Task 12 key-restore-check.ps1` block; note its full SHA. Step 4 starts only after the review approves: nothing reads the real key before then.

From here on, every block that runs the drill script or touches the real key first proves that the script is the reviewed one:

```powershell
$reviewed = '<reviewed commit from Step 3>'
git diff --exit-code $reviewed -- fork/scripts/key-restore-check.ps1
if ($LASTEXITCODE -ne 0) { throw 'fork/scripts/key-restore-check.ps1 differs from the reviewed commit; stop and review it again' }
```

Steps 4 to 7 are done and are never run again, because they read the working copy, which the owner retires after the key backup drill ("Retire the working copy" in `fork/docs/maintaining.md`).

- [ ] **Step 4: Generate the release key (orchestrator)**

Run the reviewed-script check above, then:

```powershell
$ErrorActionPreference = 'Stop'
$env:JAVA_HOME = "$env:LOCALAPPDATA\Programs\PocketPalToolchain\jdk-17.0.21.1+2"
$releaseDir = Join-Path $env:LOCALAPPDATA 'phoneagent\release'
$keystore = Join-Path $releaseDir 'phoneagent-release.p12'
$passwordFile = Join-Path $releaseDir 'password.dpapi'
$certificate = Join-Path $releaseDir 'certificate.der'
if ((Test-Path -LiteralPath $keystore) -or (Test-Path -LiteralPath $passwordFile)) {
  throw "A release key already exists in $releaseDir. Never replace it; stop and report."
}
New-Item -ItemType Directory -Force -Path $releaseDir | Out-Null

# 32 characters from a 57-character alphabet; bytes of 228 or more are skipped, so every character is equally likely.
$alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
$random = [Security.Cryptography.RandomNumberGenerator]::Create()
$buffer = New-Object byte[] 64
$builder = New-Object Text.StringBuilder
while ($builder.Length -lt 32) {
  $random.GetBytes($buffer)
  foreach ($value in $buffer) {
    if ($value -lt 228 -and $builder.Length -lt 32) { [void]$builder.Append($alphabet[$value % 57]) }
  }
}
$password = $builder.ToString()

Add-Type -AssemblyName System.Security
[IO.File]::WriteAllBytes($passwordFile, [Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($password), $null, 'CurrentUser'))
$roundTrip = [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($passwordFile), $null, 'CurrentUser'))
if ($roundTrip -cne $password) { throw 'The DPAPI round trip failed' }

$env:PHONEAGENT_RELEASE_PASSWORD = $password
try {
  & "$env:JAVA_HOME\bin\keytool.exe" -genkeypair -keystore $keystore -storetype PKCS12 -alias phoneagent -keyalg RSA -keysize 4096 -validity 10000 -dname 'CN=utkarshq' -storepass:env PHONEAGENT_RELEASE_PASSWORD -keypass:env PHONEAGENT_RELEASE_PASSWORD
  if ($LASTEXITCODE -ne 0) { throw "keytool -genkeypair failed with exit code $LASTEXITCODE" }
  & "$env:JAVA_HOME\bin\keytool.exe" -exportcert -keystore $keystore -storetype PKCS12 -alias phoneagent -storepass:env PHONEAGENT_RELEASE_PASSWORD -file $certificate
  if ($LASTEXITCODE -ne 0) { throw "keytool -exportcert failed with exit code $LASTEXITCODE" }
} finally {
  Remove-Item Env:\PHONEAGENT_RELEASE_PASSWORD -ErrorAction SilentlyContinue
}
(Get-FileHash -LiteralPath $certificate -Algorithm SHA256).Hash.ToLowerInvariant()
& "$env:JAVA_HOME\bin\keytool.exe" -printcert -file $certificate | Select-String 'Owner:|Valid from|Signature algorithm name|Subject Public Key Algorithm'
```

Expected: a 64-character lowercase fingerprint, which is public; `Owner: CN=utkarshq`; validity until about 2054; a public key line naming a 4096-bit RSA key (keytool formats numbers in the system locale, for example `4.096`). The fingerprint goes in the pull request body. The block refuses to run when a key already exists: one key, forever (ADR 0006).

- [ ] **Step 5: Prove the drill script with the working copy (orchestrator)**

Run the reviewed-script check from Step 3, then:

```powershell
$env:JAVA_HOME = "$env:LOCALAPPDATA\Programs\PocketPalToolchain\jdk-17.0.21.1+2"
Add-Type -AssemblyName System.Security
$releaseDir = Join-Path $env:LOCALAPPDATA 'phoneagent\release'
$keystore = Join-Path $releaseDir 'phoneagent-release.p12'
$secure = ConvertTo-SecureString ([Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes("$releaseDir\password.dpapi"), $null, 'CurrentUser'))) -AsPlainText -Force
$cert = (Get-FileHash "$releaseDir\certificate.der" -Algorithm SHA256).Hash.ToLowerInvariant()
& .\fork\scripts\key-restore-check.ps1 -Keystore $keystore -ExpectedSha256 $cert -Password $secure
try { & .\fork\scripts\key-restore-check.ps1 -Keystore $keystore -ExpectedSha256 ('0' * 64) -Password $secure; 'UNEXPECTED PASS' } catch { "Expected failure: $_" }
try { & .\fork\scripts\key-restore-check.ps1 -Keystore $keystore -ExpectedSha256 $cert -Password (ConvertTo-SecureString 'wrong-password' -AsPlainText -Force); 'UNEXPECTED PASS' } catch { "Expected failure: $_" }
```

Expected: `Certificate matches RELEASE_CERT_SHA256: <fingerprint>`, the JAR line, and `Key backup check passed.`; then `Expected failure: Certificate SHA-256 ... does not match the expected 000...`; then `Expected failure: keytool.exe failed with exit code 1: ... keystore password was incorrect`. A script defect goes back to the GPT builder.

- [ ] **Step 6: Create the protected `release` environment (orchestrator)**

```powershell
$dir = Join-Path $env:TEMP 'opencode'
$ownerId = gh api users/utkarshq --jq .id
[IO.File]::WriteAllText("$dir\environment-release.json", @"
{
  "wait_timer": 0,
  "prevent_self_review": false,
  "can_admins_bypass": false,
  "reviewers": [{"type": "User", "id": $ownerId}],
  "deployment_branch_policy": {"protected_branches": false, "custom_branch_policies": true}
}
"@)
gh api -X PUT repos/utkarshq/phoneagent/environments/release --input "$dir\environment-release.json" --jq '{name, can_admins_bypass, rules: [.protection_rules[] | {type, prevent_self_review, reviewers: [.reviewers[]?.reviewer.login]}], deployment_branch_policy}'
$names = @((gh api repos/utkarshq/phoneagent/environments/release/deployment-branch-policies | Out-String | ConvertFrom-Json).branch_policies.name)
if ($names -notcontains 'v*') {
  gh api -X POST repos/utkarshq/phoneagent/environments/release/deployment-branch-policies -f name='v*' -f type=tag --jq '{name, type}'
}
gh api repos/utkarshq/phoneagent/environments/release/deployment-branch-policies --jq '.branch_policies[] | {name, type}'
gh api repos/utkarshq/phoneagent/environments/release --jq .can_admins_bypass
```

Expected: `$ownerId` is `110019065`; the rules include `required_reviewers` with reviewer `utkarshq` and `prevent_self_review` false (the owner approves runs that the owner's own token started), and `branch_policy`; `deployment_branch_policy` is `{"protected_branches":false,"custom_branch_policies":true}`; exactly one policy, `{"name":"v*","type":"tag"}`; the last command prints `false`, so administrators cannot skip the approval. `can_admins_bypass` is missing from GitHub's REST reference, though the API accepts it. If the last command prints anything but `false`, stop before Step 7 and ask the owner to clear **Allow administrators to bypass configured protection rules** under Settings, Environments, `release`; then rerun the last command.

- [ ] **Step 7: Store the secrets and the fingerprint (orchestrator)**

`gh secret set` reads the value from standard input when `--body` is absent. `Set-ReleaseSecret` starts `gh` with redirected input and writes the value to it, so the value never reaches a command line or a file.

```powershell
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$releaseDir = Join-Path $env:LOCALAPPDATA 'phoneagent\release'
function Set-ReleaseSecret {
  param([string] $Name, [string] $Value)
  $info = New-Object System.Diagnostics.ProcessStartInfo
  $info.FileName = (Get-Command gh -CommandType Application | Select-Object -First 1).Source
  $info.Arguments = "secret set $Name --env release --repo utkarshq/phoneagent"
  $info.UseShellExecute = $false
  $info.RedirectStandardInput = $true
  $info.RedirectStandardOutput = $true
  $info.RedirectStandardError = $true
  $process = [Diagnostics.Process]::Start($info)
  $stdout = $process.StandardOutput.ReadToEndAsync()
  $stderr = $process.StandardError.ReadToEndAsync()
  $process.StandardInput.Write($Value)
  $process.StandardInput.Close()
  $process.WaitForExit()
  $output = "$($stdout.Result)$($stderr.Result)".Trim()
  if ($output) { Write-Host $output }
  if ($process.ExitCode -ne 0) { throw "gh secret set $Name failed with exit code $($process.ExitCode)" }
}
Set-ReleaseSecret RELEASE_KEYSTORE_B64 ([Convert]::ToBase64String([IO.File]::ReadAllBytes("$releaseDir\phoneagent-release.p12")))
Set-ReleaseSecret RELEASE_KEYSTORE_PASSWORD ([Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes("$releaseDir\password.dpapi"), $null, 'CurrentUser')))
gh variable set RELEASE_CERT_SHA256 --repo utkarshq/phoneagent --body (Get-FileHash "$releaseDir\certificate.der" -Algorithm SHA256).Hash.ToLowerInvariant()
gh secret list --env release --repo utkarshq/phoneagent
gh variable get RELEASE_CERT_SHA256 --repo utkarshq/phoneagent
```

Expected: no errors (`gh` prints its confirmation only to a terminal, so `Set-ReleaseSecret` may print nothing); the list shows `RELEASE_KEYSTORE_B64` and `RELEASE_KEYSTORE_PASSWORD`; the variable equals the Step 4 fingerprint. Then run the reviewed-script check and Step 5's block once more, with `-ExpectedSha256 $cert` removed from its first drill command: the script reads the variable and passes.

- [ ] **Step 8: Publish the fingerprint in the README, then review and merge**

```powershell
$cert = gh variable get RELEASE_CERT_SHA256 --repo utkarshq/phoneagent
$file = (Resolve-Path .github/README.md).Path
$readme = [IO.File]::ReadAllText($file)
$placeholder = '`(published with the first release)`'
if ([regex]::Matches($readme, [regex]::Escape($placeholder)).Count -ne 1) { throw 'Expected exactly one placeholder in .github/README.md' }
[IO.File]::WriteAllText($file, $readme.Replace($placeholder, "``$cert``"))
git diff .github/README.md
```

Expected: one changed line, the fingerprint in backticks. Set PA-FND-012 to `in progress` with the blocker "Owner approves the `release` deployment of `v1.25.1-fork.1`" (Task 13 sets it to `done`), then:

```powershell
node fork/scripts/test.mjs
git add .github/README.md fork/STATUS.md
git commit -m "docs(fork): publish the release certificate fingerprint"
node fork/scripts/check-delta.mjs
git push -u origin HEAD
```

Open the pull request. Its body lists the outputs of Steps 3–7: the rehearsal results, the fingerprint, the environment rules, the secret names, and the three drill results, and never the password. Its review record carries Step 3's script review and a `Pending` block for the credentials. `apk` builds, because `.ps1` files are not on the skip list. The GPT reviewer reviews the credential steps' evidence and the README commit against spec §4 "Signing"; that commit becomes the reviewed commit of the `Task 12 credentials and README` block. A change to the script after Step 3 goes back to the Anthropic reviewer. Fix CRITICAL and HIGH findings, record the review (execution protocol step 7), run the [review-record check](#review-record-check), then merge with `gh pr merge <number> --repo utkarshq/phoneagent --merge --delete-branch`.

- [ ] **Step 9: Pre-tag check and tag (orchestrator)**

```powershell
git fetch origin --tags
git switch --detach origin/app
git rev-parse origin/app
gh run list --repo utkarshq/phoneagent --workflow fork-checks.yml --branch app --event push --limit 1 --json headSha,conclusion
gh api repos/utkarshq/phoneagent/environments/release --jq '{can_admins_bypass, rules: [.protection_rules[].type]}'
$cert = gh variable get RELEASE_CERT_SHA256 --repo utkarshq/phoneagent
$notes = Join-Path $env:TEMP 'opencode\release-notes-v1.25.1-fork.1.md'
node fork/scripts/check-release.mjs --tag v1.25.1-fork.1 --commit origin/app --cert-sha256 $cert --notes-out $notes
"release guard exit code: $LASTEXITCODE"
Get-Content $notes
```

Expected: the latest `checks` run on `app` has `headSha` equal to `origin/app` and `conclusion` `success` (wait for it if it is still running); the environment has `can_admins_bypass` false, `required_reviewers`, and `branch_policy`; `Release guard passed.` and exit code `0`; the notes hold the `1.25.1-fork.1` changelog section and the footer with the fingerprint. Only then, because the tag can never move:

```powershell
git tag -a v1.25.1-fork.1 -m "PhoneAgent 1.25.1-fork.1" origin/app
git push origin v1.25.1-fork.1
```

- [ ] **Step 10: Hand the approval to the owner**

```powershell
$sha = git rev-parse --verify 'refs/tags/v1.25.1-fork.1^{commit}'
if ($LASTEXITCODE -ne 0) { throw 'The tag did not resolve to a commit' }
$raw = gh run list --repo utkarshq/phoneagent --workflow fork-apk.yml --event push --limit 20 --json databaseId,headBranch,headSha
if ($LASTEXITCODE -ne 0) { throw 'gh run list failed' }
$rows = $raw | ConvertFrom-Json
$runs = @($rows | Where-Object { $_.headBranch -ceq 'v1.25.1-fork.1' -and $_.headSha -ceq $sha })
if ($runs.Count -ne 1) { throw "Expected one run for the tag and its commit, found $($runs.Count)" }
$run = $runs[0].databaseId
if (($run -is [array]) -or (-not $run)) { throw 'The run ID is not a single value' }
gh run view $run --repo utkarshq/phoneagent --json status,jobs --jq '{status, jobs: [.jobs[] | {name, status, conclusion}]}'
if ($LASTEXITCODE -ne 0) { throw 'gh run view failed' }
```

Repeat the last two lines about every ten minutes until `apk` and `release-check` have `conclusion` `success` and the run's `status` is `waiting`. If either fails, the tag stays, and "When a release fails" in `fork/docs/maintaining.md` decides the path:

- A transient or configuration cause: fix it and re-run on the same tag.
- A defect that needs a code change: `v1.25.1-fork.1` can never get a release, and spec §7 exit criterion 4 names it. Stop and ask the owner whether `v1.25.1-fork.2` may satisfy criterion 4. Only with that approval, land the fix with `forkRevision=2` and a `## 1.25.1-fork.2` changelog section. Step 9's commands are the record of `v1.25.1-fork.1`, and its `--commit origin/app` now exits 2. Prepare, tag, and approve `v1.25.1-fork.2` with `### Prepare a release`, `### Tag`, and `### Approve and publish` in `fork/docs/maintaining.md`, then repeat Step 11.

Version substitution: once the owner has approved `v1.25.1-fork.2`, every `1.25.1-fork.1` in Step 11 and in Task 13 becomes `1.25.1-fork.2`, and every `16301` becomes `16302` (versionCode = 163 × 100 + forkRevision, as `fork/scripts/lib/version.mjs` computes it). That covers commands, paths, asset and screenshot names, expected output, the `fork/STATUS.md` blocker, and PA-UP-001.

Then stop and ask the owner to approve: open `https://github.com/utkarshq/phoneagent/actions/runs/<run>`, read the `phoneagent-release-notes` artifact, choose **Review deployments**, select `release`, and choose **Approve and deploy**. Never approve it yourself.

- [ ] **Step 11: Check the published prerelease (after the owner approves)**

Evidence rules for this step and for Task 13: use a new folder for every attempt, and check the exit code of every native command; publish no local user name and no absolute local path; publish only the four named screenshots, and only from the passing attempt.

In the local environment:

```powershell
$sha = git rev-parse --verify 'refs/tags/v1.25.1-fork.1^{commit}'
if ($LASTEXITCODE -ne 0) { throw 'The tag did not resolve to a commit' }
$raw = gh run list --repo utkarshq/phoneagent --workflow fork-apk.yml --event push --limit 20 --json databaseId,headBranch,headSha
if ($LASTEXITCODE -ne 0) { throw 'gh run list failed' }
$rows = $raw | ConvertFrom-Json
$runs = @($rows | Where-Object { $_.headBranch -ceq 'v1.25.1-fork.1' -and $_.headSha -ceq $sha })
if ($runs.Count -ne 1) { throw "Expected one run for the tag and its commit, found $($runs.Count)" }
$run = $runs[0].databaseId
if (($run -is [array]) -or (-not $run)) { throw 'The run ID is not a single value' }
gh run watch $run --repo utkarshq/phoneagent --exit-status
if ($LASTEXITCODE -ne 0) { throw 'The release run failed' }
gh release view v1.25.1-fork.1 --repo utkarshq/phoneagent --json name,isPrerelease,isDraft,assets --jq '{name, isPrerelease, isDraft, assets: [.assets[].name]}'
if ($LASTEXITCODE -ne 0) { throw 'gh release view failed' }
gh release view v1.25.1-fork.1 --repo utkarshq/phoneagent --json body --jq .body
if ($LASTEXITCODE -ne 0) { throw 'Reading the release body failed' }
$bash = "$env:LOCALAPPDATA\hermes\git\bin\bash.exe"
$dir = (Join-Path $env:TEMP "opencode\phoneagent-release-v1.25.1-fork.1-$(Get-Date -Format yyyyMMdd-HHmmss)") -replace '\\', '/'
New-Item -ItemType Directory -Path $dir -ErrorAction Stop | Out-Null
gh release download v1.25.1-fork.1 --repo utkarshq/phoneagent -D $dir
if ($LASTEXITCODE -ne 0) { throw 'gh release download failed' }
Push-Location -LiteralPath $dir -ErrorAction Stop
& $bash -c 'sha256sum -c SHA256SUMS.txt'
$sums = $LASTEXITCODE
Pop-Location
if ($sums -ne 0) { throw "sha256sum failed with exit code $sums" }
$cert = gh variable get RELEASE_CERT_SHA256 --repo utkarshq/phoneagent
if ($LASTEXITCODE -ne 0) { throw 'Reading RELEASE_CERT_SHA256 failed' }
& $bash fork/scripts/verify-apk.sh --apk "$dir/phoneagent-1.25.1-fork.1-arm64-v8a.apk" --version-name 1.25.1-fork.1 --version-code 16301 --cert-sha256 $cert
if ($LASTEXITCODE -ne 0) { throw "APK guard failed with exit code $LASTEXITCODE" }
```

Expected: the run succeeds; `{"name":"PhoneAgent 1.25.1-fork.1","isPrerelease":true,"isDraft":false,"assets":["SHA256SUMS.txt","phoneagent-1.25.1-fork.1-arm64-v8a.apk"]}` (in any order); the body is the changelog section plus the footer; `phoneagent-1.25.1-fork.1-arm64-v8a.apk: OK`; `APK guard passed`. Keep `$dir`: Task 13 tests this APK.

---

### Task 13: Release smoke test, archive, upstream branch, and close-out (PA-FND-013)

The orchestrator runs this task. The Google visual verifier judges the screenshots; the GPT reviewer reviews the close-out pull request against spec §7. If the owner approved `v1.25.1-fork.2` in Task 12 Step 10, apply that step's version substitution to every command, path, and expectation below.

**Files:**
- Create: `fork/docs/screenshots/v1.25.1-fork.1/launcher.png`, `app-info.png`, `notices-1.png`, `notices-2.png`; `fork/handoffs/active/PA-UP-001-app-check.md`
- Modify: `fork/docs/device-testing.md` (screenshot section), `fork/STATUS.md` (final states, new rows, owner actions)
- Outside the repository: `utkarshq/pocketpal-loyal` archived; branch `upstream/app-check-without-firebase` pushed to `origin`

**Interfaces:**
- Consumes: the release APK downloaded in Task 12 Step 11; `fork/scripts/emulator-smoke.ps1` (Task 9); the `fork/docs/maintaining.md` and `fork/docs/device-testing.md` anchors (Task 11).
- Produces: the evidence for every exit criterion in spec §7, the owner's action list, and the handoff for the upstream pull request.

- [ ] **Step 1: Smoke-test the release APK**

Start the emulator yourself, as Task 9 does, and check it with IC1 before anything runs on it. IC1 stops on any failed command, and never uninstalls from an emulator that you did not start for this test:

```powershell
$avd = 'PocketPalLoyalApi36'
$port = 5554
$package = 'io.github.utkarshq.phoneagent'
$serial = "emulator-$port"
$stamp = Get-Date -Format yyyyMMdd-HHmmss
$name = @(adb -s $serial emu avd name)
if ($LASTEXITCODE -ne 0) { throw 'adb emu avd name failed' }
if ($name[0].Trim() -ne $avd) { throw "The emulator is '$($name[0])', not ${avd}: stop" }
$listed = @(adb -s $serial shell pm list packages $package)
if ($LASTEXITCODE -ne 0) { throw 'adb shell pm list packages failed' }
if (@($listed | ForEach-Object { $_.Trim() }) -contains "package:$package") {
  adb -s $serial uninstall $package
  if ($LASTEXITCODE -ne 0) { throw 'adb uninstall failed' }
  $listed = @(adb -s $serial shell pm list packages $package)
  if ($LASTEXITCODE -ne 0) { throw 'adb shell pm list packages failed' }
  if (@($listed | ForEach-Object { $_.Trim() }) -contains "package:$package") { throw 'The package is still installed' }
}
$ic1 = "AVD $($name[0].Trim()); no line package:$package; $stamp"
$ic1
```

Then run the smoke test (`$dir` is the folder of Step 11; use a new `$out` for every attempt):

```powershell
$kit = "$env:USERPROFILE\.copilot\session-state\7de3e44c-eb2b-447f-8b66-d8eed0bb2491\files\pocketpal-emulator-test"
$env:ANDROID_AVD_HOME = "$kit\avd"
$env:ANDROID_USER_HOME = "$kit\android-user"
$apk = Join-Path ($dir -replace '/', '\') 'phoneagent-1.25.1-fork.1-arm64-v8a.apk'
$out = Join-Path $env:TEMP "opencode\phoneagent-smoke-v1.25.1-fork.1-$stamp"
powershell -NoProfile -File fork/scripts/emulator-smoke.ps1 -Apk $apk -Avd $avd -Port $port -Package $package -CheckServices -Screenshots -OutDir $out
$smoke = $LASTEXITCODE
"smoke test exit code: $smoke"
if ($smoke -ne 0) { throw "The smoke test failed with exit code $smoke" }
```

Around the run:

- IC1 (above), before the smoke test: the AVD's name must be the one you started, and `adb -s emulator-<port> shell pm list packages <package>` must exit with code 0 and print no line equal to `package:<package>`, where `<package>` is the value you pass as `-Package`. The passing attempt keeps the `$ic1` line as its clean-install evidence.
- IC2, when you read the output: accept the `-CheckServices` result only if the line `Passed: feedback fails gracefully:` ends with `App verification failed. Feedback submission is only available for official builds from Google Play Store.`
- IC3, between attempts: give every attempt a new `-OutDir`, or wait 30 seconds after a run that shut the emulator down.

Expected: `Device: emulator-5554, AVD PocketPalLoyalApi36, API level 36`, `Passed: cold start 1 with no network`, `Passed: cold start 2 with no network`, four `Saved ... .png` lines, the two service checks from Task 9 Step 10 (with IC2 met), and `Smoke test passed.` with exit code `0`. Keep the full output, `$ic1`, and `$out\device.txt` for Step 7. If the kit is gone, use `PhoneAgentApi36` as in Task 9; the `Device:` line then names that AVD. A run whose service checks stop with "Inconclusive" is not a passing attempt, and its screenshots are not evidence: record the inconclusive result, then run again with a new `$out`, IC1 again, and `-Screenshots` only, without `-CheckServices`; Task 9's run and the services audit cover that row. The passing attempt is the run that ends with `Smoke test passed.` and exit code `0`; Steps 2 and 5 use only its folder. A failure in the cold starts blocks the archive in Step 3 and follows the escalation rules.

- [ ] **Step 2: Visual verification (Google model)**

Give the visual verifier the four files in `$out` and this checklist. It answers PASS or FAIL for each item and says what it sees:

1. `launcher.png`: an app labeled "PhoneAgent" whose icon is an orange phone outline with a `>_` prompt on a near-black background.
2. `app-info.png`: the heading "PhoneAgent", and the sentence "PhoneAgent is an unofficial fork of PocketPal AI by a-ghorbani, used under the MIT license."
3. `notices-1.png`: the open-source notices start with the section "PhoneAgent: unofficial fork notice".
4. `notices-2.png`: PocketPal AI's MIT license, shown by the heading "PocketPal AI (MIT License)" or by the license text with "Copyright (c) 2024 Asghar Ghorbani".
5. All four: the app never names itself PocketPal. Text that credits PocketPal AI as the original project is expected.

A FAIL caused by the script capturing the wrong screen is a script defect: fix it through a follow-up pull request under the next free PA-FND number (GPT builder, Anthropic reviewer, execution protocol), then run Steps 1 and 2 again. A FAIL in the app follows the escalation rules.

- [ ] **Step 3: Archive the old repository**

Only after Step 1 passed (spec §5):

```powershell
gh repo view utkarshq/pocketpal-loyal --json nameWithOwner,isArchived,visibility
gh repo archive utkarshq/pocketpal-loyal --yes
gh repo view utkarshq/pocketpal-loyal --json isArchived --jq .isArchived
gh release view v1.25.1-loyal.2 --repo utkarshq/pocketpal-loyal --json tagName,assets --jq '{tagName, assets: [.assets[].name]}'
```

Expected: `isArchived` false before and `true` after; the old release and its assets stay listed. Leave the Copilot worktree untouched.

- [ ] **Step 4: Prepare the upstream App Check branch**

```powershell
git fetch origin
git status --porcelain
git switch -c upstream/app-check-without-firebase origin/main
$diff = Join-Path $env:TEMP 'opencode\app-check-hook.diff'
git diff --output=$diff origin/main origin/app -- android/app/src/main/java/com/pocketpalai/MainApplication.kt
git apply --check $diff
git apply $diff
git diff --stat
corepack yarn lint
corepack yarn typecheck
corepack yarn test
git add android/app/src/main/java/com/pocketpalai/MainApplication.kt
git commit -m "fix(android): skip App Check when the default Firebase app is missing"
git push -u origin upstream/app-check-without-firebase
git rev-parse HEAD origin/main
git switch --detach origin/app
```

Expected: `git status --porcelain` prints nothing (stop if it does); `1 file changed, 7 insertions(+)`; lint, typecheck, and Jest pass, as the root `AGENTS.md` requires; the push creates the branch. The Kotlin compiled in Task 9 against the same dependencies. Do not open the pull request: the owner approves it first. Record both hashes for the handoff.

- [ ] **Step 5: Close-out branch with screenshots, handoff, and status**

```powershell
git fetch origin
if ($LASTEXITCODE -ne 0) { throw 'git fetch failed' }
git switch -c feature/PA-FND-013-close-out refs/remotes/origin/app
if ($LASTEXITCODE -ne 0) { throw 'git switch failed: stop, nothing was copied' }
$shots = 'fork/docs/screenshots/v1.25.1-fork.1'
New-Item -ItemType Directory -Force $shots | Out-Null
$out = '<the passing attempt''s folder from Step 1>'
foreach ($name in 'launcher.png', 'app-info.png', 'notices-1.png', 'notices-2.png') { Copy-Item -LiteralPath (Join-Path $out $name) $shots -ErrorAction Stop }
Get-ChildItem $shots | Select-Object Name, Length
```

Expected: `app-info.png`, `launcher.png`, `notices-1.png`, `notices-2.png`.

Append to `fork/docs/device-testing.md`:

```markdown
## Release screenshots

`-Screenshots` captures the screens each release is checked against. `v1.25.1-fork.1`, on the API 36 emulator with the Pixel Tablet profile:

| Screen | File |
|---|---|
| Launcher label and icon | [launcher.png](screenshots/v1.25.1-fork.1/launcher.png) |
| App Info heading and attribution | [app-info.png](screenshots/v1.25.1-fork.1/app-info.png) |
| Fork notice | [notices-1.png](screenshots/v1.25.1-fork.1/notices-1.png) |
| PocketPal AI license | [notices-2.png](screenshots/v1.25.1-fork.1/notices-2.png) |
```

Write `fork/handoffs/active/PA-UP-001-app-check.md`, filling in the two hashes and the date from Step 4. Fill the two verification placeholders only from recorded results, quoting them: the control's crash line from the PA-FND-009 pull request body, and the cold starts and feedback result from Step 1's output. Where a result was inconclusive, say so; where none was recorded, delete the line instead of describing a check that did not run. Report the Jest result as it was on the branch: on Windows, 10 upstream suites fail for platform reasons, so write the actual result, and state any Linux comparison evidence separately and labeled as such, never as a result of the branch.

````markdown
# PA-UP-001: Offer the App Check hook to PocketPal AI

- **From and to:** the orchestrator to the owner, then to the session the owner asks to open the pull request.
- **State:** branch `upstream/app-check-without-firebase` holds commit `<commit>` on top of upstream `main` at `<main commit>`: the `MainApplication.kt` hook from `fork/DELTA.md`, 7 added lines. `corepack yarn lint` and `corepack yarn typecheck` passed on it on `<date>`. Jest: `<the actual result on the branch; Linux comparison evidence, if any, on its own line and labeled as comparison>`.
- **Next:**
  1. The owner reads the draft below and approves, edits, or declines it.
  2. Run `git fetch upstream` and compare `git rev-parse upstream/main` with `<main commit>`. If upstream `main` has moved, sync the fork's `main` ([steps 1–4](../../docs/maintaining.md#sync-with-upstream)), then run `git switch -c upstream/app-check-without-firebase-<yyyymmdd> origin/main` and `git cherry-pick <commit>`. Never force-push the existing branch.
  3. On the branch you will propose, the original or the new one, install again if `package.json` or `yarn.lock` changed, run the three checks again, and push. Then open the pull request with that branch's name: `gh pr create --repo a-ghorbani/pocketpal-ai --base main --head utkarshq:<branch> --title "<title>" --body-file <file with the draft body>`.
  4. After upstream merges it and the fork syncs, delete the `MainApplication.kt` row from `fork/DELTA.md` in the sync pull request, and delete this file.
- **Pass/fail contract:** the pull request is open in `a-ghorbani/pocketpal-ai` with the owner's approval. After the merge and the sync, `node fork/scripts/check-delta.mjs` passes with five hooks.
- **Blockers:** the owner's approval.

## Draft pull request

Title: `fix(android): skip App Check when the default Firebase app is missing`

```markdown
## Problem

`@react-native-firebase/app-check` needs the default Firebase app: the constructor of `ReactNativeFirebaseAppCheckModule` calls `FirebaseAppCheck.getInstance()`, and React Native creates the module at startup. A build without `google-services.json` has no default app; one example is a fork that sets the Google Services plugin's `missingGoogleServicesStrategy` to `IGNORE`. Such a build crashes at startup with `java.lang.IllegalStateException: Default FirebaseApp is not initialized in this process`.

## Change

`MainApplication.getPackages()` leaves out `ReactNativeFirebaseAppCheckPackage` when `FirebaseApp.getApps()` has no default app. Builds with `google-services.json` keep the package, because `FirebaseInitProvider` creates the default app before `Application.onCreate`. Without the package, the existing JS error handling applies instead of a crash: `initializeAppCheck()` throws because there is no default app, benchmark sharing and feedback show "App verification failed", and the model error and content report sheets show their error alerts.

## Verification

- `yarn lint` and `yarn typecheck` pass on this branch. Jest: <the actual result on the branch; any Linux comparison evidence stated separately and labeled as such>.
- The same lines ship in the PhoneAgent fork (https://github.com/utkarshq/phoneagent), which builds without `google-services.json`. On an Android 16 (API 36) emulator:
  - The fork's release build from before this change crashed at startup: `<crash line from the PA-FND-009 pull request>`.
  - With this change: <cold starts and feedback result from the release smoke test>.
- The benchmark and report paths were checked by reading the code, not on a device.
- Not tested: a build of this branch with a real `google-services.json`.
```
````

In `fork/STATUS.md`:

- Set PA-FND-012 and PA-FND-013 to `done`, with blockers `none`, and fill in the branch names.
- Keep the existing `PA-AGT-001` row (`done`, added by pull request #14). Add this row:

```markdown
| PA-UP-001 | Offer the App Check hook to PocketPal AI | Orchestrator | `upstream/app-check-without-firebase` | blocked | Owner approves opening the upstream pull request |
```

- Append:

```markdown
## Owner actions

Only the owner does these; agents never do.

| Action | When | How |
|---|---|---|
| Approve each `release` deployment | Every release | [Release](docs/maintaining.md#release) |
| Back up the release key, run the key backup drill on the backup, and retire the working copy | Now (WF-H1); the drill repeats before the first stable release | [Retire the working copy](docs/maintaining.md#retire-the-working-copy) |
| Choose the final name and icon | Before the first stable release | [Brand gate](docs/maintaining.md#brand-gate) |
| Approve, edit, or decline the upstream App Check pull request | Any time | [PA-UP-001](handoffs/active/PA-UP-001-app-check.md) |
| Test Loyal 6GB on the Galaxy Tab S9+ (sub-project D) | Next | [Galaxy Tab S9+](docs/device-testing.md#galaxy-tab-s9-loyal-6gb-owner) |
| Record a small-model baseline on the Pixel 10a (sub-project D) | Next | [Pixel 10a](docs/device-testing.md#pixel-10a-small-model-baseline-owner) |
| Export the chats and Pals that you want to keep, import your models into PhoneAgent, then uninstall PocketPal Loyal (`com.pocketpalai.loyal`) | After the Tab S9+ test passes | [Install a release](docs/device-testing.md#install-a-release-on-a-device) |
```

- [ ] **Step 6: Collect the exit-criteria evidence**

Run these and keep the output for the pull request body, one section per criterion of spec §7:

```powershell
# 1. Settings
gh api repos/utkarshq/phoneagent --jq '{default_branch, has_issues, has_wiki, has_projects, allow_merge_commit, allow_squash_merge, allow_rebase_merge}'
gh api repos/utkarshq/phoneagent/actions/permissions --jq '{enabled, allowed_actions}'
gh api repos/utkarshq/phoneagent/actions/permissions/workflow
foreach ($id in (gh api repos/utkarshq/phoneagent/rulesets --jq '.[].id')) {
  gh api repos/utkarshq/phoneagent/rulesets/$id --jq '{name, target, enforcement, include: .conditions.ref_name.include, bypass: [.bypass_actors[]?.actor_type], rules: [.rules[] | {type, merge: .parameters.allowed_merge_methods, checks: [.parameters.required_status_checks[]? | {context, integration_id}]}]}'
}
gh api repos/utkarshq/phoneagent/rules/branches/app --jq '[.[].type] | sort'
gh api repos/utkarshq/phoneagent/actions/workflows --jq '.workflows[] | [.path, .state] | @tsv'
gh label list --repo utkarshq/phoneagent --search upstream-sync
gh api repos/utkarshq/phoneagent/environments/release --jq '{can_admins_bypass, rules: [.protection_rules[] | {type, prevent_self_review, reviewers: [.reviewers[]? | {type, login: .reviewer.login}]}], deployment_branch_policy}'
gh api repos/utkarshq/phoneagent/environments/release/deployment-branch-policies --jq '.branch_policies[] | {name, type}'
gh secret list --env release --repo utkarshq/phoneagent
gh variable get RELEASE_CERT_SHA256 --repo utkarshq/phoneagent
# 3. CI: app, every merged task pull request at its head commit, and the release tag
git fetch origin --tags
git rev-parse origin/app
gh run list --repo utkarshq/phoneagent --workflow fork-checks.yml --branch app --event push --limit 1 --json conclusion,headSha
$targets = @((gh pr list --repo utkarshq/phoneagent --state merged --base app --limit 200 --json number,title,headRefOid | Out-String | ConvertFrom-Json) | Where-Object { $_.title -match '^PA-FND-\d{3}:' } | Sort-Object number | ForEach-Object { [pscustomobject]@{ Label = ('#{0} {1}' -f $_.number, $_.title.Substring(0, 10)); Sha = $_.headRefOid; Event = 'pull_request' } })
$targets += [pscustomobject]@{ Label = 'tag v1.25.1-fork.1'; Sha = (git rev-list -n 1 v1.25.1-fork.1); Event = 'push' }
foreach ($target in $targets) {
  foreach ($workflow in 'fork-checks.yml', 'fork-apk.yml') {
    $run = (gh run list --repo utkarshq/phoneagent --workflow $workflow --commit $target.Sha --event $target.Event --limit 1 --json databaseId,event,headSha,conclusion | Out-String | ConvertFrom-Json) | Select-Object -First 1
    if (-not $run) { '{0} {1} {2}: no {3} run' -f $target.Label, $target.Sha, $workflow, $target.Event; continue }
    $line = '{0} {1} {2}: run {3}, {4}, head {5}, {6}' -f $target.Label, $target.Sha, $workflow, $run.databaseId, $run.event, $run.headSha, $run.conclusion
    if ($workflow -eq 'fork-apk.yml') {
      $jobs = (gh run view $run.databaseId --repo utkarshq/phoneagent --json jobs | Out-String | ConvertFrom-Json).jobs
      $steps = @($jobs | Where-Object name -eq 'apk' | ForEach-Object { $_.steps } | Where-Object { $_.name -in 'Assemble the unsigned prodRelease APK', 'APK guard' } | ForEach-Object { '{0}={1}' -f $_.name, $_.conclusion })
      $artifacts = @(gh api "repos/utkarshq/phoneagent/actions/runs/$($run.databaseId)/artifacts" --jq '.artifacts[].name')
      $line += '; {0}; artifacts: {1}' -f ($steps -join ', '), ($artifacts -join ', ')
    }
    $line
  }
}
# 4. Prerelease
gh release view v1.25.1-fork.1 --repo utkarshq/phoneagent --json isPrerelease,assets --jq '{isPrerelease, assets: [.assets[].name]}'
# 6. Review records
powershell -NoProfile -File "$env:TEMP\opencode\check-review-records.ps1"
"review-record check exit code: $LASTEXITCODE"
# 7. Docs
'.github/README.md', 'fork/AGENTS.md', 'fork/STATUS.md', 'fork/CHANGELOG.md', 'fork/DELTA.md', 'fork/NOTICE.md', 'fork/docs/maintaining.md', 'fork/docs/building.md', 'fork/docs/device-testing.md', 'fork/docs/privacy.md' | ForEach-Object { '{0} {1}' -f (Test-Path $_), $_ }
(Get-ChildItem fork/docs/decisions -Filter '000*.md').Count
node fork/scripts/test.mjs
# 8. Archive
gh repo view utkarshq/pocketpal-loyal --json isArchived --jq .isArchived
```

Expected:

1. Default branch `app`, issues on, wiki and projects off, merge commits only; Actions enabled; `default_workflow_permissions` `read`. Three active rulesets, none with bypass actors: `app` on `refs/heads/app` with `deletion`, `non_fast_forward`, `pull_request` (merge `["merge"]`), and `required_status_checks` with `checks` and `apk`, both integration ID 15368; `main` on `refs/heads/main` with `deletion` and `non_fast_forward`; `release-tags`, target `tag`, on `refs/tags/v*` with `update`, `deletion`, and `non_fast_forward`. The effective rules on `app` are those four types. The four upstream workflows are not `active` and the three fork workflows are; the label exists. The environment has `can_admins_bypass` false, `required_reviewers` with `{"type":"User","login":"utkarshq"}` and `prevent_self_review` false, and `branch_policy`, with the tag policy `v*` alone; both secrets are listed; the variable is the fingerprint.
2. The spec §2 layout is in place, and the delta guard passes with six hooks; Step 7 runs the guard after the commit.
3. The last `checks` push run on `app` succeeded with `headSha` equal to `origin/app`. On every line, the printed head equals the target's SHA. Pull request targets use only `pull_request` runs, and the tag uses only `push` runs, so a manual run at the same commit never counts:
   - Every merged task pull request from PA-FND-003 on has a successful `fork-checks.yml` run at its head commit. From PA-FND-008 on, it also has a successful `fork-apk.yml` run at that same commit.
   - PA-FND-002 prints `no pull_request run` for both workflows, and PA-FND-003 through PA-FND-007 print it for `fork-apk.yml`, because those workflows did not exist yet.
   - The `fork-apk.yml` runs of PA-FND-008, PA-FND-009, PA-FND-010, and PA-FND-012 show `Assemble the unsigned prodRelease APK=success, APK guard=success` and the artifact `phoneagent-unsigned-apk`: the APK was built from source and guarded, not skipped.
   - PA-FND-011 shows both steps `skipped` and no artifact, because all its files are on the skip list.
   - A follow-up pull request from PA-FND-014 on builds, with both steps `success` and the artifact, unless every file it changes is on the skip list.
   - The tag's `fork-apk.yml` run shows both steps `success` and both artifacts, `phoneagent-unsigned-apk` and `phoneagent-release-notes`. Its `fork-checks.yml` line is the successful `push` run of `app` at the tagged commit.
4. `isPrerelease` true, with the APK and `SHA256SUMS.txt`; Task 12 Step 11 checked the certificate.
5. Step 1's output, `device.txt`, Step 2's verdicts, and the screenshots.
6. Every merged task pull request prints `ok`, the last line is `Review records: all required blocks present and valid.`, and the exit code is `0`. Step 7 checks PA-FND-013's own record before its merge.
7. Every file `True`; `7` ADRs; the fork tests pass, including the links test.
8. `true`.

A criterion that does not hold stops the close-out: fix it through its own pull request, or report it to the owner when only the owner can fix it.

- [ ] **Step 7: Commit, pull request, review, and merge**

Before you publish anything, remove the local user name and every absolute local path from the Step 1 output and `device.txt`, and look at each screenshot for a user name or a path. The block below stops at the first failure and pushes last, after the proposed identities, the staged list, the redaction, and the resulting commit's author and committer are checked. Both searches cover the close-out files only; the screenshots and the pull request evidence get the separate manual review:

```powershell
node fork/scripts/test.mjs
if ($LASTEXITCODE -ne 0) { throw 'fork tests failed' }
$files = @('fork/STATUS.md', 'fork/docs/device-testing.md', 'fork/handoffs/active/PA-UP-001-app-check.md') + (@('launcher.png', 'app-info.png', 'notices-1.png', 'notices-2.png') | ForEach-Object { "fork/docs/screenshots/v1.25.1-fork.1/$_" })
$noreply = '<[^>]+@users\.noreply\.github\.com>'
$author = git var GIT_AUTHOR_IDENT
if ($LASTEXITCODE -ne 0) { throw 'git var GIT_AUTHOR_IDENT failed' }
$committer = git var GIT_COMMITTER_IDENT
if ($LASTEXITCODE -ne 0) { throw 'git var GIT_COMMITTER_IDENT failed' }
if (($author -notmatch $noreply) -or ($committer -notmatch $noreply)) { throw 'The author or committer address is not a GitHub noreply address' }
git add -- $files
if ($LASTEXITCODE -ne 0) { throw 'git add failed' }
$staged = @(git diff --cached --name-only --no-renames)
if ($LASTEXITCODE -ne 0) { throw 'git diff failed' }
if ((($staged | Sort-Object) -join "`n") -cne (($files | Sort-Object) -join "`n")) { throw "The staged files are not exactly the seven close-out files: $staged" }
git grep --cached -n -i -F -e $env:USERNAME -e $env:COMPUTERNAME -- $files
if ($LASTEXITCODE -ne 1) { throw 'A staged file names the user or the machine, or git grep failed' }
git grep --cached -n -E '[A-Za-z]:\\+Users' -- $files
if ($LASTEXITCODE -ne 1) { throw 'A staged file holds an absolute local path, or git grep failed' }
git commit -m "docs(fork): record the first prerelease, owner actions, and the upstream App Check handoff"
if ($LASTEXITCODE -ne 0) { throw 'git commit failed' }
$idents = git log -1 --format='%ae%n%ce'
if ($LASTEXITCODE -ne 0) { throw 'git log failed' }
$bad = @($idents | Where-Object { $_ -notmatch '@users\.noreply\.github\.com$' })
if (@($idents).Count -ne 2 -or $bad.Count -gt 0) { throw 'The commit''s author or committer address is not a GitHub noreply address: amend it before anything is pushed' }
node fork/scripts/check-delta.mjs
if ($LASTEXITCODE -ne 0) { throw 'the delta guard failed' }
git push -u origin HEAD
if ($LASTEXITCODE -ne 0) { throw 'git push failed' }
```

Open the pull request with the Step 6 evidence, the Step 1 output and `device.txt` as redacted, the visual verdict table, and the screenshots embedded from `https://github.com/utkarshq/phoneagent/blob/<commit>/fork/docs/screenshots/v1.25.1-fork.1/<file>.png?raw=true`, and with a `Pending` block `Task 13`. `apk` skips its build, because every changed file is on the skip list. The GPT reviewer checks the evidence against spec §7 and reviews `git diff origin/app...<reviewed commit>`. Fix CRITICAL and HIGH findings, then record the review (execution protocol step 7) and run `powershell -NoProfile -File "$env:TEMP\opencode\check-review-records.ps1" -Number <number>`, whose exit code must be `0` and which must print `ok` for PA-FND-013. Only then merge with `gh pr merge <number> --repo utkarshq/phoneagent --merge --delete-branch`.

- [ ] **Step 8: Report to the owner**

Report: each exit criterion with its evidence link; the release URL and the certificate fingerprint; the upstream watch runs from Task 11; the owner actions from `fork/STATUS.md`; and the defaults chosen without the owner, such as the MIT statement for the fork's own files in `fork/NOTICE.md`.
