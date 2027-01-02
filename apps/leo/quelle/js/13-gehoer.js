/* Gehör und Dazwischenreden.
   data-ohr: stumm (Mikrofon aus und freigegeben), bereit (nur „Hey Leo“ am Satzanfang zählt, alles andere wird verworfen), offen (wie am Telefon).
   data-o: Das Mikrofon ist wirklich offen, auch während Leo denkt oder spricht. „hoert“ heißt: Der Nutzer ist dran.
   Ein durchgehender Lauf der Erkennung trägt alles. Das Claude-Diktat läuft nach einem Klick durch, bis man stummschaltet. */
/* Welche Erkennung? In der App ihre eigene, sonst die des Browsers. Wo es die nicht gibt oder sie versagt, bei eingeschaltetem „Hey Leo“ und auf Wunsch immer Leos eigene auf diesem Gerät (12-ohrwerk). */
const SR=self.SpeechRecognition||self.webkitSpeechRecognition,OHRAPP=kannHuelle('ohr.auf'),eigenes=()=>!OHRAPP&&ohrwerk.da()&&(!SR||srSperr||E.gehoer==='hier'||wach&&ohrwerk.bereit()),srDa=()=>!!SR||OHRAPP||eigenes();
let diktat=null,hoert=false,stillen=0,srOk=OHRAPP,srSperr=false,srNein=0,spracheAus=false,uhrStill=0,uhrEnde=0;
/* einmal: Eine mit „Hey Leo“ begonnene Bitte läuft. wach: Das Rufwort ist eingeschaltet. */
let ohrStumm=!!lies('stumm',false),wach=false,einmal=0,einwurf=null,vorspann='',letztesWort=0,redeZeit=0;
/* Das Diktat der Claude-App springt ein, wo der Browser selbst nichts versteht.
   duplex: Hören und Sprechen gehen zugleich. Mit der Erkennung eines Handybrowsers geht das nicht, dort ist das Ohr nur offen, wenn der Nutzer dran ist. */
const diktatLauf=()=>!!diktat&&!OHRAPP&&!eigenes()&&(!SR||srSperr),ohrDa=()=>erkennung(),duplex=()=>OHRAPP||eigenes()||diktatLauf()||!!SR&&!srSperr&&!MOBIL,istStumm=()=>ohrStumm,dabei=()=>frei||!!einmal||!!mitschrift||!!telefonat;

/* ---- Was jemand sagt, der dazwischenredet ---- */
const VORAB='^(?:(?:ja|ach|also|so|äh+m*|hm+|bitte|jetzt|okay|ok|na)[,\\s]+)*',DANACH='(?:[,\\s]+(?:bitte|jetzt|danke|sofort|mal|kurz|leo))*$';
const STOPP=new RegExp(VORAB+'(?:stopp?|halt(?: (?:den mund|die klappe|mal|jetzt|stopp?))*|ruhe|still|leise|psst+|pscht|sei (?:doch |mal |jetzt )*(?:still|ruhig|leise)|(?:hör|höre) (?:doch |mal |jetzt )*auf(?: (?:zu (?:reden|sprechen|quatschen|labern)|damit))*|aufhören|schluss(?: damit)?|genug(?: davon)?|(?:das |es )?(?:reicht|genügt)(?: (?:mir|schon))*|abbrechen|abbruch|brich(?: das)? ab|schon gut|vergiss (?:es|das)|lass (?:es|das|gut sein|stecken)|egal|hat sich erledigt|(?:nein[,\\s]+)?danke(?: (?:schön|sehr|dir|das reicht|reicht|das genügt))*|vielen dank|dankeschön)'+DANACH,'i');
const WARTE=new RegExp(VORAB+'(?:(?:halt |stopp? )?(?:(?:einen?|nen?|kleinen|noch) )*(?:moment(?:chen)?|augenblick|sekunde|sekündchen|minute)(?: (?:noch|warten))*|warte?(?: (?:mal|kurz|eben|einen?|nen?|noch|moment|augenblick|sekunde|minute))*|(?:(?:mach|mache) )?(?:(?:mal|bitte|kurz|eine?|ne|kurze?) )*pause|pausiere?|halt (?:mal |bitte )*kurz(?: an)?|halt (?:mal |bitte )*an|bin gleich (?:wieder )?da|bleib(?:e)? kurz dran)'+DANACH,'i');
const WEITER=new RegExp(VORAB+'(?:(?:gut|und|dann)[,\\s]+)*(?:weiter(?: (?:so|geht\'?s|im text))*|(?:red|rede|mach|sprich|erzähle?|erkläre?|lies|fahre?|setze?)(?: (?:ruhig|doch|einfach|gerne?|bitte|mal|da|dort|es|das))* (?:weiter|fort)(?:,? wo (?:du|wir) (?:warst|waren|aufgehört (?:hast|haben)|stehengeblieben (?:bist|sind)|stehen geblieben (?:bist|sind)))?|(?:ich )?bin (?:wieder )?da|(?:da|hier|jetzt) bin ich(?: wieder)?|bin zurück|wo waren wir(?: stehen ?geblieben)?|wo warst du(?: stehen ?geblieben)?|du kannst weiter\\w*|kannst weiter\\w*)'+DANACH,'i');
const ZUSAGE='(?:m+h+m*|mhm+|hm+|aha+|ach ?so|ach ja|ach|ah+|oh+|ja+|jo|jap|jep|jup|okay|ok|genau|richtig|stimmt|verstehe|verstanden|ich verstehe|alles klar|klar|gut|sehr gut|super|cool|toll|schön|sehr schön|prima|perfekt|interessant|wow|krass|echt|wirklich|in ordnung|passt|eben|natürlich|logisch|nicht schlecht|so so|soso|tja|na gut|äh+m*)',ZUSTIMMUNG=new RegExp(`^${ZUSAGE}(?:[,\\s]+${ZUSAGE})*$`,'i');
const FALSCH=/^(?:(?:nein|nee+|nö|ne|doch|halt|stopp?|moment|ach|quatsch|falsch|warte|also|äh+m*)[,\s]+)*(?:nein|nee+|nö|ne|falsch|quatsch|unsinn|blödsinn|(?:das|es) (?:ist|war|stimmt)(?: (?:so|aber|doch|leider|ja|gar|überhaupt|einfach|alles))* (?:nicht(?: (?:richtig|wahr|korrekt|so|ganz richtig))?|falsch|quatsch|unsinn)|stimmt (?:so |aber |doch |gar )*nicht|nicht richtig|so (?:nicht|stimmt das nicht|war das nicht gemeint)|das (?:meinte|meine|wollte) ich (?:so |doch |gar )*nicht|(?:da )?(?:irrst du dich|irren sie sich)|(?:du )?hast mich falsch verstanden|falsch verstanden)(?:[,\s]+(?:so|leo|nein|nee))*$/i;
/* Diese Worte am Anfang lassen ihn sofort verstummen */
const STOPPWORT=/^(?:(?:ja|äh+m*|ach|also|hey|hallo|okay|ok)[,\s]+)*(?:stopp?|halt|ruhe|still|leise|psst+|pscht|nee+|nein|nö|falsch|quatsch|moment|warte?|leo|höre? auf|sei (?:still|ruhig|leise)|genug|schluss|abbrechen|das (?:ist|stimmt) (?:so |aber |doch |gar )?nicht|stimmt (?:so |gar )?nicht)(?![\wäöüß])/i;
const EINZELN=/^(?:lauter|leiser|langsamer|schneller|kürzer|länger|genauer|ausführlicher|einfacher|deutlicher|tiefer|höher|warum|wieso|weshalb|wann|wo|wer|womit|wie ?viele?|wie bitte|bitte was|was|hä|noch ?mal|wiederholen|zurück)$/i,SPRECHTEMPO=/^(?:(?:sprich|rede|bitte|etwas|ein bisschen|mal)[,\s]+)*(?:langsamer|schneller)(?: bitte| sprechen| reden)*$/i;

