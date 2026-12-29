#!/usr/bin/env bash
# Aligns and signs a PhoneAgent release APK. Only the release job in fork-apk.yml signs real
# releases; the apk job also runs this script with a throwaway key.
# Usage: sign-apk.sh --in UNSIGNED.apk --out SIGNED.apk --keystore KEYSTORE.p12
# The PKCS#12 keystore holds the key with alias phoneagent. The password comes from
# RELEASE_KEYSTORE_PASSWORD and never appears on a command line.
set -euo pipefail

input=''
output=''
keystore=''

usage() {
  echo "usage: $0 --in UNSIGNED.apk --out SIGNED.apk --keystore KEYSTORE.p12" >&2
  exit 2
}

fail() {
  echo "::error::$*"
  exit 1
}

while [[ $# -gt 0 ]]; do
  [[ $# -ge 2 ]] || usage
  case "$1" in
    --in) input=$2 ;;
    --out) output=$2 ;;
    --keystore) keystore=$2 ;;
    *) usage ;;
  esac
  shift 2
done
[[ -n "$input" && -n "$output" && -n "$keystore" ]] || usage
[[ -f "$input" ]] || fail "Unsigned APK not found: $input"
[[ -f "$keystore" ]] || fail "Keystore not found: $keystore"
[[ -n "${RELEASE_KEYSTORE_PASSWORD:-}" ]] || fail "RELEASE_KEYSTORE_PASSWORD is not set"
[[ ! -e "$output" ]] || fail "Refusing to overwrite $output"

tools=${ANDROID_BUILD_TOOLS:-$ANDROID_HOME/build-tools/37.0.0}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
aligned="$work/aligned.apk"

"$tools/zipalign" -P 16 -f 4 "$input" "$aligned"
"$tools/zipalign" -c -P 16 4 "$aligned"
java -jar "$tools/lib/apksigner.jar" sign \
  --ks "$keystore" --ks-type PKCS12 --ks-key-alias phoneagent \
  --ks-pass env:RELEASE_KEYSTORE_PASSWORD --key-pass env:RELEASE_KEYSTORE_PASSWORD \
  --out "$output" "$aligned"
if ! java -jar "$tools/lib/apksigner.jar" verify "$output" > "$work/verify.log" 2>&1; then
  rm -f "$output"
  cat "$work/verify.log"
  fail 'apksigner could not verify the signed APK'
fi
if ! "$tools/zipalign" -c -P 16 4 "$output" > "$work/align.log" 2>&1; then
  rm -f "$output"
  cat "$work/align.log"
  fail 'zipalign could not verify the signed APK'
fi
echo "Signed: $output"
