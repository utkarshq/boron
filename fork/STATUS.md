# Status

Work board for the PhoneAgent fork: one row per work ID. States: `todo`, `in progress`, `in review`, `done`, `blocked`. Update the row in the same pull request as the work.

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
| PA-FND-012 | Signing key, release environment, first prerelease | Orchestrator | `feature/PA-FND-012-release-key` | in progress | Owner approves the `release` deployment of `v1.25.1-fork.1` |
| PA-FND-013 | Emulator smoke test, archive, close-out | Orchestrator | | todo | |
| PA-FND-014 | Emulator smoke test fixes | Builder: Gradle, CI, shell | `feature/PA-FND-014-smoke-fixes` | done | none |
| PA-FND-015 | Hardening after the whole-branch review | Orchestrator | `feature/PA-FND-015-hardening` | done | none |
| PA-FND-016 | Hardening that needs the emulator, a JDK, or Gradle | Orchestrator | | todo | Owner action 3 of PR #15 (agent credential); S5 and S6 also owner actions 1 and 2 |
| PA-AGT-001 | PRD for sub-project B, the phone agent | Orchestrator | `feature/PA-AGT-001-prd` | done | none |
