<#
.SYNOPSIS
Smoke-tests a signed PhoneAgent APK on an Android emulator.

.DESCRIPTION
Refuses to touch a device that is not the named AVD at the expected API level. Installs the APK
fresh and cold-starts it twice with every network off (airplane mode, Wi-Fi, and mobile data,
checked before each start). Fails on a fatal log entry, a crash-buffer entry, or a missing
"Welcome to <display name>" onboarding title. -CheckServices checks Pals first, then feedback last.
Feedback is Inconclusive after the other checks if airplane mode was already on or the network
intercepts TLS and the app's connectivity check fails. -Screenshots saves App Info in app-info.png, the top of
the notices in notices-1.png, the PocketPal AI (MIT License) heading near the top in notices-2.png,
and All Apps with the keyboard closed in launcher.png. -ExpectStartupCrash runs a negative control
instead: it starts the app once and passes only when the app has died 30 seconds later with a
crash-buffer line that contains the given text.

The script uses an emulator already listening on the port and never shuts it down. It shuts down
one it started unless -KeepRunning is set. Its output does not keep the caller's output open.
Emulator output goes to emulator.log and emulator-errors.log. Network settings go to
network-before.txt and network-after.txt; a failed restore fails the run. Failures after the device
check save logcat-failure.txt and crash-failure.txt. After an interrupted run, restore settings by
hand: use adb shell cmd connectivity airplane-mode disable if airplane_mode_on was 0, adb shell
svc wifi enable if wifi_on was 1 or 2, and adb shell svc data enable if mobile_data was 1.
See fork/docs/device-testing.md.

.EXAMPLE
powershell -NoProfile -File fork/scripts/emulator-smoke.ps1 -Apk phoneagent-test.apk -Avd PhoneAgentApi36 -CheckServices
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)] [string] $Apk,
  [Parameter(Mandatory = $true)] [string] $Avd,
  [string] $OutDir = (Join-Path ([IO.Path]::GetTempPath()) 'phoneagent-smoke'),
  [string] $Package = 'io.github.utkarshq.phoneagent',
  [int] $Port = 5554,
  [int] $ApiLevel = 36,
  [switch] $CheckServices,
  [switch] $Screenshots,
  [string] $ExpectStartupCrash,
  [switch] $KeepRunning
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 3.0

if ($ExpectStartupCrash -and ($CheckServices -or $Screenshots)) {
  throw '-ExpectStartupCrash runs alone; leave out -CheckServices and -Screenshots.'
}
if (-not $env:ANDROID_HOME) { throw 'Set ANDROID_HOME to the Android SDK folder.' }
if (-not (Test-Path -LiteralPath $Apk -PathType Leaf)) { throw "APK not found: $Apk" }
$Apk = (Resolve-Path -LiteralPath $Apk).Path
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$OutDir = (Resolve-Path -LiteralPath $OutDir).Path

$adb = Join-Path $env:ANDROID_HOME 'platform-tools\adb.exe'
$emulator = Join-Path $env:ANDROID_HOME 'emulator\emulator.exe'
$brandFile = Join-Path $PSScriptRoot '..\brand\brand.json'
$displayName = (Get-Content -Raw -Encoding UTF8 -LiteralPath $brandFile | ConvertFrom-Json).displayName
$activity = "$Package/com.pocketpal.MainActivity"
$env:ANDROID_SERIAL = "emulator-$Port"
$script:screenSize = $null
$startedEmulator = $false
$emulatorProcess = $null
$networkBefore = $null
$deviceChecked = $false
$runFailed = $false
$script:uiStep = ''

function Invoke-Adb {
  param([string[]] $Arguments, [switch] $AllowFailure)
  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $output = @(& $adb @Arguments 2>&1 | ForEach-Object { "$_" })
    $code = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $previous
  }
  if ($code -ne 0 -and -not $AllowFailure) {
    throw "adb $($Arguments -join ' ') failed with exit code ${code}: $($output -join ' ')"
  }
  return $output
}

