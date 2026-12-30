#!/bin/zsh
# Bauschritt von Xcode: legt in die App, was nicht als Datei im Projekt liegt: die Seite, das Sprachmodell, den Baustein für „Hey Ion“, den Kurzbefehl.
emulate -R zsh
setopt no_unset pipe_fail err_exit null_glob
ion=${SRCROOT:h} hier=$SRCROOT
ziel=$TARGET_BUILD_DIR/$UNLOCALIZED_RESOURCES_FOLDER_PATH
werk=$DERIVED_FILE_DIR/einlegen
export PYTHONDONTWRITEBYTECODE=1

# Die Seite wird frisch aus den Quellen gesetzt, damit App und Web nie auseinanderlaufen. Gebaut wird in einer Kopie.
rm -rf -- $werk
mkdir -p $werk $ziel/Seite $ziel/Stimme
rsync -a --exclude test $ion/quelle/ $werk/quelle/
/usr/bin/python3 $werk/quelle/bau.py
/usr/bin/python3 -I $hier/skripte/seite.py $werk/index.html $hier/schrift $ziel/Seite/index.html

$hier/skripte/bausteine.sh
rsync -a --delete --exclude fertig $hier/bau/bausteine/stimme/ $ziel/Stimme/
stimmen=$hier/stimme.json
[[ -f $ion/quelle/stimme/stimmen.json ]] && stimmen=$ion/quelle/stimme/stimmen.json
cp $stimmen $ziel/Stimme/stimme.json
cp $hier/schrift/OFL.txt $ziel/Seite/Schrift-Lizenz.txt

if [[ -f $hier/bau/bausteine/ruf/ruf.bin ]]; then cp $hier/bau/bausteine/ruf/ruf.bin $ziel/ruf.bin; else rm -f -- $ziel/ruf.bin; fi
if [[ $PLATFORM_NAME != macosx && -f $hier/bau/kurzbefehl/Ion.shortcut ]]; then cp $hier/bau/kurzbefehl/Ion.shortcut $ziel/Ion.shortcut; fi

# Die Aufnahme zum Hochfahren gehört nicht ins Repo. Liegt sie auf diesem Rechner, kommt sie mit: apps/ion/klang/auftakt.mp3 oder $ION_KLANG.
rm -rf -- $ziel/Seite/klang
for klang in ${ION_KLANG:-} $ion/klang/auftakt.mp3; do
  [[ -s $klang ]] || continue
  mkdir -p $ziel/Seite/klang
  cp $klang $ziel/Seite/klang/auftakt.mp3
  break
done
