#!/usr/bin/env python3
"""Setzt Leo aus den Quellen zu einer einzigen Seite zusammen.

python3 bau.py           schreibt ../index.html
python3 bau.py --pruefe  schreibt zusaetzlich test/seite.html, dort sind die inneren Funktionen fuer die Tests erreichbar
"""
import pathlib, sys
hier = pathlib.Path(__file__).parent
lies = lambda p: (hier / p).read_text(encoding='utf-8')
js = '\n'.join(p.read_text(encoding='utf-8').strip() for p in sorted((hier / 'js').glob('*.js')))
assert '</script' not in js.lower()
# Der lebendige Hintergrund (wand.js, die Anzeigen darauf in wandfelder.js) laeuft ohne die uebrige Seite und braucht nur die Umrisse der Laender. Darum stehen beide in einem eigenen Teil davor.
land = next(z for z in js.split('\n') if z.startswith('const LANDBOGEN='))
js = js.replace(land + '\n', '', 1)
wand = land + '\n' + lies('wand.js').strip() + '\n' + lies('wandfelder.js').strip()
# Grenzen, Fluesse, Staedte: grosser Textblock am Ende der Seite, gelesen wird er erst, wenn eine Karte ihn braucht (js/16-karten.js).
karten = lies('karten/daten.json').strip()
assert '</' not in karten and '<!--' not in karten
# Werte je Land, fruehere Grenzen, Zeitzonen und Hoehen (karten/welt.js): gelesen erst, wenn js/32-welt.js sie braucht.
welt = lies('karten/welt.json').strip()
assert '</' not in welt and '<!--' not in welt
def seite(zusatz='', js=js):
    return lies('kopf.html').rstrip() + '\n<script>\n' + wand + '\n</script>\n<script>\nif(!self.__wand){\n' + js + zusatz + '\n}\n</script>' + '\n<script type="application/json" id="kartendaten">' + karten + '</script>\n<script type="application/json" id="weltdaten">' + welt + '</script>\n' + lies('hot.html').strip() + '\n'
(hier.parent / 'index.html').write_text(seite(), encoding='utf-8')
if '--pruefe' in sys.argv:
    innen = ('\nself.__ion={bord,bord1,klar,nachVorn,datumAus,dauerAus,frage,halt,LISTEN,E,B,sichere,hauptsatz,frageSatz,botschaft,sprechbar,satzEnden,geduld,'
             'verbinde,REGELN,tick,mitteile,kontakte,aufgaben,fristen,erinnerungen,routinen,vorgaenge,mitteilungen,gedaechtnis,entscheidungen,chat,protokoll,chatZeilen,chatSuche,chatLeeren,protokollListe,freigabeListe,freigabe,setzStufe,stufe,datenSicherung,altLesen,alarme,mundZu,verbindungsListe,vorliebenListe,rangKarte,tagBeginnt,wachGruss,regeln,get telefonat(){return telefonat},'
             'get dialog(){return dialog},set dialog(v){dialog=v},get zuletzt(){return zuletzt},set zuletzt(v){zuletzt=v},get thema(){return thema},set thema(v){thema=v},get letzteAntwort(){return letzteAntwort},set letzteAntwort(v){letzteAntwort=v},get zuege(){return zuege},'
             'blatt,neuesGespraech,SAGEN,get seitZ(){return seitZ},set seitZ(v){seitZ=v},get rest(){return offenerRest},set rest(v){offenerRest=v},mundHalt,mundWeiter,mundLeise,gesprochen,stimmPegel,get frei(){return frei},get hoert(){return hoert},get tts(){return tts},'
             'hoere,taste,ohrPegel,stummSchalten,istStumm,bleibDran,gerufen,nurNutzer,bestenfrage,rangAus,sauber,merkEigen,get einmal(){return einmal},get einwurf(){return einwurf},get wach(){return wach},set wach(v){wach=v},'
             'get letzteUnterbrechung(){return letzteUnterbrechung},gesundMelden,get telefonat(){return telefonat},set telefonat(v){telefonat=v},get live(){return live},get leise(){return leise},setzFrei,rufOhr,ohrwerk,get ohr(){return ohr}};')
    # Oberflaeche (test/buehne.js)
    innen += '\nObject.assign(self.__ion,{fensterZu,holo,holoWeg,holoQuellen,HOLO,KERN,GESTALT,formSetzen,mitteilungen,toast,setz,geh,karte,neueAufgabe,fristen,WK,KK,seitenWeg,zeigTun,zeigTermine,zeigPost,zentrale,karteAus,antwortKarte,SEITE,LAUT,seiteDa,HELFER});'
    # Befehle, Akte, Uebersetzer, Papier (test/faelle8.js, test/papier.js)
    # sieh('NAME') reicht jeden Namen der Seite in die Prüfung, ohne dass hier eine Liste wächst
    innen += '\nObject.assign(self.__ion,{sieh:n=>eval(n),SZENE,koennen,KOENNEN,punkteAuf,werkzeugeFuer});'
    innen += '\nObject.defineProperties(self.__ion,Object.getOwnPropertyDescriptors({projekte,gewohnheiten,geheimnis,fremdBefehl,akteText,akteLesen,prioritaeten,spracheVon,landVon:reiseLand,werTippt,briefAus,betragSteht,datumSteht,pdfLesen,zugBefehl:()=>befehlDazu,dolmetschAus,werkzeuge,get dolmetsch(){return dolmetsch},set dolmetsch(v){dolmetsch=v},get papier(){return papier},set papier(v){papier=v},STEUER,get nr(){return nr}}));'
    # Nachrichten sind vorerst abgeschaltet (js/01-basis.js). Die Pruefseite kann sie einschalten, damit der volle Umfang geprueft bleibt: self.pruefNachrichten
    aus = 'const NACHRICHTEN_AN=false;'
    assert js.count(aus) == 1
    (hier / 'test' / 'seite.html').write_text(seite(innen, js.replace(aus, 'const NACHRICHTEN_AN=!!self.pruefNachrichten;')), encoding='utf-8')
print(len((hier.parent / 'index.html').read_bytes()), 'Bytes')