function Wait-Until {
  param([scriptblock] $Condition, [int] $TimeoutSeconds, [string] $Message)
  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  while ($true) {
    if ($startedEmulator -and $emulatorProcess.HasExited) {
      throw "The emulator exited with code $($emulatorProcess.ExitCode) before it finished booting; see $OutDir\emulator.log and $OutDir\emulator-errors.log"
    }
    if (& $Condition) { return }
    if ((Get-Date) -gt $deadline) { throw $Message }
    Start-Sleep -Seconds 3
  }
}

function Get-UiNodes {
  $local = Join-Path $OutDir 'ui.xml'
  Remove-Item -LiteralPath $local -ErrorAction SilentlyContinue
  Invoke-Adb @('shell', 'rm', '-f', '/sdcard/phoneagent-ui.xml') -AllowFailure | Out-Null
  Invoke-Adb @('shell', 'uiautomator', 'dump', '/sdcard/phoneagent-ui.xml') -AllowFailure | Out-Null
  Invoke-Adb @('pull', '/sdcard/phoneagent-ui.xml', $local) -AllowFailure | Out-Null
  if (-not (Test-Path -LiteralPath $local)) { return @() }
  try {
    return @(([xml](Get-Content -Raw -Encoding UTF8 -LiteralPath $local)).SelectNodes('//node'))
  } catch {
    return @()
  }
}

function Test-UiNode {
  param($Node, [string] $Match, [switch] $Contains)
  foreach ($name in 'resource-id', 'text', 'content-desc', 'hint') {
    $value = $Node.GetAttribute($name)
    if ($Contains) {
      if ($value.Contains($Match)) { return $true }
    } elseif ($value -ceq $Match) {
      return $true
    }
  }
  return $false
}

function Invoke-NodeTap {
  param($Node)
  $bounds = @([regex]::Matches($Node.GetAttribute('bounds'), '\d+') | ForEach-Object { [int]$_.Value })
  $x = [int](($bounds[0] + $bounds[2]) / 2)
  $y = [int](($bounds[1] + $bounds[3]) / 2)
  Invoke-Adb @('shell', 'input', 'tap', "$x", "$y") | Out-Null
  Start-Sleep -Seconds 2
}

function Close-PermissionPrompt {
  param($Nodes)
  $deny = $Nodes | Where-Object { $_.GetAttribute('resource-id') -like 'com.android.permissioncontroller:id/permission_deny*' } | Select-Object -First 1
  if ($null -eq $deny) { return $false }
  Invoke-NodeTap $deny
  return $true
}

function Invoke-Swipe {
  if ($null -eq $script:screenSize) {
    $text = (Invoke-Adb @('shell', 'wm', 'size')) -join ' '
    if ($text -notmatch '(\d+)x(\d+)') { throw "Cannot read the screen size from: $text" }
    $script:screenSize = @([int]$Matches[1], [int]$Matches[2])
  }
  $x = [int]($script:screenSize[0] / 2)
  $from = [int]($script:screenSize[1] * 0.75)
  $to = [int]($script:screenSize[1] * 0.35)
  Invoke-Adb @('shell', 'input', 'swipe', "$x", "$from", "$x", "$to", '400') | Out-Null
  Start-Sleep -Seconds 1
}

