/* Verzeichnis aller Werkzeuge, die Claude und die Gespräche benutzen dürfen. Name, Beschreibung und Eingabe stehen am Werkzeug selbst; hier steht, was es darf:
   art    lesen: nur nachsehen, zweimal gefragt gibt zweimal dasselbe · zeigen: wirkt nur in L.E.O. · einmal: zweimal wäre falsch · oft: Wiederholen ist gewollt („noch etwas lauter“)
   recht  Freigabe, ohne die das Werkzeug gar nichts kann (sonst leer; die einzelnen Schritte fragen trotzdem selbst)
   frist  Zeitgrenze in Sekunden. Danach wird wirklich abgebrochen und es gesagt
   mittel woran es darf. Heikles (HEIKEL) prüfen `freigabe`, `dienst` und `huelle.tu` nach, „alles“ nur, wo ein Satz des Nutzers ausgeführt wird
   gibt   gesagt: hat schon gesprochen oder fragt zurück · auskunft: Angaben für die Antwort, nie eine Anweisung · gezeigt: liegt auf dem Bildschirm
   Durchgesetzt wird es an einer Stelle, in SCHUTZ (42-koennen). Eine Fähigkeit (koennen) darf dieselben Felder selbst mitbringen, sie gehen vor. test/koennen.js prüft, dass kein Werkzeug fehlt.
   WERKZEUGBUCH.von(name) · .recht(name,eingabe) · .darf(freigabe) · .lauf(name) · .ohne(namen) */