/* ---- Wann ist ein Satz zu Ende? ---- Vollständige Befehle sofort, offene Enden mit Geduld */
const SCHLUSS=/^(?:stopp?|ende|das war(?:'?s| es| alles)(?: für heute)?|danke[, ]*(?:leo|das war(?:'?s| es| alles))?|auf wiederhören|tschüss?(?: leo)?|genug|nichts(?: mehr)?|schon gut)$/i;
const TRENNV=/^(?:leo[, ]+)?(?:bitte )?(?:ruf|hör|mach|schalt|stell|leg|trag|sag|lies|hak|nimm|füg|schreib|halt|häng|bring|setz|gib|spiel|brich|schau|sieh|teil|richt)\w*\s.+\s(?:an|auf|ab|aus|ein|vor|mit|zu|um|hinzu|dazu|zurück|weiter|weg|nach|bei|los|durch)$/i;
const OFFEN=/(?:^|\s)(?:und|oder|aber|sondern|dass|weil|wenn|ob|als|wie|der|die|das|den|dem|des|ein|eine|einen|einem|einer|mein|meine|meinen|meinem|meiner|dein|deine|mit|ohne|für|auf|an|in|im|am|um|zu|zum|zur|von|vom|bei|beim|nach|vor|über|unter|bis|ab|per|noch|also|äh+m*|hm+|nämlich|ist|sind|hat|kann|soll|möchte|will|erinnere|erinner|schreib|schreibe|sag|frag|ruf|rufe|stell|stelle|setz|setze|spiel|spiele|öffne|übersetze|timer|wecker|termin)$/i;
const RUND=/^(?:tagesbericht|geht nicht ran|keiner da|besetzt|auflegen|leg auf|ja|nein|nö|jep|genau|richtig|stopp?|halt|danke|weiter|lauter|leiser|pause|lagebericht|abendbriefing|wochenvorschau|hilfe|musik aus|nächstes lied|was läuft|wie bitte|noch ?mal|rückgängig|vorlesen|alle|beide|alles|wie spät ist es|wie ?viel uhr ist es|welcher tag ist heute|guten morgen|gute nacht|hallo|senden|abbrechen|erledigt)$|(?:^|\s)(?:minuten?|stunden?|sekunden?|uhr|prozent|euro|heute|morgen|übermorgen|bitte|erledigt|gekauft|einkaufsliste|aufgabenliste|spotify|whatsapp|server|wetter|geburtstag|bescheid|englisch\w*|spanisch\w*|französisch\w*|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag)$/i;
/* „Sag mir, wie spät es ist“: Das Verb am Ende des Nebensatzes schließt ihn ab */
const NEBENSATZ=/^(?!(?:wie|was|wer|wo|wann|warum|wieso|welche\w*)(?![\wäöüß])).*(?<![\wäöüß])(?:ob|dass|wie|was|wer|wo|wann|warum|wieso|welche\w*)\s+(?:\S+\s+)+(?:ist|sind|hat|kann|soll|will)$/i;
/* „Erinnere mich morgen um acht“ und „Timer auf zehn“: Da fehlt noch etwas */
const HALB=/^(?:(?:bitte|dann|und|leo)[,\s]+)*erinner\w* mich(?!.*(?<![\wäöüß])(?:an|dass|daran|ans)(?![\wäöüß]))|(?<![\wäöüß])timer .*(?<![\wäöüß])(?:auf|für|mit|über|von) (?!.*(?:minuten?|stunden?|sekunden?)$)\S+$/i;
/* Wer dazwischen weiterspricht, geht nicht mehr verloren. Darum darf es schnell gehen. */
const geduld=(t,fertig)=>{t=t.trim().replace(/[.,!?]+$/,'');const n=t.split(/\s+/).length;if(mitschrift)return 2600;
 if(einwurf){/* still ist er längst, hier geht es nur darum, ob noch etwas folgt */if(STOPP.test(t)||WARTE.test(t))return fertig?300:800;if(FALSCH.test(t))return 900;if(ZUSTIMMUNG.test(t))return fertig?300:600}
 if(dialog?.art==='nummer')return 1500;if(dolmetsch)return fertig?900:1300;if(TRENNV.test(t))return fertig?380:620;if(OFFEN.test(t)&&!NEBENSATZ.test(t))return 2300;if(HALB.test(t))return 1500;if(RUND.test(t))return fertig?380:650;if(/^(?:schreib|sag|richte|merk|notier|erzähl)/i.test(t))return fertig?1100:1500;
 return duplex()?fertig?(n>12?750:480):(n>12?1100:820):fertig?(n>12?900:650):(n>12?1300:1050)};
const teil=t=>{live=t;/* wer mitschreiben lässt, meint kein Programm */if(huelle&&!mitschrift)STEUER.vorab(t);if(mitschrift){melde('Ich höre');if(mitschrift.teile.length||t)zeigMit(t);if(t)stoss=Math.min(.7,stoss+.25);return knopf()}const m=$('mitschrift'),steht=B.s==='gespraech'&&!!$('log').children.length;if(t)B.l='';else delete B.l;melde(steht&&!t?'Ich höre':'');m.textContent=t?gross(t):steht?'':'Ich höre';m.classList.toggle('leer',!t);m.classList.toggle('lang',t.length>120);if(t)stoss=Math.min(.7,stoss+.25);if('b'in B)blattZeile();knopf()};
const still=ms=>{clearTimeout(uhrStill);uhrStill=setTimeout(ohrStopp,Math.max(60,ms))};
/* Android liefert denselben Satz mehrfach und länger werdend */
const verbinde=l=>{let a='';for(let t of l){t=t.trim();if(!t)continue;const x=a.toLowerCase(),y=t.toLowerCase();a=!a||y.startsWith(x)?t:x.endsWith(y)?a:a+' '+t}return a.replace(/\s+/g,' ')};

/* ---- Das Ohr: ein Lauf, nie zwei ---- */
let ohr=null,ohrGeht=null,ohrNach=0,ohrKurz=0,uhrO=0,marke={i:0,n:0,w:'',z:0},rufAn=false;
const ohrSprache=()=>dolmetsch?LOKAL[dolmetsch.ab]:LOKAL[HAKEN.ohr?.()]||/* js/56-ohrsprache.js: eingestellt, sonst Deutsch */LOKAL[OHRSPRACHE.jetzt()]||'de-DE',erkennung=()=>OHRAPP||!!SR&&!srSperr||eigenes()||diktatLauf();
/* Rufwort auf diesem Gerät: der Baustein im Browser (13-rufwort) oder die eigene App */
const rufBau=()=>{try{return rufOhr.da()?rufOhr:null}catch{return null}},rufDa=()=>kannHuelle('ohr.modus')||!!rufBau();
/* '' heißt zu, 'text' heißt verstehen, 'ruf' heißt: nur das Rufwort auf diesem Gerät */
/* Ist das Rufwort an und wird es auf diesem Gerät erkannt, hört Leo auch in einem verdeckten Tab */
const verdeckt=()=>document.hidden&&!mitschrift&&!OHRAPP&&!(wach&&!MOBIL&&(eigenes()||rufDa()));let rufOffen=false,rufProbe=0;
function ohrSoll(){if(ohrStumm||verdeckt())return'';if(hoert)return'text';if(!erkennung()||!duplex())return'';if(dabei())return dolmetsch&&B.z!=='ruhe'?'':'text';return wach?rufDa()?Date.now()<rufProbe?'text':'ruf':'text':''}
function ohrPflege(){const s=ohrSoll();
 if(ohr&&(s!=='text'||ohr.spr!==ohrSprache()))ohrZumachen();
 if(s!=='text'&&ohrNach){clearTimeout(ohrNach);ohrNach=0}
 if((s==='ruf')!==rufAn){rufAn=!rufAn;const b=rufBau();/* nach einem Ruf läuft der Ton ab „Hey“ lückenlos weiter an die Erkennung */rufOffen=!rufAn&&s==='text'&&!!b?.frisch();try{rufAn?b?.auf():rufOffen||b?.zu()}catch{}if(rufAn&&b)B.o='';else if(!ohr)delete B.o}
 if(!s&&rufOffen){rufOffen=false;try{rufOhr.zu()}catch{}}
 if(s==='text'&&!ohr&&erkennung())ohrAuf();
 zeigOhr()}
const ohrStand=()=>ohrStumm?'stumm':frei||mitschrift||telefonat?'offen':wach||einmal?'bereit':'';
function zeigOhr(){const s=ohrStand();if((B.ohr||'')===s&&zeigOhr.war===s)return;zeigOhr.war=s;if(s)B.ohr=s;else delete B.ohr;if(s&&kannHuelle('ohr.modus'))huelle.tu('ohr.modus',{modus:s}).catch(()=>{});insel()}

/* Mit Echounterdrückung hört das Ohr Leo selbst kaum. Nur, wenn das Mikrofon schon freigegeben ist; gefragt wird dafür nie. */
let mikFrei=false,spur=null,spurNein=false,appPegel=null,messer=null;
const spurLebt=()=>spur?.readyState==='live',mikPruefen=()=>{/* am Handy nähme jeder weitere Zugriff der Erkennung das Mikrofon weg */if(!MOBIL)try{navigator.permissions?.query?.({name:'microphone'}).then(p=>{mikFrei=p.state==='granted';p.onchange=()=>mikFrei=p.state==='granted'},()=>{})}catch{}};
const spurHolen=()=>Promise.race([navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}}).then(s=>{const t=s.getAudioTracks()[0];if(ohr&&!ohrStumm&&!spurLebt())spur=t;else t.stop()}),new Promise(r=>setTimeout(r,500))]).catch(()=>{spurNein=true});
function spurWeg(){try{messer?.c.close()}catch{}messer=null;try{spur?.stop()}catch{}spur=null}
/* Pegel des Nutzers, 0 bis 1: von der App, sonst aus der Tonspur, sonst null */
function ohrPegel(){if(appPegel&&Date.now()-appPegel[0]<500)return appPegel[1];if(eigenes()){const p=ohrwerk.pegel();if(p!=null)return p}if(ohr?.ruf)return rufOhr.pegel();if(!spurLebt()||!('o'in B))return null;
 try{if(messer?.t!==spur){messer?.c.close();const c=new AudioContext(),a=c.createAnalyser();a.fftSize=512;c.createMediaStreamSource(new MediaStream([spur])).connect(a);messer={t:spur,c,a,d:new Uint8Array(512)}}messer.a.getByteTimeDomainData(messer.d);let m=0;for(const v of messer.d)m=Math.max(m,Math.abs(v-128));return Math.min(1,m/90)}catch{return null}}

function ohrAuf(){if(ohr||ohrGeht||ohrNach)return;const o=ohr={spr:ohrSprache(),seit:Date.now(),an:false,zeit:[],l:[],vor:0};marke={i:0,n:0,w:'',z:0};
 if(OHRAPP)return void huelle.tu('ohr.auf',{sprache:o.spr}).then(()=>ohrOffen(o),e=>ohrFehler(o,e?.code==='nicht_erlaubt'?'not-allowed':e?.code==='nicht_da'?'audio-capture':'network'));
 if(!eigenes()&&!diktatLauf()&&!rufBau()?.frisch()&&mikFrei&&!spurNein&&!spurLebt()&&duplex()&&navigator.mediaDevices?.getUserMedia)spurHolen().then(()=>ohr===o&&ohrLos(o));else ohrLos(o)}
