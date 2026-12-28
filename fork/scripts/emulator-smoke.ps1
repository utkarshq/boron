<#
.SYNOPSIS
Smoke-tests a signed PhoneAgent APK on an Android emulator.

.DESCRIPTION
Refuses to touch a device that is not the named AVD at the expected API level. Installs the APK
fresh and cold-starts it twice with every network off (airplane mode, Wi-Fi, and mobile data,
checked before each start). Fails on a fatal log entry, a crash-buffer entry, or a missing
"Welcome to <display name>" onboarding title. -CheckServices also checks how upstream services fail
in fork builds; -Screenshots saves the screens that releases are checked against. -ExpectStartupCrash
runs a negative control instead: it starts the app once and passes only when the app has died 30
seconds later with a crash-buffer line that contains the given text. See fork/docs/device-testing.md.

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
$networkBefore = $null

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
  while (-not (& $Condition)) {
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

function Find-UiNode {
  param([string] $Match, [switch] $Contains, [switch] $Scroll, [int] $TimeoutSeconds = 45)
  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  $swipes = 0
  while ((Get-Date) -lt $deadline) {
    $nodes = @(Get-UiNodes)
    if (Close-PermissionPrompt $nodes) { continue }
    $node = $nodes | Where-Object { Test-UiNode $_ $Match -Contains:$Contains } | Select-Object -First 1
    if ($null -ne $node) { return $node }
    if ($Scroll -and $swipes -lt 6) {
      Invoke-Swipe
      $swipes++
    } else {
      Start-Sleep -Seconds 2
    }
  }
  throw "No screen element matched '$Match' within $TimeoutSeconds seconds. Last screen dump: $(Join-Path $OutDir 'ui.xml')"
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
  $appPid = "$(Invoke-Adb @('shell', 'pidof', $Package) -AllowFailure)".Trim()
  if (-not $appPid) { throw "${Step}: $Package is not running" }
  $log = @(Invoke-Adb @('logcat', '-d'))
  [IO.File]::WriteAllLines((Join-Path $OutDir "logcat-$($Step -replace '\W+', '-').txt"), [string[]]$log)
  $fatal = @($log | Select-String -Pattern 'FATAL EXCEPTION|Default FirebaseApp is not initialized|SoLoaderDSONotFoundError')
  if ($fatal.Count -gt 0) { throw "${Step}: fatal log entries: $($fatal -join ' | ')" }
  $crash = @(Invoke-Adb @('logcat', '-d', '-b', 'crash') | Where-Object { $_.Trim() -and $_ -notmatch '^-+ beginning of' })
  if ($crash.Count -gt 0) { throw "${Step}: the crash log buffer has entries, starting with: $($crash[0])" }
}

function Get-GlobalSetting {
  param([string] $Name)
  return "$(Invoke-Adb @('shell', 'settings', 'get', 'global', $Name) -AllowFailure)".Trim()
}

function Set-Offline {
  $script:networkBefore = @{
    airplane = (Get-GlobalSetting 'airplane_mode_on')
    wifi = (Get-GlobalSetting 'wifi_on')
    data = (Get-GlobalSetting 'mobile_data')
  }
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
  if ($script:networkBefore.airplane -ne '1') {
    Invoke-Adb @('shell', 'cmd', 'connectivity', 'airplane-mode', 'disable') -AllowFailure | Out-Null
  }
  if ($script:networkBefore.wifi -in '1', '2') { Invoke-Adb @('shell', 'svc', 'wifi', 'enable') -AllowFailure | Out-Null }
  if ($script:networkBefore.data -eq '1') { Invoke-Adb @('shell', 'svc', 'data', 'enable') -AllowFailure | Out-Null }
  $script:networkBefore = $null
  Start-Sleep -Seconds 5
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
  if ("$(Invoke-Adb @('get-state') -AllowFailure)".Trim() -ne 'device') {
    Write-Host "Starting AVD $Avd on port $Port"
    $emulatorArgs = @('-avd', $Avd, '-port', "$Port", '-no-snapshot', '-no-boot-anim', '-no-audio')
    Start-Process -FilePath $emulator -ArgumentList $emulatorArgs -RedirectStandardOutput (Join-Path $OutDir 'emulator.log') -RedirectStandardError (Join-Path $OutDir 'emulator-errors.log')
    $startedEmulator = $true
  }
  Wait-Until { "$(Invoke-Adb @('get-state') -AllowFailure)".Trim() -eq 'device' } 300 "The emulator did not connect within 5 minutes; see $OutDir\emulator.log"
  Wait-Until { "$(Invoke-Adb @('shell', 'getprop', 'sys.boot_completed') -AllowFailure)".Trim() -eq '1' } 600 'The emulator did not finish booting within 10 minutes'

  $avdName = "$(@(Invoke-Adb @('emu', 'avd', 'name')) | Where-Object { $_.Trim() -and $_.Trim() -ne 'OK' } | Select-Object -First 1)".Trim()
  $sdk = "$(Invoke-Adb @('shell', 'getprop', 'ro.build.version.sdk'))".Trim()
  [IO.File]::WriteAllText((Join-Path $OutDir 'device.txt'), "serial=$env:ANDROID_SERIAL avd=$avdName sdk=$sdk`n")
  if ($avdName -ne $Avd) { throw "$env:ANDROID_SERIAL runs AVD '$avdName', not '$Avd'. Nothing was changed on it." }
  if ($sdk -ne "$ApiLevel") { throw "$env:ANDROID_SERIAL runs API level $sdk, not $ApiLevel. Nothing was changed on it." }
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
    Assert-Offline $step
    Start-App $step
    Find-UiNode "Welcome to $displayName" -TimeoutSeconds 120 | Out-Null
    Start-Sleep -Seconds 10
    Assert-AppHealthy $step
    Write-Host "Passed: $step with no network"
  }

  if ($CheckServices -or $Screenshots) {
    Restore-Network
    Start-App 'skip onboarding'
    Invoke-UiTap 'onboarding-skip'
    Find-UiNode 'Open drawer' | Out-Null
  }

  if ($Screenshots) {
    Start-App 'app info'
    Invoke-UiTap 'Open drawer'
    Invoke-UiTap 'App Info'
    Find-UiNode $displayName | Out-Null
    Find-UiNode 'is an unofficial fork of PocketPal AI' -Contains | Out-Null
    Save-Screen 'app-info'
    Invoke-UiTap 'about-open-source-notices' -Scroll
    Find-UiNode "# ${displayName}: unofficial fork notice" -Contains | Out-Null
    Save-Screen 'notices-1'
    Find-UiNode '# PocketPal AI (MIT License)' -Contains -Scroll | Out-Null
    Invoke-Swipe
    Save-Screen 'notices-2'
    Assert-AppHealthy 'screenshots'
  }

  if ($CheckServices) {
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
    Start-App 'pals'
    Invoke-UiTap 'Open drawer'
    Invoke-UiTap 'drawer-item-pals'
    Find-UiNode 'bottom-action-search' -TimeoutSeconds 60 | Out-Null
    Start-Sleep -Seconds 5
    Assert-AppHealthy 'pals'
    Write-Host 'Passed: the Pals screen opens without PalsHub configuration'
  }

  if ($Screenshots) {
    Invoke-Adb @('shell', 'input', 'keyevent', 'KEYCODE_HOME') | Out-Null
    Start-Sleep -Seconds 2
    Invoke-Adb @('shell', 'input', 'keyevent', 'KEYCODE_ALL_APPS') | Out-Null
    Start-Sleep -Seconds 2
    Find-UiNode $displayName -Scroll | Out-Null
    Save-Screen 'launcher'
  }
  Write-Host "Smoke test passed. Output: $OutDir"
} finally {
  Restore-Network
  if ($startedEmulator -and -not $KeepRunning) {
    Invoke-Adb @('emu', 'kill') -AllowFailure | Out-Null
  }
}
