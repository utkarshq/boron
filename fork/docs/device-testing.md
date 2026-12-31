# Device testing

## Emulator smoke test

`fork/scripts/emulator-smoke.ps1` proves that a signed APK installs, cold-starts twice with no network without a fatal log entry, and shows the Boron name. Run it on every APK before you release it, and after changes to `MainApplication.kt`, the Gradle files, the fork patch, or `fork/brand/`.

You need Windows PowerShell 5.1 or later, `ANDROID_HOME`, a JDK 17 in `JAVA_HOME`, and an AVD with the Android 16 (API 36) `google_apis` x86_64 image. These images run arm64-only apps through ARM translation, which is why release APKs use legacy JNI packaging. Create an AVD once:

```powershell
$avdmanager = Join-Path $env:ANDROID_HOME 'cmdline-tools\latest\bin\avdmanager.bat'
'no' | & $avdmanager create avd --name PhoneAgentApi36 --package 'system-images;android-36;google_apis;x86_64' --device pixel_tablet
```

### Sign a CI artifact for testing

CI uploads unsigned APKs as the artifact `phoneagent-unsigned-apk`, and Android refuses to install unsigned APKs. Sign a copy with a throwaway key, and use that key for nothing else. Every attempt gets a new folder and a new key alias, so nothing from an earlier attempt is reused. Every native command is followed by an exit-code check, and the `finally` removes the password variable even when a step fails:

```powershell
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$work = Join-Path $env:TEMP "phoneagent-test-$stamp"
New-Item -ItemType Directory -Path $work -ErrorAction Stop | Out-Null
$alias = "test-$stamp"
$env:PHONEAGENT_TEST_KEY_PASSWORD = 'throwaway-test-key'
try {
  gh run download <run ID> --repo utkarshq/boron -n phoneagent-unsigned-apk -D $work
  if ($LASTEXITCODE -ne 0) { throw 'gh run download failed' }
  $tools = Join-Path $env:ANDROID_HOME 'build-tools\37.0.0'
  & "$env:JAVA_HOME\bin\keytool.exe" -genkeypair -keystore "$work\test-key.p12" -storetype PKCS12 -alias $alias -keyalg RSA -keysize 2048 -validity 2 -dname CN=phoneagent-test -storepass:env PHONEAGENT_TEST_KEY_PASSWORD
  if ($LASTEXITCODE -ne 0) { throw 'keytool failed' }
  & "$tools\zipalign.exe" -P 16 -f 4 "$work\app-prod-release-unsigned.apk" "$work\aligned.apk"
  if ($LASTEXITCODE -ne 0) { throw 'zipalign failed' }
  & "$env:JAVA_HOME\bin\java.exe" -jar "$tools\lib\apksigner.jar" sign --ks "$work\test-key.p12" --ks-key-alias $alias --ks-pass env:PHONEAGENT_TEST_KEY_PASSWORD --out "$work\phoneagent-test.apk" "$work\aligned.apk"
  if ($LASTEXITCODE -ne 0) { throw 'apksigner sign failed' }
  "Signed copy: $work\phoneagent-test.apk"
} finally {
  Remove-Item Env:\PHONEAGENT_TEST_KEY_PASSWORD -ErrorAction SilentlyContinue
}
```

The folder stays after the attempt. Delete it when you finish; it holds the throwaway key.
APKs signed with different keys cannot replace each other, so the smoke test uninstalls the package first. That also deletes the app's data on the emulator.

### Run the smoke test

Before you run it: the APK, not `-Package`, decides which package gets installed. `-Package` (default `io.github.utkarshq.phoneagent`) names the package that the script uninstalls first, and then starts and checks, so it must be the package ID of the APK. The script does not compare the two. It deletes the named package's data on the emulator, so use only an emulator whose apps you can lose.

```powershell
powershell -NoProfile -File fork/scripts/emulator-smoke.ps1 -Apk <signed APK> -Avd PhoneAgentApi36 -OutDir <new folder for this attempt>
```

