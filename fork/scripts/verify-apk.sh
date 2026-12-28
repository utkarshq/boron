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
    --cert-sha256) cert_sha256=$2 ;;
    *) usage ;;
  esac
  shift 2
done
[[ -n "$apk" && -n "$version_name" && -n "$version_code" ]] || usage
[[ -f "$apk" ]] || fail "APK not found: $apk"

script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
tools=${ANDROID_BUILD_TOOLS:-$ANDROID_HOME/build-tools/37.0.0}
variants=${FORK_VARIANTS:-rnllama,rnllama_v8_2_dotprod}
label=$(node -e 'process.stdout.write(require(process.argv[1]).displayName)' "$script_dir/../brand/brand.json")
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

badging=$("$tools/aapt" dump badging "$apk" | tr -d '\r')
grep -E '^(package|native-code|application-label):' <<< "$badging" || true
actual_package=$(sed -n "s/^package: name='\([^']*\)'.*/\1/p" <<< "$badging")
actual_code=$(sed -n "s/^package: .* versionCode='\([^']*\)'.*/\1/p" <<< "$badging")
actual_name=$(sed -n "s/^package: .* versionName='\([^']*\)'.*/\1/p" <<< "$badging")
[[ "$actual_package" == "$package" ]] || fail "Expected package $package, found $actual_package"
[[ "$actual_code" == "$version_code" ]] || fail "Expected versionCode $version_code, found $actual_code"
[[ "$actual_name" == "$version_name" ]] || fail "Expected versionName $version_name, found $actual_name"
grep -Eq "^native-code:[[:space:]]+'arm64-v8a'[[:space:]]*$" <<< "$badging" || fail "Expected only the arm64-v8a ABI"
grep -Fxq "application-label:'$label'" <<< "$badging" || fail "Expected the launcher label $label"

signer_log="$work/apksigner.txt"
if [[ -z "$cert_sha256" ]]; then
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
  # apksigner from build-tools 37 prints "V3.0 Signer: ..."; earlier versions print "Signer #1 ...".
  digests=$(sed -n -E 's/^(Signer #[0-9]+ |V[0-9]+(\.[0-9]+)* Signer: )certificate SHA-256 digest: //p' "$signer_log" | tr -d '\r')
  expected=$(tr -d ':' <<< "${cert_sha256,,}")
  [[ "$digests" == "$expected" ]] || fail "Expected exactly one signer with certificate SHA-256 $expected, found: ${digests:-none}"
fi

entries="$work/entries.txt"
unzip -Z1 "$apk" > "$entries"
grep -Fxq assets/index.android.bundle "$entries" || fail "Missing the embedded JS bundle"
if grep -Eiq '\.gguf$|^assets/ggml-hexagon/' "$entries"; then
  fail "Found model weights or prebuilt DSP assets"
fi
if grep -E '^lib/' "$entries" | grep -v '^lib/arm64-v8a/' > /dev/null; then
  fail "Found native libraries outside lib/arm64-v8a"
fi
IFS=, read -r -a variant_list <<< "$variants"
for variant in "${variant_list[@]}"; do
  core="lib/arm64-v8a/lib$variant.so"
  jni="lib/arm64-v8a/lib${variant/rnllama/rnllama_jni}.so"
  grep -Fxq "$core" "$entries" || fail "Missing core library $core"
  grep -Fxq "$jni" "$entries" || fail "Missing JNI library $jni"
  unzip -p "$apk" "$core" | grep -aF explicit-post > /dev/null || fail "Core library $core lacks the explicit-post marker"
done
echo "APK guard passed: $apk"
