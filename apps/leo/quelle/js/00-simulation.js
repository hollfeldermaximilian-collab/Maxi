/* Simulation und Wirklichkeit, technisch getrennt. Solange eine Simulation läuft, spricht, fragt und zeigt L.E.O. wie sonst, aber nichts davon geschieht.
   Erzwungen wird das hier und nicht durch eine Bitte an das Sprachmodell, an allen Stellen, durch die eine Wirkung überhaupt nach draußen kommt:
     liste() und leg() (01-basis)  schreiben in ein Blatt im Arbeitsspeicher, das am Ende verfällt
     huelle.tu (unten)             lässt nur Lesen und Zeigen durch. Was hier nicht ausdrücklich steht, ist gesperrt, auch künftige Aufrufe
     dienst() (07-dienste)         lässt an verbundenen Konten nur Lesen durch
     freigabe(), loeschJa()        fragen nicht und führen nicht aus, sie nennen nur, was geschehen wäre
     legeDatei() (06-gespraech)    legt keine Datei an
   Was im echten Leben fällig wird (ein Wecker), klingelt auch während einer Simulation und wird wirklich abgehakt: echt().
   einmal: nur dieser eine Satz und die Rückfragen dazu. Sonst gilt sie, bis er sie beendet oder fünfzehn Minuten nichts kommt. */
