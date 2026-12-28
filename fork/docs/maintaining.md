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