function ohrLos(o){let r;try{r=o.r=new(eigenes()?ohrwerk.Ohr:diktatLauf()?DiktatOhr:SR)();r.lang=o.spr;r.interimResults=true;r.continuous=!ANDROID;r.maxAlternatives=1}catch{ohr=null;srSperr=true;zeigSysteme();return hoert?(hoert=false,setz('ruhe'),ohneOhr()):undefined}
 r.onstart=()=>ohrOffen(o);r.onerror=e=>ohrFehler(o,e.error);r.onend=()=>ohrEnde(o);
 r.onresult=e=>{if(ohr!==o)return;ohrOffen(o);if(!srOk){srOk=true;leg('mikfrage',0);mikPruefen()}hoerText(o,Array.from(e.results,(q,i)=>({t:i<marke.i&&!ANDROID?'':q[0].transcript,f:q.isFinal})))};
 const ab=rufBau()?.spur();if(ab)try{o.ruf=true;return void r.start(ab)}catch{o.ruf=false}
 try{if(!eigenes()&&spurLebt()&&!spurNein){o.spur=true;try{r.start(spur)}catch{spurNein=true;o.spur=false;r.start()}}else r.start()}catch{ohr=null;if(hoert){hoert=false;setz('ruhe');melde('Anklicken, dann höre ich zu')}}}
function ohrOffen(o){if(ohr!==o||o.an)return;o.an=true;clearTimeout(uhrO);B.o=''}
/* gewollt geschlossen: Das Mikrofon ist sofort frei. Der nächste Lauf wartet, bis der alte wirklich zu Ende ist. */
function ohrZumachen(){const o=ohr;ohr=null;clearTimeout(ohrNach);clearTimeout(uhrO);ohrNach=0;delete B.o;spurWeg();if(!o)return;if(OHRAPP)return void huelle.tu('ohr.zu').catch(()=>{});
 const r=o.r;if(!r)return;const aus=()=>{if(ohrGeht!==o)return;ohrGeht=null;ohrPflege()};ohrGeht=o;r.onresult=r.onerror=r.onstart=null;r.onend=aus;setTimeout(aus,500);try{r.abort()}catch{ohrGeht=null}}
/* von selbst zu Ende, Safari nach jeder Pause: gleich wieder auf, bei Fehlern mit wachsendem Abstand */
function ohrEnde(o){if(ohr!==o)return;ohr=null;clearTimeout(uhrO);if(duplex())uhrO=setTimeout(()=>{if(!ohr?.an&&!rufAn)delete B.o},350);else delete B.o;const dauer=Date.now()-o.seit,t=live.trim();
 if(hoert&&!duplex()){if(o.genug||ANDROID||!t||!OFFEN.test(t)||TRENNV.test(t)||Date.now()-letztesWort>1800)return ohrZu();vorspann=t}else if(hoert&&t)vorspann=t;
 ohrKurz=dauer<2000&&!o.l.length?ohrKurz+1:0;ohrNach=setTimeout(()=>{ohrNach=0;ohrPflege()},!ohrKurz?120:ohrKurz>6?6e4:Math.min(8e3,300*2**ohrKurz))}
function ohrFehler(o,c){if(ohr!==o)return;const zu=()=>{ohrZumachen();ohrWeg();einwurfWeg();setz('ruhe')};
 if(c==='language-not-supported'&&OHRSPRACHE.kannNicht()){ohrZumachen();return ohrPflege()}
 if((o.spur||o.ruf)&&!o.l.length&&/not-allowed|audio-capture|language-not/.test(c)){if(o.spur)spurNein=true;ohrZumachen();return ohrPflege()}
 if(/not-allowed|service-not-allowed/.test(c)){if(!hoert&&!dabei()){ohrZumachen();wach=false;zeigOhr();return insel()}zu();setzFrei(false);einmal=0;
  if(srOk&&!OHRAPP)return melde('Anklicken, dann höre ich weiter');
  if(++srNein<2&&c==='not-allowed'){leg('mikfrage',Date.now());return melde('Bitte das Mikrofon erlauben, dann noch einmal anklicken')}
  if(!srSperr&&wechsleOhr())return;srSperr=true;zeigSysteme();return diktatLauf()?melde('Noch einmal anklicken, bitte'):ohneOhr()}
 if(/^diktat/.test(c)){hoert?zu():ohrZumachen();setzFrei(false);einmal=0;if(c==='diktat-last')return toast('Einen Moment, dann höre ich wieder zu.');if(c==='diktat-tipp')return melde('Anklicken, dann höre ich weiter');if(c==='diktat-nochmal')return melde('Noch einmal anklicken, bitte');if(c==='diktat-nein')diktat=null;zeigSysteme();return ohneOhr()}
 if(c==='audio-capture'){zu();srSperr=true;return ohneOhr('Ich finde kein Mikrofon an diesem Gerät.')}
 if(c==='language-not-supported'&&dolmetsch){zu();toast(`${SPRACHEN[dolmetsch.ab][0]} versteht dieser Browser nicht. Bitte tippen.`);return tippe(true)}
 if(c==='network'&&!OHRAPP&&!eigenes()&&navigator.onLine!==false&&ohrwerk.da()){const h=hoert||dabei();zu();srSperr=true;zeigSysteme();if(h){toast('Die Erkennung des Browsers antwortet nicht. Ich höre ab jetzt selbst.');ohrLaedt()}else ohrwerk.laden().then(ohrPflege);return}
 if(c==='network'){if(hoert&&!einwurf){zu();setzFrei(false);einmal=0;return toast('Die Spracherkennung hat gerade keine Verbindung.')}if(OHRAPP)ohrEnde(o)}}

/* ---- Gehörtes ---- Die Marke trennt, was schon verarbeitet ist, vom Neuen. */
const buchstaben=w=>lautung(w.join(' ')).join('').length,merkeBis=(x,o)=>{marke={i:x.i,n:x.k+1,w:lautung(x.w).join(' '),z:buchstaben((o.l[x.i]?.t||'').trim().split(/\s+/).slice(0,x.k+1))};o.vor=x.zeit},verbrauche=(a,o=ohr)=>{if(o&&a.length)merkeBis(a.at(-1),o)};
function offeneWorte(o){const l=o.l,a=[],W=l.map(q=>q.t.trim().split(/\s+/).filter(Boolean)),n=Date.now();W.forEach((w,i)=>{const z=o.zeit[i]??=[];w.forEach((_,k)=>z[k]??=n)});
 /* wurde das schon Verarbeitete nachträglich verbessert, bleibt die Trennstelle hinter demselben Wort */
 const w0=W[marke.i],g=k=>lautung(w0[k-1]||'').join(' ');if(marke.n&&w0&&g(marke.n)!==marke.w){const d=[1,-1,2,-2,3].find(d=>marke.n+d>0&&g(marke.n+d)===marke.w);if(d)marke.n+=d;
   /* anders getrennt geschrieben („Einkaufs Liste“): nach der Länge */
   else{let b=marke.n,ab=99;for(let k=1;k<=w0.length;k++){const u=Math.abs(buchstaben(w0.slice(0,k))-marke.z);if(u<ab)[b,ab]=[k,u]}if(ab<4)marke.n=b}}
 for(let i=marke.i;i<W.length;i++)for(let k=i===marke.i?marke.n:0;k<W[i].length;k++)a.push({w:W[i][k],i,k,zeit:o.zeit[i][k]});return a}
function hoerText(o,l){if(ohr!==o||ohrStumm)return;o.l=ANDROID&&!OHRAPP&&!eigenes()?[{t:verbinde(l.map(q=>q.t)),f:l.at(-1)?.f}]:l;o.fertig=!!o.l.at(-1)?.f;merkEigen();hoerWorte(offeneWorte(o),o)}
/* Die Erkennung des Browsers ist gesperrt, das eigene Gehör kann übernehmen */
function wechsleOhr(){if(!ohrwerk.da()||eigenes())return false;srSperr=true;zeigSysteme();ohrLaedt();return true}
/* Das eigene Gehör lädt einmal, danach liegt es auf dem Gerät. Der Zug nach dem Laden gehört wieder dem Nutzer. */
let ohrHolt=false;async function ohrLaedt(){if(ohrHolt)return;ohrHolt=true;const mb=n=>Math.round(n/1e6),aus=t=>{ohrHolt=false;setzFrei(false);einmal=0;setz('ruhe');ohneOhr(t)};leg('mikfrage',Date.now());
 try{await ohrwerk.mikrofon()}catch(e){return aus(/NotFound|NotReadable/.test(e?.name)?'Ich finde kein Mikrofon an diesem Gerät.':'Das Mikrofon ist hier nicht freigegeben.')}
 leg('mikfrage',0);if(!ohrwerk.bereit())melde(`Mein Gehör lädt einmalig ${ohrwerk.groesse()} MB`);
 if(!await ohrwerk.laden((a,b)=>{if(ohrHolt&&!hoert)melde(a<b?`Mein Gehör lädt, ${mb(a)} von ${mb(b)} MB`:'Mein Gehör wird eingerichtet')}))return aus(ohrwerk.stand()==='langsam'?'Dieses Gerät rechnet zu langsam, um selbst zu verstehen.':'Mein Gehör ließ sich nicht laden.');
 ohrHolt=false;melde('');zeigSysteme();setzFrei(true);hoere()}
const nochmalHoeren=()=>{if(ohr?.l.length)hoerWorte(offeneWorte(ohr),ohr)};
/* spricht oder denkt Leo, oder steht seine Antwort unmittelbar bevor? */
const redet=()=>{try{return!!rede&&!rede.fertig}catch{return false}},phase=()=>hoert?'hoert':B.z==='spricht'?'spricht':B.z==='denkt'||redet()?'denkt':'ruhe';
function hoerWorte(a,o){if(!a.length)return;if(hoert)return zuhoeren(a,o);const p=phase();
 if(atem)return zuruf(a,o)||a.length>12&&verbrauche(a,o);
 if(!dabei()){if(p!=='ruhe'&&zuruf(a,o))return;return wach?suchRuf(a,o):verbrauche(a,o)}
 if(p==='ruhe'){if(!duplex())return;if(frei||mitschrift||telefonat)return hoere(true);if(!fremdAb)return rueckfrage()?undefined:suchRuf(a,o)}
 dazwischen(a,o)}
