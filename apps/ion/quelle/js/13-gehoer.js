/* Gehör: antippen, sprechen, fertig. Danach hört Ion nach jeder Antwort von selbst wieder zu. */
const SR=self.SpeechRecognition||self.webkitSpeechRecognition,srDa=!!SR;let diktat=null,rec=null,hoert=false,stillen=0,srOk=false,srSperr=false,srNein=0,spracheAus=false,uhrStill=0,uhrEnde=0;
const ohrDa=()=>srDa&&!srSperr||!!diktat;
const SCHLUSS=/^(?:stopp?|ende|das war(?:'?s| es| alles)(?: für heute)?|danke[, ]*(?:(?:or)?ion|das war(?:'?s| es| alles))?|auf wiederhören|tschüss?(?: (?:or)?ion)?|genug|nichts(?: mehr)?|schon gut)$/i;
/* Wann ist ein Satz zu Ende? Kurze, vollständige Befehle sofort, offene Enden mit Geduld. */
const TRENNV=/^(?:(?:or)?ion[, ]+)?(?:bitte )?(?:ruf|hör|mach|schalt|stell|leg|trag|sag|lies|hak|nimm|füg|schreib|halt|häng|bring|setz|gib|spiel|brich|schau|sieh|teil|richt)\w*\s.+\s(?:an|auf|ab|aus|ein|vor|mit|zu|um|hinzu|dazu|zurück|weiter|weg|nach|bei|los|durch)$/i;
const OFFEN=/(?:^|\s)(?:und|oder|aber|sondern|dass|weil|wenn|ob|als|wie|der|die|das|den|dem|des|ein|eine|einen|einem|einer|mein|meine|meinen|meinem|meiner|dein|deine|mit|ohne|für|auf|an|in|im|am|um|zu|zum|zur|von|vom|bei|beim|nach|vor|über|unter|bis|ab|per|noch|also|äh+m*|hm+|nämlich|ist|sind|hat|kann|soll|möchte|will|erinnere|erinner|schreib|schreibe|sag|frag|ruf|rufe|stell|stelle|setz|setze|spiel|spiele|öffne|übersetze|timer|wecker|termin)$/i;
const RUND=/^(?:ja|nein|nö|jep|genau|richtig|stopp?|halt|danke|weiter|lauter|leiser|pause|lagebericht|abendbriefing|wochenvorschau|hilfe|musik aus|nächstes lied|was läuft|wie bitte|noch ?mal|rückgängig|vorlesen|alle|beide|alles|wie spät ist es|wie ?viel uhr ist es|welcher tag ist heute|guten morgen|gute nacht|hallo|senden|abbrechen|erledigt)$|(?:^|\s)(?:minuten?|stunden?|sekunden?|uhr|prozent|euro|heute|morgen|übermorgen|bitte|erledigt|gekauft|einkaufsliste|aufgabenliste|spotify|whatsapp|server|wetter|geburtstag|bescheid|englisch\w*|spanisch\w*|französisch\w*|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag)$/i;
const geduld=(t,fertig)=>{t=t.trim().replace(/[.,!?]+$/,'');const n=t.split(/\s+/).length;if(mitschrift)return 2600;if(dialog?.art==='nummer')return 1500;if(dolmetsch)return fertig?900:1300;if(TRENNV.test(t))return fertig?380:620;if(OFFEN.test(t))return 2300;if(RUND.test(t))return fertig?380:650;if(/^(?:schreib|sag|richte|merk|notier|erzähl)/i.test(t))return fertig?1100:1500;return fertig?(n>12?900:650):(n>12?1300:1050)};
const teil=t=>{live=t;if(mitschrift){melde('Ich höre');if(mitschrift.teile.length||t)zeigMit(t);if(t)stoss=Math.min(.7,stoss+.25);return knopf()}const m=$('mitschrift'),steht=B.s==='gespraech'&&!!$('log').children.length;if(t)B.l='';else delete B.l;melde(steht&&!t?'Ich höre':'');m.textContent=t?gross(t):steht?'':'Ich höre';m.classList.toggle('leer',!t);m.classList.toggle('lang',t.length>120);if(t)stoss=Math.min(.7,stoss+.25);if('b'in B)blattZeile();knopf()};
const still=ms=>{clearTimeout(uhrStill);uhrStill=setTimeout(ohrStopp,ms)};
/* Android liefert denselben Satz mehrfach und länger werdend */
const verbinde=l=>{let a='';for(let t of l){t=t.trim();if(!t)continue;const x=a.toLowerCase(),y=t.toLowerCase();a=!a||y.startsWith(x)?t:x.endsWith(y)?a:a+' '+t}return a.replace(/\s+/g,' ')};
const ohrSprache=()=>dolmetsch?LOKAL[dolmetsch.ab]:'de-DE';
function ohrStopp(){clearTimeout(uhrStill);if(!hoert)return;if(rec){try{rec.stop()}catch{}clearTimeout(uhrEnde);uhrEnde=setTimeout(ohrZu,280)}else if(diktat)diktat.stop().catch(()=>{}).then(()=>setTimeout(ohrZu,60))}
function ohrWeg(){hoert=false;live='';clearTimeout(uhrStill);clearTimeout(uhrEnde);if(rec){const r=rec;rec=null;r.onend=r.onresult=r.onerror=null;try{r.abort()}catch{}}else diktat?.stop?.().catch(()=>{});wachOhr()}
function ohrZu(){if(!hoert)return;const t=live.trim();ohrWeg();setz('ruhe');gehoert(t)}
function gehoert(t){if(mitschrift){if(t){stillen=0;mitGehoert(t)}else stillen++;if(mitschrift){if(stillen>25)return mitschriftAus();hoere(true)}return}
 if(!t){if((frei||dialog)&&++stillen<2)return hoere(true);setzFrei(false);if(dialog?.art==='ja'||dialog?.art==='text')melde('Antippen, um zu antworten');if(!('a'in B)&&!$('log').children.length)geh('zentrale');return ansagen()}
 stillen=0;getippt=false;if(!dialog&&SCHLUSS.test(t.replace(/[.!?,]+$/,''))){setzFrei(false);if(dolmetsch)return void dolmetschAus()}frage(t)}