- First, the device check: the emulator on the port must run the AVD named by `-Avd` at API level `-ApiLevel` (default 36). Otherwise the script stops before it changes anything, and `device.txt` in `-OutDir` records what it found.
- Without switches: a fresh install, then two cold starts with airplane mode on and Wi-Fi and mobile data off. Before each start the script checks that Android reports no default network and that a ping fails. Each start must show `Welcome to Boron` on the first onboarding screen and leave nothing in the crash buffer. The log check looks for exactly `FATAL EXCEPTION`, `Default FirebaseApp is not initialized`, and `SoLoaderDSONotFoundError`; any other error in the log passes it.
- `-CheckServices`: restores the network settings as they were before the test, skips onboarding, opens the Pals screen, waits for its bottom action bar, and checks that the app keeps running. Last, it submits the feedback form on App Info and expects the App Check error from the services table in `fork/docs/maintaining.md`. After the other checks, it stops with "Inconclusive" if airplane mode was already on or the network intercepts TLS, so the app's connectivity check fails.
- `-Screenshots`: saves App Info in `app-info.png`, the top of the notices in `notices-1.png`, the PocketPal AI (MIT License) heading near the top in `notices-2.png`, and All Apps with the keyboard closed in `launcher.png`.
- `-ExpectStartupCrash <text>`: a negative control instead of the smoke test, for an APK that must not start. After the device check and a fresh install, the script starts the app once, waits 30 seconds, and saves the app's process ID (`control-pid.txt`) and the crash buffer (`control-crash.txt`). It passes only when the app is no longer running and a crash-buffer line contains the text, then uninstalls the APK. It changes no network setting and cannot be combined with `-CheckServices` or `-Screenshots`.

The script uses an emulator already listening on the port given by `-Port` (default 5554) and never shuts it down. Otherwise it starts the AVD on that port and shuts it down unless you pass `-KeepRunning`. It writes emulator output to `emulator.log` and `emulator-errors.log` without keeping the caller's output open. To go offline it changes only what is not already offline (airplane mode on, Wi-Fi and mobile data off) and restores those settings afterwards. It records the settings in `network-before.txt` and `network-after.txt`; a failed restore fails the run. Failures after the device check save `logcat-failure.txt` and `crash-failure.txt`. It writes logs, screen dumps, and screenshots to `-OutDir` (default: `phoneagent-smoke` in the temp folder). After an interrupted run, restore the settings by hand: use `adb shell cmd connectivity airplane-mode disable` if `airplane_mode_on` was `0`, `adb shell svc wifi enable` if `wifi_on` was `1` or `2`, and `adb shell svc data enable` if `mobile_data` was `1`.

Keep the PC awake during a run. A standby ends the boot wait with a timeout that does not name the cause.

Known limits until PA-FND-016: the script ignores every uninstall failure and allows a replacing install, it accepts any App Check message that starts with "App verification failed.", and the emulator keeps its logs locked for about 20 seconds after a shutdown. Until PA-FND-016 fixes them, apply these three controls:

1. Before a smoke test, start the emulator you test on yourself and check that `adb -s emulator-<port> emu avd name` prints that AVD's name on its first line. Then `adb -s emulator-<port> shell pm list packages <package>`, where `<package>` is the value you pass as `-Package` (by default `io.github.utkarshq.phoneagent`), must exit with code 0 and print no line equal to `package:<package>`. If it prints that line, uninstall it with `adb -s emulator-<port> uninstall <package>` and check again. If a command fails or the AVD's name differs, stop: never uninstall from an emulator that you did not start for the test.
2. With `-CheckServices`, accept the result only if the line `Passed: feedback fails gracefully:` ends with `App verification failed. Feedback submission is only available for official builds from Google Play Store.`
3. Give every attempt a new `-OutDir`, or wait 30 seconds after a run that shut the emulator down.

## Install a release on a device

1. Download the APK and `SHA256SUMS.txt` from the release, and check both as `.github/README.md` describes.
2. Install with `adb install boron-<version>-arm64-v8a.apk`, or open the file on the device. The first release, `v1.25.1-fork.1`, keeps its original filename, `phoneagent-1.25.1-fork.1-arm64-v8a.apk`.
3. Boron installs beside PocketPal AI and the old PocketPal Loyal build (`com.pocketpalai.loyal`); they share no models or chats. Keep the old app until Boron runs your models, and save your data (below) before you uninstall it.