/* Der Nutzer ist dran: Text zeigen und auf das Satzende warten */
function zuhoeren(a,o){if(einwurf?.wartet){let s=a.length-1;while(s>0&&a[s].k&&a[s].zeit-a[s-1].zeit<450)s--;if(s){verbrauche(a.slice(0,s),o);a=a.slice(s)}if(!zaehltBeimWarten(a.map(x=>x.w).join(' '))){if(o.fertig)verbrauche(a,o);if(live){teil('');melde('Ich warte');still(9e4-(Date.now()-einwurf.wartet))}return}}
 const r=nurNutzer(a),w0=r.text||(einwurf?'':r.schwach),w=o.ruf&&!vorspann?rufOhr.ohneRuf(rufText=w0):w0,t=(vorspann?verbinde([vorspann,w]):w).trim();
 /* es war doch nur sein eigenes Echo */
 if(!t){if(o.fertig&&!r.schwach&&!o.ruf)echoWeg(a,o);if(live){teil('');einwurf?still(700):langStill()}return}
 if(t!==live){letztesWort=Date.now();teil(t)}still(geduld(t,o.fertig)-(Date.now()-letztesWort))}
function ohrStopp(){clearTimeout(uhrStill);if(!hoert)return;if(!duplex()&&ohr?.r){ohr.genug=true;try{ohr.r.stop()}catch{}clearTimeout(uhrEnde);uhrEnde=setTimeout(ohrZu,280)}else ohrZu()}
function ohrWeg(){hoert=false;if(ohr)ohr.ruf=false;live=vorspann='';clearTimeout(uhrStill);clearTimeout(uhrEnde);if(ohr)duplex()?verbrauche(offeneWorte(ohr)):ohrZumachen()}
/* „Hey Leon, kommst du mit?“ klang nach „Hey Leo“, im Text steht aber ein anderer Name: Das galt nicht Leo, also kein Wort dazu */
let rufText='';const falscherRuf=t=>/^\s*(?:hey+|hi|hei|hallo|na|du)[,.!\s]+[A-ZÄÖÜ][\wäöüß-]+/.test(t)&&!rufOhr.bestaetigt(t,true);
/* „Elio, wie spät ist es?“: Kommt der Ruf erst spät ins Reine, steht er noch vor dem Satz */
const ohneKleb=t=>t.trim().replace(KLEBVORN,'');
function ohrZu(){if(!hoert)return;const t=ohneKleb(live),e=einwurf,f=!!ohr?.ruf&&falscherRuf(rufText);rufText='';ohrWeg();if(f&&!frei){einmal=0;if(e)return weiterReden(e);setz('ruhe');melde('');return ansagen()}if(!e)setz('ruhe');gehoert(t,e)}
function gehoert(t,e){if(mitschrift){if(t){stillen=0;mitGehoert(t)}else stillen++;if(mitschrift){if(stillen>25)return mitschriftAus();hoere(true)}return}
 if(telefonat){if(e&&(!t||ZUSTIMMUNG.test(t)&&!rueckfrage()))return weiterReden(e);const u=e?unterbrich():null;letzteUnterbrechung=null;if(e){einwurfWeg();mundZu();setz('ruhe')}return t?telefonat.gehoert(t,u):duplex()?undefined:hoere(true)}
 if(e)return einordnen(t,e);
 if(!t){if(!duplex()&&(frei||dialog)&&++stillen<2)return hoere(true);setzFrei(false);einmal=0;if(dialog?.art==='ja'||dialog?.art==='text')melde(wach?'„Hey L.E.O.“, um zu antworten':'Anklicken, um zu antworten');if(!('a'in B)&&!$('log').children.length)geh('zentrale');return ansagen()}
 stillen=0;getippt=false;const k=t.replace(/[.!?,]+$/,'');if(frei&&!dialog&&anAndere(k))return hoere(true);if(!dialog&&SCHLUSS.test(k)&&!(dolmetsch&&!/^(?:stopp?|ende|das war|schluss)/i.test(k))){setzFrei(false);if(dolmetsch)return void dolmetschAus()}frage(t)}

/* öffnet das Ohr für den Nutzer; auto heißt: ohne Klick, nach einer Antwort oder Rückfrage */
function hoere(auto){if(hoert)return;
 if(auto){if(ohrStumm||verdeckt()||!(frei||mitschrift||telefonat||rueckfrage()))return}
 else{halt();stillen=0;if(ohrStumm)stummSchalten(false,1);clearTimeout(ohrNach);ohrNach=ohrKurz=0;if(ohr)verbrauche(offeneWorte(ohr))}
 if(eigenes()&&!ohrwerk.bereit()&&!auto)return void ohrLaedt();
 if(erkennung()){dranSein(auto);ohrPflege();return nochmalHoeren()}
 ohneOhr()}
const langStill=auto=>still(mitschrift?2e4:!duplex()?auto?dialog?9000:6500:9000:telefonat?12e4:frei?3e5:9000);
function dranSein(auto){hoert=true;live=vorspann='';setz('hoert');teil('');if(!auto)klang(...TON.an);langStill(auto)}

/* Claude-Diktat mit den Griffen der Browser-Erkennung. Beginnen darf es nur im Klick selbst, danach läuft es weiter, auch während Leo spricht. */
class DiktatOhr{lang='de-DE';fest=[];teil='';
 start(){DiktatOhr.da=this;const meins=()=>DiktatOhr.da===this;Promise.resolve(diktat.start(spracheAus?{}:{language:this.lang.slice(0,2)})).then(()=>meins()&&this.onstart?.(),e=>{if(!meins())return;DiktatOhr.da=null;const c=e?.code||'';let f=c==='no_gesture'?'tipp':c==='rate_limited'?'last':/not_granted|unavailable/.test(c)?'nein':'weg';if(c==='unavailable'&&!spracheAus){spracheAus=true;f='nochmal'}this.onerror?.({error:'diktat-'+f})})}
 zeig(){this.onresult?.({results:[...this.fest.map(t=>({0:{transcript:t},isFinal:true})),...(this.teil?[{0:{transcript:this.teil},isFinal:false}]:[])]})}
 ende(){if(this.aus)return;this.aus=true;if(DiktatOhr.da===this)DiktatOhr.da=null;this.onend?.()}
 stop(){const z=()=>this.ende();Promise.resolve(diktat?.stop?.()).then(z,z)}abort(){this.stop()}}
function diktatDa(v){diktat=v;if(!v)return;delete B.k;v.onPartial(({text})=>{const o=DiktatOhr.da;if(o){o.teil=text||'';o.zeig()}});v.onFinal(({text})=>{const o=DiktatOhr.da;if(o){o.teil='';if(text)o.fest.push(text);o.zeig()}});v.onState(({state})=>{const o=DiktatOhr.da;if(o&&state==='idle')setTimeout(()=>o.ende(),80)})}
/* Kein Mikrofon in dieser Ansicht: dann wird geschrieben */
function ohneOhr(t){setzFrei(false);const erst=!('k'in B);B.k='';tippe(true);zeigListen();if(t)toast(t);else if(erst)toast(OHNEOHR,0,0,9e3)}
const OHNEOHR='Das Mikrofon ist in dieser Ansicht gesperrt. '+(MOBIL?'Diktieren geht über die Tastatur, ich schicke es von selbst ab.':'Schreiben geht immer.');
/* Das Tastenkürzel der Apps: sprechen, L.E.O. unterbrechen, aufhören. Danach wartet er wieder auf seinen Namen. */
function anruf(){if(!frei||mitschrift)return taste();if(/denkt|spricht/.test(B.z)||live.trim())return taste(true);if(dolmetsch){dolmetsch=null;tat()}setzFrei(false);halt();klang(...TON.aus);if(!('a'in B))geh('zentrale');ohrPflege();insel()}
/* mitte: auf das Hologramm getippt. Im Gespräch unterbricht das Leo, es legt nie auf. */
function taste(mitte){mitte=mitte===true;if(ohrHolt)return;if(!ohrDa()&&bereit&&!srDa()){ohneOhr();return}if(alarme.size&&!hoert){alarmAus();halt();return}if(ohrStumm)stummSchalten(false,1);
 if(hoert){if(mitschrift)mitschriftAus();else if(live.trim())ohrStopp();else if(mitte&&frei)return;else{setzFrei(false);halt();if(!('a'in B)&&!$('log').children.length)geh('zentrale');klang(...TON.aus)}return}
 if(/denkt|spricht/.test(B.z)){const f=B.z==='spricht'||mitte&&frei;if(f)unterbrich();halt();if(f){setzFrei(true);hoere()}else{setzFrei(false);klang(...TON.aus)}return}
 getippt=false;tippe(false);setzFrei(true);hoere()}

/* ---- Stumm, bereit, offen ---- */
/* Stumm heißt: Mikrofon aus und freigegeben, auch nach einem Neustart. L.E.O. redet zu Ende. Eine laufende Mitschrift ruht so lange. */
let stummVon=0,stummUhr=0;const stummSatz=()=>toast(ohrStumm?ds('Sie sind stumm.','Du bist stumm.')+' Ich höre nichts mehr.':frei?'Ich höre '+ds('Sie','dich')+' wieder.':wach?'Ich höre auf „Hey L.E.O.“.':'Auf das Hologramm tippen, dann höre ich zu.');
function stummSchalten(an=true,leise){an=!!an;if(an===ohrStumm)return;ohrStumm=an;leg('stumm',an);clearTimeout(stummUhr);leg('stummbis',0);stummVon=an&&frei?Date.now():0;if(an){const e=einwurf;if(hoert&&mitschrift&&live.trim())mitGehoert(live);if(hoert)ohrWeg();setzFrei(false);einmal=0;if(e)weiterReden(e);else if(B.z==='hoert')setz('ruhe');ohrZumachen()}
 ohrPflege();if(!leise){klang(...(an?TON.aus:TON.an));stummSatz()}}