function hoere(auto){if(hoert)return;if(auto){if(!(frei||dialog||mitschrift)||document.hidden)return}else{halt();stillen=0}
 const auf=()=>{hoert=true;live='';setz('hoert');teil('');if(!auto)klang(...TON.an)};wachOhrAus();
 if(srDa&&!srSperr)return ohrBrowser(auto,auf);if(diktat&&!auto)return ohrDiktat(auf);if(diktat){melde('Antippen, dann höre ich weiter');return setzFrei(false)}ohneOhr()}
function ohrBrowser(auto,auf){let r;try{r=rec=new SR();r.lang=ohrSprache();r.interimResults=true;r.continuous=!ANDROID;r.maxAlternatives=1}catch{srSperr=true;return hoere(auto)}
 r.onresult=e=>{if(rec!==r)return;if(!srOk){srOk=true;leg('mikfrage',0)}const l=[];let fertig=true;for(const q of e.results){l.push(q[0].transcript);fertig=q.isFinal}const t=verbinde(l);teil(t);if(t)still(geduld(t,fertig))};
 r.onerror=e=>{if(rec!==r)return;if(/not-allowed|service-not-allowed/.test(e.error)){ohrWeg();setz('ruhe');setzFrei(false);
   if(srOk)return melde('Antippen, dann höre ich weiter');
   if(++srNein<2&&e.error==='not-allowed'){leg('mikfrage',Date.now());return melde('Bitte das Mikrofon erlauben, dann noch einmal antippen')}
   srSperr=true;zeigSysteme();diktat?melde('Noch einmal antippen, bitte'):ohneOhr()}
  else if(e.error==='audio-capture'){ohrWeg();setz('ruhe');srSperr=true;ohneOhr('Ich finde kein Mikrofon an diesem Gerät.')}
  else if(e.error==='network'){ohrWeg();setz('ruhe');setzFrei(false);toast('Die Spracherkennung hat gerade keine Verbindung.')}
  else if(e.error==='language-not-supported'&&dolmetsch){ohrWeg();setz('ruhe');toast(`${SPRACHEN[dolmetsch.ab][0]} versteht dieser Browser nicht. Bitte tippen.`);tippe(true)}};
 r.onend=()=>{if(rec===r)ohrZu()};
 try{r.start();auf();still(mitschrift?20000:auto?(dialog?9000:6500):9000)}catch{rec=null;hoert=false;setz('ruhe');melde('Antippen, dann höre ich zu')}}