function Place-NoticesHeading {
  if ($null -eq $script:screenSize) {
    $text = (Invoke-Adb @('shell', 'wm', 'size')) -join ' '
    if ($text -notmatch '(\d+)x(\d+)') { throw "Cannot read the screen size from: $text" }
    $script:screenSize = @([int]$Matches[1], [int]$Matches[2])
  }
  $x = [int]($script:screenSize[0] / 2)
  for ($drags = 0; $drags -le 4; $drags++) {
    $nodes = @(Get-UiNodes)
    $heading = $nodes | Where-Object { $_.GetAttribute('text').Contains('# PocketPal AI (MIT License)') } | Select-Object -First 1
    $sheet = $nodes | Where-Object { $_.GetAttribute('resource-id') -ceq 'about-open-source-notices-sheet' } | Select-Object -First 1
    $headingBounds = '<missing>'
    $sheetBounds = '<missing>'
    if ($null -ne $heading) { $headingBounds = $heading.GetAttribute('bounds') }
    if ($null -ne $sheet) { $sheetBounds = $sheet.GetAttribute('bounds') }
    $h = @([regex]::Matches($headingBounds, '\d+') | ForEach-Object { [int]$_.Value })
    $s = @([regex]::Matches($sheetBounds, '\d+') | ForEach-Object { [int]$_.Value })
    if ($h.Count -ne 4 -or $s.Count -ne 4) { break }
    $height = $s[3] - $s[1]
    if ($h[1] -gt $s[1] -and $h[1] -le $s[1] + 0.15 * $height) { return }
    if ($drags -eq 4) { break }
    if ($h[1] -le $s[1]) {
      $distance = [int][Math]::Floor(0.25 * $height)
      $from = $s[1] + [int][Math]::Floor(0.2 * $height)
      $to = $from + $distance
    } else {
      $distance = [int][Math]::Min($h[1] - $s[1] - 24, [Math]::Floor(0.6 * $height))
      $from = $s[1] + [int][Math]::Floor(0.8 * $height)
      $to = $from - $distance
    }
    $duration = [int][Math]::Max(1500, 20 * $distance)
    Invoke-Adb @('shell', 'input', 'swipe', "$x", "$from", "$x", "$to", "$duration") | Out-Null
    Start-Sleep -Seconds 1
  }
  throw "notices: could not bring the PocketPal AI (MIT License) heading near the top of the sheet; heading $headingBounds, sheet $sheetBounds"
}

function Find-UiNode {
  param([string] $Match, [switch] $Contains, [switch] $Scroll, [switch] $Launcher, [int] $TimeoutSeconds = 45)
  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  $swipes = 0
  while ((Get-Date) -lt $deadline) {
    $nodes = @(Get-UiNodes)
    if (Close-PermissionPrompt $nodes) { continue }
    $node = $nodes | Where-Object {
      if ($Launcher) {
        $_.GetAttribute('text') -ceq $Match -and $_.GetAttribute('content-desc') -cin @('', $Match)
      } else {
        Test-UiNode $_ $Match -Contains:$Contains
      }
    } | Select-Object -First 1
    if ($null -ne $node) { return $node }
    if ($Scroll -and $swipes -lt 6) {
      Invoke-Swipe
      $swipes++
    } else {
      Start-Sleep -Seconds 2
    }
  }
  throw "$($script:uiStep): No screen element matched '$Match' within $TimeoutSeconds seconds. Last screen dump: $(Join-Path $OutDir 'ui.xml')"
}

function Invoke-UiTap {
  param([string] $Match, [switch] $Scroll)
  Invoke-NodeTap (Find-UiNode $Match -Scroll:$Scroll)
}

function Save-Screen {
  param([string] $Name)
  $file = Join-Path $OutDir "$Name.png"
  Invoke-Adb @('shell', 'screencap', '-p', '/sdcard/phoneagent-screen.png') | Out-Null
  Invoke-Adb @('pull', '/sdcard/phoneagent-screen.png', $file) | Out-Null
  Write-Host "Saved $file"
}

function Start-App {
  param([string] $Step)
  Invoke-Adb @('shell', 'am', 'force-stop', $Package) | Out-Null
  Invoke-Adb @('logcat', '-c') | Out-Null
  $result = Invoke-Adb @('shell', 'am', 'start', '-W', '-n', $activity)
  $result | ForEach-Object { Write-Host "  $_" }
  if (-not ($result -match '^Status: ok')) { throw "${Step}: am start did not report 'Status: ok'" }
}