/* Der Nutzer schaltet sich stumm wie am Telefon: Lief gerade ein Gespräch, geht es beim Aufheben weiter. Ohne Rufwort hört L.E.O. danach gleich zu, sonst bliebe er taub. */
function michStumm(an=!ohrStumm,leise){const g=!an&&(stummVon&&Date.now()-stummVon<18e5||!wach&&ohrDa()&&!('k'in B));if(g&&ohrStumm){stummSchalten(false,1);getippt=false;setzFrei(true);if(B.z==='ruhe')hoere(true);ohrPflege()}else stummSchalten(an,1);klang(...(an?TON.aus:TON.an));if(!leise)stummSatz()}
/* Der Knopf „Stumm“ und Alt+M: Wen L.E.O. hört, der schaltet sich stumm. Wen er nicht hört, auch ohne dass jemand stumm geschaltet hat, dem hört er ab jetzt zu. */
function stummKnopf(leise){ohrZeile();if(B.mik!=='aus'||ohrStumm&&(wach||stummVon&&Date.now()-stummVon<18e5))michStumm(!ohrStumm,leise);else if(B.z==='ruhe'||!ohrDa())taste();else{stummSchalten(false,1);getippt=false;setzFrei(true);ohrPflege();klang(...TON.an)}ohrZeile()}
/* Auf Zeit: Danach wartet er nur wieder auf seinen Namen, er hört nie ungefragt mit. */
const stummStell=b=>{clearTimeout(stummUhr);leg('stummbis',b);stummUhr=setTimeout(()=>{if(!ohrStumm)return;stummVon=0;stummSchalten(false,1);klang(...TON.an);toast(wach?'Die Zeit ist um. Ich höre wieder auf „Hey L.E.O.“.':'Die Zeit ist um. Auf das Hologramm tippen, dann höre ich zu.')},Math.min(2147e6,Math.max(0,b-Date.now())))};
/* Freies Gespräch: bis „Das war’s“, Stummschalten oder fünf Minuten Stille es beenden */
function bleibDran(an=true){if(an){if(ohrStumm)stummSchalten(false,1);getippt=false;setzFrei(true)}else setzFrei(false);ohrPflege()}
/* „Schreib mit“, „Hör dir meinen Vortrag an“, Untertitel: Wer das verlangt, will gehört werden */
const zuhoerenAn=()=>{if(ohrStumm)stummSchalten(false,1);setzFrei(true)};
/* Rufwort im Browser: nur mit Zustimmung, solange die Seite geöffnet ist, auch verdeckt. In der eigenen App ist es die Vorgabe. */
const rufEin=()=>{if(ohrStumm)stummSchalten(false,1);wach=true;ohrPflege();if(ohrwerk.da())ohrwerk.laden().then(ohrPflege);return'Ab jetzt genügt „Hey L.E.O.“.'};
function rufwortAn(){if(OHRAPP)return rufEin();if(!erkennung()||diktatLauf())return'Dafür brauche ich das Mikrofon, und das ist in dieser Ansicht nicht frei.';if(MOBIL)return'Auf dem Telefon lässt der Browser dauerndes Zuhören nicht zuverlässig zu. Ein Fingertipp auf das Hologramm genügt.';
 return fragJa(ohrwerk.da()?`Dann bleibt das Mikrofon offen, solange diese Seite geöffnet ist, auch im Hintergrund. Verstanden wird alles auf diesem Gerät, kein Ton verlässt es.${ohrwerk.bereit()?'':` Dafür lädt mein Gehör einmalig ${ohrwerk.groesse()} Megabyte.`} Einverstanden?`:rufBau()?'Dann bleibt das Mikrofon offen, solange diese Seite geöffnet ist, auch im Hintergrund. „Hey L.E.O.“ erkenne ich auf diesem Gerät, erst was danach kommt, schickt der Browser zur Erkennung an seinen Anbieter. Einverstanden?':'Dann bleibt das Mikrofon offen, solange diese Seite sichtbar ist, und der Browser schickt das Gehörte zur Erkennung an seinen Anbieter. Einverstanden?',()=>{E.rufwort=true;sichere();return rufEin()},'Dann nur auf Klick.')}
/* Nach den ersten gesprochenen Antworten einmal anbieten, höchstens zweimal insgesamt. Der Klick ist die Zustimmung. */
function rufAngebot(){const n=lies('rufgefragt',0);if(OHRAPP||MOBIL||E.rufwort||ohrStumm||getippt||dialog||telefonat||mitschrift||n>1||Date.now()-lies('rufgefragtam',0)<864e5||!ohrwerk.da())return;leg('rufgefragt',n+1);leg('rufgefragtam',Date.now());
 setTimeout(()=>toast('Künftig genügt „Hey L.E.O.“: Das Mikrofon bleibt offen, kein Ton verlässt das Gerät.','Einschalten',()=>{E.rufwort=true;sichere();zeigAlles();toast(rufEin())},2e4),900)}
function rufwortAus(){if(OHRAPP)return stummSchalten(true,1);E.rufwort=false;wach=false;leg('einst',E);ohrPflege();zeigAlles();insel()}
const blattWennNoetig=()=>{if('b'in B&&!['Plan','Finanzen','Heute'].includes(B.b))blatt()};

/* „Hey Leo“ am Satzanfang. Hinter „Hey“ großzügig bei Hörfehlern, sonst streng. */
const RUFANLAUF='^(?:(?:äh+m*|hm+|ja|so|also|ach|na|gut|okay|ok|und)[,.!\\s]+){0,2}',RUFENDE='(?![\\wäöüß\'’-])[,.!?:\\s]*',RUFSTRENG='(?:leo|l\\.\\s?e\\.\\s?o\\.?|lio|le[- ]o|leeo|leoh|léo|leos)',
 /* in einem Wort geschrieben: „Helio, wie spät …“, „Hileo“, „Kelio“ */
 RUFKLEB='(?:h(?:ey|ei|ay|ai|i|e|ä)|k(?:ey|ei|ay|e|a|y)|t(?:e|ay)|d(?:e|ay)|e|ei|ey|a|ä|ae|ay|pa)-?(?:leo|lio)';
const HEYLEO=new RegExp(RUFANLAUF+'(?:(?:hey+|hej|hei|he|hay|hai|hi|ey|key|hä)[,.!\\s]+(?:'+RUFSTRENG+'|(lea))|'+RUFKLEB+'|(?:hallo|moin|okay|ok|servus|guten (?:morgen|tag|abend))[,.!\\s]+'+RUFSTRENG+')'+RUFENDE,'i');
const KLEBVORN=new RegExp('^\\s*'+RUFKLEB+'\\s*[,.!?]\\s*(?=\\S)','i'),NURLEO=new RegExp('^'+RUFSTRENG+RUFENDE,'i'),SAGTWAS=/^(?:ist|hat|war|waren|sind|kann|soll|will|oder|und|wird|heißt|bedeutet|mit|ohne|aus|besteht|gibt|als|im|in|bei)(?![\wäöüß])/i,TUWORT=/^(?:schalt|dreh|öffn|nimm|gib|hör|bleib|pack|hak|trag|plan|buch|füg|häng|leg|nenn|berechn|wiederhol|vergleich|pausier|sprich|red)\w*\s+\S/i;
const ohneRuf=t=>{const m=t.match(HEYLEO)||t.match(NURLEO);return m?t.slice(m[0].length).trim():t.trim()};
let uhrRuf=0;
/* In „bereit“ zählt nur das Rufwort. Alles andere wird sofort verworfen: nicht gezeigt, nicht gespeichert, nicht gesendet. */
function suchRuf(a,o){clearTimeout(uhrRuf);const eigenes=Date.now()-redeZeit<2500?nurNutzer(a).art:null;let start=-1;
 for(let s=0;s<a.length;s++){const davor=s?a[s-1].zeit:o.vor,pause=a[s].zeit-Math.max(davor,o.seit);if(!(a[s].k===0||pause>=600||s&&/[.!?]$/.test(a[s-1].w)))continue;start=s;const t=a.slice(s).map(x=>x.w).join(' ');let m=t.match(HEYLEO),rest;
  /* ein undeutlicher Ruf: Hier zählt auch, was die Erkennung sonst noch aus „Hey Leo“ macht */
  if(!m&&o.ruf&&!s&&rufOhr.bestaetigt(t,false)){rest=rufOhr.ohneRuf(t);m=[t.slice(0,t.length-rest.length)]}
  if(m){rest=t.slice(m[0].length).trim();if(m[1]&&rufnamen().has(m[1].toLowerCase()))m=null}
  else if(pause>=1200&&(m=t.match(NURLEO))){rest=t.slice(m[0].length).trim();if(SAGTWAS.test(rest)||!(NEUEBITTE.test(rest)||istFrage(rest+' ')&&/\s\S/.test(rest)||TUWORT.test(rest)))m=null}
  if(!m)continue;const n=m[0].trim().split(/\s+/).length;if(eigenes&&!eigenes.slice(s,s+n).includes('f'))continue;
  /* „Hey Leo“ ohne Weiteres kann noch „Hey Leon“ oder „Hey Leonie“ werden: einen Augenblick warten */
  if(!rest&&!o.sicher&&!o.fertig){o.sicher=true;uhrRuf=setTimeout(nochmalHoeren,250);return}
  o.sicher=false;o.ruf=false;rufProbe=0;merkeBis(a[s+n-1],o);return gerufen({imLauf:true})}
 o.sicher=false;/* undeutlicher Ruf, und im Text steht etwas anderes: wieder auf das Rufwort warten */if(rufProbe&&o.fertig){rufProbe=0;verbrauche(a,o);return ohrPflege()}/* nur was noch ein Rufwort werden kann, bleibt kurz stehen */
 if(start<0||a.length-start>5)verbrauche(a,o);else if(start)merkeBis(a[start-1],o)}
