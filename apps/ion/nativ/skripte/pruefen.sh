#!/bin/zsh
# Prüft auf einem Mac von GitHub, was hier entsteht: derselbe Bau wie auf dem eigenen Mac (bauen.sh), dazu Bilder nach $AUS und verkleinert ins Protokoll.
# Das Protokoll ist öffentlich: hier steht nichts Persönliches.
emulate -R zsh
setopt no_unset pipe_fail
cd -- "${0:A:h:h}" || exit 1
integer schlecht=0

# Schnittstellen nachsehen, die sich nur auf einem Mac nachlesen lassen: Rahmenwerk, Suchwort.
auszug() {
  local w=$(xcrun --sdk ${3:-macosx} --show-sdk-path)/System/Library/Frameworks/$1.framework/Modules/$1.swiftmodule
  print "== $1 ($2)"
  local d; for d in $w/*-apple-${4:-macos}.swiftinterface; do grep -vE '^ *(#|//)|_ *: *Swift.Sendable|^$|func hash|hashValue|static func ==' $d | grep -E -- $2 | cut -c1-260 | awk '!da[$0]++' | head -${5:-60}; break; done
}
if [[ -n ${AUSZUEGE:-} ]]; then
  auszug FoundationModels 'supportsLocale|enum (Availability|UnavailableReason)|case (device|apple|model|unavail|avail)|class LanguageModelSession|init\(model|streamResponse|struct (Snapshot|ResponseStream)|var content|GenerationError|case [a-zA-Z]+\(Foundation' macosx macos 60
  auszug AppIntents 'IntentModes|protocol (AudioPlaybackIntent|AudioRecordingIntent|ForegroundContinuableIntent|LiveActivityIntent|SystemIntent)|supportedModes|continueInForeground|openAppWhenRun' iphoneos ios 60
fi

for t in ${=TEILE:-mac iphone}; do skripte/bauen.sh $t || schlecht=1; done
exit $schlecht
