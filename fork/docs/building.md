# Building PhoneAgent

CI builds every release from source (`.github/workflows/fork-apk.yml`). Build locally to debug, or to check a change before you push it.

## Requirements

- Node 22.21.0 (the version in `.nvmrc`, which CI uses) with Corepack. Run Yarn as `corepack yarn`.
- JDK 17 and Python 3.
- Android SDK with Platforms 35 and 37, Build Tools 36.0.0 and 37.0.0, NDK 27.3.13750724, CMake 3.22.1, and Platform-Tools. Set `ANDROID_HOME` to the SDK folder.
- The `upstream` remote, which the sync procedure needs. The delta guard compares with `refs/remotes/origin/main` by default, so it needs `origin` fetched, not `upstream`:

  ```bash
  git remote add upstream https://github.com/a-ghorbani/pocketpal-ai.git
  ```

- On Windows: Git Bash, and a short checkout path, because Ninja fails on long paths.

## Windows setup

Run this in each PowerShell session, with your own paths:

```powershell
$bash = '<Git folder>\bin\bash.exe'
$env:FORK_TEST_BASH = $bash
$env:JAVA_HOME = '<JDK 17 folder>'
$env:Path = "$env:JAVA_HOME\bin;$env:Path"
$env:SHELLOPTS = 'igncr'
$env:HUSKY = '0'
$env:RNLLAMA_SKIP_POSTINSTALL = '1'
```

- `FORK_TEST_BASH` tells the fork tests which Bash to use for the APK scripts, the release job's signing step, and the upstream watch's script. Without it, those tests are skipped, and `node fork/scripts/test.mjs` reports them as skipped.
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

From the repository root, remove what an earlier build left, build, and stop if Gradle fails. The removal comes first, because a failed build must not leave an older APK at the path that the APK guard reads, and because an earlier debug build can leave Hexagon DSP assets that a release build would package:

```powershell
$hexagon = 'android/app/src/main/assets/ggml-hexagon'
if (Test-Path -LiteralPath $hexagon) { Remove-Item -LiteralPath $hexagon -Recurse -Force -ErrorAction Stop }
if (Test-Path -LiteralPath $hexagon) { throw "$hexagon is still there" }
$apk = 'android/app/build/outputs/apk/prod/release/app-prod-release-unsigned.apk'
if (Test-Path -LiteralPath $apk) { Remove-Item -LiteralPath $apk -ErrorAction Stop }
Push-Location android
.\gradlew.bat --no-daemon -PrnllamaBuildFromSource=true -PreactNativeArchitectures=arm64-v8a "-PrnllamaVariants=rnllama,rnllama_v8_2_dotprod" "-Pandroid.builder.sdkDownload=false" -x :app:syncRNLlamaHtpAssets :app:assembleProdRelease
$code = $LASTEXITCODE
Pop-Location
if ($code -ne 0) { throw "Gradle failed with exit code $code; do not check an older APK" }
```

The result is `android/app/build/outputs/apk/prod/release/app-prod-release-unsigned.apk`. Gradle prints upstream's warning about the debug keystore, because upstream's Gradle file points the release build at it. The APK is unsigned all the same, because the fork's override removes the signing configuration, and the APK guard below proves it. It is unsigned on purpose, because only the `release` job signs. To install it on an emulator or device, sign a copy with a throwaway key ([device-testing.md](device-testing.md#sign-a-ci-artifact-for-testing)).

`prodRelease` builds fail unless `-PrnllamaBuildFromSource=true` and `-PreactNativeArchitectures=arm64-v8a` are on the command line, because prebuilt `llama.rn` libraries lack the Loyal patch. `-x :app:syncRNLlamaHtpAssets` leaves out Hexagon DSP assets that fork builds do not ship.

Check the APK with the APK guard; `node fork/scripts/version.mjs` prints the expected versionName and versionCode:

```powershell
& $bash fork/scripts/verify-apk.sh --apk $apk --version-name <versionName> --version-code <versionCode>
if ($LASTEXITCODE -ne 0) { throw 'the APK guard failed' }
```
## Debug build

Start Metro with `corepack yarn start`. In a second session, with a device or emulator connected:

```powershell
corepack yarn android --appId io.github.utkarshq.phoneagent --extra-params "-PrnllamaBuildFromSource=true -PreactNativeArchitectures=arm64-v8a -x :app:syncRNLlamaHtpAssets"
```

The React Native CLI reads the application ID from upstream's Gradle file, so fork debug runs need `--appId`. `--extra-params` builds `llama.rn` from source with the Loyal patch, and passes `-x :app:syncRNLlamaHtpAssets` to Gradle so that the build does not copy Hexagon DSP assets, which fork builds do not ship. The CLI splits the value at spaces and appends each part to its Gradle arguments.

A debug build without that flag copies the Hexagon DSP assets into `android/app/src/main/assets/ggml-hexagon`, where a later release build packages them. Before a local release build, `android/app/src/main/assets/ggml-hexagon` must not exist; the Release APK steps above check it and delete the folder if an earlier debug build left it.

Metro writes the brand overlays (`fork/brand/`) when it starts. After you change a file under `fork/brand/`, stop Metro and start it again.

## Check the release JS bundle

Use a new folder for every attempt, and check the exit code between the two commands:

```powershell
$out = Join-Path $env:TEMP "phoneagent-bundle-$(Get-Date -Format yyyyMMdd-HHmmss)"
New-Item -ItemType Directory -Path "$out\assets" -ErrorAction Stop | Out-Null
node node_modules/react-native/cli.js bundle --platform android --dev false --minify false --entry-file index.js --bundle-output "$out\index.android.bundle" --assets-dest "$out\assets" --reset-cache
if ($LASTEXITCODE -ne 0) { throw 'the bundle command failed' }
node fork/scripts/check-bundle.mjs "$out\index.android.bundle"
if ($LASTEXITCODE -ne 0) { throw 'the bundle guard failed' }
```

Delete the folder when you finish.

## Before a pull request

Run what CI's `checks` job runs, in its order:

1. `corepack yarn install --frozen-lockfile --non-interactive`, or the Windows install above.
2. `node fork/scripts/postinstall.mjs`, which must pass when you run it again.
3. `corepack yarn lint`
4. `corepack yarn typecheck`
5. `corepack yarn test --ci`
6. `node fork/scripts/test.mjs`
7. `node fork/scripts/check-delta.mjs`, after you commit. It compares your commits with `refs/remotes/origin/main`, so fetch `origin` first.
8. `node fork/scripts/check-brand.mjs`
9. The release JS bundle and its guard, as in "Check the release JS bundle" above.

On Windows, 10 of upstream's Jest suites fail for platform reasons. Compare the failing suites with `app` on the same PC, or rely on CI for step 5.