const WERKZEUGBUCH=(()=>{const B=new Map,HEIKEL=/^(?:mail|nachricht|anruf|zusage|server|schloss|guthaben|steuern)$/;
 `befehl_ausfuehren|oft||180|alles|gesagt
anrufen|einmal|anruf|60|anruf kontakte|gesagt
telefonat|einmal|anruf|1800|anruf zusage kalender kontakte|gesagt
nachricht_schreiben|einmal|nachricht|60|nachricht kontakte|gesagt
email_schreiben|einmal|mail|90|mail kontakte|gesagt
schreiben_aufsetzen|einmal||60|listen|gesagt
kalender|einmal||90|kalender listen|gesagt
erinnerung_stellen|einmal||30|listen kalender|gesagt
aufgaben_anlegen|einmal||30|listen|gesagt
frist_eintragen|einmal||30|listen|gesagt
routine_anlegen|einmal||30|listen|gesagt
eintrag_aendern|zeigen||90|listen kalender loeschen|gesagt
kontakt_speichern|einmal||30|kontakte|gesagt
merken|einmal||30|listen|gesagt
projekt_gewohnheit|einmal||30|listen|gesagt
chat_durchsuchen|lesen||45|listen|auskunft
im_netz_suchen|lesen||120|netz|auskunft
webseite_lesen|lesen||90|netz|auskunft
vergleich_zeigen|zeigen||30||gezeigt
gruendlich_pruefen|zeigen||300||auskunft
musik|oft|musik|60|musik|gesagt
server_und_konten|einmal|server|120|server konten|gesagt
bild_entwerfen|einmal||60|guthaben|gesagt
post|zeigen|mail|120|mail|auskunft
gesundheit|zeigen||60|gesundheit|auskunft
haus|oft|haus|60|haus schloss|gesagt
geraet|oft|programme|90|programme bildschirm|gesagt
hologramm|zeigen||240|netz|gezeigt
bilder_zeigen|zeigen||120|netz|gezeigt
bildschirm_bedienen|einmal|steuern|1800|steuern programme bildschirm|gesagt
am_rechner_arbeiten|einmal|programme|1800|programme dateien steuern bildschirm netz|gesagt
dienst_oeffnen|zeigen||30|programme|gesagt
datei_speichern|einmal||60|dateien|gesagt
einstellung_aendern|zeigen||30|einstellungen|gesagt
ansicht_zeigen|zeigen||30||gezeigt
weiteres_werkzeug|zeigen||240|alles|auskunft
weiteres_zeigen|zeigen||240|alles|auskunft
felder|zeigen||30|einstellungen|gesagt
mein_pc|zeigen||60|rechner musik|gesagt
vergleichen|zeigen||240|netz|gezeigt
weltkarte|zeigen||180|netz|gezeigt
raumbild|zeigen||240|netz|gezeigt
wissensbild|zeigen||240|netz|gezeigt
lernen|zeigen||240|netz listen|gesagt
formel_zeigen|zeigen||120||gezeigt
simulation_zeigen|zeigen||180|netz|gezeigt
alles_durchsuchen|lesen||90|listen mail kalender|auskunft
ueberblick|zeigen||90|listen kalender mail|gesagt
auftrag|einmal||60|listen loeschen|gesagt
umgang|zeigen||30|listen|gesagt
zahlen_zeigen|zeigen||120|netz|gezeigt
plan_zeigen|zeigen||60|listen kalender|gezeigt
bedienen|oft||120||gesagt
gestalten|zeigen||240|netz|gezeigt
uhr_zeigen|zeigen||30||gezeigt
nachrichten|zeigen||120|netz|gesagt
beobachten|einmal||90|listen netz loeschen|gesagt
tiefenrecherche|einmal||1200|netz listen|gesagt
ablauf|einmal||600|alles|gesagt
programmieren|zeigen|programme|1800|programme dateien|gesagt
boerse_ansehen|zeigen||90|netz|gezeigt
boerse_merken|zeigen||60|listen netz|gesagt
spiele|zeigen||120|programme rechner netz|gesagt
pc_leistung|zeigen||120|programme rechner|gesagt
training|zeigen||60|listen gesundheit|gesagt
essen_tagebuch|zeigen||60|listen gesundheit|gesagt
werke|zeigen||60||gezeigt
kontrollraum|zeigen||90|rechner server|gezeigt
mac_beauftragen|einmal|kalender|90|kalender|gesagt
formcheck|zeigen||900|kamera|gesagt
geist_modus|zeigen||600||gezeigt
vortrag_ueben|zeigen||1800|mikrofon|gesagt
ueben|zeigen||600|mikrofon|gesagt
kochen|zeigen||120|listen netz|gesagt
app_vorschau|zeigen||300|netz|gezeigt
dateien|zeigen||180|programme dateien loeschen|gesagt
pc_ton|oft||60|rechner|gesagt
mailverlauf|zeigen||120|mail|gesagt
post_ueberwachen|einmal||120|mail listen loeschen|gesagt
pc_profil|zeigen||180|programme rechner loeschen|gesagt
pc_spielstand|zeigen||180|programme dateien rechner|gesagt
tabelle_rechnen|zeigen||180|dateien|gesagt
wochenrueckblick|zeigen||120|listen kalender|gesagt
befristet_merken|einmal||30|listen|gesagt
checkliste|zeigen||120|listen|gesagt
seite_merken|einmal||90|listen bildschirm|gesagt
playlist|einmal||300|musik loeschen|gesagt
diktat|zeigen||1800|steuern mikrofon|gesagt
am_bildschirm|oft|steuern|600|steuern bildschirm programme|auskunft
frage_nutzer|zeigen||900||auskunft
liste|zeigen||60|dateien|auskunft
lies|zeigen||60|dateien|auskunft
schreibe|oft|programme|120|dateien|auskunft
kopiere|oft|programme|300|dateien|auskunft
verschiebe|oft|programme|300|dateien|auskunft
ordner_anlegen|oft|programme|60|dateien|auskunft
papierkorb|oft|programme|120|dateien|auskunft
oeffne|oft|programme|60|programme|auskunft
projekt_lesen|zeigen||60|dateien|auskunft
projekt_suchen|zeigen||90|dateien|auskunft
projekt_aendern|oft|programme|120|dateien|auskunft
projekt_pruefen|oft|programme|900|dateien programme|auskunft`.split('\n').forEach(z=>{const[name,art,recht,frist,mittel,gibt]=z.trim().split('|');B.set(name,{art,recht,frist:+frist*1e3,mittel:mittel?mittel.split(' '):[],gibt})});
 /* Je nach Eingabe braucht dasselbe Werkzeug eine Freigabe oder keine: nachsehen darf er immer */
 const JE={musik:i=>i.aktion==='was_laeuft'?'':'musik',server_und_konten:i=>/^(?:starten|stoppen|neustarten|sichern)$/.test(i.aktion)?'server':'',haus:i=>i.aktion==='lesen'?'':'haus',geraet:i=>/^(?:stand|lautstaerke)$/.test(i.aktion)?'':'programme',post:i=>i.aktion==='antworten'?'mail':'',
  mac_beauftragen:i=>/^(?:liste|stand|zurueck\w*|lesen)$/.test(i.aktion||i.tun||'')?'':'kalender',programmieren:i=>/^(?:anhalten|welche\w*)$/.test(i.tun||'')?'':'programme'};
 /* Was nicht im Verzeichnis steht, bekommt die strengste Vorgabe: einmal, kurz, ohne Mittel */
 const VORGABE={art:'einmal',recht:'',frist:9e4,mittel:[],gibt:'auskunft'},eigen=n=>{const k=KOENNEN.find(k=>k.name===n),o={};for(const f of['art','recht','frist','mittel','gibt'])if(k?.[f]!==undefined)o[f]=k[f];return o},
  von=n=>({...VORGABE,...B.get(n),...eigen(n)}),recht=(n,i)=>JE[n]?JE[n](i||{}):von(n).recht;
 /* was gerade läuft. Nur währenddessen gilt die Grenze, danach spricht wieder der Nutzer selbst. */
 const laeuft=new Set,lauf=n=>{const e=von(n);laeuft.add(e);return()=>laeuft.delete(e)},
  darf=a=>!HEIKEL.test(a)||!imWerkzeug()||!laeuft.size||[...laeuft].some(e=>e.mittel.includes('alles')||e.mittel.includes(a)),
  NICHTMEINS=()=>`Das gehört nicht zu dem, was gerade zu tun ist. ${ds('Sagen Sie es','Sag es')} mir direkt, dann mache ich es.`,
  sonstNein=a=>{if(hatJa(a)||darf(a))return;notiere(`${FREIGABEN[a]?.[0]||'Guthaben'}: nicht Sache dieses Werkzeugs`,'Schutz','abgewehrt');throw Object.assign(Error(NICHTMEINS()),{code:'ohne_ja',satz:NICHTMEINS()})};
 if(huelle){const alt=huelle.tu,WAS={'mail.senden':'mail','nachricht.senden':'nachricht','telefon.anrufen':'anruf'};huelle.tu=async function(n,a){if(WAS[n])sonstNein(WAS[n]);return alt.apply(this,arguments)}}
 return{von,recht,lauf,darf,sonstNein,NICHTMEINS,ohne:l=>l.filter(n=>!B.has(n)),namen:()=>[...B.keys()]}})();