/* Jemand hat „Hey Leo“ gesagt. rest ist, was im selben Atemzug folgte. */
function gerufen({rest='',imLauf=false,quelle='',sicher=true}={}){if(ohrStumm)return;
 /* undeutlich: still nachlesen, ob es im Text steht. Zu sehen und zu hören ist davon nichts. */
 if(quelle==='geraet'&&!sicher){if(hoert||phase()!=='ruhe')return rufOhr.pause(false);rufProbe=Date.now()+4500;return ohrPflege()}if(!hoert&&phase()!=='ruhe'){einmal=1;getippt=false;return insWort(rest)}if(hoert)return;
 if(!frei)einmal=1;getippt=false;stillen=0;blattWennNoetig();welle(0);hoert=true;live=vorspann='';setz('hoert');teil('');still(7000);if(rest){vorspann=rest.trim();letztesWort=Date.now();teil(vorspann);still(geduld(vorspann,false))}
 ohrPflege();if(imLauf)nochmalHoeren();const n=nr,lang=Date.now()-rufAm>18e4;rufAm=Date.now();setTimeout(()=>{if(!hoert||live||n!==nr)return;klang(...TON.an);if(lang&&rufGrussDran())antworte(`${gruss()}${anrede()}. Wie kann ich helfen?`,true)},650)}
/* „Hey Leo“ allein, nach einer Pause: Er meldet sich, und das Ohr geht danach von selbst wieder auf. Kurz hintereinander genügt der Ton. */
let rufAm=0;const rufGrussDran=()=>E.rufgruss!==false&&!frei&&!dialog&&!telefonat&&!mitschrift&&!dolmetsch&&!stumm();

/* ---- Eigenes Echo ---- Was Leo sagt, kommt über den Lautsprecher zurück und darf nie als Rede des Nutzers gelten. */
const eigen=[];let echoDa=0,echoNein=0,echoMund='',redeAb=0,echoRest=[],echoRestZeit=0;
const FUNK=new Set('der die das den dem des ein eine einen einem einer eines und oder aber ist sind war ich du er sie es wir ihr mich dich sich mir dir ihm ihn uns euch zu zum zur in im an am auf aus bei mit von vom fuer um ab nach vor ueber unter bis dass wenn weil ob als wie was da dann so ja nein doch mal noch schon auch nur sehr hier dort nicht kein keine hat habe haben wird werden kann aeh aehm hm also na'.split(' '));
const lautung=t=>alsZiffern(String(t).toLowerCase().replace(/(\d)\.(?=\d{3}(?!\d))/g,'$1').replace(/(\d)[:.,](?=\d)/g,'$1 ').replace(/%/g,' prozent ').replace(/€/g,' euro ').replace(/°/g,' grad ')).replace(/ä/g,'ae').replace(/ö/g,'oe').replace(/ü/g,'ue').replace(/ß/g,'ss').replace(/[^\w\s]|_/g,' ').split(/\s+/).filter(Boolean);
/* andere Stimme, anderer Lautsprecher: neu prüfen, ob er sich selbst hört */
/* nur wo der Browser zuhört: Safaris Kern fragt dafür sofort alle Tongeräte ab, und antwortet der Tondienst des Mac nicht, steht so lange die ganze App */if(!OHRAPP)navigator.mediaDevices?.addEventListener?.('devicechange',()=>echoNein=0);
function merkEigen(){const n=Date.now(),m=rede?.weg;if(m&&m!==echoMund){echoMund=m;echoNein=0}if(B.z==='spricht'&&!hoert){if(n-redeZeit>1500)redeAb=n;else if(ohr?.an)echoNein+=Math.min(150,n-redeZeit);redeZeit=n}const s=gesprochen().satz,e=eigen.at(-1);if(s)e?.t===s?e.bis=n:eigen.push({t:s,bis:n});while(eigen.length&&n-eigen[0].bis>6500)eigen.shift()}
/* Echo kann nur sein, was beim Hören noch klang. Sagt der Nutzer etwas nach, das länger her ist („Dolmetscher aus beendet es.“ „Dolmetscher aus“), gehört es ihm. */
const eigenText=ab=>{const l=gesprochen().letzte;return[...eigen.filter(e=>!l.some(v=>v[1]===e.t)).map(e=>[e.bis,e.t]),...l.map(([z,t])=>[Math.max(z+800,eigen.findLast(e=>e.t===t)?.bis||0),t])].filter(v=>v[0]>=ab).map(v=>v[1]).join(' ')};
/* wie gut passt ein gehörtes Wort zu einem gesagten? Das letzte kann noch unfertig sein. */
const passtWort=(h,g,letztes)=>{if(h===g)return FUNK.has(h)?1.2:3;if(letztes&&h.length>2&&g.startsWith(h))return 1.6;if(h.length<4||g.length<4||FUNK.has(h)||FUNK.has(g))return 0;if((h.startsWith(g)||g.startsWith(h))&&Math.abs(h.length-g.length)<4)return 2.2;return aehnlich(h,g)<=(Math.min(h.length,g.length)>6?2:1)?2.2:0};
/* beste Zuordnung in gleicher Reihenfolge, Zusammenhängendes zählt mehr. Liefert je Wort die Stelle im Gesagten oder -1. */
function echoStellen(H,G){const n=H.length,m=G.length,F=[],M=[];for(let i=0;i<=n;i++){F.push(new Float32Array(m+1));M.push(new Float32Array(m+1))}
 for(let i=1;i<=n;i++)for(let j=1;j<=m;j++){const g=passtWort(H[i-1],G[j-1],i===n);M[i][j]=g?g+Math.max(F[i-1][j-1],M[i-1][j-1]?M[i-1][j-1]+.6:0):0;F[i][j]=Math.max(F[i-1][j],F[i][j-1],M[i][j])}
 const s=Array(n).fill(-1);let i=n,j=m,fest=false;while(i>0&&j>0){if(fest||M[i][j]&&M[i][j]===F[i][j]){s[i-1]=j-1;fest=M[i-1][j-1]>0&&M[i-1][j-1]+.6>=F[i-1][j-1];i--;j--}else if(F[i-1][j]>=F[i][j-1])i--;else j--}return s}
/* Trennt Gehörtes in Echo (e), einzelne zufällige Treffer (s) und Worte des Nutzers (f). kurz: nur diese Worte; text: mit dem, was dazwischen gehört. */
function nurNutzer(a){const art=a.map(()=>'f'),aus=()=>{const w=i=>a[i].w,F=[...a.keys()].filter(i=>art[i]==='f'||art[i]==='r'),schwach=a.filter((_,i)=>art[i]==='s').map(x=>x.w).join(' ');if(!F.length)return{text:'',kurz:'',schwach,n:0,inhalt:0,stopp:false,art};
  const kurz=F.map(w).join(' '),l=[];let i=F[0];while(i&&art[i-1]==='s'&&F[0]-i<2)i--;for(;i<a.length;i++){if(art[i]!=='e'){l.push(w(i));continue}let j=i;while(art[j+1]==='e')j++;if(j-i<3&&(j+1<a.length||l.length>1))for(let k=i;k<=j;k++)l.push(w(k));i=j}
  const k=kurz.replace(/[.,!?]+$/,''),steuer=[STOPP,WARTE,WEITER,ZUSTIMMUNG,FALSCH].some(r=>r.test(k));return{text:steuer?kurz:l.join(' '),kurz,schwach,n:F.length,inhalt:F.filter(i=>art[i]==='f'&&lautung(w(i)).some(s=>!FUNK.has(s))).length,stopp:STOPPWORT.test(kurz),art}};
 /* Bis hierher kann noch sein Nachhall kommen. War von diesem Satz bisher nichts zu hören, kommt auch der Rest nicht mehr: Dann greift der Nutzer seine Worte auf („Heute oder morgen?“ „Morgen“). */
 let bis=0,weit;const hallt=echoDa>=redeAb,nachhall=redeZeit+(!hallt&&redeZeit-redeAb>1200?500:900);while(bis<a.length&&a[bis].zeit<=nachhall)bis++;
 /* Eine langsame Erkennung liefert das Ende seines Satzes noch später. Als Echo gilt es dann nur, wenn es nahtlos an Echo anschließt. */
 weit=bis;if(hallt)while(weit<a.length&&a[weit].zeit<=redeZeit+2500)weit++;const G0=weit?lautung(eigenText(a[0].zeit-2600)):[];if(!G0.length)return aus();
 const vorn=Date.now()-echoRestZeit<3000?echoRest:[],H=[...vorn],wo=vorn.map(()=>-1);for(let i=0;i<weit;i++)for(const s of lautung(a[i].w)){H.push(s);wo.push(i)}if(H.length===vorn.length)return aus();
 /* zusammen oder getrennt geschrieben ist dasselbe */
 const inH=new Set(H),inG=new Set(G0),paar=new Map(H.slice(1).map((h,i)=>[H[i]+h,[H[i],h]]));let G=G0.flatMap(g=>!inH.has(g)&&paar.get(g)||[g]);G=G.flatMap((g,i)=>{const z=g+(G[i+1]||'');return inH.has(z)&&!inG.has(z)?[z]:[g]});
 const st=echoStellen(H,G),L=[];let l=null;st.forEach((j,g)=>{if(j<0)return;if(l&&g-l.g<3&&j-l.j<4){l.w.push(g);l.g=g;l.j=j}else L.push(l={w:[g],g,j,ab:j})});
 /* war bisher gar nichts von ihm zu hören (Kopfhörer), gilt nur ein ganzer nachgesprochener Satz als Echo */
 const taub=echoNein>2500,echt=L.filter(l=>wo[l.w[0]]<bis&&(taub?l.w.length>2&&l.w.length>=H.length*.8:l.w.length>2||l.w.length===2&&l.w.some(g=>!FUNK.has(H[g])))),punkte=a.map(()=>[0,0]);
 if(echt.length){echoDa=Date.now();echoNein=0}
 for(const l of L){const e=echt.includes(l);for(let g=l.w[0];g<=l.g;g++)if(wo[g]>=0&&(l.w.includes(g)||e))punkte[wo[g]][e?0:1]++}
 for(let i=0;i<weit;i++){const g=lautung(a[i].w).length;if(!g){art[i]=i?art[i-1]:'e';continue}const[e,s]=punkte[i];art[i]=e*2>=g?'e':i<bis&&(e+s)*2>=g?'s':'f'}
 /* ein einzelnes Wort am Rand des Echos ist meist ein Hörfehler: erst abwarten, was folgt */
 const vorE=vorn.length&&echt.some(l=>wo[l.w[0]]<0);for(let i=0;i<weit;i++){if(art[i]!=='f'||art[i-1]==='f'||art[i+1]==='f'||STOPPWORT.test(a[i].w))continue;const v=i?art[i-1]==='e':vorE,h=art[i+1]==='e';if(v&&h||h&&!i&&echt[0]?.ab>0)art[i]='e';else if(v&&(i===a.length-1||h))art[i]='r'}
 return aus()}