function Assert-AppHealthy {
  param([string] $Step)
  $log = @(Invoke-Adb @('logcat', '-d'))
  [IO.File]::WriteAllLines((Join-Path $OutDir "logcat-$($Step -replace '\W+', '-').txt"), [string[]]$log)
  $appPid = "$(Invoke-Adb @('shell', 'pidof', $Package) -AllowFailure)".Trim()
  if (-not $appPid) { throw "${Step}: $Package is not running" }
  $fatal = @($log | Select-String -Pattern 'FATAL EXCEPTION|Default FirebaseApp is not initialized|SoLoaderDSONotFoundError')
  if ($fatal.Count -gt 0) { throw "${Step}: fatal log entries: $($fatal -join ' | ')" }
  $crash = @(Invoke-Adb @('logcat', '-d', '-b', 'crash') | Where-Object { $_.Trim() -and $_ -notmatch '^-+ beginning of' })
  if ($crash.Count -gt 0) { throw "${Step}: the crash log buffer has entries, starting with: $($crash[0])" }
}

function Get-GlobalSetting {
  param([string] $Name)
  $output = "$(Invoke-Adb @('shell', 'settings', 'get', 'global', $Name) -AllowFailure)".Trim()
  if ($LASTEXITCODE -ne 0 -or $output -cnotin '0', '1', '2', '3', 'null') { throw "Cannot read ${Name}: '$output'" }
  return $output
}

function Set-Offline {
  $before = @{
    airplane = (Get-GlobalSetting 'airplane_mode_on')
    wifi = (Get-GlobalSetting 'wifi_on')
    data = (Get-GlobalSetting 'mobile_data')
  }
  $snapshot = "airplane_mode_on=$($before.airplane) wifi_on=$($before.wifi) mobile_data=$($before.data)"
  [IO.File]::WriteAllText((Join-Path $OutDir 'network-before.txt'), "$snapshot`n")
  $script:networkBefore = $before
  Write-Host "Network settings before the test: $snapshot"
  if ($script:networkBefore.airplane -ne '1') {
    Invoke-Adb @('shell', 'cmd', 'connectivity', 'airplane-mode', 'enable') | Out-Null
  }
  # wifi_on: 1 enabled, 2 enabled in airplane mode, 0 and 3 disabled.
  if ($script:networkBefore.wifi -in '1', '2') { Invoke-Adb @('shell', 'svc', 'wifi', 'disable') -AllowFailure | Out-Null }
  if ($script:networkBefore.data -eq '1') { Invoke-Adb @('shell', 'svc', 'data', 'disable') -AllowFailure | Out-Null }
  Start-Sleep -Seconds 5
}

function Restore-Network {
  if ($null -eq $script:networkBefore) { return }
  $before = $script:networkBefore
  $script:networkBefore = $null
  if ($before.airplane -ne '1') {
    Invoke-Adb @('shell', 'cmd', 'connectivity', 'airplane-mode', 'disable') -AllowFailure | Out-Null
  }
  if ($before.wifi -in '1', '2') { Invoke-Adb @('shell', 'svc', 'wifi', 'enable') -AllowFailure | Out-Null }
  if ($before.data -eq '1') { Invoke-Adb @('shell', 'svc', 'data', 'enable') -AllowFailure | Out-Null }
  Start-Sleep -Seconds 5
  $snapshot = "airplane_mode_on=$($before.airplane) wifi_on=$($before.wifi) mobile_data=$($before.data)"
  $deadline = (Get-Date).AddSeconds(20)
  do {
    try { $airplane = Get-GlobalSetting 'airplane_mode_on' } catch { $airplane = 'unreadable' }
    try { $wifi = Get-GlobalSetting 'wifi_on' } catch { $wifi = 'unreadable' }
    try { $data = Get-GlobalSetting 'mobile_data' } catch { $data = 'unreadable' }
    $reading = "airplane_mode_on=$airplane wifi_on=$wifi mobile_data=$data"
    if ($reading -ceq $snapshot -or (Get-Date) -ge $deadline) { break }
    Start-Sleep -Seconds 2
  } while ($true)
  [IO.File]::WriteAllText((Join-Path $OutDir 'network-after.txt'), "$reading`n")
  if ($reading -ceq $snapshot) {
    Write-Host "Network settings restored: $reading"
  } else {
    $message = "Network settings were not restored: before $snapshot, now $reading. See fork/docs/device-testing.md."
    Write-Host $message
    throw $message
  }
}

