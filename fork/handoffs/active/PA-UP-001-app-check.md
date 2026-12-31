# PA-UP-001: Offer the App Check hook to PocketPal AI

- **From and to:** the orchestrator to the owner, then to the session the owner asks to open the pull request.
- **State:** branch `upstream/app-check-without-firebase` holds commit `cb0af339d24ffdfd979c52e601c62d6d3ec6593d` on top of upstream `main` at `ae0e943826e4fb50248a78fab2707c66bf660ac5`: the `MainApplication.kt` hook from `fork/DELTA.md`, 7 added lines. `corepack yarn lint` and `corepack yarn typecheck` passed on it on 2026-12-29. Jest on the branch, on Windows: `Test Suites: 10 failed, 466 passed, 476 total` and `Tests: 147 failed, 2 skipped, 10614 passed, 10763 total`. The same 10 suites fail the same way on `app` on the same PC, for Windows reasons in upstream test code: symbolic links, backslash paths, Bash-based iOS script tests, and one test-worker crash. Two suites read `MainApplication.kt` as source text, for native-initialization and naming checks; neither exercises the App Check hook. `scripts/__tests__/hexagon-hostbuf-env.test.ts` passed on the branch, and `scripts/__tests__/ggml-vendor-names.test.js` is one of the 10, failing on a Windows path in another file.
  - Comparison on Linux, not a result of this branch: the fork's CI passed all 476 suites on `app` at `055581d0` ([run 52515615619](https://github.com/utkarshq/phoneagent/actions/runs/52515615619)), and upstream's `CI Pipeline` passed at `ae0e9438` ([run 51086426208](https://github.com/a-ghorbani/pocketpal-ai/actions/runs/51086426208)).
- **Rules for the session that continues this:**
  - The owner's approval of the draft allows opening this one upstream pull request. It grants nothing else: no other use of the owner's GitHub login, and no exception to the fork's rules.
  - An `upstream/*` branch has no `fork/` folder. Read `fork/AGENTS.md` and `fork/docs/maintaining.md` in a checkout of `refs/remotes/origin/app`, and follow them.
  - While the build pause in [Retire the working copy](../../docs/maintaining.md#retire-the-working-copy) holds, run no install on the development PC. Sync steps 2 and 4 are the owner's.
- **Next:**
  1. The owner reads the draft below and approves, edits, or declines it.
  2. Run `git fetch upstream` and compare `git rev-parse refs/remotes/upstream/main` with `ae0e943826e4fb50248a78fab2707c66bf660ac5`. If upstream `main` has moved (it was at `596dd90a` on 2026-12-29), sync the fork's `main` ([steps 1–4](../../docs/maintaining.md#sync-with-upstream)), then run `git switch --no-track -c upstream/app-check-without-firebase-<yyyymmdd> refs/remotes/origin/main` and `git cherry-pick cb0af339d24ffdfd979c52e601c62d6d3ec6593d`. Never force-push the existing branch.
  3. On the branch you will propose, the original or the new one:
     - If its `package.json` or `yarn.lock` differs from those of the checkout whose `node_modules` you would use, install and run the checks on another Windows account, a VM, or Linux, never on the development PC while the build pause holds. Otherwise switch that checkout to the branch and run them there with the installed tools.
     - `corepack yarn lint`, `corepack yarn typecheck`, and `corepack yarn test` must all pass on the proposed commit, as the root `AGENTS.md` requires. On the development PC, 10 upstream suites fail for Windows reasons (see State), so run Jest on Linux, such as another machine or a VM, and report that run. A Windows run is diagnostic only.
     - In the draft, replace the base commit and every result under Verification with those of the proposed branch.
     - Push with `git push -u origin <branch>`, naming the branch.
     - Open the pull request with that branch's name: `gh pr create --repo a-ghorbani/pocketpal-ai --base main --head utkarshq:<branch> --title "<title>" --body-file <file with the draft body>`.
  4. After upstream merges it and the fork syncs, in the sync pull request:
     - delete the App Check part of the `MainApplication.kt` row in `fork/DELTA.md`, and the row itself unless another fork change still hooks that file;
     - delete this file;
     - set PA-UP-001 to `done` in `fork/STATUS.md`, and remove its row from "Owner actions", which links here.
- **Pass/fail contract:** the pull request is open in `a-ghorbani/pocketpal-ai` with the owner's approval. After the merge and the sync, `node fork/scripts/check-delta.mjs` passes, with five hooks unless another fork change still hooks `MainApplication.kt`, and `node fork/scripts/test.mjs` passes.
- **Blockers:** the owner's approval.

## Draft pull request

Title: `fix(android): skip App Check when the default Firebase app is missing`

```markdown
## Problem

`@react-native-firebase/app-check` needs the default Firebase app: the constructor of `ReactNativeFirebaseAppCheckModule` calls `FirebaseAppCheck.getInstance()`, and React Native creates the module at startup. A build without `google-services.json` has no default app; one example is a fork that sets the Google Services plugin's `missingGoogleServicesStrategy` to `IGNORE`. Such a build crashes at startup with `java.lang.IllegalStateException: Default FirebaseApp is not initialized in this process`.

## Change

`MainApplication.getPackages()` leaves out `ReactNativeFirebaseAppCheckPackage` when `FirebaseApp.getApps()` has no default app. Builds with `google-services.json` keep the package, because `FirebaseInitProvider` creates the default app before `Application.onCreate`. Without the package, the existing JS error handling applies instead of a crash: `initializeAppCheck()` throws because there is no default app, so benchmark sharing and feedback, once their connection check passes, show "App verification failed", and the model error and content report sheets show their error alerts.

## Verification

- `yarn lint` and `yarn typecheck` pass on this branch. Jest on Windows: 10 of 476 suites fail for Windows reasons (symbolic links, backslash paths, Bash-based iOS script tests, and one test-worker crash), and the same 10 fail on the fork's `app` branch on that machine. Two suites read `MainApplication.kt` as source text, for native-initialization and naming checks; neither exercises the App Check hook. Comparison on Linux, not a run of this branch: the CI Pipeline passed on the base commit `ae0e9438`.
- The same lines ship in the PhoneAgent fork (https://github.com/utkarshq/phoneagent), which builds without `google-services.json`. On an Android 16 (API 36) emulator:
  - The fork's release build from before this change crashed at startup: `12-28 14:49:04.671  3504  3504 E AndroidRuntime: java.lang.IllegalStateException: Default FirebaseApp is not initialized in this process io.github.utkarshq.phoneagent. Make sure to call FirebaseApp.initializeApp(Context) first.`
  - With this change, the fork's first prerelease started twice with no network: `Passed: cold start 1 with no network` and `Passed: cold start 2 with no network`. The feedback check was inconclusive, because the emulator had no internet access: `Inconclusive: the emulator has no internet access, so the feedback form never reached App Check: No internet connection. Please connect to the internet and try again.`
- On the emulator, feedback stopped at its connection check. The App Check part of feedback and benchmark sharing, and the report sheets, were checked by reading the code, not on a device.
- Not tested: a build of this branch with a real `google-services.json`.
```