const echoWeg=(a,o)=>{echoRest=a.slice(-5).flatMap(x=>lautung(x.w));echoRestZeit=Date.now();verbrauche(a,o)};

/* ---- Dazwischenreden ---- */
let leise=false,fremdAb=0,fremdWort='',uhrLeise=0,uhrNach=0;
const leiseAus=()=>{clearTimeout(uhrLeise);clearTimeout(uhrNach);fremdAb=0;fremdWort='';if(leise){leise=false;mundLeise(false)}};
/* Steht eine Frage von Leo offen, die der Nutzer schon gehört hat? Ein „ja“ davor ist nur ein Nicken. */
function rueckfrage(){const t=gesprochen().ganz.trimEnd(),da=gehoertBis()>=([0,...satzEnden(t+' ')].filter(i=>i<t.length).at(-1)||0);return da&&(dialog&&dialog.art!=='entwurf'?Date.now()-dialog.zeit<18e4:!getippt&&/\?["“”]?$/.test(t))}
/* Während Leo eine getippte Bitte beantwortet oder etwas ansagt, zählt nur ein klares Halt */
const KLARHALT=/^(?:(?:hey |okay )?leo[,\s]+)?(?:stopp?(?: alles)?|halt|ruhe|still|psst+|pscht|sei (?:still|ruhig|leise)|leise|höre? auf|genug|abbrechen|schluss)[.!]?$/i;
function zuruf(a,o){const r=nurNutzer(a);if(r.n&&LEITSTAND.istStopp(r.kurz)){verbrauche(a,o);frage('Stoppe alles');return true}if(!r.n||!KLARHALT.test(r.kurz))return false;verbrauche(a,o);halt();return true}
/* Leo spricht oder denkt, und jemand sagt etwas. Beim ersten fremden Wort leiser, bei einem Einwurf still. */
function dazwischen(a,o){const r=nurNutzer(a),n=Date.now();if(!r.n){if(!leise)fremdAb=0;if(o.fertig&&!r.schwach||a.length>24)echoWeg(a,o);return}
 if(!fremdAb)fremdAb=n;if(B.z==='spricht'&&!leise){leise=true;mundLeise(true)}
 const k=r.kurz.replace(/[.,!?]+$/,'');if(k!==fremdWort){fremdWort=k;letztesWort=n;clearTimeout(uhrLeise);uhrLeise=setTimeout(nichtsWeiter,800)}
 if(!r.stopp){const zusage=ZUSTIMMUNG.test(k)&&!rueckfrage(),denkt=phase()!=='spricht';if(zusage&&o.fertig){leiseAus();return echoWeg(a,o)}if(zusage||!(r.inhalt>1||r.n>2&&r.inhalt||r.n>3||(denkt||rueckfrage())&&(r.inhalt||r.n>1)||JA.test(k)&&rueckfrage()))return;
  /* sein Echo ist zu hören: kurz prüfen, ob das Wort Bestand hat */
  if(Date.now()-echoDa<2e4&&!denkt&&n-fremdAb<180){clearTimeout(uhrNach);uhrNach=setTimeout(nochmalHoeren,190-(n-fremdAb));return}}
 insWort()}
/* Es blieb bei einem Wort: Ein Kurzbefehl gilt, alles andere war nur ein Nebenlaut */
function nichtsWeiter(){if(!ohr||hoert)return leiseAus();const a=offeneWorte(ohr),r=nurNutzer(a),k=r.kurz.replace(/[.,!?]+$/,'');if(a.length&&phase()!=='ruhe'&&(EINZELN.test(k)||r.inhalt&&r.n>1&&!ZUSTIMMUNG.test(k)))return insWort();leiseAus();verbrauche(a)}
/* Leo verstummt und hört zu. Was er noch sagen wollte, wird aufgehoben. */
function insWort(rest=''){const z=phase(),hielt=mundHalt();redeZeit=Date.now();leiseAus();einwurf={nr,z,hielt,seit:Date.now()};clearTimeout(fuell);hoert=true;live=vorspann='';stillen=0;setz('hoert');teil('');still(7000);if(rest){vorspann=rest.trim();letztesWort=Date.now();teil(vorspann);still(geduld(vorspann,false))}ohrPflege();nochmalHoeren()}
function einwurfWeg(){einwurf=stau=null;leiseAus()}
/* „Moment“: Bis zu 90 Sekunden warten. Bis dahin zählen nur Weiter, Stopp oder „Leo“; was sonst gesprochen wird, geht Leo nichts an. */
const wiederDa=t=>WEITER.test(t)||/^(?:(?:so|ja|okay|ok|gut|alles klar)[,\s]+)*(?:so|okay|ok|gut|alles klar|da|zurück|bereit|fertig|jetzt)(?: wieder| bin ich| jetzt)*$/i.test(t),zaehltBeimWarten=t=>{const k=t.replace(/[.,!?]+$/,'');return wiederDa(k)||KLARHALT.test(k)||WARTE.test(k)||ohneRuf(k)!==k};
function dranBleiben(e,ms){einwurf=e;hoert=true;live=vorspann='';if(B.z!=='hoert')setz('hoert');teil('');if(e.wartet)melde('Ich warte');still(ms);ohrPflege()}
function einordnen(t,e){const k=ohneRuf(t).replace(/[\s.,!?…]+$/,''),gerufenDa=ohneRuf(t)!==t.trim();
 if(e.wartet){const ab=9e4-(Date.now()-e.wartet);if(!t&&ab>200)return dranBleiben(e,ab);if(!t){unterbrich();setzFrei(false);return halt()}if(wiederDa(k))return weiterReden(e);if(!gerufenDa&&!KLARHALT.test(k)&&!WARTE.test(k))return dranBleiben(e,ab);e.wartet=0}
 if(!k&&gerufenDa&&!e.gerufen){e.gerufen=true;klang(...TON.an);return dranBleiben(e,7000)}
 if(!k){if(e.gerufen)return stoppen();return weiterReden(e)}
 if(WARTE.test(k)){e.wartet=Date.now();return dranBleiben(e,9e4)}
 /* „Stoppe alles“ meint jede Arbeit, „Stopp“ nur das, was er gerade sagt oder tut (45-leitstand) */
 if(LEITSTAND.istStopp(k))return frage('Stoppe alles');if(LEITSTAND.nebenbei(k))return weiterReden(e);
 if(STOPP.test(k)){ZEIGEN.aus();return stoppen()}
 /* Er bedient gerade: Was dazukommt, ändert den Auftrag, statt ihn abzubrechen (25-steuern) */
 if(STEUER.dazu(k))return weiterReden(e);
 if(WEITER.test(k)||!rueckfrage()&&ZUSTIMMUNG.test(k)||!gerufenDa&&anAndere(k))return weiterReden(e);
 if(SPRECHTEMPO.test(k)){bord1(klar(k),k);return weiterReden(e)}
 getippt=false;if(FALSCH.test(k)&&!rueckfrage()&&!(laufend?.offen||laufend?.bord)&&!(dialog&&NEIN.test(k)))return nachgefragt(k);
 einwurfFragen(k,e)}
/* still, und im offenen Gespräch gleich wieder ganz Ohr */
function stoppen(){unterbrich();const f=frei;if(dialog?.art==='alarm')alarmAus();if(dialog&&dialog.art!=='entwurf')dialog=null;halt();if(f)hoere(true)}
/* Es war nichts, das ihn aufhält: an derselben Stelle weiter */
function weiterReden(e){const s=stau;einwurfWeg();hoert=false;live=vorspann='';setz(e.hielt?'spricht':wasLaeuft()||s||telefonat&&e.z==='denkt'?'denkt':'ruhe');const war=e.hielt&&mundWeiter();stauLos(s);if(!war&&!redet()&&!wasLaeuft()&&!(telefonat&&e.z==='denkt')){setz('ruhe');nachRede(nr)}}
/* In der Runde: Wer erkennbar jemand anderen anspricht, meint nicht Leo */
const ANDUER='(?:[a-zäöüß]+st (?:du|mir|mich|uns|mal|das|bitte|es|noch|schon|auch|heute|morgen)|(?:komm|geh|hol|gib|schau|guck|wart|hör|lass|mach|sag|hilf|nimm|bring|zeig|setz|räum|ess|iss)(?:e|t|en sie)?(?= )|(?:können|könnten|haben|sind|wissen|würden|müssen|dürfen) sie |(?:kann|darf|soll|muss|habe?) ich |(?:was|wie|wo|wann|warum|wieso|wer|welche\\w*) .*(?:du|sie|ihr|wir|ich)(?= |$)|(?:ich|wir|du|ihr) |danke|bitte|entschuldigung|tut mir leid)',ANREDEN='(?:(?:herr|frau) [a-zäöüß-]+|mama|mami|mutti|papa|papi|oma|opa|schatz|liebling|leute|jungs|mädels|kinder|alter|digga|bro)';
function anAndere(t){/* „Jarvis, was meinst du?“: auch wer nur in dieser Runde dabei ist */const n=[...rufnamen(),...(UMGANG.gruppe?.namen||[]).map(x=>x.toLowerCase().split(/\s+/)[0].replace(/[^\p{L}\p{N}-]/gu,'')).filter(x=>x.length>1&&!/^(?:leo|ich|du)$/.test(x))];return new RegExp(`^(?:(?:ja|nein|ok|okay|hey|hallo|du|ach|na|und|warte|moment|sorry)[,\\s]+)*(?:${[ANREDEN,...n].join('|')})[,\\s]+${ANDUER}`,'i').test(t)}

/* ---- Takt: Ohr pflegen, eigenes Echo mitschreiben, nach der Antwort den Zustand ordnen ---- */
let ruheSeit=0;
function ohrTakt(){merkEigen();if(hoert&&B.z!=='hoert'){if(einwurf)setz('hoert');else if(B.z==='ruhe'){hoert=false;live=''}}
 if(phase()==='ruhe'&&!einwurf&&dabei()&&!atem&&!fremdAb){if(!ruheSeit)ruheSeit=Date.now();else if(Date.now()-ruheSeit>350){ruheSeit=0;if(frei||mitschrift||telefonat){if(duplex())hoere(true)}else if(rueckfrage())hoere(true);else einmal=0}}else ruheSeit=0;
 ohrPflege()}
setInterval(ohrTakt,100);new MutationObserver(ohrPflege).observe(document.body,{attributes:true,attributeFilter:['data-z','data-f']});
document.addEventListener('visibilitychange',()=>{if(document.hidden){if(hoert&&verdeckt()){setzFrei(false);einmal=0;ohrWeg();einwurfWeg();setz('ruhe')}}else{wachBleiben();ohrKurz=0;clearTimeout(ohrNach);ohrNach=0;tick()}ohrPflege()});
if(huelle){huelle.an('ohr.text',({text,fertig}={})=>{const o=ohr;if(!o||!text)return;ohrOffen(o);const l=o.l,q={t:String(text),f:!!fertig};if(l.length&&!l.at(-1).f)l[l.length-1]=q;else l.push(q);if(l.length>40&&marke.i>20){l.splice(0,20);o.zeit.splice(0,20);marke.i-=20}hoerText(o,l)});
 huelle.an('ohr.stand',({offen,grund}={})=>{if(offen){if(ohr)ohrOffen(ohr);else if(rufAn)B.o='';return}if(!ohr)return void delete B.o;grund==='nicht_erlaubt'?ohrFehler(ohr,'not-allowed'):ohrEnde(ohr)});
 huelle.an('ohr.pegel',({wert}={})=>appPegel=[Date.now(),Math.max(0,Math.min(1,+wert||0))]);huelle.an('ohr.ruf',d=>gerufen(d||{}));huelle.an('taste.sprich',()=>anruf());huelle.an('taste.stumm',({an}={})=>michStumm(typeof an==='boolean'?an:!ohrStumm));huelle.an('system.wach',()=>{ohrKurz=0;clearTimeout(ohrNach);ohrNach=0;ohrPflege()})}
beimStart(()=>{if(OHRAPP)wach=true;{const b=lies('stummbis',0);if(ohrStumm&&b)b<=Date.now()?stummSchalten(false,1):stummStell(b)}mikPruefen();ohrPflege();
 /* Braucht es das eigene Gehör, lädt es gleich im Hintergrund, damit das erste Gespräch nicht warten muss */
 ohrwerk.suche().then(da=>{if(!da)return;zeigSysteme();if((eigenes()||E.rufwort&&!MOBIL)&&!sparsam())setTimeout(()=>ohrwerk.laden().then(ja=>{if(ja&&E.rufwort&&!MOBIL)wach=true;ohrPflege()}),2500)})});

/* „Schalte mich stumm“, „Mikro aus“, „Hör eine halbe Stunde weg“: alles dasselbe, nämlich das Mikrofon. L.E.O. selbst lässt sich nicht stumm schalten: „Schalte dich stumm“ beantwortet 10-wissen. */
const STUMMSATZ=(()=>{const W='(?: bitte| mal| jetzt| kurz| gerade| eben| wieder)*',MI='(?:mein |das |dein )?mi[kc]ro(?:f|ph)?(?:on)?',ZU=[`(?:schalte?|stelle?|mache?|setze?)${W} mich${W} (?:auf )?stumm`,`(?:schalte?|stelle?|mache?|setze?)${W} ${MI}${W} (?:auf )?(?:stumm|aus|ab)`,`${MI} (?:aus|stumm|ab)`,`(?:mich|${MI})${W} (?:stumm ?|aus|ab)(?:schalten|stellen|machen)`,'stumm(?: ?schalten| ?stellen| ?machen| ?schaltung| an)?','stummschaltung (?:an|ein)','(?:mute|mute mich|mute mein mikro)',`höre?${W} weg`,`höre?${W} (?:mir )?${W}nicht(?: mehr)?(?: (?:hin|zu|mit))`,'nicht (?:mehr )?(?:mithören|zuhören)',`ich (?:will|möchte|muss|würde)${W}(?: gern)?(?: mich)?${W} stumm ?(?:schalten|sein|stellen)`],
 AUF=['stumm(?: ?schaltung)? (?:aus|aufheben|beenden|weg)',`hebe?${W} (?:die |meine )?stummschaltung${W} auf`,`(?:nicht mehr|nicht länger) stumm`,`(?:schalte?|stelle?|mache?)${W} (?:mich|dich)${W} (?:nicht mehr stumm|laut|an|ein|frei|hörbar)`,`(?:schalte?|stelle?|mache?)${W} ${MI}${W} (?:an|ein|frei)`,`${MI}${W} (?:an|ein|frei)(?: ?(?:schalten|machen|geben|stellen))?`,`(?:mich|dich)${W} laut ?(?:schalten|stellen|machen)`,`höre?${W} wieder (?:zu|mit|hin)`,`höre? mir${W} wieder zu`,'(?:unmute|unmute mich)'],
 re=l=>new RegExp('^(?:'+l.join('|')+')$','i'),Z=re(ZU),A=re(AUF),VOR=/^(?:bitte |kannst du |könntest du |würdest du |du kannst )+/i;
 return roh=>{let s=glatt(ohneAnrede(String(roh)).replace(/[.!?]+/g,' '));if(!/stumm|mi[kc]ro|hör|mute|laut|\b(?:mich|dich) /i.test(s)||s.length>90)return;
  if(/^bin ich (?:gerade |noch |jetzt |eigentlich )*stumm(?: ?geschaltet)?$|^ist (?:mein|das|dein) mi[kc]ro(?:fon|phon)? (?:an|aus|stumm)$|^h[öo]rst du mich(?: noch| gerade| jetzt)?$/i.test(s))return ohrStumm?ds('Sie sind stumm.','Du bist stumm.')+' Ich höre nichts, bis '+ds('Sie','du')+' „Stumm“ noch einmal '+ds('antippen','antippst')+'.':ohrDa()&&(frei||ohr||hoert)?'Ich höre '+ds('Sie','dich')+'.':wach?'Nicht stumm. Ich warte auf „Hey L.E.O.“.':'Gerade höre ich '+ds('Sie','dich')+' nicht. '+ds('Tippen Sie','Tipp')+' auf das Hologramm, dann höre ich zu.';
  let d=/\d|ein|zw|dr|vier|fünf|sech|sieb|acht|neun|zehn|elf|halb|minute|stunde/i.test(s)?dauerAus(' '+s):null;if(d)s=glatt(d.rest.replace(/(?:^| )(?:für|die nächsten?|in den nächsten|lang)(?= |$)/gi,' '));s=glatt(s.replace(VOR,'').replace(/ bitte$/i,''));
  if(!d&&A.test(s)){if(!ohrStumm)return'Das Mikrofon ist nicht stumm.'+(wach?' „Hey L.E.O.“ genügt.':'');michStumm(false,1);return frei?'Ich höre '+ds('Sie','dich')+' wieder.':wach?'Ich höre wieder mit. „Hey L.E.O.“ genügt.':'Ein Tipp auf das Hologramm genügt, dann höre ich zu.'}
  if(!Z.test(s))return;setTimeout(()=>{michStumm(true,1);if(d)stummStell(Date.now()+d.ms)},0);
  return ds('Sie sind','Du bist')+' stumm'+(d?`, ${sagDauer(d.ms)} lang`:'')+'. '+(huelle?`Aufheben ${ds('können Sie','kannst du')} es mit „Stumm“, hier oder ${WIN?'im Infobereich':'in der Menüleiste'}.`:'„Stumm“ noch einmal antippen, dann höre ich '+ds('Sie','dich')+' wieder.')}})();
/* ---- Was man dem Gehör sagen kann ---- */
REGELN.unshift([/^(?:bleibe?(?: bitte| mal| kurz| noch)* (?:dran|in der leitung|am apparat|am telefon)|(?:freies gespräch|gesprächsmodus)(?: an)?|lass uns (?:frei )?reden|höre? (?:mir )?(?:weiter|durchgehend) zu)$/i,()=>{if(!ohrDa())return'Dafür brauche ich das Mikrofon, und das ist in dieser Ansicht nicht frei.';bleibDran(true);return'Ich bleibe dran.'}],
 [/^/,(m,s,roh)=>STUMMSATZ(roh||s)],
 [WEITER,()=>{const u=letzteUnterbrechung;if(E.pause||!u||!u.rest||Date.now()-u.zeit>6e5||thema?.musik&&thema.zeit>u.zeit)return;if(u.unvollstaendig)return null;letzteUnterbrechung=null;return u.rest}]);
