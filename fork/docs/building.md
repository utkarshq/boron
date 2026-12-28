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
