#!/usr/bin/env bash
# APK guard for PhoneAgent release APKs.
# Usage: verify-apk.sh --apk PATH --version-name NAME --version-code CODE [--package ID] [--cert-sha256 HEX]
# Without --cert-sha256 the APK must be unsigned; with it, exactly one signer with that certificate.
set -euo pipefail

apk=''
version_name=''
version_code=''
package='io.github.utkarshq.phoneagent'
cert_sha256=''
cert_given=false

usage() {
  echo "usage: $0 --apk PATH --version-name NAME --version-code CODE [--package ID] [--cert-sha256 HEX]" >&2
  exit 2
}

fail() {
  echo "::error::$*"
  exit 1
}

while [[ $# -gt 0 ]]; do
  [[ $# -ge 2 ]] || usage
  case "$1" in
    --apk) apk=$2 ;;
    --version-name) version_name=$2 ;;
    --version-code) version_code=$2 ;;
    --package) package=$2 ;;
    --cert-sha256) cert_given=true; cert_sha256=$2 ;;
    *) usage ;;
  esac
  shift 2
done
[[ -n "$apk" && -n "$version_name" && -n "$version_code" ]] || usage
if "$cert_given"; then
  expected=${cert_sha256//:/}
  expected=${expected,,}
  if [[ ! "$expected" =~ ^[0-9a-f]{64}$ ]]; then
    echo '--cert-sha256 must be 64 hex characters' >&2
    exit 2
  fi
fi
[[ -f "$apk" ]] || fail "APK not found: $apk"

script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
if [[ -n "${ANDROID_BUILD_TOOLS:-}" ]]; then
  tools=$ANDROID_BUILD_TOOLS
elif [[ -n "${ANDROID_HOME:-}" ]]; then
  tools=$ANDROID_HOME/build-tools/37.0.0
else
  fail 'ANDROID_BUILD_TOOLS or ANDROID_HOME must be set'
fi
variants=${FORK_VARIANTS:-rnllama,rnllama_v8_2_dotprod}
label=$(node -e 'const value = require(process.argv[1]).displayName; if (typeof value !== "string" || !value) process.exit(1); process.stdout.write(value)' "$script_dir/../brand/brand.json") || fail 'node could not read the display name'
privacy_url=$(node -e 'const value = require(process.argv[1]).privacyUrl; if (typeof value !== "string" || !value) process.exit(1); process.stdout.write(value)' "$script_dir/../brand/brand.json") || fail 'node could not read the privacy URL'
work=$(mktemp -d) || fail 'mktemp failed'
trap 'rm -rf "$work"' EXIT

badging=$("$tools/aapt" dump badging "$apk") || fail 'aapt failed'
badging=${badging//$'\r'/}
grep -E '^(package|native-code|application-label):' <<< "$badging" || true
actual_package=$(sed -n "s/^package: name='\([^']*\)'.*/\1/p" <<< "$badging")
actual_code=$(sed -n "s/^package: .* versionCode='\([^']*\)'.*/\1/p" <<< "$badging")
actual_name=$(sed -n "s/^package: .* versionName='\([^']*\)'.*/\1/p" <<< "$badging")
[[ "$actual_package" == "$package" ]] || fail "Expected package $package, found $actual_package"
[[ "$actual_code" == "$version_code" ]] || fail "Expected versionCode $version_code, found $actual_code"
[[ "$actual_name" == "$version_name" ]] || fail "Expected versionName $version_name, found $actual_name"
grep -Eq "^native-code:[[:space:]]+'arm64-v8a'[[:space:]]*$" <<< "$badging" || fail "Expected only the arm64-v8a ABI"
found_default=false
while IFS= read -r line; do
  if [[ "$line" =~ ^application-label(-[^:]+)?: ]]; then
    [[ "$line" == "application-label:'$label'" ]] && found_default=true
    [[ "${line#*:}" == "'$label'" ]] || fail "Expected the launcher label $label in every locale, found: $line"
  fi
done <<< "$badging"
"$found_default" || fail "Expected the launcher label $label in every locale, found: missing default label"

signer_log="$work/apksigner.txt"
if ! "$cert_given"; then
  if java -jar "$tools/lib/apksigner.jar" verify "$apk" > "$signer_log" 2>&1 ||
     ! grep -Fq 'Missing META-INF/MANIFEST.MF' "$signer_log"; then
    cat "$signer_log"
    fail "Expected an unsigned APK"
  fi
else
  if ! java -jar "$tools/lib/apksigner.jar" verify --print-certs "$apk" > "$signer_log" 2>&1; then
    cat "$signer_log"
    fail "apksigner could not verify the signed APK"
  fi
  count=$(grep -cF 'certificate SHA-256 digest:' "$signer_log" || true)
  found=none
  matched=false
  if [[ "$count" == 1 ]]; then
    line=$(grep -F 'certificate SHA-256 digest:' "$signer_log")
    line=${line%$'\r'}
    found=${line#*certificate SHA-256 digest:}
    found=${found# }
    # apksigner from build-tools 37 prints "V3.0 Signer: ..."; earlier versions print "Signer #1 ...".
    pattern='^(Signer #1 |V[0-9]+(\.[0-9]+)* Signer: )certificate SHA-256 digest: ([0-9a-f]{64})$'
    if [[ "$line" =~ $pattern && "${BASH_REMATCH[3]}" == "$expected" ]]; then
      matched=true
    fi
    [[ -n "$found" ]] || found=none
  elif [[ "$count" != 0 ]]; then
    found=$count
  fi
  if ! "$matched"; then
    cat "$signer_log"
    fail "Expected exactly one signer with certificate SHA-256 $expected, found: $found"
  fi
fi

entries="$work/entries.txt"
unzip -Z1 "$apk" > "$entries" || fail 'unzip failed to list APK entries'
grep -Fxq assets/index.android.bundle "$entries" || fail "Missing the embedded JS bundle"
unzip -p "$apk" assets/index.android.bundle > "$work/bundle" || fail 'unzip failed to extract the embedded JS bundle'
[[ -s "$work/bundle" ]] || fail 'The embedded JS bundle is empty'
for text in "$privacy_url" "Welcome to $label" "Changes made by $label:"; do
  LC_ALL=C grep -aF -- "$text" "$work/bundle" > /dev/null || fail "The embedded JS bundle lacks: $text"
done
if grep -Eiq '\.gguf$|^assets/ggml-hexagon/' "$entries"; then
  fail "Found model weights or prebuilt DSP assets"
fi
if grep -E '^lib/' "$entries" | grep -v '^lib/arm64-v8a/' > /dev/null; then
  fail "Found native libraries outside lib/arm64-v8a"
fi
IFS=, read -r -a variant_list <<< "$variants"
allowed=()
for variant in "${variant_list[@]}"; do
  core="lib/arm64-v8a/lib$variant.so"
  jni="lib/arm64-v8a/lib${variant/rnllama/rnllama_jni}.so"
  allowed+=("$core" "$jni")
  grep -Fxq "$core" "$entries" || fail "Missing core library $core"
  grep -Fxq "$jni" "$entries" || fail "Missing JNI library $jni"
  unzip -p "$apk" "$core" > "$work/core" || fail "unzip failed to extract $core"
  grep -aF explicit-post "$work/core" > /dev/null || fail "Core library $core lacks the explicit-post marker"
done
while IFS= read -r entry; do
  if [[ "$entry" =~ ^lib/arm64-v8a/librnllama.*\.so$ ]]; then
    listed=false
    for library in "${allowed[@]}"; do
      [[ "$entry" == "$library" ]] && listed=true
    done
    "$listed" || fail "Found a llama.rn library outside the variant list: $entry"
  fi
done < "$entries"
echo "APK guard passed: $apk"
