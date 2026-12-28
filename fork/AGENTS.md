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
