#!/bin/zsh
# Baut die Prüffassung, startet sie und hält alle 25 Sekunden fest, was der Hauptfaden gerade tut.
cd ${0:A:h:h}/nativ
case $1 in
  ohne-intro) /usr/bin/sed -i '' 's/if(!ohneChip||auftaktStufe<4){/if(false){/' ../quelle/js/20-auftakt-bild.js; grep -c 'if(false){' ../quelle/js/20-auftakt-bild.js ;;
  ohne-glas) print '</style><style>*,*::before,*::after{backdrop-filter:none!important;-webkit-backdrop-filter:none!important}' > /tmp/glas; /usr/bin/python3 - <<'P'
p='../quelle/js/99-start.js';t=open(p).read()
open(p,'w').write("document.head.append(Object.assign(document.createElement('style'),{textContent:'*,*::before,*::after{backdrop-filter:none!important;-webkit-backdrop-filter:none!important}'}));\n"+t)
P
  ;;
esac
system_profiler SPDisplaysDataType 2>/dev/null | grep -E 'Chipset|Metal|Vendor|Resolution' | head -6
sysctl -n hw.ncpu machdep.cpu.brand_string
(skripte/bauen.sh selbsttest; touch bau/labor-fertig) & 
kette() { # die erste Kette des Hauptfadens, nur die Stellen mit den meisten Treffern
  sample $1 2 -mayDie -file bau/s.txt >/dev/null 2>&1
  awk '/com.apple.main-thread/{an=1} an{print} /^    [0-9]+ Thread_/&&an&&!/main-thread/{exit}' bau/s.txt | sed -E 's/ *\[0x[0-9a-f,x\.]*\]//; s/\(in ([^)]*)\)/(\1)/; s/ load address.*//' | tail -n +1 | awk '{n=$0; gsub(/[+!:| ]/,"",n); print}' | cut -c1-170 | head -${2:-60} | tail -${3:-26}
}
integer n=0
while [[ ! -e bau/labor-fertig ]] && (( n < 34 )); do
  sleep 25
  p=$(pgrep -x Leo | head -1); [[ -n $p ]] || continue
  n+=1
  print "== $n · $(date +%T) · $(tail -1 bau/selbsttest/lauf*(om[1]) 2>/dev/null | cut -c1-90)"
  top -l 2 -n 7 -o cpu -stats command,cpu,threads | tail -7
  ls bau/selbsttest/lauf2.txt >/dev/null 2>&1 && kette $p
done
print "== Ende"; cat bau/selbsttest/lauf*.txt | cut -c1-160
