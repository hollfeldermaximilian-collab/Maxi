#!/usr/bin/env bash
# Prüft beide Apps auf einem Mac von GitHub: Paket, Mac-App, iPhone-App. Bilder nach $AUS, verkleinert auch ins Protokoll.
# Das Protokoll ist öffentlich: hier steht nichts Persönliches.
set -uo pipefail
cd "$(dirname "$0")/.."
TMP="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/ion"; AUS="${AUS:-$TMP/bilder}"; mkdir -p "$TMP" "$AUS"
schlecht=0
fehler() { grep -E "error:|warning: (var|init|unre)|BUILD FAILED|Undefined symbol|ld: |BUILD SUCCEEDED|Build complete|Compiling|fatal" "$1" | grep -vE "^Compiling|Compiling \[|SwiftCompile" | sed "s#$PWD/##g" | sort -u | head -"${2:-90}"; }

echo "::group::Umgebung"
xcodebuild -version; sw_vers; uname -m; swift --version 2>&1 | head -2
S=$(xcrun --sdk macosx --show-sdk-path)
echo "::endgroup::"

if [ -n "${AUSZUEGE:-}" ]; then
  echo "== Speech"; grep -vE '^ *(#|//)|_ *: *Swift.Sendable|^$' "$(ls "$S"/System/Library/Frameworks/Speech.framework/Modules/Speech.swiftmodule/*apple-macos.swiftinterface | head -1)" | cut -c1-230 | head -420
  echo "== Stimmen"; say -v '?' | grep de_; system_profiler SPAudioDataType | head -30; shortcuts help sign 2>&1 | head -12
fi

echo "== Paket für den Mac"
(cd Geraet && swift build --scratch-path "$TMP/paket" > "$TMP/paket-mac.log" 2>&1) || schlecht=1
fehler "$TMP/paket-mac.log"

echo "== Paket für das iPhone"
(cd Geraet && xcodebuild -scheme IonGeraet -destination 'generic/platform=iOS Simulator' -derivedDataPath "$TMP/dd" ARCHS="$(uname -m)" CODE_SIGNING_ALLOWED=NO build > "$TMP/paket-iphone.log" 2>&1) || schlecht=1
fehler "$TMP/paket-iphone.log"
exit $schlecht