let diktatFest='';
function ohrDiktat(auf){auf();still(12000);diktatFest='';diktat.start(spracheAus?{}:{language:dolmetsch?dolmetsch.ab:'de'}).catch(e=>{ohrWeg();setz('ruhe');setzFrei(false);if(e.code==='unavailable'&&!spracheAus){spracheAus=true;melde('Noch einmal antippen, bitte')}else if(e.code==='no_gesture')melde('Antippen, dann höre ich zu');else if(e.code==='rate_limited')toast('Einen Moment Geduld, dann höre ich wieder zu.');else{if(/not_granted|unavailable/.test(e.code||''))diktat=null;zeigSysteme();ohneOhr()}})}
function diktatDa(v){diktat=v;if(!v)return;delete B.k;v.onPartial(({text})=>{if(hoert&&!rec){const t=(diktatFest+' '+text).trim();teil(t);if(t)still(geduld(t,false)+500)}});v.onFinal(({text})=>{if(hoert&&!rec){diktatFest=(diktatFest+' '+text).trim();teil(diktatFest);still(geduld(diktatFest,true)+150)}});v.onState(({state})=>{if(state==='idle'&&hoert&&!rec)setTimeout(ohrZu,80)})}
/* Kein Mikrofon in dieser Ansicht: Das Mikrofon der Tastatur springt ein */
function ohneOhr(t){setzFrei(false);const erst=!('k'in B);B.k='';tippe(true);zeigListen();if(t)toast(t);else if(erst)toast(MOBIL?'Hier ist das Mikrofon gesperrt. Das der Tastatur geht.':'Das Mikrofon ist in dieser Ansicht gesperrt.')}
function taste(){if(!ohrDa()&&bereit&&!srDa){ohneOhr();return}if(alarme.size&&!hoert){alarmAus();halt();return}if(hoert){if(live.trim()&&!mitschrift)ohrStopp();else if(mitschrift)mitschriftAus();else{setzFrei(false);halt();if(!('a'in B)&&!$('log').children.length)geh('zentrale');klang(...TON.aus)}return}
 if(/denkt|spricht/.test(B.z)){const f=B.z==='spricht';halt();if(f){setzFrei(true);hoere()}else{setzFrei(false);klang(...TON.aus)}return}
 getippt=false;tippe(false);setzFrei(true);hoere()}

/* Rufwort: nur mit Zustimmung, nur am Rechner, nur solange die Seite sichtbar ist */
let wach=false,wr=null,wrMal=0;const RUF=/(?:^|\s)(?:hey |hallo |ok(?:ay)? |he )?(?:ion|i[- ]on|iion|eon|aion|ayon|ijon|jon|orion)\b[,.!?\s]*(.*)$/i;
function rufwortAn(){if(!srDa||srSperr)return'Dafür brauche ich das Mikrofon, und das ist in dieser Ansicht nicht frei.';if(MOBIL)return'Auf dem Telefon lässt der Browser dauerndes Zuhören nicht zuverlässig zu. Ein Fingertipp auf den Ring genügt.';return fragJa('Dann bleibt das Mikrofon offen, solange diese Seite sichtbar ist, und der Browser schickt das Gehörte zur Erkennung an seinen Anbieter. Einverstanden?',()=>{E.rufwort=true;sichere();wach=true;setTimeout(wachOhr,400);return'Ab jetzt genügt mein Name.'},'Dann nur auf Antippen.')}
function rufwortAus(){E.rufwort=false;wach=false;wachOhrAus();leg('einst',E);zeigAlles();insel()}
const wachOhrAus=()=>{if(wr){const r=wr;wr=null;r.onend=r.onresult=r.onerror=null;try{r.abort()}catch{}}};
function wachOhr(){if(!wach||wr||hoert||rec||document.hidden||srSperr)return;let r;try{r=wr=new SR();r.lang='de-DE';r.continuous=true;r.interimResults=true}catch{return}let zeit=0;
 r.onresult=e=>{if(wr!==r)return;wrMal=0;const q=e.results[e.results.length-1],t=q[0].transcript.trim(),m=t.match(RUF);
  if(B.z==='spricht'){const eigen=(rede?.dran?.text||'').toLowerCase();if((m&&!/(?<![a-zäöüß])(?:or)?ion(?![a-zäöüß])/.test(eigen))||/^(?:stopp?|halt|warte|moment|ruhe)\b/i.test(t)&&!/stopp|halt|warte|moment|ruhe/.test(eigen)){wachOhrAus();halt();setzFrei(true);hoere(true)}return}
  if(!m)return;clearTimeout(zeit);const rest=m[1].trim(),los=()=>{if(wr!==r)return;wachOhrAus();blattWennNoetig();setzFrei(true);getippt=false;welle(0);if(rest)frage(rest);else{halt();klang(...TON.an);hoere(true)}};if(!rest)zeit=setTimeout(los,650);else zeit=setTimeout(los,q.isFinal?250:geduld(rest,false))};
 r.onerror=e=>{if(/not-allowed|service|audio-capture/.test(e.error)){wach=false;wr=null;insel()}};r.onend=()=>{if(wr===r){wr=null;setTimeout(wachOhr,Math.min(8000,300*++wrMal))}};try{r.start()}catch{wr=null}}
const blattWennNoetig=()=>{if('b'in B&&!['Aufgaben','Fristen','Finanzen','Heute'].includes(B.b))blatt()};
document.addEventListener('visibilitychange',()=>{if(document.hidden){wachOhrAus();if(hoert&&!mitschrift){setzFrei(false);ohrWeg();setz('ruhe')}}else{wachBleiben();if(E.rufwort&&wach)wachOhr();tick()}});
