# Status

Work board for the Boron fork: one row per work ID. States: `todo`, `in progress`, `in review`, `done`, `blocked`. Update the row in the same pull request as the work.

| ID | Work | Owner (role) | Branch | State | Blockers |
|---|---|---|---|---|---|
| PA-FND-001 | Repository settings and rulesets | Orchestrator | none | done | none |
| PA-FND-002 | Coordination scaffolding | Builder: TS, Kotlin, tests | `feature/PA-FND-002-scaffolding` | done | none |
| PA-FND-003 | Fork tests, delta guard, `checks` workflow | Builder: TS, Kotlin, tests | `feature/PA-FND-003-checks` | done | none |
| PA-FND-004 | Brand data, overlays, brand guard | Builder: TS, Kotlin, tests | `feature/PA-FND-004-brand` | done | none |
| PA-FND-005 | Metro integration and bundle guard | Builder: TS, Kotlin, tests | `feature/PA-FND-005-metro` | done | none |
| PA-FND-006 | Fork patch and postinstall | Builder: Gradle, CI, shell | `feature/PA-FND-006-patch` | done | none |
| PA-FND-007 | Gradle overrides, version, launcher icon | Builder: Gradle, CI, shell | `feature/PA-FND-007-gradle` | done | none |
| PA-FND-008 | `apk` workflow and APK guard | Builder: Gradle, CI, shell | `feature/PA-FND-008-apk` | done | none |
| PA-FND-009 | App Check hook and services audit | Builder: TS, Kotlin, tests | `feature/PA-FND-009-app-check` | done | none |
| PA-FND-010 | Release guard and release jobs | Builder: Gradle, CI, shell | `feature/PA-FND-010-release` | done | none |
| PA-FND-011 | Upstream watch, docs, ADRs | Builder: TS, Kotlin, tests | `feature/PA-FND-011-docs` | done | none |
| PA-FND-012 | Signing key, release environment, first prerelease | Orchestrator | `feature/PA-FND-012-release-key` | done | none |
| PA-FND-013 | Emulator smoke test, archive, close-out | Orchestrator | `feature/PA-FND-013-close-out` | done | none |
| PA-FND-014 | Emulator smoke test fixes | Builder: Gradle, CI, shell | `feature/PA-FND-014-smoke-fixes` | done | none |
| PA-FND-015 | Hardening after the whole-branch review | Orchestrator | `feature/PA-FND-015-hardening` | done | none |
| PA-FND-016 | Hardening that needs the emulator, a JDK, or Gradle | Orchestrator | | todo | S5 and S6: owner actions 1 and 2 of PR #15, then the owner's decision on local builds. Owner action 3, an agent credential, was declined on 2026-12-29 |
| PA-UP-001 | Offer the App Check hook to PocketPal AI | Orchestrator | `upstream/app-check-without-firebase` | blocked | Owner approves opening the upstream pull request |
| PA-AGT-001 | PRD for sub-project B, the phone agent | Orchestrator | `feature/PA-AGT-001-prd` | done | none |
| PA-FND-018 | Rename the app to Boron | Builder: Gradle, CI, shell | `feature/PA-FND-018-boron-rename` | in review | none |

## Owner actions

Only the owner does or decides these.

| Action | When | How |
|---|---|---|
| Approve each `release` deployment | Every release | [Release](docs/maintaining.md#release) |
| Back up the release key, run the key backup drill on the backup, then delete the working copy | Now; the drill repeats before the first stable release | [Retire the working copy](docs/maintaining.md#retire-the-working-copy) |
| Choose the final icon | Before the first stable release | [Brand gate](docs/maintaining.md#brand-gate) |
| Approve, edit, or decline the upstream App Check pull request | Any time | [PA-UP-001](handoffs/active/PA-UP-001-app-check.md) |
| Answer the open questions of the phone agent PRD | Before the phone agent's first build | [PRD 7.4](docs/prd/PRD-phone-agent.md#74-assumptions-and-open-questions) |
| Test Loyal 6GB on the Galaxy Tab S9+ (sub-project D) | Next | [Galaxy Tab S9+](docs/device-testing.md#galaxy-tab-s9-loyal-6gb-owner) |
| Record a small-model baseline on the Pixel 10a (sub-project D) | Next | [Pixel 10a](docs/device-testing.md#pixel-10a-small-model-baseline-owner) |
| Save what you want to keep from PocketPal Loyal: export chats as JSON, save attached images separately, export each Pal on its own, and check every file. Then import your models into Boron and uninstall PocketPal Loyal (`com.pocketpalai.loyal`) | After the Tab S9+ test passes | [Install a release](docs/device-testing.md#install-a-release-on-a-device) |