Before you uninstall the old app, or Boron after a signature conflict, save what you want to keep, because uninstalling deletes the app's data:

- Chats: to restore chats later, use **Export current session** or **Export all sessions** in the chat menu under **Export/Import**. They write JSON files, which **Import sessions** accepts. Check that each file opens. **Export as Markdown** writes a readable transcript only: it replaces attachments with placeholders and cannot be imported. A JSON chat export keeps the addresses of attached images, not the images, so save the images you want to keep separately.
- Pals: do not rely on "Export all pals", because in this version its file holds no Pal data. Export each Pal on its own and check that each file holds the Pal's settings. When you move from the old app, you can also import the files into Boron and check the Pals there before you uninstall.

If Android reports a signature conflict, the installed `io.github.utkarshq.phoneagent` was signed with another key than the APK you are installing. Save your data as above before you uninstall it.

## Galaxy Tab S9+: Loyal 6GB (owner)

Sub-project D: Loyal inference on the device the fork targets.

1. Install the latest release.
2. Import the Loyal 6GB GGUF from [LoyalAI/loyal-6gb at commit 5a1e0aad](https://huggingface.co/LoyalAI/loyal-6gb/tree/5a1e0aadca6e25468146e0ef18e1f191102de693) through **Models → Add Local Model**. The app copies the file into its own storage, so you need free space for a second copy.
3. Start with CPU, zero GPU layers, and a context of 512.
4. Clear the device's crash buffer with `adb logcat -b crash -c`. Then load the model and send three prompts: a greeting, a short factual question, and a request for a 150-word story.
5. Pass: the model loads, each reply is coherent text, and the app does not crash. Repeated tokens or gibberish suggest the runtime patch is missing; check that the release's `apk` job printed `APK guard passed`.
6. Record in an issue: device, Android version, Boron version, GGUF file name and size, load time, the generation speed the app shows for each reply, and any memory warning.

After a crash, collect the log in one PowerShell window as below. The crash buffer holds the crashes of every app on the device, so never attach the whole buffer to an issue, and never save it inside the repository or a synced folder.

1. Save the buffer to a temporary file with a name that is new for every collection: `$log = Join-Path $env:TEMP "phoneagent-crash-$([guid]::NewGuid()).txt"; adb logcat -d -b crash | Out-File -Encoding utf8 $log`.
2. Open the file and keep only Boron's entries, those that name `io.github.utkarshq.phoneagent`. A Java crash shows `Process: io.github.utkarshq.phoneagent` under `FATAL EXCEPTION`, and a native crash shows `>>> io.github.utkarshq.phoneagent <<<`. If you find no such entry, attach no log.
3. Remove anything personal, and paste only that excerpt into the issue.
4. Delete the file: `Remove-Item -LiteralPath $log`. Do this even when you stop part-way, so that the crash buffer does not stay in the temp folder.

## Pixel 10a: small-model baseline (owner)

A reference point for later runtime work (sub-project C).

1. Install the latest release.
2. In the app, download a 1–2 billion parameter model in Q4_K_M from Hugging Face. Use the same file for every later comparison.
3. Clear the device's crash buffer with `adb logcat -b crash -c`. Then keep the app's default settings and send the three prompts above.
4. Record the same values as for the Tab S9+. After a crash, collect the log as the Tab S9+ section describes.

## Release screenshots

`-Screenshots` captures the screens each release is checked against. `v1.25.1-fork.1`, on the API 36 emulator with the Pixel Tablet profile:

| Screen | File |
|---|---|
| Launcher label and icon | [launcher.png](screenshots/v1.25.1-fork.1/launcher.png) |
| App Info heading and attribution | [app-info.png](screenshots/v1.25.1-fork.1/app-info.png) |
| Fork notice | [notices-1.png](screenshots/v1.25.1-fork.1/notices-1.png) |
| PocketPal AI license | [notices-2.png](screenshots/v1.25.1-fork.1/notices-2.png) |