function Assert-Offline {
  param([string] $Step)
  $default = "$(Invoke-Adb @('shell', 'dumpsys', 'connectivity') | Select-String -SimpleMatch 'Active default network:' | Select-Object -First 1)".Trim()
  $probe = (Invoke-Adb @('shell', 'ping', '-c', '1', '-W', '3', '8.8.8.8') -AllowFailure) -join ' '
  if ($default -ne 'Active default network: none' -or $probe -match 'bytes from') {
    throw "${Step}: the emulator still has a usable network ($default; ping: $probe)"
  }
  Write-Host "  ${Step}: $default; ping fails"
}

function Invoke-StartupCrashControl {
  Invoke-Adb @('shell', 'am', 'force-stop', $Package) | Out-Null
  Invoke-Adb @('logcat', '-b', 'all', '-c') | Out-Null
  Invoke-Adb @('shell', 'am', 'start', '-W', '-n', $activity) -AllowFailure | ForEach-Object { Write-Host "  $_" }
  Start-Sleep -Seconds 30
  $appPid = "$(Invoke-Adb @('shell', 'pidof', $Package) -AllowFailure)".Trim()
  [IO.File]::WriteAllText((Join-Path $OutDir 'control-pid.txt'), "pid=$appPid`n")
  $crash = @(Invoke-Adb @('logcat', '-d', '-b', 'crash'))
  [IO.File]::WriteAllLines((Join-Path $OutDir 'control-crash.txt'), [string[]]$crash)
  if ($appPid) {
    throw "Control: $Package is still running (pid $appPid), so it did not die at startup. See $OutDir\control-crash.txt"
  }
  $line = $crash | Where-Object { $_.Contains($ExpectStartupCrash) } | Select-Object -First 1
  if ($null -eq $line) {
    throw "Control: no crash-buffer line contains '$ExpectStartupCrash'. See $OutDir\control-crash.txt"
  }
  Write-Host "Passed: the app died at startup: $($line.Trim())"
  Invoke-Adb @('uninstall', $Package) -AllowFailure | Out-Null
}

