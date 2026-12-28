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
- `-CheckServices`: restores the network settings as they were before the test, skips onboarding, opens the Pals screen, waits for its bottom action bar, and checks that the app keeps running. Last, it submits the feedback form on App Info and expects the App Check error from the services table in `fork/docs/maintaining.md`. After the other checks, it stops with "Inconclusive" if airplane mode was already on or the network intercepts TLS, so the app's connectivity check fails.
- `-Screenshots`: saves App Info in `app-info.png`, the top of the notices in `notices-1.png`, the PocketPal AI (MIT License) heading near the top in `notices-2.png`, and All Apps with the keyboard closed in `launcher.png`.
- `-ExpectStartupCrash <text>`: a negative control instead of the smoke test, for an APK that must not start. After the device check and a fresh install, the script starts the app once, waits 30 seconds, and saves the app's process ID (`control-pid.txt`) and the crash buffer (`control-crash.txt`). It passes only when the app is no longer running and a crash-buffer line contains the text, then uninstalls the APK. It changes no network setting and cannot be combined with `-CheckServices` or `-Screenshots`.

The script uses an emulator already listening on port 5554 and never shuts it down. Otherwise it starts the AVD and shuts it down unless you pass `-KeepRunning`. It writes emulator output to `emulator.log` and `emulator-errors.log` without keeping the caller's output open. To go offline it changes only what is not already offline (airplane mode on, Wi-Fi and mobile data off) and restores those settings afterwards. It records the settings in `network-before.txt` and `network-after.txt`; a failed restore fails the run. Failures after the device check save `logcat-failure.txt` and `crash-failure.txt`. It writes logs, screen dumps, and screenshots to `-OutDir` (default: `phoneagent-smoke` in the temp folder). After an interrupted run, restore the settings by hand: use `adb shell cmd connectivity airplane-mode disable` if `airplane_mode_on` was `0`, `adb shell svc wifi enable` if `wifi_on` was `1` or `2`, and `adb shell svc data enable` if `mobile_data` was `1`.

## Install a release on a device

1. Download the APK and `SHA256SUMS.txt` from the release, and check both as `.github/README.md` describes.
2. Install with `adb install phoneagent-<version>-arm64-v8a.apk`, or open the file on the device.
3. PhoneAgent installs beside PocketPal AI and the old PocketPal Loyal build (`com.pocketpalai.loyal`); they share no models or chats. Keep the old app until PhoneAgent runs your models, then uninstall it.

If Android reports a signature conflict, the installed `io.github.utkarshq.phoneagent` was signed with another key than the APK you are installing. Before you uninstall it, export any chats you want to keep. Uninstalling deletes the app's data.

## Galaxy Tab S9+: Loyal 6GB (owner)

Sub-project D: Loyal inference on the device the fork targets.

1. Install the latest release.
2. Import the Loyal 6GB GGUF from [LoyalAI/loyal-6gb at commit 5a1e0aad](https://huggingface.co/LoyalAI/loyal-6gb/tree/5a1e0aadca6e25468146e0ef18e1f191102de693) through **Models → Add Local Model**. The app copies the file into its own storage, so you need free space for a second copy.
3. Start with CPU, zero GPU layers, and a context of 512.
4. Clear the device's crash buffer with `adb logcat -b crash -c`. Then load the model and send three prompts: a greeting, a short factual question, and a request for a 150-word story.
5. Pass: the model loads, each reply is coherent text, and the app does not crash. Repeated tokens or gibberish suggest the runtime patch is missing; check that the release's `apk` job printed `APK guard passed`.
6. Record in an issue: device, Android version, PhoneAgent version, GGUF file name and size, load time, the generation speed the app shows for each reply, and any memory warning.

After a crash, collect the log in one PowerShell window as below. The crash buffer holds the crashes of every app on the device, so never attach the whole buffer to an issue, and never save it inside the repository or a synced folder.

1. Save the buffer to a temporary file: `$log = Join-Path $env:TEMP 'phoneagent-crash.txt'; adb logcat -d -b crash | Out-File -Encoding utf8 $log`.
2. Open the file and keep only PhoneAgent's entries, those that name `io.github.utkarshq.phoneagent`. A Java crash shows `Process: io.github.utkarshq.phoneagent` under `FATAL EXCEPTION`, and a native crash shows `>>> io.github.utkarshq.phoneagent <<<`. If you find no such entry, attach no log.
3. Remove anything personal, and paste only that excerpt into the issue.
4. Delete the file: `Remove-Item $log`.

## Pixel 10a: small-model baseline (owner)

A reference point for later runtime work (sub-project C).

1. Install the latest release.
2. In the app, download a 1–2 billion parameter model in Q4_K_M from Hugging Face. Use the same file for every later comparison.
3. Clear the device's crash buffer with `adb logcat -b crash -c`. Then keep the app's default settings and send the three prompts above.
4. Record the same values as for the Tab S9+. After a crash, collect the log as the Tab S9+ section describes.