const TROCKEN=(()=>{
 const blatt=new Map,merker=new Map,was=[];let an=false,einmal=false,tiefe=0,E0=null,uhr=0,gesagt=0,ruehrt=0,vor='',ej='';
 const gilt=()=>an&&!tiefe,nr1=()=>{clearTimeout(uhr);uhr=setTimeout(()=>{if(!an)return;if(dialog)return nr1();const e=einmal;ende();if(!e)toast('Die Simulation ist beendet. Nichts davon wurde gespeichert.')},einmal?45e3:9e5)};
 /* was im Speicher trotzdem wirklich geschrieben wird: das Gespräch selbst, Listen für sich (die trennen schon), Zähler für Kosten und Gerät */
 const ECHT=/^(?:[lpc]\.|geraet$|gehirn$|punkte$|verbZ$|stumm$|mikfrage$|rufgefragt|kehlmass$)/,BLEIBT=/^(?:chat|protokoll|kopplung|fernauftraege|gespraeche)$/,
  DARF=/^(?:ablage|verstand|stimme|ohr|zeigen|fenster|start|auftakt|recht|besitzer|wetter|ort|lage|boerse|papier|tag)\.|^(?:konto\.(?:stand|ruf|halt)|hintergrund\.(?:sag|stand)|arbeit\.lesen|[a-z]+\.(?:stand|lesen|liste|lies|alles|offen|vorne|geraete|programme|finde|suchen|sehen|vorschau|doppelte|grosse|bild|anhang|anhaenge|auswahl|binaer|halt|pause|ende)|ton\.frei|kamera|app\.neustart)$/;
 const NAME={erinnerungen:v=>v.art==='timer'?'Timer':v.art==='wecker'?'Wecker':'Erinnerung',aufgaben:()=>'Aufgabe',fristen:v=>v.art||'Frist',kontakte:()=>'Kontakt',gedaechtnis:()=>'Gemerktes',routinen:()=>'Routine'};
 const merk=s=>{s=String(s||'').replace(/\s+/g,' ').trim().slice(0,160);ruehrt++;if(s&&was.at(-1)!==s)was.push(s)},
  nein=s=>{merk(s);return Object.assign(Error('In der Simulation führe ich das nicht aus.'),{code:'simulation',satz:'In der Simulation führe ich das nicht aus.'})};
 if(huelle){const alt=huelle.tu;huelle.tu=function(n,a){if(gilt()&&(!DARF.test(n)))return Promise.reject(nein('Auf diesem Gerät: '+n));return alt.call(this,n,a)}}
 /* Übergaben per Link: Anruf, Nachricht, Mail und Termin öffnen sonst ein vorausgefülltes Fenster. Quellen und Seiten zum Lesen gehen weiter auf. */
 const HINAUS=/^(?!https?:|blob:|data:|#|\/)|^https?:\/\/(?:mail\.google|calendar\.google|outlook\.|(?:api|web)\.whatsapp|wa\.me|t\.me|[^/]*paypal)/i,zu=u=>{merk('Öffnen: '+String(u).split(/[?#]/)[0].slice(0,60));toast('Nur simuliert, geöffnet wird nichts.')};
 addEventListener('click',e=>{const a=gilt()&&e.target?.closest?.('a[href]');if(a&&HINAUS.test(a.href)){e.preventDefault();e.stopImmediatePropagation();zu(a.href)}},true);
 {const auf=window.open;window.open=function(u,...r){if(gilt()&&HINAUS.test(String(u))){zu(u);return null}return auf.call(window,u,...r)}}

 const feld=e=>JSON.stringify(KONTOFELDER.map(k=>e[k]??null));
 function beginn(nurEinmal){if(an){einmal=einmal&&nurEinmal;nr1();return}an=true;einmal=!!nurEinmal;was.length=0;gesagt=ruehrt=0;ej=feld(E);merker.clear();blatt.clear();E0=structuredClone(E);tiefe++;notiere(einmal?'Simulation: ein Satz':'Simulation begonnen');tiefe--;if(!einmal)E.modus='simulation';nr1();insel()}
 function ende(){if(!an)return'';const n=ruehrt;an=einmal=false;vor='';clearTimeout(uhr);blatt.clear();merker.clear();for(const k in E)if(!(k in E0))delete E[k];Object.assign(E,E0);E0=null;if(E.modus==='simulation')E.modus='normal';for(const k in LISTEN)LISTEN[k].start();zuletzt=null;notiere('Simulation beendet','',n?`${n} Schritte durchgespielt, nichts ausgeführt`:'');zeigAlles();planeBald();return n}

 /* Listen: was in der Simulation angelegt, geändert oder gelöscht wird, liegt nur über dem echten Stand */
 const lege=(l,v,vorher)=>{let m=blatt.get(l);if(!m)blatt.set(l,m=new Map);m.set(v.id,{...v,simuliert:true});/* Einstellungen werden auch ohne Änderung gesichert */if(l==='einst'){const j=feld(E);if(j!==ej){ej=j;ruehrt++}return}ruehrt++;const e=v.weg?vorher:v;if(e&&!/^(?:vorgaenge|muster|frueher)$/.test(l))merk(`${v.weg?'Gelöscht: ':''}${NAME[l]?.(e)||gross(l)}${e.text||e.name||e.titel?` „${String(e.text||e.name||e.titel).slice(0,80)}“`:''}${e.faellig?', '+wannSatz(new Date(e.faellig)):''}`)};

 /* ---- Woran er erkennt, dass simuliert werden soll ---- */
 const S='(?:simulation|übung|probelauf|testlauf|rollenspiel|testszenario|planspiel)',HOEFLICH='(?:(?:bitte|jetzt|so|gut|okay|ok|also|und|dann|wieder|leo|l\\.e\\.o\\.)[,:\\s]+)*',
  ENDE=RegExp(`^${HOEFLICH}(?:(?:die |diese |unsere )?${S}(?: ist)?(?: bitte| jetzt| wieder| damit)* (?:beenden|beendet|aus|ende|zu ende|vorbei|stoppen|stopp|abbrechen|verlassen|fertig|schließen)|(?:beende|stoppe?|verlasse?|schließe?|brich)(?: jetzt| bitte| wieder)* (?:die |diese |unsere |den |das )?${S}(?: (?:ab|jetzt|bitte))*|ende (?:der|des) ${S}s?|(?:wir sind )?(?:jetzt |ab jetzt |wieder )*(?:in echt|im ernst|echtbetrieb|im echtbetrieb|kein test mehr|keine simulation mehr))(?:[.!]*$|\\s*[,:.]\\s*(?=\\S))`,'iu'),
  START=RegExp(`^${HOEFLICH}(?:${S}(?: bitte| jetzt)* (?:starten|an|beginnen|beginnt|los|start)|(?:starte?|beginne?|mache?|spiele?|öffne)(?: wir| mir| mal| bitte| jetzt| nun)* (?:eine |die |ein |das |den |einen )?(?:kleine |kurze |neue )?${S}|(?:wir|ich|lass uns|lasst uns)(?: (?:machen?|mache|starten?|starte|spielen?|möchten?|möchte|wollen|will|beginnen|jetzt|mal|nun|bitte|nur))* (?:eine |ein |die |einen )?(?:kleine |kurze |reine )?${S}(?: (?:machen|starten|spielen|durchspielen|beginnen|durchführen))?|(?:das|dies|es|folgendes|das folgende|alles folgende|was jetzt kommt)(?: hier| jetzt| ab jetzt)? ist(?: jetzt| nur| alles| ab jetzt| bloß)* (?:eine |ein )?(?:reine[sr]? )?(?:${S}|test)|(?:ab jetzt|von jetzt an)(?: (?:ist|wird|bitte|nur|alles|noch))* (?:${S}|simuliert|simulieren)|simulationsmodus(?: an| ein| starten)?|(?:lass uns|wir) (?:das )?(?:mal |jetzt |nur )*(?:simulieren|durchspielen)|simulation)(?:[.!]*$|\\s*[,:.]\\s*(?=\\S))`,'iu'),
  /* mitten im Satz, dann muss eine Tat dabei sein: „Simuliere einen Vulkan“ ist ein Hologramm */
  MARKE=/(?<!\p{L})(?:simulier\p{L}*|(?:nur |rein )?(?:als|in einer|in der|zur|im rahmen einer) (?:reinen? )?(?:simulation|übung|probe)|tu(?:e)?(?: bitte| mal| jetzt| einfach| nur)* so,? als|nur so tun|zum schein|testweise|probeweise|nur (?:zum|als) (?:test|testen|schein|probe|ausprobieren)|nicht (?:wirklich|in echt|echt|tatsächlich) (?:\p{L}+ )?(?:speicher|anleg|eintrag|send|schick|verschick|ausführ|abschick|buch|bestell|lösch|erinner|stell|mach)\p{L}*|ohne (?:es |sie |ihn |das |etwas )?(?:wirklich|tatsächlich|echt|in echt) )/iu,
  TAT=/erinner|termin|kalender|wecker|timer|aufgabe|einkauf|notier|schreib|merk dir|merke|mail|nachricht|whatsapp|sms|brief|anruf|(?<!\p{L})ruf|telefonier|bestell|buch|reservier|kauf|überweis|zahl|lösch|verschieb|verleg|datei|ordner|licht|heizung|server|speicher|eintrag|trage?\b|schick|sende?\b|versend|lade\b|einlad|kündig|absag|zusag|routine|kontakt/iu;
 /* „dass du mich morgen um 18 Uhr an Squash erinnerst“, „als würdest du mich … erinnern“ → „erinnere mich morgen um 18 Uhr an Squash“ */
 const TU=[['erinner','erinnere'],['(?:ein)?trag|(?:ein)?träg','trage','ein'],['anleg','lege','an'],['(?:ab|ver)?schick','schicke'],['(?:ab|ver)?send','sende'],['schreib','schreibe'],['anruf','rufe','an'],['lösch','lösche'],['stell','stelle'],['speicher','speichere'],['buch','buche'],['bestell','bestelle'],['notier','notiere'],['merk','merke'],['verschieb','verschiebe'],['absag','sage','ab']],
  befehl=s=>{s=s.replace(/[.!?]+$/,'').trim();const m=s.match(/^(?:dass du|wie du|du|als (?:würdest|ob) du|würdest du)\s+(.+?)\s+(\p{L}+?)(?:e?st|e?n|test|ten)(?: (?:würdest|sollst|hast))?$/iu);if(!m)return s;for(const[w,i,z]of TU)if(RegExp(`^(?:${w})$`,'i').test(m[2]))return`${i} ${m[1]}${z?' '+z:''}`;return s},
  ohneMarke=t=>befehl(t.replace(/^(?:bitte\s+)?simulier\p{L}*(?: (?:bitte|mal|jetzt|nur|einfach))*\s*[,:]?\s*/iu,'').replace(/^tu(?:e)?(?: bitte| mal| jetzt| einfach| nur)* so,?\s*(?=als)/iu,'').replace(/[,(]?\s*(?:aber |und das |und |das )?(?:bitte )?(?:(?:nur|rein) )?(?:als (?:reine )?(?:simulation|übung|probe)|simuliert|testweise|probeweise|zum schein|nur (?:zum|als) (?:test|testen|schein|probe|ausprobieren)|nicht (?:wirklich|in echt|echt|tatsächlich) \p{L}+(?: \p{L}+)?|ohne (?:es |sie |ihn |das |etwas )?(?:wirklich|tatsächlich|echt|in echt) zu \p{L}+)\)?(?=[\s,.:;!)]|$)/giu,'').replace(/^(?:als (?:simulation|übung|probe)|in (?:einer|der) simulation)\s*[,:]?\s*/iu,'').replace(/\s+/g,' ').trim());

 /* Der Satz des Nutzers, bevor irgendetwas ihn ausführt. Zurück: {text} was jetzt zu tun ist, {sag} eine fertige Antwort, null: nichts davon. */
 function satz(t){t=String(t||'').trim();
  if(an){/* ein einzelner Satz gilt, bis seine Rückfragen beantwortet sind */if(einmal&&!dialog&&!offeneFrage)ende();else nr1()}
  let m;if(an&&(m=t.match(ENDE))){const n=ende(),rest=t.slice(m[0].length).trim();if(rest.length>2)return{text:rest};return{sag:`Die Simulation ist beendet.${n?' Nichts davon wurde gespeichert, verschickt oder geändert.':''}`}}
  if(m=t.match(START)){const rest=t.slice(m[0].length).trim();if(!/^simulation[.!]*$/i.test(t)||!rest){beginn(false);if(rest.length>2){vor='In der Simulation: ';return{text:befehl(rest)}}vor='';return{sag:`Simulation läuft. Ich spiele alles durch, gespeichert, verschickt und geändert wird nichts. ${ds('Sagen Sie','Sag')} „Simulation beenden“, wenn es wieder ernst wird.`}}}
  if(!dialog&&MARKE.test(t)&&TAT.test(t)){const war=an;beginn(!war);vor='In der Simulation: ';const r=ohneMarke(t);return{text:r.length>2?r:t}}
  if(an&&!dialog)vor=TAT.test(t)?'In der Simulation: ':'';return null}

 /* hinten an jeder Antwort, in deren Verlauf etwas nur durchgespielt wurde: So kann auch ein Satz wie „Ich erinnere Sie“ nie als echt durchgehen */
 const nach=()=>{if(!an||ruehrt<=gesagt)return'';gesagt=ruehrt;return' Das ist nur simuliert, gespeichert oder ausgeführt habe ich nichts.'},
  statt=s=>{s=String(s||'').replace(/<[^>]+>/g,'').split(/(?<=[.!?“])\s+(?=[„A-ZÄÖÜ])/).filter(x=>!/\?["“]?$/.test(x.trim())).join(' ').trim()||`Jetzt käme die Rückfrage: „${String(s||'').trim()}“`;merk(s);return s},
  regel=()=>an?`\nSIMULATION LÄUFT: Der Nutzer probiert nur. Kein Werkzeug schreibt, sendet, bucht oder löscht jetzt wirklich, das ist technisch gesperrt. Spiel den Ablauf glaubwürdig durch, aber sag nie, etwas sei gespeichert, eingetragen, gesendet oder erledigt, sondern „simuliert“.`:'';
 return{beginn,ende,satz,lege,merk,nein,statt,nach,regel,gilt,merker,blatt,ECHT,BLEIBT,was:()=>[...was],get an(){return an},get einmal(){return einmal},get vor(){return an?vor:''},
  /* f wirkt wirklich, außer es geht um etwas, das selbst nur simuliert ist */
  echt:(f,liste,id)=>{if(!an||liste&&blatt.get(liste)?.has(id))return f();tiefe++;try{return f()}finally{tiefe--}}}})();
