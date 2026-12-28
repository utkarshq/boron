<#
.SYNOPSIS
Checks a copy of the PhoneAgent release keystore.

.DESCRIPTION
Reads the keystore with its password and compares the certificate's SHA-256 with the published
RELEASE_CERT_SHA256. Then it signs and verifies a throwaway JAR, which proves that the private key
works. The owner runs it against the key backup; see fork/docs/maintaining.md#key-backup-drill.
The password never appears on a command line.

.EXAMPLE
powershell -NoProfile -File fork/scripts/key-restore-check.ps1 -Keystore D:\restore\phoneagent-release.p12
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)] [string] $Keystore,
  [string] $ExpectedSha256,
  [string] $JavaHome = $env:JAVA_HOME,
  [System.Security.SecureString] $Password
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 3.0

function Invoke-Tool {
  param([string] $Tool, [string[]] $Arguments)
  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $output = @(& $Tool @Arguments 2>&1 | ForEach-Object { "$_" })
    $code = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $previous
  }
  if ($code -ne 0) {
    throw "$(Split-Path -Leaf $Tool) failed with exit code ${code}: $($output -join ' ')"
  }
  return $output
}

if (-not (Test-Path -LiteralPath $Keystore -PathType Leaf)) { throw "Keystore not found: $Keystore" }
$Keystore = (Resolve-Path -LiteralPath $Keystore).Path
if (-not $JavaHome) { throw 'Set JAVA_HOME, or pass -JavaHome, to a JDK 17 folder.' }
$keytool = Join-Path $JavaHome 'bin\keytool.exe'
$jar = Join-Path $JavaHome 'bin\jar.exe'
$jarsigner = Join-Path $JavaHome 'bin\jarsigner.exe'
foreach ($tool in $keytool, $jar, $jarsigner) {
  if (-not (Test-Path -LiteralPath $tool -PathType Leaf)) { throw "$JavaHome is not a JDK: $tool is missing" }
}

if (-not $ExpectedSha256) {
  $ExpectedSha256 = "$(Invoke-Tool 'gh' @('variable', 'get', 'RELEASE_CERT_SHA256', '--repo', 'utkarshq/phoneagent'))".Trim()
}
$expected = ($ExpectedSha256 -replace ':', '').Trim().ToLowerInvariant()
if ($expected -notmatch '^[0-9a-f]{64}$') { throw "The expected SHA-256 must be 64 hex characters, found '$ExpectedSha256'" }

if ($null -eq $Password) { $Password = Read-Host -AsSecureString 'Keystore password' }
$work = Join-Path ([IO.Path]::GetTempPath()) ('phoneagent-key-check-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $work | Out-Null
$pointer = [IntPtr]::Zero
try {
  $pointer = [Runtime.InteropServices.Marshal]::SecureStringToGlobalAllocUnicode($Password)
  $env:PHONEAGENT_KEY_CHECK_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringUni($pointer)

  $certificate = Join-Path $work 'certificate.der'
  Invoke-Tool $keytool @('-exportcert', '-keystore', $Keystore, '-storetype', 'PKCS12', '-alias', 'phoneagent',
    '-storepass:env', 'PHONEAGENT_KEY_CHECK_PASSWORD', '-file', $certificate) | Out-Null
  $actual = (Get-FileHash -LiteralPath $certificate -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($actual -ne $expected) { throw "Certificate SHA-256 $actual does not match the expected $expected" }
  Write-Host "Certificate matches RELEASE_CERT_SHA256: $actual"

  [IO.File]::WriteAllText((Join-Path $work 'payload.txt'), "PhoneAgent key backup drill $(Get-Date -Format o)`n")
  $unsigned = Join-Path $work 'drill.jar'
  $signed = Join-Path $work 'drill-signed.jar'
  Invoke-Tool $jar @('--create', '--file', $unsigned, '-C', $work, 'payload.txt') | Out-Null
  Invoke-Tool $jarsigner @('-keystore', $Keystore, '-storetype', 'PKCS12', '-storepass:env', 'PHONEAGENT_KEY_CHECK_PASSWORD',
    '-signedjar', $signed, $unsigned, 'phoneagent') | Out-Null
  $verify = Invoke-Tool $jarsigner @('-verify', $signed)
  if (-not ($verify -match '^jar verified\.')) { throw "jarsigner did not verify the drill JAR: $($verify -join ' ')" }
  $printed = Invoke-Tool $keytool @('-printcert', '-jarfile', $signed)
  $digests = @($printed | Select-String -Pattern '^\s*SHA256:\s*([0-9A-Fa-f:]+)\s*$' |
    ForEach-Object { ($_.Matches[0].Groups[1].Value -replace ':', '').ToLowerInvariant() })
  if ($digests.Count -ne 1 -or $digests[0] -ne $expected) {
    throw "The drill JAR's signer is '$($digests -join ', ')', not $expected"
  }
  Write-Host 'The private key signed a throwaway JAR, and the signature verifies.'
  Write-Host 'Key backup check passed.'
} finally {
  Remove-Item Env:\PHONEAGENT_KEY_CHECK_PASSWORD -ErrorAction SilentlyContinue
  if ($pointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeGlobalAllocUnicode($pointer) }
  Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
}
