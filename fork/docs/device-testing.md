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