try {
  $adbServer = Start-Process -FilePath $adb -ArgumentList 'start-server' -WindowStyle Hidden -PassThru
  [void]$adbServer.WaitForExit(30000)
  Invoke-Adb @('start-server') | Out-Null

  $portInUse = $false
  $client = New-Object System.Net.Sockets.TcpClient
  try {
    $portInUse = $client.ConnectAsync('127.0.0.1', $Port).Wait(2000) -and $client.Connected
  } catch {
    $portInUse = $false
  } finally {
    $client.Dispose()
  }
  if ($portInUse) {
    Write-Host "Using the emulator that already listens on port $Port"
    $connectMessage = "No device answered on $env:ANDROID_SERIAL within 5 minutes, although port $Port is in use"
    $bootMessage = "The emulator on $env:ANDROID_SERIAL did not finish booting within 10 minutes"
  } else {
    Write-Host "Starting AVD $Avd on port $Port"
    $emulatorArgs = '/d /s /c ""{0}" -avd "{1}" -port {2} -no-snapshot -no-boot-anim -no-audio > "{3}" 2> "{4}""' -f $emulator, $Avd, $Port, (Join-Path $OutDir 'emulator.log'), (Join-Path $OutDir 'emulator-errors.log')
    $emulatorProcess = Start-Process -FilePath $env:ComSpec -ArgumentList $emulatorArgs -WindowStyle Hidden -PassThru
    $startedEmulator = $true
    $connectMessage = "The emulator did not connect within 5 minutes; see $OutDir\emulator.log and $OutDir\emulator-errors.log"
    $bootMessage = "The emulator did not finish booting within 10 minutes; see $OutDir\emulator.log and $OutDir\emulator-errors.log"
  }
  Wait-Until { "$(Invoke-Adb @('get-state') -AllowFailure)".Trim() -eq 'device' } 300 $connectMessage
  Wait-Until { "$(Invoke-Adb @('shell', 'getprop', 'sys.boot_completed') -AllowFailure)".Trim() -eq '1' } 600 $bootMessage

  $avdName = "$(@(Invoke-Adb @('emu', 'avd', 'name')) | Where-Object { $_.Trim() -and $_.Trim() -ne 'OK' } | Select-Object -First 1)".Trim()
  $sdk = "$(Invoke-Adb @('shell', 'getprop', 'ro.build.version.sdk'))".Trim()
  [IO.File]::WriteAllText((Join-Path $OutDir 'device.txt'), "serial=$env:ANDROID_SERIAL avd=$avdName sdk=$sdk`n")
  if ($avdName -ne $Avd) { throw "$env:ANDROID_SERIAL runs AVD '$avdName', not '$Avd'. Nothing was changed on it." }
  if ($sdk -ne "$ApiLevel") { throw "$env:ANDROID_SERIAL runs API level $sdk, not $ApiLevel. Nothing was changed on it." }
  $deviceChecked = $true
  Write-Host "Device: $env:ANDROID_SERIAL, AVD $avdName, API level $sdk"

  Invoke-Adb @('uninstall', $Package) -AllowFailure | Out-Null
  $install = Invoke-Adb @('install', $Apk)
  if (-not ($install -match '^Success')) { throw "adb install did not report Success: $($install -join ' ')" }

  if ($ExpectStartupCrash) {
    Invoke-StartupCrashControl
    return
  }

  Set-Offline
  foreach ($run in 1, 2) {
    $step = "cold start $run"
    $script:uiStep = $step
    Assert-Offline $step
    Start-App $step
    Find-UiNode "Welcome to $displayName" -TimeoutSeconds 120 | Out-Null
    Start-Sleep -Seconds 10
    Assert-AppHealthy $step
    Write-Host "Passed: $step with no network"
  }

  if ($CheckServices -or $Screenshots) {
    Restore-Network
    $script:uiStep = 'skip onboarding'
    Start-App 'skip onboarding'
    Invoke-UiTap 'onboarding-skip'
    Find-UiNode 'Open drawer' | Out-Null
  }

  if ($Screenshots) {
    $script:uiStep = 'app info'
    Start-App 'app info'
    Invoke-UiTap 'Open drawer'
    Invoke-UiTap 'App Info'
    Find-UiNode $displayName | Out-Null
    Find-UiNode 'is an unofficial fork of PocketPal AI' -Contains | Out-Null
    Save-Screen 'app-info'
    $script:uiStep = 'notices'
    Invoke-UiTap 'about-open-source-notices' -Scroll
    Find-UiNode "# ${displayName}: unofficial fork notice" -Contains | Out-Null
    Save-Screen 'notices-1'
    Find-UiNode '# PocketPal AI (MIT License)' -Contains -Scroll | Out-Null
    Place-NoticesHeading
    Save-Screen 'notices-2'
    Assert-AppHealthy 'screenshots'
  }

  if ($CheckServices) {
    $script:uiStep = 'pals'
    Start-App 'pals'
    Invoke-UiTap 'Open drawer'
    Invoke-UiTap 'drawer-item-pals'
    Find-UiNode 'bottom-action-search' -TimeoutSeconds 60 | Out-Null
    Start-Sleep -Seconds 5
    Assert-AppHealthy 'pals'
    Write-Host 'Passed: the Pals screen opens without PalsHub configuration'
  }

  if ($Screenshots) {
    $script:uiStep = 'launcher'
    Invoke-Adb @('shell', 'input', 'keyevent', 'KEYCODE_HOME') | Out-Null
    Start-Sleep -Seconds 2
    Invoke-Adb @('shell', 'input', 'keyevent', 'KEYCODE_ALL_APPS') | Out-Null
    Start-Sleep -Seconds 2
    if (((Invoke-Adb @('shell', 'dumpsys', 'input_method')) -join "`n") -match 'mInputShown=true') {
      Invoke-Adb @('shell', 'input', 'keyevent', 'KEYCODE_BACK') | Out-Null
      Start-Sleep -Seconds 2
    }
    Find-UiNode $displayName -Scroll -Launcher | Out-Null
    if (((Invoke-Adb @('shell', 'dumpsys', 'input_method')) -join "`n") -match 'mInputShown=true') {
      throw 'launcher: the keyboard covers All Apps'
    }
    Save-Screen 'launcher'
  }

  if ($CheckServices) {
    $script:uiStep = 'feedback'
    Start-App 'feedback'
    Invoke-UiTap 'Open drawer'
    Invoke-UiTap 'App Info'
    Invoke-UiTap 'Sharing your thoughts' -Scroll
    Invoke-UiTap 'e.g., summarization, roleplay, etc.'
    Invoke-Adb @('shell', 'input', 'text', 'smoketest') | Out-Null
    if (((Invoke-Adb @('shell', 'dumpsys', 'input_method')) -join "`n") -match 'mInputShown=true') {
      Invoke-Adb @('shell', 'input', 'keyevent', 'KEYCODE_BACK') | Out-Null
      Start-Sleep -Seconds 1
    }
    Invoke-UiTap 'Submit Feedback' -Scroll
    $message = (Find-UiNode 'android:id/message' -TimeoutSeconds 60).GetAttribute('text')
    if ($message -like 'No internet connection*') {
      throw "Inconclusive: the emulator has no internet access, so the feedback form never reached App Check: $message"
    }
    if ($message -notlike 'App verification failed.*') { throw "Feedback showed '$message' instead of the App Check error" }
    Write-Host "Passed: feedback fails gracefully: $message"
  }

  Restore-Network
  Write-Host "Smoke test passed. Output: $OutDir"
} catch {
  $runFailed = $true
  if ($deviceChecked) {
    try {
      $logFile = Join-Path $OutDir 'logcat-failure.txt'
      $crashFile = Join-Path $OutDir 'crash-failure.txt'
      $log = @(Invoke-Adb @('logcat', '-d'))
      [IO.File]::WriteAllLines($logFile, [string[]]$log)
      $crash = @(Invoke-Adb @('logcat', '-d', '-b', 'crash'))
      [IO.File]::WriteAllLines($crashFile, [string[]]$crash)
      Write-Host "Saved the device log to $logFile and the crash buffer to $crashFile"
      $line = $crash | Where-Object { $_.Trim() -and $_ -notmatch '^-+ beginning of' } | Select-Object -First 1
      if ($null -ne $line) { Write-Host "Crash buffer: $line" }
    } catch {
      Write-Host "Could not save the failure logs: $($_.Exception.Message)"
    }
  }
  throw
} finally {
  try {
    Restore-Network
  } catch {
    if (-not $runFailed) { throw }
  } finally {
    if ($startedEmulator -and -not $KeepRunning -and -not $emulatorProcess.HasExited) {
      Write-Host 'Shutting down the emulator this script started'
      try { Invoke-Adb @('emu', 'kill') -AllowFailure | Out-Null } catch { }
      if (-not $emulatorProcess.WaitForExit(30000)) {
        $previous = $ErrorActionPreference
        $ErrorActionPreference = 'Continue'
        try { & taskkill.exe /PID $emulatorProcess.Id /T /F 2>&1 | Out-Null } catch { } finally { $ErrorActionPreference = $previous }
      }
    }
  }
}
